/**
 * `ottoman_bosphorus` district theme (Ottoman & Bosphorus Skyline): 35 buildings (8 D1, 11 D2, 16 D3).
 * Registered in WORLD_STYLE_BUILDERS via this file's OTTOMAN_ENTRIES array.
 *
 * Real references (all modelled loosely, none dimensionally verified): Safranbolu konaks, Cappadocia tuff houses,
 * Mardin honey-stone terraces, Balat timber rows, Bosphorus yalis, Pera Art Nouveau flats, Camondo Stairs, Cihangir
 * cumba flats, Izmir Levantine blocks, Bursa konaks, the Spice Bazaar, Grand Bazaar, Cicek Pasaji, Ottoman Bank
 * (Voyvoda St), Levent/Maslak towers (Skyland, Diamond of Istanbul), Bosphorus Bridge pylons, Galata Tower, Kanyon.
 * Salts used: 3250-3284 (one per design).
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, pad } from '../kit.ts';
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
import { Face, awningStripes, balcony, bush, cone, door, dormer, floors, lamp, panel } from './dressing.ts';

const OFF = 0.004;
const TERRA = rgb('#d07050');
const TERRA_LIGHT = rgb('#e48a64');
const TERRA_DARK = rgb('#c06448');
const TIMBER = rgb('#b98450');
const TIMBER_DARK = rgb('#98643e');
const PLASTER = rgb('#efe3c8');
const PLASTER_OCHRE = rgb('#e8c27a');
const PLASTER_ROSE = rgb('#e7a89a');
const PLASTER_SKY = rgb('#8fb4d2');
const PLASTER_MINT = rgb('#a9cfa5');
const PLASTER_LEMON = rgb('#f2d36b');
const PLASTER_RED = rgb('#c85a45');
const PLASTER_LILAC = rgb('#b9a4d0');
const HONEY = rgb('#dcb988');
const HONEY_DARK = rgb('#c49c68');
const STONE = rgb('#c9c2b2');
const STONE_DARK = rgb('#a79f8f');
const MARBLE = rgb('#eee7d6');
const LEAD = rgb('#a2adb9');
const IZNIK = rgb('#2c72b8');
const IZNIK_TURQ = rgb('#2fb0b6');
const IZNIK_RED = rgb('#d4472f');
const GOLD = rgb('#e3b94a');
const GLASS = rgb('#5b88a8');
const GLASS_TEAL = rgb('#3f93a8');
const GLASS_DEEP = rgb('#4577a3');
const IRON = rgb('#5d6977');
const SLATE = rgb('#8794a8');
const COPPER = rgb('#6aa890');
const PAVE = rgb('#bdb6a6');
const GREEN = rgb('#4f9440');
const GREEN_DARK = rgb('#2f6e38');
const GREEN_BED = rgb('#5aa04a');
const WATER = rgb('#4f93c7');
const TULIPS: readonly RGB[] = [rgb('#e0334c'), rgb('#f4c542'), rgb('#e9748a'), rgb('#f08a3c')];
const SPICES: readonly RGB[] = [rgb('#c8321c'), rgb('#e6a92c'), rgb('#8a2a2a'), rgb('#6f9a3f'), rgb('#b4693a'), rgb('#e8742c')];

function pick<T>(arr: readonly T[], r: number): T {
  return arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];
}
function hk(m: LotMetrics): number {
  return 0.65 + 0.35 * (m.heightScale / 1.64);
}
function ground(f: Frame, lot: Lot, col: RGB): void {
  pad(f, -lot.hu + 0.025, -lot.hv + 0.025, lot.hu - 0.025, lot.hv - 0.025, col, 0, 0.01);
}
const fc = (side: 0 | 1, plane: number): Face => ({ side, plane, half: 0 });

interface VolOpts {
  office?: boolean;
  masonry?: boolean;
  top?: RGB;
}
/** Rectangular windowed volume centred at (cu, cv); returns the roof slab top y. */
function vol(
  f: Frame, m: LotMetrics, cu: number, cv: number, hw: number, hd: number, y: number, h: number, bands: number,
  wall: RGB, glass: RGB, lit: RGB, so: number, o: VolOpts = {}
): number {
  return emitCurtainRingStack(
    f, () => rectRing(cu - hw, cv - hd, cu + hw, cv + hd), y, h, bands, m.wc(wall), glass, lit, m.on, m.seed + so,
    o.top ?? shade(wall, 0.9), o.office ?? false, o.masonry ?? true
  );
}
/** Windowed prism with an arbitrary ring function (towers). */
function shaft(
  f: Frame, m: LotMetrics, ring: (t: number) => Pt2[], y: number, h: number, bands: number, wall: RGB, glass: RGB,
  lit: RGB, so: number, top: RGB, office = true
): number {
  return emitCurtainRingStack(f, ring, y, h, bands, m.wc(wall), glass, lit, m.on, m.seed + so, top, office, false);
}
/** Rectangle with cut corners, ordered like rectRing. */
function chRing(cu: number, cv: number, hw: number, hd: number, c: number): Pt2[] {
  const x0 = cu - hw, x1 = cu + hw, z0 = cv - hd, z1 = cv + hd;
  return [[x1, z1 - c], [x1, z0 + c], [x1 - c, z0], [x0 + c, z0], [x0, z0 + c], [x0, z1 - c], [x0 + c, z1], [x1 - c, z1]];
}
function ellRing(cu: number, cv: number, ru: number, rv: number, n = 16): Pt2[] {
  return regularRing(n, ru, rv, 0, cu, cv);
}
function starRing(r: number, ratio: number, n = 10): Pt2[] {
  const pts: Pt2[] = [];
  for (let i = 0; i < n; i++) {
    const a = -(i / n) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * ratio;
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  return pts;
}

/** Box addressed along a wall: side 0 = front (+v wall, `a` = u), side 1 = right (+u wall, `a` = v). */
function ob(f: Frame, bat: GeoBatch, side: 0 | 1, a: number, y: number, o: number, sa: number, sy: number, so: number, col: RGB, opts: { top?: RGB; e?: number } = {}): void {
  if (side === 0) f.box(bat, a, y, o, sa, sy, so, col, opts);
  else f.box(bat, o, y, a, so, sy, sa, col, opts);
}
function pt(side: 0 | 1, a: number, y: number, o: number): V3 {
  return side === 0 ? [a, y, o] : [o, y, a];
}
/** Flat panel on a wall; a0 < a1 are local coordinates along the wall. */
function wp(f: Frame, side: 0 | 1, plane: number, a0: number, a1: number, y0: number, y1: number, col: RGB, out = OFF, e = 0, bat?: GeoBatch): void {
  if (side === 0) panel(f, fc(0, plane), a0, a1, y0, y1, col, out, e, bat);
  else panel(f, fc(1, plane), -a1, -a0, y0, y1, col, out, e, bat);
}
function win(f: Frame, side: 0 | 1, plane: number, a0: number, a1: number, y0: number, y1: number, on: boolean, out = OFF): void {
  wp(f, side, plane, a0, a1, y0, y1, dayGlassTint(GLASS, WARM_LIT, on, 0.15), out, on ? 0.5 : 0, f.b.g);
}
/** Pointed-arch recess (dark) with a lit or dark pane. */
function archWin(f: Frame, side: 0 | 1, plane: number, a: number, w: number, y: number, h: number, on: boolean): void {
  wp(f, side, plane, a - w / 2 - 0.006, a + w / 2 + 0.006, y, y + h, STONE_DARK, OFF);
  win(f, side, plane, a - w / 2, a + w / 2, y + 0.004, y + h - 0.006, on, OFF * 2);
  detail(f, () => {
    const t0 = side === 0 ? a - w / 2 - 0.006 : -(a + w / 2 + 0.006);
    const t1 = side === 0 ? a + w / 2 + 0.006 : -(a - w / 2 - 0.006);
    const q = (t: number, yy: number): V3 => {
      const d = plane + OFF;
      return side === 0 ? [t, yy, d] : [d, yy, -t];
    };
    f.tri(f.b.s, q(t0, y + h), q(t1, y + h), q((t0 + t1) / 2, y + h + w * 0.4), STONE_DARK);
  });
}
function lantern(f: Frame, u: number, y: number, v: number, on: boolean): void {
  detail(f, () => {
    if (on) f.box(f.b.e, u, y, v, 0.016, 0.022, 0.016, rgb('#ffcf7a'), { e: 2.7 });
    else f.box(f.b.s, u, y, v, 0.016, 0.022, 0.016, TERRA_LIGHT);
  });
}
function tulips(f: Frame, u: number, v: number, w: number, d: number, seed: number): void {
  detail(f, () => {
    f.box(f.b.s, u, 0.012, v, w, 0.018, d, STONE_DARK, { top: GREEN_BED });
    const n = Math.max(2, Math.round(w / 0.04));
    for (let i = 0; i < n; i++) {
      const uu = u - w / 2 + (i + 0.5) * (w / n);
      cone(f, uu, 0.03, v, 0.011, 0.024, TULIPS[(seed + i) % TULIPS.length]);
    }
  });
}
function kerb(f: Frame, lot: Lot, m: LotMetrics): void {
  if (m.boarded) return;
  lamp(f, -lot.hu + 0.06, 0.01, lot.hv - 0.05, m.on, 0.12);
  tulips(f, lot.hu - 0.12, lot.hv - 0.06, 0.12, 0.05, m.seed);
}
function plaza(f: Frame, lot: Lot, m: LotMetrics): void {
  if (m.boarded) return;
  lamp(f, -lot.hu + 0.07, 0.01, lot.hv - 0.06, m.on, 0.13);
  if (lot.hu < 0.9) return;
  tulips(f, lot.hu * 0.45, lot.hv - 0.07, 0.3, 0.06, m.seed);
  tulips(f, -lot.hu * 0.45, lot.hv - 0.07, 0.3, 0.06, m.seed + 2);
  lamp(f, lot.hu - 0.08, 0.01, lot.hv - 0.06, m.on, 0.13);
}
function hipRoof(f: Frame, cu: number, cv: number, hw: number, hd: number, y: number, h: number, col: RGB, over = 0.06): number {
  const w = (hw + over) * 2, d = (hd + over) * 2;
  f.box(f.b.s, cu, y - 0.004, cv, w, 0.01, d, shade(col, 0.7));
  f.hip(f.b.s, cu, y + 0.006, cv, w, d, h, col);
  return y + 0.006 + h;
}
function gableRoof(f: Frame, cu: number, cv: number, hw: number, hd: number, y: number, h: number, col: RGB, ridgeU: boolean, over = 0.04): number {
  f.gable(f.b.s, cu, y + 0.004, cv, hw * 2, hd * 2, h, col, ridgeU, over);
  return y + 0.004 + h;
}
/** Drum + dome + gilded copper finial (alem); returns the top y. */
function domeAt(f: Frame, cu: number, cv: number, y: number, r: number, drumH: number, wall: RGB, dome: RGB, seg = 12): number {
  let yy = y;
  if (drumH > 0) {
    f.cyl(f.b.s, cu, yy, cv, r, drumH, wall, seg);
    yy += drumH;
  }
  f.dome(f.b.s, cu, yy + 0.001, cv, r * 1.02, dome, seg, 4, 0.9);
  const top = yy + 0.001 + r * 1.02 * 0.9;
  f.cyl(f.b.m, cu, top - 0.004, cv, 0.007, 0.05, GOLD, 5, 0.002);
  detail(f, () => {
    f.dome(f.b.m, cu, top + 0.006, cv, 0.011, GOLD, 6, 2, 1.0);
    f.dome(f.b.m, cu, top + 0.024, cv, 0.008, GOLD, 6, 2, 1.0);
    f.box(f.b.m, cu, top + 0.042, cv, 0.018, 0.005, 0.005, GOLD);
  });
  return top + 0.046;
}
/** Parapet frame and rooftop kit on a flat roof slab whose top is `y`. */
function roofDeck(f: Frame, cu: number, cv: number, hw: number, hd: number, y: number, par: RGB, kit = true): number {
  const t = 0.02, ph = 0.03, yb = y + 0.002;
  f.box(f.b.s, cu, yb, cv + hd - t / 2, hw * 2, ph, t, par, { top: shade(par, 1.08) });
  f.box(f.b.s, cu, yb, cv - hd + t / 2, hw * 2, ph, t, par, { top: shade(par, 1.08) });
  f.box(f.b.s, cu + hw - t / 2, yb, cv, t, ph, hd * 2 - t * 2, par, { top: shade(par, 1.08) });
  f.box(f.b.s, cu - hw + t / 2, yb, cv, t, ph, hd * 2 - t * 2, par, { top: shade(par, 1.08) });
  if (kit) {
    detail(f, () => {
      f.box(f.b.s, cu - hw * 0.4, yb, cv - hd * 0.3, 0.07, 0.035, 0.05, rgb('#cfd5db'));
      f.box(f.b.s, cu + hw * 0.35, yb, cv - hd * 0.1, 0.045, 0.025, 0.045, rgb('#cfd5db'));
      f.cyl(f.b.s, cu + hw * 0.1, yb, cv + hd * 0.2, 0.03, 0.04, TIMBER, 8);
    });
  }
  return yb + ph;
}
function yardWall(f: Frame, uL: number, uR: number, vB: number, vF: number, h: number, col: RGB, gap = 0.12): void {
  detail(f, () => {
    const t = 0.02, top = shade(col, 1.1);
    f.box(f.b.s, (uL - gap / 2) / 2, 0.012, vF, -gap / 2 - uL, h, t, col, { top });
    f.box(f.b.s, (uR + gap / 2) / 2, 0.012, vF, uR - gap / 2, h, t, col, { top });
    f.box(f.b.s, uL, 0.012, (vB + vF) / 2, t, h, vF - vB, col, { top });
    f.box(f.b.s, uR, 0.012, (vB + vF) / 2, t, h, vF - vB, col, { top });
    for (const s of [-1, 1]) f.box(f.b.s, (s * gap) / 2, 0.012, vF, 0.024, h * 1.5, 0.03, top);
  });
}
/** Boxed timber oriel (cumba) hung from a wall with carved brackets and sill moulding. */
function cumba(f: Frame, side: 0 | 1, plane: number, a: number, w: number, y: number, h: number, depth: number, wall: RGB, glass: RGB, on: boolean, cap: RGB): void {
  const o0 = plane + OFF;
  const oc = o0 + depth / 2;
  ob(f, f.b.s, side, a, y, oc, w, h, depth, wall, { top: shade(wall, 0.9) });
  const gcol = dayGlassTint(glass, WARM_LIT, on, 0.15);
  const ge = on ? 0.5 : 0;
  ob(f, f.b.g, side, a, y + h * 0.2, o0 + depth + 0.007, w * 0.74, h * 0.6, 0.006, gcol, { e: ge });
  for (const s of [-1, 1]) ob(f, f.b.g, side, a + s * (w / 2 + 0.007), y + h * 0.2, oc, 0.006, h * 0.6, depth * 0.62, gcol, { e: ge });
  if (side === 0) f.hip(f.b.s, a, y + h + 0.002, oc, w + 0.024, depth + 0.024, 0.03, cap);
  else f.hip(f.b.s, oc, y + h + 0.002, a, depth + 0.024, w + 0.024, 0.03, cap);
  detail(f, () => {
    ob(f, f.b.s, side, a, y - 0.008, oc, w + 0.012, 0.008, depth + 0.006, TIMBER_DARK);
    ob(f, f.b.s, side, a, y + h * 0.18, o0 + depth + 0.01, w * 0.8, 0.007, 0.008, TIMBER_DARK);
    for (const s of [-0.36, 0, 0.36]) {
      emitStrut(f, f.b.s, pt(side, a + s * w, y - 0.034, plane + 0.002), pt(side, a + s * w, y - 0.004, plane + depth), 0.0042, TIMBER_DARK);
    }
  });
}
/** Dark timber posts and beams on the two street-visible walls. */
function timberFrame(f: Frame, cu: number, cv: number, hw: number, hd: number, y0: number, y1: number, n = 3): void {
  detail(f, () => {
    for (let i = 0; i <= n; i++) {
      const u = cu - hw + ((hw * 2 - 0.014) * i) / n;
      wp(f, 0, cv + hd, u, u + 0.014, y0, y1, TIMBER_DARK, OFF * 2);
      const v = cv - hd + ((hd * 2 - 0.014) * i) / n;
      wp(f, 1, cu + hw, v, v + 0.014, y0, y1, TIMBER_DARK, OFF * 2);
    }
    wp(f, 0, cv + hd, cu - hw, cu + hw, y0, y0 + 0.012, TIMBER_DARK, OFF * 2);
    wp(f, 1, cu + hw, cv - hd, cv + hd, y0, y0 + 0.012, TIMBER_DARK, OFF * 2);
  });
}
function brackets(f: Frame, cu: number, cv: number, hw: number, hd: number, over: number, y: number, n = 4): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const a = cu - hw * 0.85 + ((hw * 1.7) * i) / (n - 1);
      emitStrut(f, f.b.s, [a, y - 0.035, cv + hd + 0.002], [a, y, cv + hd + over - 0.003], 0.004, TIMBER_DARK);
      const b = cv - hd * 0.85 + ((hd * 1.7) * i) / (n - 1);
      emitStrut(f, f.b.s, [cu + hw + 0.002, y - 0.035, b], [cu + hw + over - 0.003, y, b], 0.004, TIMBER_DARK);
    }
  });
}
/** Iznik tile panel on a wall. */
function iznik(f: Frame, side: 0 | 1, plane: number, a0: number, a1: number, y0: number, y1: number): void {
  wp(f, side, plane, a0, a1, y0, y1, IZNIK, OFF * 1.5);
  const ia = (a1 - a0) * 0.18, iy = (y1 - y0) * 0.18;
  wp(f, side, plane, a0 + ia, a1 - ia, y0 + iy, y1 - iy, IZNIK_TURQ, OFF * 2);
  const c = (a0 + a1) / 2, cy = (y0 + y1) / 2, s = Math.min(a1 - a0, y1 - y0) * 0.12;
  wp(f, side, plane, c - s, c + s, cy - s, cy + s, MARBLE, OFF * 2.5);
}
/** Continuous horizontal Iznik turquoise/cobalt ceramic frieze band (near-only). */
function iznikFrieze(f: Frame, side: 0 | 1, plane: number, a0: number, a1: number, y0: number, y1: number, tiles = 6): void {
  detail(f, () => {
    wp(f, side, plane, a0, a1, y0, y1, IZNIK, OFF * 1.4);
    const step = (a1 - a0) / tiles;
    for (let i = 0; i < tiles; i++) {
      const ta = a0 + i * step + step * 0.14;
      const tb = a0 + (i + 1) * step - step * 0.14;
      wp(f, side, plane, ta, tb, y0 + (y1 - y0) * 0.18, y1 - (y1 - y0) * 0.18, i % 2 === 0 ? IZNIK_TURQ : MARBLE, OFF * 2.1);
    }
  });
}
/** Courtyard marble shadirvan fountain with turquoise water bowl & brass spout (near-only). */
function shadirvan(f: Frame, u: number, v: number, y: number, r = 0.048): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, r, 0.02, MARBLE, 8, r, STONE);
    f.cyl(f.b.s, u, y + 0.02, v, r * 0.78, 0.004, WATER, 8, r * 0.78, WATER);
    f.cyl(f.b.s, u, y + 0.024, v, r * 0.22, 0.024, MARBLE, 8, r * 0.14, STONE);
    f.dome(f.b.m, u, y + 0.048, v, r * 0.15, GOLD, 6, 2, 1.0);
  });
}
/** Slim dark Mediterranean cypress tree in a stone planter (near-only). */
function cypressTree(f: Frame, u: number, v: number, y: number, h = 0.16): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.032, 0.016, 0.032, STONE_DARK, { top: MARBLE });
    f.cyl(f.b.s, u, y + 0.016, v, 0.007, 0.024, TIMBER_DARK, 5);
    cone(f, u, y + 0.036, v, 0.024, h, GREEN_DARK);
  });
}
/** Stepped stone Bosphorus water-stairs descending into the strait with mooring bollards (near-only). */
function waterStairs(f: Frame, cu: number, vEdge: number, w: number, yTop: number): void {
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const sh = Math.max(0.004, yTop * (1 - i * 0.22));
      f.box(f.b.s, cu, 0.0145, vEdge + 0.004 + i * 0.021, w, sh, 0.019, STONE_DARK, { top: MARBLE });
    }
    for (const s of [-1, 1]) {
      f.box(f.b.s, cu + s * (w * 0.5 + 0.013), 0.0145, vEdge + 0.03, 0.018, yTop + 0.012, 0.095, STONE, { top: MARBLE });
      f.cyl(f.b.m, cu + s * (w * 0.5 + 0.013), 0.0265 + yTop, vEdge + 0.055, 0.007, 0.014, IRON, 6);
    }
  });
}
/** Articulated tower mechanical penthouse with louver screen & steady architectural crown lighting. */
function mechPenthouse(f: Frame, cu: number, cv: number, hw: number, hd: number, y: number, h: number, wall: RGB, glowCol: RGB, on: boolean): void {
  f.box(f.b.s, cu, y, cv, hw * 2, h, hd * 2, wall, { top: MARBLE });
  detail(f, () => {
    const nL = 3;
    for (let i = 0; i < nL; i++) {
      const ly = y + h * (0.24 + i * 0.24);
      wp(f, 0, cv + hd, cu - hw * 0.78, cu + hw * 0.78, ly, ly + 0.006, IRON, OFF * 1.8);
      wp(f, 1, cu + hw, cv - hd * 0.78, cv + hd * 0.78, ly, ly + 0.006, IRON, OFF * 1.8);
    }
  });
  if (on) {
    f.box(f.b.e, cu, y + h - 0.012, cv + hd + 0.004, hw * 1.8, 0.008, 0.006, glowCol, { e: 2.72 });
    f.box(f.b.e, cu + hw + 0.004, y + h - 0.012, cv, 0.006, 0.008, hd * 1.8, glowCol, { e: 2.72 });
  }
}
/** Ground-floor shop row with awnings on a front wall. */
function shops(f: Frame, plane: number, a0: number, a1: number, y: number, h: number, n: number, on: boolean, seed: number): void {
  const step = (a1 - a0) / n;
  const cols = [IZNIK_RED, IZNIK, TERRA_LIGHT, GREEN, GOLD];
  for (let i = 0; i < n; i++) {
    const a = a0 + i * step;
    win(f, 0, plane, a + step * 0.12, a + step * 0.88, y, y + h, on);
    awningStripes(f, fc(0, plane), a + 0.004, a + step - 0.004, y + h + 0.01, cols[(seed + i) % cols.length], MARBLE, 4, 0.045);
  }
}

