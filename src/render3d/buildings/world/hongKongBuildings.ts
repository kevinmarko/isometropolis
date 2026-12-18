/**
 * `hong_kong_kowloon` district theme (Hong Kong Kowloon & Victoria Harbour): 35 buildings (8 D1, 11 D2, 16 D3).
 * Registered in WORLD_STYLE_BUILDERS via this file's HONG_KONG_ENTRIES array.
 *
 *  - D1 (8):  hkTongLauShophouse, hkTaiOStiltHouse, hkHakkaWalledVillage, hkPeakColonialBungalow (houses),
 *             hkDaiPaiDong (market), hkChaChaanTeng (tavern), hkSheungWanArcadedTongLau (townhouse),
 *             hkRepulseBayVilla (villa)
 *  - D2 (11): hkMongKokNeonWalkup, hkMonsterBuilding, hkChoiHungEstate, hkChungkingMansions (apartments),
 *             hkMidLevelsDecoTownhouse (townhouse), hkShekOVilla (villa), hkTempleStreetMarket (market),
 *             hkLanKwaiFongTerraceBar (tavern), hkWesternMarket, hkMongKokMall (emporiums), hkDomedColonialBank (bank)
 *  - D3 (16): hkBankOfChinaTower, hkHsbcMainBuilding, hkIccTower, hkIfcTwo, hkCentralPlaza, hkTheCenter,
 *             hkLippoCentre, hkJardineHouse, hkCheungKongCenter, hkHopewellCentre (offices), hkTheArch, hkHighcliff,
 *             hkHarbourfrontLandmark, hkPublicHousingTrident (apartments), hkTimesSquare (emporium),
 *             hkStandardCharteredTower (bank)
 *
 * Signature props: projecting neon blade signs (emissive 0.90-2.0 band only), bamboo scaffolding, rooftop water
 * tanks and tin sheds, window A/C units, laundry poles, red taxis and minibuses, LED crowns on the towers.
 * Salt band 3000-3049. The theme entries carry no era, so the looks react to the lot only (lit, boarded, size).
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { mix, rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, farOnly, hash01, pad, parapet } from '../kit.ts';
import type { WorldStyleBuilderEntry } from '../worldStyles.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  RED_BEACON,
  WARM_LIT,
  curtainBands,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import type { LotMetrics, Pt2 } from './shared.ts';
import { arches, awningStripes, balcony, bays, floors, front, on as wallPt, panel, right, shutters } from './dressing.ts';
import type { Face } from './dressing.ts';

// ------------------------------------------------------------------ PALETTE

const CONCRETE = rgb('#cfc8b8');
const CONCRETE_DK = rgb('#aaa496');
const WHITEWASH = rgb('#f2eee3');
const TONG_GREEN = rgb('#86b69c');
const TONG_PINK = rgb('#e6aa9d');
const TONG_YELLOW = rgb('#e6c97c');
const TONG_BLUE = rgb('#92b6cd');
const TONG_CREAM = rgb('#ebdfc3');
const TILE_GREEN = rgb('#4f9c7c');
const TILE_GREY = rgb('#808a94');
const TERRACOTTA = rgb('#c4694a');
const RED_BRICK = rgb('#b65c44');
/** Lifted tile / brick tones (night-review): deep reds collapse to black under the blue night ambient. */
const TILE_LIFT = rgb('#e2917a');
const BRICK_LIFT = rgb('#cf7a62');
const GRANITE = rgb('#c1bcaf');
const GRANITE_DK = rgb('#8f8b82');
const COPPER = rgb('#5fae9a');
const GLASS_BLUE = rgb('#6a98b8');
const GLASS_TEAL = rgb('#4f9ea8');
const GLASS_GOLD = rgb('#b9a870');
const GLASS_SILVER = rgb('#9db8ca');
const GLASS_NAVY = rgb('#4c6d90');
const STEEL = rgb('#bcc4cc');
const STEEL_DK = rgb('#69737f');
const BAMBOO = rgb('#d0b064');
const BAMBOO_DK = rgb('#a98a46');
const NET_GREEN = rgb('#3f8159');
const TIN_BLUE = rgb('#4f8ac6');
const TIN_ORANGE = rgb('#dc853c');
const TIN_GREEN = rgb('#5e9d6c');
const TIN_RED = rgb('#c6563f');
const AC_WHITE = rgb('#e8eaea');
const TANK_BLUE = rgb('#4a80bd');
const TAXI_RED = rgb('#d83a32');
const WOOD = rgb('#a47a50');
const WOOD_DK = rgb('#7d5b3a');
const LEAF = rgb('#4f9a44');
const LEAF_DK = rgb('#2f7040');
const POOL = rgb('#1f8696');
const IRON = rgb('#4b535e');
const GOLD = rgb('#e4be58');
const RED_LANTERN = rgb('#e03a30');
const NEON_WHITE = rgb('#fff4dc');

const NEON: readonly RGB[] = [
  rgb('#ff3a52'),
  rgb('#ff4fb4'),
  rgb('#33e3f2'),
  rgb('#3dff8e'),
  rgb('#ffd43c'),
  rgb('#ff8c2e'),
  rgb('#5a86ff'),
  rgb('#fff0c8'),
];

// ------------------------------------------------------------------ CONTEXT & PRIMITIVES

interface C {
  lot: Lot;
  f: Frame;
  m: LotMetrics;
  hu: number;
  hv: number;
  /** Half extents of the safe building area (lot minus margin). */
  bw: number;
  bd: number;
  on: boolean;
  boarded: boolean;
  /** Height scale: 1.0 at a 2x2 level-3 lot, about 0.62 on a 1x1 lot. */
  hs: number;
  seed: number;
  wc: (c: RGB) => RGB;
  r: (k: number) => number;
}

function mk(lot: Lot, hsMax = 1): C {
  const m = lotMetrics(lot);
  return {
    lot,
    f: lot.f,
    m,
    hu: lot.hu,
    hv: lot.hv,
    bw: m.w / 2,
    bd: m.d / 2,
    on: m.on,
    boarded: m.boarded,
    hs: Math.min(hsMax, Math.max(0.62, m.heightScale / 1.64)),
    seed: m.seed,
    wc: m.wc,
    r: (k: number) => lot.r(3000 + k),
  };
}

/** hash01 with the salt kept inside the 3000-3049 band. */
const h01 = (a: number, b: number, k: number): number => hash01(a, b, 3000 + (k % 50));

/** Neon tube brightness, strictly inside the 1.2-1.4 neon-sign band. */
const neonE = (i: number): number => 1.2 + (Math.abs(i) % 5) * 0.04;

/** Lit window brightness on a residential lot (0.23-0.88 band). */
const resE = (h: number): number => 0.42 + h * 0.34;

function ground(c: C, col: RGB): void {
  pad(c.f, -c.hu + 0.025, -c.hv + 0.025, c.hu - 0.025, c.hv - 0.025, col, 0, 0.01);
}

/** A low slab standing on the ground pad (top at y + h, never level with the pad top at 0.01). */
function slab(c: C, u0: number, v0: number, u1: number, v1: number, col: RGB, y = 0.01, h = 0.004): void {
  c.f.rbox(c.f.b.s, u0, v0, u1, v1, y, h, col, { top: col });
}

function rect(hw: number, hd: number, cu = 0, cv = 0): Pt2[] {
  return rectRing(cu - hw, cv - hd, cu + hw, cv + hd);
}

/** Clockwise (outward-normal) ordering for an arbitrary simple ring. */
function cw(pts: Pt2[]): Pt2[] {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a > 0 ? pts.slice().reverse() : pts;
}

/** Rectangle with all four corners cut by `ch`. */
function chamfered(hw: number, hd: number, ch: number, cu = 0, cv = 0): Pt2[] {
  const k = Math.min(ch, hw * 0.45, hd * 0.45);
  return [
    [cu + hw, cv + hd - k],
    [cu + hw, cv - hd + k],
    [cu + hw - k, cv - hd],
    [cu - hw + k, cv - hd],
    [cu - hw, cv - hd + k],
    [cu - hw, cv + hd - k],
    [cu - hw + k, cv + hd],
    [cu + hw - k, cv + hd],
  ];
}

/** Star plan: `n` rectangular wings (length a, half width w) starting at `a0` radians, clockwise. */
function starRing(n: number, a: number, w: number, a0: number): Pt2[] {
  const pts: Pt2[] = [];
  for (let k = 0; k < n; k++) {
    const th = a0 - (k / n) * Math.PI * 2;
    const th2 = a0 - ((k + 1) / n) * Math.PI * 2;
    const d: Pt2 = [Math.cos(th), Math.sin(th)];
    const d2: Pt2 = [Math.cos(th2), Math.sin(th2)];
    const rr: Pt2 = [d[1], -d[0]]; // right-hand perpendicular of this wing
    const l2: Pt2 = [-d2[1], d2[0]]; // left-hand perpendicular of the next wing
    pts.push([d[0] * a - rr[0] * w, d[1] * a - rr[1] * w]);
    pts.push([d[0] * a + rr[0] * w, d[1] * a + rr[1] * w]);
    // inner corner: rr*w + s*d = l2*w + t*d2
    const bx = (l2[0] - rr[0]) * w;
    const by = (l2[1] - rr[1]) * w;
    const det = d[0] * -d2[1] - d[1] * -d2[0];
    const s = Math.abs(det) < 1e-6 ? 0 : (bx * -d2[1] - by * -d2[0]) / det;
    pts.push([rr[0] * w + s * d[0], rr[1] * w + s * d[1]]);
  }
  return pts;
}

function stack(
  c: C,
  ringFn: (t: number) => Pt2[],
  y0: number,
  H: number,
  bands: number,
  wall: RGB,
  glass: RGB,
  litCol: RGB,
  o: { office?: boolean; masonry?: boolean; top?: RGB; salt?: number } = {}
): number {
  return emitCurtainRingStack(
    c.f,
    ringFn,
    y0,
    H,
    bands,
    c.wc(wall),
    glass,
    litCol,
    c.on,
    c.seed + (o.salt ?? 0),
    o.top ?? shade(wall, 1.1),
    o.office ?? false,
    o.masonry ?? true
  );
}

/** A box proud of a wall face: `t` along the wall, `out` = gap from the wall, `wa` = width along, `d` = depth out. */
function wallBox(f: Frame, face: Face, t: number, y: number, out: number, wa: number, h: number, d: number, col: RGB, bat?: GeoBatch, e = 0): void {
  const q = wallPt(face, t, y, out + d / 2);
  const along = face.side === 0 || face.side === 2;
  f.box(bat ?? f.b.s, q[0], y, q[2], along ? wa : d, h, along ? d : wa, col, e > 0 ? { e } : {});
}

/** Free-standing neon box (emissive only when the lot is powered). */
function neonBox(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, i: number): void {
  const f = c.f;
  if (c.on) f.box(f.b.e, u, y, v, su, sy, sv, col, { e: neonE(i) });
  else f.box(f.b.s, u, y, v, su, sy, sv, shade(col, 0.9));
}

/** Projecting vertical neon blade sign (front or right wall only: the walls the camera sees). */
function blade(c: C, face: Face, t: number, y: number, h: number, col: RGB, i: number, depth = 0.05): void {
  const f = c.f;
  detail(f, () => {
    const along = face.side === 0;
    const sw = 0.012;
    const q = wallPt(face, t, y, 0.006 + depth / 2);
    const bat = c.on ? f.b.e : f.b.s;
    const e = c.on ? neonE(i) : 0;
    f.box(bat, q[0], y, q[2], along ? sw : depth, h, along ? depth : sw, c.on ? col : shade(col, 0.9), e > 0 ? { e } : {});
    const n = Math.max(2, Math.floor(h / 0.05));
    const bh = ((h - 0.024) / n) * 0.55;
    const bar = c.on ? mix(col, NEON_WHITE, 0.5) : NEON_WHITE;
    for (let k = 0; k < n; k++) {
      const yy = y + 0.012 + (k * (h - 0.024)) / n;
      const bu = q[0] + (along ? sw / 2 + 0.0015 : 0);
      const bv = q[2] + (along ? 0 : sw / 2 + 0.0015);
      f.box(bat, bu, yy, bv, along ? 0.003 : depth * 0.7, bh, along ? depth * 0.7 : 0.003, bar, e > 0 ? { e: Math.min(1.4, e + 0.06) } : {});
    }
  });
}

/** Horizontal neon fascia board on a wall (lettering as two light bars). */
function fascia(c: C, face: Face, t0: number, t1: number, y: number, h: number, col: RGB, i: number): void {
  const f = c.f;
  detail(f, () => {
    const bat = c.on ? f.b.e : f.b.s;
    const e = c.on ? neonE(i) : 0;
    const w = t1 - t0;
    wallBox(f, face, (t0 + t1) / 2, y, 0.004, w, h, 0.014, c.on ? col : shade(col, 0.9), bat, e);
    const bar = c.on ? mix(col, NEON_WHITE, 0.55) : NEON_WHITE;
    wallBox(f, face, (t0 + t1) / 2, y + h * 0.24, 0.0185, w * 0.8, h * 0.52, 0.003, bar, bat, e > 0 ? Math.min(1.4, e + 0.06) : 0);
  });
}

/** Window A/C compressor boxes hung under the windows of an `emitCurtainRingStack` wall. */
function acGrid(c: C, face: Face, y0: number, H: number, nBands: number, k: number, density = 0.55, masonry = true): void {
  const rows = floors(y0, H, nBands, masonry);
  const bs = bays(face.half, masonry);
  detail(c.f, () => {
    rows.forEach((row, ri) =>
      bs.forEach((b, bi) => {
        if (h01(c.seed + ri * 13 + bi * 7 + k, ri * 5 + bi + k, 11) > density) return;
        const w = Math.min(0.036, b.w * 0.78);
        const tu = b.t + (h01(bi, ri + k, 13) - 0.5) * b.w * 0.2;
        const tone = 0.9 + h01(ri + k, bi, 12) * 0.12;
        wallBox(c.f, face, tu, row.y + 0.003, 0.003, w, 0.022, 0.022, shade(AC_WHITE, tone));
        wallBox(c.f, face, tu, row.y + 0.007, 0.025, w * 0.72, 0.014, 0.003, STEEL_DK);
      })
    );
  });
}

/** Ground-floor recessed street arcade colonnade piers + proud shopfront fascia/lights (near-only). */
function streetArcade(c: C, hw: number, hd: number, y0: number, arcH: number, nPiers = 4, col: RGB = WHITEWASH): void {
  const f = c.f;
  detail(f, () => {
    for (let i = 0; i <= nPiers; i++) {
      const u = -hw + 0.02 + ((hw * 2 - 0.04) * i) / nPiers;
      f.box(f.b.s, u, y0, hd + 0.018, 0.016, arcH, 0.016, col, { top: CONCRETE });
    }
    f.box(f.b.s, 0, y0 + arcH, hd + 0.014, hw * 2, 0.012, 0.026, shade(col, 0.94));
    for (let i = 0; i < nPiers; i++) {
      const u = -hw + 0.02 + ((hw * 2 - 0.04) * (i + 0.5)) / nPiers;
      f.box(c.on ? f.b.e : f.b.s, u, y0 + arcH - 0.008, hd + 0.014, 0.012, 0.008, 0.012, c.on ? WARM_LIT : STEEL, c.on ? { e: 2.7 } : {});
    }
  });
}

/** Bamboo scaffolding with green safety net on a wall span. */
function scaffold(c: C, face: Face, t0: number, t1: number, y0: number, y1: number): void {
  const f = c.f;
  detail(f, () => {
    const n = Math.max(3, Math.round((t1 - t0) / 0.07));
    for (let i = 0; i <= n; i++) wallBox(f, face, t0 + ((t1 - t0) * i) / n, y0, 0.04, 0.007, y1 - y0, 0.007, BAMBOO);
    const rows = Math.max(2, Math.floor((y1 - y0) / 0.085));
    for (let k = 1; k <= rows; k++) {
      const yy = y0 + (k * (y1 - y0)) / (rows + 0.4);
      wallBox(f, face, (t0 + t1) / 2, yy, 0.034, t1 - t0, 0.006, 0.006, BAMBOO_DK);
    }
    // net hangs outside the poles over the upper part of the frame
    panel(f, face, t0 - 0.004, t1 + 0.004, y0 + (y1 - y0) * 0.35, y1, NET_GREEN, 0.0515);
  });
}

function tank(c: C, u: number, y: number, v: number, r = 0.03, h = 0.036, col: RGB = TANK_BLUE): void {
  detail(c.f, () => {
    for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) c.f.box(c.f.b.s, u + du * r * 0.62, y, v + dv * r * 0.62, 0.006, 0.02, 0.006, STEEL_DK);
    c.f.cyl(c.f.b.s, u, y + 0.02, v, r, h, col, 8, r, shade(col, 1.25));
  });
}

function tinShed(c: C, u: number, y: number, v: number, w: number, d: number, h: number, wall: RGB, roof: RGB): void {
  detail(c.f, () => {
    c.f.box(c.f.b.s, u, y, v, w, h, d, wall);
    c.f.gable(c.f.b.s, u, y + h, v, w, d, 0.018, roof, w >= d, 0.006);
  });
}

/** Rooftop: parapet, tin shed, water tanks and a row of outdoor A/C units. */
function roofKit(c: C, u0: number, v0: number, u1: number, v1: number, y: number, k: number, o: { shed?: boolean; tanks?: number; ac?: number; para?: boolean; mast?: boolean } = {}): void {
  const f = c.f;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (o.para !== false) parapet(f, u0, v0, u1, v1, y, 0.014, 0.012, shade(CONCRETE, 1.06));
  const base = y + 0.003;
  if (o.shed !== false && du > 0.2 && dv > 0.2) {
    const flip = h01(k, 1, 14) < 0.5 ? -1 : 1;
    const shedRoof = [TIN_BLUE, TIN_ORANGE, TIN_GREEN, TIN_RED][Math.floor(h01(k, 2, 15) * 4)];
    tinShed(c, u0 + du * (flip < 0 ? 0.24 : 0.76), base, v0 + dv * 0.3, du * 0.22, dv * 0.2, 0.034, shade(CONCRETE_DK, 1.05), shedRoof);
  }
  const nt = o.tanks ?? 1;
  for (let i = 0; i < nt; i++) tank(c, u0 + du * (0.3 + (i + 0.5) * (0.5 / nt)), base, v0 + dv * 0.7, Math.min(0.03, du * 0.07), 0.034, i % 2 ? shade(TANK_BLUE, 1.2) : TANK_BLUE);
  const na = o.ac ?? 3;
  detail(f, () => {
    for (let i = 0; i < na; i++) {
      f.box(f.b.s, u0 + du * (0.2 + (i * 0.6) / Math.max(1, na)), base, v0 + dv * 0.52, 0.04, 0.024, 0.03, shade(AC_WHITE, 0.94));
    }
  });
  if (o.mast) {
    detail(f, () => {
      f.box(f.b.m, (u0 + u1) / 2, base, v0 + dv * 0.42, 0.005, 0.06, 0.005, STEEL_DK);
      f.box(f.b.m, (u0 + u1) / 2, base + 0.045, v0 + dv * 0.42, 0.04, 0.004, 0.004, STEEL_DK);
    });
  }
}

