/**
 * 3D Tourism Gateways & Hospitality Landmarks:
 *  - `regional_airport` (3×2): Regional airfield, runway, GA hangar, stone-and-glass terminal, octagonal ATC, windsock.
 *  - `international_airport` (5×3): Flagship runway + blast pads, parallel taxiway + 3 connectors, 4 glass jet bridges,
 *    sculptural undulating wave-shell concourse terminal, tall tapered Hero ATC tower, maintenance hangar & fuel tanks.
 *  - `cruise_terminal` (3×2 coastal): 3-bay vaulted nautical wave-sail terminal, harbor clock tower, travertine palm
 *    promenade, and waterward cruise berth pier + twin elevated glass boarding gangways (strictly in-bounds when inland).
 *  - `tour_bus_depot` (2×1): Heritage brick/limestone coach garage with 2 crimson-and-gold arched bays, rooftop neon
 *    marquee (`0.95–1.20`), octagonal ticket pavilion with striped awning, glazed waiting canopy & miniature double-decker.
 *  - `grand_hotel` (2×2): 3 spatially stratified variants (`stratifiedIndex(..., 3, 731)`) — Belle Époque Grand Palace,
 *    Art Deco Skyscraper Hotel, and Contemporary Glass & Limestone Resort Tower with turquoise rooftop infinity pool.
 *
 * Adheres strictly to Gate A art direction: shared layout coordinates (`tourismLayout.ts`), >= 22% sRGB luminance floor,
 * zero-emissive dark-lot invariant, exact `materials3d.ts` emissive bands, `dayGlassTint` on `f.b.g`, zero coplanar
 * overlaps (`COPLANAR_STRICT = 2e-5`), strict lot bounds across all 4 rotations, and exact near/non-LOD parity.
 */
import { mix, rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import {
  ELEV_UNIT,
  Frame,
  P,
  bench,
  car,
  clockFace,
  detail,
  farOnly,
  hasLod,
  hash01,
  hvac,
  keepColours,
  lampPost,
  mooringBollard,
  orientedFrame,
  pad,
  parapet,
  pierPilings,
  seawallCoping,
  waterfrontGangway,
  weatherCol,
  type Lot,
} from './kit.ts';
import { bins, seat, tub } from './tradeDressing.ts';
import { TEAL, archFace } from './heroKit.ts';
import { parasol } from './civicKit.ts';
import { emitStrut } from './rideKit.ts';
import { stratifiedIndex } from './spatialVariety.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  rectRing,
  type Pt2,
} from './world/shared.ts';
import {
  CRUISE_TERMINAL_LAYOUT,
  INTL_AIRPORT_LAYOUT,
  REGIONAL_AIRPORT_LAYOUT,
} from './tourismLayout.ts';
import { latticeXY } from './designSeed.ts';

export type TourismTransportStructureType =
  | 'regional_airport'
  | 'international_airport'
  | 'cruise_terminal'
  | 'tour_bus_depot'
  | 'grand_hotel';

/* ------------------------------------------------------------------------------------------ */
/* Palette (all static materials >= 22% sRGB luminance; passed through weatherCol)            */
/* ------------------------------------------------------------------------------------------ */

const ASPHALT_RUNWAY = P.asphalt; // #4a4d52 (inside WX_SURFACE road detector)
const ASPHALT_TDZ = rgb('#42464d'); // Touchdown zone (inside WX_SURFACE road detector)
const ASPHALT_TAXI = rgb('#565a61');
const ASPHALT_FORECOURT = rgb('#54575e');
const APRON_LIGHT = P.concrete[2]; // #d4c8b2
const APRON_MID = P.concrete[1]; // #bfb39d
const APRON_JOINT = P.concrete[3]; // #b4a790
const PAINT_WHITE = rgb('#eceae2');
const PAINT_YELLOW = P.yellow; // #e2b23a
const PAINT_SAFETY_RED = rgb('#c84440');


const NAUTICAL_WHITE = rgb('#f2f0ea');
const CREAM_SHELL = rgb('#ece9e0');
const NAVY_TRIM = rgb('#2f496b');
const MARINE_TEAL = rgb('#3f8e99');
const TEAK = rgb('#a87b4f');
const CRIMSON = rgb('#c42636');
const TOUR_GOLD = rgb('#e0b038');
const DARK_SLATE = rgb('#474e58');
const STEEL_RIB = rgb('#66707c');

const GLASS_TERMINAL = rgb('#6c93b0');
const GLASS_CHAMPAGNE = rgb('#6c959c');
const GLASS_HOTEL = rgb('#4f6478');

const LIMESTONE_PALACE = rgb('#e7decb');
const LIMESTONE_TRIM = rgb('#f0eadb');
const VERDIGRIS = rgb('#639e8c');
const VERDIGRIS_DARK = rgb('#4c8272');

const SANDSTONE_DECO = rgb('#d9be94');
const SANDSTONE_LIGHT = rgb('#e6d2ad');
const TERRACOTTA_DECO = rgb('#b86848');
const BRONZE_DECO = rgb('#5a4d3f'); // lifted bronze >= 22% sRGB

const TRAVERTINE = rgb('#e6dfd0');
const TRAVERTINE_PALE = rgb('#f0ebe0');
const POOL_TURQ = rgb('#36a4b8');
const RED_CARPET = rgb('#b63038');

// Emissive optics & architectural lighting tints
const OPTIC_GREEN = rgb('#42e080'); // 3.28 threshold green
const OPTIC_BLUE = rgb('#38bdf8'); // 3.32 taxiway blue
const OPTIC_PAPI_RED = rgb('#ff3b30'); // 3.65 PAPI red
const OPTIC_PAPI_WHITE = rgb('#fff8e7'); // 2.85 PAPI white
const OPTIC_EDGE = rgb('#ffd88a'); // 2.72 runway edge lamps
const OPTIC_ATC_CYAN = rgb('#6eb2cc'); // 3.28 ATC cyan cab
const OPTIC_RUBY = rgb('#ff5a3c'); // 3.85 ruby obstruction beacon
const SOFFIT_WARM = rgb('#ffdfa0'); // 2.58..2.62 steady warm architectural wash
const DECO_LANTERN_GLOW = rgb('#ffd584'); // 2.68 Art Deco gilded lantern crown
const NEON_CRIMSON = rgb('#ff4757'); // 1.05..1.18 neon flicker marquee
const NEON_GOLD = rgb('#ffd24c'); // 1.12..1.18 neon flicker marquee

/* ------------------------------------------------------------------------------------------ */
/* Shared Helpers (Frames, Optics, Glazing, Palms, Zero-Overlap Primitives)                   */
/* ------------------------------------------------------------------------------------------ */

/** Guarantees long footprint axis sits along local `u` (`hu >= hv`) across all 4 rotations. */
function canonicalLongUFrame(lot: Lot): { f: Frame; hu: number; hv: number } {
  if (lot.hu >= lot.hv) return { f: lot.f, hu: lot.hu, hv: lot.hv };
  const o = orientedFrame(lot, (lot.f.rot + 1) % 4);
  return { f: o.f, hu: o.hu, hv: o.hv };
}

/** Pick cruise terminal rotation: honor `userRotated`; else align `+v` to water (long edge first); inland stays `hu >= hv`. */
function pickCruiseRot(lot: Lot): number {
  if (lot.userRotated) return lot.f.rot;
  const order = lot.w >= lot.h ? [0, 2, 1, 3] : [1, 3, 0, 2];
  for (const s of order) {
    if (lot.waterWorld[s]) return s;
  }
  return lot.hu >= lot.hv ? lot.f.rot : (lot.f.rot + 1) % 4;
}

/** Pure-hue steady ruby obstruction beacon (`e = 3.85` when active; `e = 0` dark cap when inactive). */
function emitObstructionBeacon(f: Frame, u: number, v: number, y: number, mastH: number, active: boolean, wc: (c: RGB) => RGB): void {
  detail(f, () => {
    f.cyl(f.b.m, u, y, v, 0.005, mastH, wc(P.steel), 5, 0.0025);
  });
  if (active) {
    f.box(f.b.e, u, y + mastH, v, 0.018, 0.018, 0.018, OPTIC_RUBY, { e: 3.85 });
  } else {
    f.box(f.b.s, u, y + mastH, v, 0.018, 0.018, 0.018, wc(rgb('#784440')));
  }
}

/** Low-profile airfield optical fixture (dark housing + crisp lens `0.020..0.024`, active-gated). */
function emitAirfieldLight(
  f: Frame,
  u: number,
  v: number,
  y: number,
  col: RGB,
  eVal: number,
  active: boolean,
  wc: (c: RGB) => RGB,
  size = 0.022
): void {
  const houseH = 0.009;
  detail(f, () => {
    f.box(f.b.m, u, y, v, size * 1.28, houseH, size * 1.28, wc(DARK_SLATE));
  });
  const lensH = size * 0.85;
  if (active) {
    f.box(f.b.e, u, y + houseH, v, size, lensH, size, col, { e: eVal });
  } else {
    f.box(f.b.s, u, y + houseH, v, size, lensH, size, wc(mix(DARK_SLATE, col, 0.25)));
  }
}

/** 4-unit PAPI visual slope indicator box (2 red `3.65` + 2 white `2.85`, crisp `0.022` lenses, active-gated). */
function emitPapiBank(f: Frame, cu: number, cv: number, y: number, active: boolean, wc: (c: RGB) => RGB, stepU = 0.038): void {
  for (let i = 0; i < 4; i++) {
    const pu = cu + (i - 1.5) * stepU;
    detail(f, () => {
      f.box(f.b.s, pu, y, cv, 0.028, 0.012, 0.026, wc(DARK_SLATE));
    });
    const isRed = i < 2;
    if (active) {
      f.box(f.b.e, pu, y + 0.012, cv, 0.022, 0.018, 0.022, isRed ? OPTIC_PAPI_RED : OPTIC_PAPI_WHITE, {
        e: isRed ? 3.65 : 2.85,
      });
    } else {
      f.box(f.b.s, pu, y + 0.012, cv, 0.022, 0.018, 0.022, wc(isRed ? rgb('#7c4644') : rgb('#9aa0a6')));
    }
  }
}

/**
 * Watertight mullioned curtain wall on one vertical face (`side`: 0=+v, 1=+u, 2=-v, 3=-u).
 * Routes BOTH lit and unlit panes to `f.b.g` using `dayGlassTint(..., 0.14)`.
 * Splits mullions into `lodNear` and emits a clean 1-quad ribbon in `lodFar` (exact near/non-LOD parity).
 */
function emitGlazedFace(
  f: Frame,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  t0: number,
  t1: number,
  y0: number,
  y1: number,
  opts: {
    bays: number;
    rows?: number;
    mullionCol: RGB;
    glassCol: RGB;
    active: boolean;
    seed: number;
    eMin: number;
    eMax: number;
    litProb?: number;
    warmShare?: number;
    off?: number;
    mullionFrac?: number;
  }
): void {
  const rows = Math.max(1, opts.rows ?? 1);
  const bays = Math.max(1, opts.bays);
  const off = opts.off ?? 0.004;
  const mulFrac = opts.mullionFrac ?? 0.13;
  const litProb = opts.litProb ?? 0.78;
  const warmShare = opts.warmShare ?? 0.45;
  const spanT = t1 - t0;
  const spanY = y1 - y0;
  if (spanT < 1e-4 || spanY < 1e-4) return;

  const useLod = hasLod(f) && !f.b.s.sink;
  const gNear = useLod ? f.b.g.lodNear! : f.b.g;
  const sNear = useLod ? f.b.s.lodNear! : f.b.s;
  const gFar = useLod ? f.b.g.lodFar! : null;

  const bayW = spanT / bays;
  const rowH = spanY / rows;
  const halfMul = bays > 1 ? bayW * mulFrac * 0.5 : 0;
  const transH = rows > 1 ? Math.min(0.014, rowH * 0.14) : 0;

  let litCount = 0;
  let totalCount = 0;

  for (let r = 0; r < rows; r++) {
    const ry0 = y0 + r * rowH + (r > 0 ? transH * 0.5 : 0);
    const ry1 = y0 + (r + 1) * rowH - (r < rows - 1 ? transH * 0.5 : 0);
    if (r > 0 && transH > 1e-4) {
      f.face(sNear, cu, cv, nu, nv, t0, t1, ry0 - transH, ry0, opts.mullionCol, 0, off);
    }
    const rowGrad = 0.94 + 0.10 * (rows > 1 ? r / (rows - 1) : 0.5);
    for (let b = 0; b < bays; b++) {
      const cell0 = t0 + b * bayW;
      const cell1 = t0 + (b + 1) * bayW;
      const p0 = b === 0 ? cell0 : cell0 + halfMul;
      const p1 = b === bays - 1 ? cell1 : cell1 - halfMul;
      if (b > 0 && halfMul > 1e-4) {
        f.face(sNear, cu, cv, nu, nv, cell0 - halfMul, p0, ry0, ry1, opts.mullionCol, 0, off);
      }
      totalCount++;
      const hLit = hash01(opts.seed + b * 29, r * 43 + 7, 751);
      const hTint = hash01(opts.seed + b * 17, r * 19 + 11, 757);
      const isLit = opts.active && hLit < litProb;
      if (isLit) litCount++;
      const litTint = hTint < warmShare ? WARM_LIT : COOL_LIT;
      const paneCol = shade(dayGlassTint(opts.glassCol, litTint, isLit, 0.14), rowGrad * (0.95 + hTint * 0.08));
      const eVal = isLit ? opts.eMin + hTint * (opts.eMax - opts.eMin) : 0;
      f.face(gNear, cu, cv, nu, nv, p0, p1, ry0, ry1, paneCol, eVal, off);
    }
  }

  if (gFar) {
    const farLit = opts.active && litCount > 0;
    const avgTint = warmShare >= 0.6 ? WARM_LIT : mix(COOL_LIT, WARM_LIT, warmShare);
    const farBase = mix(opts.glassCol, opts.mullionCol, 0.16);
    const farCol = dayGlassTint(farBase, avgTint, farLit, 0.14);
    const farE = farLit ? (opts.eMin + opts.eMax) * 0.5 * Math.min(1, 0.65 + 0.35 * (litCount / Math.max(1, totalCount))) : 0;
    f.face(gFar, cu, cv, nu, nv, t0, t1, y0, y1, farCol, farE, off);
  }
}

/**
 * Multi-floor hotel guestroom masonry facade with recessed-look glass panes routed to `f.b.g`
 * using `dayGlassTint(..., 0.14)` and exact residential emissive bands (`0.44..0.74` floors / `0.80..0.86` penthouse).
 */
function emitHotelWindowGrid(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yStart: number,
  floors: number,
  floorH: number,
  opts: {
    glassCol: RGB;
    trimCol: RGB;
    mullionCol?: RGB;
    active: boolean;
    seed: number;
    bayTarget?: number;
    wFrac?: number;
    sides?: readonly number[];
    penthouseTop?: boolean;
  }
): void {
  const sides = opts.sides ?? [0, 1, 2, 3];
  const bayTarget = opts.bayTarget ?? 0.15;
  const wFrac = opts.wFrac ?? 0.54;
  const useLod = hasLod(f) && !f.b.s.sink;
  const gNear = useLod ? f.b.g.lodNear! : f.b.g;
  const sNear = useLod ? f.b.s.lodNear! : f.b.s;
  const gFar = useLod ? f.b.g.lodFar! : null;

  const sideSpecs: Array<[number, number, number, number, number]> = [
    [(u0 + u1) * 0.5, v1, 0, 1, u1 - u0], // 0: +v
    [u1, (v0 + v1) * 0.5, 1, 0, v1 - v0], // 1: +u
    [(u0 + u1) * 0.5, v0, 0, -1, u1 - u0], // 2: -v
    [u0, (v0 + v1) * 0.5, -1, 0, v1 - v0], // 3: -u
  ];

  for (const side of sides) {
    const [cu, cv, nu, nv, width] = sideSpecs[side];
    if (width < 0.08) continue;
    const padEdge = Math.min(0.055, width * 0.12);
    const usableW = width - 2 * padEdge;
    const bays = Math.max(1, Math.round(usableW / bayTarget));
    const bw = usableW / bays;
    const hw = bw * wFrac * 0.5;
    const winH = floorH * 0.56;
    const sillOff = floorH * 0.22;

    for (let fl = 0; fl < floors; fl++) {
      const wy0 = yStart + fl * floorH + sillOff;
      const wy1 = wy0 + winH;
      const isPent = Boolean(opts.penthouseTop) && fl === floors - 1;
      const floorHash = hash01(opts.seed * 3 + fl * 11, side * 5 + 3, 761);
      const floorProb = !opts.active ? 0 : isPent ? 0.88 : floorHash < 0.66 ? 0.72 : 0.34;
      let litBays = 0;

      for (let b = 0; b < bays; b++) {
        const tc = -usableW * 0.5 + (b + 0.5) * bw;
        const hLit = hash01(opts.seed + side * 97 + b * 23, fl * 31 + 13, 769);
        const hTint = hash01(opts.seed + side * 41 + b * 17, fl * 19 + 5, 773);
        const isLit = opts.active && hLit < floorProb;
        if (isLit) litBays++;
        const tint = hTint < 0.72 ? WARM_LIT : hTint < 0.92 ? AMBER_LIT : COOL_LIT;
        const paneCol = dayGlassTint(opts.glassCol, tint, isLit, 0.14);
        const eVal = isLit
          ? isPent
            ? 0.80 + hTint * 0.06
            : 0.44 + hTint * 0.30
          : 0;

        f.face(gNear, cu, cv, nu, nv, tc - hw, tc + hw, wy0, wy1, paneCol, eVal, 0.004);
        // Crisp window sill & optional center mullion in near LOD
        f.face(sNear, cu, cv, nu, nv, tc - hw - 0.005, tc + hw + 0.005, wy0 - 0.007, wy0 - 0.001, opts.trimCol, 0, 0.006);
        if (opts.mullionCol && hw > 0.025) {
          f.face(sNear, cu, cv, nu, nv, tc - 0.0035, tc + 0.0035, wy0, wy1, opts.mullionCol, 0, 0.0055);
        }
      }

      if (gFar) {
        const farLit = opts.active && litBays > 0;
        const farCol = dayGlassTint(opts.glassCol, WARM_LIT, farLit, 0.13);
        const farE = farLit ? (isPent ? 0.82 : 0.56 + (litBays / bays) * 0.14) : 0;
        const bandH = winH * 0.78;
        const ym = (wy0 + wy1) * 0.5;
        f.face(gFar, cu, cv, nu, nv, -usableW * 0.5, usableW * 0.5, ym - bandH * 0.5, ym + bandH * 0.5, farCol, farE, 0.004);
      }
    }
  }
}