// ------------------------------------------------------------------ D1: LOW DENSITY (8)

export function buildOttoSafranboluKonak(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#a9a08a'));
  const hw = m.w * 0.3, hd = m.d * 0.25, cv = -m.d * 0.09;
  const gH = 0.085 * k, g = 0.012 + gH;
  f.box(f.b.s, 0, 0.012, cv, hw * 2, gH, hd * 2, m.wc(STONE), { top: STONE_DARK });
  for (const s of [-1, 1]) win(f, 0, cv + hd, s * hw * 0.55 - 0.016, s * hw * 0.55 + 0.016, 0.034, Math.min(g - 0.018, 0.07), m.on);
  const uw = hw + 0.07, ud = hd + 0.07, hU = 0.19 * k;
  f.box(f.b.s, 0, g - 0.011, cv, uw * 2, 0.014, ud * 2, TIMBER_DARK);
  const y1 = vol(f, m, 0, cv, uw, ud, g + 0.003, hU, 2, PLASTER, GLASS, WARM_LIT, 1, { masonry: false, top: TIMBER_DARK });
  timberFrame(f, 0, cv, uw, ud, g + 0.003, y1 - 0.01, 4);
  brackets(f, 0, cv, hw, hd, 0.07, g - 0.011, 5);
  const fl = floors(g + 0.003, hU, 2, false);
  cumba(f, 0, cv + ud, -uw * 0.45, 0.14, fl[1].y - 0.012, fl[1].h + 0.03, 0.045, PLASTER, GLASS, m.on, TERRA_LIGHT);
  cumba(f, 0, cv + ud, uw * 0.45, 0.14, fl[0].y - 0.012, fl[0].h + 0.03, 0.045, PLASTER, GLASS, m.on, TERRA_LIGHT);
  cumba(f, 1, uw, cv + ud * 0.2, 0.14, fl[1].y - 0.012, fl[1].h + 0.03, 0.045, PLASTER, GLASS, m.on, TERRA_LIGHT);
  const yr = hipRoof(f, 0, cv, uw, ud, y1, 0.07 * k, TERRA_DARK, 0.04);
  detail(f, () => f.box(f.b.s, 0, yr - 0.006, cv, uw * 2 - ud * 2 + 0.06, 0.012, 0.02, TIMBER_DARK));
  detail(f, () => {
    f.box(f.b.s, -uw * 0.5, y1 + 0.03, cv - ud * 0.25, 0.036, 0.06, 0.032, PLASTER, { top: TERRA_DARK });
    f.box(f.b.s, -uw * 0.5, y1 + 0.09, cv - ud * 0.25, 0.022, 0.014, 0.02, TERRA);
  });
  if (!m.boarded) {
    detail(f, () => door(f, fc(0, cv + hd), hw * 0.1, 0.012, 0.05, Math.min(0.06, gH - 0.01), TIMBER_DARK, STONE_DARK));
    yardWall(f, -uw - 0.03, uw + 0.03, cv + ud + 0.05, lot.hv - 0.05, 0.04, STONE);
    bush(f, hw * 0.8, 0.012, lot.hv - 0.14, 0.05, GREEN, 0.05);
    shadirvan(f, -hw * 0.45, cv + ud + (lot.hv - cv - ud) * 0.48, 0.012, 0.044);
    cypressTree(f, hw * 0.65, cv + ud + 0.08, 0.012, 0.15);
    lamp(f, -0.06, 0.012, lot.hv - 0.06, m.on, 0.1);
    lantern(f, hw * 0.1 + 0.06, 0.06, cv + hd + 0.015, m.on);
  }
}

export function buildOttoCappadociaStoneHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  const CREAM = rgb('#ecdcbc'), CREAM_TOP = rgb('#f3e7cc'), CREAM_D = rgb('#d3c09b');
  ground(f, lot, rgb('#9a8662'));
  const hw = m.w * 0.33, hd = m.d * 0.25, cv = -m.d * 0.1;
  const h1 = 0.12 * k, y1 = 0.012 + h1;
  f.box(f.b.s, 0, 0.012, cv, hw * 2, h1, hd * 2, m.wc(CREAM), { top: CREAM_TOP });
  const h2 = 0.1 * k, u2 = hw * 0.3, v2 = cv - hd * 0.3, w2 = hw * 1.0;
  f.box(f.b.s, u2, y1, v2, w2, h2, hd * 1.1, m.wc(shade(CREAM, 1.03)), { top: CREAM_TOP });
  const y2 = y1 + h2;
  f.box(f.b.s, u2 + w2 * 0.2, y2, v2 - 0.02, w2 * 0.45, 0.07 * k, hd * 0.7, m.wc(CREAM_D), { top: CREAM_TOP });
  domeAt(f, u2 - w2 * 0.22, v2, y2 + 0.002, 0.075, 0.025, CREAM, CREAM_TOP, 10);
  const cx = -hw * 1.12, cz = cv - hd * 0.2;
  f.cyl(f.b.s, cx, 0.012, cz, 0.09, 0.26 * k, m.wc(CREAM), 8, 0.045);
  f.dome(f.b.s, cx, 0.012 + 0.26 * k, cz, 0.07, shade(CREAM_D, 0.85), 8, 3, 0.7);
  const fp = cv + hd;
  for (const a of [-0.62, -0.25, 0.5]) archWin(f, 0, fp, a * hw, 0.055, 0.03, 0.055 * k, m.on);
  detail(f, () => door(f, fc(0, fp), 0.12 * hw, 0.012, 0.045, 0.065 * k, IZNIK, CREAM_TOP, false));
  for (const a of [-0.2, 0.3]) archWin(f, 0, v2 + hd * 0.55, u2 + a * w2, 0.045, y1 + 0.025, 0.05 * k, m.on);
  for (const a of [-0.45, 0, 0.45]) archWin(f, 1, hw, cv + a * hd, 0.045, 0.03, 0.05 * k, m.on);
  archWin(f, 1, u2 + w2 / 2, v2, 0.04, y1 + 0.025, 0.05 * k, m.on);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(f.b.s, -hw - 0.035, 0.012, cv + hd * 0.7 - i * 0.05, 0.05, 0.027 * (i + 1), 0.05, shade(CREAM, 0.92), { top: CREAM_TOP });
    for (const s of [-1, 1]) f.box(f.b.s, -hw * 0.5 + s * 0.05, y1, cv + hd * 0.4, 0.01, 0.05, 0.01, TIMBER_DARK);
    f.box(f.b.s, -hw * 0.5, y1 + 0.05, cv + hd * 0.4, 0.14, 0.008, 0.06, GREEN_DARK, { top: GREEN });
    const rows = lot.hv > 0.9 ? 3 : 2;
    for (let j = 0; j < rows; j++) f.box(f.b.s, 0, 0.012, cv + hd + 0.1 + j * 0.06, hw * 1.5, 0.024, 0.018, GREEN_DARK, { top: GREEN_BED });
  });
  if (!m.boarded) lamp(f, hw * 0.9, 0.012, cv + hd + 0.03, m.on, 0.09);
  iznikFrieze(f, 0, fp, -hw * 0.85, hw * 0.85, y1 - 0.022, y1 - 0.008, 6);
  cypressTree(f, hw * 0.85, cv + hd + 0.09, 0.012, 0.14);
  kerb(f, lot, m);
}

export function buildOttoBlackSeaTimberHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#8fa07f'));
  const hw = m.w * 0.27, hd = m.d * 0.21, cv = -m.d * 0.06;
  const pH = 0.09 * k, y0 = 0.012 + pH;
  f.box(f.b.s, 0, 0.012, cv, hw * 2 - 0.06, pH - 0.012, hd * 2 - 0.06, shade(TIMBER_DARK, 1.3));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(f.b.s, sx * (hw - 0.03), 0.012, cv + sz * (hd - 0.03), 0.06, pH, 0.06, m.wc(STONE_DARK), { top: STONE });
  const hU = 0.24 * k;
  const y1 = vol(f, m, 0, cv, hw, hd, y0 + 0.003, hU, 2, TIMBER, GLASS, WARM_LIT, 3, { masonry: false, top: TIMBER_DARK });
  const fl = floors(y0 + 0.003, hU, 2, false);
  const by = fl[1].y - 0.012;
  f.box(f.b.s, 0, by, cv + hd + 0.04, hw * 1.92, 0.012, 0.07, TIMBER_DARK, { top: TIMBER });
  for (const a of [-0.55, 0.55]) win(f, 0, cv + hd, a * hw - 0.03, a * hw + 0.03, fl[0].y + 0.01, fl[0].y + fl[0].h - 0.01, m.on, OFF * 2);
  detail(f, () => {
    for (let i = 0; i <= 8; i++) f.box(f.b.s, -hw * 0.93 + (hw * 1.86 * i) / 8, by + 0.012, cv + hd + 0.07, 0.008, 0.035, 0.008, TIMBER_DARK);
    f.box(f.b.s, 0, by + 0.047, cv + hd + 0.07, hw * 1.9, 0.008, 0.012, TIMBER_DARK);
    for (let i = 0; i < 4; i++) f.box(f.b.s, -hw * 0.6 + i * hw * 0.4, by + 0.02, cv + hd + 0.062, 0.016, 0.026, 0.016, rgb('#f0c640'));
  });
  gableRoof(f, 0, cv, hw, hd, y1, 0.115 * k, rgb('#4f6a64'), true, 0.085);
  detail(f, () => {
    f.box(f.b.s, hw * 0.6, y1 + 0.02, cv - hd * 0.3, 0.03, 0.09, 0.03, IRON);
    for (let j = 0; j < 3; j++) f.box(f.b.s, 0, 0.012, cv + hd + 0.14 + j * 0.055, m.w * 0.78, 0.022, 0.016, GREEN_DARK, { top: GREEN });
  });
  if (!m.boarded) {
    lamp(f, hw * 0.5, 0.012, lot.hv - 0.06, m.on, 0.1);
    lantern(f, -hw * 0.9, by + 0.06, cv + hd + 0.07, m.on);
    lantern(f, hw * 0.9, by + 0.06, cv + hd + 0.07, m.on);
    cypressTree(f, -hw * 0.85, cv + hd + 0.1, 0.012, 0.14);
  }
  brackets(f, 0, cv, hw, hd, 0.04, by, 4);
  kerb(f, lot, m);
}

export function buildOttoMardinHoneyHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#8a7658'));
  const hw = m.w * 0.34, hd = m.d * 0.3, cv = -m.d * 0.04;
  const cvB = cv - hd * 0.45, hdB = hd * 0.55, cvF = cv + hd * 0.55, hdF = hd * 0.45;
  const yB = vol(f, m, 0, cvB, hw, hdB, 0.012, 0.22 * k, 3, HONEY, GLASS, WARM_LIT, 4, { top: HONEY_DARK });
  const yF = vol(f, m, 0, cvF, hw, hdF, 0.012, 0.13 * k, 2, HONEY, GLASS, WARM_LIT, 5, { top: HONEY_DARK });
  roofDeck(f, 0, cvB, hw, hdB, yB, HONEY_DARK);
  roofDeck(f, 0, cvF, hw, hdF, yF, HONEY_DARK, false);
  domeAt(f, -hw * 0.35, cvB, yB + 0.002, 0.085, 0.03, HONEY, shade(HONEY, 1.1), 10);
  const fp = cvF + hdF;
  for (const a of [-0.7, -0.35, 0.5, 0.8]) archWin(f, 0, fp, a * hw, 0.045, 0.026, 0.045 * k, m.on);
  const fpB = cvB + hdB;
  for (const a of [-0.7, -0.1, 0.35, 0.75]) win(f, 0, fpB, a * hw - 0.02, a * hw + 0.02, 0.012 + 0.16 * k, 0.012 + 0.2 * k, m.on, OFF * 2);
  for (const a of [-0.5, 0, 0.5]) win(f, 1, hw, cvF + a * hdF, cvF + a * hdF + 0.04, 0.03, 0.03 + 0.05 * k, m.on, OFF * 2);
  detail(f, () => {
    door(f, fc(0, fp), 0.12 * hw, 0.012, 0.04, 0.055 * k, IZNIK, HONEY_DARK, true);
    for (let i = 0; i < 4; i++) f.box(f.b.s, hw + 0.03, 0.012, cvF + hdF * 0.7 - i * 0.05, 0.05, 0.03 * (i + 1), 0.05, HONEY_DARK, { top: HONEY });
    wp(f, 0, fp, -hw, hw, 0.012 + 0.13 * k - 0.03, 0.012 + 0.13 * k - 0.016, shade(HONEY_DARK, 0.7), OFF * 2);
    wp(f, 0, fpB, -hw, hw, yB - 0.034, yB - 0.02, shade(HONEY_DARK, 0.7), OFF * 3);
  });
  iznikFrieze(f, 0, fp, -hw * 0.82, hw * 0.82, 0.012 + 0.13 * k - 0.014, 0.012 + 0.13 * k, 6);
  shadirvan(f, -hw * 0.45, cvF + hdF + 0.11, 0.012, 0.04);
  cypressTree(f, hw * 0.75, cvF + hdF + 0.12, 0.012, 0.14);
  kerb(f, lot, m);
}

export function buildOttoArastaStalls(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#8a8272'));
  const n = lot.hu >= 0.9 ? 5 : 4;
  const hw = m.w * 0.45, hd = m.d * 0.22, cv = -m.d * 0.05;
  const cw = (hw * 2) / n, pH = 0.1 * k, ySp = 0.012 + pH;
  const front = cv + hd;
  f.box(f.b.s, 0, 0.012, cv - hd + 0.03, hw * 2, pH, 0.04, m.wc(shade(HONEY, 0.85)), { top: HONEY_DARK });
  for (let i = 0; i <= n; i++) f.box(f.b.s, -hw + i * cw, 0.012, cv, 0.03, pH, hd * 2, m.wc(HONEY), { top: HONEY_DARK });
  const c = Math.floor(n / 2);
  const cols = [IZNIK_RED, IZNIK, GOLD, GREEN, IZNIK_TURQ];
  for (let i = 0; i < n; i++) {
    const u0 = -hw + i * cw, u1 = u0 + cw, uc = (u0 + u1) / 2;
    if (i === c) {
      f.box(f.b.s, uc, ySp, cv, cw, 0.02, hd * 2, m.wc(HONEY_DARK), { top: HONEY });
      f.box(f.b.s, uc, ySp + 0.02, cv, cw * 0.9, 0.07 * k, cw * 0.9, m.wc(HONEY), { top: HONEY_DARK });
      domeAt(f, uc, cv, ySp + 0.02 + 0.07 * k + 0.002, cw * 0.4, 0, HONEY, LEAD, 12);
    } else {
      f.barrelV(f.b.s, u0, u1, cv - hd, front, ySp, 0.065, i % 2 === 0 ? TERRA : TERRA_DARK, 8, 0, shade(HONEY, 0.9));
      archWin(f, 0, front, uc, cw * 0.5, ySp, 0.03, m.on);
    }
    f.box(f.b.s, uc, 0.012, front - 0.05, cw * 0.78, 0.03, 0.04, TIMBER, { top: TIMBER_DARK });
    awningStripes(f, fc(0, front), u0 + 0.02, u1 - 0.02, ySp - 0.03, cols[(i + m.seed) % cols.length], MARBLE, 4, 0.05);
    cone(f, uc, 0.042, front - 0.05, 0.018, 0.03, SPICES[(i + m.seed) % SPICES.length]);
    cone(f, uc + cw * 0.22, 0.042, front - 0.05, 0.014, 0.022, SPICES[(i + 3) % SPICES.length]);
    lantern(f, u0 + 0.015, ySp - 0.05, front + 0.01, m.on);
    lantern(f, u1 - 0.015, ySp - 0.05, front + 0.01, m.on);
    detail(f, () => {
      if (m.on) f.box(f.b.e, uc, 0.05, front - 0.1, cw * 0.4, 0.03, 0.01, rgb('#ffbe66'), { e: 2.7 });
    });
  }
  detail(f, () => {
    for (let i = 0; i < n; i++) f.box(f.b.s, -hw + (i + 0.3) * cw, 0.012, front + 0.07, 0.04, 0.03, 0.03, rgb('#d8c9a0'));
  });
  iznikFrieze(f, 0, front, -hw * 0.9, hw * 0.9, ySp - 0.016, ySp - 0.002, 8);
  kerb(f, lot, m);
}

export function buildOttoKahvehaneTeaGarden(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#8e9a78'));
  const hw = m.w * 0.3, hd = m.d * 0.14, cv = -m.d * 0.27;
  const y1 = vol(f, m, 0, cv, hw, hd, 0.012, 0.17 * k, 2, PLASTER_SKY, GLASS, WARM_LIT, 6, { masonry: false, top: TIMBER_DARK });
  hipRoof(f, 0, cv, hw, hd, y1, 0.08 * k, TERRA, 0.05);
  const fp = cv + hd;
  for (const a of [0.2, 0.6]) win(f, 0, fp, a * hw - 0.04, a * hw + 0.04, 0.03, 0.03 + 0.07 * k, m.on, OFF * 2);
  detail(f, () => {
    door(f, fc(0, fp), -hw * 0.5, 0.012, 0.05, 0.07 * k, TIMBER_DARK, MARBLE);
    f.box(f.b.s, hw * 0.55, y1 + 0.02, cv - hd * 0.3, 0.03, 0.08, 0.03, IRON);
  });
  const pv = fp + 0.13, ph = 0.12;
  f.box(f.b.s, 0, ph, pv, hw * 1.7, 0.01, 0.22, TIMBER, { top: GREEN });
  detail(f, () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(f.b.s, sx * hw * 0.83, 0.012, pv + sz * 0.1, 0.014, ph - 0.012, 0.014, TIMBER_DARK);
    const tabs: Array<[number, number]> = [[-hw * 0.5, pv - 0.03], [0, pv - 0.03], [hw * 0.5, pv - 0.03], [-hw * 0.3, pv + 0.07], [hw * 0.3, pv + 0.07], [0, pv + 0.17]];
    tabs.forEach(([u, v], c) => {
      f.cyl(f.b.s, u, 0.012, v, 0.024, 0.026, MARBLE, 8);
      for (const s of [-1, 1]) f.cyl(f.b.s, u + s * 0.04, 0.012, v, 0.01, 0.016, TIMBER_DARK, 6);
      cone(f, u, 0.04, v, 0.022, 0.014, cols3[c % 3]);
    });
  });
  for (let i = 0; i < 6; i++) lantern(f, -hw * 0.8 + i * hw * 0.32, ph - 0.03, pv + 0.115, m.on);
  for (let i = 0; i < 4; i++) lantern(f, -hw * 0.75 + i * hw * 0.5, ph - 0.03, pv - 0.115, m.on);
  const tu = Math.min(lot.hu - 0.16, hw * 1.05), tv = lot.hv * 0.4;
  f.cyl(f.b.s, tu, 0.012, tv, 0.024, 0.14, TIMBER_DARK, 6);
  f.ellipsoid(f.b.s, tu, 0.2, tv, 0.15, 0.09, 0.15, GREEN_DARK, 8, 4);
  f.ellipsoid(f.b.s, tu - 0.08, 0.17, tv + 0.04, 0.09, 0.06, 0.09, GREEN, 8, 3);
  shadirvan(f, -hw * 0.55, pv + 0.14, 0.012, 0.042);
  cypressTree(f, -hw * 0.85, pv - 0.04, 0.012, 0.16);
  kerb(f, lot, m);
}
const cols3: readonly RGB[] = [IZNIK_RED, IZNIK, GOLD];

export function buildOttoBalatColourRow(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, PAVE);
  const hwT = m.w * 0.44, hd = m.d * 0.2, cv0 = -m.d * 0.1, n = 5;
  const cols = [PLASTER_RED, PLASTER_SKY, PLASTER_LEMON, PLASTER_MINT, PLASTER_ROSE, PLASTER_LILAC];
  const off = Math.floor(lot.r(3256) * cols.length);
  const nf = [3, 2, 3, 2, 3];
  const dv = [0, 0.035, -0.02, 0.03, 0];
  const wi = (hwT * 2) / n;
  for (let i = 0; i < n; i++) {
    const cu = -hwT + (i + 0.5) * wi, cv = cv0 + dv[i], hwi = wi / 2;
    const col = cols[(i + off) % cols.length];
    const hU = nf[i] * 0.085 * k;
    const y1 = vol(f, m, cu, cv, hwi, hd, 0.012, hU, nf[i], col, GLASS, WARM_LIT, 7 + i, { masonry: false, top: TIMBER_DARK });
    if (i % 2 === 0) gableRoof(f, cu, cv, hwi, hd, y1, 0.07 * k, i === 2 ? TERRA_DARK : TERRA, false, 0.02);
    else hipRoof(f, cu, cv, hwi, hd, y1, 0.06 * k, TERRA_LIGHT, 0.025);
    if (i % 2 === 1) {
      const fl = floors(0.012, hU, nf[i], false);
      cumba(f, 0, cv + hd, cu, wi * 0.6, fl[1].y - 0.01, fl[1].h + 0.02, 0.035, col, GLASS, m.on, TERRA_LIGHT);
    }
    if (!m.boarded) detail(f, () => door(f, fc(0, cv + hd), cu, 0.012, 0.035, 0.055, pick([IZNIK, IZNIK_RED, TIMBER_DARK], (i * 0.37) % 1), MARBLE));
  }
  detail(f, () => {
    for (let i = 0; i < 5; i++) wp(f, 0, cv0 + dv[3] + hd, hwT * 0.3 + i * 0.03, hwT * 0.3 + i * 0.03 + 0.02, 0.2 * k, 0.235 * k, TULIPS[i % 4], OFF * 6);
  });
  cypressTree(f, -hwT + 0.04, cv0 + hd + 0.11, 0.012, 0.13);
  kerb(f, lot, m);
}