/** A little red taxi at the kerb, nose along +u. */
function taxi(f: Frame, u: number, v: number): void {
  detail(f, () => {
    f.box(f.b.s, u, 0.012, v, 0.09, 0.02, 0.036, TAXI_RED, { top: shade(TAXI_RED, 1.1) });
    f.box(f.b.s, u - 0.006, 0.032, v, 0.05, 0.016, 0.032, rgb('#4a6a86'), { top: STEEL });
  });
}

/** Cream and red public light bus. */
function minibus(f: Frame, u: number, v: number): void {
  detail(f, () => {
    f.box(f.b.s, u, 0.012, v, 0.12, 0.034, 0.04, rgb('#f0e8d2'), { top: TAXI_RED });
    f.box(f.b.s, u + 0.004, 0.026, v, 0.098, 0.012, 0.0415, rgb('#4a6a86'), { top: rgb('#4a6a86') });
  });
}

/** Green Hong Kong double-decker tram. */
function tram(f: Frame, u: number, v: number): void {
  detail(f, () => {
    f.box(f.b.s, u, 0.012, v, 0.22, 0.07, 0.044, rgb('#3f8f5f'), { top: shade(rgb('#3f8f5f'), 1.15) });
    f.box(f.b.s, u, 0.03, v, 0.206, 0.012, 0.0455, rgb('#e8eee4'), { top: rgb('#e8eee4') });
    f.box(f.b.s, u, 0.056, v, 0.206, 0.012, 0.0455, rgb('#e8eee4'), { top: rgb('#e8eee4') });
  });
}

/** Kerbside life: a taxi, minibus or (on wide lots) a tram, plus a lamp that glows only when powered. */
function kerb(c: C, k: number): void {
  if (c.boarded) return;
  const { f, hu, hv } = c;
  const side = c.r(35 + (k % 4)) < 0.5 ? -1 : 1;
  const kind = (k + Math.floor(c.r(39) * 3)) % 3;
  const v = hv - 0.05;
  if (kind === 0 || (kind === 2 && hu < 0.9)) taxi(f, side * hu * 0.42, v);
  else if (kind === 1) minibus(f, side * hu * 0.4, v);
  else tram(f, side * hu * 0.36, v);
  detail(f, () => {
    f.box(f.b.s, -side * (hu - 0.06), 0.012, hv - 0.04, 0.009, 0.11, 0.009, IRON);
    if (c.on) f.box(f.b.e, -side * (hu - 0.06), 0.122, hv - 0.04, 0.022, 0.018, 0.022, WARM_LIT, { e: 2.7 });
    else f.box(f.b.s, -side * (hu - 0.06), 0.122, hv - 0.04, 0.022, 0.018, 0.022, STEEL);
  });
}

/** A small tropical tree (banyan / palm-ish) standing on the pavement. */
function tree(c: C, u: number, v: number, s = 1, y = 0.01): void {
  detail(c.f, () => {
    c.f.box(c.f.b.s, u, y, v, 0.014 * s, 0.05 * s, 0.014 * s, WOOD_DK);
    c.f.dome(c.f.b.s, u, y + 0.04 * s, v, 0.05 * s, LEAF, 8, 3, 0.8);
    c.f.dome(c.f.b.s, u + 0.02 * s, y + 0.06 * s, v - 0.01 * s, 0.034 * s, shade(LEAF, 1.15), 6, 2, 0.8);
  });
}

function palm(c: C, u: number, v: number, h = 0.12, y = 0.01): void {
  detail(c.f, () => {
    c.f.cyl(c.f.b.s, u, y, v, 0.008, h, WOOD, 5, 0.006);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.5;
      const du = Math.cos(a) * 0.045;
      const dv = Math.sin(a) * 0.045;
      c.f.quad(c.f.b.s, [u, y + h, v], [u + du * 0.5 + dv * 0.18, y + h + 0.012, v + dv * 0.5 - du * 0.18], [u + du, y + h - 0.018, v + dv], [u + du * 0.5 - dv * 0.18, y + h + 0.012, v + dv * 0.5 + du * 0.18], LEAF_DK);
    }
  });
}

/** Laundry hung on a bamboo pole out of a window (near-only). */
function laundry(c: C, face: Face, t: number, y: number, k: number): void {
  detail(c.f, () => {
    wallBox(c.f, face, t, y, 0.004, 0.006, 0.006, 0.075, BAMBOO);
    const cols = [rgb('#e8e8f0'), rgb('#e86a6a'), rgb('#6a9ae8'), rgb('#f0d060')];
    for (let i = 0; i < 3; i++) {
      wallBox(c.f, face, t + (i - 1) * 0.011, y - 0.026, 0.014 + i * 0.019, 0.008, 0.03, 0.003, cols[(k + i) % 4]);
    }
  });
}

/** Triangular gable end quad pair helper: wall quad between two corner points with per-end heights. */
function wallSeg(f: Frame, bat: GeoBatch, a: Pt2, b: Pt2, ya0: number, ya1: number, yb0: number, yb1: number, col: RGB, e = 0): void {
  f.quad(bat, [a[0], ya0, a[1]], [b[0], yb0, b[1]], [b[0], yb1, b[1]], [a[0], ya1, a[1]], col, e);
}

/** Flat tilted roof quad rising towards -v (front low, back high). */
function slopeBackUp(f: Frame, bat: GeoBatch, u0: number, v0: number, u1: number, v1: number, yFront: number, yBack: number, col: RGB, e = 0): void {
  f.quad(bat, [u0, yFront, v1], [u1, yFront, v1], [u1, yBack, v0], [u0, yBack, v0], col, e);
}

/** LED crown / architectural accent band ring around a rectangle (proud of walls), steady 2.74 glow when powered. */
function ledBand(c: C, hw: number, hd: number, y: number, h: number, col: RGB, _i: number, out = 0.006): void {
  const f = c.f;
  const bat = c.on ? f.b.e : f.b.s;
  const e = c.on ? 2.74 : 0;
  const cc = c.on ? col : shade(mix(col, NEON_WHITE, 0.5), 0.92);
  const o = e > 0 ? { e } : {};
  f.box(bat, 0, y, hd + out / 2, hw * 2 + out * 2, h, out, cc, o);
  f.box(bat, 0, y, -hd - out / 2, hw * 2 + out * 2, h, out, cc, o);
  f.box(bat, hw + out / 2, y, 0, out, h, hd * 2, cc, o);
  f.box(bat, -hw - out / 2, y, 0, out, h, hd * 2, cc, o);
}

/** Tower foot: a taxi and a small plaza lamp (powered lots only glow). */
function towerFoot(c: C, k: number): void {
  kerb(c, k);
  if (c.hu >= 0.9 && !c.boarded) {
    tree(c, -c.hu + 0.1, c.hv - 0.09, 1.1);
    tree(c, c.hu - 0.1, -c.hv + 0.1, 1.1);
  }
}

/** Floor rows of a stack and the Y of its roof deck (matches `emitCurtainRingStack`). */
function fl(y0: number, H: number, bands: number, masonry = true): { rows: Array<{ y: number; h: number }>; n: number; bandH: number; spH: number; top: number } {
  const { bandH, spH } = curtainBands(H, bands, masonry);
  const rows = floors(y0, H, bands, masonry);
  const n = rows.length;
  // small lots get fewer floors: pad so fixed floor indices stay valid (they then reuse the top floor)
  while (rows.length < 10) rows.push(rows[n - 1]);
  return { rows, n, bandH, spH, top: y0 + H + spH * 0.8 };
}

/** Rectangle with all four corners rounded (clockwise). */
function roundRect(hw: number, hd: number, r: number, seg = 3, cu = 0, cv = 0): Pt2[] {
  const k = Math.min(r, hw * 0.9, hd * 0.9);
  const pts: Pt2[] = [];
  const cs: Array<[number, number, number]> = [
    [hw - k, hd - k, 90],
    [hw - k, -hd + k, 0],
    [-hw + k, -hd + k, -90],
    [-hw + k, hd - k, -180],
  ];
  for (const [x, z, a0] of cs) {
    for (let i = 0; i <= seg; i++) {
      const a = ((a0 - (i / seg) * 90) * Math.PI) / 180;
      pts.push([cu + x + Math.cos(a) * k, cv + z + Math.sin(a) * k]);
    }
  }
  return pts;
}

/** Window-sized glass panel proud of a wall, glowing only when `lit` (residential band). */
function glassPanel(c: C, face: Face, t0: number, t1: number, y0: number, y1: number, k: number, out = 0.0035): void {
  const lit = c.on && h01(k, Math.round(y0 * 100), 16) < 0.7;
  panel(c.f, face, t0, t1, y0, y1, dayGlassTint(GLASS_BLUE, WARM_LIT, lit, 0.15), out, lit ? resE(h01(k, 3, 17)) : 0, c.f.b.g);
}

/** Always-lit doorway glow (residential band), a glass panel so it stays dark glass by day. */
function litDoor(c: C, face: Face, t0: number, t1: number, y0: number, y1: number, out = 0.0045): void {
  panel(c.f, face, t0, t1, y0, y1, dayGlassTint(GLASS_BLUE, WARM_LIT, c.on, 0.15), out, c.on ? 0.74 : 0, c.f.b.g);
}

/** Pool at night: dark water body with a few under-water lamps (steady 2.5+ band), never one flat glowing panel. */
function litPool(c: C, u0: number, v0: number, u1: number, v1: number, y: number, deckTop = y): void {
  const f = c.f;
  const water = shade(POOL, 1.0);
  f.rbox(f.b.s, u0, v0, u1, v1, y, 0.003, water, { top: water });
  if (!c.on) return;
  const du = u1 - u0;
  const dv = v1 - v0;
  const long = du >= dv;
  const n = Math.max(3, Math.min(6, Math.floor((long ? du : dv) / 0.09)));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const lu = long ? u0 + du * t : u0 + du * 0.5;
    const lv = long ? v0 + dv * 0.5 : v0 + dv * t;
    f.box(f.b.e, lu, deckTop + 0.002, lv, 0.034, 0.003, 0.034, rgb('#7fe4f0'), { e: 2.5 });
  }
}

// ------------------------------------------------------------------ D1: LOW DENSITY (8)

// Kowloon tong lau (Chinese tenement shophouse): 3-4 storeys, cantilevered balconies, shop at street level, rooftop huts.
function buildTongLau(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, CONCRETE_DK);
  const hw = c.bw * 0.7;
  const hd = c.bd * 0.78;
  const y0 = 0.012;
  const H = 0.31 * c.hs;
  const wall = [TONG_GREEN, TONG_PINK, TONG_YELLOW, TONG_BLUE][Math.floor(c.r(0) * 4)];
  stack(c, () => rect(hw, hd), y0, H, 3, wall, GLASS_BLUE, AMBER_LIT, { salt: 1 });
  const g = fl(y0, H, 3);
  const ff = front(hw, hd);
  const fr = right(hw, hd);
  // cantilevered balconies on the upper floors, A/C on every wall
  for (let k = 1; k < g.n; k++) {
    for (const s of [-1, 1]) balcony(f, ff, s * hw * 0.46, hw * 0.62, g.rows[k].y - 0.004, shade(wall, 1.1), IRON, 0.036);
    balcony(f, fr, 0, hd * 0.9, g.rows[k].y - 0.004, shade(wall, 1.1), IRON, 0.03);
  }
  acGrid(c, ff, y0, H, 3, 1, 0.5);
  acGrid(c, fr, y0, H, 3, 2, 0.45);
  // shop arcade piers + awning + fascia + neon blades
  streetArcade(c, hw, hd, y0, g.rows[1].y - y0 - g.spH, 3, shade(wall, 1.06));
  awningStripes(f, ff, -hw * 0.9, hw * 0.1, g.rows[0].y + 0.012, TAXI_RED, WHITEWASH, 6, 0.045);
  awningStripes(f, fr, -hd * 0.75, hd * 0.75, g.rows[0].y + 0.012, TIN_BLUE, WHITEWASH, 5, 0.036);
  fascia(c, ff, -hw * 0.86, hw * 0.46, g.rows[1].y - g.spH + 0.004, g.spH - 0.008, NEON[(c.r(2) * 3 | 0) + 2], 1);
  blade(c, ff, hw - 0.05, y0 + 0.07, 0.17, NEON[0], 2);
  blade(c, fr, hd * 0.5, y0 + 0.1, 0.12, NEON[4], 3, 0.04);
  if (c.r(1) < 0.4) scaffold(c, fr, -hd * 0.9, hd * 0.9, g.rows[1].y - 0.02, g.top - 0.01);
  else {
    laundry(c, fr, -hd * 0.4, g.rows[2].y + 0.04, 0);
    laundry(c, fr, hd * 0.35, g.rows[1].y + 0.04, 1);
  }
  roofKit(c, -hw, -hd, hw, hd, g.top, 1, { tanks: 2, mast: true });
  // second rooftop shack (the other side from the kit's shed), a bamboo-framed billboard and a tiled stair hatch
  const shackFlip = h01(1, 1, 14) < 0.5 ? 1 : -1;
  tinShed(c, shackFlip * hw * 0.5, g.top + 0.003, -hd * 0.5, hw * 0.46, hd * 0.3, 0.04, rgb('#c9c2ae'), TIN_GREEN);
  detail(f, () => {
    for (const s of [-1, 1]) f.box(f.b.s, s * hw * 0.3, g.top + 0.003, -hd * 0.86, 0.008, 0.045, 0.008, BAMBOO);
  });
  neonBox(c, 0, g.top + 0.028, -hd * 0.86, hw * 0.7, 0.036, 0.012, NEON[(c.r(2) * 3 | 0) + 4], 6);
  blade(c, ff, -hw + 0.05, y0 + 0.1, 0.13, NEON[6], 7, 0.045);
  kerb(c, 0);
}

// Tai O (Lantau) stilt house: timber piles over the tidal creek, corrugated tin roofs, a moored fishing boat.
function buildTaiOStilt(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  ground(c, rgb('#5f94a4'));
  const deckY = 0.1;
  const hw = c.bw * 0.6;
  const hd = c.bd * 0.44;
  const cv = -c.bd * 0.16;
  // piles under the main hut, the little annex and the walkway
  const pile = (u: number, v: number): void => f.box(f.b.s, u, 0.01, v, 0.015, deckY - 0.01, 0.015, WOOD_DK);
  for (const u of [-hw * 0.9, 0, hw * 0.9]) for (const v of [cv - hd * 0.85, cv + hd * 0.85]) pile(u, v);
  const aw = c.bw * 0.24;
  const au = c.bw * 0.62;
  for (const du of [-aw * 0.8, aw * 0.8]) for (const v of [cv - hd * 0.5, cv + hd * 0.5]) pile(au + du, v);
  for (const v of [cv + hd + 0.1, cv + hd + 0.2]) for (const u of [-hw * 0.74 - 0.04, -hw * 0.74 + 0.04]) if (v < hv - 0.05) pile(u, v);
  // decks
  f.box(f.b.s, 0, deckY, cv, hw * 2 + 0.05, 0.012, hd * 2 + 0.05, WOOD, { top: shade(WOOD, 1.12) });
  f.box(f.b.s, au, deckY, cv, aw * 2 + 0.04, 0.012, hd * 1.2 + 0.04, WOOD, { top: shade(WOOD, 1.12) });
  const wy = deckY + 0.012;
  const walkV1 = Math.min(hv - 0.05, cv + hd + 0.24);
  f.box(f.b.s, -hw * 0.74, deckY, (cv + hd + walkV1) / 2, 0.1, 0.012, walkV1 - cv - hd + 0.04, WOOD, { top: shade(WOOD, 1.18) });
  // main hut
  const hutH = 0.13;
  const plank = [rgb('#86aebd'), rgb('#c9a273'), rgb('#9ab88c')][Math.floor(c.r(3) * 3)];
  f.box(f.b.s, 0, wy, cv, hw * 2, hutH, hd * 2, plank, { top: shade(plank, 0.9) });
  const roofCol = [TIN_BLUE, TIN_ORANGE, TIN_RED][Math.floor(c.r(4) * 3)];
  f.gable(f.b.s, 0, wy + hutH, cv, hw * 2, hd * 2, 0.07, shade(roofCol, 1.22), true, 0.018);
  f.box(f.b.s, au, wy, cv, aw * 2, 0.1, hd * 1.2, shade(plank, 1.1), { top: shade(plank, 0.9) });
  f.gable(f.b.s, au, wy + 0.1, cv, aw * 2, hd * 1.2, 0.05, shade(roofCol, 1.3), false, 0.014);
  const ff: Face = { side: 0, plane: cv + hd, half: hw };
  const fa: Face = { side: 0, plane: cv + hd * 0.6, half: aw };
  glassPanel(c, ff, -hw * 0.72, -hw * 0.4, wy + 0.05, wy + 0.1, 4);
  glassPanel(c, ff, hw * 0.35, hw * 0.7, wy + 0.05, wy + 0.1, 5);
  glassPanel(c, ff, -hw * 0.3, -hw * 0.18, wy + 0.05, wy + 0.1, 9);
  glassPanel(c, ff, hw * 0.18, hw * 0.3, wy + 0.05, wy + 0.1, 10);
  panel(f, ff, -0.025, 0.025, wy + 0.002, wy + 0.09, WOOD_DK, 0.003);
  litDoor(c, ff, -0.016, 0.016, wy + 0.008, wy + 0.075);
  glassPanel(c, fa, au - 0.02, au + 0.02, wy + 0.04, wy + 0.08, 6);
  // porch lanterns, drying rack with hanging fish, a net and the boat
  detail(f, () => {
    for (const u of [-hw * 0.5, hw * 0.5]) {
      f.box(f.b.s, u, wy, cv + hd + 0.012, 0.008, 0.09, 0.008, WOOD_DK);
      f.box(c.on ? f.b.e : f.b.s, u, wy + 0.07, cv + hd + 0.03, 0.02, 0.026, 0.02, RED_LANTERN, c.on ? { e: 2.7 } : {});
    }
    // lantern posts along the jetty
    for (let i = 0; i < 2; i++) {
      const lv = cv + hd + 0.06 + i * ((walkV1 - cv - hd - 0.1) > 0.05 ? 0.1 : 0.0);
      const lu = -hw * 0.74 + 0.056;
      f.box(f.b.s, lu, deckY + 0.012, lv, 0.006, 0.05, 0.006, WOOD_DK);
      f.box(c.on ? f.b.e : f.b.s, lu, deckY + 0.058, lv, 0.016, 0.022, 0.016, RED_LANTERN, c.on ? { e: 2.7 } : {});
    }
    const rv = cv + hd + 0.07;
    for (const u of [hw * 0.15, hw * 0.75]) f.box(f.b.s, u, wy, rv, 0.008, 0.082, 0.008, WOOD_DK);
    f.box(f.b.s, hw * 0.45, wy + 0.082, rv, hw * 0.7, 0.006, 0.012, BAMBOO);
    for (let i = 0; i < 5; i++) f.box(f.b.s, hw * 0.2 + i * hw * 0.12, wy + 0.05, rv, 0.014, 0.032, 0.004, i % 2 ? rgb('#d8c9a8') : rgb('#bfb39a'));
    f.box(f.b.s, au, wy + 0.1 + 0.05, cv, 0.01, 0.03, 0.01, STEEL_DK);
  });
  // boat
  const bu = hu * 0.42;
  const bv = Math.min(hv - 0.08, cv + hd + 0.3);
  f.box(f.b.s, bu, 0.012, bv, 0.12, 0.026, 0.05, rgb('#3a78b4'), { top: WHITEWASH });
  f.box(f.b.s, bu - 0.018, 0.038, bv, 0.05, 0.03, 0.036, WHITEWASH, { top: TIN_RED });
  detail(f, () => f.box(f.b.s, bu + 0.03, 0.038, bv, 0.004, 0.05, 0.004, STEEL_DK));
  kerb(c, 1);
}