/** Curved-trunk coastal palm with arched fronds (`detail`) and clean cone stand-in (`farOnly`). */
function emitPalmTree(f: Frame, u: number, v: number, y: number, h: number, leanU: number, leanV: number, wc: (c: RGB) => RGB): void {
  const trunkCol = wc(rgb('#8c6742'));
  const frondA = wc(rgb('#3f9246'));
  const frondB = wc(rgb('#54aa54'));
  const mid: V3 = [u + leanU * 0.45, y + h * 0.52, v + leanV * 0.45];
  const top: V3 = [u + leanU, y + h, v + leanV];
  emitStrut(f, f.b.s, [u, y, v], mid, 0.018, 0.014, trunkCol, 5);
  emitStrut(f, f.b.s, mid, top, 0.014, 0.010, shade(trunkCol, 1.05), 5);
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      const ca = Math.cos(a), sa = Math.sin(a);
      const r1 = h * 0.32, r2 = h * 0.56;
      const p1: V3 = [top[0] + ca * r1, top[1] + h * 0.06, top[2] + sa * r1];
      const p2: V3 = [top[0] + ca * r2, top[1] - h * 0.09, top[2] + sa * r2];
      const col = i % 2 === 0 ? frondA : frondB;
      emitStrut(f, f.b.s, top, p1, 0.013, 0.018, col, 4);
      emitStrut(f, f.b.s, p1, p2, 0.016, 0.004, shade(col, 0.92), 4);
    }
  });
  farOnly(f, () => {
    f.cyl(f.b.s, top[0], top[1] - 0.025, top[2], h * 0.38, 0.055, frondA, 6, 0.025);
  });
}

/** Octagonal tapered ATC tower helper with cyan cab (`3.28`) and exact radar pedestal top `atcRadarY`. */
function emitAtcTower(
  f: Frame,
  u: number,
  v: number,
  baseY: number,
  radarY: number,
  opts: {
    hero: boolean;
    active: boolean;
    wc: (c: RGB) => RGB;
    seed: number;
  }
): void {
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const { hero, active, wc, seed } = opts;

  const baseHalf = hero ? 0.20 : 0.145;
  const baseH = hero ? 0.125 : 0.092;
  // Base equipment podium
  f.rbox(s, u - baseHalf, v - baseHalf, u + baseHalf, v + baseHalf, baseY, baseH, wc(APRON_LIGHT), { top: wc(P.concrete[0]) });
  emitGlazedFace(f, u, v + baseHalf, 0, 1, -baseHalf * 0.72, baseHalf * 0.72, baseY + 0.035, baseY + baseH - 0.018, {
    bays: hero ? 4 : 3,
    mullionCol: wc(DARK_SLATE),
    glassCol: wc(GLASS_TERMINAL),
    active,
    seed: seed + 11,
    eMin: 0.162,
    eMax: 0.190,
  });

  const shaftY0 = baseY + baseH;
  if (hero) {
    // Tall tapered waisted octagonal shaft (y = shaftY0..0.64)
    const waistY = shaftY0 + (radarY - shaftY0) * 0.42;
    const collarY = radarY - 0.285; // ~0.655
    f.cyl(s, u, shaftY0, v, 0.148, waistY - shaftY0, wc(CREAM_SHELL), 8, 0.096);
    f.cyl(s, u, waistY, v, 0.096, collarY - waistY, wc(NAUTICAL_WHITE), 8, 0.142);

    // Structural vertical spine ribs in near LOD
    detail(f, () => {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(a), sa = Math.sin(a);
        emitStrut(f, s, [u + ca * 0.145, shaftY0, v + sa * 0.145], [u + ca * 0.10, waistY, v + sa * 0.10], 0.012, 0.010, wc(P.concrete[1]), 4);
        emitStrut(f, s, [u + ca * 0.10, waistY, v + sa * 0.10], [u + ca * 0.142, collarY, v + sa * 0.142], 0.010, 0.012, wc(P.concrete[1]), 4);
      }
    });

    // Lower operations deck collar & secondary cyan band
    const subCabY0 = collarY;
    const subCabY1 = collarY + 0.068;
    f.cyl(s, u, subCabY0, v, 0.155, 0.020, wc(DARK_SLATE), 8, 0.155);
    f.cyl(
      active ? e : g,
      u,
      subCabY0 + 0.020,
      v,
      0.142,
      subCabY1 - (subCabY0 + 0.020),
      active ? OPTIC_ATC_CYAN : wc(GLASS_TERMINAL),
      8,
      0.152,
      wc(DARK_SLATE),
      active ? 3.28 : 0
    );

    // Catwalk gallery ring
    const catY = subCabY1;
    f.cyl(s, u, catY, v, 0.188, 0.024, wc(NAUTICAL_WHITE), 8, 0.192);
    detail(f, () => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        f.box(m, u + Math.cos(a) * 0.178, catY + 0.024, v + Math.sin(a) * 0.178, 0.006, 0.026, 0.006, wc(P.steel));
      }
    });

    // Main panoramic canted upper ATC cyan cab
    const cabY0 = catY + 0.024;
    const cabY1 = radarY - 0.088; // ~0.852
    f.cyl(
      active ? e : g,
      u,
      cabY0,
      v,
      0.152,
      cabY1 - cabY0,
      active ? OPTIC_ATC_CYAN : wc(GLASS_TERMINAL),
      8,
      0.192,
      wc(DARK_SLATE),
      active ? 3.28 : 0
    );
    detail(f, () => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        emitStrut(
          f,
          m,
          [u + Math.cos(a) * 0.154, cabY0, v + Math.sin(a) * 0.154],
          [u + Math.cos(a) * 0.194, cabY1, v + Math.sin(a) * 0.194],
          0.007,
          0.007,
          wc(DARK_SLATE),
          4
        );
      }
    });

    // Swept conical cab roof cap & exact radar pedestal top at `radarY`
    const roofH = 0.044;
    f.cyl(s, u, cabY1, v, 0.214, roofH, wc(NAUTICAL_WHITE), 8, 0.118, wc(DARK_SLATE));
    const pedY0 = cabY1 + roofH;
    const pedH = Math.max(0.02, radarY - pedY0);
    f.cyl(m, u, pedY0, v, 0.048, pedH, wc(P.steel), 8, 0.040, wc(P.steelDark));

    // Offset communications mast & ruby obstruction beacon (`3.85`) clear of radar sweep
    emitObstructionBeacon(f, u + 0.125, v, cabY1 + roofH * 0.55, 0.085, active, wc);
  } else {
    // Regional octagonal ATC control tower
    const collarY = radarY - 0.198; // ~0.382
    f.cyl(s, u, shaftY0, v, 0.112, collarY - shaftY0, wc(APRON_LIGHT), 8, 0.090);
    // Gallery collar
    f.cyl(s, u, collarY, v, 0.136, 0.032, wc(NAUTICAL_WHITE), 8, 0.140);
    detail(f, () => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        f.box(m, u + Math.cos(a) * 0.130, collarY + 0.032, v + Math.sin(a) * 0.130, 0.005, 0.022, 0.005, wc(P.steel));
      }
    });
    // Flared cyan ATC cab (`3.28` when active)
    const cabY0 = collarY + 0.032;
    const cabY1 = radarY - 0.078; // ~0.502
    f.cyl(
      active ? e : g,
      u,
      cabY0,
      v,
      0.110,
      cabY1 - cabY0,
      active ? OPTIC_ATC_CYAN : wc(GLASS_TERMINAL),
      8,
      0.140,
      wc(DARK_SLATE),
      active ? 3.28 : 0
    );
    detail(f, () => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        emitStrut(
          f,
          m,
          [u + Math.cos(a) * 0.112, cabY0, v + Math.sin(a) * 0.112],
          [u + Math.cos(a) * 0.142, cabY1, v + Math.sin(a) * 0.142],
          0.006,
          0.006,
          wc(DARK_SLATE),
          4
        );
      }
    });
    // Overhanging dark slate cab roof + radar pedestal reaching exact `radarY`
    const roofH = 0.038;
    f.cyl(s, u, cabY1, v, 0.156, roofH, wc(DARK_SLATE), 8, 0.095, wc(STEEL_RIB));
    const pedY0 = cabY1 + roofH;
    const pedH = Math.max(0.02, radarY - pedY0);
    f.cyl(m, u, pedY0, v, 0.038, pedH, wc(P.steel), 8, 0.032, wc(P.steelDark));

    // Offset ruby obstruction beacon (`3.85`)
    emitObstructionBeacon(f, u + 0.105, v, cabY1 + roofH * 0.5, 0.062, active, wc);
  }
}

/** Airfield windsock mast with segmented ground circle marker (sock animated by dynamic layer at `windsockY`). */
function emitWindsockMast(f: Frame, u: number, v: number, baseY: number, topY: number, wc: (c: RGB) => RGB): void {
  const s = f.b.s, m = f.b.m;
  // White segmented circle marker pads on turf (`+0.002` above baseY)
  detail(f, () => {
    const r = 0.056;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const mu = u + Math.cos(a) * r;
      const mv = v + Math.sin(a) * r;
      f.flat(s, mu - 0.011, mv - 0.011, mu + 0.011, mv + 0.011, baseY + 0.0025, wc(PAINT_WHITE));
    }
  });
  // White-and-red striped mast reaching exact `topY`
  const h = Math.max(0.04, topY - baseY);
  f.cyl(m, u, baseY, v, 0.0075, h * 0.55, wc(NAUTICAL_WHITE), 6, 0.006);
  f.cyl(m, u, baseY + h * 0.55, v, 0.006, h * 0.45, wc(CRIMSON), 6, 0.005);
}