export function buildOttoBosphorusYali(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#b2a688'));
  const hw = m.w * 0.42, hd = m.d * 0.17, cv = -m.d * 0.16;
  const wall = rgb('#b9503f');
  const y1 = vol(f, m, 0, cv, hw, hd, 0.012, 0.22 * k, 2, wall, GLASS, WARM_LIT, 12, { masonry: false, top: TIMBER_DARK });
  const yr = hipRoof(f, 0, cv, hw, hd, y1, 0.09 * k, TERRA_LIGHT, 0.09);
  detail(f, () => f.box(f.b.s, 0, yr - 0.008, cv, hw * 2 - hd * 2 + 0.06, 0.014, 0.022, TERRA_DARK));
  const fp = cv + hd;
  cumba(f, 0, fp, 0, hw * 0.5, 0.012 + 0.09 * k, 0.12 * k, 0.05, wall, GLASS, m.on, MARBLE);
  for (const s of [-1, 1]) cumba(f, 0, fp, s * hw * 0.68, hw * 0.2, 0.012 + 0.09 * k, 0.1 * k, 0.035, wall, GLASS, m.on, MARBLE);
  for (const a of [-0.85, -0.3, 0.3, 0.85]) archWin(f, 0, fp, a * hw, 0.05, 0.02, 0.05 * k, m.on);
  detail(f, () => {
    wp(f, 0, fp, -hw, hw, 0.012 + 0.088 * k, 0.012 + 0.098 * k, MARBLE, OFF * 2);
    f.box(f.b.s, hw * 0.6, y1 + 0.02, cv - hd * 0.3, 0.035, 0.07, 0.03, MARBLE);
  });
  const w0 = fp + 0.09;
  if (w0 < lot.hv - 0.06) {
    f.flat(f.b.s, -lot.hu + 0.03, w0, lot.hu - 0.03, lot.hv - 0.03, 0.014, WATER);
    f.box(f.b.s, 0, 0.016, fp + 0.075, 0.1, 0.012, 0.13, TIMBER, { top: TIMBER_DARK });
    waterStairs(f, -hw * 0.45, w0 - 0.012, 0.11, 0.028);
    f.ellipsoid(f.b.s, hw * 0.55, 0.026, w0 + 0.1, 0.02, 0.012, 0.085, TIMBER_DARK, 8, 4);
    f.box(f.b.s, hw * 0.55, 0.036, w0 + 0.1, 0.03, 0.01, 0.05, IZNIK_RED);
  }
  iznikFrieze(f, 0, fp, -hw * 0.85, hw * 0.85, y1 - 0.022, y1 - 0.008, 7);
  cypressTree(f, -hw * 0.88, fp + 0.04, 0.012, 0.16);
  if (!m.boarded) {
    lamp(f, 0.06, 0.016, fp + 0.14, m.on, 0.09);
    lamp(f, -0.06, 0.016, fp + 0.14, m.on, 0.09);
    for (const a of [-0.8, -0.4, 0.4, 0.8]) lantern(f, a * hw, 0.13 * k, fp + 0.02, m.on);
  }
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (11)

/** Half-round oriel bay with glazed panes, centred on a wall plane. */
function roundBay(f: Frame, u: number, v: number, r: number, y0: number, h: number, rows: number, wall: RGB, on: boolean, cap: RGB): void {
  f.cyl(f.b.s, u, y0, v, r, h, wall, 12);
  const gc = dayGlassTint(GLASS, WARM_LIT, on, 0.15);
  const rr = r + OFF;
  const rh = h / rows;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < 3; i++) {
      const a0 = Math.PI * (0.2 + 0.2 * i), a1 = a0 + Math.PI * 0.17;
      const ya = y0 + j * rh + rh * 0.3, yb = y0 + j * rh + rh * 0.8;
      const P = (a: number, y: number): V3 => [u + Math.cos(a) * rr, y, v + Math.sin(a) * rr];
      f.quad(f.b.g, P(a1, ya), P(a0, ya), P(a0, yb), P(a1, yb), gc, on ? 0.5 : 0);
    }
  }
  f.cyl(f.b.s, u, y0 + h, v, r * 1.12, 0.045, cap, 12, 0.003);
}

export function buildOttoPeraArtNouveauFlats(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#a29c8e'));
  const hw = m.w * 0.36, hd = m.d * 0.3, cv = -m.d * 0.04;
  const wall = pick([PLASTER_OCHRE, PLASTER_LEMON, PLASTER_SKY], lot.r(3258));
  const gH = 0.07 * k, g = 0.012 + gH;
  f.box(f.b.s, 0, 0.012, cv, hw * 2, gH, hd * 2, m.wc(STONE), { top: STONE_DARK });
  shops(f, cv + hd, -hw * 0.9, hw * 0.9, 0.02, gH - 0.03, 3, m.on, m.seed);
  const hU = 0.34 * k;
  const y1 = vol(f, m, 0, cv, hw, hd, g + 0.002, hU, 4, wall, GLASS, WARM_LIT, 13, { top: STONE });
  for (const s of [-1, 1]) roundBay(f, s * hw * 0.58, cv + hd + 0.01, 0.075, g + 0.07 * k, 0.24 * k, 3, m.wc(wall), m.on, COPPER);
  detail(f, () => {
    balcony(f, fc(0, cv + hd), 0, hw * 0.4, g + 0.005, STONE, IRON, 0.03);
    f.box(f.b.s, 0, y1 - 0.012, cv, hw * 2 + 0.03, 0.014, hd * 2 + 0.03, STONE, { top: MARBLE });
  });
  emitLoft(f, f.b.s, rectRing(-hw, cv - hd, hw, cv + hd), rectRing(-hw * 0.78, cv - hd * 0.78, hw * 0.78, cv + hd * 0.78), y1 + 0.004, y1 + 0.004 + 0.075 * k, COPPER, shade(COPPER, 1.1), 0, true);
  f.barrelU(f.b.s, -hw * 0.28, hw * 0.28, cv + hd - 0.03, cv + hd + 0.012, y1 + 0.006, 0.075, STONE, 10, 0, MARBLE);
  iznikFrieze(f, 0, cv + hd, -hw * 0.9, hw * 0.9, y1 - 0.03, y1 - 0.014, 6);
  if (!m.boarded) detail(f, () => door(f, fc(0, cv + hd), 0, 0.012, 0.05, gH - 0.01, IRON, MARBLE, true));
  kerb(f, lot, m);
}

export function buildOttoKamondoNeoBaroque(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#9a9a92'));
  const hw = m.w * 0.4, hd = m.d * 0.26, cv = -m.d * 0.1;
  const gH = 0.08 * k, g = 0.012 + gH;
  f.box(f.b.s, 0, 0.012, cv, hw * 2, gH, hd * 2, m.wc(STONE), { top: STONE_DARK });
  const hU = 0.33 * k;
  const y1 = vol(f, m, 0, cv, hw, hd, g + 0.002, hU, 4, rgb('#c9d3cf'), GLASS, WARM_LIT, 14, { top: STONE });
  const pw = hw * 0.34;
  f.box(f.b.s, 0, g + 0.002, cv + hd + 0.02, pw * 2, hU, 0.04, m.wc(MARBLE), { top: STONE });
  f.barrelU(f.b.s, -pw, pw, cv + hd - 0.0, cv + hd + 0.04, y1, 0.05, STONE, 8, 0, MARBLE);
  const fl = floors(g + 0.002, hU, 4, true);
  detail(f, () => {
    balcony(f, fc(0, cv + hd + 0.04), 0, pw * 1.6, fl[1].y - 0.005, STONE, IRON, 0.03);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        f.box(f.b.s, s * (pw + 0.02 + t * hw * 0.5), 0.012, cv + hd + 0.06 + Math.sin(t * Math.PI * 0.5) * 0.09, 0.05, 0.012 + (1 - t) * gH * 0.9, 0.05, STONE, { top: MARBLE });
      }
    }
  });
  emitLoft(f, f.b.s, rectRing(-hw, cv - hd, hw, cv + hd), rectRing(-hw * 0.8, cv - hd * 0.8, hw * 0.8, cv + hd * 0.8), y1 + 0.004, y1 + 0.004 + 0.1 * k, SLATE, shade(SLATE, 1.1), 0, true);
  detail(f, () => {
    for (const a of [-0.65, -0.3, 0.3, 0.65]) dormer(f, fc(0, cv + hd * 0.99), a * hw, y1 + 0.012, 0.05, 0.04, STONE, SLATE, 0.03);
  });
  const sx = -hw * 0.62, sz = cv - hd * 0.4;
  f.box(f.b.s, sx, y1 + 0.1 * k, sz, 0.12, 0.07, 0.12, m.wc(MARBLE), { top: STONE });
  f.hip(f.b.s, sx, y1 + 0.1 * k + 0.07, sz, 0.15, 0.15, 0.07, COPPER);
  if (!m.boarded) lamp(f, hw * 0.9, 0.012, cv + hd + 0.08, m.on, 0.1);
  kerb(f, lot, m);
}

export function buildOttoCihangirCumbaFlats(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#a39c8c'));
  const hw = m.w * 0.33, hd = m.d * 0.29, cv = -m.d * 0.05;
  const wall = pick([PLASTER_MINT, PLASTER_LEMON, PLASTER_ROSE, PLASTER_SKY], lot.r(3260));
  const hU = 0.46 * k;
  const y0 = vol(f, m, 0, cv, hw, hd, 0.012, hU, 5, wall, GLASS, WARM_LIT, 15, { top: STONE });
  const fl = floors(0.012, hU, 5, true);
  for (let i = 1; i < fl.length; i++) {
    if (i % 2 === 1) cumba(f, 0, cv + hd, -hw * 0.4, 0.17, fl[i].y - 0.01, fl[i].h + 0.02, 0.06, TIMBER, GLASS, m.on, TERRA_LIGHT);
    else cumba(f, 1, hw, cv + hd * 0.2, 0.15, fl[i].y - 0.01, fl[i].h + 0.02, 0.06, TIMBER, GLASS, m.on, TERRA_LIGHT);
  }
  f.box(f.b.s, 0, y0 - 0.002, cv, hw * 2 + 0.07, 0.022, hd * 2 + 0.07, TIMBER_DARK, { top: TERRA_DARK });
  const y1 = y0 + 0.02;
  roofDeck(f, 0, cv, hw + 0.03, hd + 0.03, y1, TERRA_DARK, false);
  detail(f, () => {
    f.cyl(f.b.s, -hw * 0.45, y1 + 0.002, cv - hd * 0.4, 0.05, 0.07, rgb('#8c96a2'), 8);
    f.box(f.b.s, hw * 0.4, y1 + 0.002, cv - hd * 0.1, 0.1, 0.06, 0.09, PLASTER, { top: TERRA_DARK });
    f.hip(f.b.s, hw * 0.4, y1 + 0.062, cv - hd * 0.1, 0.12, 0.11, 0.035, TERRA);
    cone(f, hw * 0.55, y1 + 0.002, cv + hd * 0.45, 0.03, 0.015, IRON);
    balcony(f, fc(0, cv + hd), hw * 0.45, 0.14, fl[2].y - 0.005, STONE, IRON, 0.03);
    for (let i = 0; i < 4; i++) wp(f, 0, cv + hd, -hw * 0.9 + i * 0.03, -hw * 0.9 + i * 0.03 + 0.02, fl[3].y + 0.01, fl[3].y + 0.04, TULIPS[i], OFF * 7);
  });
  shops(f, cv + hd, -hw * 0.9, hw * 0.1, 0.02, 0.05, 2, m.on, m.seed);
  iznikFrieze(f, 0, cv + hd, -hw * 0.9, hw * 0.9, y0 - 0.018, y0 - 0.004, 6);
  kerb(f, lot, m);
}

export function buildOttoIzmirLevantineBlock(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, PAVE);
  const hw = m.w * 0.42, hd = m.d * 0.38, cv = 0;
  const wd = hw * 0.3, hBack = hd * 0.38;
  const hU = 0.4 * k;
  const stone = HONEY;
  const yB = vol(f, m, 0, cv - hd + hBack, hw, hBack, 0.012, hU, 4, stone, GLASS, WARM_LIT, 16, { top: HONEY_DARK });
  const sideZ = hd - hBack * 2;
  for (const s of [-1, 1]) {
    vol(f, m, s * (hw - wd), cv - hd + hBack * 2 + sideZ / 2, wd, sideZ / 2, 0.012, hU, 4, stone, GLASS, WARM_LIT, 17 + (s > 0 ? 1 : 0), { top: HONEY_DARK });
    hipRoof(f, s * (hw - wd), cv - hd + hBack * 2 + sideZ / 2, wd, sideZ / 2, 0.012 + hU * 1.0 + 0.02, 0.07 * k, TERRA, 0.02);
  }
  hipRoof(f, 0, cv - hd + hBack, hw, hBack, yB, 0.07 * k, TERRA, 0.025);
  detail(f, () => {
    const fp = cv + hd;
    for (const s of [-1, 1]) {
      const a = s * (hw - wd);
      for (let i = 0; i < 3; i++) wp(f, 0, fp, a - wd * 0.7 + i * wd * 0.7, a - wd * 0.7 + i * wd * 0.7 + 0.03, 0.02, 0.07 * k, IZNIK_TURQ, OFF);
      balcony(f, fc(0, fp), a, wd * 1.2, 0.012 + 0.16 * k, STONE, IRON, 0.03);
    }
    f.box(f.b.s, 0, 0.012, cv + 0.1, 0.02, 0.07, 0.02, TIMBER_DARK);
  });
  bush(f, 0, 0.012, cv + hd * 0.2, 0.07, GREEN, 0.08);
  shadirvan(f, hw * 0.3, cv + hd * 0.1, 0.012, 0.044);
  cypressTree(f, -hw * 0.3, cv + hd * 0.1, 0.012, 0.17);
  iznikFrieze(f, 0, cv - hd + hBack * 2, -hw * 0.35, hw * 0.35, yB - 0.024, yB - 0.008, 5);
  kerb(f, lot, m);
}

export function buildOttoOrtakoyTownhouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#cdbf9f'));
  const hw = m.w * 0.2, hd = m.d * 0.22, cv = -m.d * 0.2, cu = -m.w * 0.2;
  const wall = pick([PLASTER_ROSE, PLASTER_LEMON, PLASTER_SKY], lot.r(3262));
  const hU = 0.44 * k;
  const y1 = vol(f, m, cu, cv, hw, hd, 0.012, hU, 4, wall, GLASS, WARM_LIT, 19, { top: STONE });
  const fp = cv + hd;
  f.box(f.b.s, cu, y1 + 0.002, cv, hw * 2 + 0.03, 0.03, hd * 2 + 0.03, STONE, { top: MARBLE });
  f.barrelU(f.b.s, cu - hw * 0.5, cu + hw * 0.5, fp - 0.02, fp + 0.01, y1 + 0.032, 0.06, MARBLE, 8, 0, STONE);
  roundBay(f, cu - hw * 0.55, cv + hd, 0.05, 0.012 + 0.1 * k, 0.28 * k, 3, m.wc(wall), m.on, TERRA);
  const y2 = vol(f, m, cu + hw * 2.0, cv, hw * 0.8, hd * 0.9, 0.012, 0.3 * k, 3, PLASTER, GLASS, WARM_LIT, 20, { top: STONE });
  hipRoof(f, cu + hw * 2.0, cv, hw * 0.8, hd * 0.9, y2, 0.06 * k, TERRA, 0.025);
  cumba(f, 0, cv + hd * 0.9, cu + hw * 2.0, hw * 0.9, 0.012 + 0.15 * k, 0.11 * k, 0.038, PLASTER, GLASS, m.on, TERRA_LIGHT);
  shops(f, fp, cu - hw * 0.9, cu + hw * 0.9, 0.02, 0.05, 2, m.on, m.seed);
  const w0 = fp + 0.12;
  if (w0 < lot.hv - 0.06) {
    f.flat(f.b.s, -lot.hu + 0.03, w0, lot.hu - 0.03, lot.hv - 0.03, 0.014, WATER);
    waterStairs(f, cu + hw * 1.9, w0 - 0.012, 0.09, 0.026);
    detail(f, () => {
      f.box(f.b.s, cu, 0.016, fp + 0.07, hw * 1.8, 0.012, 0.1, TIMBER, { top: TIMBER_DARK });
      for (const a of [-0.5, 0.5]) {
        f.box(f.b.s, cu + a * hw, 0.028, fp + 0.07, 0.008, 0.05, 0.008, IRON);
        f.cyl(f.b.s, cu + a * hw, 0.078, fp + 0.07, 0.04, 0.008, a < 0 ? IZNIK_RED : IZNIK, 8, 0.002);
      }
    });
  }
  if (!m.boarded) lamp(f, cu + hw * 0.9, 0.016, fp + 0.1, m.on, 0.1);
  kerb(f, lot, m);
}

export function buildOttoBursaKonakVilla(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#b8c2a0'));
  const hw = m.w * 0.4, hd = m.d * 0.12, cvB = -m.d * 0.3;
  const sw = m.w * 0.1, sd = m.d * 0.24, cuS = -hw + sw, cvS = cvB + hd + sd;
  const gH = 0.09 * k, g = 0.012 + gH;
  for (const [cu, cv, w, d] of [[0, cvB, hw, hd], [cuS, cvS, sw, sd]] as const) {
    f.box(f.b.s, cu, 0.012, cv, w * 2, gH, d * 2, m.wc(STONE), { top: STONE_DARK });
  }
  const hU = 0.22 * k;
  const yA = vol(f, m, 0, cvB, hw + 0.03, hd + 0.03, g + 0.003, hU, 2, PLASTER, GLASS, WARM_LIT, 21, { masonry: false, top: TIMBER_DARK });
  const yS = vol(f, m, cuS, cvS, sw + 0.015, sd + 0.03, g + 0.003, hU - 0.01, 2, PLASTER_OCHRE, GLASS, WARM_LIT, 22, { masonry: false, top: TIMBER_DARK });
  timberFrame(f, 0, cvB, hw + 0.03, hd + 0.03, g + 0.003, yA - 0.01);
  hipRoof(f, 0, cvB, hw + 0.03, hd + 0.03, yA, 0.1 * k, TERRA, 0.08);
  hipRoof(f, cuS, cvS + 0.0, sw + 0.015, sd + 0.03, yS, 0.1 * k, TERRA_DARK, 0.04);
  const fl = floors(g + 0.003, hU, 2, false);
  cumba(f, 0, cvB + hd + 0.03, hw * 0.3, 0.14, fl[1].y - 0.01, fl[1].h + 0.02, 0.04, TIMBER, GLASS, m.on, TERRA_LIGHT);
  cumba(f, 0, cvB + hd + 0.03, hw * 0.75, 0.12, fl[1].y - 0.01, fl[1].h + 0.02, 0.04, TIMBER, GLASS, m.on, TERRA_LIGHT);
  const cx = hw * 0.2, cz = cvS + sd * 0.2;
  shadirvan(f, cx, cz, 0.012, 0.052);
  iznikFrieze(f, 0, cvB + hd + 0.03, -hw * 0.75, hw * 0.1, g + 0.01, g + 0.03, 5);
  yardWall(f, -hw, hw, cvB + hd + 0.1, lot.hv - 0.05, 0.05, STONE, 0.14);
  bush(f, hw * 0.65, 0.012, cvS + sd * 0.5, 0.06, GREEN, 0.06);
  cypressTree(f, hw * 0.9, cvS + sd * 0.7, 0.012, 0.18);
  cypressTree(f, -hw * 0.35, cvS + sd * 0.8, 0.012, 0.15);
  if (!m.boarded) lamp(f, 0.08, 0.012, lot.hv - 0.06, m.on, 0.1);
}

export function buildOttoSpiceBazaarLHall(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, PAVE);
  const hw = m.w * 0.42, wd = m.w * 0.14, hdB = m.d * 0.15;
  const cvB = -m.d * 0.3, cuR = hw - wd, hdR = m.d * 0.4, cvR = m.d * 0.0 + 0.0;
  const hU = 0.27 * k;
  const yA = vol(f, m, 0, cvB, hw, hdB, 0.012, hU, 2, PLASTER_OCHRE, GLASS, AMBER_LIT, 23, { top: STONE });
  const rLen = m.d * 0.5;
  void hdR;
  const cvR2 = cvB + hdB + rLen / 2;
  const yR = vol(f, m, cuR, cvR2, wd, rLen / 2, 0.012, hU, 2, PLASTER_ROSE, GLASS, AMBER_LIT, 24, { top: STONE });
  void cvR;
  const nA = 3, nR = 2;
  for (let i = 0; i < nA; i++) domeAt(f, -hw + (hw * 2 * (i + 0.5)) / nA * 0.88, cvB, yA + 0.002, hdB * 0.8, 0.02, PLASTER, LEAD, 12);
  for (let i = 0; i < nR; i++) domeAt(f, cuR, cvB + hdB + rLen * ((i + 0.5) / nR), yR + 0.002, wd * 0.78, 0.02, PLASTER, LEAD, 12);
  const gu = cuR - wd * 0.0;
  const fpR = cuR + wd;
  const fpA = cvB + hdB;
  detail(f, () => {
    iznik(f, 0, fpA, gu - 0.06, gu + 0.06, 0.1 * k, 0.2 * k);
    for (let y = 0.05; y < 0.24 * k; y += 0.06) {
      wp(f, 1, fpR, cvB + hdB + 0.03, cvB + hdB + rLen - 0.03, y, y + 0.014, STONE, OFF * 2);
    }
    for (let i = 0; i < 4; i++) f.box(f.b.s, hw - wd * 2.2 - i * 0.05, 0.012, fpA + 0.06, 0.035, 0.03, 0.035, rgb('#d8c9a0'));
  });
  for (let i = 0; i < 3; i++) cone(f, -hw * 0.7 + i * 0.07, 0.012, fpA + 0.08, 0.02, 0.03, SPICES[(i + m.seed) % 6]);
  shops(f, fpA, -hw * 0.9, cuR - wd * 1.1, 0.02, 0.06, 3, m.on, m.seed);
  iznikFrieze(f, 0, fpA, -hw * 0.9, cuR - wd * 1.1, yA - 0.026, yA - 0.01, 6);
  cypressTree(f, -hw * 0.92, fpA + 0.1, 0.012, 0.16);
  lantern(f, fpR + 0.02, 0.1, cvB + hdB + 0.1, m.on);
  kerb(f, lot, m);
}

export function buildOttoBeyogluMeyhane(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#9d9788'));
  const hw = m.w * 0.3, hd = m.d * 0.3, cv = -m.d * 0.08;
  const gH = 0.07 * k, g = 0.012 + gH;
  f.box(f.b.s, 0, 0.012, cv, hw * 2, gH, hd * 2, m.wc(rgb('#8a5a44')), { top: STONE_DARK });
  const fp = cv + hd;
  win(f, 0, fp, -hw * 0.9, hw * 0.5, 0.025, gH - 0.01, m.on);
  awningStripes(f, fc(0, fp), -hw * 0.95, hw * 0.95, gH + 0.005, IZNIK_RED, MARBLE, 8, 0.07);
  const hU = 0.32 * k, uw = hw + 0.03, ud = hd + 0.03;
  const y1 = vol(f, m, 0, cv, uw, ud, g + 0.003, hU, 3, PLASTER_LILAC, GLASS, WARM_LIT, 25, { masonry: false, top: TIMBER_DARK });
  const fl = floors(g + 0.003, hU, 3, false);
  cumba(f, 0, cv + ud, hw * 0.35, 0.14, fl[1].y - 0.01, fl[1].h + 0.02, 0.04, TIMBER, GLASS, m.on, TERRA_LIGHT);
  cumba(f, 1, uw, cv, 0.14, fl[2].y - 0.01, fl[2].h + 0.02, 0.04, TIMBER, GLASS, m.on, TERRA_LIGHT);
  gableRoof(f, 0, cv, uw, ud, y1, 0.07 * k, TERRA, false, 0.012);
  detail(f, () => {
    dormer(f, fc(1, uw + 0.012), -cv + ud * 0.45, y1 + 0.012, 0.05, 0.035, PLASTER, TERRA_DARK, 0.03);
    dormer(f, fc(1, uw + 0.012), -cv - ud * 0.45, y1 + 0.012, 0.05, 0.035, PLASTER, TERRA_DARK, 0.03);
    f.box(f.b.s, -uw * 0.5, y1 + 0.02, cv - ud * 0.5, 0.036, 0.1, 0.034, PLASTER_RED, { top: STONE });
    for (let i = 0; i < 4; i++) {
      const u = -hw * 0.7 + i * hw * 0.45, v = fp + 0.1 + (i % 2) * 0.07;
      f.cyl(f.b.s, u, 0.012, v, 0.026, 0.022, TIMBER, 8);
      for (const s of [-1, 1]) f.cyl(f.b.s, u + s * 0.04, 0.012, v, 0.01, 0.016, TIMBER_DARK, 6);
    }
    f.box(f.b.s, -hw - 0.02, y1 - 0.12, fp + 0.03, 0.012, 0.05, 0.05, rgb('#2fb0b6'));
  });
  if (m.on) detail(f, () => f.box(f.b.e, -hw - 0.02, y1 - 0.075, fp + 0.03, 0.014, 0.018, 0.052, rgb('#ff6a9a'), { e: 1.4 }));
  for (let i = 0; i < 5; i++) lantern(f, -hw + i * (hw * 0.5), gH + 0.03, fp + 0.075, m.on);
  kerb(f, lot, m);
}

export function buildOttoGrandBazaarHall(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, PAVE);
  const hw = m.w * 0.44, hd = m.d * 0.38, cv = -m.d * 0.04;
  const hU = 0.2 * k;
  const y1 = vol(f, m, 0, cv, hw, hd, 0.012, hU, 2, PLASTER_ROSE, GLASS, AMBER_LIT, 26, { top: STONE });
  const nu = 4, nv = 3;
  const cw = (hw * 2) / nu, cd = (hd * 2) / nv, r = Math.min(cw, cd) * 0.44;
  f.box(f.b.s, 0, y1, cv, hw * 2, 0.012, hd * 2, LEAD, { top: shade(LEAD, 0.9) });
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      domeAt(f, -hw + (i + 0.5) * cw, cv - hd + (j + 0.5) * cd, y1 + 0.012, r, 0.012, STONE, LEAD, 10);
    }
  }
  const fp = cv + hd;
  const gh = 0.34 * k;
  f.box(f.b.s, 0, 0.012, fp - 0.04, hw * 0.4, gh, 0.1, m.wc(PLASTER), { top: STONE });
  domeAt(f, 0, fp - 0.04, 0.012 + gh + 0.002, hw * 0.16, 0.03, PLASTER, LEAD, 12);
  detail(f, () => {
    iznik(f, 0, fp + 0.01, -hw * 0.14, hw * 0.14, gh * 0.55, gh * 0.9);
    for (let y = 0.04; y < hU; y += 0.05) {
      wp(f, 0, fp, -hw, -hw * 0.22, y, y + 0.012, STONE, OFF * 2);
      wp(f, 0, fp, hw * 0.22, hw, y, y + 0.012, STONE, OFF * 2);
    }
  });
  archWin(f, 0, fp + 0.01, 0, hw * 0.16, 0.02, 0.1 * k, m.on);
  iznikFrieze(f, 0, fp, -hw * 0.92, -hw * 0.24, y1 - 0.024, y1 - 0.008, 4);
  iznikFrieze(f, 0, fp, hw * 0.24, hw * 0.92, y1 - 0.024, y1 - 0.008, 4);
  lantern(f, -hw * 0.25, 0.14, fp + 0.04, m.on);
  lantern(f, hw * 0.25, 0.14, fp + 0.04, m.on);
  kerb(f, lot, m);
}