// Hakka walled village (Kam Tin / Sheung Wan Tsuen type): grey brick curtain wall, corner watchtowers, gatehouse,
// green-tiled ancestral hall and rows of tiled village houses.
function buildHakkaVillage(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#b8a584'));
  const wu = c.bw * 0.9;
  const wv = c.bd * 0.86;
  const brick = rgb('#aaa392');
  parapet(f, -wu, -wv, wu, wv, 0.01, 0.07, 0.026, brick);
  // corner watchtowers with pyramid roofs
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const tu = su * (wu - 0.026);
      const tv = sv * (wv - 0.026);
      f.box(f.b.s, tu, 0.01, tv, 0.074, 0.17, 0.074, c.wc(shade(brick, 1.08)), { top: brick });
      f.hip(f.b.s, tu, 0.18, tv, 0.092, 0.092, 0.07, TILE_GREY);
      detail(f, () => f.box(f.b.s, tu + su * 0.0, 0.1, tv + sv * 0.0 + (sv > 0 ? 0.0 : 0), 0.02, 0.02, 0.076, shade(brick, 0.8)));
    }
  }
  // gatehouse astride the front wall
  const gv = wv + 0.012;
  f.box(f.b.s, 0, 0.01, gv, 0.17, 0.12, 0.072, c.wc(shade(brick, 1.12)), { top: brick });
  f.gable(f.b.s, 0, 0.13, gv, 0.17, 0.072, 0.06, TILE_GREEN, true, 0.016);
  panel(f, { side: 0, plane: gv + 0.036, half: 0.085 }, -0.03, 0.03, 0.012, 0.08, rgb('#a03a2c'), 0.003);
  litDoor(c, { side: 0, plane: gv + 0.036, half: 0.085 }, -0.02, 0.02, 0.02, 0.074);
  detail(f, () => {
    for (const u of [-0.058, 0.058]) f.box(c.on ? f.b.e : f.b.s, u, 0.07, gv + 0.04, 0.02, 0.026, 0.02, RED_LANTERN, c.on ? { e: 2.7 } : {});
  });
  // central courtyard paving + ancestral hall
  slab(c, -wu * 0.5, -wv * 0.2, wu * 0.5, wv * 0.7, rgb('#cdbf9e'));
  const hv = -wv * 0.5;
  const hh = 0.13;
  f.box(f.b.s, 0, 0.01, hv, wu * 0.72, hh, wv * 0.34, c.wc(WHITEWASH), { top: WHITEWASH });
  f.gable(f.b.s, 0, 0.01 + hh, hv, wu * 0.72, wv * 0.34, 0.1, TILE_GREEN, true, 0.02);
  detail(f, () => {
    for (const su of [-1, 1]) f.box(f.b.s, su * wu * 0.37, 0.01 + hh + 0.062, hv, 0.012, 0.028, 0.02, GOLD);
    f.box(f.b.s, 0, 0.01 + hh + 0.099, hv, wu * 0.5, 0.01, 0.012, TILE_GREEN);
  });
  const hf: Face = { side: 0, plane: hv + wv * 0.17, half: wu * 0.36 };
  panel(f, hf, -0.032, 0.032, 0.012, 0.085, rgb('#a03a2c'), 0.003);
  litDoor(c, hf, -0.02, 0.02, 0.02, 0.078);
  glassPanel(c, hf, -wu * 0.26, -wu * 0.1, 0.05, 0.095, 7);
  glassPanel(c, hf, wu * 0.1, wu * 0.26, 0.05, 0.095, 8);
  detail(f, () => {
    for (const u of [-wu * 0.32, -0.05, 0.05, wu * 0.32]) f.box(c.on ? f.b.e : f.b.s, u, 0.06, hv + wv * 0.17 + 0.016, 0.02, 0.026, 0.02, RED_LANTERN, c.on ? { e: 2.7 } : {});
  });
  tree(c, wu * 0.3, wv * 0.5, 1.4, 0.014);
  tree(c, -wu * 0.28, wv * 0.2, 1.2, 0.014);
  // two rows of low village houses
  for (const su of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const vz = -wv * 0.2 + i * wv * 0.3;
      const bu = su * wu * 0.72;
      f.box(f.b.s, bu, 0.01, vz, wu * 0.28, 0.065, wv * 0.2, c.wc(shade(CONCRETE, 1.05 - i * 0.04)), { top: CONCRETE });
      f.gable(f.b.s, bu, 0.075, vz, wu * 0.28, wv * 0.2, 0.045, i % 2 ? TILE_GREY : TILE_LIFT, false, 0.005);
      if (c.on && h01(i + (su > 0 ? 3 : 0), 5, 18) < 0.8) detail(f, () => f.box(f.b.g, bu - su * (wu * 0.14 + 0.003), 0.035, vz, 0.004, 0.026, 0.03, dayGlassTint(GLASS_BLUE, WARM_LIT, true, 0.15), { e: resE(h01(i, su, 19)) }));
    }
  }
  tree(c, -wu * 0.62, wv * 0.5, 1.7, 0.01);
  kerb(c, 2);
}

// Peak colonial bungalow: red brick on a granite plinth, double veranda, hipped terracotta roof, chimneys, garden gate.
function buildPeakBungalow(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  ground(c, rgb('#93c47a'));
  const hw = c.bw * 0.6;
  const hd = c.bd * 0.5;
  const cv = -c.bd * 0.12;
  f.box(f.b.s, 0, 0.01, cv, hw * 2 + 0.03, 0.038, hd * 2 + 0.03, GRANITE_DK, { top: GRANITE });
  const y0 = 0.05;
  const H = 0.18;
  stack(c, () => rect(hw, hd, 0, cv), y0, H, 2, BRICK_LIFT, GLASS_BLUE, WARM_LIT, { salt: 5 });
  const g = fl(y0, H, 2);
  const ff: Face = { side: 0, plane: cv + hd, half: hw };
  const fr: Face = { side: 1, plane: hw, half: hd };
  // white corner quoins and string course
  panel(f, ff, -hw, hw, g.rows[1].y - g.spH + 0.004, g.rows[1].y - 0.005, WHITEWASH, 0.004);
  shutters(f, ff, g.rows, rgb('#3c7d52'), 1);
  shutters(f, { ...fr, plane: hw }, g.rows, rgb('#3c7d52'), 1);
  litDoor(c, ff, -0.022, 0.022, g.rows[0].y, g.rows[0].y + 0.07);
  // ground-floor veranda: slender columns, flat roof slab, upper balcony rail
  const vy = g.rows[0].y + g.rows[0].h + 0.004;
  const vd = 0.055;
  f.box(f.b.s, 0, vy, cv + hd + vd / 2, hw * 2 + 0.06, 0.01, vd, WHITEWASH, { top: shade(TERRACOTTA, 1.1) });
  f.box(f.b.s, hw + vd / 2, vy, cv, vd, 0.01, hd * 2 + 0.06, WHITEWASH, { top: shade(TERRACOTTA, 1.1) });
  detail(f, () => {
    for (let i = 0; i <= 6; i++) f.cyl(f.b.s, -hw + 0.02 + (i * (hw * 2 - 0.04)) / 6, 0.048, cv + hd + vd - 0.008, 0.007, vy - 0.048, WHITEWASH, 6);
    for (let i = 1; i <= 4; i++) f.cyl(f.b.s, hw + vd - 0.008, 0.048, cv + hd - 0.02 - (i * (hd * 2 - 0.04)) / 4 + 0.04, 0.007, vy - 0.048, WHITEWASH, 6);
    f.box(f.b.s, 0, vy + 0.01, cv + hd + vd - 0.006, hw * 2 + 0.04, 0.02, 0.006, rgb('#e8e2d0'));
    // veranda lamps under the slab
    for (const lu of [-hw * 0.55, 0, hw * 0.55]) f.box(c.on ? f.b.e : f.b.s, lu, vy - 0.026, cv + hd + vd * 0.5, 0.014, 0.014, 0.014, c.on ? WARM_LIT : STEEL, c.on ? { e: 2.7 } : {});
  });
  // hipped roof with two chimneys
  f.hip(f.b.s, 0, g.top + 0.002, cv, hw * 2 + 0.07, hd * 2 + 0.07, 0.085, TILE_LIFT);
  for (const s of [-1, 1]) {
    f.box(f.b.s, s * hw * 0.42, g.top + 0.03, cv - hd * 0.1, 0.03, 0.1, 0.028, RED_BRICK, { top: WHITEWASH });
    detail(f, () => f.box(f.b.s, s * hw * 0.42, g.top + 0.13, cv - hd * 0.1, 0.018, 0.016, 0.016, TERRACOTTA));
  }
  // garden: path, gate piers, palm and tree
  slab(c, -0.03, cv + hd + 0.06, 0.03, hv - 0.04, rgb('#d9cfb4'));
  detail(f, () => {
    for (const s of [-1, 1]) {
      f.box(f.b.s, s * 0.06, 0.01, hv - 0.04, 0.022, 0.06, 0.022, GRANITE, { top: WHITEWASH });
      f.box(c.on ? f.b.e : f.b.s, s * 0.06, 0.07, hv - 0.04, 0.014, 0.016, 0.014, c.on ? WARM_LIT : STEEL, c.on ? { e: 2.7 } : {});
    }
  });
  palm(c, -hu * 0.62, hv * 0.55, 0.14);
  tree(c, hu * 0.66, hv * 0.5, 1.5);
  tree(c, -hu * 0.7, -hv * 0.62, 1.4);
}

// Dai pai dong: open-air cooked-food stalls in a court, green steel kiosks, tarpaulin roofs, plastic stools and a neon gantry.
function buildDaiPaiDong(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  ground(c, rgb('#9a9ea2'));
  // shabby two-storey tenement closing the back of the court
  const bw = c.bw * 0.94;
  const bdp = c.bd * 0.2;
  const bv = -c.bd + bdp;
  const H = 0.2 * c.hs;
  stack(c, () => rect(bw, bdp, 0, bv), 0.012, H, 2, TONG_CREAM, GLASS_BLUE, AMBER_LIT, { salt: 9 });
  const g = fl(0.012, H, 2);
  const bf: Face = { side: 0, plane: bv + bdp, half: bw };
  acGrid(c, bf, 0.012, H, 2, 4, 0.55);
  balcony(f, bf, 0, bw * 0.65, g.rows[1].y - 0.004, TONG_CREAM, IRON, 0.03);
  awningStripes(f, bf, -bw * 0.85, bw * 0.3, g.rows[0].y + 0.008, TIN_GREEN, WHITEWASH, 6, 0.04);
  roofKit(c, -bw, bv - bdp, bw, bv + bdp, g.top, 3, { tanks: 1, shed: false, ac: 2 });
  blade(c, bf, bw - 0.08, 0.04, 0.12, NEON[1], 4, 0.04);
  blade(c, bf, -bw + 0.08, 0.05, 0.11, NEON[4], 5, 0.04);
  // stalls down both sides
  const tarps = [TIN_RED, TIN_BLUE, rgb('#e8e4d8'), TIN_GREEN];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const su = s * (c.bw * 0.62);
      const sv = -c.bd * 0.32 + i * c.bd * 0.52;
      f.box(f.b.s, su, 0.012, sv, 0.15, 0.075, 0.1, rgb('#4f8f6a'), { top: shade(rgb('#4f8f6a'), 1.2) });
      f.gable(f.b.s, su, 0.087, sv, 0.15, 0.11, 0.032, tarps[(i + (s > 0 ? 2 : 0)) % 4], false, 0.016);
      detail(f, () => {
        // counter shelf and pots toward the court, hanging bulb
        f.box(f.b.s, su - s * 0.082, 0.012, sv, 0.012, 0.045, 0.092, STEEL);
        f.box(f.b.s, su - s * 0.082, 0.057, sv, 0.02, 0.008, 0.092, STEEL, { top: shade(STEEL, 1.1) });
        for (let k = 0; k < 2; k++) f.cyl(f.b.s, su - s * 0.082, 0.065, sv - 0.025 + k * 0.05, 0.013, 0.018, STEEL_DK, 6);
        f.box(c.on ? f.b.e : f.b.s, su - s * 0.088, 0.078, sv, 0.012, 0.012, 0.012, c.on ? WARM_LIT : STEEL, c.on ? { e: 2.7 } : {});
        // stools + folding table in the court
        const tu = su - s * 0.17;
        f.cyl(f.b.s, tu, 0.012, sv, 0.022, 0.03, STEEL, 8, 0.022, shade(STEEL, 1.1));
        for (const [du, dv] of [[-0.036, 0], [0.036, 0], [0, -0.036], [0, 0.036]] as const) f.cyl(f.b.s, tu + du, 0.012, sv + dv, 0.009, 0.016, TAXI_RED, 6);
      });
    }
  }
  // neon gantry across the court mouth
  const gy = 0.19;
  const gv = hv - 0.14;
  for (const s of [-1, 1]) f.box(f.b.m, s * c.bw * 0.78, 0.012, gv, 0.012, gy - 0.012, 0.012, STEEL_DK);
  neonBox(c, 0, gy, gv, c.bw * 1.56 + 0.012, 0.05, 0.02, NEON[0], 0);
  neonBox(c, 0, gy + 0.008, gv + 0.0115, c.bw * 1.1, 0.034, 0.003, NEON[7], 5);
  detail(f, () => f.box(f.b.s, 0, gy + 0.05, gv, c.bw * 1.56, 0.004, 0.016, STEEL));
  tree(c, hu - 0.09, hv * 0.15, 1.2);
  kerb(c, 3);
}

// Cha chaan teng (Hong Kong cafe): glazed street front, tiled base, big vertical neon, tin canopy, tables outside.
function buildChaChaanTeng(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#b6b2a6'));
  const hw = c.bw * 0.82;
  const hd = c.bd * 0.74;
  const y0 = 0.012;
  const H = 0.19 * c.hs;
  stack(c, () => rect(hw, hd), y0, H, 2, rgb('#e7e0c8'), GLASS_TEAL, WARM_LIT, { salt: 11 });
  const g = fl(y0, H, 2);
  const ff = front(hw, hd);
  const fr = right(hw, hd);
  // mosaic tile skirt (green/white) along both visible walls
  detail(f, () => {
    const n = Math.max(6, Math.round((hw * 2) / 0.04));
    for (let i = 0; i < n; i++) panel(f, ff, -hw + (i * hw * 2) / n, -hw + ((i + 1) * hw * 2) / n - 0.002, y0, y0 + 0.03, i % 2 ? rgb('#3f9e72') : WHITEWASH, 0.0035);
    const m = Math.max(4, Math.round((hd * 2) / 0.04));
    for (let i = 0; i < m; i++) panel(f, fr, -hd + (i * hd * 2) / m, -hd + ((i + 1) * hd * 2) / m - 0.002, y0, y0 + 0.03, i % 2 ? rgb('#3f9e72') : WHITEWASH, 0.0035);
  });
  awningStripes(f, ff, -hw * 0.95, hw * 0.95, g.rows[0].y + 0.004, TAXI_RED, WHITEWASH, 10, 0.05);
  awningStripes(f, fr, -hd * 0.8, hd * 0.8, g.rows[0].y + 0.004, TIN_GREEN, WHITEWASH, 6, 0.04);
  balcony(f, ff, -hw * 0.35, hw * 0.6, g.rows[1].y - 0.004, rgb('#e7e0c8'), IRON, 0.032);
  fascia(c, ff, -hw * 0.8, hw * 0.3, g.rows[1].y - g.spH + 0.004, g.spH - 0.008, NEON[3], 6);
  blade(c, ff, hw - 0.05, 0.05, Math.min(0.28, g.top - 0.05 + 0.02), NEON[0], 7, 0.07);
  blade(c, ff, -hw + 0.06, 0.12, Math.min(0.14, g.top - 0.12 + 0.02), NEON[4], 8, 0.045);
  blade(c, fr, hd * 0.5, 0.06, 0.14, NEON[2], 9, 0.045);
  acGrid(c, ff, y0, H, 2, 5, 0.4);
  acGrid(c, fr, y0, H, 2, 6, 0.4);
  roofKit(c, -hw, -hd, hw, hd, g.top, 6, { tanks: 1, shed: false, ac: 0 });
  tank(c, hw * 0.52, g.top + 0.003, hd * 0.45, 0.028, 0.034);
  // stair bulkhead, a rack of A/C units and a rooftop signboard on the back half of the roof
  f.box(f.b.s, -hw * 0.55, g.top + 0.003, -hd * 0.45, hw * 0.34, 0.05, hd * 0.4, rgb('#d9d2bd'), { top: TIN_BLUE });
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.box(f.b.s, hw * 0.1 + i * hw * 0.22, g.top + 0.003, -hd * 0.55, 0.04, 0.024, 0.03, shade(AC_WHITE, 0.94));
    for (const s of [-1, 1]) f.box(f.b.s, hw * 0.3 + s * hw * 0.25, g.top + 0.003, -hd * 0.8, 0.008, 0.045, 0.008, STEEL_DK);
  });
  neonBox(c, hw * 0.3, g.top + 0.026, -hd * 0.8, hw * 0.62, 0.04, 0.012, NEON[1], 9);
  // pavement tables and stools
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const tu = -hw * 0.6 + i * hw * 0.55;
      const tv = hd + 0.07;
      f.cyl(f.b.s, tu, 0.012, tv, 0.024, 0.026, STEEL, 8, 0.024, shade(STEEL, 1.12));
      for (const [du, dv] of [[-0.036, 0], [0.036, 0]] as const) f.cyl(f.b.s, tu + du, 0.012, tv + dv, 0.01, 0.017, i % 2 ? TIN_BLUE : TAXI_RED, 6);
    }
  });
  kerb(c, 4);
}