/** Miniature crimson-and-gold double-decker sightseeing coach (near-only detail). */
function emitDoubleDeckerBus(
  f: Frame,
  cu: number,
  cv: number,
  y: number,
  active: boolean,
  wc: (c: RGB) => RGB
): void {
  detail(f, () => {
    const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
    const L = 0.21, W = 0.074;
    const crim = wc(CRIMSON);
    const gold = wc(TOUR_GOLD);
    const wht = wc(NAUTICAL_WHITE);
    const wheelCol = wc(DARK_SLATE);
    // 4 wheels
    for (const du of [-L * 0.30, L * 0.30]) {
      for (const dv of [-W * 0.46, W * 0.46]) {
        f.box(s, cu + du, y, cv + dv, 0.026, 0.018, 0.010, wheelCol);
      }
    }
    // Lower deck crimson body + gold waist belt
    f.box(m, cu, y + 0.010, cv, L, 0.036, W, crim);
    f.box(m, cu, y + 0.046, cv, L + 0.003, 0.008, W + 0.003, gold);
    // Lower deck side windows (f.b.g)
    const winCol = dayGlassTint(wc(GLASS_TERMINAL), WARM_LIT, active, 0.14);
    const winE = active ? 0.184 : 0;
    f.face(g, cu, cv + W * 0.5, 0, 1, -L * 0.42, L * 0.42, y + 0.024, y + 0.043, winCol, winE, 0.002);
    f.face(g, cu, cv - W * 0.5, 0, -1, -L * 0.42, L * 0.42, y + 0.024, y + 0.043, winCol, winE, 0.002);
    f.face(g, cu + L * 0.5, cv, 1, 0, -W * 0.40, W * 0.40, y + 0.024, y + 0.043, winCol, winE, 0.002);
    // Upper sightseeing deck: half-covered front cream roof + open-top rear with gold seating
    f.box(m, cu, y + 0.054, cv, L * 0.96, 0.018, W * 0.96, crim);
    f.box(g, cu + L * 0.18, y + 0.072, cv, L * 0.44, 0.022, W * 0.90, winCol, { e: winE });
    f.box(s, cu + L * 0.18, y + 0.094, cv, L * 0.48, 0.007, W * 0.96, wht);
    // Open-top rear seating rows + brass safety rail
    for (let i = 0; i < 3; i++) {
      f.box(s, cu - L * 0.14 - i * 0.030, y + 0.072, cv, 0.016, 0.012, W * 0.72, gold);
    }
    // Headlights (+u) & ruby taillights (-u)
    if (active) {
      f.box(e, cu + L * 0.505, y + 0.018, cv - W * 0.28, 0.006, 0.008, 0.010, OPTIC_PAPI_WHITE, { e: 2.75 });
      f.box(e, cu + L * 0.505, y + 0.018, cv + W * 0.28, 0.006, 0.008, 0.010, OPTIC_PAPI_WHITE, { e: 2.75 });
      f.box(e, cu - L * 0.505, y + 0.018, cv - W * 0.28, 0.006, 0.008, 0.010, OPTIC_PAPI_RED, { e: 3.65 });
      f.box(e, cu - L * 0.505, y + 0.018, cv + W * 0.28, 0.006, 0.008, 0.010, OPTIC_PAPI_RED, { e: 3.65 });
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 1. Regional Airport (`regional_airport`, 3×2)                                              */
/* ------------------------------------------------------------------------------------------ */

function buildRegionalAirport(lot: Lot): void {
  const { f, hu, hv } = canonicalLongUFrame(lot);
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged;
  const active = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 137 + lot.ty * 53 + 17;

  const L = REGIONAL_AIRPORT_LAYOUT;
  const uSc = Math.min(1, hu / 1.5);
  const vSc = Math.min(1, hv / 1.0);

  const turfTop = 0.008;
  const rwyY = L.runwayY; // 0.012
  const markY = rwyY + 0.002; // 0.014
  const rwyV = L.runwayV * vSc;
  const rwyHW = L.runwayHalfW * vSc;
  const rwyHU = L.runwayHalfU * uSc;
  const rwyV0 = rwyV - rwyHW;
  const rwyV1 = rwyV + rwyHW;

  // 1. Airfield turf verge base (`y = 0..0.008`) + subtle mowed strip along rear verge
  // [review-fix] turf pad and mown stripe removed: the terrain is already grass; the painted rectangle read as a lighter patch.

  // 2. Full-length regional runway (`y = 0.008..0.012`) split into 5 flush non-overlapping zones (zero overlap!)
  const rwyAsph = wc(ASPHALT_RUNWAY);
  const tdzAsph = wc(ASPHALT_TDZ);
  const tdzOuter = rwyHU * 0.83;
  const tdzInner = rwyHU * 0.56;
  const rwyH = rwyY - turfTop;
  f.rbox(s, -rwyHU, rwyV0, -tdzOuter, rwyV1, turfTop, rwyH, rwyAsph);
  f.rbox(s, -tdzOuter, rwyV0, -tdzInner, rwyV1, turfTop, rwyH, tdzAsph);
  f.rbox(s, -tdzInner, rwyV0, tdzInner, rwyV1, turfTop, rwyH, rwyAsph);
  f.rbox(s, tdzInner, rwyV0, tdzOuter, rwyV1, turfTop, rwyH, tdzAsph);
  f.rbox(s, tdzOuter, rwyV0, rwyHU, rwyV1, turfTop, rwyH, rwyAsph);

  // Runway paint markings at `markY = 0.014` (`+0.002` above runway top, strictly disjoint rects)
  const wht = wc(PAINT_WHITE);
  const yel = wc(PAINT_YELLOW);
  // North edge stripe
  f.flat(s, -rwyHU + 0.02, rwyV0 + 0.014, rwyHU - 0.02, rwyV0 + 0.025, markY, wht);
  // South edge stripe split cleanly around the 2 connector mouths (`±0.86..±0.64`)
  const connL0 = -0.86 * uSc, connL1 = -0.64 * uSc;
  const connR0 = 0.64 * uSc, connR1 = 0.86 * uSc;
  f.flat(s, -rwyHU + 0.02, rwyV1 - 0.025, connL0 - 0.01, rwyV1 - 0.014, markY, wht);
  f.flat(s, connL1 + 0.01, rwyV1 - 0.025, connR0 - 0.01, rwyV1 - 0.014, markY, wht);
  f.flat(s, connR1 + 0.01, rwyV1 - 0.025, rwyHU - 0.02, rwyV1 - 0.014, markY, wht);

  // Piano keys (4 bars per threshold)
  for (const sgn of [-1, 1]) {
    const ku0 = sgn < 0 ? -rwyHU + 0.03 : rwyHU - 0.18 * uSc;
    const ku1 = sgn < 0 ? -rwyHU + 0.18 * uSc : rwyHU - 0.03;
    for (let k = 0; k < 4; k++) {
      const kv = rwyV - rwyHW * 0.72 + k * (rwyHW * 0.48);
      f.flat(s, ku0, kv - 0.018 * vSc, ku1, kv + 0.018 * vSc, markY, wht);
    }
    // Aiming point blocks flanking centerline
    const au0 = sgn < 0 ? -rwyHU * 0.71 : rwyHU * 0.60;
    const au1 = sgn < 0 ? -rwyHU * 0.60 : rwyHU * 0.71;
    for (const vSgn of [-1, 1]) {
      const av = rwyV + vSgn * rwyHW * 0.44;
      f.flat(s, au0, av - 0.026 * vSc, au1, av + 0.026 * vSc, markY, wht);
    }
  }
  // Centerline dashes
  for (let i = -3; i <= 3; i++) {
    const du = i * 0.30 * uSc;
    f.flat(s, du - 0.085 * uSc, rwyV - 0.011, du + 0.085 * uSc, rwyV + 0.011, markY, wht);
  }

  // Runway optics: crisp green thresholds (`3.28`), edge lights (`2.72`), PAPI (`3.65` red / `2.85` white)
  for (const sgn of [-1, 1]) {
    const tu = sgn * (rwyHU + 0.022);
    for (let k = 0; k < 4; k++) {
      const tv = rwyV - rwyHW * 0.68 + k * (rwyHW * 0.453);
      emitAirfieldLight(f, tu, tv, turfTop, OPTIC_GREEN, 3.28, active, wc, 0.024);
    }
  }
  for (let i = -4; i <= 4; i++) {
    const lu = i * 0.32 * uSc;
    emitAirfieldLight(f, lu, rwyV0 - 0.032, turfTop, OPTIC_EDGE, 2.72, active, wc, 0.022);
    if (!(lu > connL0 - 0.05 && lu < connL1 + 0.05) && !(lu > connR0 - 0.05 && lu < connR1 + 0.05)) {
      emitAirfieldLight(f, lu, rwyV1 + 0.032, turfTop, OPTIC_EDGE, 2.72, active, wc, 0.022);
    }
  }
  emitPapiBank(f, -0.96 * uSc, rwyV0 - 0.086 * vSc, turfTop, active, wc, 0.038);

  // 3. Connector taxiways (`v = rwyV1 .. apronV0`, `y = 0.008..0.011`) + blue taxiway lights (`3.32`)
  const apronV0 = -0.02 * vSc;
  const apronV1 = 0.44 * vSc;
  const taxiTop = 0.011;
  const taxiCol = wc(ASPHALT_TAXI);
  for (const [cu0, cu1] of [[connL0, connL1], [connR0, connR1]] as Array<[number, number]>) {
    f.rbox(s, cu0, rwyV1 + 0.002, cu1, apronV0 - 0.002, turfTop, taxiTop - turfTop, taxiCol);
    const cm = (cu0 + cu1) * 0.5;
    f.flat(s, cm - 0.010, rwyV1 + 0.012, cm + 0.010, apronV0 - 0.008, taxiTop + 0.002, yel);
    emitAirfieldLight(f, cu0 - 0.022, (rwyV1 + apronV0) * 0.5, turfTop, OPTIC_BLUE, 3.32, active, wc, 0.020);
    emitAirfieldLight(f, cu1 + 0.022, (rwyV1 + apronV0) * 0.5, turfTop, OPTIC_BLUE, 3.32, active, wc, 0.020);
  }

  // 4. Concrete Apron (`y = 0.008..0.012`) + Hangar Apron + Commuter Gate Stand Markings (`y = 0.014`)
  const apronU0 = -1.04 * uSc;
  const apronU1 = 0.96 * uSc;
  f.rbox(s, apronU0, apronV0, apronU1, apronV1, turfTop, rwyY - turfTop, wc(APRON_LIGHT));
  // Disjoint hangar concrete pad on west flank (`u <= -1.042`)
  f.rbox(s, -1.44 * uSc, apronV0, apronU0 - 0.002, 0.88 * vSc, turfTop, rwyY - turfTop, wc(APRON_MID));
  // Disjoint terminal & ATC concrete slab (`v = apronV1+0.002 .. 0.88`)
  f.rbox(s, apronU0, apronV1 + 0.002, 1.38 * uSc, 0.88 * vSc, turfTop, rwyY - turfTop, wc(APRON_MID));
  // Landside drop-off forecourt drive (`v = 0.882 .. 0.985`)
  f.rbox(s, -1.32 * uSc, 0.882 * vSc, 1.32 * uSc, 0.985 * vSc, turfTop, taxiTop - turfTop, wc(ASPHALT_FORECOURT));

  // Apron taxiway yellow centerline along EXACT `REGIONAL_AIRPORT_LAYOUT.apronV = 0.16` (split cleanly at 2 stands)
  const apV = L.apronV * vSc;
  const stand1U = -0.34 * uSc;
  const stand2U = 0.28 * uSc;
  f.flat(s, apronU0 + 0.06, apV - 0.010, stand1U - 0.025, apV + 0.010, markY, yel);
  f.flat(s, stand1U + 0.025, apV - 0.010, stand2U - 0.025, apV + 0.010, markY, yel);
  f.flat(s, stand2U + 0.025, apV - 0.010, apronU1 - 0.06, apV + 0.010, markY, yel);
  // Connector lead-ins onto apron taxiway
  f.flat(s, (connL0 + connL1) * 0.5 - 0.010, apronV0 + 0.01, (connL0 + connL1) * 0.5 + 0.010, apV - 0.015, markY, yel);
  f.flat(s, (connR0 + connR1) * 0.5 - 0.010, apronV0 + 0.01, (connR0 + connR1) * 0.5 + 0.010, apV - 0.015, markY, yel);
  // 2 commuter stand nose-in lead lines + stop T-bars + red safety markers
  const redPaint = wc(PAINT_SAFETY_RED);
  for (const su of [stand1U, stand2U]) {
    f.flat(s, su - 0.010, apV + 0.014, su + 0.010, apronV1 - 0.075, markY, yel);
    f.flat(s, su - 0.055, apronV1 - 0.070, su + 0.055, apronV1 - 0.055, markY, yel);
    f.flat(s, su - 0.14 * uSc, apronV1 - 0.036, su + 0.14 * uSc, apronV1 - 0.024, markY, redPaint);
  }

  // 5. Stone-and-Glass Regional Terminal (`u ∈ [-0.62, +0.62]`, `v ∈ [0.46, 0.85]`, base `y = rwyY`)
  const termY0 = rwyY;
  const wingL0 = -0.62 * uSc, wingL1 = -0.27 * uSc;
  const hallU0 = -0.25 * uSc, hallU1 = 0.25 * uSc;
  const wingR0 = 0.27 * uSc, wingR1 = 0.62 * uSc;
  const termV0 = 0.47 * vSc, termV1 = 0.84 * vSc;

  const stoneCol = wc(LIMESTONE_PALACE);
  const slateCol = wc(DARK_SLATE);
  const glassCol = wc(GLASS_TERMINAL);
  const trimCol = wc(NAUTICAL_WHITE);

  // Flanking stone wings (`0.02` gap from central glass hall bridged by recessed connector so zero coplanar faces!)
  for (const [wu0, wu1, sOff] of [[wingL0, wingL1, 1], [wingR0, wingR1, 2]] as Array<[number, number, number]>) {
    const wh = 0.165;
    f.rbox(s, wu0, termV0 + 0.02, wu1, termV1 - 0.02, termY0, wh, stoneCol, { top: wc(P.flatRoof[0]) });
    parapet(f, wu0, termV0 + 0.02, wu1, termV1 - 0.02, termY0 + wh, 0.016, 0.018, trimCol);
    // Airside (-v) & landside (+v) secondary terminal glazing (`0.160..0.192`)
    emitGlazedFace(f, (wu0 + wu1) * 0.5, termV0 + 0.02, 0, -1, -(wu1 - wu0) * 0.42, (wu1 - wu0) * 0.42, termY0 + 0.036, termY0 + wh - 0.026, {
      bays: 3,
      rows: 2,
      mullionCol: slateCol,
      glassCol,
      active,
      seed: seed + sOff * 31,
      eMin: 0.160,
      eMax: 0.192,
    });
    emitGlazedFace(f, (wu0 + wu1) * 0.5, termV1 - 0.02, 0, 1, -(wu1 - wu0) * 0.42, (wu1 - wu0) * 0.42, termY0 + 0.036, termY0 + wh - 0.026, {
      bays: 3,
      rows: 2,
      mullionCol: slateCol,
      glassCol,
      active,
      seed: seed + sOff * 37,
      eMin: 0.160,
      eMax: 0.192,
    });
    detail(f, () => {
      hvac(f, (wu0 + wu1) * 0.5, (termV0 + termV1) * 0.5, termY0 + wh, 0.09, 0.07, 0.032, wc(P.hvac));
    });
  }

  // Central double-height glazed concourse pavilion (`0.204..0.224` main 24/7 hall!)
  const hallH = 0.235;
  f.rbox(s, hallU0, termV0, hallU1, termV1, termY0, 0.032, stoneCol);
  f.rbox(s, hallU0, termV0, hallU1, termV1, termY0 + 0.032, hallH - 0.032, slateCol, { top: slateCol });
  const hallSpan = hallU1 - hallU0;
  emitGlazedFace(f, 0, termV0, 0, -1, -hallSpan * 0.47, hallSpan * 0.47, termY0 + 0.034, termY0 + hallH - 0.012, {
    bays: 5,
    rows: 2,
    mullionCol: slateCol,
    glassCol,
    active,
    seed: seed + 101,
    eMin: 0.204,
    eMax: 0.224,
    litProb: 0.90,
  });
  emitGlazedFace(f, 0, termV1, 0, 1, -hallSpan * 0.47, hallSpan * 0.47, termY0 + 0.034, termY0 + hallH - 0.012, {
    bays: 5,
    rows: 2,
    mullionCol: slateCol,
    glassCol,
    active,
    seed: seed + 107,
    eMin: 0.204,
    eMax: 0.224,
    litProb: 0.90,
  });
  // Cantilevered gull-wing white roof shell crowning central concourse
  const roofBase = termY0 + hallH;
  const rU0 = hallU0 - 0.06, rU1 = hallU1 + 0.06;
  const rV0 = termV0 - 0.04, rV1 = termV1 + 0.05;
  const rVm = (rV0 + rV1) * 0.5;
  f.quad(s, [rU0, roofBase + 0.018, rV1], [rU1, roofBase + 0.018, rV1], [rU1, roofBase + 0.058, rVm], [rU0, roofBase + 0.058, rVm], trimCol);
  f.quad(s, [rU1, roofBase + 0.018, rV0], [rU0, roofBase + 0.018, rV0], [rU0, roofBase + 0.058, rVm], [rU1, roofBase + 0.058, rVm], shade(trimCol, 0.95));
  f.rbox(s, rU0, rV0, rU1, rV1, roofBase, 0.018, slateCol, { top: trimCol });

  // Landside drop-off canopy (`+v`) + steady warm soffit wash (`2.60`)
  const canY = termY0 + 0.095;
  f.rbox(s, -0.28 * uSc, termV1 + 0.004, 0.28 * uSc, 0.93 * vSc, canY, 0.016, slateCol, { top: trimCol });
  if (active) {
    f.flat(e, -0.24 * uSc, termV1 + 0.02, 0.24 * uSc, 0.91 * vSc, canY - 0.002, SOFFIT_WARM, 2.60);
    f.rbox(e, -0.25 * uSc, 0.928 * vSc, 0.25 * uSc, 0.934 * vSc, canY + 0.003, 0.008, SOFFIT_WARM, { e: 2.60 });
  }
  detail(f, () => {
    for (const pu of [-0.22 * uSc, 0, 0.22 * uSc]) {
      f.box(m, pu, termY0, 0.905 * vSc, 0.012, canY - termY0, 0.012, wc(P.steel));
    }
  });

  // 6. Curved Steel Barrel GA Hangar (`u ∈ [-1.40, -0.76]`, `v ∈ [0.34, 0.84]`, opening airside toward `-v`)
  const hU0 = -1.40 * uSc, hU1 = -0.76 * uSc;
  const hV0 = 0.36 * vSc, hV1 = 0.84 * vSc;
  const hWallH = 0.092;
  const hRise = 0.135;
  f.rbox(s, hU0, hV0, hU1, hV1, termY0, hWallH, wc(APRON_MID));
  f.barrelV(m, hU0, hU1, hV0, hV1, termY0 + hWallH, hRise, wc(P.steel), 10, 0, wc(STEEL_RIB));
  // External arched steel ribs
  detail(f, () => {
    for (let k = 0; k <= 4; k++) {
      const rv = hV0 + (k / 4) * (hV1 - hV0);
      f.barrelV(m, hU0 - 0.004, hU1 + 0.004, rv - 0.007, rv + 0.007, termY0 + hWallH, hRise + 0.007, slateCol, 10);
    }
  });
  // Airside sliding hangar door + warm workshop lintel (`2.62`)
  const hUm = (hU0 + hU1) * 0.5;
  const hDoorHW = (hU1 - hU0) * 0.36;
  f.face(s, hUm, hV0, 0, -1, -hDoorHW, hDoorHW, termY0 + 0.006, termY0 + hWallH + 0.036, slateCol, 0, 0.004);
  if (active) {
    f.face(e, hUm, hV0, 0, -1, -hDoorHW * 0.88, hDoorHW * 0.88, termY0 + hWallH + 0.040, termY0 + hWallH + 0.056, SOFFIT_WARM, 2.62, 0.006);
  }

  // 7. Octagonal ATC Control Tower at EXACT `(atcU, atcV, atcRadarY)`
  emitAtcTower(f, L.atcU * uSc, L.atcV * vSc, termY0, L.atcRadarY, {
    hero: false,
    active,
    wc,
    seed: seed + 211,
  });

  // 8. Windsock Mast at EXACT `(windsockU, windsockV, windsockY)`
  emitWindsockMast(f, L.windsockU * uSc, L.windsockV * vSc, turfTop, L.windsockY, wc);

  // 9. Fine near-only airfield & curbside props (`detail()`)
  detail(f, () => {
    // Parked yellow baggage tug + 2 luggage carts on apron near west wing
    const tugU = -0.62 * uSc, tugV = 0.32 * vSc;
    f.box(m, tugU, termY0 + 0.004, tugV, 0.062, 0.022, 0.032, wc(TOUR_GOLD));
    f.box(f.b.g, tugU + 0.008, termY0 + 0.026, tugV, 0.026, 0.014, 0.028, wc(GLASS_TERMINAL));
    for (let c = 1; c <= 2; c++) {
      f.box(s, tugU - c * 0.068, termY0 + 0.004, tugV, 0.048, 0.024, 0.030, wc(APRON_LIGHT), { top: wc(NAVY_TRIM) });
    }
    // Curbside drop-off taxis
    car(f, -0.36 * uSc, 0.935 * vSc, true, wc(TOUR_GOLD), taxiTop);
    car(f, 0.02 * uSc, 0.935 * vSc, true, wc(P.cars[1]), taxiTop);
    car(f, 0.42 * uSc, 0.935 * vSc, true, wc(TOUR_GOLD), taxiTop);
    // Apron floodlight poles & landside curb lamps
    lampPost(f, -0.68 * uSc, 0.46 * vSc, termY0, 0.12, active);
    lampPost(f, 0.68 * uSc, 0.46 * vSc, termY0, 0.12, active);
    lampPost(f, -0.52 * uSc, 0.86 * vSc, termY0, 0.09, active);
    lampPost(f, 0.52 * uSc, 0.86 * vSc, termY0, 0.09, active);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 2. International Airport (`international_airport`, 5×3)                                    */
/* ------------------------------------------------------------------------------------------ */

function buildInternationalAirport(lot: Lot): void {
  const { f, hu, hv } = canonicalLongUFrame(lot);
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const boarded = lot.abandoned || lot.damaged;
  const active = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 163 + lot.ty * 79 + 31;

  const L = INTL_AIRPORT_LAYOUT;
  const uSc = Math.min(1, hu / 2.5);
  const vSc = Math.min(1, hv / 1.5);

  const turfTop = 0.008;
  const rwyY = L.runwayY; // 0.012
  const markY = rwyY + 0.002; // 0.014
  const taxiTop = 0.010;
  const taxiMarkY = 0.0125;

  const rwyV = L.runwayV * vSc;
  const rwyHW = L.runwayHalfW * vSc;
  const rwyHU = L.runwayHalfU * uSc;
  const rwyV0 = rwyV - rwyHW; // -1.22
  const rwyV1 = rwyV + rwyHW; // -0.54

  const rwyAsph = wc(ASPHALT_RUNWAY);
  const tdzAsph = wc(ASPHALT_TDZ);
  const taxiCol = wc(ASPHALT_TAXI);
  const wht = wc(PAINT_WHITE);
  const yel = wc(PAINT_YELLOW);
  const redPaint = wc(PAINT_SAFETY_RED);
  const shellWht = wc(NAUTICAL_WHITE);
  const shellCream = wc(CREAM_SHELL);
  const slateCol = wc(DARK_SLATE);
  const glassCol = wc(GLASS_TERMINAL);

  // 1. Airfield turf base (`y = 0..0.008`) + mowed north verge strip
  // [review-fix] turf pad and mown stripe removed: the terrain is already grass; the painted rectangle read as a lighter patch.

  // 2. Flagship wide runway (`u ∈ [-2.38, +2.38]`) + blast pads at ends (`[-2.47, -2.382]` & `[+2.382, +2.47]`)
  const blastOuter = Math.min(hu - 0.025, rwyHU + 0.095 * uSc);
  for (const sgn of [-1, 1]) {
    const bu0 = sgn < 0 ? -blastOuter : rwyHU + 0.002;
    const bu1 = sgn < 0 ? -rwyHU - 0.002 : blastOuter;
    if (bu1 - bu0 > 0.02) {
      f.rbox(s, bu0, rwyV0 + 0.02, bu1, rwyV1 - 0.02, turfTop, rwyY - turfTop, taxiCol);
      // Yellow blast-pad chevron bars at `markY = 0.014` (kept clear of outer threshold optics!)
      const chevIn = sgn < 0 ? bu0 + 0.008 : bu0 + 0.036;
      const chevOut = sgn < 0 ? bu1 - 0.036 : bu1 - 0.008;
      if (chevOut - chevIn > 0.012) {
        const bm = (chevIn + chevOut) * 0.5;
        const bw = (chevOut - chevIn) * 0.44;
        for (const cvOff of [-0.14 * vSc, 0.14 * vSc]) {
          const sDir = cvOff > 0 ? 1 : -1;
          f.quad(
            s,
            [bm - sgn * bw, markY, rwyV + cvOff],
            [bm + sgn * bw, markY, rwyV + cvOff - sDir * 0.07 * vSc],
            [bm + sgn * bw, markY, rwyV + cvOff - sDir * 0.10 * vSc],
            [bm - sgn * bw, markY, rwyV + cvOff - sDir * 0.03 * vSc],
            yel
          );
        }
      }
    }
  }

  // Main runway flush-split into 5 non-overlapping zones (`y = 0.008..0.012`)
  const tdzOut = rwyHU * 0.84;
  const tdzIn = rwyHU * 0.56;
  f.rbox(s, -rwyHU, rwyV0, -tdzOut, rwyV1, turfTop, rwyY - turfTop, rwyAsph);
  f.rbox(s, -tdzOut, rwyV0, -tdzIn, rwyV1, turfTop, rwyY - turfTop, tdzAsph);
  f.rbox(s, -tdzIn, rwyV0, tdzIn, rwyV1, turfTop, rwyY - turfTop, rwyAsph);
  f.rbox(s, tdzIn, rwyV0, tdzOut, rwyV1, turfTop, rwyY - turfTop, tdzAsph);
  f.rbox(s, tdzOut, rwyV0, rwyHU, rwyV1, turfTop, rwyY - turfTop, rwyAsph);

  // Runway paint markings (`markY = 0.014`, strictly disjoint!)
  f.flat(s, -rwyHU + 0.02, rwyV0 + 0.016, rwyHU - 0.02, rwyV0 + 0.028, markY, wht);
  // South runway edge stripe split around 3 connector mouths: west [-2.08..-1.84], mid [-0.24..+0.02], east [+1.84..+2.08]
  const cW0 = -2.08 * uSc, cW1 = -1.84 * uSc;
  const cM0 = -0.24 * uSc, cM1 = 0.02 * uSc;
  const cE0 = 1.84 * uSc, cE1 = 2.08 * uSc;
  f.flat(s, -rwyHU + 0.02, rwyV1 - 0.028, cW0 - 0.01, rwyV1 - 0.016, markY, wht);
  f.flat(s, cW1 + 0.01, rwyV1 - 0.028, cM0 - 0.01, rwyV1 - 0.016, markY, wht);
  f.flat(s, cM1 + 0.01, rwyV1 - 0.028, cE0 - 0.01, rwyV1 - 0.016, markY, wht);
  f.flat(s, cE1 + 0.01, rwyV1 - 0.028, rwyHU - 0.02, rwyV1 - 0.016, markY, wht);

  // 6 piano keys + aiming points + touchdown markers per end
  for (const sgn of [-1, 1]) {
    const ku0 = sgn < 0 ? -rwyHU + 0.04 : rwyHU - 0.22 * uSc;
    const ku1 = sgn < 0 ? -rwyHU + 0.22 * uSc : rwyHU - 0.04;
    for (let k = 0; k < 6; k++) {
      const kv = rwyV - rwyHW * 0.76 + k * (rwyHW * 0.304);
      f.flat(s, ku0, kv - 0.015 * vSc, ku1, kv + 0.015 * vSc, markY, wht);
    }
    const au0 = sgn < 0 ? -rwyHU * 0.76 : rwyHU * 0.64;
    const au1 = sgn < 0 ? -rwyHU * 0.64 : rwyHU * 0.76;
    for (const vSgn of [-1, 1]) {
      const av = rwyV + vSgn * rwyHW * 0.44;
      f.flat(s, au0, av - 0.032 * vSc, au1, av + 0.032 * vSc, markY, wht);
    }
  }
  // 11 centerline dashes
  for (let i = -5; i <= 5; i++) {
    const du = i * 0.36 * uSc;
    f.flat(s, du - 0.105 * uSc, rwyV - 0.012, du + 0.105 * uSc, rwyV + 0.012, markY, wht);
  }

  // Runway aviation optics: crisp `0.022..0.024` green thresholds (`3.28`), edge lights (`2.72`), twin PAPI (`3.65`/`2.85`)
  for (const sgn of [-1, 1]) {
    const tu = sgn * (rwyHU + 0.018);
    for (let k = 0; k < 6; k++) {
      const tv = rwyV - rwyHW * 0.75 + k * (rwyHW * 0.30);
      emitAirfieldLight(f, tu, tv, rwyY, OPTIC_GREEN, 3.28, active, wc, 0.024);
    }
  }
  for (let i = -6; i <= 6; i++) {
    const lu = i * 0.36 * uSc;
    emitAirfieldLight(f, lu, rwyV0 - 0.034, turfTop, OPTIC_EDGE, 2.72, active, wc, 0.022);
    const inMouth =
      (lu > cW0 - 0.06 && lu < cW1 + 0.06) ||
      (lu > cM0 - 0.06 && lu < cM1 + 0.06) ||
      (lu > cE0 - 0.06 && lu < cE1 + 0.06);
    if (!inMouth) {
      emitAirfieldLight(f, lu, rwyV1 + 0.034, turfTop, OPTIC_EDGE, 2.72, active, wc, 0.022);
    }
  }
  emitPapiBank(f, -1.72 * uSc, rwyV0 - 0.092 * vSc, turfTop, active, wc, 0.040);
  emitPapiBank(f, 1.72 * uSc, rwyV0 - 0.092 * vSc, turfTop, active, wc, 0.040);

  // 3. Parallel Taxiway (`v ∈ [-0.36, -0.14]`, `u ∈ [-2.08, +2.08]`) + 3 Rapid-Exit Connectors + 3 Apron Throats
  const pTaxV0 = -0.36 * vSc;
  const pTaxV1 = -0.14 * vSc;
  const pTaxVm = (pTaxV0 + pTaxV1) * 0.5; // -0.25
  f.rbox(s, cW0, pTaxV0, cE1, pTaxV1, turfTop, taxiTop - turfTop, taxiCol);

  // West & East straight rapid-exit connectors
  f.rbox(s, cW0, rwyV1 + 0.002, cW1, pTaxV0 - 0.002, turfTop, taxiTop - turfTop, taxiCol);
  f.rbox(s, cE0, rwyV1 + 0.002, cE1, pTaxV0 - 0.002, turfTop, taxiTop - turfTop, taxiCol);
  // Central angled rapid-exit connector (sweeping smoothly from runway to parallel taxiway!)
  const cMidBot0 = cM0, cMidBot1 = cM1;
  const cMidTop0 = 0.02 * uSc, cMidTop1 = 0.28 * uSc;
  f.quad(s, [cMidTop0, taxiTop, pTaxV0 - 0.002], [cMidTop1, taxiTop, pTaxV0 - 0.002], [cMidBot1, taxiTop, rwyV1 + 0.002], [cMidBot0, taxiTop, rwyV1 + 0.002], taxiCol);
  // Angled yellow centerline on rapid-exit connector
  const rxcB = (cMidBot0 + cMidBot1) * 0.5;
  const rxcT = (cMidTop0 + cMidTop1) * 0.5;
  f.quad(s, [rxcT - 0.011, taxiMarkY, pTaxV0 - 0.006], [rxcT + 0.011, taxiMarkY, pTaxV0 - 0.006], [rxcB + 0.011, taxiMarkY, rwyV1 + 0.012], [rxcB - 0.011, taxiMarkY, rwyV1 + 0.012], yel);

  // Parallel taxiway yellow centerline (split around connector & throat branches for zero overlap)
  const thUs = [-1.42 * uSc, 0.0 * uSc, 1.42 * uSc];
  f.flat(s, (cW0 + cW1) * 0.5 + 0.014, pTaxVm - 0.010, thUs[0] - 0.016, pTaxVm + 0.010, taxiMarkY, yel);
  f.flat(s, thUs[0] + 0.016, pTaxVm - 0.010, rxcT - 0.018, pTaxVm + 0.010, taxiMarkY, yel);
  f.flat(s, rxcT + 0.018, pTaxVm - 0.010, thUs[2] - 0.016, pTaxVm + 0.010, taxiMarkY, yel);
  f.flat(s, thUs[2] + 0.016, pTaxVm - 0.010, (cE0 + cE1) * 0.5 - 0.014, pTaxVm + 0.010, taxiMarkY, yel);
  f.flat(s, (cW0 + cW1) * 0.5 - 0.010, rwyV1 + 0.012, (cW0 + cW1) * 0.5 + 0.010, pTaxVm + 0.010, taxiMarkY, yel);
  f.flat(s, (cE0 + cE1) * 0.5 - 0.010, rwyV1 + 0.012, (cE0 + cE1) * 0.5 + 0.010, pTaxVm + 0.010, taxiMarkY, yel);

  // 3 Apron lead-in throats (`v = pTaxV1 .. apronV0`) + taxiway blue lights (`3.32`)
  const apronV0 = 0.02 * vSc;
  const apronV1 = 0.76 * vSc;
  for (const tu of thUs) {
    f.rbox(s, tu - 0.11 * uSc, pTaxV1 + 0.002, tu + 0.11 * uSc, apronV0 - 0.002, turfTop, taxiTop - turfTop, taxiCol);
    f.flat(s, tu - 0.010, pTaxVm + 0.014, tu + 0.010, apronV0 - 0.006, taxiMarkY, yel);
    emitAirfieldLight(f, tu - 0.132 * uSc, (pTaxV1 + apronV0) * 0.5, turfTop, OPTIC_BLUE, 3.32, active, wc, 0.020);
    emitAirfieldLight(f, tu + 0.132 * uSc, (pTaxV1 + apronV0) * 0.5, turfTop, OPTIC_BLUE, 3.32, active, wc, 0.020);
  }
  for (let i = -4; i <= 4; i++) {
    const bu = i * 0.44 * uSc;
    const inConn =
      (bu > cW0 - 0.05 && bu < cW1 + 0.05) ||
      (bu > cMidBot0 - 0.05 && bu < cMidTop1 + 0.05) ||
      (bu > cE0 - 0.05 && bu < cE1 + 0.05);
    if (!inConn) {
      emitAirfieldLight(f, bu, pTaxV0 - 0.024, turfTop, OPTIC_BLUE, 3.32, active, wc, 0.020);
    }
  }

  // 4. Expansive Concrete Apron (`u ∈ [-1.88, +1.84]`, `v ∈ [0.02, 0.76]`, `y = 0.008..0.012`)
  const apronU0 = -1.88 * uSc;
  const apronU1 = 1.84 * uSc;
  f.rbox(s, apronU0, apronV0, apronU1, apronV1 - 0.10 * vSc, turfTop, rwyY - turfTop, wc(APRON_LIGHT));
  // Ground service lane strip along concourse edge (disjoint in v)
  f.rbox(s, apronU0, apronV1 - 0.098 * vSc, apronU1, apronV1, turfTop, rwyY - turfTop, wc(APRON_MID));
  // Terminal concrete plinth pad (`v = 0.762..1.34`)
  f.rbox(s, -1.84 * uSc, apronV1 + 0.002, 1.82 * uSc, 1.34 * vSc, turfTop, rwyY - turfTop, wc(APRON_MID));
  // Landside departures roadway (`v = 1.342..1.485`)
  f.rbox(s, -2.32 * uSc, 1.342 * vSc, 2.32 * uSc, 1.485 * vSc, turfTop, taxiTop - turfTop, wc(ASPHALT_FORECOURT));
  // Dashed white lane divider along departures road
  for (let i = -5; i <= 5; i++) {
    const du = i * 0.38 * uSc;
    f.flat(s, du - 0.08 * uSc, 1.410 * vSc, du + 0.08 * uSc, 1.422 * vSc, taxiMarkY, wht);
  }

  // Apron taxiway yellow centerline along EXACT `INTL_AIRPORT_LAYOUT.apronV = 0.24` (split cleanly at 4 widebody gates!)
  const apV = L.apronV * vSc;
  const gateUs = [-1.32 * uSc, -0.46 * uSc, 0.40 * uSc, 1.26 * uSc];
  let prevU = apronU0 + 0.08;
  for (const gu of gateUs) {
    f.flat(s, prevU, apV - 0.010, gu - 0.024, apV + 0.010, markY, yel);
    prevU = gu + 0.024;
  }
  f.flat(s, prevU, apV - 0.010, apronU1 - 0.08, apV + 0.010, markY, yel);

  // 4 Widebody Nose-In Gate Stand Markings + 4 Enclosed Glass Jet Bridges!
  for (let gi = 0; gi < gateUs.length; gi++) {
    const gu = gateUs[gi];
    // Yellow gate lead-in + stop bar + red clearance box on concrete apron
    f.flat(s, gu - 0.010, apV + 0.016, gu + 0.010, 0.56 * vSc, markY, yel);
    f.flat(s, gu - 0.075 * uSc, 0.565 * vSc, gu + 0.075 * uSc, 0.580 * vSc, markY, yel);
    f.flat(s, gu - 0.24 * uSc, 0.625 * vSc, gu + 0.24 * uSc, 0.638 * vSc, markY, redPaint);

    // Enclosed Glass Jet Bridge connecting concourse (`v = 0.78`) to widebody boarding door (`v = 0.50`, offset slightly left of nose)
    const rotU = gu - 0.14 * uSc;
    const jbY0 = rwyY + 0.082;
    const jbY1 = rwyY + 0.144;
    // Concourse rotunda pier (`v = 0.76`)
    f.cyl(s, rotU, rwyY, 0.76 * vSc, 0.048, jbY1 - rwyY + 0.014, shellCream, 8);
    // Jetway tunnel span (`v = 0.52..0.72`)
    f.rbox(s, rotU - 0.032, 0.52 * vSc, rotU + 0.032, 0.72 * vSc, jbY0, 0.012, shellWht);
    f.rbox(s, rotU - 0.034, 0.52 * vSc, rotU + 0.034, 0.72 * vSc, jbY1 - 0.012, 0.012, shellWht);
    // Glazed side walls of jet bridge (`f.b.g`, `0.172..0.188`)
    const jbCol = dayGlassTint(glassCol, COOL_LIT, active, 0.14);
    const jbE = active ? 0.178 : 0;
    f.face(g, rotU - 0.031, 0.62 * vSc, -1, 0, -0.095 * vSc, 0.095 * vSc, jbY0 + 0.012, jbY1 - 0.012, jbCol, jbE, 0.001);
    f.face(g, rotU + 0.031, 0.62 * vSc, 1, 0, -0.095 * vSc, 0.095 * vSc, jbY0 + 0.012, jbY1 - 0.012, jbCol, jbE, 0.001);
    // Angled aircraft boarding cab & dark accordion bumper turning toward nose stand
    f.rbox(s, rotU - 0.032, 0.48 * vSc, rotU + 0.056, 0.518 * vSc, jbY0, jbY1 - jbY0, slateCol, { top: shellWht });
    // Support wheel bogie column (`detail()`)
    detail(f, () => {
      f.cyl(m, rotU, rwyY, 0.55 * vSc, 0.010, jbY0 - rwyY, wc(P.steel), 6);
      f.box(s, rotU, rwyY, 0.55 * vSc, 0.052, 0.014, 0.022, slateCol);
    });
  }

  // 5. Sculptural Undulating Wave-Shell White Concourse Terminal (`u ∈ [-1.72, +1.68]`, `v ∈ [0.78, 1.30]`)
  const tU0 = -1.72 * uSc;
  const tU1 = 1.68 * uSc;
  const tV0 = 0.78 * vSc;
  const tV1 = 1.29 * vSc;
  const termBaseY = rwyY;
  const wallTopY = termBaseY + 0.255;

  // Plinth & structural core behind curtain wall (inset slightly from glazing faces so zero coplanar conflict!)
  f.rbox(s, tU0, tV0, tU1, tV1, termBaseY, 0.034, wc(TRAVERTINE));
  f.rbox(s, tU0 + 0.008, tV0 + 0.008, tU1 - 0.008, tV1 - 0.008, termBaseY + 0.034, wallTopY - termBaseY - 0.034, slateCol);

  // Double-height reflective curtain walls on all 4 facades (`f.b.g`, `lodNear` mullions, `farOnly` ribbon!)
  const tSpanU = tU1 - tU0;
  const tSpanV = tV1 - tV0;
  const tMidU = (tU0 + tU1) * 0.5;
  const tMidV = (tV0 + tV1) * 0.5;
  const concourseBays = 8;
  emitGlazedFace(f, tMidU, tV0, 0, -1, -tSpanU * 0.49, tSpanU * 0.49, termBaseY + 0.036, wallTopY - 0.004, {
    bays: concourseBays * 2,
    rows: 2,
    mullionCol: slateCol,
    glassCol,
    active,
    seed: seed + 301,
    eMin: 0.202,
    eMax: 0.224,
    litProb: 0.84,
  });
  emitGlazedFace(f, tMidU, tV1, 0, 1, -tSpanU * 0.49, tSpanU * 0.49, termBaseY + 0.036, wallTopY - 0.004, {
    bays: concourseBays * 2,
    rows: 2,
    mullionCol: slateCol,
    glassCol,
    active,
    seed: seed + 307,
    eMin: 0.202,
    eMax: 0.224,
    litProb: 0.84,
  });

  // Crisp rhythmic 3D vertical limestone/aluminum structural piers (9 columns proud +0.006 of glass face) +
  // disjoint horizontal mezzanine transom dividers so front & airside concourse read with crisp cadence day & night!
  {
    const pierCol = wc(TRAVERTINE_PALE);
    const alumCol = wc(P.steel);
    const pierW = 0.056 * uSc;
    const pierHW = pierW * 0.5;
    const pierSpanU0 = tU0 + 0.032 * uSc;
    const pierSpanU1 = tU1 - 0.032 * uSc;
    const pierStep = (pierSpanU1 - pierSpanU0) / concourseBays;
    const pierY0 = termBaseY + 0.034;
    const pierH = wallTopY - pierY0;
    const transY = termBaseY + 0.148; // clears both departures canopy top (0.155) & jet-bridge rotunda top (0.170)!
    const transH = 0.020;

    for (let i = 0; i <= concourseBays; i++) {
      const pu = pierSpanU0 + i * pierStep;
      // Front (+v) pier: starts at tV1 + 0.006 (0.002 clear of glass face at tV1 + 0.004!) -> tV1 + 0.028
      f.rbox(s, pu - pierHW, tV1 + 0.006, pu + pierHW, tV1 + 0.028, pierY0, pierH, pierCol, { top: shellWht });
      // Airside (-v) pier: tV0 - 0.028 .. tV0 - 0.006
      f.rbox(s, pu - pierHW, tV0 - 0.028, pu + pierHW, tV0 - 0.006, pierY0, pierH, pierCol, { top: shellWht });

      // Horizontal aluminum mezzanine transom beam cleanly bridging the bay strictly between adjacent piers
      if (i < concourseBays) {
        const segU0 = pu + pierHW + 0.002;
        const segU1 = pu + pierStep - pierHW - 0.002;
        if (segU1 - segU0 > 0.02) {
          f.rbox(m, segU0, tV1 + 0.006, segU1, tV1 + 0.020, transY, transH, alumCol, { top: shellWht });
          f.rbox(m, segU0, tV0 - 0.020, segU1, tV0 - 0.006, transY, transH, alumCol, { top: shellWht });
        }
      }
    }
  }
  emitGlazedFace(f, tU0, tMidV, -1, 0, -tSpanV * 0.46, tSpanV * 0.46, termBaseY + 0.036, wallTopY - 0.004, {
    bays: 4,
    rows: 2,
    mullionCol: slateCol,
    glassCol,
    active,
    seed: seed + 311,
    eMin: 0.162,
    eMax: 0.194,
  });
  emitGlazedFace(f, tU1, tMidV, 1, 0, -tSpanV * 0.46, tSpanV * 0.46, termBaseY + 0.036, wallTopY - 0.004, {
    bays: 4,
    rows: 2,
    mullionCol: slateCol,
    glassCol,
    active,
    seed: seed + 313,
    eMin: 0.162,
    eMax: 0.194,
  });

  // Dramatic 3-Crest Undulating Wave-Shell White Roof cantilevered over concourse!
  const shellU0 = tU0 - 0.08 * uSc;
  const shellU1 = tU1 + 0.08 * uSc;
  const shellV0 = tV0 - 0.055 * vSc;
  const shellV1 = tV1 + 0.065 * vSc;
  const shellSegs = 16;
  const shellThick = 0.026;
  const waveY = (uNorm: number): number => {
    // 3 sculpted crests: central flagship peak (uNorm = 0) + flanking wing crests (uNorm ≈ ±0.78)
    const c = 0.5 + 0.5 * Math.cos(uNorm * Math.PI * 2.5);
    const centerBoost = Math.exp(-uNorm * uNorm * 4.5) * 0.055;
    return wallTopY + 0.015 + c * 0.095 + centerBoost;
  };
  const vProfile = [0, 0.25, 0.5, 0.75, 1.0];
  const vArch = (vf: number): number => Math.sin(vf * Math.PI) * 0.068;

  for (let i = 0; i < shellSegs; i++) {
    const f0 = i / shellSegs;
    const f1 = (i + 1) / shellSegs;
    const ua = shellU0 + f0 * (shellU1 - shellU0);
    const ub = shellU0 + f1 * (shellU1 - shellU0);
    const unA = f0 * 2 - 1;
    const unB = f1 * 2 - 1;
    const yaBase = waveY(unA);
    const ybBase = waveY(unB);

    for (let j = 0; j < vProfile.length - 1; j++) {
      const va = shellV0 + vProfile[j] * (shellV1 - shellV0);
      const vb = shellV0 + vProfile[j + 1] * (shellV1 - shellV0);
      const archA = vArch(vProfile[j]);
      const archB = vArch(vProfile[j + 1]);
      const ya0 = yaBase + archA, ya1 = yaBase + archB;
      const yb0 = ybBase + archA, yb1 = ybBase + archB;
      const roofCol = j === 1 || j === 2 ? shellWht : shellCream;
      // Top shell surface (upward normal)
      f.quad(s, [ua, ya1 + shellThick, vb], [ub, yb1 + shellThick, vb], [ub, yb0 + shellThick, va], [ua, ya0 + shellThick, va], roofCol);
      // Shaded soffit surface (downward normal)
      f.quad(s, [ua, ya0, va], [ub, yb0, va], [ub, yb1, vb], [ua, ya1, vb], shade(shellCream, 0.86));
      // Front & rear wave fascia edges
      if (j === 0) {
        f.quad(s, [ub, yb0, va], [ua, ya0, va], [ua, ya0 + shellThick, va], [ub, yb0 + shellThick, va], slateCol);
      }
      if (j === vProfile.length - 2) {
        f.quad(s, [ua, ya1, vb], [ub, yb1, vb], [ub, yb1 + shellThick, vb], [ua, ya1 + shellThick, vb], slateCol);
      }
      // Subtle translucent clerestory skylight glazing tucked under wave crests (clamped to concourse u span)
      const cuA = Math.max(tU0, ua);
      const cuB = Math.min(tU1, ub);
      if (cuB > cuA + 1e-4) {
        if (j === 0 && ya0 > wallTopY + 0.015) {
          f.quad(
            g,
            [cuB, wallTopY, tV0 - 0.002],
            [cuA, wallTopY, tV0 - 0.002],
            [cuA, ya0, tV0 - 0.002],
            [cuB, yb0, tV0 - 0.002],
            dayGlassTint(glassCol, WARM_LIT, active, 0.14),
            active ? 0.214 : 0
          );
        }
        if (j === vProfile.length - 2 && ya1 > wallTopY + 0.015) {
          f.quad(
            g,
            [cuA, wallTopY, tV1 + 0.002],
            [cuB, wallTopY, tV1 + 0.002],
            [cuB, yb1, tV1 + 0.002],
            [cuA, ya1, tV1 + 0.002],
            dayGlassTint(glassCol, WARM_LIT, active, 0.14),
            active ? 0.214 : 0
          );
        }
      }
    }
    // End gables closing the undulating wave shell cleanly at i=0 and i=shellSegs-1
    if (i === 0 || i === shellSegs - 1) {
      const ue = i === 0 ? ua : ub;
      const ye = i === 0 ? yaBase : ybBase;
      for (let j = 0; j < vProfile.length - 1; j++) {
        const va = shellV0 + vProfile[j] * (shellV1 - shellV0);
        const vb = shellV0 + vProfile[j + 1] * (shellV1 - shellV0);
        const y0e = ye + vArch(vProfile[j]);
        const y1e = ye + vArch(vProfile[j + 1]);
        if (i === 0) {
          f.quad(s, [ue, y0e, va], [ue, y1e, vb], [ue, y1e + shellThick, vb], [ue, y0e + shellThick, va], slateCol);
        } else {
          f.quad(s, [ue, y1e, vb], [ue, y0e, va], [ue, y0e + shellThick, va], [ue, y1e + shellThick, vb], slateCol);
        }
      }
    }
  }

  // Landside Departures Drop-Off Canopy (`+v`, `u ∈ [-1.18, +1.14]`, `v ∈ [1.294, 1.43]`) + warm soffit wash (`2.60`)
  const depY = termBaseY + 0.125;
  f.rbox(s, -1.18 * uSc, tV1 + 0.004, 1.14 * uSc, 1.425 * vSc, depY, 0.018, slateCol, { top: shellWht });
  if (active) {
    f.flat(e, -1.12 * uSc, tV1 + 0.02, 1.08 * uSc, 1.40 * vSc, depY - 0.002, SOFFIT_WARM, 2.60);
    f.rbox(e, -1.14 * uSc, 1.423 * vSc, 1.10 * uSc, 1.430 * vSc, depY + 0.004, 0.009, SOFFIT_WARM, { e: 2.60 });
  }
  detail(f, () => {
    for (let i = -3; i <= 3; i++) {
      const pu = i * 0.34 * uSc;
      f.box(m, pu, termBaseY, 1.39 * vSc, 0.014, depY - termBaseY, 0.014, wc(P.steel));
    }
  });

  // 6. Iconic Tall Tapered Hero ATC Control Tower at EXACT `(atcU = 2.18, atcV = 0.25, atcRadarY = 0.94)`
  // Concrete tower apron pad on east corner
  f.rbox(s, 1.88 * uSc, 0.02 * vSc, 2.45 * uSc, 1.32 * vSc, turfTop, rwyY - turfTop, wc(APRON_MID));
  emitAtcTower(f, L.atcU * uSc, L.atcV * vSc, termBaseY, L.atcRadarY, {
    hero: true,
    active,
    wc,
    seed: seed + 401,
  });
  // Airport Rescue/Fire Station annex in east corner behind ATC (`u ∈ [1.94, 2.40]`, `v ∈ [0.68, 1.14]`)
  f.rbox(s, 1.94 * uSc, 0.68 * vSc, 2.40 * uSc, 1.14 * vSc, termBaseY, 0.115, wc(APRON_LIGHT));
  f.rbox(s, 1.936 * uSc, 0.676 * vSc, 2.404 * uSc, 1.144 * vSc, termBaseY + 0.115, 0.022, wc(CRIMSON), { top: wc(P.flatRoof[0]) });
  for (const bv of [0.80 * vSc, 1.02 * vSc]) {
    f.face(s, 1.94 * uSc, bv, -1, 0, -0.068 * vSc, 0.068 * vSc, termBaseY + 0.006, termBaseY + 0.095, slateCol, 0, 0.004);
  }

  // 7. West-Corner Maintenance Hangar + Twin White Aviation Fuel Tanks
  f.rbox(s, -2.45 * uSc, 0.14 * vSc, -1.90 * uSc, 1.32 * vSc, turfTop, rwyY - turfTop, wc(APRON_MID));
  const mhU0 = -2.42 * uSc, mhU1 = -1.94 * uSc;
  const mhV0 = 0.22 * vSc, mhV1 = 0.84 * vSc;
  f.rbox(s, mhU0, mhV0, mhU1, mhV1, termBaseY, 0.115, wc(APRON_LIGHT));
  f.barrelU(m, mhU0, mhU1, mhV0, mhV1, termBaseY + 0.115, 0.145, wc(P.steel), 10, 0, wc(STEEL_RIB));
  f.face(s, mhU1, (mhV0 + mhV1) * 0.5, 1, 0, -0.22 * vSc, 0.22 * vSc, termBaseY + 0.008, termBaseY + 0.165, slateCol, 0, 0.004);
  if (active) {
    f.face(e, mhU1, (mhV0 + mhV1) * 0.5, 1, 0, -0.19 * vSc, 0.19 * vSc, termBaseY + 0.170, termBaseY + 0.188, SOFFIT_WARM, 2.62, 0.006);
  }
  detail(f, () => {
    for (let k = 0; k <= 4; k++) {
      const ru = mhU0 + (k / 4) * (mhU1 - mhU0);
      f.barrelU(m, ru - 0.007, ru + 0.007, mhV0 - 0.004, mhV1 + 0.004, termBaseY + 0.115, 0.151, slateCol, 10);
    }
  });

  // 2 Cylindrical White Aviation Fuel Tanks (`v = 1.10`) with navy hazard band & containment bund
  parapet(f, -2.42 * uSc, 0.92 * vSc, -1.92 * uSc, 1.28 * vSc, termBaseY, 0.022, 0.018, wc(APRON_JOINT));
  for (const fu of [-2.29 * uSc, -2.05 * uSc]) {
    const fv = 1.10 * vSc;
    f.cyl(s, fu, termBaseY, fv, 0.092 * uSc, 0.132, shellWht, 10, 0.092 * uSc, shellCream);
    f.cyl(s, fu, termBaseY + 0.078, fv, 0.094 * uSc, 0.020, wc(NAVY_TRIM), 10, 0.094 * uSc);
  }

  // 8. Windsock Mast at EXACT `(windsockU = -2.22, windsockV = -0.34, windsockY = 0.15)`
  emitWindsockMast(f, L.windsockU * uSc, L.windsockV * vSc, turfTop, L.windsockY, wc);

  // 9. Fine near-only props (`detail()`)
  detail(f, () => {
    // Curbside taxis & airport shuttles along departures roadway
    for (const [cu, col] of [
      [-1.10 * uSc, TOUR_GOLD],
      [-0.48 * uSc, P.cars[1]],
      [0.16 * uSc, TOUR_GOLD],
      [0.78 * uSc, NAVY_TRIM],
      [1.36 * uSc, P.cars[0]],
    ] as Array<[number, RGB]>) {
      car(f, cu, 1.448 * vSc, true, wc(col), taxiTop);
    }
    // Apron floodlight towers & curb lamps
    for (const lu of [-1.64 * uSc, -0.88 * uSc, 0.0 * uSc, 0.88 * uSc, 1.64 * uSc]) {
      lampPost(f, lu, 0.74 * vSc, termBaseY, 0.135, active);
    }
    for (const lu of [-1.42 * uSc, 1.42 * uSc]) {
      lampPost(f, lu, 1.32 * vSc, termBaseY, 0.10, active);
    }
    // Baggage tugs near gates
    for (const gu of [-0.90 * uSc, 0.84 * uSc]) {
      f.box(m, gu, termBaseY + 0.004, 0.67 * vSc, 0.064, 0.022, 0.032, wc(TOUR_GOLD));
      f.box(s, gu + 0.072, termBaseY + 0.004, 0.67 * vSc, 0.048, 0.024, 0.030, wc(APRON_LIGHT));
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 3. Coastal Cruise Terminal (`cruise_terminal`, 3×2)                                        */
/* ------------------------------------------------------------------------------------------ */

function buildCruiseTerminal(lot: Lot): void {
  const rot = pickCruiseRot(lot);
  const frontIsWater = lot.waterWorld[rot];
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const boarded = lot.abandoned || lot.damaged;
  const active = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 149 + lot.ty * 67 + 43;

  const L = CRUISE_TERMINAL_LAYOUT;
  const uSc = Math.min(1, hu / 1.5);
  const vSc = Math.min(1, hv / 1.0);

  const wht = wc(NAUTICAL_WHITE);
  const cream = wc(CREAM_SHELL);
  const navy = wc(NAVY_TRIM);
  const teal = wc(MARINE_TEAL);
  const tealRoof = wc(TEAL);
  const teakCol = wc(TEAK);
  const trav = wc(TRAVERTINE);
  const glassCol = wc(GLASS_TERMINAL);
  const slateCol = wc(DARK_SLATE);

  const quayTop = 0.014;
  const coachSplitV = -0.62 * vSc;

  // 1. Disjoint landward coach bay asphalt (`-v`) + travertine waterfront promenade (`+v`)
  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, coachSplitV - 0.002, wc(ASPHALT_FORECOURT), 0, 0.011);
  pad(f, -hu + 0.01, coachSplitV, hu - 0.01, hv - 0.01, trav, 0, quayTop);

  // Coach lay-by bay markings (`y = 0.013`) along landward `-v` street edge
  for (let i = -1; i <= 1; i++) {
    const bu = i * 0.56 * uSc;
    f.flat(s, bu - 0.22 * uSc, -hv + 0.04, bu + 0.22 * uSc, -hv + 0.055, 0.013, wc(PAINT_WHITE));
    f.flat(s, bu - 0.22 * uSc, coachSplitV - 0.035, bu + 0.22 * uSc, coachSplitV - 0.020, 0.013, wc(PAINT_YELLOW));
  }

  // Raised teak waterfront promenade deck ribbon (`y = 0.014..0.017`)
  f.rbox(s, -1.28 * uSc, 0.58 * vSc, 1.28 * uSc, 0.86 * vSc, quayTop, 0.003, teakCol);

  // 2. Landward 3-Bay Vaulted Nautical Wave-Sail White Terminal Hall (`u ∈ [-0.88, +1.28]`, `v ∈ [-0.46, +0.48]`)
  const hallU0 = -0.88 * uSc;
  const hallU1 = 1.28 * uSc;
  const hallV0 = -0.46 * vSc;
  const hallV1 = 0.48 * vSc;
  const hallMidV = (hallV0 + hallV1) * 0.5;
  const bayCount = 3;
  const baySpan = (hallU1 - hallU0) / bayCount;
  const bayGap = 0.024 * uSc;
  const bayWallH = 0.21;
  const bayRise = 0.115;

  // Base navy-and-travertine podium under entire terminal hall (`y = 0.014..0.046`)
  f.rbox(s, hallU0, hallV0, hallU1, hallV1, quayTop, 0.032, navy, { top: trav });

  for (let b = 0; b < bayCount; b++) {
    const bu0 = hallU0 + b * baySpan + (b === 0 ? 0 : bayGap * 0.5);
    const bu1 = hallU0 + (b + 1) * baySpan - (b === bayCount - 1 ? 0 : bayGap * 0.5);
    const bm = (bu0 + bu1) * 0.5;
    const bw = bu1 - bu0;

    // Recessed marine-teal structural connector pier between bays (zero coplanar overlap!)
    if (b > 0) {
      const pu0 = hallU0 + b * baySpan - bayGap * 0.5 + 0.002;
      const pu1 = hallU0 + b * baySpan + bayGap * 0.5 - 0.002;
      f.rbox(s, pu0, hallV0 + 0.03, pu1, hallV1 - 0.03, quayTop + 0.032, bayWallH - 0.015, teal);
    }

    // Main bay structural body (inset `0.006` from glass curtain faces)
    f.rbox(s, bu0 + 0.006, hallV0 + 0.006, bu1 - 0.006, hallV1 - 0.006, quayTop + 0.032, bayWallH, cream);

    // Panoramic waterfront glass curtain wall (`+v`, `0.204..0.224` 24/7 main concourse!)
    emitGlazedFace(f, bm, hallV1, 0, 1, -bw * 0.46, bw * 0.46, quayTop + 0.036, quayTop + 0.032 + bayWallH - 0.006, {
      bays: 4,
      rows: 2,
      mullionCol: navy,
      glassCol,
      active,
      seed: seed + b * 41,
      eMin: 0.204,
      eMax: 0.224,
      litProb: 0.90,
    });
    // Landward customs glazing (`-v`, `0.162..0.194`)
    emitGlazedFace(f, bm, hallV0, 0, -1, -bw * 0.44, bw * 0.44, quayTop + 0.036, quayTop + 0.032 + bayWallH - 0.014, {
      bays: 4,
      rows: 2,
      mullionCol: navy,
      glassCol,
      active,
      seed: seed + b * 47 + 5,
      eMin: 0.162,
      eMax: 0.194,
    });

    // Vaulted Nautical Wave-Sail Roof arching across `u`, projecting slightly waterward (`+v`)
    const roofY = quayTop + 0.032 + bayWallH;
    const isCenter = b === 1;
    const rise = isCenter ? bayRise * 1.22 : bayRise;
    f.barrelV(s, bu0 - 0.010, bu1 + 0.010, hallV0 - 0.025, hallV1 + 0.045, roofY, rise, wht, 10, 0, teal);
    // Crisp navy nautical prow rib at front (`+v`) & rear (`-v`) vault edges
    f.barrelV(m, bu0 - 0.012, bu1 + 0.012, hallV1 + 0.036, hallV1 + 0.052, roofY, rise + 0.006, navy, 10);
    f.barrelV(m, bu0 - 0.012, bu1 + 0.012, hallV0 - 0.032, hallV0 - 0.018, roofY, rise + 0.006, navy, 10);

    // Glazed arched tympanum infill proudly facing waterward sail arch (`f.b.g`, `0.004` proud of `hallV1 + 0.045`)
    archFace(f, g, bm, hallV1 + 0.045, 0, 1, 0, bw * 0.42, roofY, roofY + rise * 0.85, dayGlassTint(glassCol, WARM_LIT, active, 0.14), active ? 0.214 : 0, 0.004, 6);
  }
  // End flank clerestory glazing (`-u` & `+u`)
  emitGlazedFace(f, hallU0, hallMidV, -1, 0, -(hallV1 - hallV0) * 0.38, (hallV1 - hallV0) * 0.38, quayTop + 0.044, quayTop + 0.032 + bayWallH - 0.02, {
    bays: 3,
    rows: 2,
    mullionCol: navy,
    glassCol,
    active,
    seed: seed + 163,
    eMin: 0.160,
    eMax: 0.190,
  });
  emitGlazedFace(f, hallU1, hallMidV, 1, 0, -(hallV1 - hallV0) * 0.38, (hallV1 - hallV0) * 0.38, quayTop + 0.044, quayTop + 0.032 + bayWallH - 0.02, {
    bays: 3,
    rows: 2,
    mullionCol: navy,
    glassCol,
    active,
    seed: seed + 167,
    eMin: 0.160,
    eMax: 0.190,
  });

  // Customs street portico canopy on `-v` + steady warm soffit wash (`2.60`)
  const portY = quayTop + 0.118;
  f.rbox(s, -0.34 * uSc, -0.60 * vSc, 0.74 * uSc, hallV0 - 0.004, portY, 0.018, navy, { top: wht });
  if (active) {
    f.flat(e, -0.30 * uSc, -0.58 * vSc, 0.70 * uSc, hallV0 - 0.014, portY - 0.002, SOFFIT_WARM, 2.60);
    f.rbox(e, -0.31 * uSc, -0.606 * vSc, 0.71 * uSc, -0.598 * vSc, portY + 0.004, 0.008, SOFFIT_WARM, { e: 2.60 });
  }
  detail(f, () => {
    for (const pu of [-0.26 * uSc, 0.20 * uSc, 0.66 * uSc]) {
      f.box(m, pu, quayTop, -0.57 * vSc, 0.016, portY - quayTop, 0.016, wht);
    }
  });

  // 3. Harbor Clock & Observation Tower at EXACT `(clockTowerU, clockTowerV, clockTowerH)`
  const ctU = L.clockTowerU * uSc;
  const ctV = L.clockTowerV * vSc;
  const ctH = L.clockTowerH; // 0.58
  const ctBaseR = 0.112 * uSc;
  // Base navy plinth + stacked white lower tower (zero overlapping boxes)
  f.rbox(s, ctU - ctBaseR - 0.004, ctV - ctBaseR - 0.004, ctU + ctBaseR + 0.004, ctV + ctBaseR + 0.004, quayTop, 0.032, navy);
  f.rbox(s, ctU - ctBaseR, ctV - ctBaseR, ctU + ctBaseR, ctV + ctBaseR, quayTop + 0.032, 0.143, wht, { top: trav });
  // Mid shaft with marine-teal observation accents
  const ctMidR = 0.092 * uSc;
  f.rbox(s, ctU - ctMidR, ctV - ctMidR, ctU + ctMidR, ctV + ctMidR, quayTop + 0.175, 0.175, cream, { top: wht });
  // Clock belfry chamber (`y = 0.364..0.478`) with 4 illuminated clock faces (`e = 2.78`)
  const clkY0 = quayTop + 0.350;
  const clkH = 0.114;
  const ctTopR = 0.102 * uSc;
  f.rbox(s, ctU - ctTopR, ctV - ctTopR, ctU + ctTopR, ctV + ctTopR, clkY0, clkH, wht, { top: navy });
  const clkMidY = clkY0 + clkH * 0.52;
  const clkRad = 0.044 * uSc;
  clockFace(f, ctU, ctV + ctTopR, 0, 1, clkMidY, clkRad, active);
  clockFace(f, ctU, ctV - ctTopR, 0, -1, clkMidY, clkRad, active);
  clockFace(f, ctU + ctTopR, ctV, 1, 0, clkMidY, clkRad, active);
  clockFace(f, ctU - ctTopR, ctV, -1, 0, clkMidY, clkRad, active);
  // Nautical marine-teal cupola & gold finial reaching EXACT `clockTowerH = 0.58`
  const cupY = clkY0 + clkH;
  const cupR = ctTopR * 0.92;
  f.dome(s, ctU, cupY, ctV, cupR, tealRoof, 10, 4, 0.72);
  const finY = cupY + cupR * 0.72;
  const finH = Math.max(0.025, ctH - finY);
  f.cyl(m, ctU, finY, ctV, 0.008, finH, wc(TOUR_GOLD), 6, 0.002);

  // 4. Seawall Coping + Waterward Cruise Berth Pier (`frontIsWater === true`) vs Crisp Dry Promenade
  const gwU1 = -0.34 * uSc;
  const gwU2 = 0.62 * uSc;
  const copingV1 = hv - 0.014;

  if (frontIsWater) {
    // Split seawall coping cleanly around the 2 gangway openings
    seawallCoping(f, 0, -hu + 0.01, -hv + 0.01, gwU1 - 0.075, copingV1, quayTop, trav, {
      bollards: true,
      railings: true,
      lamps: !boarded,
      lit: active,
      blockaded: lot.t.blockaded,
    });
    seawallCoping(f, 0, gwU1 + 0.075, -hv + 0.01, gwU2 - 0.075, copingV1, quayTop, trav, {
      bollards: true,
      railings: true,
      lamps: !boarded,
      lit: active,
      blockaded: lot.t.blockaded,
    });
    seawallCoping(f, 0, gwU2 + 0.075, -hv + 0.01, hu - 0.01, copingV1, quayTop, trav, {
      bollards: true,
      railings: true,
      lamps: !boarded,
      lit: active,
      blockaded: lot.t.blockaded,
    });

    // Projecting waterward cruise berth pier (`v ∈ [hv + 0.01, CRUISE_TERMINAL_LAYOUT.pierOuterV = 1.82]`, fenders flush)
    const pierU0 = -1.36 * uSc;
    const pierU1 = 1.36 * uSc;
    const pierStartV = hv + 0.01;
    const pierOuterV = Math.max(hv + 0.82, L.pierOuterV);
    const pierEndV = pierOuterV - 0.022;
    const pierDeckY = -0.085;
    const pierThick = 0.036;
    const pierTopY = pierDeckY + pierThick; // -0.049
    const botY = -ELEV_UNIT - 0.16;

    f.rbox(s, pierU0, pierStartV, pierU1, pierEndV, pierDeckY, pierThick, wc(APRON_LIGHT), { top: trav });
    // Inset teak passenger walkway on pier deck (`+0.003` above pierTopY)
    f.rbox(s, pierU0 + 0.06, pierStartV + 0.04, pierU1 - 0.06, pierEndV - 0.08, pierTopY, 0.003, teakCol);

    // Concrete/timber marine pilings anchored to seabed (outer rows + center support row for deepwater berth)
    pierPilings(f, pierU0 + 0.04, pierStartV + 0.04, pierU1 - 0.04, pierEndV - 0.04, pierDeckY, false, {
      botY,
      step: 0.34,
      r: 0.026,
      col: wc(P.concrete[3]),
      capCol: wc(DARK_SLATE),
      crossBrace: true,
    });
    const pierMidV = (pierStartV + pierEndV) * 0.5;
    for (let i = -3; i <= 3; i++) {
      f.cyl(s, i * 0.40 * uSc, botY, pierMidV, 0.025, pierDeckY - botY, wc(P.concrete[3]), 6, 0.024);
    }

    // Twin Elevated Glass Marine Boarding Gangways with steady warm backlit glazing (`e = 2.38`, `active`-gated!)
    for (const gu of [gwU1, gwU2]) {
      const gbY0 = quayTop + 0.105;
      const gbY1 = quayTop + 0.178;
      const pavV0 = pierEndV - 0.34;
      const pavV1 = pierEndV - 0.12;
      const pavMidV = (pavV0 + pavV1) * 0.5;
      // Pier boarding pavilion shelter
      f.rbox(s, gu - 0.088, pavV0, gu + 0.088, pavV1, pierTopY + 0.003, gbY1 - pierTopY + 0.012, wht, { top: teal });
      // Steady warm backlit pavilion waterfront & side windows (`f.b.g`, `e = 2.38`)
      const pavGlassCol = dayGlassTint(glassCol, WARM_LIT, active, 0.14);
      const pavE = active ? 2.38 : 0;
      f.face(g, gu, pavV1, 0, 1, -0.066, 0.066, pierTopY + 0.042, gbY1 - 0.010, pavGlassCol, pavE, 0.004);
      f.face(g, gu - 0.088, pavMidV, -1, 0, -0.082, 0.082, pierTopY + 0.042, gbY1 - 0.010, pavGlassCol, pavE, 0.004);
      f.face(g, gu + 0.088, pavMidV, 1, 0, -0.082, 0.082, pierTopY + 0.042, gbY1 - 0.010, pavGlassCol, pavE, 0.004);
      if (active) {
        f.rbox(e, gu - 0.072, pavV1 + 0.002, gu + 0.072, pavV1 + 0.008, gbY1 - 0.004, 0.010, SOFFIT_WARM, { e: 2.62 });
      }

      // Elevated glass skybridge spanning from terminal `+v` out to deepwater pier pavilion
      f.rbox(s, gu - 0.048, hallV1 + 0.004, gu + 0.048, pavV0 - 0.002, gbY0, 0.012, navy);
      f.rbox(s, gu - 0.050, hallV1 + 0.004, gu + 0.050, pavV0 - 0.002, gbY1 - 0.012, 0.012, wht);
      const gbGlass = dayGlassTint(glassCol, WARM_LIT, active, 0.14);
      const gbE = active ? 2.38 : 0;
      const gbSpan = pavV0 - hallV1 - 0.006;
      const gbMidV = (hallV1 + 0.004 + pavV0 - 0.002) * 0.5;
      f.face(g, gu - 0.046, gbMidV, -1, 0, -gbSpan * 0.49, gbSpan * 0.49, gbY0 + 0.012, gbY1 - 0.012, gbGlass, gbE, 0.002);
      f.face(g, gu + 0.046, gbMidV, 1, 0, -gbSpan * 0.49, gbSpan * 0.49, gbY0 + 0.012, gbY1 - 0.012, gbGlass, gbE, 0.002);

      // Rhythmic nautical frame ribs & twin support trestles along the extended skybridge (`detail()`)
      detail(f, () => {
        for (let k = 1; k <= 4; k++) {
          const rv = hallV1 + (k / 5) * gbSpan;
          f.box(s, gu - 0.050, gbY0 + 0.012, rv, 0.006, gbY1 - gbY0 - 0.024, 0.010, wht);
          f.box(s, gu + 0.050, gbY0 + 0.012, rv, 0.006, gbY1 - gbY0 - 0.024, 0.010, wht);
        }
        // Landward promenade support columns
        f.box(m, gu - 0.036, quayTop + 0.003, 0.72 * vSc, 0.012, gbY0 - quayTop - 0.003, 0.012, navy);
        f.box(m, gu + 0.036, quayTop + 0.003, 0.72 * vSc, 0.012, gbY0 - quayTop - 0.003, 0.012, navy);
        // Pier-deck mid-span support columns
        const pierColV = pierStartV + 0.22;
        f.box(m, gu - 0.036, pierTopY + 0.003, pierColV, 0.014, gbY0 - pierTopY - 0.003, 0.014, navy);
        f.box(m, gu + 0.036, pierTopY + 0.003, pierColV, 0.014, gbY0 - pierTopY - 0.003, 0.014, navy);
      });
    }
    // Central stepped service gangway down from seawall to pier deck
    waterfrontGangway(f, 0.14 * uSc, hv - 0.03, pierStartV + 0.22, quayTop, pierTopY + 0.003, 0.10, teakCol, slateCol);

    // Outer berth rubber fenders (ending cleanly at `pierOuterV = 1.82`) & cast-bronze mooring bollards
    for (let i = -3; i <= 3; i++) {
      const fu = i * 0.40 * uSc;
      f.box(s, fu, pierDeckY - 0.014, pierEndV + 0.011, 0.052, 0.044, 0.022, slateCol);
      mooringBollard(f, fu, pierEndV - 0.034, pierTopY, 1.0);
    }

    // 6 Steady Warm Harbor Pier-Edge Lantern Bollards (`e = 2.72`, `active`-gated) illuminating the entire waterward berth
    const harborLanternPts: Array<[number, number]> = [
      [-1.24 * uSc, pierEndV - 0.046],
      [-0.44 * uSc, pierEndV - 0.046],
      [0.44 * uSc, pierEndV - 0.046],
      [1.24 * uSc, pierEndV - 0.046],
      [-1.24 * uSc, pierStartV + 0.16],
      [1.24 * uSc, pierStartV + 0.16],
    ];
    for (const [lu, lv] of harborLanternPts) {
      const baseH = 0.068;
      const lensH = 0.038;
      const lBaseY = pierTopY + 0.003;
      f.box(m, lu, lBaseY, lv, 0.026, baseH, 0.026, navy);
      if (active) {
        f.box(e, lu, lBaseY + baseH, lv, 0.028, lensH, 0.028, SOFFIT_WARM, { e: 2.72 });
      } else {
        f.box(s, lu, lBaseY + baseH, lv, 0.028, lensH, 0.028, wc(rgb('#8b9096')));
      }
      detail(f, () => {
        f.box(m, lu, lBaseY + baseH + lensH, lv, 0.036, 0.010, 0.036, wc(TOUR_GOLD));
      });
    }
  } else {
    // Crisp dry waterfront promenade strictly inside `[-hu, +hu] × [-hv, +hv]` and `y >= 0`
    seawallCoping(f, 0, -hu + 0.01, -hv + 0.01, hu - 0.01, copingV1, quayTop, trav, {
      bollards: true,
      railings: true,
      lamps: !boarded,
      lit: active,
      blockaded: lot.t.blockaded,
    });
  }

  // 5. Promenade Palms (kept well inside ±hu), Café Parasols, Benches & Curbside Tour Coach
  emitPalmTree(f, -1.24 * uSc, 0.68 * vSc, quayTop, 0.25, 0.02, 0.02, wc);
  emitPalmTree(f, 1.24 * uSc, 0.68 * vSc, quayTop, 0.26, -0.02, 0.02, wc);
  emitPalmTree(f, -0.94 * uSc, 0.70 * vSc, quayTop, 0.24, 0.02, 0.02, wc);
  detail(f, () => {
    parasol(f, -0.68 * uSc, 0.72 * vSc, quayTop + 0.003, teal);
    parasol(f, 0.14 * uSc, 0.72 * vSc, quayTop + 0.003, wht);
    parasol(f, 0.98 * uSc, 0.72 * vSc, quayTop + 0.003, teal);
    bench(f, -0.08 * uSc, 0.68 * vSc, true, quayTop + 0.003);
    bench(f, 0.34 * uSc, 0.68 * vSc, true, quayTop + 0.003);
    // Waiting sightseeing coach in landward lay-by bay
    car(f, -0.56 * uSc, -0.78 * vSc, true, wc(CRIMSON), 0.011);
    car(f, 0.56 * uSc, -0.78 * vSc, true, wht, 0.011);
    lampPost(f, -0.92 * uSc, -0.56 * vSc, quayTop, 0.095, active);
    lampPost(f, 1.06 * uSc, -0.56 * vSc, quayTop, 0.095, active);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 4. Tour Bus Depot (`tour_bus_depot`, 2×1)                                                  */
/* ------------------------------------------------------------------------------------------ */

function buildTourBusDepot(lot: Lot): void {
  const { f, hu, hv } = canonicalLongUFrame(lot);
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const boarded = lot.abandoned || lot.damaged;
  const active = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 157 + lot.ty * 83 + 59;

  const uSc = Math.min(1, hu / 1.0);
  const vSc = Math.min(1, hv / 0.5);

  const brickCol = wc(P.bricks[0]);
  const stoneCol = wc(LIMESTONE_PALACE);
  const trimCol = wc(NAUTICAL_WHITE);
  const crim = wc(CRIMSON);
  const gold = wc(TOUR_GOLD);
  const slateCol = wc(DARK_SLATE);
  const glassCol = wc(GLASS_TERMINAL);

  const padTop = 0.008;

  // 1. Warm asphalt forecourt (`y = 0..0.008`) + raised limestone passenger island on east flank
  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(ASPHALT_FORECOURT), 0, padTop);
  const islandU0 = 0.34 * uSc, islandU1 = 0.96 * uSc;
  const islandV0 = 0.06 * vSc, islandV1 = 0.46 * vSc;
  f.rbox(s, islandU0, islandV0, islandU1, islandV1, padTop, 0.012, stoneCol, { top: wc(TRAVERTINE) });

  // Painted coach guide stripes on forecourt (`y = 0.011`, cleanly separated from white stop line & island!)
  const yel = wc(PAINT_YELLOW);
  const wht = wc(PAINT_WHITE);
  f.flat(s, -0.64 * uSc, 0.19 * vSc, -0.62 * uSc, 0.432 * vSc, padTop + 0.003, yel);
  f.flat(s, -0.06 * uSc, 0.19 * vSc, -0.04 * uSc, 0.432 * vSc, padTop + 0.003, yel);
  f.flat(s, -0.88 * uSc, 0.440 * vSc, 0.28 * uSc, 0.460 * vSc, padTop + 0.003, wht);

  // 2. Heritage Brick & Limestone Coach Garage (`u ∈ [-0.94, +0.26]`, `v ∈ [-0.46, +0.16]`, base `y = 0.008`)
  const gU0 = -0.94 * uSc, gU1 = 0.26 * uSc;
  const gV0 = -0.46 * vSc, gV1 = 0.16 * vSc;
  const gH = 0.228;
  const gTopY = padTop + gH;

  // Limestone plinth + brick hall + stringcourse + limestone parapet coping
  f.rbox(s, gU0, gV0, gU1, gV1, padTop, 0.032, stoneCol);
  f.rbox(s, gU0, gV0, gU1, gV1, padTop + 0.032, gH - 0.032, brickCol, { top: slateCol });
  f.rbox(s, gU0 - 0.006, gV0 - 0.006, gU1 + 0.006, gV1 + 0.006, padTop + 0.162, 0.012, stoneCol);
  parapet(f, gU0, gV0, gU1, gV1, gTopY, 0.026, 0.022, stoneCol);
  // Decorative stepped crimson-and-gold pediment centerpiece on `+v` parapet
  f.rbox(s, -0.54 * uSc, gV1 - 0.024, -0.14 * uSc, gV1 + 0.004, gTopY + 0.026, 0.022, stoneCol, { top: gold });

  // 2 Crimson-and-Gold Arched Coach Bays facing `+v` (`u = -0.63` and `u = -0.05`)
  for (const bu of [-0.63 * uSc, -0.05 * uSc]) {
    // Proud crimson outer arch trim (`off = 0.004`)
    archFace(f, s, bu, gV1, 0, 1, 0, 0.175 * uSc, padTop + 0.004, padTop + 0.156, crim, 0, 0.004, 8);
    // Gold keystone / inner ring (`off = 0.007`)
    archFace(f, m, bu, gV1, 0, 1, 0, 0.156 * uSc, padTop + 0.004, padTop + 0.145, gold, 0, 0.007, 8);
    // Deep recessed dark garage bay (`off = 0.010`)
    archFace(f, s, bu, gV1, 0, 1, 0, 0.136 * uSc, padTop + 0.004, padTop + 0.132, slateCol, 0, 0.010, 8);
    // Warm interior bay lintel glow (`2.62`) when active
    if (active) {
      f.face(e, bu, gV1, 0, 1, -0.095 * uSc, 0.095 * uSc, padTop + 0.104, padTop + 0.120, SOFFIT_WARM, 2.62, 0.013);
    }
  }
  // Upper transom windows on front & rear brick walls (`f.b.g`, `0.168..0.192`)
  emitGlazedFace(f, (gU0 + gU1) * 0.5, gV1, 0, 1, -0.52 * uSc, 0.52 * uSc, padTop + 0.180, padTop + 0.214, {
    bays: 6,
    mullionCol: stoneCol,
    glassCol,
    active,
    seed: seed + 19,
    eMin: 0.168,
    eMax: 0.192,
  });
  emitGlazedFace(f, (gU0 + gU1) * 0.5, gV0, 0, -1, -0.52 * uSc, 0.52 * uSc, padTop + 0.085, padTop + 0.155, {
    bays: 5,
    mullionCol: stoneCol,
    glassCol,
    active,
    seed: seed + 23,
    eMin: 0.168,
    eMax: 0.192,
  });

  // Twin Glazed Skylight Ridges on garage roof (`y = gTopY + 0.004`)
  const skyGlass = dayGlassTint(glassCol, WARM_LIT, active, 0.14);
  const skyE = active ? 0.184 : 0;
  for (const [su0, su1] of [[-0.84 * uSc, -0.39 * uSc], [-0.29 * uSc, 0.16 * uSc]] as Array<[number, number]>) {
    const sv0 = -0.36 * vSc, sv1 = -0.02 * vSc;
    const svm = (sv0 + sv1) * 0.5;
    const sy0 = gTopY + 0.004;
    const sy1 = sy0 + 0.056;
    f.quad(g, [su0, sy0, sv1], [su1, sy0, sv1], [su1, sy1, svm], [su0, sy1, svm], skyGlass, skyE);
    f.quad(g, [su1, sy0, sv0], [su0, sy0, sv0], [su0, sy1, svm], [su1, sy1, svm], skyGlass, skyE);
    f.tri(s, [su1, sy0, sv1], [su1, sy0, sv0], [su1, sy1, svm], slateCol);
    f.tri(s, [su0, sy0, sv0], [su0, sy0, sv1], [su0, sy1, svm], slateCol);
    detail(f, () => {
      f.rbox(m, su0, svm - 0.005, su1, svm + 0.005, sy1 - 0.002, 0.008, slateCol);
    });
  }

  // 3. Rooftop Steel Gantry with Glowing Crimson-and-Gold Neon Marquee (`e = 1.05..1.18`, neon flicker band!)
  const ganU0 = -0.78 * uSc, ganU1 = 0.10 * uSc;
  const ganV = 0.09 * vSc;
  const ganY0 = gTopY + 0.004;
  const signY0 = ganY0 + 0.044;
  const signY1 = signY0 + 0.088;
  detail(f, () => {
    for (const pu of [ganU0 + 0.06, -0.34 * uSc, ganU1 - 0.06]) {
      f.box(m, pu, ganY0, ganV, 0.014, signY0 - ganY0 + 0.02, 0.014, slateCol);
      emitStrut(f, m, [pu, ganY0, ganV - 0.11 * vSc], [pu, signY0 + 0.05, ganV], 0.006, 0.006, slateCol, 4);
    }
  });
  // Signboard frame
  f.rbox(s, ganU0, ganV - 0.012, ganU1, ganV + 0.012, signY0, signY1 - signY0, slateCol, { top: gold });
  // Glowing crimson & gold neon marquee tubes (`0.95..1.20` ONLY when active; `e = 0` when dark!)
  for (const nv of [1, -1]) {
    const sv = nv > 0 ? ganV + 0.012 : ganV - 0.012;
    const halfW = (ganU1 - ganU0) * 0.47;
    const cm = (ganU0 + ganU1) * 0.5;
    if (active) {
      // Gold neon border tubes (`1.16`)
      f.face(e, cm, sv, 0, nv, -halfW, halfW, signY1 - 0.014, signY1 - 0.004, NEON_GOLD, 1.16, 0.003);
      f.face(e, cm, sv, 0, nv, -halfW, halfW, signY0 + 0.004, signY0 + 0.014, NEON_GOLD, 1.16, 0.003);
      // Crimson neon lettering blocks (`1.06`..`1.12`)
      for (let k = 0; k < 5; k++) {
        const lk0 = -halfW * 0.88 + k * (halfW * 0.36);
        const lk1 = lk0 + halfW * 0.26;
        f.face(e, cm, sv, 0, nv, lk0, lk1, signY0 + 0.024, signY1 - 0.024, NEON_CRIMSON, 1.06 + (k % 2) * 0.06, 0.004);
      }
    } else {
      f.face(s, cm, sv, 0, nv, -halfW, halfW, signY1 - 0.014, signY1 - 0.004, gold, 0, 0.003);
      f.face(s, cm, sv, 0, nv, -halfW, halfW, signY0 + 0.004, signY0 + 0.014, gold, 0, 0.003);
      f.face(s, cm, sv, 0, nv, -halfW * 0.85, halfW * 0.85, signY0 + 0.026, signY1 - 0.026, crim, 0, 0.004);
    }
  }

  // 4. Octagonal Ticket Pavilion (`u = 0.64, v = -0.20`, base `y = 0.008`) with Crimson & Cream Striped Awning
  const tkU = 0.64 * uSc;
  const tkV = -0.20 * vSc;
  const tkR = 0.20 * uSc;
  f.cyl(s, tkU, padTop, tkV, tkR, 0.088, stoneCol, 8, tkR);
  // Glazed octagonal ticket booth (`f.b.g`, `0.208`)
  f.cyl(g, tkU, padTop + 0.088, tkV, tkR * 0.92, 0.082, dayGlassTint(glassCol, WARM_LIT, active, 0.14), 8, tkR * 0.92, slateCol, active ? 0.208 : 0);
  // Crimson & cream alternating striped awning skirt around octagonal eaves
  const awnY0 = padTop + 0.162;
  const awnY1 = padTop + 0.194;
  const rInner = tkR * 0.96;
  const rOuter = tkR * 1.24;
  for (let i = 0; i < 8; i++) {
    const a0 = -(i / 8) * Math.PI * 2;
    const a1 = -((i + 1) / 8) * Math.PI * 2;
    const col = i % 2 === 0 ? crim : trimCol;
    f.quad(
      s,
      [tkU + Math.cos(a0) * rOuter, awnY0, tkV + Math.sin(a0) * rOuter],
      [tkU + Math.cos(a1) * rOuter, awnY0, tkV + Math.sin(a1) * rOuter],
      [tkU + Math.cos(a1) * rInner, awnY1, tkV + Math.sin(a1) * rInner],
      [tkU + Math.cos(a0) * rInner, awnY1, tkV + Math.sin(a0) * rInner],
      col
    );
  }
  // Steeper octagonal slate pavilion spire roof + fascia drum + gold finial (distinct slope from awning!)
  f.cyl(s, tkU, awnY1, tkV, rInner * 0.99, 0.010, stoneCol, 8, rInner * 0.99);
  f.cyl(s, tkU, awnY1 + 0.010, tkV, rInner * 0.98, 0.140, slateCol, 8, 0.012);
  f.cyl(m, tkU, awnY1 + 0.150, tkV, 0.008, 0.036, gold, 6, 0.002);

  // 5. Glazed Waiting Canopy & Gold Route Clock/Totem on East Island (`y = padTop + 0.012 = 0.020`)
  const islTop = padTop + 0.012;
  const wcU0 = 0.38 * uSc, wcU1 = 0.80 * uSc;
  const wcV0 = 0.14 * vSc, wcV1 = 0.36 * vSc;
  const wcY = islTop + 0.105;
  // Glazed curved canopy roof (`f.b.g`) + crimson steel fascia
  f.barrelU(g, wcU0, wcU1, wcV0, wcV1, wcY, 0.036, dayGlassTint(glassCol, WARM_LIT, active, 0.14), 8, active ? 0.175 : 0);
  f.rbox(m, wcU0 - 0.006, wcV0 - 0.004, wcU1 + 0.006, wcV0 + 0.006, wcY - 0.008, 0.010, crim);
  f.rbox(m, wcU0 - 0.006, wcV1 - 0.006, wcU1 + 0.006, wcV1 + 0.004, wcY - 0.008, 0.010, crim);
  if (active) {
    f.flat(e, wcU0 + 0.03, wcV0 + 0.03, wcU1 - 0.03, wcV1 - 0.03, wcY - 0.002, SOFFIT_WARM, 2.60);
  }
  detail(f, () => {
    for (const pu of [wcU0 + 0.025, wcU1 - 0.025]) {
      for (const pv of [wcV0 + 0.02, wcV1 - 0.02]) {
        f.box(m, pu, islTop, pv, 0.010, wcY - islTop, 0.010, crim);
      }
    }
    bench(f, (wcU0 + wcU1) * 0.5, (wcV0 + wcV1) * 0.5, true, islTop);
  });

  // Gold Route Clock / Totem at `(0.88, 0.34)`
  const totU = 0.88 * uSc, totV = 0.34 * vSc;
  f.cyl(m, totU, islTop, totV, 0.016, 0.032, crim, 6);
  f.cyl(m, totU, islTop + 0.032, totV, 0.009, 0.145, gold, 6);
  f.box(s, totU, islTop + 0.148, totV, 0.044, 0.044, 0.022, crim);
  clockFace(f, totU, totV + 0.011, 0, 1, islTop + 0.170, 0.019, active);
  clockFace(f, totU, totV - 0.011, 0, -1, islTop + 0.170, 0.019, active);
  f.cyl(m, totU, islTop + 0.192, totV, 0.010, 0.024, gold, 6, 0.002);

  // 6. Static Miniature Crimson-and-Gold Double-Decker Tour Bus on forecourt (`detail()`)
  emitDoubleDeckerBus(f, -0.34 * uSc, 0.31 * vSc, padTop, active, wc);
  detail(f, () => {
    lampPost(f, -0.90 * uSc, 0.32 * vSc, padTop, 0.095, active);
    lampPost(f, 0.36 * uSc, 0.42 * vSc, islTop, 0.095, active);
  });

  // Passengers' things: suitcases by the canopy, a second bench, bins and flower tubs round the ticket pavilion.
  detail(f, () => {
    const cases: ReadonlyArray<readonly [number, number, RGB]> = [[0.84, 0.19, P.bricks[1]], [0.87, 0.24, DARK_SLATE], [0.835, 0.27, TOUR_GOLD]];
    for (const [cu, cv, col] of cases) {
      f.box(s, cu * uSc, islTop, cv * vSc, 0.028, 0.038, 0.018, wc(col));
      f.box(s, cu * uSc, islTop + 0.038, cv * vSc, 0.014, 0.008, 0.005, slateCol);
    }
  });
  seat(f, 0.59 * uSc, 0.41 * vSc, islTop, true, crim);
  bins(f, 0.4 * uSc, 0.09 * vSc, islTop, 2);
  tub(f, 0.38 * uSc, -0.42 * vSc, padTop, stoneCol);
  tub(f, 0.92 * uSc, -0.42 * vSc, padTop, stoneCol);
  tub(f, 0.92 * uSc, -0.02 * vSc, padTop, stoneCol);
}

/* ------------------------------------------------------------------------------------------ */
/* 5. Grand Hotel (`grand_hotel`, 2×2 — 3 Stratified Variants)                                */
/* ------------------------------------------------------------------------------------------ */

/** Shared Grand Hotel arrival porte-cochère canopy + red carpet + concierge lanterns on `+v`. */
function emitGrandPorteCochere(
  f: Frame,
  frontV: number,
  plazaY: number,
  opts: {
    depth: number;
    halfU: number;
    canopyH: number;
    frameCol: RGB;
    topCol: RGB;
    trimCol: RGB;
    active: boolean;
    wc: (c: RGB) => RGB;
  }
): void {
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const { depth, halfU, canopyH, frameCol, topCol, trimCol, active, wc } = opts;
  const v0 = frontV + 0.004;
  const v1 = frontV + depth;
  const yC = plazaY + canopyH;

  // Porte-cochère roof canopy + stacked gilded crown fascia (zero shared -v or top planes!)
  f.rbox(s, -halfU, v0, halfU, v1, yC, 0.024, frameCol, { top: topCol });
  f.rbox(m, -halfU - 0.006, v0 - 0.003, halfU + 0.006, v1 + 0.006, yC + 0.024, 0.009, trimCol);
  if (active) {
    // Glowing underside soffit panel cleanly inset from corner columns + illuminated front transom strip
    f.rbox(e, -halfU + 0.056, v0 + 0.016, halfU - 0.056, v1 - 0.048, yC - 0.005, 0.004, SOFFIT_WARM, { e: 2.60 });
    f.rbox(e, -halfU + 0.02, v1 + 0.002, halfU - 0.02, v1 + 0.008, yC + 0.006, 0.010, SOFFIT_WARM, { e: 2.62 });
  }
  // Supporting columns with stacked gilded capitals (zero overlap with canopy or soffit)
  for (const pu of [-halfU + 0.026, halfU - 0.026]) {
    f.box(s, pu, plazaY, v1 - 0.024, 0.026, canopyH - 0.014, 0.026, frameCol);
    f.box(m, pu, plazaY + canopyH - 0.014, v1 - 0.024, 0.032, 0.014, 0.032, trimCol);
  }
  // Red carpet runner (`+0.003` above plaza!)
  f.rbox(s, -0.072, v0, 0.072, v1 + 0.02, plazaY + 0.002, 0.004, wc(RED_CARPET));
  // Concierge lanterns & waiting VIP town car (`detail()`)
  detail(f, () => {
    lampPost(f, -halfU - 0.048, v1, plazaY, 0.105, active);
    lampPost(f, halfU + 0.048, v1, plazaY, 0.105, active);
    car(f, 0.14, v1 - 0.055, true, wc(DARK_SLATE), plazaY + 0.002);
  });
}

/** Variant 0 — Belle Époque Grand Palace (U-plan cream limestone, fountain court, verdigris mansards + cupolas, H ≈ 1.24). */
function buildGrandHotelBelleEpoque(f: Frame, hu: number, hv: number, active: boolean, wc: (c: RGB) => RGB, seed: number): void {
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const uSc = Math.min(1, hu);
  const vSc = Math.min(1, hv);
  const plazaY = 0.012;

  const stone = wc(LIMESTONE_PALACE);
  const trim = wc(LIMESTONE_TRIM);
  const roofV = wc(VERDIGRIS);
  const roofVDark = wc(VERDIGRIS_DARK);
  const gold = wc(TOUR_GOLD);
  const glass = wc(GLASS_HOTEL);

  // Full travertine palace arrival court (`y = 0..0.012`)
  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(TRAVERTINE), 0, plazaY);

  // Rear flagship palace block (`u ∈ [-0.88, +0.88]`, `v ∈ [-0.84, -0.08]`, 9 floors -> y = 0.88)
  const backU0 = -0.88 * uSc, backU1 = 0.88 * uSc;
  const backV0 = -0.84 * vSc, backV1 = -0.08 * vSc;
  const backH = 0.87;
  const backTop = plazaY + backH; // 0.882

  // Rusticated limestone ground plinth (`0.165`) + belt course + upper ashlar facade + stacked cornice (zero overlap!)
  f.rbox(s, backU0, backV0, backU1, backV1, plazaY, 0.165, shade(stone, 0.94));
  f.rbox(s, backU0 - 0.008, backV0 - 0.008, backU1 + 0.008, backV1 + 0.008, plazaY + 0.165, 0.016, trim);
  f.rbox(s, backU0, backV0, backU1, backV1, plazaY + 0.181, backH - 0.205, stone);
  f.rbox(s, backU0 - 0.016, backV0 - 0.016, backU1 + 0.016, backV1 + 0.016, backTop - 0.024, 0.024, trim, { top: roofVDark });

  // 3 Steady Warm Lobby Arches (`2.58`) on central ground pavilion facing arrival court
  for (const au of [-0.18 * uSc, 0, 0.18 * uSc]) {
    archFace(f, active ? e : g, au, backV1, 0, 1, 0, 0.056 * uSc, plazaY + 0.010, plazaY + 0.145, active ? SOFFIT_WARM : glass, active ? 2.58 : 0, 0.005, 8);
    detail(f, () => {
      f.box(s, au - 0.068 * uSc, plazaY, backV1 + 0.008, 0.016, 0.162, 0.016, trim);
    });
  }

  // Upper palace guestroom windows (7 floors in `0.44..0.74`, top floor `0.80..0.86`!)
  emitHotelWindowGrid(f, backU0, backV0, backU1, backV1, plazaY + 0.190, 7, 0.094, {
    glassCol: glass,
    trimCol: trim,
    active,
    seed,
    bayTarget: 0.18,
    penthouseTop: true,
  });

  // Tall Verdigris-Copper Mansard Roof (`y = 0.882..1.07`) + arched penthouse dormers + gilded ridge cresting
  const mY0 = backTop;
  const mH = 0.185;
  const mIn = 0.095 * uSc;
  const mTop = mY0 + mH; // 1.067
  f.quad(s, [backU0, mY0, backV1], [backU1, mY0, backV1], [backU1 - mIn, mTop, backV1 - mIn], [backU0 + mIn, mTop, backV1 - mIn], roofV);
  f.quad(s, [backU1, mY0, backV0], [backU0, mY0, backV0], [backU0 + mIn, mTop, backV0 + mIn], [backU1 - mIn, mTop, backV0 + mIn], shade(roofV, 0.88));
  f.quad(s, [backU1, mY0, backV1], [backU1, mY0, backV0], [backU1 - mIn, mTop, backV0 + mIn], [backU1 - mIn, mTop, backV1 - mIn], shade(roofV, 0.94));
  f.quad(s, [backU0, mY0, backV0], [backU0, mY0, backV1], [backU0 + mIn, mTop, backV1 - mIn], [backU0 + mIn, mTop, backV0 + mIn], shade(roofV, 0.88));
  f.flat(s, backU0 + mIn, backV0 + mIn, backU1 - mIn, backV1 - mIn, mTop, roofVDark);
  // Gilded ridge cresting rail
  parapet(f, backU0 + mIn, backV0 + mIn, backU1 - mIn, backV1 - mIn, mTop, 0.022, 0.012, gold);
  // 5 Penthouse Dormers on `+v` and `-v` mansard slopes (`f.b.g`, `0.80..0.86`)
  for (let d = -2; d <= 2; d++) {
    const du = d * 0.30 * uSc;
    for (const sgn of [1, -1]) {
      const dv = sgn > 0 ? backV1 - mIn * 0.55 : backV0 + mIn * 0.55;
      f.box(s, du, mY0 + 0.022, dv, 0.072, 0.112, 0.056, trim, { top: roofV });
      const dLit = active && hash01(seed + d * 19, sgn + 4, 787) < 0.85;
      f.face(g, du, dv + sgn * 0.028, 0, sgn, -0.024, 0.024, mY0 + 0.036, mY0 + 0.118, dayGlassTint(glass, WARM_LIT, dLit, 0.14), dLit ? 0.82 + Math.abs(d) * 0.015 : 0, 0.002);
    }
  }
  // Central Belvedere Cupola Dome reaching `y ≈ 1.24`
  const cupBase = mTop;
  f.cyl(s, 0, cupBase, (backV0 + backV1) * 0.5, 0.165 * uSc, 0.055, trim, 8);
  f.dome(s, 0, cupBase + 0.055, (backV0 + backV1) * 0.5, 0.170 * uSc, roofV, 10, 4, 0.72);
  emitObstructionBeacon(f, 0, (backV0 + backV1) * 0.5, cupBase + 0.055 + 0.170 * uSc * 0.72, 0.035, active, wc);

  // Two Flanking U-Wings (`0.04` reveal gap from rear block: `v ∈ [-0.04, +0.58]`, H = 0.70)
  const wingV0 = -0.04 * vSc, wingV1 = 0.58 * vSc;
  const wingH = 0.69;
  const wingTop = plazaY + wingH;
  for (const sgn of [-1, 1]) {
    const wu0 = sgn < 0 ? -0.88 * uSc : 0.44 * uSc;
    const wu1 = sgn < 0 ? -0.44 * uSc : 0.88 * uSc;
    const wm = (wu0 + wu1) * 0.5;
    // Recessed arcade link bridging the `0.04` gap cleanly without shared wall planes
    f.rbox(s, wu0 + 0.04, backV1 + 0.002, wu1 - 0.04, wingV0 - 0.002, plazaY, 0.54, shade(stone, 0.93));
    f.rbox(s, wu0, wingV0, wu1, wingV1, plazaY, 0.165, shade(stone, 0.95));
    f.rbox(s, wu0, wingV0, wu1, wingV1, plazaY + 0.165, wingH - 0.185, stone);
    f.rbox(s, wu0 - 0.012, wingV0 - 0.012, wu1 + 0.012, wingV1 + 0.012, wingTop - 0.020, 0.020, trim, { top: roofVDark });

    emitHotelWindowGrid(f, wu0, wingV0, wu1, wingV1, plazaY + 0.185, 5, 0.098, {
      glassCol: glass,
      trimCol: trim,
      active,
      seed: seed + (sgn < 0 ? 53 : 89),
      bayTarget: 0.17,
      sides: [0, 1, 3],
      penthouseTop: true,
    });

    // Wing verdigris mansard + front octagonal corner cupola (`y ≈ 0.98`)
    const wmH = 0.135;
    const wi = 0.068 * uSc;
    f.quad(s, [wu0, wingTop, wingV1], [wu1, wingTop, wingV1], [wu1 - wi, wingTop + wmH, wingV1 - wi], [wu0 + wi, wingTop + wmH, wingV1 - wi], roofV);
    f.quad(s, [wu1, wingTop, wingV0], [wu0, wingTop, wingV0], [wu0 + wi, wingTop + wmH, wingV0 + wi], [wu1 - wi, wingTop + wmH, wingV0 + wi], shade(roofV, 0.88));
    f.quad(s, [wu1, wingTop, wingV1], [wu1, wingTop, wingV0], [wu1 - wi, wingTop + wmH, wingV0 + wi], [wu1 - wi, wingTop + wmH, wingV1 - wi], shade(roofV, 0.94));
    f.quad(s, [wu0, wingTop, wingV0], [wu0, wingTop, wingV1], [wu0 + wi, wingTop + wmH, wingV1 - wi], [wu0 + wi, wingTop + wmH, wingV0 + wi], shade(roofV, 0.88));
    f.flat(s, wu0 + wi, wingV0 + wi, wu1 - wi, wingV1 - wi, wingTop + wmH, roofVDark);
    // Front corner cupola
    f.cyl(s, wm, wingTop + wmH, wingV1 - 0.16 * vSc, 0.105 * uSc, 0.042, trim, 8);
    f.dome(s, wm, wingTop + wmH + 0.042, wingV1 - 0.16 * vSc, 0.110 * uSc, roofV, 8, 3, 0.85);
    f.cyl(m, wm, wingTop + wmH + 0.042 + 0.110 * uSc * 0.85, wingV1 - 0.16 * vSc, 0.006, 0.036, gold, 6, 0.002);
  }

  // Central Arrival Courtyard Tiered Classical Fountain (`2.42` uplights cleanly separated +0.003 above basin water!)
  {
    const fr = 0.175 * uSc;
    const fv = 0.30 * vSc;
    f.cyl(s, 0, plazaY, fv, fr, 0.026, trim, 12);
    f.cyl(g, 0, plazaY + 0.026, fv, fr * 0.86, 0.003, wc(P.water), 12, fr * 0.86);
    f.cyl(s, 0, plazaY + 0.029, fv, fr * 0.20, 0.048, stone, 8);
    f.cyl(s, 0, plazaY + 0.077, fv, fr * 0.42, 0.012, trim, 8);
    if (active) {
      f.cyl(g, 0, plazaY + 0.089, fv, fr * 0.09, 0.055, rgb('#cfeaf5'), 6, 0.003);
      for (const [du, dv] of [[0.46, 0], [-0.46, 0], [0, 0.46], [0, -0.46]]) {
        f.flat(e, du * fr - 0.011, fv + dv * fr - 0.011, du * fr + 0.011, fv + dv * fr + 0.011, plazaY + 0.032, rgb('#9ee8ff'), 2.42);
      }
    }
  }
  emitGrandPorteCochere(f, 0.62 * vSc, plazaY, {
    depth: 0.25 * vSc,
    halfU: 0.30 * uSc,
    canopyH: 0.145,
    frameCol: trim,
    topCol: roofV,
    trimCol: gold,
    active,
    wc,
  });
  detail(f, () => {
    for (const sgn of [-1, 1]) {
      f.box(s, sgn * 0.30 * uSc, plazaY, 0.12 * vSc, 0.08, 0.034, 0.22, wc(P.hedge));
      f.box(s, sgn * 0.66 * uSc, plazaY, 0.72 * vSc, 0.16, 0.032, 0.12, wc(P.hedge));
    }
  });
}

/** Variant 1 — Art Deco Skyscraper Hotel (stepped buff sandstone/terracotta, lifted bronze mullions, Deco lantern `2.68` + spire `3.85`, H ≈ 1.52). */
function buildGrandHotelArtDeco(f: Frame, hu: number, hv: number, active: boolean, wc: (c: RGB) => RGB, seed: number): void {
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const uSc = Math.min(1, hu);
  const vSc = Math.min(1, hv);
  const plazaY = 0.012;

  const sand = wc(SANDSTONE_DECO);
  const sandHi = wc(SANDSTONE_LIGHT);
  const terra = wc(TERRACOTTA_DECO);
  const bronze = wc(BRONZE_DECO); // lifted >= 22% sRGB
  const gold = wc(TOUR_GOLD);
  const glass = wc(GLASS_HOTEL);

  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(TRAVERTINE), 0, plazaY);

  // 1. Rusticated 2-story Art Deco Podium (`y = 0.012..0.22`, cleanly stacked frieze)
  const pU0 = -0.88 * uSc, pU1 = 0.88 * uSc;
  const pV0 = -0.74 * vSc, pV1 = 0.58 * vSc;
  const pTop = plazaY + 0.208;
  f.rbox(s, pU0, pV0, pU1, pV1, plazaY, 0.184, sand);
  f.rbox(s, pU0 - 0.008, pV0 - 0.008, pU1 + 0.008, pV1 + 0.008, plazaY + 0.184, 0.024, terra, { top: sandHi });
  parapet(f, pU0, pV0, pU1, pV1, pTop, 0.026, 0.024, sandHi);

  // 5 Arched Deco Lobby Portals (`2.58` steady) along `+v`
  for (let i = -2; i <= 2; i++) {
    const au = i * 0.28 * uSc;
    archFace(f, active ? e : g, au, pV1, 0, 1, 0, 0.068 * uSc, plazaY + 0.012, plazaY + 0.165, active ? SOFFIT_WARM : glass, active ? 2.58 : 0, 0.005, 8);
    detail(f, () => {
      f.box(m, au, plazaY + 0.162, pV1 + 0.008, 0.145 * uSc, 0.010, 0.012, gold);
    });
  }

  // 2. Tier 1 Main Telescoping Shaft (`y = 0.22..0.70`, 5 floors, stacked terracotta frieze)
  const t1U0 = -0.72 * uSc, t1U1 = 0.72 * uSc;
  const t1V0 = -0.60 * vSc, t1V1 = 0.44 * vSc;
  const t1H = 0.48;
  const t1Top = pTop + t1H; // 0.70
  f.rbox(s, t1U0, t1V0, t1U1, t1V1, pTop, t1H - 0.024, sand);
  f.rbox(s, t1U0 - 0.006, t1V0 - 0.006, t1U1 + 0.006, t1V1 + 0.006, t1Top - 0.024, 0.024, terra, { top: sandHi });
  parapet(f, t1U0, t1V0, t1U1, t1V1, t1Top, 0.028, 0.024, sandHi);

  emitHotelWindowGrid(f, t1U0, t1V0, t1U1, t1V1, pTop + 0.022, 5, 0.088, {
    glassCol: glass,
    trimCol: terra,
    mullionCol: bronze,
    active,
    seed: seed + 13,
    bayTarget: 0.16,
  });

  // Vertical Gold Chevron Fins & Lifted Bronze Corner Flutes (`detail()`)
  detail(f, () => {
    for (const sgn of [-1, 1]) {
      f.box(m, sgn * 0.20 * uSc, pTop, t1V1 + 0.014, 0.026, t1H + 0.02, 0.024, gold);
      f.box(m, sgn * 0.20 * uSc, pTop, t1V0 - 0.014, 0.026, t1H + 0.02, 0.024, gold);
      f.box(m, t1U1 + 0.014, pTop, sgn * 0.16 * vSc, 0.024, t1H + 0.02, 0.026, bronze);
      f.box(m, t1U0 - 0.014, pTop, sgn * 0.16 * vSc, 0.024, t1H + 0.02, 0.026, bronze);
    }
    // Setback terrace gardens on Tier 1 ledges (framed inside bright sandstone parapet!)
    for (const [gu, gv] of [
      [-0.60 * uSc, 0.34 * vSc],
      [0.60 * uSc, 0.34 * vSc],
      [-0.60 * uSc, -0.50 * vSc],
      [0.60 * uSc, -0.50 * vSc],
    ] as Array<[number, number]>) {
      f.box(s, gu, t1Top + 0.002, gv, 0.14, 0.022, 0.12, wc(P.hedge));
    }
  });
  farOnly(f, () => {
    f.flat(s, t1U0 + 0.04, t1V0 + 0.04, t1U1 - 0.04, t1V1 - 0.04, t1Top + 0.004, wc(P.greenRoof[0]));
  });

  // 3. Tier 2 Mid Telescoping Shaft (`y = 0.70..1.06`, 4 floors, stacked terracotta frieze)
  const t2U0 = -0.50 * uSc, t2U1 = 0.50 * uSc;
  const t2V0 = -0.44 * vSc, t2V1 = 0.28 * vSc;
  const t2H = 0.36;
  const t2Top = t1Top + t2H; // 1.06
  f.rbox(s, t2U0, t2V0, t2U1, t2V1, t1Top, t2H - 0.022, sandHi);
  f.rbox(s, t2U0 - 0.006, t2V0 - 0.006, t2U1 + 0.006, t2V1 + 0.006, t2Top - 0.022, 0.022, terra, { top: sand });
  parapet(f, t2U0, t2V0, t2U1, t2V1, t2Top, 0.024, 0.022, gold);

  emitHotelWindowGrid(f, t2U0, t2V0, t2U1, t2V1, t1Top + 0.016, 4, 0.082, {
    glassCol: glass,
    trimCol: terra,
    mullionCol: bronze,
    active,
    seed: seed + 47,
    bayTarget: 0.15,
  });

  // 4. Tier 3 Penthouse Crown Shaft (`y = 1.06..1.24`, 2 penthouse floors `0.80..0.86`)
  const t3U0 = -0.32 * uSc, t3U1 = 0.32 * uSc;
  const t3V0 = -0.30 * vSc, t3V1 = 0.14 * vSc;
  const t3H = 0.18;
  const t3Top = t2Top + t3H; // 1.24
  f.rbox(s, t3U0, t3V0, t3U1, t3V1, t2Top, t3H, sandHi, { top: terra });
  emitHotelWindowGrid(f, t3U0, t3V0, t3U1, t3V1, t2Top + 0.014, 2, 0.078, {
    glassCol: glass,
    trimCol: gold,
    mullionCol: bronze,
    active,
    seed: seed + 79,
    bayTarget: 0.14,
    penthouseTop: true,
  });

  // 5. Gilded Deco Lantern Crown (`2.68` steady) + Tapered Spire & Ruby Beacon (`3.85`) -> H ≈ 1.52
  const ctU = 0;
  const ctV = (t3V0 + t3V1) * 0.5;
  const lanY0 = t3Top;
  const lanH = 0.105;
  f.cyl(
    active ? e : g,
    ctU,
    lanY0,
    ctV,
    0.195 * uSc,
    lanH,
    active ? DECO_LANTERN_GLOW : glass,
    8,
    0.135 * uSc,
    gold,
    active ? 2.68 : 0
  );
  // 8 vertical gilded ribs framing the Deco lantern
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    emitStrut(
      f,
      m,
      [ctU + Math.cos(a) * 0.20 * uSc, lanY0, ctV + Math.sin(a) * 0.20 * uSc],
      [ctU + Math.cos(a) * 0.14 * uSc, lanY0 + lanH, ctV + Math.sin(a) * 0.14 * uSc],
      0.010,
      0.008,
      gold,
      4
    );
  }
  // Stepped gold-and-bronze spire + ruby aviation beacon (`3.85`)
  const spY0 = lanY0 + lanH; // 1.345
  f.cyl(m, ctU, spY0, ctV, 0.115 * uSc, 0.045, gold, 8, 0.055 * uSc);
  f.cyl(m, ctU, spY0 + 0.045, ctV, 0.045 * uSc, 0.082, bronze, 6, 0.012);
  emitObstructionBeacon(f, ctU, ctV, spY0 + 0.127, 0.036, active, wc); // top ≈ 1.526!

  // 6. Art Deco Porte-Cochère (`+v`)
  emitGrandPorteCochere(f, pV1, plazaY, {
    depth: 0.28 * vSc,
    halfU: 0.34 * uSc,
    canopyH: 0.155,
    frameCol: bronze,
    topCol: sandHi,
    trimCol: gold,
    active,
    wc,
  });
}

/** Variant 2 — Contemporary Glass & Limestone Resort Tower (champagne-teal curtain wall, `0.04` gap cabana wing, turquoise rooftop infinity pool `3.14`, H ≈ 1.34). */
function buildGrandHotelResortTower(f: Frame, hu: number, hv: number, active: boolean, wc: (c: RGB) => RGB, seed: number): void {
  const s = f.b.s, e = f.b.e, g = f.b.g;
  const uSc = Math.min(1, hu);
  const vSc = Math.min(1, hv);
  const plazaY = 0.012;

  const trav = wc(TRAVERTINE);
  const travPale = wc(TRAVERTINE_PALE);
  const glassChamp = wc(GLASS_CHAMPAGNE);
  const teakCol = wc(TEAK);
  const poolCol = wc(POOL_TURQ);
  const gold = wc(TOUR_GOLD);
  const wht = wc(NAUTICAL_WHITE);
  const slateCol = wc(DARK_SLATE);

  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(P.paving), 0, plazaY);

  // 1. Sleek 2-story Pale Travertine Podium (`y = 0.012..0.22`)
  const pU0 = -0.88 * uSc, pU1 = 0.88 * uSc;
  const pV0 = -0.78 * vSc, pV1 = 0.62 * vSc;
  const pTop = plazaY + 0.208;
  f.rbox(s, pU0, pV0, pU1, pV1, plazaY, 0.208, trav, { top: travPale });
  parapet(f, pU0, pV0, pU1, pV1, pTop, 0.022, 0.024, travPale);

  // Contemporary Lobby Arched Glazing (`2.58` steady) facing `+v`
  for (let i = -2; i <= 2; i++) {
    const au = i * 0.28 * uSc;
    archFace(f, active ? e : g, au, pV1, 0, 1, 0, 0.082 * uSc, plazaY + 0.010, plazaY + 0.168, active ? SOFFIT_WARM : glassChamp, active ? 2.58 : 0, 0.005, 8);
  }

  // 2. Asymmetric Champagne-Teal Curtain-Wall Tower (`u ∈ [-0.82, +0.24]`, `v ∈ [-0.66, +0.44]`, `y = 0.22..1.20`)
  const twU0 = -0.82 * uSc, twU1 = 0.24 * uSc;
  const twV0 = -0.66 * vSc, twV1 = 0.44 * vSc;
  const twRing = (_t: number): Pt2[] => rectRing(twU0, twV0, twU1, twV1);
  const twTop = emitCurtainRingStack(
    f,
    twRing,
    pTop,
    0.96,
    9,
    trav,
    glassChamp,
    WARM_LIT,
    active,
    seed + 31,
    travPale,
    false // residential warm guestroom schedule `0.48..0.86`!
  );
  // Sculptural bright pale travertine rooftop crown frame + penthouse lounge (`y ≈ 1.34`)
  parapet(f, twU0, twV0, twU1, twV1, twTop, 0.036, 0.030, travPale);
  const pentU0 = twU0 + 0.12 * uSc, pentU1 = twU1 - 0.12 * uSc;
  const pentV0 = twV0 + 0.12 * vSc, pentV1 = twV1 - 0.12 * vSc;
  const pentH = 0.115;
  f.rbox(s, pentU0, pentV0, pentU1, pentV1, twTop, pentH, travPale, { top: wc(rgb('#6f9a55')) });
  emitGlazedFace(f, (pentU0 + pentU1) * 0.5, pentV1, 0, 1, -(pentU1 - pentU0) * 0.44, (pentU1 - pentU0) * 0.44, twTop + 0.016, twTop + pentH - 0.014, {
    bays: 4,
    mullionCol: travPale,
    glassCol: glassChamp,
    active,
    seed: seed + 55,
    eMin: 0.80,
    eMax: 0.86,
    warmShare: 0.85,
  });
  emitObstructionBeacon(f, (pentU0 + pentU1) * 0.5, (pentV0 + pentV1) * 0.5, twTop + pentH, 0.042, active, wc);

  // 3. Offset Cabana & Infinity Pool Wing separated by EXACT `0.04` reveal gap (`u ∈ [+0.28, +0.84]`, `v ∈ [-0.62, +0.54]`)
  const cwU0 = 0.28 * uSc, cwU1 = 0.84 * uSc; // gap from twU1 (+0.24) is exact 0.04!
  const cwV0 = -0.62 * vSc, cwV1 = 0.54 * vSc;
  // Narrow recessed glazed sky-corridor bridging the `0.04` gap (`u ∈ [0.242, 0.278]`, `v ∈ [-0.14, +0.06]`)
  f.rbox(g, twU1 + 0.002, -0.14 * vSc, cwU0 - 0.002, 0.06 * vSc, pTop + 0.02, 0.56, dayGlassTint(glassChamp, WARM_LIT, active, 0.14), {
    e: active ? 0.56 : 0,
  });

  const cwRing = (_t: number): Pt2[] => rectRing(cwU0, cwV0, cwU1, cwV1);
  const cwTop = emitCurtainRingStack(
    f,
    cwRing,
    pTop,
    0.62,
    6,
    trav,
    glassChamp,
    WARM_LIT,
    active,
    seed + 97,
    travPale,
    false
  );

  // 4. Framed Turquoise Rooftop Infinity Pool (`3.14`) + Teak Sun Deck + Mini White Cabanas atop Cabana Wing!
  // Crisp bright pale travertine parapet separating rooftop deck from grass/skyline
  parapet(f, cwU0, cwV0, cwU1, cwV1, cwTop, 0.044, 0.032, travPale);

  // Teak sun deck (`v ∈ [cwV0 + 0.036, -0.02]`, `y = cwTop + 0.002..cwTop + 0.009`)
  const deckU0 = cwU0 + 0.036 * uSc, deckU1 = cwU1 - 0.036 * uSc;
  const deckV0 = cwV0 + 0.036 * vSc, deckV1 = -0.02 * vSc;
  f.rbox(s, deckU0, deckV0, deckU1, deckV1, cwTop + 0.002, 0.007, teakCol);

  // Framed Turquoise Infinity Pool (`v ∈ [+0.02, cwV1 - 0.036]`, `f.b.e` with `e = 3.14` when active, `f.b.g` with `0` when dark!)
  const poolU0 = cwU0 + 0.036 * uSc, poolU1 = cwU1 - 0.036 * uSc;
  const poolV0 = 0.02 * vSc, poolV1 = cwV1 - 0.036 * vSc;
  // Pale coping curb around pool (`cwTop + 0.002..cwTop + 0.012`), split into 4 perimeter strips so water flat never overlaps!
  const rimW = 0.026 * uSc;
  f.rbox(s, poolU0, poolV0, poolU1, poolV0 + rimW, cwTop + 0.002, 0.012, travPale);
  f.rbox(s, poolU0, poolV1 - rimW, poolU1, poolV1, cwTop + 0.002, 0.012, travPale);
  f.rbox(s, poolU0, poolV0 + rimW, poolU0 + rimW, poolV1 - rimW, cwTop + 0.002, 0.012, travPale);
  f.rbox(s, poolU1 - rimW, poolV0 + rimW, poolU1, poolV1 - rimW, cwTop + 0.002, 0.012, travPale);
  // Glowing turquoise pool surface (`e = 3.14` in `f.b.e` when active; `e = 0` in `f.b.g` when dark)
  f.flat(
    active ? e : g,
    poolU0 + rimW,
    poolV0 + rimW,
    poolU1 - rimW,
    poolV1 - rimW,
    cwTop + 0.011,
    active ? POOL_TURQ : poolCol,
    active ? 3.14 : 0
  );

  // Mini white resort cabanas & sun loungers on the teak deck (`detail()`)
  detail(f, () => {
    const deckTop = cwTop + 0.009;
    for (const cv of [deckV0 + 0.12 * vSc, deckV1 - 0.14 * vSc]) {
      const cu = (deckU0 + deckU1) * 0.5;
      // 4 slim white cabana posts + flat white canopy + lounger pads
      for (const du of [-0.085 * uSc, 0.085 * uSc]) {
        for (const dv of [-0.055 * vSc, 0.055 * vSc]) {
          f.box(s, cu + du, deckTop, cv + dv, 0.008, 0.078, 0.008, wht);
        }
      }
      f.box(s, cu, deckTop + 0.078, cv, 0.19 * uSc, 0.012, 0.13 * vSc, wht, { top: travPale });
      f.box(s, cu - 0.036 * uSc, deckTop, cv, 0.042, 0.016, 0.09, travPale);
      f.box(s, cu + 0.036 * uSc, deckTop, cv, 0.042, 0.016, 0.09, travPale);
    }
  });
  // Podium setback palm trees (auto-handles near fronds + far cone canopy, strictly inside lot!)
  emitPalmTree(f, -0.70 * uSc, 0.74 * vSc, plazaY, 0.25, 0.02, -0.02, wc);
  emitPalmTree(f, 0.70 * uSc, 0.74 * vSc, plazaY, 0.25, -0.02, -0.02, wc);
  farOnly(f, () => {
    f.box(s, (deckU0 + deckU1) * 0.5, cwTop + 0.012, (deckV0 + deckV1) * 0.5, (deckU1 - deckU0) * 0.7, 0.055, (deckV1 - deckV0) * 0.65, wht);
  });

  // 5. Contemporary Resort Porte-Cochère (`+v`)
  emitGrandPorteCochere(f, pV1, plazaY, {
    depth: 0.26 * vSc,
    halfU: 0.34 * uSc,
    canopyH: 0.148,
    frameCol: slateCol,
    topCol: travPale,
    trimCol: gold,
    active,
    wc,
  });
}

function buildGrandHotel(lot: Lot): void {
  const { f, hu, hv } = lot;
  const boarded = lot.abandoned || lot.damaged;
  const active = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 173 + lot.ty * 97 + 731;
  const variant = stratifiedIndex(...latticeXY(lot), 3, 731);

  if (variant === 0) {
    buildGrandHotelBelleEpoque(f, hu, hv, active, wc, seed);
  } else if (variant === 1) {
    buildGrandHotelArtDeco(f, hu, hv, active, wc, seed);
  } else {
    buildGrandHotelResortTower(f, hu, hv, active, wc, seed);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Exported Registry Map                                                                      */
/* ------------------------------------------------------------------------------------------ */

export const TOURISM_TRANSPORT_BUILDERS: Record<TourismTransportStructureType, (lot: Lot) => void> = {
  // [review-fix] airports keep their authored colours (runway, apron, terminal), like the airfield: the city colour grade
  // would otherwise tint the pale lot pad with a ground hue, which brought back the lighter turf patch beside the runway
  regional_airport: keepColours(buildRegionalAirport),
  international_airport: keepColours(buildInternationalAirport),
  cruise_terminal: buildCruiseTerminal,
  tour_bus_depot: buildTourBusDepot,
  grand_hotel: buildGrandHotel,
};