export function buildOttoPeraPassage(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, PAVE);
  const hw = m.w * 0.42, hd = m.d * 0.34, cv = -m.d * 0.05;
  const gH = 0.08 * k, g = 0.012 + gH;
  f.box(f.b.s, 0, 0.012, cv, hw * 2, gH, hd * 2, m.wc(STONE), { top: STONE_DARK });
  const hU = 0.36 * k;
  const y1 = vol(f, m, 0, cv, hw, hd, g + 0.002, hU, 4, PLASTER, GLASS, AMBER_LIT, 27, { top: STONE });
  const fp = cv + hd;
  shops(f, fp, -hw * 0.95, -hw * 0.28, 0.02, gH - 0.03, 2, m.on, m.seed);
  shops(f, fp, hw * 0.28, hw * 0.95, 0.02, gH - 0.03, 2, m.on, m.seed + 1);
  wp(f, 0, fp, -hw * 0.22, hw * 0.22, 0.012, g + 0.14 * k, STONE_DARK, OFF);
  win(f, 0, fp, -hw * 0.18, hw * 0.18, 0.02, g + 0.09 * k, m.on, OFF * 2);
  detail(f, () => {
    f.box(f.b.s, 0, g + 0.09 * k, fp + 0.02, hw * 0.5, 0.02, 0.04, STONE, { top: MARBLE });
    balcony(f, fc(0, fp), 0, hw * 0.5, g + 0.17 * k, STONE, IRON, 0.03);
  });
  const rw = hw * 0.2;
  f.barrelU(f.b.g, -hw * 0.8, hw * 0.8, cv - rw, cv + rw, y1 + 0.003, 0.07, dayGlassTint(GLASS, WARM_LIT, m.on, 0.15), 8, m.on ? 0.19 : 0, STONE);
  for (const s of [-1, 1]) {
    f.box(f.b.s, 0, y1 + 0.002, cv + s * (rw + 0.03), hw * 1.8, 0.04, 0.04, SLATE, { top: shade(SLATE, 1.1) });
  }
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      for (const s of [-1, 1]) f.box(f.b.s, -hw * 0.8 + i * hw * 0.4, y1 + 0.04, cv + s * (rw + 0.03), 0.04, 0.03, 0.03, STONE, { top: SLATE });
    }
  });
  iznikFrieze(f, 0, fp, -hw * 0.9, -hw * 0.25, y1 - 0.024, y1 - 0.008, 4);
  iznikFrieze(f, 0, fp, hw * 0.25, hw * 0.9, y1 - 0.024, y1 - 0.008, 4);
  kerb(f, lot, m);
}

export function buildOttoOttomanBank(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, PAVE);
  const hw = m.w * 0.44, hd = m.d * 0.32, cv = -m.d * 0.06;
  const gH = 0.1 * k, g = 0.012 + gH;
  f.box(f.b.s, 0, 0.012, cv, hw * 2, gH, hd * 2, m.wc(shade(STONE, 1.05)), { top: STONE_DARK });
  const hU = 0.3 * k;
  const y1 = vol(f, m, 0, cv, hw, hd, g + 0.002, hU, 2, PLASTER_OCHRE, GLASS, AMBER_LIT, 28, { top: STONE });
  const fp = cv + hd;
  f.box(f.b.s, 0, y1 + 0.002, cv, hw * 2 + 0.03, 0.02, hd * 2 + 0.03, MARBLE, { top: STONE });
  detail(f, () => {
    for (let i = 0; i <= 14; i++) f.box(f.b.s, -hw + (hw * 2 * i) / 14, y1 + 0.022, fp + 0.012, 0.012, 0.025, 0.012, MARBLE);
  });
  const nc = 4, pw = hw * 0.34, colH = hU + gH * 0.5;
  for (let i = 0; i < nc; i++) {
    const u = -pw + (i / (nc - 1)) * pw * 2;
    f.cyl(f.b.s, u, 0.012 + 0.01, fp + 0.045, 0.014, colH, m.wc(MARBLE), 8);
  }
  const ey = 0.012 + 0.01 + colH;
  f.box(f.b.s, 0, ey, fp + 0.03, pw * 2 + 0.06, 0.03, 0.09, MARBLE, { top: STONE });
  f.gable(f.b.s, 0, ey + 0.03, fp + 0.03, pw * 2 + 0.06, 0.09, 0.07, STONE, false, 0.004);
  detail(f, () => f.cyl(f.b.m, 0, ey + 0.045, fp + 0.0 + 0.077, 0.022, 0.006, GOLD, 10));
  for (let i = 0; i < 4; i++) f.box(f.b.s, 0, 0.012 + i * 0.0025, fp + 0.12 - i * 0.02, pw * 1.6, 0.0025, 0.02, STONE_DARK, { top: MARBLE });
  const dr = hw * 0.26;
  domeAt(f, 0, cv - hd * 0.3, y1 + 0.022, dr, 0.04, MARBLE, LEAD, 14);
  for (const s of [-1, 1]) archWin(f, 0, fp, s * hw * 0.7, 0.05, g + 0.03, 0.09 * k, m.on);
  detail(f, () => door(f, fc(0, fp + 0.06), 0, 0.012, 0.05, 0.09, IRON, GOLD));
  iznikFrieze(f, 0, fp, -hw * 0.92, -pw * 1.1, y1 - 0.026, y1 - 0.01, 4);
  iznikFrieze(f, 0, fp, pw * 1.1, hw * 0.92, y1 - 0.026, y1 - 0.01, 4);
  shadirvan(f, -hw * 0.65, fp + 0.14, 0.012, 0.04);
  cypressTree(f, hw * 0.72, fp + 0.14, 0.012, 0.16);
  if (!m.boarded) {
    detail(f, () => f.box(f.b.s, hw * 0.92, 0.012, fp + 0.1, 0.008, 0.2, 0.008, IRON));
    lamp(f, -hw * 0.9, 0.012, fp + 0.1, m.on, 0.1);
  }
  kerb(f, lot, m);
}

// ------------------------------------------------------------------ D3: SKYLINE (16)

/** Sloping glass roof wedge: high at the back (-v), low at the front. */
function wedgeRoof(f: Frame, bat: GeoBatch, x0: number, x1: number, z0: number, z1: number, y: number, h: number, col: RGB): void {
  f.quad(bat, [x0, y, z1], [x1, y, z1], [x1, y + h, z0], [x0, y + h, z0], col);
  f.quad(bat, [x1, y, z0], [x0, y, z0], [x0, y + h, z0], [x1, y + h, z0], shade(col, 0.85));
  f.tri(bat, [x0, y, z0], [x0, y, z1], [x0, y + h, z0], shade(col, 0.9));
  f.tri(bat, [x1, y, z1], [x1, y, z0], [x1, y + h, z0], shade(col, 0.9));
}
function beacon(f: Frame, m: LotMetrics, u: number, v: number, y: number): void {
  emitSpireBeacon(f, u, v, y, 0.014, 0.07, m.on, RED_BEACON);
}

export function buildOttoLeventTwinTowers(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const hw = m.w * 0.44, hd = m.d * 0.3;
  const yP = vol(f, m, 0, 0, hw, hd, 0.012, 0.2 * k, 2, STONE, GLASS_TEAL, WARM_LIT, 29, { top: MARBLE });
  const c = m.w * 0.22, tw = m.w * 0.15, td = m.d * 0.22;
  const yA = shaft(f, m, () => chRing(-c, 0, tw, td, 0.03), yP + 0.002, 1.45 * k, 10, GLASS_DEEP, GLASS_TEAL, COOL_LIT, 30, LEAD);
  const yB = shaft(f, m, () => chRing(c, 0, tw, td, 0.03), yP + 0.002, 1.2 * k, 9, GLASS_DEEP, GLASS, COOL_LIT, 31, LEAD);
  f.box(f.b.g, 0, yB - 0.28 * k, 0, c * 2 - tw * 2 + 0.06, 0.08, td * 0.8, dayGlassTint(GLASS, COOL_LIT, m.on, 0.14), { e: m.on ? 0.19 : 0 });
  mechPenthouse(f, -c, 0, tw * 0.65, td * 0.65, yA + 0.002, 0.07, IZNIK, COOL_LIT, m.on);
  beacon(f, m, -c, 0, yA + 0.072);
  emitLoft(f, f.b.s, rectRing(c - tw, -td, c + tw, td), rectRing(c - 0.02, -0.02, c + 0.02, 0.02), yB + 0.002, yB + 0.16, LEAD, IZNIK, 0, true);
  if (m.on) {
    emitLoft(f, f.b.e, chRing(-c, 0, tw * 1.01, td * 1.01, 0.03), chRing(-c, 0, tw * 1.01, td * 1.01, 0.03), yA - 0.04, yA - 0.015, IZNIK_TURQ, IZNIK_TURQ, 2.72, false);
    emitLoft(f, f.b.e, rectRing(c - tw * 1.01, -td * 1.01, c + tw * 1.01, td * 1.01), rectRing(c - tw * 1.01, -td * 1.01, c + tw * 1.01, td * 1.01), yB - 0.035, yB - 0.01, COOL_LIT, COOL_LIT, 2.7, false);
  }
  roofDeck(f, 0, 0, hw, hd, yP, MARBLE, false);
  plaza(f, lot, m);
}

export function buildOttoSkyGardenTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const hw = m.w * 0.26, hd = m.d * 0.26, sh = m.w * 0.1;
  let y = 0.012;
  const glass = [GLASS_TEAL, GLASS, GLASS_DEEP, GLASS_TEAL, GLASS];
  for (let i = 0; i < 5; i++) {
    const cu = i % 2 === 0 ? -sh : sh;
    y = shaft(f, m, () => rectRing(cu - hw, -hd, cu + hw, hd), y + (i ? 0.002 : 0), 0.27 * k, 3, i % 2 ? STONE : PLASTER, glass[i], COOL_LIT, 32 + i, MARBLE);
    if (i < 4) {
      const a0 = cu < 0 ? cu - hw : sh * 0 - cu + hw;
      const a1 = cu < 0 ? -cu - hw : cu + hw;
      const lo = Math.min(a0, a1) + 0.02, hi = Math.max(a0, a1) - 0.02;
      const yy = y + 0.004;
      f.flat(f.b.s, lo, -hd + 0.03, hi, hd - 0.03, yy, GREEN_BED);
      for (const [x, z, w, d] of [[(lo + hi) / 2, hd - 0.015, hi - lo, 0.03], [(lo + hi) / 2, -hd + 0.015, hi - lo, 0.03], [cu < 0 ? lo - 0.01 : hi + 0.01, 0, 0.02, hd * 2 - 0.06]] as const) {
        f.box(f.b.s, x, yy - 0.002, z, w, 0.034, d, MARBLE, { top: shade(MARBLE, 1.05) });
      }
      bush(f, (lo + hi) / 2, yy, 0, 0.04, GREEN, 0.03);
    }
  }
  roofDeck(f, y > 0 ? sh : 0, 0, hw, hd, y, MARBLE);
  mechPenthouse(f, sh, 0, hw * 0.45, hd * 0.45, y + 0.032, 0.055, LEAD, COOL_LIT, m.on);
  beacon(f, m, sh, 0, y + 0.087);
  plaza(f, lot, m);
}

export function buildOttoSkylandTwins(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const yP = vol(f, m, 0, m.d * 0.12, m.w * 0.42, m.d * 0.16, 0.012, 0.15 * k, 2, STONE, GLASS_TEAL, WARM_LIT, 37, { top: MARBLE });
  f.barrelV(f.b.g, -m.w * 0.12, m.w * 0.12, m.d * 0.06, m.d * 0.18, yP + 0.003, 0.05, dayGlassTint(GLASS, WARM_LIT, m.on, 0.14), 8, m.on ? 0.19 : 0, STONE);
  const c = m.w * 0.21, ru = m.w * 0.15, rv = m.d * 0.2;
  const wave = (cu: number, ph: number) => (t: number): Pt2[] => ellRing(cu, -m.d * 0.1, ru * (1 + 0.1 * Math.sin(t * 6 + ph)), rv * (1 - 0.08 * Math.sin(t * 6 + ph)));
  const yA = shaft(f, m, wave(-c, 0), yP + 0.002, 1.62 * k, 11, GLASS_DEEP, GLASS_TEAL, COOL_LIT, 38, LEAD);
  const yB = shaft(f, m, wave(c, 1.6), yP + 0.002, 1.4 * k, 10, GLASS_DEEP, GLASS, COOL_LIT, 39, LEAD);
  f.dome(f.b.g, -c, yA + 0.002, -m.d * 0.1, ru * 0.9, dayGlassTint(GLASS, COOL_LIT, m.on, 0.15), 12, 4, 0.8, m.on ? 0.19 : 0);
  if (m.on) {
    emitLoft(f, f.b.e, ellRing(-c, -m.d * 0.1, ru * 1.02, rv * 1.02, 14), ellRing(-c, -m.d * 0.1, ru * 1.02, rv * 1.02, 14), yA - 0.03, yA - 0.008, IZNIK_TURQ, IZNIK_TURQ, 2.74, false);
    emitLoft(f, f.b.e, ellRing(c, -m.d * 0.1, ru * 1.02, rv * 1.02, 14), ellRing(c, -m.d * 0.1, ru * 1.02, rv * 1.02, 14), yB - 0.03, yB - 0.008, WARM_LIT, WARM_LIT, 2.72, false);
  }
  beacon(f, m, -c, -m.d * 0.1, yA + 0.002 + ru * 0.72);
  f.dome(f.b.s, c, yB + 0.002, -m.d * 0.1, ru * 0.85, LEAD, 12, 4, 0.6);
  detail(f, () => {
    f.cyl(f.b.s, c, yB + 0.002 + ru * 0.52, -m.d * 0.1, ru * 0.35, 0.02, MARBLE, 10);
  });
  plaza(f, lot, m);
}

export function buildOttoDiamondCrownTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const hw = m.w * 0.2, hd = m.d * 0.2;
  const y1 = shaft(f, m, () => chRing(0, 0, hw, hd, 0.035), 0.012, 1.35 * k, 9, STONE, GLASS_DEEP, COOL_LIT, 40, MARBLE);
  const y2 = shaft(f, m, (t) => chRing(0, 0, hw * (1 + 0.3 * t), hd * (1 + 0.3 * t), 0.04), y1 + 0.002, 0.2 * k, 2, STONE, GLASS_TEAL, COOL_LIT, 41, MARBLE);
  emitLoft(f, f.b.m, chRing(0, 0, hw * 1.3, hd * 1.3, 0.04), chRing(0, 0, 0.02, 0.02, 0.005), y2 + 0.002, y2 + 0.34 * k, LEAD, MARBLE, 0, true);
  if (m.on) {
    emitLoft(f, f.b.e, chRing(0, 0, hw * 1.31, hd * 1.31, 0.04), chRing(0, 0, hw * 1.31, hd * 1.31, 0.04), y2 - 0.024, y2 - 0.002, COOL_LIT, COOL_LIT, 2.76, false);
  }
  detail(f, () => {
    const r0 = chRing(0, 0, hw * 1.31, hd * 1.31, 0.04);
    for (let i = 0; i < r0.length; i += 2) {
      emitStrut(f, f.b.m, [r0[i][0], y2 + 0.004, r0[i][1]], [0, y2 + 0.33 * k, 0], 0.0038, GOLD);
    }
    iznik(f, 0, hd, -hw * 0.5, hw * 0.5, 0.05, 0.14);
  });
  beacon(f, m, 0, 0, y2 + 0.34 * k);
  plaza(f, lot, m);
}