// Sheung Wan arcaded tong lau: a "kei lau" with a covered pavement arcade under overhanging upper floors, louvred shutters, tiled roof.
function buildSheungWanArcade(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#a8a49a'));
  const hw = c.bw * 0.8;
  const hd = c.bd * 0.8;
  const aY = 0.1;
  const arc = 0.1;
  // recessed ground floor behind the arcade
  f.box(f.b.s, 0, 0.012, -arc / 2, hw * 2 - 0.02, aY - 0.012, hd * 2 - arc, c.wc(TONG_CREAM), { top: TONG_CREAM });
  const sf: Face = { side: 0, plane: hd - arc, half: hw };
  const shops = [rgb('#f0c860'), rgb('#e8e0cc'), rgb('#8cc0a4')];
  for (let i = 0; i < 3; i++) {
    const t0 = -hw + 0.03 + (i * (hw * 2 - 0.06)) / 3;
    const t1 = -hw + 0.03 + ((i + 1) * (hw * 2 - 0.06)) / 3 - 0.012;
    glassPanel(c, sf, t0, t1, 0.03, 0.088, 10 + i);
    panel(f, sf, t0, t1, 0.014, 0.03, shops[i], 0.003);
  }
  // arcade columns and the beam they carry
  detail(f, () => {
    for (let i = 0; i <= 5; i++) f.cyl(f.b.s, -hw + 0.018 + (i * (hw * 2 - 0.036)) / 5, 0.012, hd - 0.03, 0.013, aY - 0.012, WHITEWASH, 8, 0.013, shade(WHITEWASH, 1.05));
  });
  // upper floors overhang the arcade
  const H = 0.2 * c.hs;
  const wall = [TONG_YELLOW, TONG_PINK, TONG_GREEN][Math.floor(c.r(12) * 3)];
  stack(c, () => rect(hw, hd), aY, H, 2, shade(wall, 1.1), GLASS_BLUE, WARM_LIT, { salt: 13 });
  const g = fl(aY, H, 2);
  const ff = front(hw, hd);
  const fr = right(hw, hd);
  shutters(f, ff, g.rows, rgb('#3d7f58'), 1);
  shutters(f, fr, g.rows, rgb('#3d7f58'), 1);
  balcony(f, ff, -hw * 0.45, hw * 0.58, g.rows[1].y - 0.004, shade(wall, 1.12), IRON, 0.034);
  balcony(f, ff, hw * 0.45, hw * 0.58, g.rows[1].y - 0.004, shade(wall, 1.12), IRON, 0.034);
  awningStripes(f, ff, -hw * 0.92, hw * 0.92, aY - 0.014, TIN_RED, WHITEWASH, 8, 0.042);
  acGrid(c, ff, aY, H, 2, 6, 0.45);
  acGrid(c, fr, aY, H, 2, 7, 0.35);
  // tiled hip roof, rooftop water tank, chimney
  const rt = g.top + 0.014;
  f.box(f.b.s, 0, g.top + 0.002, 0, hw * 2 + 0.03, 0.012, hd * 2 + 0.03, shade(TONG_CREAM, 0.95), { top: shade(CONCRETE, 1.05) });
  parapet(f, -hw, -hd, hw, hd, rt, 0.018, 0.012, WHITEWASH);
  f.gable(f.b.s, -hw * 0.3, rt, -hd * 0.15, hw * 0.8, hd * 0.7, 0.05, TILE_LIFT, true, 0.01);
  tank(c, hw * 0.55, rt + 0.002, hd * 0.45, 0.028, 0.034);
  detail(f, () => f.box(f.b.s, hw * 0.55, rt, -hd * 0.2, 0.028, 0.06, 0.028, RED_BRICK, { top: WHITEWASH }));
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      f.box(c.on ? f.b.e : f.b.s, -hw * 0.6 + i * hw * 0.6, aY - 0.032, hd - 0.058, 0.016, 0.016, 0.016, c.on ? WARM_LIT : STEEL, c.on ? { e: 2.7 } : {});
    }
  });
  // hanging blade signs inside the arcade & projecting upper neon blade
  blade(c, { side: 0, plane: hd - 0.03, half: hw }, -hw * 0.4, 0.045, 0.05, NEON[6], 9, 0.04);
  blade(c, { side: 0, plane: hd - 0.03, half: hw }, hw * 0.45, 0.045, 0.05, NEON[2], 10, 0.04);
  blade(c, ff, hw - 0.04, aY + 0.02, 0.16, NEON[0], 11, 0.05);
  kerb(c, 5);
}

// Repulse Bay villa: white curved art-moderne terraces stepping up a hillside, glass balustrades, sea-blue pool, palms.
function buildRepulseBayVilla(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  ground(c, rgb('#8dbb78'));
  const cv = -c.bd * 0.28;
  const hw = c.bw * 0.82;
  const hd = c.bd * 0.42;
  const y0 = 0.012;
  const H1 = 0.17;
  stack(c, () => roundRect(hw, hd, 0.18, 3, 0, cv), y0, H1, 2, WHITEWASH, GLASS_SILVER, WARM_LIT, { salt: 14, masonry: false });
  const g1 = fl(y0, H1, 2, false);
  // terrace slab in front of the upper tier, glass balustrade along its edge
  const tv = cv + hd * 0.12;
  const H2 = 0.12;
  const hw2 = hw * 0.62;
  const hd2 = hd * 0.58;
  stack(c, () => roundRect(hw2, hd2, 0.14, 3, hw * 0.12, tv - hd * 0.3), g1.top + 0.002, H2, 2, shade(WHITEWASH, 0.97), GLASS_SILVER, WARM_LIT, { salt: 15, masonry: false });
  const g2 = fl(g1.top + 0.002, H2, 2, false);
  detail(f, () => {
    f.box(f.b.g, 0, g1.top + 0.002, cv + hd - 0.012, hw * 1.5, 0.022, 0.004, dayGlassTint(GLASS_SILVER, COOL_LIT, c.on, 0.12));
    f.box(f.b.s, 0, g1.top + 0.024, cv + hd - 0.012, hw * 1.5, 0.004, 0.008, WHITEWASH);
  });
  // flat roof slab of the top tier with a pergola
  const roofY = g2.top + 0.002;
  f.box(f.b.s, hw * 0.12, roofY, tv - hd * 0.3, hw2 * 2 + 0.04, 0.008, hd2 * 2 + 0.04, WHITEWASH, { top: shade(WHITEWASH, 1.04) });
  detail(f, () => {
    for (const s of [-1, 1]) f.box(f.b.s, hw * 0.12 + s * hw2 * 0.8, roofY + 0.008, tv - hd * 0.3, 0.008, 0.04, hd2 * 1.3, WHITEWASH);
    f.box(f.b.s, hw * 0.12, roofY + 0.044, tv - hd * 0.3, hw2 * 1.7, 0.005, hd2 * 1.4, WOOD);
  });
  // pool with coping and lounge chairs, lit blue when powered
  const pv0 = cv + hd + 0.06;
  const pv1 = hv - 0.06;
  if (pv1 - pv0 > 0.1) {
    slab(c, -hw * 0.8, pv0, hw * 0.2, pv1, WHITEWASH, 0.01, 0.004);
    litPool(c, -hw * 0.8 + 0.02, pv0 + 0.02, hw * 0.2 - 0.02, pv1 - 0.02, 0.014);
    detail(f, () => {
      for (let i = 0; i < 2; i++) f.box(f.b.s, hw * 0.45 + i * 0.05, 0.012, (pv0 + pv1) / 2, 0.034, 0.012, 0.016, WHITEWASH, { top: TONG_BLUE });
    });
  }
  palm(c, hu * 0.7, hv * 0.62, 0.15);
  palm(c, -hu * 0.78, hv * 0.4, 0.13);
  tree(c, hu * 0.72, -hv * 0.7, 1.4);
  kerb(c, 6);
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (11)

// Mong Kok neon walk-up: a tall thin tenement buried in layered projecting neon, A/C grids, bamboo scaffold and a roof billboard.
function buildMongKokWalkup(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, CONCRETE_DK);
  const hw = c.bw * 0.66;
  const hd = c.bd * 0.78;
  const y0 = 0.012;
  const H = 0.58 * c.hs;
  const wall = [rgb('#d9cdb2'), rgb('#c9d4c4'), rgb('#dcc2b0')][Math.floor(c.r(8) * 3)];
  stack(c, () => rect(hw, hd), y0, H, 6, wall, GLASS_NAVY, AMBER_LIT, { salt: 17 });
  const g = fl(y0, H, 6);
  const ff = front(hw, hd);
  const fr = right(hw, hd);
  acGrid(c, ff, y0, H, 6, 8, 0.75);
  acGrid(c, fr, y0, H, 6, 9, 0.7);
  streetArcade(c, hw, hd, y0, g.rows[1].y - y0 - g.spH, 3, shade(wall, 1.04));
  for (let k = 2; k < g.n; k += 2) {
    balcony(f, ff, -hw * 0.46, hw * 0.55, g.rows[k].y - 0.004, shade(wall, 1.08), IRON, 0.032);
    balcony(f, ff, hw * 0.46, hw * 0.55, g.rows[k].y - 0.004, shade(wall, 1.08), IRON, 0.032);
  }
  // layered neon: tall blades at different heights, a shop fascia and a mid-height horizontal board
  blade(c, ff, hw - 0.05, y0 + 0.06, 0.3, NEON[0], 0, 0.075);
  blade(c, ff, -hw + 0.05, y0 + 0.2, 0.26, NEON[2], 1, 0.07);
  blade(c, ff, hw * 0.1, y0 + 0.36, 0.2, NEON[4], 2, 0.06);
  blade(c, fr, hd * 0.55, y0 + 0.1, 0.24, NEON[1], 3, 0.065);
  blade(c, fr, -hd * 0.4, y0 + 0.3, 0.22, NEON[3], 4, 0.06);
  fascia(c, ff, -hw * 0.9, hw * 0.55, g.rows[1].y - g.spH + 0.004, g.spH - 0.008, NEON[5], 5);
  fascia(c, ff, -hw * 0.5, hw * 0.5, g.rows[3].y - g.spH + 0.004, g.spH - 0.008, NEON[6], 6);
  awningStripes(f, ff, -hw * 0.9, hw * 0.9, g.rows[0].y + 0.01, TIN_BLUE, WHITEWASH, 8, 0.04);
  scaffold(c, fr, -hd * 0.85, hd * 0.2, g.rows[1].y, g.rows[4].y + g.rows[4].h);
  laundry(c, ff, -hw * 0.3, g.rows[3].y + 0.05, 0);
  laundry(c, fr, hd * 0.6, g.rows[2].y + 0.05, 1);
  laundry(c, fr, hd * 0.7, g.rows[4].y + 0.05, 2);
  roofKit(c, -hw, -hd, hw, hd, g.top, 8, { tanks: 2, mast: true });
  // roof billboard facing the street
  neonBox(c, 0, g.top + 0.02, hd * 0.55, hw * 1.5, 0.07, 0.012, NEON[1], 7);
  neonBox(c, 0, g.top + 0.03, hd * 0.55 + 0.0075, hw * 1.1, 0.04, 0.003, NEON[7], 8);
  f.box(f.b.m, -hw * 0.6, g.top, hd * 0.55, 0.008, 0.02, 0.008, STEEL_DK);
  f.box(f.b.m, hw * 0.6, g.top, hd * 0.55, 0.008, 0.02, 0.008, STEEL_DK);
  kerb(c, 7);
}

// Quarry Bay "Monster Building" (Yick Cheong / Montane Mansion, five linked blocks round a canyon-like light court).
// Modelled as a four-wing ring block around an open court; real complex is five interlinked 40-storey blocks.
function buildMonsterBuilding(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, CONCRETE_DK);
  const hw = c.bw * 0.9;
  const hd = c.bd * 0.86;
  const tw = hd * 0.3;
  const tu = hw * 0.2;
  const y0 = 0.012;
  const wall = rgb('#d3cab3');
  const Hs = [0.62, 0.7, 0.58, 0.66].map((x) => x * c.hs);
  stack(c, () => rect(hw, tw, 0, hd - tw), y0, Hs[0], 7, wall, GLASS_NAVY, AMBER_LIT, { salt: 19 });
  stack(c, () => rect(hw, tw, 0, -hd + tw), y0, Hs[1], 7, shade(wall, 0.95), GLASS_NAVY, AMBER_LIT, { salt: 20 });
  stack(c, () => rect(tu, hd - 2 * tw, -hw + tu, 0), y0, Hs[2], 7, shade(wall, 1.04), GLASS_NAVY, AMBER_LIT, { salt: 21 });
  stack(c, () => rect(tu, hd - 2 * tw, hw - tu, 0), y0, Hs[3], 7, shade(wall, 0.98), GLASS_NAVY, AMBER_LIT, { salt: 22 });
  const gF = fl(y0, Hs[0], 7);
  const gB = fl(y0, Hs[1], 7);
  const gL = fl(y0, Hs[2], 7);
  const gR = fl(y0, Hs[3], 7);
  const ff: Face = { side: 0, plane: hd, half: hw };
  acGrid(c, ff, y0, Hs[0], 7, 10, 0.65);
  acGrid(c, { side: 1, plane: hw, half: hd - 2 * tw }, y0, Hs[3], 7, 11, 0.6);
  streetArcade(c, hw, hd, y0, gF.rows[1].y - y0 - gF.spH, 4, shade(wall, 1.05));
  awningStripes(f, ff, -hw * 0.88, hw * 0.88, gF.rows[0].y + 0.01, TAXI_RED, WHITEWASH, 10, 0.042);
  for (let k = 2; k < gF.n; k += 2) {
    balcony(f, ff, -hw * 0.55, hw * 0.45, gF.rows[k].y - 0.004, shade(wall, 1.08), IRON, 0.03);
    balcony(f, ff, hw * 0.55, hw * 0.45, gF.rows[k].y - 0.004, shade(wall, 1.08), IRON, 0.03);
  }
  // gaping dark entrance arch under the front wing and a strip of shops
  panel(f, ff, -0.05, 0.05, y0, y0 + 0.075, rgb('#4d5058'), 0.004);
  blade(c, ff, hw - 0.06, y0 + 0.05, 0.22, NEON[0], 12, 0.06);
  blade(c, ff, -hw + 0.06, y0 + 0.12, 0.2, NEON[2], 13, 0.06);
  blade(c, { side: 1, plane: hw, half: hd - 2 * tw }, 0, y0 + 0.08, 0.18, NEON[4], 14, 0.05);
  roofKit(c, -hw, hd - 2 * tw, hw, hd, gF.top, 10, { tanks: 2, shed: false });
  roofKit(c, -hw, -hd, hw, -hd + 2 * tw, gB.top, 11, { tanks: 1 });
  roofKit(c, -hw, -hd + 2 * tw, -hw + 2 * tu, hd - 2 * tw, gL.top, 12, { tanks: 0, ac: 2, shed: false });
  roofKit(c, hw - 2 * tu, -hd + 2 * tw, hw, hd - 2 * tw, gR.top, 13, { tanks: 1, ac: 1, shed: false });
  // laundry hung across the canyon
  const inL: Face = { side: 1, plane: -hw + 2 * tu, half: hd - 2 * tw };
  laundry(c, inL, -0.1, gL.rows[3].y + 0.05, 0);
  laundry(c, inL, 0.12, gL.rows[5].y + 0.05, 1);
  laundry(c, inL, 0.0, gL.rows[1].y + 0.05, 2);
  kerb(c, 8);
}

// Choi Hung Estate: parallel pastel slabs (pink, yellow, blue, green panels) facing a rooftop-style basketball court.
function buildChoiHungEstate(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#b9b4a8'));
  const hw = c.bw * 0.92;
  const tw = c.bd * 0.17;
  const y0 = 0.012;
  const pal = [rgb('#f0a8b8'), rgb('#f2d680'), rgb('#90c2ea'), rgb('#9cd8aa')];
  const Hf = 0.5 * c.hs;
  const Hb = 0.68 * c.hs;
  const sw = hw / 4;
  for (let i = 0; i < 4; i++) {
    const cu = -hw + sw * (2 * i + 1);
    stack(c, () => rect(sw, tw, cu, c.bd * 0.55), y0, Hf, 5, pal[i], GLASS_BLUE, AMBER_LIT, { salt: 23 + i });
    stack(c, () => rect(sw, tw, cu, -c.bd * 0.62), y0, Hb, 6, pal[(i + 2) % 4], GLASS_BLUE, AMBER_LIT, { salt: 27 + i });
  }
  const gF = fl(y0, Hf, 5);
  const gB = fl(y0, Hb, 6);
  const ffSlab: Face = { side: 0, plane: c.bd * 0.55 + tw, half: hw };
  acGrid(c, ffSlab, y0, Hf, 5, 14, 0.45);
  acGrid(c, { side: 1, plane: hw, half: tw }, y0, Hf, 5, 15, 0.35);
  streetArcade(c, hw, c.bd * 0.55 + tw, y0, gF.rows[1].y - y0 - gF.spH, 5, WHITEWASH);
  awningStripes(f, ffSlab, -hw * 0.85, hw * 0.85, gF.rows[0].y + 0.008, TIN_GREEN, WHITEWASH, 10, 0.04);
  for (let k = 1; k < gF.n; k += 2) {
    balcony(f, ffSlab, -hw * 0.5, hw * 0.45, gF.rows[k].y - 0.004, WHITEWASH, IRON, 0.028);
    balcony(f, ffSlab, hw * 0.5, hw * 0.45, gF.rows[k].y - 0.004, WHITEWASH, IRON, 0.028);
  }
  void gB;
  roofKit(c, -hw, c.bd * 0.55 - tw, hw, c.bd * 0.55 + tw, gF.top, 14, { tanks: 2, shed: false });
  roofKit(c, -hw, -c.bd * 0.62 - tw, hw, -c.bd * 0.62 + tw, gB.top, 15, { tanks: 2 });
  // basketball court between the slabs
  const cu0 = -c.bw * 0.5;
  const cu1 = c.bw * 0.5;
  const cv0 = -c.bd * 0.3;
  const cv1 = c.bd * 0.25;
  slab(c, cu0, cv0, cu1, cv1, rgb('#d9794c'));
  slab(c, cu0 + 0.012, cv0 + 0.012, cu1 - 0.012, cv1 - 0.012, rgb('#4f9a78'), 0.014, 0.003);
  slab(c, -0.004, cv0 + 0.012, 0.004, cv1 - 0.012, WHITEWASH, 0.017, 0.002);
  detail(f, () => {
    for (const s of [-1, 1]) {
      f.box(f.b.m, s * (c.bw * 0.5 - 0.02), 0.014, 0, 0.006, 0.07, 0.006, STEEL_DK);
      f.box(f.b.s, s * (c.bw * 0.5 - 0.027), 0.062, 0, 0.004, 0.026, 0.04, WHITEWASH);
    }
  });
  blade(c, { side: 0, plane: c.bd * 0.55 + tw, half: hw }, hw - 0.06, y0 + 0.06, 0.16, NEON[5], 16, 0.05);
  tree(c, -c.hu + 0.1, c.hv * 0.2, 1.3);
  tree(c, c.hu - 0.1, -c.hv * 0.05, 1.3);
  kerb(c, 9);
}