export function buildOttoIznikFinSlab(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const hw = m.w * 0.4, hd = m.d * 0.13, cv = -m.d * 0.04;
  const y1 = vol(f, m, 0, cv, hw, hd, 0.012, 1.05 * k, 8, STONE, GLASS_TEAL, COOL_LIT, 42, { office: true, masonry: false, top: MARBLE });
  const fu = hw - 0.05;
  f.box(f.b.s, fu, 0.012, cv, 0.08, 1.3 * k, hd * 2 + 0.05, m.wc(IZNIK), { top: IZNIK_TURQ });
  detail(f, () => {
    const { bandH } = curtainBands(1.05 * k, 8, true);
    for (let b = 1; b < 8; b += 2) f.box(f.b.s, -0.04, 0.012 + b * bandH, cv + hd + 0.02, hw * 1.7, 0.012, 0.04, MARBLE);
    iznik(f, 0, cv + hd + 0.025, fu - 0.03, fu + 0.03, 0.5 * k, 0.9 * k);
  });
  roofDeck(f, -0.1, cv, hw - 0.1, hd, y1, MARBLE);
  mechPenthouse(f, -0.1, cv, (hw - 0.1) * 0.55, hd * 0.55, y1 + 0.032, 0.05, SLATE, IZNIK_TURQ, m.on);
  if (m.on) {
    f.box(f.b.e, fu, 0.012 + 1.3 * k - 0.02, cv + hd + 0.028, 0.06, 0.04, 0.006, IZNIK_TURQ, { e: 2.74 });
  }
  beacon(f, m, fu, cv, 0.012 + 1.3 * k);
  plaza(f, lot, m);
}

export function buildOttoFacetedWedgeTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const hw = m.w * 0.22, hd = m.d * 0.22;
  const yS = shaft(f, m, () => rectRing(-hw * 1.35, -hd * 1.35, hw * 1.35, hd * 1.35), 0.012, 0.2 * k, 2, STONE, GLASS_TEAL, COOL_LIT, 43, MARBLE);
  const y1 = shaft(f, m, (t) => chRing(0, 0, hw * (1 - 0.18 * t), hd * (1 - 0.18 * t), 0.03), yS + 0.002, 1.55 * k, 11, GLASS_DEEP, GLASS, COOL_LIT, 44, LEAD);
  const e = hw * 0.82;
  wedgeRoof(f, f.b.m, -e, e, -hd * 0.82, hd * 0.82, y1 + 0.002, 0.26 * k, rgb('#b6c4d2'));
  if (m.on) {
    emitLoft(f, f.b.e, chRing(0, 0, hw * 0.84, hd * 0.84, 0.03), chRing(0, 0, hw * 0.84, hd * 0.84, 0.03), y1 - 0.026, y1 - 0.004, COOL_LIT, COOL_LIT, 2.72, false);
  }
  detail(f, () => {
    f.box(f.b.s, 0, y1 + 0.004, -hd * 0.4, e * 1.1, 0.055, hd * 0.45, SLATE, { top: MARBLE });
    iznikFrieze(f, 0, hd * 1.35, -hw * 0.9, hw * 0.9, 0.012 + 0.18 * k, 0.012 + 0.2 * k, 5);
  });
  beacon(f, m, 0, -hd * 0.78, y1 + 0.002 + 0.26 * k);
  plaza(f, lot, m);
}

export function buildOttoWideEaveSetbackTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  let y = 0.012;
  const sc = [1, 0.78, 0.58], hs = [0.6, 0.5, 0.4], walls = [PLASTER_OCHRE, PLASTER, PLASTER_ROSE];
  for (let i = 0; i < 3; i++) {
    const hw = m.w * 0.24 * sc[i], hd = m.d * 0.24 * sc[i];
    y = shaft(f, m, () => rectRing(-hw, -hd, hw, hd), y + (i ? 0.002 : 0), hs[i] * k, i === 0 ? 5 : 4, walls[i], GLASS, WARM_LIT, 45 + i, STONE, false);
    f.box(f.b.s, 0, y + 0.002, 0, (hw + 0.05) * 2, 0.02, (hd + 0.05) * 2, TERRA, { top: TERRA_LIGHT });
    y += 0.022;
  }
  const hw = m.w * 0.24 * sc[2], hd = m.d * 0.24 * sc[2];
  const yr = hipRoof(f, 0, 0, hw, hd, y, 0.12 * k, TERRA, 0.025);
  f.cyl(f.b.m, 0, yr - 0.004, 0, 0.012, 0.12, GOLD, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yr + 0.116, 0.01, 0.05, m.on, RED_BEACON);
  detail(f, () => {
    iznik(f, 0, m.d * 0.24 + 0.002, -0.07, 0.07, 0.06, 0.15);
    for (const s of [-1, 1]) emitStrut(f, f.b.s, [s * hw * 0.7, y - 0.03, hd + 0.002], [s * hw * 0.7, y - 0.004, hd + 0.045], 0.004, TIMBER_DARK);
    if (m.on) f.box(f.b.e, 0, y - 0.03, hd + 0.048, hw * 1.4, 0.008, 0.006, WARM_LIT, { e: 2.7 });
  });
  plaza(f, lot, m);
}

export function buildOttoSpiralDomeTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#a9a597'));
  const r = Math.min(m.w, m.d) * 0.2;
  const oct = (rr: number): Pt2[] => regularRing(8, rr, rr, Math.PI / 8);
  const yb = shaft(f, m, () => oct(r * 1.35), 0.012, 0.2 * k, 2, STONE, GLASS_TEAL, COOL_LIT, 48, MARBLE);
  const y1 = shaft(f, m, () => oct(r), yb + 0.002, 1.1 * k, 9, PLASTER_OCHRE, GLASS, COOL_LIT, 49, MARBLE);
  detail(f, () => {
    for (let i = 0; i < 24; i++) {
      const a = i * 0.62 + Math.PI / 8, y = yb + 0.03 + i * 0.045 * k;
      const rr = r * 0.93 + 0.012;
      f.box(f.b.s, Math.cos(a) * rr, y, Math.sin(a) * rr, 0.045, 0.045, 0.045, i % 2 ? IZNIK : IZNIK_TURQ);
    }
  });
  f.box(f.b.s, 0, y1 + 0.002, 0, r * 2.2, 0.02, r * 2.2, TERRA, { top: TERRA_LIGHT });
  f.cyl(f.b.s, 0, y1 + 0.022, 0, r * 0.9, 0.05, STONE, 8);
  f.dome(f.b.s, 0, y1 + 0.072, 0, r * 0.95, LEAD, 8, 3, 0.95);
  f.cyl(f.b.m, 0, y1 + 0.072 + r * 0.9, 0, 0.007, 0.07, GOLD, 5, 0.002);
  if (m.on) emitLoft(f, f.b.e, oct(r * 1.02), oct(r * 1.02), y1 - 0.02, y1, IZNIK_TURQ, IZNIK_TURQ, 2.72, false);
  detail(f, () => {
    f.dome(f.b.m, 0, y1 + 0.088 + r * 0.9, 0, 0.011, GOLD, 6, 2, 1.0);
    f.box(f.b.m, 0, y1 + 0.132 + r * 0.9, 0, 0.018, 0.005, 0.005, GOLD);
  });
  plaza(f, lot, m);
}

export function buildOttoPortalPylonTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const c = m.w * 0.27, lw = m.w * 0.09, ld = m.d * 0.15;
  const h = 1.85 * k;
  let top = 0;
  for (const s of [-1, 1]) {
    top = shaft(f, m, (t) => chRing(s * c, 0, lw * (1 - 0.25 * t), ld * (1 - 0.2 * t), 0.02), 0.012, h, 11, STONE, GLASS_DEEP, COOL_LIT, s > 0 ? 49 : 50, SLATE);
    if (m.on) emitLoft(f, f.b.e, chRing(s * c, 0, lw * 0.77, ld * 0.82, 0.02), chRing(s * c, 0, lw * 0.77, ld * 0.82, 0.02), top - 0.03, top - 0.008, COOL_LIT, COOL_LIT, 2.75, false);
    beacon(f, m, s * c, 0, top);
  }
  for (const fr of [0.42, 0.7, 0.95]) {
    f.box(f.b.m, 0, 0.012 + h * fr, 0, c * 2, 0.05, ld * 1.2, rgb('#b6c4d2'), { top: MARBLE });
  }
  const sag = 0.45 * k, yc = top - 0.03;
  for (const z of [-ld * 0.5, ld * 0.5]) {
    let prev: V3 = [-c, yc, z];
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      const nx: V3 = [-c + c * 2 * t, yc - sag * (1 - (2 * t - 1) ** 2), z];
      emitStrut(f, f.b.m, prev, nx, 0.004, rgb('#c9d3dc'));
      prev = nx;
    }
  }
  for (const s of [-1, 1]) emitStrut(f, f.b.m, [s * c, yc - 0.1, 0], [s * m.w * 0.44, 0.1, 0], 0.004, rgb('#c9d3dc'));
  plaza(f, lot, m);
}

export function buildOttoGalataStoneTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, PAVE);
  const r = m.rSafe * 0.55;
  const yb = vol(f, m, 0, 0, r * 1.5, r * 1.5, 0.012, 0.16 * k, 2, STONE, GLASS, AMBER_LIT, 51, { top: STONE_DARK });
  const y1 = emitCurtainRingStack(f, () => regularRing(16, r, r), yb + 0.002, 0.62 * k, 5, m.wc(HONEY), GLASS, AMBER_LIT, m.on, m.seed + 52, STONE, false, true);
  f.cyl(f.b.s, 0, y1 + 0.002, 0, r * 1.2, 0.03, STONE_DARK, 16);
  detail(f, () => {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      f.box(f.b.s, Math.cos(a) * r * 1.16, y1 + 0.032, Math.sin(a) * r * 1.16, 0.014, 0.025, 0.014, IRON);
    }
  });
  const y2 = emitCurtainRingStack(f, () => regularRing(16, r * 0.86, r * 0.86), y1 + 0.034, 0.26 * k, 3, m.wc(HONEY), GLASS, AMBER_LIT, m.on, m.seed + 53, STONE, false, true);
  emitLoft(f, f.b.s, regularRing(16, r * 0.95, r * 0.95), regularRing(16, 0.015, 0.015), y2 + 0.002, y2 + 0.3 * k, LEAD, shade(LEAD, 1.1), 0, true);
  detail(f, () => {
    f.dome(f.b.m, 0, y2 + 0.27 * k, 0, 0.013, GOLD, 6, 2, 1.0);
    if (m.on) f.cyl(f.b.e, 0, y1 + 0.004, 0, r * 1.18, 0.012, WARM_LIT, 12, r * 1.18, WARM_LIT, 2.7);
  });
  beacon(f, m, 0, 0, y2 + 0.3 * k);
  cypressTree(f, -r * 1.4, r * 1.3, 0.012, 0.16);
  plaza(f, lot, m);
}

export function buildOttoSteppedTerraceResidence(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const hw = m.w * 0.36, hd = m.d * 0.4, n = 5, ds = (hd * 2) / n;
  const hs = [0.4, 0.6, 0.82, 1.04, 1.26];
  const cols = [PLASTER_ROSE, PLASTER_LEMON, PLASTER, PLASTER_MINT, PLASTER_SKY];
  for (let i = 0; i < n; i++) {
    const v1 = hd - i * ds, v0 = v1 - ds, cv = (v0 + v1) / 2;
    const h = hs[i] * k;
    const y = vol(f, m, 0, cv, hw, ds / 2, 0.012, h, Math.max(2, Math.round(h / 0.1)), cols[i], GLASS, WARM_LIT, 54 + i, { top: STONE });
    if (i === n - 1) roofDeck(f, 0, cv, hw, ds / 2, y, MARBLE);
    if (i < n - 1) {
      const nx = hs[i + 1] * k;
      void nx;
      f.box(f.b.s, 0, y + 0.002, v1 - 0.012, hw * 2 - 0.02, 0.026, 0.024, MARBLE, { top: shade(MARBLE, 1.05) });
      detail(f, () => {
        for (let j = 0; j < 5; j++) bush(f, -hw * 0.8 + j * hw * 0.4, y + 0.002, cv, 0.025, GREEN, 0.0);
      });
    }
  }
  beacon(f, m, hw * 0.6, -hd + ds / 2, 0.012 + hs[4] * k + 0.032);
  cypressTree(f, -hw * 0.78, hd + 0.07, 0.012, 0.14);
  if (m.on) {
    for (let i = 0; i < n - 1; i++) {
      const v1 = hd - i * ds;
      f.box(f.b.e, 0, 0.012 + hs[i] * k + 0.014, v1 - 0.012, hw * 1.6, 0.006, 0.006, WARM_LIT, { e: 2.68 });
    }
  }
  plaza(f, lot, m);
}

export function buildOttoPodiumBalconyTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const pw = m.w * 0.42, pd = m.d * 0.3;
  const yP = vol(f, m, 0, 0, pw, pd, 0.012, 0.26 * k, 2, STONE, GLASS_TEAL, AMBER_LIT, 59, { top: MARBLE });
  shops(f, pd, -pw * 0.9, pw * 0.9, 0.02, 0.07, 4, m.on, m.seed);
  const hw = m.w * 0.24, hd = m.d * 0.2, H = 1.4 * k;
  const y0 = yP + 0.002;
  const y1 = shaft(f, m, () => rectRing(-hw, -hd, hw, hd), y0, H, 10, PLASTER, GLASS, WARM_LIT, 60, MARBLE, false);
  const { nBands, bandH } = curtainBands(H, 10, false);
  detail(f, () => {
    for (let b = 1; b < nBands; b++) {
      const col = b % 2 ? MARBLE : IZNIK;
      f.box(f.b.s, 0, y0 + b * bandH, hd + 0.025, hw * 2, 0.008, 0.05, col, { top: shade(col, 1.05) });
      f.box(f.b.s, hw + 0.025, y0 + b * bandH, 0, 0.05, 0.008, hd * 2, col, { top: shade(col, 1.05) });
    }
  });
  hipRoof(f, 0, 0, hw * 0.6, hd * 0.6, y1, 0.1 * k, TERRA, 0.06);
  if (m.on) emitLoft(f, f.b.e, rectRing(-hw * 1.02, -hd * 1.02, hw * 1.02, hd * 1.02), rectRing(-hw * 1.02, -hd * 1.02, hw * 1.02, hd * 1.02), y1 - 0.03, y1 - 0.008, WARM_LIT, WARM_LIT, 2.7, false);
  iznikFrieze(f, 0, pd, -pw * 0.85, pw * 0.85, yP - 0.024, yP - 0.008, 6);
  beacon(f, m, 0, 0, y1 + 0.106);
  plaza(f, lot, m);
}

export function buildOttoSailViewTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, rgb('#8d99a6'));
  const hw = m.w * 0.26, hd = m.d * 0.25;
  const dRing = (): Pt2[] => regularRing(14, hw, hd).map(([x, z]): Pt2 => [x, Math.max(z, -hd * 0.55)]);
  const y1 = shaft(f, m, dRing, 0.012, 1.55 * k, 11, PLASTER, GLASS_TEAL, COOL_LIT, 61, MARBLE, true);
  const sail = 0.36 * k;
  const a: V3 = [-hw * 1.0, y1 + 0.002, 0], b: V3 = [hw * 1.0, y1 + 0.002, 0], c: V3 = [hw * 0.45, y1 + 0.002 + sail, 0];
  f.tri(f.b.s, a, b, c, MARBLE);
  f.tri(f.b.s, b, a, c, shade(MARBLE, 0.9));
  f.box(f.b.s, 0, y1 + 0.002, 0, hw * 2.0, 0.02, hd * 1.2, STONE, { top: IZNIK });
  if (m.on) f.box(f.b.e, 0, y1 + 0.022, hd * 0.6 + 0.004, hw * 1.8, 0.01, 0.006, IZNIK_TURQ, { e: 2.74 });
  emitSpireBeacon(f, hw * 0.45, 0, y1 + 0.002 + sail, 0.01, 0.05, m.on, RED_BEACON);
  detail(f, () => {
    const { nBands, bandH } = curtainBands(1.55 * k, 11, false);
    for (let b2 = 1; b2 < nBands; b2 += 2) f.box(f.b.s, 0, 0.012 + b2 * bandH, hd * 0.9 + 0.02, hw * 1.2, 0.008, 0.04, MARBLE);
  });
  plaza(f, lot, m);
}

export function buildOttoRenewalBlock(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, PAVE);
  const spec: Array<[number, number, number, number, number, number, RGB]> = [
    [-0.26, -0.1, 0.14, 0.2, 1.15, 0, PLASTER_LEMON],
    [0.2, -0.14, 0.17, 0.18, 1.36, 1, PLASTER_ROSE],
    [0, 0.26, 0.3, 0.12, 1.0, 2, PLASTER_SKY],
  ];
  const off = Math.floor(lot.r(3282) * 3);
  for (const [uu, vv, w, d, h, i, col] of spec) {
    const cu = uu * m.w, cv = vv * m.d, hw = w * m.w, hd = d * m.d;
    const y = vol(f, m, cu, cv, hw, hd, 0.012, h * k, Math.round((h * k) / 0.11), spec[(i + off) % 3][6] === col ? col : spec[(i + off) % 3][6], GLASS, WARM_LIT, 62 + i, { masonry: false, top: TERRA_DARK });
    hipRoof(f, cu, cv, hw, hd, y, 0.14 * k, i % 2 ? TERRA : TERRA_LIGHT, 0.04);
    detail(f, () => {
      const { nBands, bandH } = curtainBands(h * k, Math.round((h * k) / 0.11), false);
      for (let b = 1; b < nBands; b += 2) f.box(f.b.s, cu, 0.012 + b * bandH, cv + hd + 0.015, hw * 2, 0.008, 0.03, MARBLE);
    });
  }
  kerb(f, lot, m);
  iznikFrieze(f, 0, 0.38 * m.d, -0.26 * m.w, 0.26 * m.w, 0.012 + 0.12 * k, 0.012 + 0.14 * k, 6);
  cypressTree(f, -0.36 * m.w, 0.32 * m.d, 0.012, 0.15);
  plaza(f, lot, m);
}

export function buildOttoCanyonMall(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const hw = m.w * 0.3, cu = -m.w * 0.1;
  const cvA = -m.d * 0.26, hdA = m.d * 0.14, cvB = m.d * 0.22, hdB = m.d * 0.13;
  vol(f, m, cu, cvA, hw, hdA, 0.012, 1.0 * k, 7, STONE, GLASS_TEAL, WARM_LIT, 66, { office: true, masonry: false, top: MARBLE });
  const yB = vol(f, m, cu, cvB, hw, hdB, 0.012, 0.62 * k, 5, PLASTER_OCHRE, GLASS, WARM_LIT, 67, { masonry: false, top: MARBLE });
  roofDeck(f, cu, cvB, hw, hdB, yB, MARBLE, false);
  const gapA = cvA + hdA, gapB = cvB - hdB;
  f.flat(f.b.s, cu - hw, gapA + 0.002, cu + hw, gapB - 0.002, 0.016, IZNIK_TURQ);
  for (const [uu, fr] of [[cu - hw * 0.4, 0.3], [cu + hw * 0.35, 0.5]] as const) {
    f.box(f.b.g, uu, 0.012 + fr * k, (gapA + gapB) / 2, 0.1, 0.035, gapB - gapA + 0.04, dayGlassTint(GLASS, WARM_LIT, m.on, 0.15), { e: m.on ? 0.3 : 0 });
  }
  const tu = m.w * 0.33;
  const yT = shaft(f, m, () => chRing(tu, cvA, m.w * 0.09, m.d * 0.11, 0.025), 0.012, 1.3 * k, 9, STONE, GLASS_DEEP, COOL_LIT, 68, LEAD);
  mechPenthouse(f, tu, cvA, m.w * 0.065, m.d * 0.08, yT + 0.002, 0.055, LEAD, COOL_LIT, m.on);
  beacon(f, m, tu, cvA, yT + 0.057);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(f.b.s, cu - hw * 0.8 + i * hw * 0.5, 0.016, (gapA + gapB) / 2, 0.06, 0.02 + (i % 2) * 0.01, 0.03, STONE_DARK, { top: GREEN_BED });
  });
  shadirvan(f, cu, cvB + hdB + 0.065, 0.012, 0.04);
  plaza(f, lot, m);
}

export function buildOttoTulipBankTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = hk(m);
  ground(f, lot, MARBLE);
  const hw = m.w * 0.2, hd = m.d * 0.2;
  const yP = vol(f, m, 0, 0, hw * 1.9, hd * 1.8, 0.012, 0.16 * k, 2, MARBLE, GLASS, AMBER_LIT, 69, { top: STONE });
  const y1 = shaft(f, m, () => chRing(0, 0, hw, hd, 0.03), yP + 0.002, 1.35 * k, 10, STONE, GLASS_DEEP, COOL_LIT, 70, MARBLE);
  const r = Math.min(hw, hd) * 1.3;
  const petal = dayGlassTint(rgb('#e8607e'), WARM_LIT, m.on, 0.12);
  const e = m.on ? 0.17 : 0; // crown glow stays a soft office-band wash, not a lit solid
  emitLoft(f, f.b.s, regularRing(10, r * 0.55, r * 0.55), regularRing(10, r * 0.45, r * 0.45), y1 + 0.002, y1 + 0.03, GOLD, shade(GOLD, 1.1), 0, true);
  emitLoft(f, f.b.g, starRing(r * 0.5, 0.8), starRing(r * 1.0, 0.62), y1 + 0.032, y1 + 0.032 + 0.14 * k, petal, petal, e, false);
  emitLoft(f, f.b.g, starRing(r * 1.0, 0.62), starRing(r * 0.6, 0.45), y1 + 0.172 * 1 + (0.14 * k - 0.14), y1 + 0.032 + 0.3 * k, shade(petal, 1.1), shade(petal, 1.1), e, true);
  emitSpireBeacon(f, 0, 0, y1 + 0.032 + 0.3 * k, 0.01, 0.06, m.on, RED_BEACON);
  iznikFrieze(f, 0, hd * 1.8, -hw * 1.6, hw * 1.6, yP - 0.022, yP - 0.006, 6);
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.box(f.b.s, -hw * 1.5 + i * hw * 0.6, 0.012, hd * 1.8 + 0.03, 0.014, 0.12 * k, 0.014, MARBLE, { top: STONE });
    if (m.on) emitLoft(f, f.b.e, chRing(0, 0, hw * 1.01, hd * 1.01, 0.03), chRing(0, 0, hw * 1.01, hd * 1.01, 0.03), y1 - 0.025, y1 - 0.005, GOLD, GOLD, 2.75, false);
  });
  plaza(f, lot, m);
}

// ------------------------------------------------------------------ REGISTRY

const E = (name: string, label: string, city: string, density: 1 | 2 | 3, st: WorldStyleBuilderEntry['st'], fn: (lot: Lot) => void, silhouette?: 'round'): WorldStyleBuilderEntry => ({
  name, label, city, density, skyscraper: density === 3, theme: 'ottoman_bosphorus', fn, st, ...(silhouette ? { silhouette } : {}),
});

export const OTTOMAN_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  E('ottoSafranboluKonak', 'Safranbolu Cantilevered Timber Konak', 'Safranbolu', 1, 'house', buildOttoSafranboluKonak),
  E('ottoCappadociaStoneHouse', 'Cappadocia Carved Tuff Cave House', 'Istanbul', 1, 'house', buildOttoCappadociaStoneHouse),
  E('ottoBlackSeaTimberHouse', 'Black Sea Stilted Timber House', 'Istanbul', 1, 'house', buildOttoBlackSeaTimberHouse),
  E('ottoMardinHoneyHouse', 'Mardin Honey-Stone Terrace House', 'Mardin', 1, 'house', buildOttoMardinHoneyHouse),
  E('ottoArastaStalls', 'Arasta Vaulted Spice Stalls', 'Istanbul', 1, 'market', buildOttoArastaStalls),
  E('ottoKahvehaneTeaGarden', 'Kahvehane Plane-Tree Tea Garden', 'Istanbul', 1, 'tavern', buildOttoKahvehaneTeaGarden),
  E('ottoBalatColourRow', 'Balat Colourful Timber Row', 'Istanbul', 1, 'townhouse', buildOttoBalatColourRow),
  E('ottoBosphorusYali', 'Bosphorus Waterfront Yali', 'Istanbul', 1, 'villa', buildOttoBosphorusYali),
  E('ottoPeraArtNouveauFlats', 'Pera Art Nouveau Bay-Oriel Flats', 'Istanbul', 2, 'apartment', buildOttoPeraArtNouveauFlats),
  E('ottoKamondoNeoBaroque', 'Kamondo Neo-Baroque Stair Block', 'Istanbul', 2, 'apartment', buildOttoKamondoNeoBaroque),
  E('ottoCihangirCumbaFlats', 'Cihangir Cumba-Bay Flats', 'Istanbul', 2, 'apartment', buildOttoCihangirCumbaFlats),
  E('ottoIzmirLevantineBlock', 'Izmir Levantine Courtyard Block', 'Izmir', 2, 'apartment', buildOttoIzmirLevantineBlock),
  E('ottoOrtakoyTownhouse', 'Ortakoy Waterfront Townhouse', 'Istanbul', 2, 'townhouse', buildOttoOrtakoyTownhouse),
  E('ottoBursaKonakVilla', 'Bursa Courtyard Konak Villa', 'Bursa', 2, 'villa', buildOttoBursaKonakVilla),
  E('ottoSpiceBazaarLHall', 'Spice Bazaar L-Shaped Dome Hall', 'Istanbul', 2, 'market', buildOttoSpiceBazaarLHall),
  E('ottoBeyogluMeyhane', 'Beyoglu Meyhane Tavern House', 'Istanbul', 2, 'tavern', buildOttoBeyogluMeyhane),
  E('ottoGrandBazaarHall', 'Grand Bazaar Domed Market Hall', 'Istanbul', 2, 'emporium', buildOttoGrandBazaarHall),
  E('ottoPeraPassage', 'Pera Glass-Vaulted Passage Arcade', 'Istanbul', 2, 'emporium', buildOttoPeraPassage),
  E('ottoOttomanBank', 'Ottoman Bank Neoclassical Banking Hall', 'Istanbul', 2, 'bank', buildOttoOttomanBank),
  E('ottoLeventTwinTowers', 'Levent Twin Glass Towers', 'Istanbul', 3, 'office_tower', buildOttoLeventTwinTowers),
  E('ottoSkyGardenTower', 'Sky-Garden Stacked Office Tower', 'Istanbul', 3, 'office_tower', buildOttoSkyGardenTower),
  E('ottoSkylandTwins', 'Skyland Wave Twin Towers', 'Istanbul', 3, 'office_tower', buildOttoSkylandTwins, 'round'),
  E('ottoDiamondCrownTower', 'Diamond Crown Office Tower', 'Istanbul', 3, 'office_tower', buildOttoDiamondCrownTower),
  E('ottoIznikFinSlab', 'Levent Iznik-Fin Slab Tower', 'Istanbul', 3, 'office_tower', buildOttoIznikFinSlab),
  E('ottoFacetedWedgeTower', 'Maslak Faceted Wedge-Top Tower', 'Istanbul', 3, 'office_tower', buildOttoFacetedWedgeTower),
  E('ottoWideEaveSetbackTower', 'Maslak Wide-Eave Setback Tower', 'Istanbul', 3, 'office_tower', buildOttoWideEaveSetbackTower),
  E('ottoSpiralDomeTower', 'Spiral-Tile Dome-Crown Round Tower', 'Istanbul', 3, 'office_tower', buildOttoSpiralDomeTower, 'round'),
  E('ottoPortalPylonTower', 'Bosphorus Portal Pylon Tower', 'Istanbul', 3, 'office_tower', buildOttoPortalPylonTower),
  E('ottoGalataStoneTower', 'Galata Stone Drum Tower', 'Istanbul', 3, 'office_tower', buildOttoGalataStoneTower, 'round'),
  E('ottoSteppedTerraceResidence', 'Hillside Stepped Residential Terraces', 'Istanbul', 3, 'apartment', buildOttoSteppedTerraceResidence),
  E('ottoPodiumBalconyTower', 'Podium Balcony-Band Residence Tower', 'Istanbul', 3, 'apartment', buildOttoPodiumBalconyTower),
  E('ottoSailViewTower', 'Bosphorus Sail-View Residence Tower', 'Istanbul', 3, 'apartment', buildOttoSailViewTower, 'round'),
  E('ottoRenewalBlock', 'Urban Renewal Pastel Tower Block', 'Istanbul', 3, 'apartment', buildOttoRenewalBlock),
  E('ottoCanyonMall', 'Kanyon-Style Canyon Mall Complex', 'Istanbul', 3, 'emporium', buildOttoCanyonMall),
  E('ottoTulipBankTower', 'Tulip-Crowned Bank Tower', 'Istanbul', 3, 'bank', buildOttoTulipBankTower),
];