// Chungking Mansions (Tsim Sha Tsui): a stout block with a busy arcade of shops, signboards, window grilles and roof light wells.
function buildChungkingMansions(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#a9a498'));
  const hw = c.bw * 0.8;
  const hd = c.bd * 0.72;
  const y0 = 0.012;
  const H = 0.46 * c.hs;
  stack(c, () => rect(hw, hd), y0, H, 6, rgb('#b8ad96'), rgb('#5b7a96'), WARM_LIT, { salt: 31 });
  const g = fl(y0, H, 6);
  const ff = front(hw, hd);
  const fr = right(hw, hd);
  acGrid(c, ff, y0, H, 6, 16, 0.8);
  acGrid(c, fr, y0, H, 6, 17, 0.8);
  streetArcade(c, hw, hd, y0, g.rows[1].y - y0 - g.spH, 4, rgb('#d6cdb6'));
  awningStripes(f, ff, -hw * 0.9, hw * 0.9, g.rows[0].y + 0.008, TAXI_RED, WHITEWASH, 10, 0.04);
  for (let k = 2; k < g.n; k += 2) {
    balcony(f, ff, 0, hw * 0.6, g.rows[k].y - 0.004, rgb('#c7bca4'), IRON, 0.03);
  }
  // string of small shop signs along the arcade and one long fascia
  fascia(c, ff, -hw * 0.95, hw * 0.95, g.rows[1].y - g.spH + 0.004, g.spH - 0.008, NEON[4], 17);
  for (let i = 0; i < 5; i++) blade(c, ff, -hw * 0.8 + i * hw * 0.4, y0 + 0.02, 0.05 + (i % 2) * 0.03, NEON[(i * 3 + 1) % 8], 18 + i, 0.04);
  blade(c, fr, hd * 0.6, y0 + 0.08, 0.3, NEON[0], 23, 0.07);
  blade(c, ff, hw - 0.045, y0 + 0.1, Math.min(0.32, g.top - y0 - 0.1 + 0.02), NEON[5], 24, 0.06);
  for (let k = 2; k < 6; k += 2) laundry(c, ff, hw * (k % 4 ? 0.5 : -0.5), g.rows[k].y + 0.05, k);
  // roof: a one-storey setback block at the back, tanks, a laundry shed, dishes and an A/C rack on the lower roof
  roofKit(c, -hw, -hd, hw, hd, g.top, 18, { tanks: 2, shed: false, ac: 0 });
  const hw2 = hw * 0.62;
  const hd2 = hd * 0.5;
  const v2 = -hd * 0.28;
  const y2 = stack(c, () => rect(hw2, hd2, 0, v2), g.top + 0.002, 0.2, 2, rgb('#c7bca4'), rgb('#5b7a96'), WARM_LIT, { salt: 32 });
  roofKit(c, -hw2, v2 - hd2, hw2, v2 + hd2, y2, 19, { tanks: 1, shed: false, ac: 2, mast: true });
  tinShed(c, -hw * 0.62, g.top + 0.003, hd * 0.52, hw * 0.4, hd * 0.3, 0.036, rgb('#c9c2ae'), TIN_ORANGE);
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      f.cyl(f.b.s, -hw * 0.6 + i * hw * 0.5, g.top + 0.012, hd * 0.82, 0.02, 0.012, WHITEWASH, 8, 0.004);
      f.box(f.b.s, -hw * 0.6 + i * hw * 0.5, g.top + 0.003, hd * 0.82, 0.006, 0.012, 0.006, STEEL_DK);
    }
    for (let i = 0; i < 2; i++) f.box(f.b.s, hw * (0.62 + i * 0.18), g.top + 0.003, hd * 0.55, 0.04, 0.024, 0.03, shade(AC_WHITE, 0.94));
  });
  kerb(c, 10);
}

// Mid-Levels Art Deco townhouse: streamlined curved corner, horizontal speed-line balconies, stair tower and flagpole.
function buildMidLevelsDeco(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#b8b3a6'));
  const hw = c.bw * 0.72;
  const hd = c.bd * 0.74;
  const r = Math.min(hw, hd) * 0.55;
  const y0 = 0.012;
  const H = 0.46 * c.hs;
  const ring = (): Pt2[] => {
    const pts: Pt2[] = [[-hw, hd]];
    for (let i = 0; i <= 4; i++) {
      const a = ((90 - i * 22.5) * Math.PI) / 180;
      pts.push([hw - r + Math.cos(a) * r, hd - r + Math.sin(a) * r]);
    }
    pts.push([hw, -hd], [-hw, -hd]);
    return pts;
  };
  stack(c, ring, y0, H, 5, rgb('#efe6d0'), GLASS_SILVER, WARM_LIT, { salt: 35, masonry: false });
  const g = fl(y0, H, 5, false);
  const ff = front(hw, hd);
  // speed-line slabs: a projecting fin at every floor line across the front wall
  for (let k = 1; k < g.n; k++) wallBox(f, ff, -r * 0.5, g.rows[k].y - g.spH, 0.002, hw * 2 - r, 0.008, 0.03, rgb('#9ec4dc'));
  wallBox(f, ff, -r * 0.5, g.top - 0.004, 0.002, hw * 2 - r, 0.01, 0.036, rgb('#9ec4dc'));
  // stair tower with glass-block slot, flagpole
  const su = -hw * 0.5;
  f.box(f.b.s, su, g.top + 0.002, -hd * 0.3, 0.09, 0.07, 0.09, rgb('#e6dcc4'), { top: rgb('#9ec4dc') });
  // stepped penthouse (two tiers), roof railings along the street edges and planters
  f.box(f.b.s, hw * 0.25, g.top + 0.002, -hd * 0.35, hw * 0.8, 0.045, hd * 0.6, rgb('#f0e8d4'), { top: rgb('#c9a27a') });
  f.box(f.b.s, hw * 0.3, g.top + 0.047, -hd * 0.35, hw * 0.4, 0.03, hd * 0.3, rgb('#e6dcc4'), { top: rgb('#9ec4dc') });
  detail(f, () => {
    f.box(f.b.s, -r * 0.5, g.top + 0.002, hd - 0.012, hw * 2 - r - 0.02, 0.018, 0.006, WHITEWASH);
    f.box(f.b.s, -hw + 0.012, g.top + 0.002, 0, 0.006, 0.018, hd * 2 - 0.02, WHITEWASH);
    for (let i = 0; i < 3; i++) f.box(f.b.s, -hw * 0.3 + i * hw * 0.4, g.top + 0.002, hd - 0.05, 0.07, 0.016, 0.03, rgb('#b8946e'), { top: LEAF });
  });
  panel(f, { side: 0, plane: -hd * 0.3 + 0.045, half: 0.045 }, su - 0.02, su + 0.02, g.top + 0.012, g.top + 0.06, dayGlassTint(GLASS_SILVER, COOL_LIT, c.on, 0.14), 0.003, c.on ? 0.5 : 0, c.f.b.g);
  f.box(f.b.m, hw * 0.6, g.top + 0.002, hd * 0.2, 0.005, 0.12, 0.005, STEEL);
  detail(f, () => f.box(f.b.s, hw * 0.6 + 0.012, g.top + 0.1, hd * 0.2, 0.024, 0.014, 0.003, TAXI_RED));
  acGrid(c, ff, y0, H, 5, 19, 0.3, false);
  acGrid(c, right(hw, hd), y0, H, 5, 20, 0.3, false);
  awningStripes(f, ff, -hw * 0.72, -hw * 0.05, g.rows[0].y + 0.01, TIN_BLUE, WHITEWASH, 5, 0.042);
  tank(c, -hw * 0.55, g.top + 0.002, hd * 0.35, 0.028, 0.032);
  blade(c, ff, -hw + 0.05, y0 + 0.06, 0.15, NEON[6], 24, 0.05);
  blade(c, ff, hw * 0.25, y0 + 0.08, 0.14, NEON[4], 25, 0.045);
  detail(f, () => {
    f.box(f.b.s, -hw * 0.5, 0.012, hd + 0.04, 0.06, 0.03, 0.03, WHITEWASH, { top: LEAF });
  });
  kerb(c, 11);
}

// Shek O seaside villa: stacked white cubes with big glazing, timber sun deck and a rooftop pool.
function buildShekOVilla(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  ground(c, rgb('#9cc486'));
  const y0 = 0.05;
  f.box(f.b.s, 0, 0.01, -c.bd * 0.25, c.bw * 1.5, 0.04, c.bd * 0.9, GRANITE_DK, { top: GRANITE });
  const hw1 = c.bw * 0.7;
  const hd1 = c.bd * 0.38;
  const cv1 = -c.bd * 0.3;
  const H1 = 0.18 * c.hs;
  stack(c, () => rect(hw1, hd1, 0, cv1), y0, H1, 2, WHITEWASH, GLASS_TEAL, WARM_LIT, { salt: 39, masonry: false });
  const g1 = fl(y0, H1, 2, false);
  const hw2 = hw1 * 0.55;
  const cu2 = hw1 * 0.42;
  const H2 = 0.17 * c.hs;
  stack(c, () => rect(hw2, hd1 * 0.8, cu2, cv1 - hd1 * 0.15), g1.top + 0.002, H2, 2, shade(WHITEWASH, 0.96), GLASS_TEAL, WARM_LIT, { salt: 41, masonry: false });
  const g2 = fl(g1.top + 0.002, H2, 2, false);
  // timber deck, glass rail and infinity pool on the lower roof
  const dkY = g1.top + 0.002;
  f.box(f.b.s, -hw1 * 0.3, dkY, cv1, hw1 * 1.1, 0.008, hd1 * 2 - 0.02, WOOD, { top: shade(WOOD, 1.12) });
  litPool(c, -hw1 * 0.72, cv1 - hd1 * 0.5, -hw1 * 0.1, cv1 + hd1 * 0.6, dkY + 0.008);
  detail(f, () => {
    f.box(f.b.g, -hw1 * 0.3, dkY + 0.008, cv1 + hd1 - 0.012, hw1 * 1.1, 0.026, 0.004, dayGlassTint(GLASS_SILVER, COOL_LIT, c.on, 0.12));
    f.box(f.b.s, -hw1 * 0.3, dkY + 0.034, cv1 + hd1 - 0.012, hw1 * 1.1, 0.004, 0.008, WHITEWASH);
  });
  const roofY = g2.top + 0.002;
  f.box(f.b.s, cu2, roofY, cv1 - hd1 * 0.15, hw2 * 2 + 0.04, 0.008, hd1 * 1.6 + 0.04, WHITEWASH, { top: shade(WHITEWASH, 1.05) });
  detail(f, () => {
    for (const s of [-1, 1]) f.box(f.b.s, cu2 + s * hw2 * 0.85, roofY + 0.008, cv1 - hd1 * 0.15, 0.007, 0.04, hd1 * 1.2, WOOD_DK);
    f.box(f.b.s, cu2, roofY + 0.046, cv1 - hd1 * 0.15, hw2 * 1.9, 0.005, hd1 * 1.2, WOOD);
  });
  // stairs and planting down to the lane
  for (let i = 0; i < 3; i++) slab(c, -0.06, cv1 + hd1 + 0.03 + i * 0.03, 0.06, cv1 + hd1 + 0.06 + i * 0.03, rgb('#d8d0bb'));
  palm(c, -hu * 0.7, hv * 0.55, 0.15);
  palm(c, hu * 0.72, hv * 0.45, 0.17);
  tree(c, hu * 0.7, -hv * 0.7, 1.3);
  blade(c, { side: 0, plane: cv1 + hd1, half: hw1 }, hw1 - 0.05, 0.1, 0.1, NEON[2], 25, 0.04);
  kerb(c, 12);
}

// Temple Street night-market hall: green barrel-roofed hall, rows of tarpaulin stalls, red lantern strings, neon gateway.
function buildTempleStreetMarket(lot: Lot): void {
  const c = mk(lot);
  const { f, hv } = c;
  ground(c, rgb('#8f9296'));
  const hw = c.bw * 0.8;
  const hd = c.bd * 0.5;
  const cv = -c.bd * 0.42;
  const y0 = 0.012;
  const H = 0.2 * c.hs;
  stack(c, () => rect(hw, hd, 0, cv), y0, H, 2, rgb('#cfc6b0'), GLASS_BLUE, WARM_LIT, { salt: 43 });
  const g = fl(y0, H, 2);
  f.barrelU(f.b.s, -hw, hw, cv - hd, cv + hd, g.top + 0.002, 0.1, TIN_GREEN, 10, 0, shade(TIN_GREEN, 0.9));
  const hf: Face = { side: 0, plane: cv + hd, half: hw };
  acGrid(c, hf, y0, H, 2, 20, 0.4);
  awningStripes(f, hf, -hw * 0.9, hw * 0.9, g.rows[0].y + 0.01, TAXI_RED, WHITEWASH, 10, 0.045);
  // stalls in two rows with striped tarpaulin roofs
  const tarps = [TIN_RED, TIN_BLUE, rgb('#f0d060'), rgb('#e8e4d8'), TIN_GREEN];
  for (let row = 0; row < 2; row++) {
    const sv = c.bd * (0.28 + row * 0.42);
    const sw = Math.min(0.2, c.bw * 0.48 - 0.014);
    const lstep = sw * 0.235;
    for (let i = 0; i < 4; i++) {
      const su = -c.bw * 0.72 + i * c.bw * 0.48;
      f.box(f.b.s, su, 0.012, sv, sw, 0.05, 0.075, rgb('#6d7078'), { top: shade(rgb('#6d7078'), 1.2) });
      f.gable(f.b.s, su, 0.062, sv, sw, 0.075, 0.03, tarps[(i + row * 2) % 5], true, 0.004);
      detail(f, () => {
        f.box(c.on ? f.b.e : f.b.s, su, 0.056, sv + 0.044, 0.016, 0.016, 0.016, c.on ? WARM_LIT : STEEL, c.on ? { e: 2.7 } : {});
        for (let k = 0; k < 4; k++) f.box(f.b.s, su - lstep * 1.5 + k * lstep, 0.062, sv + 0.0385, Math.min(0.03, lstep - 0.006), 0.02, 0.003, [TONG_PINK, TONG_YELLOW, TONG_BLUE, TONG_GREEN][k]);
      });
    }
  }
  // neon gateway: two posts, a wide board, red lanterns hanging along it
  const gv = hv - 0.1;
  const gy = 0.37;
  for (const s of [-1, 1]) f.box(f.b.m, s * c.bw * 0.5, 0.012, gv, 0.014, gy - 0.012, 0.014, STEEL_DK);
  neonBox(c, 0, gy, gv, c.bw * 1.0 + 0.014, 0.075, 0.02, NEON[0], 0);
  neonBox(c, 0, gy + 0.012, gv + 0.0115, c.bw * 0.76, 0.05, 0.003, NEON[4], 5);
  detail(f, () => {
    for (let i = 0; i < 7; i++) f.box(c.on ? f.b.e : f.b.s, -c.bw * 0.45 + i * c.bw * 0.15, gy - 0.034, gv, 0.022, 0.03, 0.022, RED_LANTERN, c.on ? { e: 2.7 } : {});
  });
  kerb(c, 13);
}

// Lan Kwai Fong terrace bar: three stepped storeys climbing the slope, open terraces with parasols, string lights, neon.
function buildLanKwaiFongBar(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#9d998d'));
  const hw = c.bw * 0.8;
  const td = c.bd * 0.23;
  const y0 = 0.012;
  const tiers = [
    { cv: c.bd * 0.5, H: 0.17, w: hw, col: rgb('#d9b78f') },
    { cv: 0, H: 0.3, w: hw * 0.92, col: rgb('#e49d86') },
    { cv: -c.bd * 0.5, H: 0.44, w: hw * 0.84, col: rgb('#d78f70') },
  ];
  const gs = tiers.map((t, i) => {
    const H = t.H * c.hs;
    stack(c, () => rect(t.w, td, 0, t.cv), y0, H, i + 2, t.col, GLASS_NAVY, AMBER_LIT, { salt: 45 + i });
    return fl(y0, H, i + 2);
  });
  // terraces on the roofs of the two lower tiers: slab, rail, parasols, tables, string lights
  for (let i = 0; i < 2; i++) {
    const t = tiers[i];
    const y = gs[i].top;
    f.box(f.b.s, 0, y, t.cv, t.w * 2 - 0.02, 0.01, td * 2 - 0.02, rgb('#d6cfbd'), { top: rgb('#e4dccb') });
    detail(f, () => {
      f.box(f.b.s, 0, y + 0.01, t.cv + td - 0.016, t.w * 2 - 0.04, 0.022, 0.004, IRON);
      for (let k = 0; k < 3; k++) {
        const pu = -t.w * 0.6 + k * t.w * 0.6;
        const pv = t.cv + td * 0.1;
        f.box(f.b.s, pu, y + 0.01, pv, 0.006, 0.05, 0.006, STEEL);
        f.cyl(f.b.s, pu, y + 0.058, pv, 0.036, 0.012, [TAXI_RED, WHITEWASH, TIN_BLUE][(k + i) % 3], 8, 0.0001);
        f.cyl(f.b.s, pu, y + 0.01, pv + 0.04, 0.016, 0.016, STEEL, 6);
      }
      for (let k = 0; k < 8; k++) f.box(c.on ? f.b.e : f.b.s, -t.w * 0.9 + k * t.w * 0.26, y + 0.036, t.cv + td - 0.018, 0.008, 0.008, 0.008, c.on ? WARM_LIT : STEEL, c.on ? { e: 2.7 } : {});
    });
  }
  const top = gs[2].top;
  const t0: Face = { side: 0, plane: tiers[0].cv + td, half: tiers[0].w };
  const t1: Face = { side: 0, plane: tiers[1].cv + td, half: tiers[1].w };
  const t2: Face = { side: 0, plane: tiers[2].cv + td, half: tiers[2].w };
  acGrid(c, t2, y0, tiers[2].H * c.hs, 4, 21, 0.45);
  fascia(c, t0, -tiers[0].w * 0.8, tiers[0].w * 0.2, gs[0].rows[1].y - gs[0].spH + 0.004, gs[0].spH - 0.008, NEON[3], 26);
  blade(c, t1, tiers[1].w - 0.05, gs[1].rows[1].y, 0.18, NEON[1], 27, 0.055);
  blade(c, t2, -tiers[2].w + 0.05, gs[2].rows[1].y, 0.2, NEON[6], 28, 0.055);
  // corner turret with a rooftop deck on the top tier
  roofKit(c, -tiers[2].w, tiers[2].cv - td, tiers[2].w, tiers[2].cv + td, top, 21, { tanks: 1, ac: 2 });
  kerb(c, 14);
}

// Western Market (Sheung Wan, 1906 Edwardian): red brick with granite bands, arched windows, corner turrets and a clock gable.
function buildWesternMarket(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#c3bcae'));
  const hw = c.bw * 0.86;
  const hd = c.bd * 0.8;
  const y0 = 0.012;
  const H = 0.36 * c.hs;
  stack(c, () => rect(hw, hd), y0, H, 4, BRICK_LIFT, GLASS_BLUE, WARM_LIT, { salt: 47 });
  const g = fl(y0, H, 4);
  const ff = front(hw, hd);
  const fr = right(hw, hd);
  for (let k = 1; k < g.n; k++) {
    panel(f, ff, -hw, hw, g.rows[k].y - g.spH + 0.006, g.rows[k].y - g.spH + 0.016, GRANITE, 0.004);
    panel(f, fr, -hd, hd, g.rows[k].y - g.spH + 0.006, g.rows[k].y - g.spH + 0.016, GRANITE, 0.004);
  }
  arches(f, ff, g.rows[1], GRANITE, 0.026);
  arches(f, fr, g.rows[1], GRANITE, 0.026);
  // slate hall roof with a raised glazed clerestory monitor
  f.gable(f.b.s, 0, g.top + 0.002, 0, hw * 2 - 0.02, hd * 2 - 0.02, 0.1, rgb('#6f7d92'), true, 0.016);
  f.box(f.b.s, 0, g.top + 0.06, 0, hw * 1.4, 0.05, hd * 0.5, WHITEWASH);
  f.box(f.b.g, 0, g.top + 0.07, hd * 0.25 + 0.004, hw * 1.2, 0.03, 0.004, dayGlassTint(GLASS_BLUE, WARM_LIT, c.on, 0.14), c.on ? { e: 0.5 } : {});
  f.gable(f.b.s, 0, g.top + 0.11, 0, hw * 1.4, hd * 0.5, 0.045, rgb('#6f7d92'), true, 0.012);
  // corner turrets with copper domes, front gable with clock
  for (const s of [-1, 1]) {
    f.cyl(f.b.s, s * (hw - 0.04), g.top + 0.002, hd - 0.04, 0.05, 0.1, c.wc(BRICK_LIFT), 10, 0.05, GRANITE);
    f.dome(f.b.s, s * (hw - 0.04), g.top + 0.102, hd - 0.04, 0.055, COPPER, 10, 4, 1.0);
  }
  f.tri(f.b.s, [-0.1, g.top, hd + 0.003], [0.1, g.top, hd + 0.003], [0, g.top + 0.09, hd + 0.003], GRANITE);
  f.box(c.on ? f.b.e : f.b.s, 0, g.top + 0.025, hd + 0.006, 0.04, 0.04, 0.006, c.on ? GOLD : WHITEWASH, c.on ? { e: 2.8 } : {});
  awningStripes(f, ff, -hw * 0.9, hw * 0.9, g.rows[0].y + 0.004, rgb('#3d7f58'), WHITEWASH, 10, 0.045);
  blade(c, ff, hw - 0.05, y0 + 0.08, 0.1, NEON[4], 29, 0.045);
  acGrid(c, fr, y0, H, 4, 22, 0.15);
  kerb(c, 15);
}

// Mong Kok mall: glass podium mall with a giant LED wall, stacked sign pylons and rooftop plant.
function buildMongKokMall(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#b2b0aa'));
  const hw = c.bw * 0.84;
  const hd = c.bd * 0.78;
  const y0 = 0.012;
  const H = 0.38 * c.hs;
  stack(c, () => rect(hw, hd), y0, H, 5, rgb('#c9ced4'), GLASS_TEAL, COOL_LIT, { salt: 51, office: true, masonry: false });
  const g = fl(y0, H, 5, false);
  const ff = front(hw, hd);
  // LED wall: grid of emissive cells on the upper front
  const cols = 6;
  const rowsN = 2;
  const wy0 = g.rows[2].y;
  const wy1 = g.rows[3].y + g.rows[3].h;
  for (let r = 0; r < rowsN; r++) {
    for (let i = 0; i < cols; i++) {
      const t0 = -hw * 0.8 + (i * hw * 1.6) / cols;
      const t1 = -hw * 0.8 + ((i + 1) * hw * 1.6) / cols - 0.004;
      const y = wy0 + (r * (wy1 - wy0)) / rowsN;
      const col = NEON[Math.floor(h01(i, r, 29) * 8)];
      panel(f, ff, t0, t1, y + 0.002, y + (wy1 - wy0) / rowsN - 0.002, c.on ? col : shade(col, 0.85), 0.006, c.on ? neonE(i + r) : 0, c.on ? f.b.e : f.b.s);
    }
  }
  // glass entrance canopy, sign pylons rising above the roof
  f.box(f.b.g, 0, y0, hd + 0.04, hw * 0.7, 0.07, 0.07, dayGlassTint(GLASS_TEAL, COOL_LIT, c.on, 0.14), c.on ? { e: 0.2 } : {});
  blade(c, ff, hw - 0.06, y0 + 0.1, 0.34, NEON[1], 30, 0.07);
  blade(c, ff, -hw + 0.06, y0 + 0.08, 0.3, NEON[2], 31, 0.07);
  blade(c, right(hw, hd), -hd * 0.5, y0 + 0.1, 0.26, NEON[4], 32, 0.06);
  // stepped upper volume at the back, with its own plant deck and a billboard frame
  roofKit(c, -hw, -hd, hw, hd, g.top, 22, { tanks: 1, ac: 0, shed: false });
  const hw2 = hw * 0.62;
  const hd2 = hd * 0.5;
  const v2 = -hd * 0.3;
  const y2 = stack(c, () => rect(hw2, hd2, 0, v2), g.top + 0.002, 0.2, 2, rgb('#b9c0c8'), GLASS_TEAL, COOL_LIT, { salt: 52, office: true, masonry: false });
  roofKit(c, -hw2, v2 - hd2, hw2, v2 + hd2, y2, 23, { tanks: 0, ac: 2, shed: false });
  detail(f, () => {
    for (let i = 0; i < 2; i++) f.cyl(f.b.s, -hw * 0.4 + i * hw * 0.5, g.top + 0.004, hd * 0.7, 0.04, 0.05, STEEL, 8, 0.036, STEEL_DK);
    for (const s of [-1, 1]) f.box(f.b.s, s * hw2 * 0.5, y2 + 0.003, v2 - hd2 * 0.3, 0.008, 0.04, 0.014, STEEL_DK);
  });
  neonBox(c, 0, y2 + 0.026, v2 - hd2 * 0.3, hw2 * 1.2, 0.036, 0.008, NEON[3], 33);
  kerb(c, 16);
}

// Domed colonial bank (old Legislative Council / Supreme Court type): granite classical block, six-column portico, copper dome.
function buildDomedColonialBank(lot: Lot): void {
  const c = mk(lot);
  const { f } = c;
  ground(c, rgb('#c6c0b0'));
  const hw = c.bw * 0.78;
  const hd = c.bd * 0.66;
  const cv = -c.bd * 0.1;
  const y0 = 0.03;
  slab(c, -hw - 0.05, cv + hd - 0.02, hw + 0.05, cv + hd + 0.1, GRANITE, 0.01, 0.006);
  slab(c, -hw - 0.02, cv + hd, hw + 0.02, cv + hd + 0.07, shade(GRANITE, 1.05), 0.016, 0.006);
  f.box(f.b.s, 0, 0.01, cv, hw * 2, 0.02, hd * 2, c.wc(GRANITE_DK), { top: GRANITE_DK });
  const H = 0.3 * c.hs;
  stack(c, () => rect(hw, hd, 0, cv), y0, H, 3, GRANITE, GLASS_BLUE, WARM_LIT, { salt: 53 });
  const g = fl(y0, H, 3);
  const ff: Face = { side: 0, plane: cv + hd, half: hw };
  // portico: six round columns, entablature and pediment
  const pv = cv + hd + 0.05;
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.cyl(f.b.s, -hw * 0.5 + (i * hw) / 5, 0.022, pv, 0.017, 0.218, WHITEWASH, 10, 0.015, GRANITE);
  });
  f.box(f.b.s, 0, y0 + 0.21, pv - 0.01, hw * 1.12, 0.03, 0.09, WHITEWASH, { top: GRANITE });
  f.tri(f.b.s, [-hw * 0.58, y0 + 0.24, pv + 0.036], [hw * 0.58, y0 + 0.24, pv + 0.036], [0, y0 + 0.3, pv + 0.036], rgb('#e8e2d2'));
  panel(f, ff, -0.03, 0.03, y0 + 0.002, y0 + 0.1, rgb('#5a3b2c'), 0.004);
  litDoor(c, ff, -0.02, 0.02, y0 + 0.01, y0 + 0.088, 0.006);
  // balustraded wings, drum and copper dome
  parapet(f, -hw, cv - hd, hw, cv + hd, g.top + 0.002, 0.02, 0.016, WHITEWASH);
  const dr = Math.min(hw, hd) * 0.4;
  f.cyl(f.b.s, 0, g.top + 0.002, cv, dr, 0.07, c.wc(WHITEWASH), 12, dr, GRANITE);
  f.dome(f.b.s, 0, g.top + 0.072, cv, dr * 0.94, COPPER, 12, 5, 1.05);
  f.cyl(f.b.m, 0, g.top + 0.072 + dr * 0.98, cv, 0.01, 0.05, GOLD, 6, 0.004);
  if (c.on) f.box(f.b.e, 0, g.top + 0.072 + dr * 0.98 + 0.05, cv, 0.014, 0.014, 0.014, WARM_LIT, { e: 2.7 });
  if (c.on) f.box(f.b.e, 0, g.top + 0.03, cv + dr + 0.003, 0.03, 0.03, 0.004, WARM_LIT, { e: 2.7 });
  // bronze lions beside the steps
  detail(f, () => {
    for (const s of [-1, 1]) f.box(f.b.s, s * (hw * 0.62), 0.016, cv + hd + 0.1, 0.03, 0.02, 0.016, rgb('#b08a4a'));
  });
  blade(c, ff, hw - 0.04, y0 + 0.04, 0.09, NEON[4], 33, 0.04);
  kerb(c, 17);
}

// ------------------------------------------------------------------ D3: VICTORIA HARBOUR SKYSCRAPERS (16)

const bandsFor = (H: number): number => Math.max(2, Math.round(H / 0.1));

function sc(pts: Pt2[], k: number): Pt2[] {
  return pts.map((p): Pt2 => [p[0] * k, p[1] * k]);
}

/** Low podium base for a tower: returns its roof Y. */
function podium(c: C, hw: number, hd: number, H: number, wall: RGB, glass: RGB, salt: number, cu = 0, cv = 0): number {
  stack(c, () => rect(hw, hd, cu, cv), 0.012, H, 2, wall, glass, COOL_LIT, { salt, office: true, masonry: false });
  return fl(0.012, H, 2, false).top;
}

/** Four-sided wedge crown whose roof rises towards the back. */
function wedge(c: C, hw: number, hd: number, y: number, hLow: number, hHigh: number, col: RGB, roofCol: RGB): void {
  const f = c.f;
  const wcol = c.wc(col);
  wallSeg(f, f.b.s, [-hw, hd], [hw, hd], y, y + hLow, y, y + hLow, wcol);
  wallSeg(f, f.b.s, [hw, hd], [hw, -hd], y, y + hLow, y, y + hHigh, shade(wcol, 0.94));
  wallSeg(f, f.b.s, [hw, -hd], [-hw, -hd], y, y + hHigh, y, y + hHigh, wcol);
  wallSeg(f, f.b.s, [-hw, -hd], [-hw, hd], y, y + hHigh, y, y + hLow, shade(wcol, 0.94));
  slopeBackUp(f, f.b.s, -hw, -hd, hw, hd, y + hLow, y + hHigh, roofCol);
}

// Bank of China Tower (I. M. Pei, 1990, 367 m): square plan cut on the diagonals into four triangular prisms that rise to different heights.
function buildBankOfChina(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#bfbcb2'));
  const s = Math.min(c.bw, c.bd) * 0.74;
  const T = 1.95 * c.hs;
  const y0 = 0.012;
  const quads: Array<{ pts: Pt2[]; k: number; col: RGB }> = [
    { pts: [[0, 0], [-s, -s], [s, -s]], k: 1.0, col: STEEL },
    { pts: [[0, 0], [-s, s], [-s, -s]], k: 0.8, col: shade(STEEL, 1.04) },
    { pts: [[0, 0], [s, -s], [s, s]], k: 0.62, col: shade(STEEL, 0.98) },
    { pts: [[0, 0], [s, s], [-s, s]], k: 0.44, col: shade(STEEL, 1.06) },
  ];
  const tops: number[] = [];
  quads.forEach((q, i) => {
    const H = T * q.k;
    tops.push(stack(c, () => cw(q.pts), y0, H, bandsFor(H), q.col, GLASS_SILVER, COOL_LIT, { office: true, masonry: false, salt: 61 + i }));
  });
  // diagonal X-bracing on the two street-facing outer walls
  const brace = (a: V3, b: V3): void => emitStrut(f, f.b.m, a, b, 0.0035, STEEL_DK);
  const hF = T * 0.44;
  for (let y = y0 + 0.02; y + 0.2 < y0 + hF; y += 0.2) {
    brace([-s, y, s + 0.006], [s, y + 0.2, s + 0.006]);
    brace([s, y, s + 0.006], [-s, y + 0.2, s + 0.006]);
  }
  const hR = T * 0.62;
  for (let y = y0 + 0.02; y + 0.2 < y0 + hR; y += 0.2) {
    brace([s + 0.006, y, s], [s + 0.006, y + 0.2, -s]);
    brace([s + 0.006, y, -s], [s + 0.006, y + 0.2, s]);
  }
  // twin masts on the tallest prism
  for (const u of [-s * 0.4, s * 0.4]) {
    f.cyl(f.b.m, u, tops[0], -s * 0.62, 0.008, 0.2, STEEL_DK, 6, 0.004);
    emitSpireBeacon(f, u, -s * 0.62, tops[0] + 0.2, 0.01, 0.03, c.on, RED_BEACON);
  }
  towerFoot(c, 18);
}

// HSBC Main Building (Foster, 1985, 180 m): stepped modules hung from steel masts with exposed truss levels and bronze lions at the foot.
function buildHsbcMain(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#c3c0b8'));
  const hw = c.bw * 0.82;
  const hd = c.bd * 0.55;
  const y0 = 0.012;
  const mw = hw / 3;
  const Hs = [1.25, 0.96, 0.7].map((k) => k * c.hs);
  const tops: number[] = [];
  const modU = (i: number): number => -hw + mw * (1 + 2 * i);
  for (let i = 0; i < 3; i++) {
    tops.push(stack(c, () => rect(mw, hd, modU(i), 0), y0, Hs[i], bandsFor(Hs[i]), STEEL, GLASS_SILVER, COOL_LIT, { office: true, masonry: false, salt: 65 + i }));
  }
  // masts at the module joints, horizontal trusses at four levels
  const mastU = [-hw + 0.012, -hw + mw * 2, -hw + mw * 4, hw - 0.012];
  const mastH = [Hs[0], Hs[0], Hs[1], Hs[2]];
  mastU.forEach((u, i) => {
    f.box(f.b.m, u, y0, hd + 0.01, 0.022, mastH[i] + 0.02, 0.016, rgb('#d6dbe0'));
    f.box(f.b.m, u, y0, -hd - 0.01, 0.022, mastH[i] + 0.02, 0.016, rgb('#d6dbe0'));
  });
  for (let i = 0; i < 3; i++) {
    for (let k = 1; k <= 4; k++) f.box(f.b.m, modU(i), y0 + (Hs[i] * k) / 5, hd + 0.012, mw * 2 - 0.03, 0.014, 0.012, rgb('#d6dbe0'));
  }
  // roof plant and hoist
  f.box(f.b.s, modU(0), tops[0] + 0.002, 0, mw * 1.6, 0.04, hd * 0.8, STEEL_DK);
  f.box(f.b.m, modU(0) - mw * 0.6, tops[0] + 0.042, 0, 0.01, 0.07, 0.01, STEEL);
  f.box(f.b.m, modU(0), tops[0] + 0.1, 0, mw * 1.4, 0.008, 0.008, STEEL);
  // bronze lions
  detail(f, () => {
    for (const s of [-1, 1]) f.box(f.b.s, s * 0.07, 0.01, c.hv - 0.07, 0.04, 0.026, 0.018, rgb('#b08a4a'), { top: rgb('#c9a35e') });
  });
  towerFoot(c, 19);
}

// ICC (International Commerce Centre, 484 m): a very tall tapering glass tower stepped in three notched sections with a pyramid crown.
function buildIcc(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#b9b8b2'));
  const hw = c.bw * 0.6;
  const hd = c.bd * 0.6;
  const T = 2.15 * c.hs;
  let y = podium(c, c.bw * 0.9, c.bd * 0.8, 0.14, rgb('#d6dade'), GLASS_BLUE, 69);
  streetArcade(c, c.bw * 0.9, c.bd * 0.8, 0.012, 0.08, 4, rgb('#d6dade'));
  detail(f, () => {
    f.box(f.b.g, 0, 0.012, c.bd * 0.8 + 0.036, c.bw * 0.52, 0.012, 0.06, dayGlassTint(GLASS_BLUE, COOL_LIT, c.on, 0.14), c.on ? { e: 0.18 } : {});
  });
  const sec = [
    { h: 0.5, a: 1.0, b: 0.9 },
    { h: 0.32, a: 0.8, b: 0.7 },
    { h: 0.18, a: 0.58, b: 0.5 },
  ];
  sec.forEach((s, i) => {
    const H = T * s.h;
    y = stack(c, (t) => rect(hw * (s.a + (s.b - s.a) * t), hd * (s.a + (s.b - s.a) * t), 0, 0), y + 0.002, H, bandsFor(H), shade(STEEL, 1 - i * 0.03), GLASS_NAVY, COOL_LIT, { office: true, masonry: false, salt: 70 + i });
  });
  const k = 0.5;
  emitLoft(f, f.b.m, rect(hw * k, hd * k), rect(0.02, 0.02), y + 0.002, y + 0.002 + T * 0.1, STEEL, STEEL_DK, 0, true);
  f.cyl(f.b.m, 0, y + 0.002 + T * 0.1, 0, 0.008, 0.12, STEEL_DK, 6, 0.004);
  emitSpireBeacon(f, 0, 0, y + 0.002 + T * 0.1 + 0.12, 0.01, 0.03, c.on, RED_BEACON);
  ledBand(c, hw * 0.5, hd * 0.5, y - 0.03, 0.012, NEON[2], 1);
  towerFoot(c, 20);
}

// IFC Two (Cesar Pelli, 2003, 412 m): slender tapering tower with cut corners and a rounded stainless crown.
function buildIfcTwo(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#bdbbb4'));
  const hw = c.bw * 0.64;
  const hd = c.bd * 0.64;
  const T = 2.05 * c.hs;
  const y1 = podium(c, c.bw * 0.86, c.bd * 0.78, 0.12, rgb('#cfd5da'), GLASS_BLUE, 73);
  streetArcade(c, c.bw * 0.86, c.bd * 0.78, 0.012, 0.075, 4, rgb('#cfd5da'));
  detail(f, () => {
    f.box(f.b.g, 0, 0.012, c.bd * 0.78 + 0.034, c.bw * 0.48, 0.012, 0.055, dayGlassTint(GLASS_SILVER, COOL_LIT, c.on, 0.14), c.on ? { e: 0.18 } : {});
  });
  const yT = stack(c, (t) => chamfered(hw * (1 - 0.4 * t), hd * (1 - 0.4 * t), 0.2 * (1 - 0.3 * t)), y1 + 0.002, T * 0.86, bandsFor(T * 0.86), STEEL, GLASS_SILVER, COOL_LIT, { office: true, masonry: false, salt: 74 });
  const k = 0.6;
  const yC = stack(c, (t) => chamfered(hw * k * (1 - 0.3 * t), hd * k * (1 - 0.3 * t), 0.14), yT + 0.002, T * 0.14, 2, shade(STEEL, 1.05), GLASS_SILVER, COOL_LIT, { office: true, masonry: false, salt: 75 });
  f.dome(f.b.m, 0, yC + 0.002, 0, Math.min(hw, hd) * k * 0.62, rgb('#d9dfe4'), 12, 4, 0.8);
  detail(f, () => {
    const rD = Math.min(hw, hd) * k * 0.64;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      emitStrut(f, f.b.m, [Math.cos(a) * rD, yC + 0.004, Math.sin(a) * rD], [0, yC + 0.002 + Math.min(hw, hd) * 0.42, 0], 0.004, STEEL_DK);
    }
  });
  f.cyl(f.b.m, 0, yC + 0.002 + Math.min(hw, hd) * 0.4, 0, 0.007, 0.14, STEEL_DK, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yC + 0.002 + Math.min(hw, hd) * 0.4 + 0.14, 0.01, 0.03, c.on, RED_BEACON);
  towerFoot(c, 21);
}

// Central Plaza (Wanchai, 1992, 374 m): triangular tower with truncated corners, gold glass, four-colour LED bands and a pyramid mast.
function buildCentralPlaza(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#c0bdb2'));
  const R = Math.min(c.bw, c.bd) * 0.78;
  const T = 1.98 * c.hs;
  const tri = (): Pt2[] => {
    const pts: Pt2[] = [];
    for (let k = 0; k < 3; k++) {
      for (const d of [-14, 14]) {
        const a = ((90 + k * 120 + d) * Math.PI) / 180;
        pts.push([Math.cos(a) * R, Math.sin(a) * R]);
      }
    }
    return cw(pts);
  };
  const base = tri();
  const y1 = stack(c, (t) => sc(base, 1 - 0.1 * t), 0.012, T * 0.78, bandsFor(T * 0.78), rgb('#dccb8c'), rgb('#cdc47a'), WARM_LIT, { office: true, masonry: false, salt: 77 });
  const upper = sc(base, 0.9);
  // four coloured LED rings in the top section
  let y = y1 + 0.002;
  let nb = sc(base, 0.9);
  const stripe = T * 0.04;
  for (let i = 0; i < 4; i++) {
    nb = sc(upper, 1.0 - i * 0.02);
    y = stack(c, () => nb, y, stripe, 2, rgb('#e6c860'), rgb('#cdc47a'), WARM_LIT, { office: true, masonry: false, salt: 78 + i });
    const ring = sc(nb, 1.012);
    emitLoft(f, c.on ? f.b.e : f.b.s, ring, ring, y - 0.02, y - 0.006, c.on ? NEON[[0, 4, 2, 3][i]] : shade(NEON[[0, 4, 2, 3][i]], 0.9), undefined, c.on ? 2.74 : 0, false);
    y += 0.002;
  }
  const tip = sc(base, 0.07);
  emitLoft(f, f.b.m, sc(nb, 0.97), tip, y, y + T * 0.1, STEEL, STEEL, 0, true);
  f.cyl(f.b.m, 0, y + T * 0.1, 0, 0.009, 0.3, STEEL_DK, 6, 0.004);
  emitSpireBeacon(f, 0, 0, y + T * 0.1 + 0.3, 0.012, 0.03, c.on, RED_BEACON);
  towerFoot(c, 22);
}

// The Center (Central, 346 m): slender slab whose facade is banded with colour-changing neon lines and a notched flat crown.
function buildTheCenter(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#bcbab2'));
  const hw = c.bw * 0.54;
  const hd = c.bd * 0.4;
  const T = 1.9 * c.hs;
  const y1 = podium(c, c.bw * 0.86, c.bd * 0.74, 0.11, rgb('#cdd3d9'), GLASS_BLUE, 82);
  streetArcade(c, c.bw * 0.86, c.bd * 0.74, 0.012, 0.075, 4, rgb('#cdd3d9'));
  blade(c, front(c.bw * 0.86, c.bd * 0.74), c.bw * 0.72, 0.02, 0.11, NEON[2], 7, 0.045);
  const y2 = stack(c, () => rect(hw, hd), y1 + 0.002, T * 0.9, bandsFor(T * 0.9), rgb('#8d9bab'), GLASS_NAVY, COOL_LIT, { office: true, masonry: false, salt: 83 });
  const y3 = stack(c, () => rect(hw * 0.8, hd * 0.8), y2 + 0.002, T * 0.1, 2, rgb('#8d9bab'), GLASS_NAVY, COOL_LIT, { office: true, masonry: false, salt: 84 });
  // colour-changing neon bands across both street walls every few floors, vertical neon on the corners
  const n = 8;
  for (let i = 0; i < n; i++) {
    const y = y1 + 0.04 + (i * (T * 0.88)) / n;
    const col = NEON[(i * 3) % 8];
    neonBox(c, 0, y, hd + 0.005, hw * 2 - 0.012, 0.008, 0.01, col, i);
    neonBox(c, hw + 0.005, y, 0, 0.01, 0.008, hd * 2 - 0.012, col, i);
  }
  neonBox(c, hw + 0.007, y1, hd + 0.007, 0.014, T * 0.9, 0.014, NEON[6], 3);
  neonBox(c, -hw - 0.007, y1, hd + 0.007, 0.014, T * 0.9, 0.014, NEON[1], 4);
  ledBand(c, hw * 0.8, hd * 0.8, y3 - 0.03, 0.014, NEON[4], 2);
  f.box(f.b.s, 0, y3 + 0.002, 0, hw * 1.2, 0.03, hd * 1.0, STEEL_DK);
  f.box(f.b.m, hw * 0.4, y3 + 0.032, 0, 0.006, 0.16, 0.006, STEEL);
  emitSpireBeacon(f, hw * 0.4, 0, y3 + 0.192, 0.01, 0.03, c.on, RED_BEACON);
  towerFoot(c, 23);
}

// Lippo Centre (Paul Rudolph, 1988, two towers of 44 storeys): grey slab towers studded with staggered projecting window bays ("koala trees").
function buildLippoCentre(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#bdbbb2'));
  const hwT = c.bw * 0.33;
  const hdT = c.bd * 0.46;
  const y0 = 0.012;
  const towers = [
    { cu: -c.bw * 0.46, T: 1.2 * c.hs },
    { cu: c.bw * 0.46, T: 1.36 * c.hs },
  ];
  towers.forEach((t, ti) => {
    const top = stack(c, () => rect(hwT, hdT, t.cu, 0), y0, t.T, bandsFor(t.T), rgb('#9ba3ad'), GLASS_SILVER, COOL_LIT, { office: true, masonry: false, salt: 86 + ti });
    const n = 7;
    for (let k = 0; k < n; k++) {
      const y = y0 + 0.06 + (k * (t.T - 0.1)) / n;
      for (const face of [0, 1]) {
        const off = ((k + ti + face) % 3) - 1;
        const u = face === 0 ? t.cu + off * hwT * 0.5 : t.cu + hwT + 0.015;
        const v = face === 0 ? hdT + 0.015 : off * hdT * 0.5;
        const bw = face === 0 ? 0.07 : 0.03;
        const bd = face === 0 ? 0.03 : 0.07;
        f.box(f.b.s, u, y, v, bw, 0.075, bd, c.wc(rgb('#c4cad2')), { top: rgb('#dfe3e8') });
        const lit = c.on && h01(k + ti * 7, face, 24) < 0.75;
        const gl = dayGlassTint(GLASS_SILVER, COOL_LIT, lit, 0.14);
        if (face === 0) f.box(f.b.g, u, y + 0.012, v + bd / 2 + 0.003, bw * 0.7, 0.05, 0.003, gl, lit ? { e: 0.16 + h01(k, ti, 25) * 0.04 } : {});
        else f.box(f.b.g, u + bw / 2 + 0.003, y + 0.012, v, 0.003, 0.05, bd * 0.7, gl, lit ? { e: 0.16 + h01(k, ti, 26) * 0.04 } : {});
      }
    }
    f.box(f.b.s, t.cu, top + 0.002, 0, hwT * 1.1, 0.03, hdT * 0.8, STEEL_DK);
    f.cyl(f.b.m, t.cu, top + 0.032, 0, 0.007, 0.12, STEEL, 6, 0.003);
    emitSpireBeacon(f, t.cu, 0, top + 0.152, 0.009, 0.03, c.on, RED_BEACON);
  });
  towerFoot(c, 24);
}

// Jardine House (1972, 178 m): a slab clad in pale aluminium and punched with 1,750 round "porthole" windows.
function buildJardineHouse(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#c4c1b8'));
  const hw = c.bw * 0.5;
  const hd = c.bd * 0.42;
  const T = 1.35 * c.hs;
  const y0 = 0.012;
  const yTop = y0 + T;
  const wall = c.wc(rgb('#dfe2e4'));
  emitLoft(f, f.b.s, rect(hw, hd), rect(hw, hd), y0, yTop, wall, shade(wall, 1.05), 0, true);
  const rows = Math.max(6, Math.round(T / 0.085));
  const circle = (face: Face, t: number, y: number, k: number): void => {
    const lit = c.on && h01(k, Math.round(y * 50), 27) < 0.62;
    const col = dayGlassTint(rgb('#3c5872'), COOL_LIT, lit, 0.14);
    const e = lit ? 0.16 + h01(k, 3, 28) * 0.05 : 0;
    const pt = (a: number, r: number): V3 => wallPt(face, t + Math.cos(a) * r, y + Math.sin(a) * r, 0.003);
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 1) / 8) * Math.PI * 2;
      f.tri(f.b.g, wallPt(face, t, y, 0.003), pt(a0, 0.026), pt(a1, 0.026), col, e);
    }
  };
  detail(f, () => {
    const colsF = Math.max(3, Math.round((hw * 2) / 0.11));
    const colsR = Math.max(2, Math.round((hd * 2) / 0.11));
    for (let r = 0; r < rows; r++) {
      const y = y0 + 0.05 + (r * (T - 0.09)) / rows;
      for (let i = 0; i < colsF; i++) circle({ side: 0, plane: hd, half: hw }, -hw + (hw * 2 * (i + 0.5)) / colsF, y, i * 7 + r);
      for (let i = 0; i < colsR; i++) circle({ side: 1, plane: hw, half: hd }, -hd + (hd * 2 * (i + 0.5)) / colsR, y, i * 5 + r + 40);
    }
  });
  // far LOD: slim dark ribbons stand in for the porthole rows
  farOnly(f, () => {
    for (let r = 0; r < rows; r += 2) {
      const y = y0 + 0.05 + (r * (T - 0.09)) / rows;
      f.box(f.b.s, 0, y, hd + 0.003, hw * 1.9, 0.016, 0.003, rgb('#6f8296'));
      f.box(f.b.s, hw + 0.003, y, 0, 0.003, 0.016, hd * 1.9, rgb('#6f8296'));
    }
  });
  parapet(f, -hw, -hd, hw, hd, yTop + 0.002, 0.018, 0.014, rgb('#eceff0'));
  f.box(f.b.s, 0, yTop + 0.003, -hd * 0.1, hw * 0.9, 0.04, hd * 0.8, STEEL);
  f.cyl(f.b.m, hw * 0.4, yTop + 0.043, 0, 0.007, 0.14, STEEL_DK, 6, 0.003);
  emitSpireBeacon(f, hw * 0.4, 0, yTop + 0.183, 0.01, 0.03, c.on, RED_BEACON);
  towerFoot(c, 25);
}

// Cheung Kong Center (Cesar Pelli, 1999, 283 m): slim silver-blue tower, notched setbacks and a sloping, raked crown.
function buildCheungKongCenter(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#bdbab0'));
  const hw = c.bw * 0.42;
  const hd = c.bd * 0.42;
  const T = 1.6 * c.hs;
  const y1 = podium(c, c.bw * 0.82, c.bd * 0.74, 0.1, rgb('#d3d8dc'), GLASS_BLUE, 90);
  streetArcade(c, c.bw * 0.82, c.bd * 0.74, 0.012, 0.07, 4, rgb('#d3d8dc'));
  detail(f, () => {
    f.box(f.b.g, 0, 0.012, c.bd * 0.74 + 0.032, c.bw * 0.45, 0.012, 0.05, dayGlassTint(GLASS_BLUE, COOL_LIT, c.on, 0.14), c.on ? { e: 0.18 } : {});
  });
  const y2 = stack(c, (t) => rect(hw * (1 - 0.05 * t), hd * (1 - 0.05 * t)), y1 + 0.002, T * 0.84, bandsFor(T * 0.84), rgb('#a9bccb'), GLASS_BLUE, COOL_LIT, { office: true, masonry: false, salt: 91 });
  const y3 = stack(c, () => rect(hw * 0.88, hd * 0.88), y2 + 0.002, T * 0.08, 2, rgb('#a9bccb'), GLASS_BLUE, COOL_LIT, { office: true, masonry: false, salt: 92 });
  const y4 = stack(c, () => rect(hw * 0.78, hd * 0.78), y3 + 0.002, T * 0.06, 2, rgb('#a9bccb'), GLASS_BLUE, COOL_LIT, { office: true, masonry: false, salt: 93 });
  wedge(c, hw * 0.7, hd * 0.7, y4 + 0.002, 0.04, 0.16, rgb('#b9c9d6'), rgb('#e0e7ec'));
  ledBand(c, hw * 0.78, hd * 0.78, y4 - 0.03, 0.01, NEON[6], 4);
  tank(c, -hw * 0.35, y4 + 0.002, hd * 0.4, 0.024, 0.028);
  f.cyl(f.b.m, 0, y4 + 0.162, -hd * 0.45, 0.007, 0.12, STEEL_DK, 6, 0.003);
  emitSpireBeacon(f, 0, -hd * 0.45, y4 + 0.282, 0.01, 0.03, c.on, RED_BEACON);
  towerFoot(c, 26);
}

// Hopewell Centre (Wan Chai, 1980, 216 m): the round tower on the hillside, ringed windows and a revolving-restaurant saucer on top.
function buildHopewellCentre(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#c1bdb0'));
  const r = Math.min(c.bw, c.bd) * 0.56;
  const T = 1.5 * c.hs;
  const y1 = podium(c, c.bw * 0.84, c.bd * 0.74, 0.1, rgb('#cfc7b4'), GLASS_GOLD, 95);
  const pf = front(c.bw * 0.84, c.bd * 0.74);
  streetArcade(c, c.bw * 0.84, c.bd * 0.74, 0.012, 0.07, 4, rgb('#cfc7b4'));
  awningStripes(f, pf, -c.bw * 0.72, c.bw * 0.72, 0.076, TIN_ORANGE, WHITEWASH, 8, 0.04);
  blade(c, pf, c.bw * 0.72, 0.02, 0.1, NEON[4], 12, 0.045);
  const y2 = stack(c, () => regularRing(16, r, r, 0), y1 + 0.002, T, bandsFor(T), rgb('#cdbd9f'), GLASS_GOLD, WARM_LIT, { office: true, masonry: true, salt: 96 });
  const ringB = regularRing(16, r * 0.9, r * 0.9, 0);
  const ringM = regularRing(16, r * 1.14, r * 1.14, 0);
  emitLoft(f, f.b.s, ringB, ringM, y2 + 0.002, y2 + 0.045, rgb('#e4dcc8'), rgb('#e4dcc8'), 0, false);
  emitLoft(f, f.b.g, ringM, ringM, y2 + 0.045, y2 + 0.095, dayGlassTint(GLASS_GOLD, WARM_LIT, c.on, 0.15), WHITEWASH, c.on ? 0.18 : 0, false);
  emitLoft(f, f.b.s, ringM, regularRing(16, r * 0.8, r * 0.8, 0), y2 + 0.095, y2 + 0.115, rgb('#e4dcc8'), rgb('#cfc7b4'), 0, true);
  f.cyl(f.b.m, 0, y2 + 0.115, 0, 0.01, 0.16, STEEL_DK, 6, 0.004);
  emitSpireBeacon(f, 0, 0, y2 + 0.275, 0.011, 0.03, c.on, RED_BEACON);
  towerFoot(c, 27);
}

// The Arch (Union Square, Kowloon, ~2007): residential portal block, two legs joined by a deep skybridge lintel that frames an open arch.
function buildTheArch(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#bcbcb2'));
  const hd = c.bd * 0.45;
  const legW = c.bw * 0.3;
  const legU = c.bw * 0.52;
  const T = 1.4 * c.hs;
  const y0 = 0.012;
  const legH = T * 0.72;
  const tops: number[] = [];
  for (const s of [-1, 1]) {
    tops.push(stack(c, () => rect(legW, hd, s * legU, 0), y0, legH, bandsFor(legH), rgb('#e5e9e6'), GLASS_TEAL, WARM_LIT, { office: false, masonry: false, salt: 97 + (s > 0 ? 1 : 0) }));
  }
  const yL = stack(c, () => rect(legU + legW, hd), tops[0] + 0.002, T * 0.28, bandsFor(T * 0.28), rgb('#dfe5e2'), GLASS_TEAL, WARM_LIT, { office: false, masonry: false, salt: 99 });
  // sky garden roof framed by a bright parapet, tanks and a crown LED line
  parapet(f, -legU - legW, -hd, legU + legW, hd, yL + 0.002, 0.02, 0.014, WHITEWASH);
  detail(f, () => {
    f.box(f.b.s, -0.2 * c.bw, yL + 0.004, 0, 0.12, 0.012, hd * 1.2, LEAF);
    f.box(f.b.s, 0.25 * c.bw, yL + 0.004, 0, 0.12, 0.012, hd * 1.2, LEAF);
  });
  f.box(f.b.s, 0, yL + 0.004, 0, 0.1, 0.05, 0.1, rgb('#cfd6d3'));
  ledBand(c, legU + legW - 0.0, hd, yL - 0.045, 0.012, NEON[2], 5);
  f.cyl(f.b.m, 0, yL + 0.054, 0, 0.007, 0.14, STEEL_DK, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yL + 0.194, 0.01, 0.03, c.on, RED_BEACON);
  // a lit plaza deck inside the arch opening
  slab(c, -legU + legW, -hd, legU - legW, hd, rgb('#d5d2c4'));
  detail(f, () => {
    for (const s of [-1, 1]) f.box(c.on ? f.b.e : f.b.s, s * (legU - legW - 0.02), 0.014, hd * 0.6, 0.014, 0.02, 0.014, c.on ? WARM_LIT : STEEL, c.on ? { e: 2.7 } : {});
  });
  towerFoot(c, 28);
}

// Highcliff (Wan Chai, 252 m): ultra-slender residential spire with a bowed, curving front and a stepped, pointed crown.
function buildHighcliff(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#c0b9a8'));
  const hw = c.bw * 0.4;
  const hdB = c.bd * 0.34;
  const hdc = 0;
  const rF = c.bd * 0.34;
  const T = 1.68 * c.hs;
  const bow = (k: number): Pt2[] => {
    const pts: Pt2[] = [[hw * k, hdc], [hw * k, -hdB * k], [-hw * k, -hdB * k], [-hw * k, hdc]];
    for (let i = 1; i < 6; i++) {
      const a = Math.PI - (i * Math.PI) / 6;
      pts.push([hw * k * Math.cos(a), hdc + rF * k * Math.sin(a)]);
    }
    return pts;
  };
  const y1 = podium(c, c.bw * 0.74, c.bd * 0.7, 0.1, rgb('#d8cdb5'), GLASS_GOLD, 100);
  streetArcade(c, c.bw * 0.74, c.bd * 0.7, 0.012, 0.07, 3, rgb('#d8cdb5'));
  tank(c, -hw * 0.35, y1 + 0.002, hdB * 0.4, 0.026, 0.03);
  const y2 = stack(c, (t) => bow(1 - 0.1 * t), y1 + 0.002, T * 0.8, bandsFor(T * 0.8), rgb('#dccfb0'), GLASS_GOLD, WARM_LIT, { office: false, masonry: false, salt: 101 });
  const y3 = stack(c, (t) => bow(0.84 - 0.1 * t), y2 + 0.002, T * 0.14, 2, rgb('#e2d6ba'), GLASS_GOLD, WARM_LIT, { office: false, masonry: false, salt: 102 });
  emitLoft(f, f.b.m, bow(0.7), bow(0.12), y3 + 0.002, y3 + 0.002 + T * 0.1, rgb('#e6dcc4'), rgb('#f0e8d4'), 0, true);
  f.cyl(f.b.m, 0, y3 + 0.002 + T * 0.1, 0, 0.007, 0.12, STEEL_DK, 6, 0.003);
  emitSpireBeacon(f, 0, 0, y3 + 0.002 + T * 0.1 + 0.12, 0.01, 0.03, c.on, RED_BEACON);
  ledBand(c, hw * 0.74, hdB * 0.74, y2 - 0.03, 0.01, NEON[4], 6);
  towerFoot(c, 29);
}

// Harbourfront Landmark (Hung Hom, ~2001): cruciform residential tower, four short wings, harbour-blue glass and a lit top.
function buildHarbourfrontLandmark(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#bdbcb3'));
  const a = Math.min(c.bw, c.bd) * 0.74;
  const w = a * 0.4;
  const T = 1.42 * c.hs;
  const y1 = podium(c, c.bw * 0.82, c.bd * 0.76, 0.1, rgb('#d3d6d6'), GLASS_BLUE, 103);
  streetArcade(c, c.bw * 0.82, c.bd * 0.76, 0.012, 0.07, 4, rgb('#d3d6d6'));
  const star = (k: number): Pt2[] => starRing(4, a * k, w * k, Math.PI / 2);
  const y2 = stack(c, (t) => star(1 - 0.06 * t), y1 + 0.002, T * 0.86, bandsFor(T * 0.86), rgb('#e1e5e6'), GLASS_BLUE, WARM_LIT, { office: false, masonry: false, salt: 104 });
  const y3 = stack(c, () => star(0.72), y2 + 0.002, T * 0.14, 2, rgb('#d6dcde'), GLASS_BLUE, WARM_LIT, { office: false, masonry: false, salt: 105 });
  f.cyl(f.b.m, 0, y3 + 0.003, 0, 0.008, 0.16, STEEL_DK, 6, 0.004);
  emitSpireBeacon(f, 0, 0, y3 + 0.163, 0.01, 0.03, c.on, RED_BEACON);
  // steady architectural crown lights at the wing tips (strictly gated on c.on)
  for (const [du, dv] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
    const tipCol = NEON[(du + 2 * dv + 8) % 8];
    if (c.on) f.box(f.b.e, du * a * 0.66, y3 - 0.008, dv * a * 0.66, 0.05, 0.012, 0.05, tipCol, { e: 2.74 });
    else f.box(f.b.s, du * a * 0.66, y3 - 0.008, dv * a * 0.66, 0.05, 0.012, 0.05, shade(mix(tipCol, NEON_WHITE, 0.5), 0.92));
  }
  towerFoot(c, 30);
}

// Public housing "Trident" block: three-winged slab in pastel stripes, long access balconies, laundry, rooftop tanks.
function buildPublicHousing(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#b7b5aa'));
  const a = Math.min(c.bw, c.bd) * 0.82;
  const w = a * 0.3;
  const T = 1.15 * c.hs;
  const y0 = 0.012;
  const ring = starRing(3, a, w, Math.PI / 2);
  const wall = [rgb('#e5d9b4'), rgb('#d7e3d0'), rgb('#e8ccc0')][Math.floor(c.r(30) * 3)];
  const y1 = stack(c, () => ring, y0, T, bandsFor(T), wall, GLASS_BLUE, AMBER_LIT, { office: false, masonry: true, salt: 107 });
  // coloured stair-core stripes at the wing ends, access-balcony fins, AC units, street arcade & laundry
  const end: Face = { side: 0, plane: a, half: w };
  const stripes = [TONG_YELLOW, TONG_BLUE, TONG_PINK];
  const gP = fl(y0, T, bandsFor(T), true);
  acGrid(c, end, y0, T, bandsFor(T), 31, 0.65);
  awningStripes(f, end, -w * 0.9, w * 0.9, gP.rows[0].y + 0.008, TIN_GREEN, WHITEWASH, 6, 0.04);
  detail(f, () => {
    stripes.forEach((col, i) => panel(f, end, -w + (i * 2 * w) / 3 + 0.004, -w + ((i + 1) * 2 * w) / 3 - 0.004, y0, y1 - 0.01, col, 0.004));
    for (let k = 1; k < 7; k++) wallBox(f, end, 0, y0 + (k * T) / 8, 0.002, w * 2, 0.006, 0.014, WHITEWASH);
    for (const s of [-1, 1]) f.box(f.b.s, s * (w - 0.012), y0, a + 0.016, 0.014, 0.075, 0.014, WHITEWASH);
  });
  balcony(f, end, 0, w * 1.4, gP.rows[1].y - 0.006, WHITEWASH, IRON, 0.028);
  laundry(c, end, -w * 0.5, y0 + T * 0.56, 0);
  laundry(c, end, w * 0.4, y0 + T * 0.69, 1);
  laundry(c, end, w * 0.1, y0 + T * 0.31, 2);
  // roof: tanks on every wing, lift motor room, antenna
  for (let k = 0; k < 3; k++) {
    const th = Math.PI / 2 - (k / 3) * Math.PI * 2;
    tank(c, Math.cos(th) * a * 0.62, y1 + 0.003, Math.sin(th) * a * 0.62, 0.03, 0.036);
  }
  f.box(f.b.s, 0, y1 + 0.003, 0, 0.1, 0.045, 0.1, CONCRETE_DK);
  f.cyl(f.b.m, 0, y1 + 0.048, 0, 0.006, 0.1, STEEL_DK, 6, 0.003);
  if (c.on) f.box(f.b.e, 0, y1 + 0.148, 0, 0.012, 0.012, 0.012, RED_BEACON, { e: 3.72 });
  else f.box(f.b.m, 0, y1 + 0.148, 0, 0.012, 0.012, 0.012, IRON);
  blade(c, end, w - 0.02, y0 + 0.04, 0.1, NEON[0], 9, 0.04);
  blade(c, end, -w + 0.02, y0 + 0.06, 0.11, NEON[4], 10, 0.04);
  towerFoot(c, 31);
}

// Times Square, Causeway Bay (1994): shopping-mall podium with a huge LED wall and two office towers, the taller carrying a lit clock.
function buildTimesSquare(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#bebcb2'));
  const hw = c.bw * 0.9;
  const hd = c.bd * 0.78;
  const y0 = 0.012;
  const Hp = 0.48 * c.hs;
  stack(c, () => rect(hw, hd), y0, Hp, 5, rgb('#d8d4c8'), GLASS_TEAL, COOL_LIT, { office: true, masonry: false, salt: 109 });
  const gp = fl(y0, Hp, 5, false);
  const ff = front(hw, hd);
  // LED wall over the podium front
  const cols = 8;
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < cols; i++) {
      const col = NEON[Math.floor(h01(i + r * 3, r, 31) * 8)];
      const t0 = -hw * 0.9 + (i * hw * 1.8) / cols;
      const t1 = -hw * 0.9 + ((i + 1) * hw * 1.8) / cols - 0.004;
      const y = gp.rows[1].y + r * 0.075;
      panel(f, ff, t0, t1, y, y + 0.07, c.on ? col : shade(col, 0.85), 0.006, c.on ? neonE(i + r) : 0, c.on ? f.b.e : f.b.s);
    }
  }
  const tA = 1.25 * c.hs;
  const hwA = hw * 0.38;
  const hdA = hd * 0.5;
  const cuA = -hw * 0.45;
  const yA = stack(c, () => rect(hwA, hdA, cuA, -hd * 0.1), gp.top + 0.002, tA - Hp, bandsFor(tA - Hp), rgb('#c3ccd4'), GLASS_BLUE, COOL_LIT, { office: true, masonry: false, salt: 110 });
  const yB = stack(c, () => rect(hw * 0.3, hd * 0.44, hw * 0.5, -hd * 0.1), gp.top + 0.002, (tA - Hp) * 0.72, bandsFor((tA - Hp) * 0.72), rgb('#b7c3cc'), GLASS_BLUE, COOL_LIT, { office: true, masonry: false, salt: 111 });
  // clock on the taller tower's street face
  const cy = yA - 0.14;
  f.box(c.on ? f.b.e : f.b.s, cuA, cy, -hd * 0.1 + hdA + 0.006, 0.07, 0.07, 0.008, c.on ? WARM_LIT : WHITEWASH, c.on ? { e: 2.8 } : {});
  f.box(f.b.s, cuA, cy + 0.034, -hd * 0.1 + hdA + 0.0125, 0.004, 0.026, 0.003, IRON);
  f.box(f.b.s, cuA + 0.012, cy + 0.034, -hd * 0.1 + hdA + 0.0125, 0.026, 0.004, 0.003, IRON);
  f.cyl(f.b.m, cuA, yA + 0.002, -hd * 0.1, 0.007, 0.12, STEEL_DK, 6, 0.003);
  emitSpireBeacon(f, cuA, -hd * 0.1, yA + 0.122, 0.01, 0.03, c.on, RED_BEACON);
  f.box(f.b.s, hw * 0.5, yB + 0.002, -hd * 0.1, hw * 0.3, 0.03, hd * 0.3, STEEL_DK);
  blade(c, ff, hw - 0.05, y0 + 0.06, 0.28, NEON[0], 10, 0.07);
  roofKit(c, -hw, hd * 0.2, hw, hd, gp.top, 33, { tanks: 0, ac: 4, shed: false });
  towerFoot(c, 32);
}

// Standard Chartered Bank Building (Central, 1990): stone-piered tower with chamfered corners, stepped shoulders and a pyramid crown.
// Reference details (exact crown form) could not be verified; this follows a generic Central postmodern bank tower.
function buildStandardChartered(lot: Lot): void {
  const c = mk(lot, 1.1);
  const { f } = c;
  ground(c, rgb('#c4bfb2'));
  const hw = c.bw * 0.46;
  const hd = c.bd * 0.42;
  const T = 1.3 * c.hs;
  const y0 = 0.012;
  // arcaded base
  const yb = stack(c, () => rect(c.bw * 0.78, c.bd * 0.7), y0, 0.14, 2, rgb('#d9cdb8'), GLASS_BLUE, WARM_LIT, { masonry: true, salt: 112 });
  detail(f, () => {
    for (let i = 0; i < 7; i++) f.cyl(f.b.s, -c.bw * 0.7 + (i * c.bw * 1.4) / 6, y0, c.bd * 0.7 + 0.02, 0.012, 0.09, WHITEWASH, 8);
  });
  const y1 = stack(c, (t) => chamfered(hw * (1 - 0.04 * t), hd * (1 - 0.04 * t), 0.09), yb + 0.002, T * 0.7, bandsFor(T * 0.7), rgb('#d7c8ae'), GLASS_NAVY, WARM_LIT, { masonry: true, office: true, salt: 113 });
  const y2 = stack(c, () => chamfered(hw * 0.84, hd * 0.84, 0.08), y1 + 0.002, T * 0.2, bandsFor(T * 0.2), rgb('#d7c8ae'), GLASS_NAVY, WARM_LIT, { masonry: true, office: true, salt: 114 });
  const y3 = stack(c, () => chamfered(hw * 0.66, hd * 0.66, 0.07), y2 + 0.002, T * 0.1, 2, rgb('#cdbb9d'), GLASS_NAVY, WARM_LIT, { masonry: true, office: true, salt: 115 });
  emitLoft(f, f.b.s, chamfered(hw * 0.66, hd * 0.66, 0.07), chamfered(0.02, 0.02, 0.005), y3 + 0.002, y3 + 0.002 + T * 0.12, COPPER, shade(COPPER, 1.1), 0, true);
  f.cyl(f.b.m, 0, y3 + 0.002 + T * 0.12, 0, 0.006, 0.1, GOLD, 6, 0.003);
  emitSpireBeacon(f, 0, 0, y3 + 0.002 + T * 0.12 + 0.1, 0.009, 0.03, c.on, RED_BEACON);
  fascia(c, front(c.bw * 0.78, c.bd * 0.7), -c.bw * 0.5, c.bw * 0.5, y0 + 0.14 - 0.006, 0.026, NEON[4], 11);
  towerFoot(c, 33);
}

// ------------------------------------------------------------------ REGISTRY

const entry = (
  name: string,
  label: string,
  density: 1 | 2 | 3,
  st: WorldStyleBuilderEntry['st'],
  fn: (lot: Lot) => void,
  silhouette?: 'round'
): WorldStyleBuilderEntry => ({ name, label, city: 'Hong Kong', density, skyscraper: density === 3, theme: 'hong_kong_kowloon', fn, st, ...(silhouette ? { silhouette } : {}) });

export const HONG_KONG_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  // D1
  entry('hkTongLauShophouse', 'Kowloon Tong Lau Shophouse', 1, 'house', buildTongLau),
  entry('hkTaiOStiltHouse', 'Tai O Stilt House', 1, 'house', buildTaiOStilt),
  entry('hkHakkaWalledVillage', 'Hakka Walled Village House', 1, 'house', buildHakkaVillage),
  entry('hkPeakColonialBungalow', 'Peak Colonial Bungalow', 1, 'house', buildPeakBungalow),
  entry('hkDaiPaiDong', 'Dai Pai Dong Stall Court', 1, 'market', buildDaiPaiDong),
  entry('hkChaChaanTeng', 'Cha Chaan Teng Cafe', 1, 'tavern', buildChaChaanTeng),
  entry('hkSheungWanArcadedTongLau', 'Sheung Wan Arcaded Tong Lau', 1, 'townhouse', buildSheungWanArcade),
  entry('hkRepulseBayVilla', 'Repulse Bay Terrace Villa', 1, 'villa', buildRepulseBayVilla),
  // D2
  entry('hkMongKokNeonWalkup', 'Mong Kok Neon Walk-up', 2, 'apartment', buildMongKokWalkup),
  entry('hkMonsterBuilding', 'Quarry Bay Monster Building', 2, 'apartment', buildMonsterBuilding),
  entry('hkChoiHungEstate', 'Choi Hung Rainbow Estate', 2, 'apartment', buildChoiHungEstate),
  entry('hkChungkingMansions', 'Chungking-style Mansions', 2, 'apartment', buildChungkingMansions),
  entry('hkMidLevelsDecoTownhouse', 'Mid-Levels Art Deco Townhouse', 2, 'townhouse', buildMidLevelsDeco),
  entry('hkShekOVilla', 'Shek O Seaside Villa', 2, 'villa', buildShekOVilla),
  entry('hkTempleStreetMarket', 'Temple Street Market Hall', 2, 'market', buildTempleStreetMarket),
  entry('hkLanKwaiFongTerraceBar', 'Lan Kwai Fong Terrace Bar', 2, 'tavern', buildLanKwaiFongBar),
  entry('hkWesternMarket', 'Western Market Edwardian Hall', 2, 'emporium', buildWesternMarket),
  entry('hkMongKokMall', 'Mong Kok LED Mall', 2, 'emporium', buildMongKokMall),
  entry('hkDomedColonialBank', 'Domed Colonial Bank', 2, 'bank', buildDomedColonialBank),
  // D3
  entry('hkBankOfChinaTower', 'Bank of China Tower', 3, 'office_tower', buildBankOfChina),
  entry('hkHsbcMainBuilding', 'HSBC Main Building', 3, 'office_tower', buildHsbcMain),
  entry('hkIccTower', 'ICC Kowloon Tower', 3, 'office_tower', buildIcc),
  entry('hkIfcTwo', 'IFC Two Tower', 3, 'office_tower', buildIfcTwo, 'round'),
  entry('hkCentralPlaza', 'Central Plaza Pyramid Mast Tower', 3, 'office_tower', buildCentralPlaza),
  entry('hkTheCenter', 'The Center Neon Tower', 3, 'office_tower', buildTheCenter),
  entry('hkLippoCentre', 'Lippo Centre Bolt-on Bays', 3, 'office_tower', buildLippoCentre),
  entry('hkJardineHouse', 'Jardine House Porthole Tower', 3, 'office_tower', buildJardineHouse),
  entry('hkCheungKongCenter', 'Cheung Kong Center', 3, 'office_tower', buildCheungKongCenter),
  entry('hkHopewellCentre', 'Hopewell Centre Round Tower', 3, 'office_tower', buildHopewellCentre, 'round'),
  entry('hkTheArch', 'The Arch Portal Residences', 3, 'apartment', buildTheArch),
  entry('hkHighcliff', 'Highcliff Slender Tower', 3, 'apartment', buildHighcliff, 'round'),
  entry('hkHarbourfrontLandmark', 'Harbourfront Landmark Cruciform', 3, 'apartment', buildHarbourfrontLandmark),
  entry('hkPublicHousingTrident', 'Public Housing Trident Block', 3, 'apartment', buildPublicHousing),
  entry('hkTimesSquare', 'Times Square LED Mall Towers', 3, 'emporium', buildTimesSquare),
  entry('hkStandardCharteredTower', 'Standard Chartered Tower', 3, 'bank', buildStandardChartered),
];
