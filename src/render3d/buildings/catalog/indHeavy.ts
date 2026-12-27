/**
 * 35 heavy industrial plants: furnaces, kilns, mills, brew houses, tank farms, gantry yards and clean plants.
 * Registered via this file's IND_HEAVY_CATALOG array (salt band 3650-3699; all randomness comes from lot.r,
 * hash01 or stratifiedIndex inside that band). No smoke is modelled: chimneys are geometry only. Industrial lights
 * are steady accents (e >= 2.5) or window bands (windowRows office schedule, glass band 0.19). Nothing is
 * emissive on an unpowered or boarded lot, and every powered plant carries at least one steady furnace, lamp or
 * indicator accent.
 */
import { rgb, shade, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  car,
  container,
  detail,
  fence,
  lampPost,
  pad,
  rowYs,
  waterTank,
  weatherCol,
  windowRows,
  type Frame,
  type Lot,
  type WinOpts,
} from '../kit.ts';
import { crateStack, doorTrim, drums, rail, sacks, wallKit, winTrim } from './civicTrim.ts';
import { lorry, propBarrel, propBollards, propCart, propForklift, propLadder, propPallet, propStripes, propVent } from '../industrial.ts';
import { COOL_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import { panels, roofBox, roofEdge, signBoard, stripes } from '../civicKit.ts';
import { stratifiedIndex } from '../spatialVariety.ts';
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';

const Y0 = 0.008;

interface C {
  lot: Lot;
  f: Frame;
  hu: number;
  hv: number;
  boarded: boolean;
  lit: number;
  on: boolean;
  /** Per-lot height scale (1.0 on a 1x1, ~1.3 on a 3x3) so stacks and towers keep their proportions. */
  k: number;
  seed: number;
  wc: (c: RGB) => RGB;
  col: (hex: string) => RGB;
  /** Blocks that already have their rain pipes. */
  kitted: Set<string>;
}

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit,
    on: lit > 0,
    k: 0.85 + 0.3 * lot.hu,
    seed: lot.tx * prime + lot.ty * 53,
    wc,
    col: (hex: string) => wc(rgb(hex)),
    kitted: new Set(),
  };
}

/** Paved yard slab under the whole plant (top at Y0). */
function ground(c: C, hex: string): void {
  pad(c.f, -c.hu + 0.025, -c.hv + 0.025, c.hu - 0.025, c.hv - 0.025, c.col(hex), 0, Y0);
}

/**
 * Steady furnace / lamp / indicator accent (e >= 2.5); a dull housing when the lot is dark. Thin plates (door lights,
 * furnace mouths, status strips) are widened by 1.7x in their two face-parallel dimensions and small cubes (beacons,
 * lamps) by 1.6x so the glow still reads from the wide night view; the thin axis (the offset from the wall) is kept.
 */
function glow(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, hex: string, e = 2.9, offHex = '#6f6962'): void {
  const mn = Math.min(su, sy, sv), mx = Math.max(su, sy, sv);
  if (mx <= 0.02) {
    su *= 1.6; sy *= 1.6; sv *= 1.6;
  } else if (mn <= 0.02) {
    // widen the face-parallel dimensions of a thin plate, but never a long strip or a panel in a regular row
    const grow = (d: number): number => (d > mn * 1.01 && d < 0.065 ? d * 1.7 : d);
    su = grow(su); sy = grow(sy); sv = grow(sv);
  }
  if (c.on) c.f.box(c.f.b.e, u, y, v, su, sy, sv, rgb(hex), { e });
  else c.f.box(c.f.b.s, u, y, v, su, sy, sv, c.col(offHex));
}

/**
 * Row of `n` loading-bay doors on a +v (side 'v') or +u (side 'u') wall: a dark roller door by day and a warm lit pane
 * across its upper part at night (steady accent band, never a window band). Stands 0.02 proud of the wall so it clears
 * the window rows and any trim bands.
 */
function bays(c: C, side: 'v' | 'u', a0: number, a1: number, wall: number, y: number, n: number, hex = '#ffc979', dh = 0.06): void {
  const f = c.f;
  const cell = (a1 - a0) / n;
  const hw = Math.min(0.034, cell * 0.3);
  const nu = side === 'v' ? 0 : 1, nv = side === 'v' ? 1 : 0;
  for (let i = 0; i < n; i++) {
    const a = a0 + cell * (i + 0.5);
    const cu = side === 'v' ? a : wall, cv = side === 'v' ? wall : a;
    f.face(f.b.s, cu, cv, nu, nv, -hw, hw, y, y + dh, c.col('#59636d'), 0, 0.02);
    if (c.on) f.face(f.b.e, cu, cv, nu, nv, -hw * 0.82, hw * 0.82, y + dh * 0.42, y + dh * 0.9, rgb(hex), 2.6, 0.024);
  }
  for (let i = 0; i < n; i++) {
    const a = a0 + cell * (i + 0.5);
    const cu = side === 'v' ? a : wall, cv = side === 'v' ? wall : a;
    detail(f, () => {
      for (const t of [0.13, 0.26]) f.face(f.b.s, cu, cv, nu, nv, -hw * 0.95, hw * 0.95, y + dh * t, y + dh * t + 0.004, c.col('#3b434c'), 0, 0.0225);
    });
    doorTrim(f, cu, cv, nu, nv, hw, y, y + dh, 0.02, { trim: c.col('#d9d3c4'), step: false });
  }
  detail(f, () => {
    const dk = c.col('#2c3036'), ylw = c.col('#e8b83a');
    for (let i = 0; i < n; i++) {
      const a = a0 + cell * (i + 0.5);
      for (const da of [-hw - 0.006, hw + 0.006]) {
        const bu = side === 'v' ? a + da : wall + 0.025;
        const bv = side === 'v' ? wall + 0.025 : a + da;
        f.box(f.b.s, bu, y - 0.002, bv, 0.009, 0.02, 0.009, dk, { top: ylw });
      }
    }
    if (side === 'v' && wall + 0.045 < c.hv - 0.03) {
      propBollards(f, [[a0 - 0.012, wall + 0.042], [a1 + 0.012, wall + 0.042]], Y0, dk);
    }
  });
}

/** Projecting loading-dock canopy on +v wall with tie-rods and under-canopy bay lights (e = 2.75 when lit). */
function dockCanopy(c: C, u0: number, u1: number, vWall: number, depth: number, y: number, roofHex: string, trimHex: string): void {
  const f = c.f;
  const d = Math.min(depth, Math.max(0.028, c.hv - 0.035 - vWall));
  if (d < 0.025 || u1 - u0 < 0.08) return;
  f.rbox(f.b.s, u0, vWall + 0.003, u1, vWall + d, y, 0.009, c.col(trimHex), { top: c.col(roofHex) });
  detail(f, () => {
    const nTies = Math.max(2, Math.min(5, Math.round((u1 - u0) / 0.25) + 1));
    for (let i = 0; i < nTies; i++) {
      const tu = nTies === 1 ? (u0 + u1) / 2 : u0 + 0.03 + (i / (nTies - 1)) * (u1 - u0 - 0.06);
      f.box(f.b.m, tu, y + 0.018, vWall + d * 0.56, 0.005, 0.026, d * 0.58, c.col('#5a636c'));
    }
    const nLts = Math.max(1, Math.min(4, Math.round((u1 - u0) / 0.3)));
    for (let i = 0; i < nLts; i++) {
      const lu = u0 + ((i + 0.5) / nLts) * (u1 - u0);
      if (c.on) f.box(f.b.e, lu, y - 0.004, vWall + d * 0.55, 0.024, 0.004, 0.014, rgb('#ffb85a'), { e: 2.75 });
      else f.box(f.b.s, lu, y - 0.004, vWall + d * 0.55, 0.024, 0.004, 0.014, c.col('#6a727a'));
    }
  });
}

/** Rooftop or yard cyclone dust collector with conical hopper, support frame & intake duct. */
function cycloneCollector(c: C, u: number, v: number, baseY: number, hex: string, ductU: number, ductV: number, ductY: number): void {
  const f = c.f;
  const col = c.col(hex), dk = c.col('#5a636c'), st = c.col('#8a939c');
  f.cyl(f.b.s, u, baseY + 0.032, v, 0.028, 0.056, col, 10, 0.042, shade(col, 1.08));
  f.cyl(f.b.s, u, baseY + 0.088, v, 0.042, 0.05, shade(col, 0.96), 10, 0.042, shade(col, 1.1));
  f.cyl(f.b.m, u, baseY + 0.138, v, 0.016, 0.036, dk, 8, 0.02, st);
  detail(f, () => {
    for (const [du, dv] of [[-0.032, -0.032], [0.032, -0.032], [-0.032, 0.032], [0.032, 0.032]] as [number, number][]) {
      f.box(f.b.m, u + du, baseY, v + dv, 0.007, 0.088, 0.007, dk);
    }
    const minU = Math.min(u, ductU), maxU = Math.max(u, ductU);
    const minV = Math.min(v, ductV), maxV = Math.max(v, ductV);
    if (maxU - minU > maxV - minV && maxU - minU > 0.02) {
      f.rbox(f.b.m, minU, v - 0.012, maxU, v + 0.012, ductY, 0.022, st);
    } else if (maxV - minV > 0.02) {
      f.rbox(f.b.m, u - 0.012, minV, u + 0.012, maxV, ductY, 0.022, st);
    }
  });
}

/** Overhead dual-pipe rack bridge spanning between (u0,v0) and (u1,v1) above yard lanes. */
function pipeBridge(c: C, u0: number, v0: number, u1: number, v1: number, baseY: number, h: number, hex1: string, hex2: string): void {
  const f = c.f;
  const dk = c.col('#5a636c'), st = c.col('#8a939c'), col1 = c.col(hex1), col2 = c.col(hex2);
  const alongU = Math.abs(u1 - u0) >= Math.abs(v1 - v0);
  if (alongU) {
    const a = Math.min(u0, u1), b = Math.max(u0, u1), vm = (v0 + v1) / 2;
    if (b - a < 0.05) return;
    for (const pu of [a + 0.015, b - 0.015]) {
      for (const dv of [-0.022, 0.022]) f.box(f.b.m, pu, baseY, vm + dv, 0.009, h, 0.009, dk);
      f.rbox(f.b.m, pu - 0.006, vm - 0.028, pu + 0.006, vm + 0.028, baseY + h - 0.008, 0.008, dk);
    }
    f.hcylU(f.b.m, a, b, vm - 0.012, baseY + h + 0.008, 0.01, col1, 8, true);
    f.hcylU(f.b.m, a, b, vm + 0.012, baseY + h + 0.008, 0.01, col2, 8, true);
    detail(f, () => {
      f.rbox(f.b.m, a, vm - 0.024, b, vm + 0.024, baseY + h - 0.006, 0.005, st);
    });
  } else {
    const a = Math.min(v0, v1), b = Math.max(v0, v1), um = (u0 + u1) / 2;
    if (b - a < 0.05) return;
    for (const pv of [a + 0.015, b - 0.015]) {
      for (const du of [-0.022, 0.022]) f.box(f.b.m, um + du, baseY, pv, 0.009, h, 0.009, dk);
      f.rbox(f.b.m, um - 0.028, pv - 0.006, um + 0.028, pv + 0.006, baseY + h - 0.008, 0.008, dk);
    }
    f.rbox(f.b.m, um - 0.019, a, um - 0.005, b, baseY + h, 0.014, col1);
    f.rbox(f.b.m, um + 0.005, a, um + 0.019, b, baseY + h, 0.014, col2);
    detail(f, () => {
      f.rbox(f.b.m, um - 0.024, a, um + 0.024, b, baseY + h - 0.006, 0.005, st);
    });
  }
}

/** Sawtooth skylight monitors mounted on a flat roof (glazed north-facing strip in glass batch). */
function sawtoothMonitor(c: C, u0: number, u1: number, v0: number, v1: number, y: number, n: number, rise: number, roofHex: string, glassHex = '#7fa9c4'): void {
  const f = c.f;
  const s = f.b.s, step = (v1 - v0) / n, roof = c.col(roofHex);
  for (let i = 0; i < n; i++) {
    const va = v0 + i * step + 0.004, vb = v0 + (i + 1) * step - 0.004;
    if (vb - va < 0.04) continue;
    f.quad(s, [u1, y, va], [u0, y, va], [u0, y + rise, vb], [u1, y + rise, vb], shade(roof, i % 2 ? 0.96 : 1.03));
    glass(c, (u0 + u1) / 2, vb, 0, 1, -(u1 - u0) / 2 + 0.008, (u1 - u0) / 2 - 0.008, y + 0.003, y + rise - 0.003, glassHex, 0.002);
    f.tri(s, [u1, y, va], [u1, y + rise, vb], [u1, y, vb], shade(roof, 0.8));
    f.tri(s, [u0, y, va], [u0, y, vb], [u0, y + rise, vb], shade(roof, 0.8));
  }
}

/** Warm yard floodlight lamp post (e = 2.75 ONLY when powered & unboarded; mast outside detail for Far LOD). */
function yardFlood(c: C, u: number, v: number, h = 0.22): void {
  const f = c.f;
  const cu = Math.max(-c.hu + 0.045, Math.min(c.hu - 0.045, u));
  const cv = Math.max(-c.hv + 0.045, Math.min(c.hv - 0.045, v));
  const dk = c.col('#5a636c'), st = c.col('#8a939c');
  f.cyl(f.b.m, cu, Y0, cv, 0.007, h, dk, 6, 0.005, st);
  f.box(f.b.s, cu, Y0 + h, cv, 0.034, 0.012, 0.022, dk);
  if (c.boarded) return;
  detail(f, () => {
    if (c.on) f.box(f.b.e, cu, Y0 + h - 0.006, cv, 0.028, 0.008, 0.018, rgb('#fef08a'), { e: 2.75 });
    else f.box(f.b.s, cu, Y0 + h - 0.006, cv, 0.028, 0.008, 0.018, rgb('#8b9096'));
  });
}

/** Daytime-reflective glass pane (both lit and unlit go to the glass batch; night glow is the shader's job). */
function glass(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, hex = '#6f9bb8', off = 0.004): void {
  const g = dayGlassTint(rgb(hex), COOL_LIT, c.on, 0.15);
  c.f.face(c.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, c.wc(g), c.on ? 0.19 : 0, off);
  winTrim(c.f, cu, cv, nu, nv, t0, t1, y0, y1, off, c.col('#dbd3bf'), { ext: 0.004 });
}

/** Window rows on the chosen sides of a block (office schedule, so never above e 0.228). */
/** A row of `n` windows on a back (-v) wall; call inside `detail()`. */
function rearRow(c: C, u0: number, u1: number, v: number, y0: number, y1: number, n: number): void {
  const cell = (u1 - u0) / n;
  for (let i = 0; i < n; i++) glass(c, u0 + cell * (i + 0.5), v, 0, -1, -cell * 0.24, cell * 0.24, y0, y1, '#6f93a8', 0.004);
}

function wins(c: C, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, sides: number[], o: WinOpts = {}, fh = FLOOR_H): void {
  const ys = rowYs(y, floors, fh, 0.03);
  const stone = c.col('#dbd3bf');
  for (const s of sides) windowRows(c.f, u0, v0, u1, v1, s, ys, c.seed + s * 7, { office: true, lit: c.lit, winH: fh * 0.55, sill: stone, lintel: stone, mullion: stone, ...o });
  // rain pipes and a meter box, once for each block that stands on the ground
  const key = `${u0},${v0},${u1},${v1}`;
  if (y < 0.05 && !c.kitted.has(key)) {
    c.kitted.add(key);
    wallKit(c.f, u0, v0, u1, v1, y, y + floors * fh, { pipe: c.col('#6d7379'), trim: stone, door: c.col('#4f5a62'), hu: c.hu, hv: c.hv });
  }
}

/**
 * Telescoping round chimney: four straight tiers stepping in from r0 to r1 (no tilted faces, so stone bands and the
 * collar never share a plane with the shaft), optional stone bands at fractions of the height, and a flue cap.
 */
function shaft(c: C, u: number, v: number, y: number, h: number, r0: number, r1: number, hex: string, capHex = '#3f444a', bands: number[] = [], bandHex = '#d9d0bb', seg = 10): number {
  const f = c.f, s = f.b.s;
  const tiers = 4, th = h / tiers;
  for (let i = 0; i < tiers; i++) {
    const r = r0 + (r1 - r0) * (i / (tiers - 1));
    f.cyl(s, u, y + i * th, v, r, th, c.col(hex), seg, r, c.col(i === tiers - 1 ? capHex : hex));
  }
  for (const t of bands) {
    const i = Math.min(tiers - 1, Math.floor(t * tiers));
    const r = r0 + (r1 - r0) * (i / (tiers - 1));
    f.cyl(s, u, y + h * t - 0.006, v, r + 0.007, 0.012, c.col(bandHex), seg);
  }
  f.cyl(s, u, y + h - 0.03, v, r1 + 0.009, 0.02, c.col(bandHex), seg);
  return y + h;
}

/** Square tapering chimney built from stepped tiers with a bracketed cap. */
function squareStack(c: C, u: number, v: number, y: number, h: number, w0: number, w1: number, hex: string, trimHex: string, tiers = 4): number {
  const f = c.f, s = f.b.s;
  const th = h / tiers;
  for (let i = 0; i < tiers; i++) {
    const w = w0 + (w1 - w0) * (i / (tiers - 1));
    f.box(s, u, y + i * th, v, w, th, w, c.col(hex), { top: c.col(trimHex) });
  }
  f.box(s, u, y + h - 0.004, v, w1 + 0.026, 0.022, w1 + 0.026, c.col(trimHex), { top: c.col('#3f444a') });
  return y + h + 0.018;
}

/** Cylindrical silo or tank with a shallow dome roof and optional hoop rings. */
function silo(c: C, u: number, v: number, y: number, h: number, r: number, hex: string, roofHex: string, rings = 2, dome = 0.5, seg = 12): number {
  const f = c.f, s = f.b.s;
  f.cyl(s, u, y, v, r, h, c.col(hex), seg, r, c.col(roofHex));
  for (let i = 1; i <= rings; i++) f.cyl(s, u, y + (h * i) / (rings + 1), v, r * 1.035, 0.012, c.col(roofHex), seg);
  if (dome > 0) f.dome(s, u, y + h + 0.002, v, r * 0.97, c.col(roofHex), seg, 3, dome);
  return y + h + (dome > 0 ? r * dome : 0);
}

/** Sawtooth north-light roof: `n` ridges across v; slopes are solid, the vertical lights (facing +v) are daytime glass. */
function sawtooth(c: C, u0: number, u1: number, v0: number, v1: number, y: number, n: number, rise: number, roofHex: string, endHex: string, glassHex = '#7fa9c4'): void {
  const f = c.f, s = f.b.s, dv = (v1 - v0) / n;
  const roof = c.col(roofHex), end = c.col(endHex);
  for (let i = 0; i < n; i++) {
    const a = v0 + i * dv, b = a + dv;
    f.quad(s, [u1, y, a], [u0, y, a], [u0, y + rise, b], [u1, y + rise, b], roof);
    glass(c, (u0 + u1) / 2, b, 0, 1, -(u1 - u0) / 2 + 0.012, (u1 - u0) / 2 - 0.012, y + 0.004, y + rise - 0.004, glassHex, 0.004);
    f.tri(s, [u1, y, b], [u1, y, a], [u1, y + rise, b], end);
    f.tri(s, [u0, y, a], [u0, y, b], [u0, y + rise, b], end);
  }
}

/** Portal gantry crane: four legs, two girders along u, end ties, a trolley and a hook block. */
function portal(c: C, u0: number, u1: number, v: number, y: number, h: number, span: number, hex = '#d9a638', trolley = 0.5): void {
  const f = c.f, m = f.b.m, col = c.col(hex), dark = c.col('#6d7782');
  const t = 0.014;
  for (const uu of [u0, u1]) for (const vv of [v - span / 2, v + span / 2]) f.box(m, uu, y, vv, t, h - 0.004, t, col);
  for (const vv of [v - span / 2, v + span / 2]) f.rbox(m, u0 - t / 2, vv - t * 0.7, u1 + t / 2, vv + t * 0.7, y + h, 0.02, col);
  for (const uu of [u0, u1]) f.rbox(m, uu - t * 0.7, v - span / 2, uu + t * 0.7, v + span / 2, y + h - 0.012, 0.012, dark);
  const tu = u0 + (u1 - u0) * trolley;
  f.rbox(m, tu - 0.02, v - span / 2 + 0.01, tu + 0.02, v + span / 2 - 0.01, y + h + 0.02, 0.012, dark);
  f.box(m, tu, y + h * 0.46, v, 0.006, h * 0.5, 0.006, dark);
  f.box(m, tu, y + h * 0.4, v, 0.02, 0.016, 0.02, col);
}

/** Straight rail track (two rails and a ballast strip, sleepers near-only) along u or v. */
function track(c: C, a0: number, b0: number, a1: number, b1: number, alongU: boolean, y = Y0): void {
  const f = c.f, steel = c.col('#8e99a4');
  const gauge = 0.024;
  if (alongU) {
    const vm = (b0 + b1) / 2;
    for (const dv of [-gauge / 2, gauge / 2]) f.rbox(f.b.m, a0, vm + dv - 0.003, a1, vm + dv + 0.003, y + 0.0025, 0.006, steel);
    detail(f, () => {
      f.flat(f.b.s, a0, vm - 0.026, a1, vm + 0.026, y + 0.002, c.col('#9a9386'));
      const n = Math.min(40, Math.floor((a1 - a0) / 0.05));
      for (let i = 0; i <= n; i++) f.rbox(f.b.s, a0 + ((a1 - a0) * i) / Math.max(1, n) - 0.004, vm - 0.02, a0 + ((a1 - a0) * i) / Math.max(1, n) + 0.004, vm + 0.02, y + 0.0035, 0.002, c.col('#6c5a46'));
    });
  } else {
    const um = (a0 + a1) / 2;
    for (const du of [-gauge / 2, gauge / 2]) f.rbox(f.b.m, um + du - 0.003, b0, um + du + 0.003, b1, y + 0.0025, 0.006, steel);
    detail(f, () => {
      f.flat(f.b.s, um - 0.026, b0, um + 0.026, b1, y + 0.002, c.col('#9a9386'));
      const n = Math.min(40, Math.floor((b1 - b0) / 0.05));
      for (let i = 0; i <= n; i++) f.rbox(f.b.s, um - 0.02, b0 + ((b1 - b0) * i) / Math.max(1, n) - 0.004, um + 0.02, b0 + ((b1 - b0) * i) / Math.max(1, n) + 0.004, y + 0.0035, 0.002, c.col('#6c5a46'));
    });
  }
}

/** Horizontal pipe along u or v with end flanges, drawn in the metal batch. */
function pipeU(c: C, u0: number, u1: number, v: number, yc: number, r: number, hex: string): void {
  c.f.hcylU(c.f.b.m, u0, u1, v, yc, r, c.col(hex), 6, true);
}
function pipeV(c: C, v0: number, v1: number, u: number, yc: number, r: number, hex: string): void {
  c.f.hcylV(c.f.b.m, v0, v1, u, yc, r, c.col(hex), 6, true);
}

/** Inclined gallery / conveyor between two points on the struts kit. */
function incline(c: C, a: [number, number, number], b: [number, number, number], hex = '#8a949e', half = 0.007): void {
  emitStrut(c.f, c.f.b.m, a, b, half, c.col(hex));
}

/** Flat roof with a light parapet ring, skylight panels and a plant box, all near-only articulation. */
function deck(c: C, u0: number, v0: number, u1: number, v1: number, y: number, edgeHex = '#d9d3c4', skyHex = '#7da4bc', boxes = 1): void {
  const f = c.f;
  roofEdge(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, y + 0.003, 0.02, c.col(edgeHex));
  if (u1 - u0 > 0.2 && v1 - v0 > 0.16) panels(f, u0 + 0.05, (v0 + v1) / 2 - 0.02, u1 - 0.05, (v0 + v1) / 2 + 0.03, y + 0.004, 3, c.col(skyHex), 0.35);
  for (let i = 0; i < boxes; i++) roofBox(f, u0 + (u1 - u0) * (0.25 + 0.5 * i / Math.max(1, boxes)) , v0 + (v1 - v0) * 0.28, y, 0.06, 0.05, 0.04, c.col('#b8bcc0'));
}

/** Barrels on their sides stacked in a pyramid (rickhouse, brewery, cooperage yards). */
function barrelStack(c: C, u: number, v: number, y: number, rows: number, hex = '#8c6a44'): void {
  const f = c.f;
  detail(f, () => {
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < rows - r; i++) {
        const uu = u + (i - (rows - r - 1) / 2) * 0.036;
        f.hcylV(f.b.s, v - 0.026, v + 0.026, uu, y + 0.016 + r * 0.03, 0.016, c.col(hex), 7, true);
      }
    }
  });
}

type Pt = [number, number];
/** Flat closed ring (polygon strip) between two ellipses, for a roof track. */
function ellipseRing(f: Frame, cu: number, cv: number, ru0: number, rv0: number, ru1: number, rv1: number, y: number, col: RGB, seg = 24): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a: number, ru: number, rv: number): Pt => [cu + Math.cos(a) * ru, cv + Math.sin(a) * rv];
    const o0 = p(a0, ru1, rv1), o1 = p(a1, ru1, rv1), i0 = p(a0, ru0, rv0), i1 = p(a1, ru0, rv0);
    f.quad(f.b.s, [o0[0], y, o0[1]], [i0[0], y, i0[1]], [i1[0], y, i1[1]], [o1[0], y, o1[1]], col);
  }
}

/* ============================================================================================ */
/* AGE I (minEra 1): ten pre-industrial and early-industrial works                              */
/* ============================================================================================ */

/** Victorian brick boiler-house with a tall banded octagonal chimney (Lancashire mill-town vernacular). */
function buildBoilerHouse(lot: Lot): void {
  const c = mk(lot, 211);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8a8274');
  const u0 = -hu * 0.84, u1 = hu * 0.2, v0 = -hv * 0.6, v1 = hv * 0.44, h = FLOOR_H * 2.3;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#b45a40'), { top: c.col('#8f8a80') });
  wins(c, u0, v0, u1, v1, Y0, 1, [1, 3], { bays: 4, winH: 0.125, wFrac: 0.46, lintel: c.col('#e0d6bd'), sill: c.col('#e0d6bd') }, FLOOR_H * 2);
  wins(c, u0, v0, u1, v1, Y0 + 0.09, 1, [0], { bays: 5, winH: 0.07, wFrac: 0.5, lintel: c.col('#e0d6bd') }, FLOOR_H * 2);
  f.gable(s, um, Y0 + h, vm, u1 - u0, v1 - v0, 0.1, c.col('#6c7783'), true, 0.02);
  f.box(s, um, Y0 + h + 0.07, vm, (u1 - u0) * 0.42, 0.05, 0.05, c.col('#5f6a76'), { top: c.col('#7c8793') });
  // stoke-hole doors with a steady furnace glow
  for (const du of [-0.62, -0.28]) {
    f.box(s, hu * du, Y0, v1 + 0.007, 0.07, 0.06, 0.014, c.col('#5c6670'));
    glow(c, hu * du, Y0 + 0.012, v1 + 0.016, 0.044, 0.034, 0.006, '#ff9f3c');
  }
  // chimney on a stone plinth, joined by a flue duct
  const cu = hu * 0.62, cv = -hv * 0.3;
  f.box(s, cu, Y0, cv, 0.11, 0.1, 0.11, c.col('#b9ae98'), { top: c.col('#d3c9b3') });
  shaft(c, cu, cv, Y0 + 0.1, 0.84 * k, 0.042, 0.026, '#b45a40', '#3f444a', [0.28, 0.58], '#dccfb4', 8);
  f.rbox(s, u1, cv - 0.03, cu - 0.045, cv + 0.03, Y0, 0.07, c.col('#a65540'), { top: c.col('#8f8a80') });
  // coal heaps and a bunker wall
  f.dome(s, -hu * 0.52, Y0, hv * 0.72, 0.09, c.col('#5b6068'), 9, 3, 0.55);
  f.dome(s, -hu * 0.2, Y0, hv * 0.8, 0.06, c.col('#646a72'), 8, 3, 0.55);
  f.rbox(s, -hu * 0.8, hv * 0.58, -hu * 0.08, hv * 0.62, Y0, 0.03, c.col('#a65540'));
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.5, hv * 0.72, Y0, c.col('#7a5a3c'), c.col('#4f5359'));
    propBarrel(f, hu * 0.72, hv * 0.55, Y0, c.col('#8c6a44'));
    lampPost(f, hu * 0.3, hv * 0.8, Y0, 0.1, c.on);
  });
  // water tank, coal sacks, a pipe bridge to the flue and back windows
  detail(f, () => {
    rearRow(c, u0, u1, v0, Y0 + 0.11, Y0 + 0.175, 4);
    for (const du of [-0.03, 0.03]) for (const dv of [-0.026, 0.026]) f.box(f.b.m, hu * 0.62 + du, Y0, hv * 0.22 + dv, 0.009, 0.065, 0.009, c.col('#5a636c'), { noBottom: true });
    f.cyl(s, hu * 0.62, Y0 + 0.065, hv * 0.22, 0.05, 0.075, c.col('#7c5a3c'), 9, 0.05, c.col('#5f4630'));
    f.cyl(f.b.m, hu * 0.62, Y0 + 0.082, hv * 0.22, 0.053, 0.008, c.col('#4a5058'), 9);
    f.cyl(f.b.m, hu * 0.62, Y0 + 0.118, hv * 0.22, 0.053, 0.008, c.col('#4a5058'), 9);
    sacks(f, hu * 0.14, Y0, hv * 0.58, 4, c.col('#8d8676'));
    rail(f, hu * 0.34, hu * 0.86, Y0, hv * 0.9, c.col('#5a636c'));
  });
}

/** Foundry moulding shop with a riveted iron cupola furnace, charging ramp and ladle crane. */
function buildCupolaFoundry(lot: Lot): void {
  const c = mk(lot, 223);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9a8f7c');
  const u0 = -hu * 0.86, u1 = hu * 0.3, v0 = -hv * 0.72, v1 = hv * 0.28, h = FLOOR_H * 1.5;
  const vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#7d4a3c'), { top: c.col('#6c6a66') });
  wins(c, u0, v0, u1, v1, Y0, 1, [0, 3], { bays: 5, winH: 0.075, wFrac: 0.55, lintel: c.col('#d9cfb6') });
  // flat, soot-dark roof with a stepped clerestory monitor (no gable, so it reads apart from the boiler house)
  roofEdge(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, Y0 + h + 0.003, 0.02, c.col('#c8442f'));
  const mu0 = u0 + 0.1, mu1 = u1 - 0.1;
  f.rbox(s, mu0, vm - 0.07, mu1, vm + 0.07, Y0 + h, 0.07, c.col('#9aa3ab'), { top: c.col('#6c7783') });
  glass(c, (mu0 + mu1) / 2, vm + 0.07, 0, 1, -(mu1 - mu0) / 2 + 0.02, (mu1 - mu0) / 2 - 0.02, Y0 + h + 0.014, Y0 + h + 0.058, '#8fb4c8', 0.004);
  glass(c, (mu0 + mu1) / 2, vm - 0.07, 0, -1, -(mu1 - mu0) / 2 + 0.02, (mu1 - mu0) / 2 - 0.02, Y0 + h + 0.014, Y0 + h + 0.058, '#8fb4c8', 0.004);
  // cupola furnace: rusty iron shell on legs, spark-arrestor hood, charging platform and ramp
  const cu = hu * 0.58, cv = -hv * 0.18, ch = 0.4 * k;
  for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(f.b.m, cu + du * 0.045, Y0, cv + dv * 0.045, 0.014, 0.05, 0.014, c.col('#7d848c'));
  f.cyl(s, cu, Y0 + 0.05, cv, 0.062, ch, c.col('#9a6a54'), 10, 0.062, c.col('#7a5a48'));
  for (const t of [0.25, 0.55, 0.8]) f.cyl(s, cu, Y0 + 0.05 + ch * t, cv, 0.066, 0.01, c.col('#6f7882'), 10);
  f.cyl(s, cu, Y0 + 0.05 + ch, cv, 0.07, 0.04, c.col('#7e8791'), 10, 0.03, c.col('#4a5058'));
  f.cyl(s, cu, Y0 + 0.09 + ch, cv, 0.036, 0.07, c.col('#8f98a2'), 8, 0.03, c.col('#3f444a'));
  f.rbox(f.b.m, cu - 0.1, cv + 0.07, cu + 0.1, cv + 0.12, Y0 + 0.05 + ch * 0.62, 0.008, c.col('#8e99a4'));
  incline(c, [cu + 0.05, Y0 + 0.05 + ch * 0.62, cv + 0.12], [cu + 0.05, Y0 + 0.004, hv * 0.78], '#8a949e');
  incline(c, [cu - 0.05, Y0 + 0.05 + ch * 0.62, cv + 0.12], [cu - 0.05, Y0 + 0.004, hv * 0.78], '#8a949e');
  // charging house on the platform, with a lit hatch
  const chy = Y0 + 0.05 + ch * 0.62;
  f.rbox(s, cu - 0.09, cv + 0.075, cu + 0.09, cv + 0.118, chy + 0.006, 0.05, c.col('#a85a42'), { top: c.col('#c8442f') });
  glow(c, cu, chy + 0.02, cv + 0.118, 0.06, 0.022, 0.012, '#ffb454');
  glow(c, cu, Y0 + 0.06, cv + 0.066, 0.034, 0.028, 0.014, '#ff8f2e');
  // ladle crane post and slag heap
  f.cyl(f.b.m, hu * 0.2, Y0, hv * 0.55, 0.01, 0.2, c.col('#7d848c'), 6);
  f.rbox(f.b.m, hu * 0.2 - 0.14, hv * 0.55 - 0.005, hu * 0.2 + 0.01, hv * 0.55 + 0.005, Y0 + 0.2, 0.01, c.col('#d9a638'));
  f.dome(s, hu * 0.74, Y0, hv * 0.72, 0.1, c.col('#6c6a66'), 9, 3, 0.5);
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 4; i++) f.box(f.b.s, -hu * 0.6 + i * 0.09, Y0, hv * 0.62, 0.06, 0.022, 0.05, c.col('#c9b896'));
    propCart(f, -hu * 0.1, hv * 0.84, Y0, c.col('#7a5a3c'), c.col('#4f5359'));
    lampPost(f, hu * 0.42, hv * 0.82, Y0, 0.1, c.on);
  });
  // stacked pig iron, moulding flasks and coke bins, with windows along the back
  detail(f, () => {
    rearRow(c, u0, u1, v0, Y0 + 0.04, Y0 + 0.105, 5);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4 - i; j++) f.box(f.b.m, -hu * 0.82 + j * 0.036 + i * 0.018, Y0 + i * 0.014, hv * 0.46, 0.028, 0.013, 0.08, c.col(i % 2 ? '#6f7882' : '#8a949e'), { noBottom: true });
    for (let i = 0; i < 3; i++) f.box(f.b.s, -hu * 0.34 + i * 0.075, Y0, hv * 0.46, 0.056, 0.02 + i * 0.007, 0.05, c.col('#8c6a44'), { top: c.col('#3f3a34'), noBottom: true });
    drums(f, hu * 0.8, Y0, hv * 0.16, 3, c.col('#7a5a48'), false);
  });
}

/** Stone blast furnace with hot-blast stoves, a skip incline from the ore bins and an iron cast house. */
function buildBlastFurnaceWorks(lot: Lot): void {
  const c = mk(lot, 227);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#80796d');
  const stone = '#a79f8f';
  const fu = -hu * 0.3, fv = -hv * 0.2;
  // furnace stack: battered tiers of coursed stone
  let y = Y0;
  for (let i = 0; i < 4; i++) {
    const w = 0.22 - 0.034 * i, hh = 0.115 * k;
    f.box(s, fu, y, fv, w, hh, w, c.col(i % 2 ? '#b3ab9a' : stone), { top: c.col('#c9c1ae') });
    y += hh;
  }
  f.cyl(s, fu, y, fv, 0.05, 0.05, c.col('#8a7566'), 8, 0.022, c.col('#4a5058'));
  f.rbox(f.b.m, fu - 0.085, fv - 0.085, fu + 0.085, fv + 0.085, y - 0.012, 0.008, c.col('#8e99a4'));
  const topY = y + 0.05;
  // hot-blast stoves with domed tops and a downcomer
  for (const [su, sv] of [[hu * 0.5, -hv * 0.58], [hu * 0.5, -hv * 0.12]] as Array<[number, number]>) {
    f.cyl(s, su, Y0, sv, 0.065, 0.52 * k, c.col('#b0584a'), 10, 0.065, c.col('#8f4c42'));
    f.dome(s, su, Y0 + 0.52 * k, sv, 0.065, c.col('#9a8f86'), 10, 3, 0.6);
    f.cyl(s, su, Y0 + 0.3 * k, sv, 0.069, 0.012, c.col('#6f7882'), 10);
  }
  incline(c, [fu + 0.04, topY - 0.02, fv], [hu * 0.5, Y0 + 0.5 * k, -hv * 0.35], '#9aa3ab', 0.009);
  // skip incline from the ore bins behind
  incline(c, [fu - 0.035, topY - 0.02, fv - 0.06], [fu - 0.035, Y0 + 0.06, -hv * 0.86], '#8a949e', 0.006);
  incline(c, [fu + 0.035, topY - 0.02, fv - 0.06], [fu + 0.035, Y0 + 0.06, -hv * 0.86], '#8a949e', 0.006);
  for (let i = 0; i < 4; i++) f.rbox(s, -hu * 0.86 + i * 0.22 * hu, -hv * 0.9, -hu * 0.86 + i * 0.22 * hu + 0.08, -hv * 0.72, Y0, 0.07, c.col(i % 2 ? '#9d6b4a' : '#b0846a'), { top: c.col('#5f646b') });
  // cast house with a glowing tap hole and a slag heap
  const cu0 = -hu * 0.8, cu1 = hu * 0.12, cv0 = hv * 0.2, cv1 = hv * 0.62, ch = FLOOR_H * 1.3;
  f.rbox(s, cu0, cv0, cu1, cv1, Y0, ch, c.col('#b9ae98'), { top: c.col('#8f8a80') });
  f.gable(s, (cu0 + cu1) / 2, Y0 + ch, (cv0 + cv1) / 2, cu1 - cu0, cv1 - cv0, 0.06, c.col('#6c7783'), true, 0.016);
  wins(c, cu0, cv0, cu1, cv1, Y0, 1, [0, 3], { bays: 4, winH: 0.06, wFrac: 0.5 });
  f.box(s, fu, Y0, cv1 + 0.006, 0.07, 0.07, 0.012, c.col('#5c6670'));
  glow(c, fu, Y0 + 0.008, cv1 + 0.014, 0.04, 0.045, 0.006, '#ff8a2a');
  f.dome(s, hu * 0.6, Y0, hv * 0.62, 0.11, c.col('#6f6c68'), 9, 3, 0.5);
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.25, hv * 0.8, Y0, c.col('#7a5a3c'), c.col('#4f5359'));
    lampPost(f, -hu * 0.82, hv * 0.82, Y0, 0.1, c.on);
  });
  // ironstone heaps, pig bars laid out to cool and cast-house windows
  detail(f, () => {
    rearRow(c, cu0, cu1, cv0, Y0 + 0.04, Y0 + 0.095, 4);
    for (let i = 0; i < 6; i++) f.box(f.b.m, hu * 0.26 + i * 0.03, Y0, hv * 0.38, 0.017, 0.011, 0.09, c.col(i % 2 ? '#7d848c' : '#9aa3ab'), { noBottom: true });
    f.dome(f.b.s, hu * 0.78, Y0, hv * 0.24, 0.055, c.col('#8a5a46'), 7, 3, 0.6);
    f.dome(f.b.s, hu * 0.72, Y0, hv * 0.06, 0.038, c.col('#9a6a50'), 6, 2, 0.6);
    drums(f, -hu * 0.5, Y0, hv * 0.76, 4, c.col('#5c6670'), true);
    crateStack(f, -hu * 0.2, Y0, hv * 0.74, 3, c.col('#8c6a44'));
  });
}

/** Glassworks: a tall brick cone furnace with hooped shell and glowing arches, pot-house and annealing shed. */
function buildGlassworksCone(lot: Lot): void {
  const c = mk(lot, 229);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#968c7a');
  const cu = -hu * 0.36, cv = -hv * 0.16;
  const brick = '#b4624a';
  f.cyl(s, cu, Y0, cv, 0.22, 0.15 * k, c.col(brick), 14, 0.18, c.col('#8f8a80'));
  f.cyl(s, cu, Y0 + 0.15 * k, cv, 0.18, 0.28 * k, c.col('#bd7058'), 14, 0.095, c.col('#8f8a80'));
  f.cyl(s, cu, Y0 + 0.43 * k, cv, 0.095, 0.16 * k, c.col(brick), 14, 0.078, c.col('#3f444a'));
  for (const t of [0.04, 0.12, 0.24, 0.37, 0.5]) {
    const r = t < 0.15 ? 0.22 - 0.04 * (t / 0.15) : t < 0.43 ? 0.18 - 0.085 * ((t - 0.15) / 0.28) : 0.095 - 0.017 * ((t - 0.43) / 0.16);
    f.cyl(s, cu, Y0 + t * k, cv, r * 1.045, 0.012, c.col('#6f7882'), 14);
  }
  f.cyl(s, cu, Y0 + 0.545 * k, cv, 0.094, 0.02, c.col('#d9cfb6'), 14);
  // glowing furnace arches around the base
  for (const a of [60, 90, 120]) {
    const rad = (a * Math.PI) / 180;
    glow(c, cu + Math.cos(rad) * 0.215, Y0 + 0.012, cv + Math.sin(rad) * 0.215, 0.04, 0.045, 0.02, '#ff8f2e');
  }
  // pot-house range and a long annealing lehr
  const pu0 = hu * 0.1, pu1 = hu * 0.86, pv0 = -hv * 0.78, pv1 = hv * 0.1, ph = FLOOR_H * 1.7;
  f.rbox(s, pu0, pv0, pu1, pv1, Y0, ph, c.col('#bd8a62'), { top: c.col('#8f8a80') });
  f.gable(s, (pu0 + pu1) / 2, Y0 + ph, (pv0 + pv1) / 2, pu1 - pu0, pv1 - pv0, 0.08, c.col('#6c7783'), false, 0.016);
  wins(c, pu0, pv0, pu1, pv1, Y0, 1, [0, 3], { bays: 4, winH: 0.09, wFrac: 0.5, lintel: c.col('#e0d6bd') });
  const lu0 = -hu * 0.84, lu1 = hu * 0.1, lv0 = hv * 0.34, lv1 = hv * 0.62;
  f.rbox(s, lu0, lv0, lu1, lv1, Y0, FLOOR_H * 1.1, c.col('#b4624a'), { top: c.col('#8f8a80') });
  f.gable(s, (lu0 + lu1) / 2, Y0 + FLOOR_H * 1.1, (lv0 + lv1) / 2, lu1 - lu0, lv1 - lv0, 0.045, c.col('#7d8791'), true, 0.014);
  glow(c, -hu * 0.4, Y0 + 0.02, lv1 + 0.01, 0.05, 0.04, 0.008, '#ffb454');
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 3; i++) f.box(f.b.s, hu * 0.2 + i * 0.07, Y0, hv * 0.42, 0.05, 0.04, 0.05, c.col('#cdb77a'));
    lorry(f, hu * 0.5, hv * 0.72, Y0, true, c.col('#7a6a4e'), c.col('#e4dccb'));
    lampPost(f, -hu * 0.82, hv * 0.84, Y0, 0.1, c.on);
  });
  // straw-packed crates, casks and a timber rail round the yard
  detail(f, () => {
    sacks(f, -hu * 0.76, Y0, hv * 0.62, 4, c.col('#d8c58a'));
    crateStack(f, hu * 0.64, Y0, hv * 0.5, 4, c.col('#b98e58'));
    drums(f, hu * 0.56, Y0, hv * 0.72, 3, c.col('#8c6a44'), true);
    rail(f, -hu * 0.88, -hu * 0.42, Y0, hv * 0.88, c.col('#7a5a3c'));
  });
}

/** One bottle kiln: belly, shoulder and neck, with iron hoops and glowing fire-mouths. */
function bottleKiln(c: C, u: number, v: number, r: number, h: number, hex: string): void {
  const f = c.f, s = f.b.s;
  f.cyl(s, u, Y0, v, r, h * 0.4, c.col(hex), 12, r * 0.96, c.col('#8f8a80'));
  f.cyl(s, u, Y0 + h * 0.4, v, r * 0.96, h * 0.24, c.col(hex), 12, r * 0.5, c.col('#8f8a80'));
  f.cyl(s, u, Y0 + h * 0.64, v, r * 0.5, h * 0.36, c.col(hex), 10, r * 0.4, c.col('#3f444a'));
  for (const t of [0.12, 0.3]) f.cyl(s, u, Y0 + h * t, v, r * 1.03, 0.01, c.col('#6f7882'), 12);
  f.cyl(s, u, Y0 + h - 0.03, v, r * 0.5, 0.014, c.col('#d9cfb6'), 10);
  for (const a of [70, 110]) {
    const rad = (a * Math.PI) / 180;
    glow(c, u + Math.cos(rad) * r, Y0 + 0.006, v + Math.sin(rad) * r, 0.03, 0.034, 0.016, '#ff8f2e');
  }
}

/** Staffordshire-style potteries: three bottle kilns in a courtyard framed by gabled workshop ranges. */
function buildBottleKilnPotteries(lot: Lot): void {
  const c = mk(lot, 233);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8d8576');
  bottleKiln(c, -hu * 0.12, -hv * 0.18, 0.12, 0.34 * k, '#b8603f');
  bottleKiln(c, hu * 0.34, -hv * 0.1, 0.095, 0.27 * k, '#c06c48');
  bottleKiln(c, -hu * 0.02, hv * 0.28, 0.08, 0.22 * k, '#ad5a3c');
  const wall = c.col('#c28a62'), roof = c.col('#6f7a86');
  // left, back and right workshop ranges
  const ranges: Array<[number, number, number, number, boolean]> = [
    [-hu * 0.86, -hv * 0.78, -hu * 0.56, hv * 0.5, false],
    [-hu * 0.56, -hv * 0.86, hu * 0.86, -hv * 0.6, true],
    [hu * 0.58, -hv * 0.6, hu * 0.86, hv * 0.5, false],
  ];
  for (const [a0, b0, a1, b1, ridgeU] of ranges) {
    f.rbox(s, a0, b0, a1, b1, Y0, FLOOR_H * 1.35, wall, { top: c.col('#8f8a80') });
    f.gable(s, (a0 + a1) / 2, Y0 + FLOOR_H * 1.35, (b0 + b1) / 2, a1 - a0, b1 - b0, 0.06, roof, ridgeU, 0.014);
  }
  wins(c, -hu * 0.86, -hv * 0.78, -hu * 0.56, hv * 0.5, Y0, 1, [3], { bays: 5, winH: 0.07, wFrac: 0.5 });
  wins(c, -hu * 0.56, -hv * 0.86, hu * 0.86, -hv * 0.6, Y0, 1, [0], { bays: 6, winH: 0.07, wFrac: 0.5 });
  wins(c, hu * 0.58, -hv * 0.6, hu * 0.86, hv * 0.5, Y0, 1, [1], { bays: 5, winH: 0.07, wFrac: 0.5 });
  // gate piers and a low frontage wall
  for (const gu of [-hu * 0.18, hu * 0.18]) f.box(s, gu, Y0, hv * 0.78, 0.04, 0.12, 0.04, c.col('#d9cfb6'), { top: c.col('#e8dfc9') });
  f.rbox(s, -hu * 0.86, hv * 0.76, -hu * 0.2, hv * 0.8, Y0, 0.045, c.col('#b4624a'));
  f.rbox(s, hu * 0.2, hv * 0.76, hu * 0.86, hv * 0.8, Y0, 0.045, c.col('#b4624a'));
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 3; i++) f.cyl(f.b.s, hu * 0.58 - i * 0.05, Y0, hv * 0.58, 0.02, 0.05, c.col('#d9c8a4'), 6);
    propCart(f, -hu * 0.4, hv * 0.52, Y0, c.col('#7a5a3c'), c.col('#c9b896'));
    lampPost(f, hu * 0.46, hv * 0.7, Y0, 0.09, c.on);
  });
}

/** Timber-hoisted flour mill: tall brick block with a taking-in hoist, slate roof and a row of timber grain bins. */
function buildHoistFlourMill(lot: Lot): void {
  const c = mk(lot, 239);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8f877a');
  const u0 = -hu * 0.84, u1 = -hu * 0.04, v0 = -hv * 0.5, v1 = hv * 0.42, h = FLOOR_H * 4.3;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#b8704e'), { top: c.col('#8f8a80') });
  wins(c, u0, v0, u1, v1, Y0, 4, [0, 1, 3], { bays: 3, winH: 0.06, wFrac: 0.42, lintel: c.col('#e0d6bd'), sill: c.col('#e0d6bd') });
  f.gable(s, um, Y0 + h, vm, u1 - u0, v1 - v0, 0.12, c.col('#6c7783'), false, 0.02);
  // taking-in hoist housing and projecting beam
  f.rbox(s, um - 0.05, v1 - 0.02, um + 0.05, v1 + 0.05, Y0 + h - 0.02, 0.1, c.col('#d8cbb0'), { top: c.col('#6c7783') });
  f.rbox(f.b.m, um - 0.006, v1 + 0.05, um + 0.006, v1 + 0.11, Y0 + h + 0.05, 0.012, c.col('#6b4e34'));
  f.box(f.b.m, um, Y0 + h - 0.05, v1 + 0.105, 0.004, 0.1, 0.004, c.col('#5c6670'));
  f.box(s, um, Y0 + h - 0.062, v1 + 0.105, 0.022, 0.014, 0.022, c.col('#8c6a44'));
  signBoard(f, um, v1, 0, 1, -0.14, 0.14, Y0 + h * 0.5, Y0 + h * 0.58, c.col('#e8dfc9'), c.col('#7a2f26'), 6, 0.009);
  // timber grain bins with conical roofs
  const bu = hu * 0.52;
  for (let i = 0; i < 3; i++) {
    const bv = -hv * 0.5 + i * hv * 0.5;
    f.cyl(s, bu, Y0, bv, 0.1, 0.3 * k, c.col('#b8935e'), 8, 0.1, c.col('#6c7783'));
    f.cyl(s, bu, Y0 + 0.3 * k, bv, 0.112, 0.07, c.col('#6c7783'), 8, 0.012);
    f.cyl(s, bu, Y0 + 0.14 * k, bv, 0.104, 0.01, c.col('#5c6670'), 8);
  }
  incline(c, [u1, Y0 + h * 0.8, -hv * 0.1], [bu - 0.05, Y0 + 0.3 * k + 0.05, -hv * 0.1], '#8e99a4');
  cycloneCollector(c, hu * 0.2, -hv * 0.2, Y0, '#d3dae0', hu * 0.44, -hv * 0.2, Y0 + 0.14);
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.4, hv * 0.7, Y0, c.col('#7a5a3c'), c.col('#e8dfc9'));
    for (let i = 0; i < 4; i++) f.box(f.b.s, hu * 0.1 + (i % 2) * 0.05, Y0 + (i >> 1) * 0.02, hv * 0.62, 0.045, 0.02, 0.03, c.col('#e8dfc9'));
    propBollards(f, [[bu - 0.12, hv * 0.56], [bu + 0.12, hv * 0.56]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.6, hv * 0.78, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Victorian tower brewery: cream brewhouse with a copper hipped roof and ventilator, plus open copper kettles. */
function buildCopperKettleBrewhouse(lot: Lot): void {
  const c = mk(lot, 241);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8d8678');
  const u0 = -hu * 0.8, u1 = hu * 0.2, v0 = -hv * 0.7, v1 = hv * 0.3, h = FLOOR_H * 3.2;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#dcccaa'), { top: c.col('#9a948a') });
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0 + h - 0.02, 0.024, c.col('#efe6d0'));
  wins(c, u0, v0, u1, v1, Y0, 3, [0, 1, 3], { bays: 4, winH: 0.07, wFrac: 0.4, lintel: c.col('#a8503c'), sill: c.col('#efe6d0') });
  f.hip(s, um, Y0 + h + 0.004, vm, u1 - u0 + 0.03, v1 - v0 + 0.03, 0.14, c.col('#c27850'));
  // louvred ventilator cowl on the ridge
  f.box(s, um, Y0 + h + 0.1, vm, 0.07, 0.05, 0.07, c.col('#b8683f'), { top: c.col('#d9946a') });
  f.cyl(s, um, Y0 + h + 0.15, vm, 0.04, 0.04, c.col('#d08a58'), 8, 0.004);
  // brick chimney behind
  shaft(c, u1 - 0.05, v0 + 0.06, Y0 + h * 0.6, 0.62 * k, 0.034, 0.024, '#a8503c', '#3f444a', [0.5], '#dccfb4', 8);
  // open copper kettles on a stone stage
  const ku = hu * 0.56;
  f.rbox(s, hu * 0.3, -hv * 0.4, hu * 0.86, hv * 0.3, Y0, 0.05, c.col('#bdb29a'), { top: c.col('#d3c9b3') });
  for (const kv of [-hv * 0.22, hv * 0.12]) {
    f.cyl(f.b.m, ku, Y0 + 0.05, kv, 0.085, 0.09, c.col('#c0724a'), 12, 0.085, c.col('#d08a58'));
    f.dome(f.b.m, ku, Y0 + 0.14, kv, 0.085, c.col('#d4905c'), 12, 4, 0.7);
    f.cyl(f.b.m, ku, Y0 + 0.19, kv, 0.018, 0.06, c.col('#c0724a'), 8, 0.012);
  }
  glow(c, ku, Y0 + 0.052, hv * 0.3 + 0.006, 0.06, 0.03, 0.01, '#ffa24a');
  pipeBridge(c, u1, -hv * 0.2, ku - 0.08, -hv * 0.2, Y0, 0.14, '#c0724a', '#d08a58');
  barrelStack(c, -hu * 0.5, hv * 0.62, Y0, 3);
  barrelStack(c, -hu * 0.1, hv * 0.7, Y0, 4);
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.5, hv * 0.72, Y0, true, c.col('#8c3a2e'), c.col('#e4dccb'));
    propBollards(f, [[hu * 0.3, hv * 0.34], [hu * 0.82, hv * 0.34]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.8, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Malt house: three square kiln towers with pyramidal roofs and lantern vents over a long floor maltings. */
function buildMaltHouseKilns(lot: Lot): void {
  const c = mk(lot, 251);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#8f8779');
  const heights = [0.3, 0.38, 0.27];
  for (let i = 0; i < 3; i++) {
    const ku = -hu * 0.58 + i * hu * 0.58, kv = -hv * 0.5, w = 0.21, h = heights[i];
    f.box(s, ku, Y0, kv, w, h, w, c.col('#b9714f'), { top: c.col('#8f8a80') });
    f.box(s, ku, Y0 + h - 0.02, kv, w + 0.02, 0.022, w + 0.02, c.col('#e0d6bd'));
    f.hip(s, ku, Y0 + h, kv, w + 0.03, w + 0.03, 0.15, c.col(i === 1 ? '#7c8792' : '#6c7783'));
    // lantern vent and cowl at the apex
    f.box(s, ku, Y0 + h + 0.12, kv, 0.04, 0.05, 0.04, c.col('#5f6a76'), { top: c.col('#8f98a2') });
    f.hip(s, ku, Y0 + h + 0.17, kv, 0.06, 0.06, 0.035, c.col('#7c8792'));
    for (const side of [0, 1, 2, 3]) {
      const nu = side === 1 ? 1 : side === 3 ? -1 : 0, nv = side === 0 ? 1 : side === 2 ? -1 : 0;
      f.face(s, ku + nu * w / 2, kv + nv * w / 2, nu, nv, -0.025, 0.025, Y0 + h * 0.55, Y0 + h * 0.8, c.col('#6c4a36'), 0, 0.004);
    }
  }
  // floor maltings
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.18, v1 = hv * 0.58, h = FLOOR_H * 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#c4784f'), { top: c.col('#8f8a80') });
  wins(c, u0, v0, u1, v1, Y0, 2, [0], { bays: 9, winH: 0.05, wFrac: 0.4, lintel: c.col('#e0d6bd') }, FLOOR_H * 0.9);
  wins(c, u0, v0, u1, v1, Y0, 2, [1, 3], { bays: 4, winH: 0.05, wFrac: 0.4 }, FLOOR_H * 0.9);
  f.gable(s, 0, Y0 + h, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.08, c.col('#7a8590'), true, 0.016);
  glow(c, -hu * 0.58, Y0 + 0.01, -hv * 0.5 + 0.106, 0.05, 0.04, 0.01, '#ffa24a');
  dockCanopy(c, -hu * 0.35, hu * 0.35, v1, 0.05, Y0 + 0.095, '#7a8590', '#e0d6bd');
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 5; i++) f.box(f.b.s, -hu * 0.5 + i * 0.07, Y0, hv * 0.72, 0.04, 0.026, 0.03, c.col('#d8c58a'));
    propBollards(f, [[-hu * 0.4, hv * 0.64], [hu * 0.4, hv * 0.64]], Y0, c.col('#5a636c'));
    lorry(f, hu * 0.4, hv * 0.76, Y0, true, c.col('#6f7f58'), c.col('#e4dccb'));
    lampPost(f, hu * 0.8, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
  // barley sacks on the dock, casks by the end wall and windows to the back of the floors
  detail(f, () => {
    rearRow(c, u0, u1, v0, Y0 + 0.035, Y0 + 0.085, 7);
    sacks(f, -hu * 0.12, Y0, hv * 0.69, 5, c.col('#d8c58a'));
    drums(f, -hu * 0.84, Y0, hv * 0.62, 4, c.col('#8c6a44'), true);
    crateStack(f, hu * 0.7, Y0, hv * 0.66, 3, c.col('#a8844f'));
  });
}

/** Whisky bonded warehouses: three gabled rickhouses with slit windows, barrel yards, a rail spur and a still house. */
function buildRickhouseDistillery(lot: Lot): void {
  const c = mk(lot, 257);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#8b8477');
  const hs = [0.25, 0.31, 0.25];
  for (let i = 0; i < 3; i++) {
    const cu = -hu * 0.56 + i * hu * 0.56, a0 = cu - 0.12, a1 = cu + 0.12, b0 = -hv * 0.82, b1 = hv * 0.16;
    f.rbox(s, a0, b0, a1, b1, Y0, hs[i], c.col(i === 1 ? '#8e5c4a' : '#9a6652'), { top: c.col('#8f8a80') });
    wins(c, a0, b0, a1, b1, Y0, 3, [1, 3], { bays: 7, winH: 0.032, wFrac: 0.3 }, hs[i] / 3.1);
    wins(c, a0, b0, a1, b1, Y0, 3, [0], { bays: 2, winH: 0.032, wFrac: 0.3 }, hs[i] / 3.1);
    f.gable(s, cu, Y0 + hs[i], (b0 + b1) / 2, a1 - a0, b1 - b0, 0.07, c.col('#8a949e'), false, 0.014);
    f.rbox(f.b.m, cu - 0.006, b0 + 0.04, cu + 0.006, b1 - 0.04, Y0 + hs[i] + 0.068, 0.012, c.col('#6c7783'));
  }
  // still house with copper pot stills
  f.rbox(s, hu * 0.3, hv * 0.34, hu * 0.86, hv * 0.8, Y0, FLOOR_H * 1.6, c.col('#c6b794'), { top: c.col('#8f8a80') });
  f.hip(s, hu * 0.58, Y0 + FLOOR_H * 1.6, hv * 0.57, hu * 0.56 + 0.03, hv * 0.46 + 0.03, 0.08, c.col('#7a8590'));
  for (const su of [hu * 0.46, hu * 0.7]) {
    f.dome(f.b.m, su, Y0 + FLOOR_H * 1.6 + 0.07, hv * 0.57, 0.032, c.col('#d08a58'), 8, 3, 1);
  }
  wins(c, hu * 0.3, hv * 0.34, hu * 0.86, hv * 0.8, Y0, 1, [0, 3], { bays: 3, winH: 0.07, wFrac: 0.45 });
  glow(c, hu * 0.58, Y0 + 0.012, hv * 0.8 + 0.008, 0.045, 0.04, 0.008, '#ffa24a');
  track(c, -hu * 0.86, hv * 0.22, hu * 0.24, hv * 0.3, true);
  barrelStack(c, -hu * 0.5, hv * 0.58, Y0, 4);
  barrelStack(c, -hu * 0.05, hv * 0.62, Y0, 3);
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 3; i++) f.box(f.b.s, -hu * 0.74 + i * 0.12, Y0 + 0.0065, hv * 0.26, 0.09, 0.03, 0.038, c.col('#7a5a3c'));
    propBollards(f, [[-hu * 0.64, hv * 0.74], [hu * 0.1, hv * 0.74]], Y0, c.col('#5a636c'));
    lampPost(f, -hu * 0.82, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, hu * 0.84, hv * 0.18, 0.22);
}

/** Sugar refinery: a six-storey brick block with a louvred top floor and sugar-loaf finial, pan house and quay crane. */
function buildSugarRefineryBlock(lot: Lot): void {
  const c = mk(lot, 263);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8d867a');
  const u0 = -hu * 0.58, u1 = hu * 0.34, v0 = -hv * 0.5, v1 = hv * 0.3, fl = 5, h = FLOOR_H * fl;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#b86a4e'), { top: c.col('#8f8a80') });
  for (const pu of [u0 + 0.015, u1 - 0.015, um]) f.box(s, pu, Y0, v1 + 0.005, 0.02, h, 0.01, c.col('#e0d6bd'));
  wins(c, u0, v0, u1, v1, Y0, fl, [0, 1, 3], { bays: 4, winH: 0.055, wFrac: 0.38, lintel: c.col('#e0d6bd') });
  // louvred drying storey and hip roof with a sugar-loaf finial
  f.rbox(s, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h, 0.11, c.col('#8c6a44'), { top: c.col('#6c4a36') });
  for (let i = 0; i < 4; i++) {
    const yy = Y0 + h + 0.014 + i * 0.024;
    f.face(s, um, v1 - 0.01, 0, 1, -(u1 - u0) / 2 + 0.03, (u1 - u0) / 2 - 0.03, yy, yy + 0.012, c.col('#5a3d2c'), 0, 0.004);
  }
  f.hip(s, um, Y0 + h + 0.11, vm, u1 - u0 + 0.02, v1 - v0 + 0.02, 0.12, c.col('#6c7783'));
  f.cyl(s, um, Y0 + h + 0.23, vm, 0.03, 0.09, c.col('#f2efe6'), 10, 0.004);
  signBoard(f, um, v1, 0, 1, -0.12, 0.12, Y0 + FLOOR_H * 0.5, Y0 + FLOOR_H * 0.8, c.col('#efe6d0'), c.col('#7a2f26'), 6, 0.009);
  // pan house with a lantern roof
  const pu0 = hu * 0.34, pu1 = hu * 0.86, pv0 = -hv * 0.5, pv1 = hv * 0.1, ph = FLOOR_H * 2.2;
  f.rbox(s, pu0, pv0, pu1, pv1, Y0, ph, c.col('#c47a58'), { top: c.col('#8f8a80') });
  f.rbox(s, pu0 + 0.05, pv0 + 0.08, pu1 - 0.05, pv1 - 0.08, Y0 + ph, 0.05, c.col('#8f98a2'), { top: c.col('#6c7783') });
  glass(c, (pu0 + pu1) / 2, pv1 - 0.08, 0, 1, -(pu1 - pu0) / 2 + 0.07, (pu1 - pu0) / 2 - 0.07, Y0 + ph + 0.01, Y0 + ph + 0.045, '#8fb4c8');
  wins(c, pu0, pv0, pu1, pv1, Y0, 2, [0, 1], { bays: 3, winH: 0.06, wFrac: 0.4 }, FLOOR_H);
  shaft(c, hu * 0.6, -hv * 0.8, Y0 + ph, 0.55 * k, 0.03, 0.021, '#a8503c', '#3f444a', [0.45], '#dccfb4', 8);
  // quay crane
  f.cyl(f.b.m, -hu * 0.72, Y0, hv * 0.66, 0.012, 0.26, c.col('#7d848c'), 6);
  incline(c, [-hu * 0.72, Y0 + 0.24, hv * 0.66], [-hu * 0.72 + 0.24, Y0 + 0.3, hv * 0.66], '#d9a638', 0.007);
  glow(c, hu * 0.2, Y0 + 0.02, v1 + 0.01, 0.05, 0.04, 0.008, '#ffb454');
  dockCanopy(c, u0 + 0.05, u1 - 0.05, v1, 0.05, Y0 + 0.095, '#6c7783', '#e0d6bd');
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 5; i++) f.box(f.b.s, hu * 0.1 + (i % 3) * 0.05, Y0 + (i / 3 >= 1 ? 0.022 : 0), hv * 0.6, 0.045, 0.022, 0.035, c.col('#e8dfc9'));
    propBollards(f, [[-hu * 0.64, hv * 0.72], [hu * 0.02, hv * 0.72]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.74, hv * 0.78, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/* ============================================================================================ */
/* AGE II (minEra 2-3): thirteen steam-, rail- and early-assembly-line works                    */
/* ============================================================================================ */

/** Lancashire weaving shed: a sawtooth north-light roof over brick walls, with a square Italianate mill chimney. */
function buildSawtoothWeavingShed(lot: Lot): void {
  const c = mk(lot, 269);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#938b7d');
  const u0 = -hu * 0.86, u1 = hu * 0.6, v0 = -hv * 0.8, v1 = hv * 0.5, h = FLOOR_H * 1.15;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#b0603f'), { top: c.col('#8f8a80') });
  wins(c, u0, v0, u1, v1, Y0, 1, [0, 3], { bays: 8, winH: 0.06, wFrac: 0.5, lintel: c.col('#e0d6bd'), sill: c.col('#e0d6bd') });
  wins(c, u0, v0, u1, v1, Y0, 1, [1], { bays: 6, winH: 0.06, wFrac: 0.5 });
  sawtooth(c, u0, u1, v0, v1, Y0 + h, lot.w >= 2 ? 5 : 4, 0.075, '#7d8791', '#a65a3c');
  // engine / boiler house and the chimney
  f.rbox(s, hu * 0.6, -hv * 0.8, hu * 0.86, -hv * 0.34, Y0, FLOOR_H * 1.7, c.col('#a65a3c'), { top: c.col('#8f8a80') });
  f.gable(s, hu * 0.73, Y0 + FLOOR_H * 1.7, -hv * 0.57, hu * 0.26, hv * 0.46, 0.07, c.col('#6c7783'), false, 0.012);
  squareStack(c, hu * 0.73, -hv * 0.62, Y0 + FLOOR_H * 1.7, 0.75 * k, 0.07, 0.042, '#b0603f', '#e0d6bd');
  glow(c, hu * 0.73, Y0 + 0.012, -hv * 0.34 + 0.008, 0.04, 0.04, 0.008, '#ffa24a');
  // loading doors and a covered cart bay on the front
  f.rbox(s, -hu * 0.5, v1, -hu * 0.1, v1 + 0.06, Y0, 0.075, c.col('#6c7783'), { top: c.col('#8a949e') });
  dockCanopy(c, hu * 0.02, hu * 0.52, v1, 0.05, Y0 + 0.088, '#6c7783', '#e0d6bd');
  cycloneCollector(c, hu * 0.72, hv * 0.18, Y0, '#cfd6dc', hu * 0.6, hv * 0.18, Y0 + 0.09);
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 4; i++) f.box(f.b.s, hu * 0.14 + (i % 2) * 0.06, Y0 + (i >> 1) * 0.022, hv * 0.7, 0.05, 0.022, 0.035, c.col('#efe6d0'));
    propBollards(f, [[-hu * 0.52, v1 + 0.08], [-hu * 0.08, v1 + 0.08]], Y0, c.col('#5a636c'));
    lorry(f, -hu * 0.3, hv * 0.76, Y0, true, c.col('#51708a'), c.col('#e4dccb'));
    lampPost(f, hu * 0.6, hv * 0.82, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.2);
  // cloth bales by the doors and dye drums along the side
  detail(f, () => {
    rearRow(c, u0, u1, v0, Y0 + 0.035, Y0 + 0.09, 8);
    for (let i = 0; i < 5; i++) f.box(f.b.s, -hu * 0.82 + (i % 3) * 0.05, Y0 + (i > 2 ? 0.026 : 0), hv * 0.64, 0.042, 0.026, 0.04, c.col(['#c8455c', '#3f7fa6', '#e8b43a'][i % 3]), { noBottom: true });
    drums(f, hu * 0.72, Y0, hv * 0.4, 4, c.col('#3f6a8c'), false);
    crateStack(f, hu * 0.36, Y0, hv * 0.84, 3, c.col('#a8844f'));
    rail(f, -hu * 0.86, -hu * 0.56, Y0, hv * 0.88, c.col('#5a636c'));
  });
}

/** Jute mill: a four-storey brick block beside a tall bracketed campanile chimney, with a bale yard. */
function buildJuteMillCampanile(lot: Lot): void {
  const c = mk(lot, 271);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8e877b');
  const u0 = -hu * 0.84, u1 = hu * 0.3, v0 = -hv * 0.55, v1 = hv * 0.4, fl = 4, h = FLOOR_H * fl;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#a8503c'), { top: c.col('#8f8a80') });
  const wu1 = -hu * 0.4;
  for (let i = 0; i <= 4; i++) {
    const pu = u0 + ((u1 - u0) * i) / 4;
    if (pu < wu1 + 0.01) continue;
    f.box(s, Math.min(u1 - 0.008, Math.max(u0 + 0.008, pu)), Y0, v1 + 0.004, 0.016, h - 0.006, 0.008, c.col('#e0d6bd'));
  }
  // loading-arcade wing makes the plan an L: low teal-roofed range with dark arches on the street side
  const wu0 = u0 + 0.02, wv1 = v1 + 0.18, wh = FLOOR_H * 2;
  f.rbox(s, wu0, v1 - 0.01, wu1, wv1, Y0, wh, c.col('#c08a62'), { top: c.col('#2f7a74') });
  for (let i = 0; i < 4; i++) {
    const au = wu0 + 0.04 + i * ((wu1 - wu0 - 0.08) / 3);
    f.face(s, au, wv1, 0, 1, -0.022, 0.022, Y0, Y0 + 0.07, c.col('#3f444a'), 0, 0.004);
  }
  glow(c, (wu0 + wu1) / 2, Y0 + wh - 0.045, wv1, 0.1, 0.02, 0.012, '#ffb454');
  wins(c, u0, v0, u1, v1, Y0, fl, [0, 1, 3], { bays: 4, winH: 0.055, wFrac: 0.3, lintel: c.col('#e0d6bd') });
  f.rbox(s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, Y0 + h - 0.002, 0.024, c.col('#efe6d0'), { top: c.col('#d9cfb6') });
  f.gable(s, um, Y0 + h + 0.022, vm, u1 - u0 + 0.02, v1 - v0 + 0.02, 0.1, c.col('#4d6a86'), true, 0.016);
  // bell cupola on the ridge
  f.box(s, um, Y0 + h + 0.1, vm, 0.06, 0.05, 0.06, c.col('#efe6d0'), { top: c.col('#6c7783') });
  f.hip(s, um, Y0 + h + 0.15, vm, 0.07, 0.07, 0.04, c.col('#6c7783'));
  // Italianate campanile chimney: square shaft, arcaded belfry band, pyramid cap
  const cu = hu * 0.62, cv = -hv * 0.1;
  f.box(s, cu, Y0, cv, 0.14, 0.09, 0.14, c.col('#d3c9b3'), { top: c.col('#e0d6bd') });
  const top = squareStack(c, cu, cv, Y0 + 0.09, 0.92 * k, 0.1, 0.066, '#a8503c', '#e0d6bd', 5);
  f.box(s, cu, top, cv, 0.09, 0.05, 0.09, c.col('#8c3f30'), { top: c.col('#e0d6bd') });
  for (const [nu, nv] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
    f.face(s, cu + nu * 0.045, cv + nv * 0.045, nu, nv, -0.026, 0.026, top + 0.008, top + 0.042, c.col('#4e545c'), 0, 0.004);
  }
  f.dome(s, cu, top + 0.05, cv, 0.052, c.col('#2f7a74'), 10, 3, 1.0);
  f.cyl(s, cu, top + 0.05 + 0.052, cv, 0.006, 0.05, c.col('#d9a638'), 6, 0.002);
  // bale yard
  for (let i = 0; i < 6; i++) {
    f.box(s, hu * 0.05 + (i % 3) * 0.075, Y0 + (i >= 3 ? 1 : 0) * 0.034, hv * 0.66, 0.065, 0.034, 0.045, c.col(i % 2 ? '#b89a62' : '#c8ab72'), { top: c.col('#d6bd88') });
  }
  glow(c, -hu * 0.3, Y0 + 0.02, v1 + 0.012, 0.05, 0.04, 0.008, '#ffb454');
  detail(f, () => {
    if (boarded) return;
    lorry(f, -hu * 0.04, hv * 0.86, Y0, true, c.col('#5c7a58'), c.col('#e4dccb'));
    propCart(f, hu * 0.4, hv * 0.76, Y0, c.col('#7a5a3c'), c.col('#c8ab72'));
    propBollards(f, [[cu - 0.1, hv * 0.06], [cu + 0.1, hv * 0.06]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.82, hv * 0.82, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Dye works: a long brick hall, two louvred timber drying towers and a yard of coloured dye vats. */
function buildDyeWorksDryingTowers(lot: Lot): void {
  const c = mk(lot, 277);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8d867a');
  const u0 = -hu * 0.86, u1 = hu * 0.18, v0 = -hv * 0.76, v1 = hv * 0.08, h = FLOOR_H * 2.1;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#b4654a'), { top: c.col('#8f8a80') });
  wins(c, u0, v0, u1, v1, Y0, 2, [0, 3], { bays: 5, winH: 0.06, wFrac: 0.42, lintel: c.col('#e0d6bd'), sill: c.col('#e0d6bd') }, FLOOR_H * 0.95);
  f.gable(s, (u0 + u1) / 2, Y0 + h, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.09, c.col('#7d8791'), true, 0.016);
  // drying towers: slatted timber, hip roof and open lantern
  for (const [tu, tv, th] of [[hu * 0.56, -hv * 0.58, 0.52], [hu * 0.56, -hv * 0.08, 0.4]] as Array<[number, number, number]>) {
    const w = 0.17, hh = th * k;
    f.box(s, tu, Y0, tv, w, hh, w, c.col('#c9a46a'), { top: c.col('#8f8a80') });
    for (let i = 0; i < 8; i++) {
      const yy = Y0 + 0.04 + i * ((hh - 0.07) / 8);
      for (const [nu, nv] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
        f.face(s, tu + nu * w / 2, tv + nv * w / 2, nu, nv, -w / 2 + 0.012, w / 2 - 0.012, yy, yy + 0.016, c.col('#6c4a36'), 0, 0.004);
      }
    }
    f.hip(s, tu, Y0 + hh, tv, w + 0.03, w + 0.03, 0.1, c.col('#6c7783'));
    f.box(s, tu, Y0 + hh + 0.09, tv, 0.05, 0.05, 0.05, c.col('#c9a46a'), { top: c.col('#6c7783') });
  }
  // dye vats in two rows, each with its own colour liquor
  const liquors = ['#2f58a8', '#c23b3b', '#e0b32a', '#3f8f4a', '#7a4a9a', '#2f9aa0'];
  for (let i = 0; i < 6; i++) {
    const vu = -hu * 0.7 + (i % 3) * hu * 0.46, vv = hv * 0.42 + (i >> 1 >= 1 ? 0 : 0) + Math.floor(i / 3) * hv * 0.34;
    const pick = liquors[(i + stratifiedIndex(lot.tx, lot.ty, liquors.length, 3653)) % liquors.length];
    f.cyl(s, vu, Y0, vv, 0.065, 0.05, c.col('#8c6a44'), 10, 0.065, c.col(pick));
    f.cyl(s, vu, Y0 + 0.012, vv, 0.069, 0.01, c.col('#6f7882'), 10);
  }
  pipeBridge(c, u1, -hv * 0.3, hu * 0.48, -hv * 0.3, Y0, 0.16, '#8e99a4', '#c0724a');
  glow(c, hu * 0.56, Y0 + 0.012, -hv * 0.58 + 0.095, 0.04, 0.04, 0.008, '#ffa24a');
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 3; i++) f.box(f.b.s, hu * 0.5 + i * 0.05, Y0, hv * 0.6, 0.04, 0.05, 0.03, c.col(liquors[(i * 2) % 6]));
    propBollards(f, [[-hu * 0.76, hv * 0.32], [hu * 0.4, hv * 0.32]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.82, hv * 0.82, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Steel rolling mill: stepped high-bay and aisle sheds, a roller-table run-out with a glowing slab and a yard crane. */
function buildRollingMillHall(lot: Lot): void {
  const c = mk(lot, 281);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#8a8d8f');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = -hv * 0.1, h = FLOOR_H * 2.5;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#8f99a3'), { top: c.col('#7b838b') });
  f.gable(s, 0, Y0 + h, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.08, c.col('#a0a9b1'), true, 0.016);
  stripes(f, u0 + 0.03, u1 - 0.03, v0 + 0.02, v1 - 0.02, Y0 + h + 0.004, 9, 0.01, c.col('#7b838b'));
  wins(c, u0, v0, u1, v1, Y0 + 0.1, 1, [0], { bays: 9, winH: 0.07, wFrac: 0.6 }, FLOOR_H * 1.2);
  // lower aisle with a mono-pitch roof leaning on the high bay
  const a0 = v1, a1 = hv * 0.34, ah = FLOOR_H * 1.2;
  f.rbox(s, u0, a0, u1, a1, Y0, ah, c.col('#9ea7b0'), { top: c.col('#7b838b') });
  const ry = Y0 + ah;
  f.quad(s, [u0, ry, a1 + 0.012], [u1, ry, a1 + 0.012], [u1, ry + 0.04, a0], [u0, ry + 0.04, a0], c.col('#b2bac1'));
  f.tri(s, [u1, ry, a1 + 0.012], [u1, ry, a0], [u1, ry + 0.04, a0], c.col('#8f99a3'));
  f.tri(s, [u0, ry, a0], [u0, ry, a1 + 0.012], [u0, ry + 0.04, a0], c.col('#8f99a3'));
  wins(c, u0, a0, u1, a1, Y0, 1, [0], { bays: 8, winH: 0.05, wFrac: 0.55 });
  // roller-table run-out in front with a glowing slab, coils and a reheat-furnace stub stack
  const tv = hv * 0.6;
  f.rbox(s, -hu * 0.8, tv - 0.032, hu * 0.8, tv + 0.032, Y0, 0.012, c.col('#6f7882'), { top: c.col('#7f8992') });
  detail(f, () => {
    for (let i = 0; i < 13; i++) f.hcylV(f.b.m, tv - 0.032, tv + 0.032, -hu * 0.78 + i * ((hu * 1.56) / 12), Y0 + 0.018, 0.007, c.col('#a6aeb6'), 5, false);
  });
  glow(c, hu * 0.1, Y0 + 0.013, tv, hu * 0.5, 0.008, 0.034, '#ff6a24');
  for (let i = 0; i < 3; i++) {
    f.cyl(s, hu * 0.55 + i * 0.09, Y0, hv * 0.88 - 0.01, 0.034, 0.03, c.col('#c8d0d8'), 10, 0.034, c.col('#8f98a2'));
    if (i < 2) f.cyl(s, hu * 0.55 + i * 0.09, Y0 + 0.03, hv * 0.88 - 0.01, 0.034, 0.03, c.col('#b8c0c8'), 10, 0.034, c.col('#8f98a2'));
  }
  f.cyl(s, -hu * 0.7, Y0 + h * 0.4, v0 + 0.06, 0.03, 0.34, c.col('#a8503c'), 8, 0.024, c.col('#3f444a'));
  portal(c, -hu * 0.6, hu * 0.3, hv * 0.88 - 0.12, Y0, 0.2, 0.11);
  detail(f, () => {
    if (boarded) return;
    lampPost(f, hu * 0.82, hv * 0.84, Y0, 0.1, c.on);
    propBollards(f, [[-hu * 0.82, tv + 0.05], [hu * 0.48, tv + 0.05]], Y0, c.col('#5a636c'));
    propStripes(f, 0, a1, 0, 1, -0.05, 0.05, Y0 + 0.02, Y0 + 0.07);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
  // billet stacks, a plate rack and windows along the back of the high bay
  detail(f, () => {
    rearRow(c, u0, u1, v0, Y0 + 0.14, Y0 + 0.2, 8);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) f.box(f.b.m, -hu * 0.5 + j * 0.024, Y0 + i * 0.015, hv * 0.8, 0.018, 0.012, 0.11, c.col((i + j) % 2 ? '#8a949e' : '#a6aeb6'), { noBottom: true });
    for (let i = 0; i < 4; i++) f.box(f.b.m, -hu * 0.24 + i * 0.026, Y0, hv * 0.82, 0.008, 0.05, 0.085, c.col('#b8c0c8'), { noBottom: true });
    drums(f, hu * 0.84, Y0, hv * 0.46, 3, c.col('#d9a638'), false);
  });
}

/** Ship-building yard: a barrel-vaulted fabrication hall behind a berth with a hull on keel blocks under a portal crane. */
function buildShipbuildingBerth(lot: Lot): void {
  const c = mk(lot, 283);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9a9488');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.86, v1 = -hv * 0.28, h = FLOOR_H * 2.2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#8fa39a'), { top: c.col('#7b838b') });
  f.barrelU(s, u0, u1, v0, v1, Y0 + h, 0.1, c.col('#a9b3ba'), 8, 0, c.col('#8fa39a'));
  wins(c, u0, v0, u1, v1, Y0 + 0.06, 1, [0], { bays: 8, winH: 0.09, wFrac: 0.55 }, FLOOR_H * 1.4);
  // concrete slipway with keel blocks and the hull
  f.rbox(s, u0 + 0.02, v1 + 0.04, u1 - 0.02, hv * 0.78, Y0, 0.012, c.col('#bdb8ac'), { top: c.col('#cfcabf') });
  const hullV = (v1 + hv * 0.78) / 2;
  for (let i = 0; i < 6; i++) f.box(s, -hu * 0.62 + i * hu * 0.25, Y0 + 0.012, hullV, 0.03, 0.03, 0.05, c.col('#8c6a44'));
  f.ellipsoid(s, 0, Y0 + 0.13, hullV, hu * 0.66, 0.1, 0.1, c.col('#9a3a32'), 14, 6);
  f.ellipsoid(s, 0, Y0 + 0.18, hullV, hu * 0.64, 0.055, 0.098, c.col('#3f5368'), 14, 5);
  f.box(s, hu * 0.22, Y0 + 0.23, hullV, 0.12, 0.05, 0.1, c.col('#e8e4d8'), { top: c.col('#d3cfc3') });
  f.cyl(s, hu * 0.22, Y0 + 0.28, hullV, 0.022, 0.06, c.col('#c8442f'), 8, 0.02, c.col('#3f444a'));
  // rails and the travelling portal crane
  for (const rv of [hullV - 0.15, hullV + 0.15]) f.rbox(f.b.m, u0 + 0.02, rv - 0.004, u1 - 0.02, rv + 0.004, Y0 + 0.012, 0.005, c.col('#8e99a4'));
  portal(c, -hu * 0.1, hu * 0.7, hullV, Y0 + 0.012, 0.42 * k, 0.3, '#d9a638', 0.35);
  glow(c, hu * 0.3, Y0 + 0.012 + 0.42 * k + 0.036, hullV, 0.03, 0.02, 0.03, '#ffd27a');
  // staging planks along the hull and a brick office
  f.rbox(f.b.m, -hu * 0.45, hullV + 0.1, hu * 0.1, hullV + 0.108, Y0 + 0.1, 0.006, c.col('#a6794c'));
  f.rbox(s, u0, hv * 0.4, u0 + 0.2, hv * 0.72, Y0, FLOOR_H * 1.2, c.col('#b8603f'), { top: c.col('#8f8a80') });
  f.hip(s, u0 + 0.1, Y0 + FLOOR_H * 1.2, hv * 0.56, 0.22, hv * 0.32 + 0.02, 0.05, c.col('#6c7783'));
  if (hu >= 0.8) {
    container(f, hu * 0.65, Y0 + 0.012, -hv * 0.12, true, c.col('#2f5f9c'));
    container(f, hu * 0.65, Y0 + 0.082, -hv * 0.12, true, c.col('#d0822f'));
  }
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 4; i++) f.rbox(f.b.s, hu * 0.3 + i * 0.06, hv * 0.4, hu * 0.3 + i * 0.06 + 0.04, hv * 0.46, Y0 + 0.012, 0.022, c.col('#6c7783'));
    propBollards(f, [[u0 + 0.24, hv * 0.56], [hu * 0.74, hv * 0.56]], Y0 + 0.012, c.col('#5a636c'));
    lampPost(f, hu * 0.82, hv * 0.84, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.24);
}

/** Cement works: a four-stage preheater tower, an inclined rotary kiln on piers, clinker silos and a crusher. */
function buildCementKilnWorks(lot: Lot): void {
  const c = mk(lot, 293);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a6a299');
  // preheater tower: steel frame, platforms and cyclones
  const pu = -hu * 0.5, pv = -hv * 0.4, th = 0.7 * k, fw = 0.075;
  for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(f.b.m, pu + du * fw, Y0, pv + dv * fw, 0.016, th, 0.016, c.col('#9aa3ab'));
  for (let i = 1; i <= 4; i++) {
    const py = Y0 + (th * i) / 4.4;
    f.rbox(f.b.m, pu - fw - 0.01, pv - fw - 0.01, pu + fw + 0.01, pv + fw + 0.01, py, 0.01, c.col('#8f98a2'));
    if (i < 4) {
      f.cyl(s, pu - 0.025, py + 0.01, pv, 0.04, 0.05, c.col('#c9c6bc'), 10, 0.04, c.col('#8f98a2'));
      f.cyl(s, pu - 0.025, py - 0.06, pv, 0.012, 0.06, c.col('#b4b0a6'), 10, 0.04);
    }
  }
  f.cyl(s, pu + 0.03, Y0 + th * 0.9, pv, 0.03, 0.1 * k, c.col('#d3d0c6'), 10, 0.024, c.col('#8f98a2'));
  // rotary kiln on three piers, with tyre rings and a glowing hood
  const kv = hv * 0.08, kyc = Y0 + 0.15, kr = 0.052;
  f.hcylU(s, -hu * 0.34, hu * 0.7, kv, kyc, kr, c.col('#b4533a'), 10, true);
  for (const ku of [-hu * 0.2, hu * 0.18, hu * 0.54]) {
    f.rbox(s, ku - 0.025, kv - 0.04, ku + 0.025, kv + 0.04, Y0, kyc - kr - Y0, c.col('#c9c6bc'), { top: c.col('#d9d6cc') });
    f.hcylU(f.b.m, ku - 0.012, ku + 0.012, kv, kyc, kr * 1.12, c.col('#6f7882'), 10, false);
  }
  f.rbox(s, hu * 0.7, kv - 0.06, hu * 0.86, kv + 0.06, Y0, 0.16, c.col('#9aa3ab'), { top: c.col('#7b838b') });
  glow(c, hu * 0.7 + 0.004, Y0 + 0.08, kv, 0.012, 0.07, 0.07, '#ff7a2a');
  // steady work lamps on the tower platforms and a lit control cabin
  for (const i of [2, 4]) {
    const ly = Y0 + (th * i) / 4.4 + 0.012;
    glow(c, pu + fw + 0.01, ly, pv + fw + 0.01, 0.014, 0.014, 0.014, '#ffd9a0', 2.6);
    glow(c, pu - fw - 0.01, ly, pv + fw + 0.01, 0.014, 0.014, 0.014, '#ffd9a0', 2.6);
  }
  glow(c, pu + 0.03, Y0 + th * 0.9 + 0.1 * k + 0.01, pv, 0.016, 0.014, 0.016, '#ffd9a0', 2.6);
  glow(c, -hu * 0.61, Y0 + 0.012, hv * 0.8, 0.07, 0.06, 0.012, '#ffb454');
  // clinker silos and a crusher shed with an inclined belt up to the tower
  for (const [su, sv] of [[hu * 0.36, -hv * 0.62], [hu * 0.7, -hv * 0.62]] as Array<[number, number]>) silo(c, su, sv, Y0, 0.46 * k, 0.075, '#d3d0c6', '#9a968c', 3);
  f.rbox(s, -hu * 0.86, hv * 0.42, -hu * 0.36, hv * 0.8, Y0, FLOOR_H * 1.3, c.col('#bdb8ac'), { top: c.col('#8f8a80') });
  f.hip(s, -hu * 0.61, Y0 + FLOOR_H * 1.3, hv * 0.61, hu * 0.5 + 0.02, hv * 0.38 + 0.02, 0.05, c.col('#8f99a3'));
  wins(c, -hu * 0.86, hv * 0.42, -hu * 0.36, hv * 0.8, Y0 + 0.05, 1, [0, 3], { bays: 3, winH: 0.05, wFrac: 0.5 }, FLOOR_H);
  incline(c, [-hu * 0.5, Y0 + FLOOR_H * 1.3, hv * 0.42], [pu + 0.02, Y0 + th * 0.55, pv + fw + 0.02], '#8e99a4', 0.008);
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.3, hv * 0.72, Y0, true, c.col('#d8d5ca'), c.col('#c8442f'));
    propBollards(f, [[-hu * 0.32, hv * 0.6], [-hu * 0.32, hv * 0.82]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.82, hv * 0.84, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.18, 0.24);
}

/** Royal arsenal: a walled compound with a crenellated twin-tower gatehouse and earth-covered vaulted magazines. */
function buildRoyalArsenal(lot: Lot): void {
  const c = mk(lot, 307);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#9a9385');
  const wallC = c.col('#a6604a'), wallTop = c.col('#c9bba0');
  const e = 0.04;
  const wh = 0.06, wt = 0.016;
  f.rbox(s, -hu + e, -hv + e, hu - e, -hv + e + wt, Y0, wh, wallC, { top: wallTop });
  f.rbox(s, -hu + e, -hv + e, -hu + e + wt, hv - e, Y0, wh, wallC, { top: wallTop });
  f.rbox(s, hu - e - wt, -hv + e, hu - e, hv - e, Y0, wh, wallC, { top: wallTop });
  f.rbox(s, -hu + e, hv - e - wt, -hu * 0.34, hv - e, Y0, wh, wallC, { top: wallTop });
  f.rbox(s, hu * 0.34, hv - e - wt, hu - e, hv - e, Y0, wh, wallC, { top: wallTop });
  // gatehouse: two crenellated towers around a dark arch
  const gv = hv - e - wt / 2;
  for (const gu of [-hu * 0.34, hu * 0.34]) {
    f.box(s, gu, Y0, gv, 0.17, 0.3, 0.1, c.col('#b4724e'), { top: c.col('#c9bba0') });
    for (const [mu, mv] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]]) f.box(s, gu + mu * 0.065, Y0 + 0.3, gv + mv * 0.035, 0.026, 0.028, 0.026, c.col('#c9bba0'));
    glow(c, gu, Y0 + 0.2, gv + 0.05, 0.03, 0.05, 0.012, '#ffd08a');
    glow(c, gu, Y0 + 0.07, gv + 0.05, 0.04, 0.03, 0.012, '#ffb454');
  }
  f.rbox(s, -hu * 0.34, gv - 0.05, hu * 0.34, gv + 0.05, Y0 + 0.17, 0.09, c.col('#b4724e'), { top: c.col('#c9bba0') });
  f.box(s, 0, Y0, gv + 0.054, hu * 0.3, 0.16, 0.008, c.col('#566068'));
  // twin earth-covered vaulted magazines
  for (const mu of [-hu * 0.5, hu * 0.5]) {
    f.rbox(s, mu - 0.13, -hv * 0.62, mu + 0.13, hv * 0.2, Y0, 0.1, c.col('#b4724e'), { top: c.col('#8f8a80') });
    f.barrelV(s, mu - 0.13, mu + 0.13, -hv * 0.62, hv * 0.2, Y0 + 0.1, 0.07, c.col('#78a456'), 8, 0, c.col('#b4724e'));
    f.box(s, mu, Y0, hv * 0.2 + 0.006, 0.1, 0.075, 0.012, c.col('#566068'));
  }
  // barracks block on the right of the parade ground, with lit windows
  const bu0 = hu * 0.22, bu1 = hu * 0.84, bv0 = hv * 0.3, bv1 = hv * 0.56, bh = FLOOR_H * 2;
  f.rbox(s, bu0, bv0, bu1, bv1, Y0, bh, c.col('#c08a62'), { top: c.col('#8f8a80') });
  f.hip(s, (bu0 + bu1) / 2, Y0 + bh, (bv0 + bv1) / 2, bu1 - bu0 + 0.02, bv1 - bv0 + 0.02, 0.06, c.col('#6c7783'));
  wins(c, bu0, bv0, bu1, bv1, Y0, 2, [0, 3], { bays: 4, winH: 0.06, wFrac: 0.5, lintel: c.col('#d9cfb6') }, FLOOR_H);
  // forge shop with a chimney, a flag and stacked shot
  f.rbox(s, -hu * 0.2, -hv * 0.86, hu * 0.2, -hv * 0.5, Y0, FLOOR_H * 1.2, c.col('#a6604a'), { top: c.col('#8f8a80') });
  f.gable(s, 0, Y0 + FLOOR_H * 1.2, -hv * 0.68, hu * 0.4, hv * 0.36, 0.05, c.col('#6c7783'), true, 0.012);
  shaft(c, hu * 0.12, -hv * 0.78, Y0 + FLOOR_H * 1.2, 0.22 * c.k, 0.022, 0.016, '#a6604a', '#3f444a', [], '#dccfb4', 8);
  glow(c, 0, Y0 + 0.012, -hv * 0.5 + 0.008, 0.06, 0.05, 0.008, '#ffa24a');
  wins(c, -hu * 0.2, -hv * 0.86, hu * 0.2, -hv * 0.5, Y0 + 0.06, 1, [0], { bays: 3, winH: 0.05, wFrac: 0.4 }, FLOOR_H);
  for (let i = 0; i < 3; i++) f.cyl(s, -hu * 0.08 + i * 0.06, Y0, hv * 0.4, 0.02, 0.022, c.col('#6f7882'), 6, 0.012);
  detail(f, () => {
    if (boarded) return;
    f.hcylU(f.b.m, -hu * 0.2, hu * 0.04, hv * 0.56, Y0 + 0.012, 0.011, c.col('#6f7882'), 6, true);
    f.hcylU(f.b.m, -hu * 0.2, hu * 0.04, hv * 0.62, Y0 + 0.012, 0.011, c.col('#6f7882'), 6, true);
    lampPost(f, hu * 0.22, hv * 0.6, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.72, hv * 0.6, 0.18);
}

/** Meat-packing house: a brick killing floor with a roof water tank, a raised livestock ramp over pens and a white cold store. */
function buildMeatPackingHouse(lot: Lot): void {
  const c = mk(lot, 311);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8d877b');
  const u0 = -hu * 0.84, u1 = hu * 0.14, v0 = -hv * 0.7, v1 = hv * 0.24, fl = 4, h = FLOOR_H * fl;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#a84e3c'), { top: c.col('#8f8a80') });
  wins(c, u0, v0, u1, v1, Y0, fl, [0, 1, 3], { bays: 4, winH: 0.055, wFrac: 0.36, lintel: c.col('#e0d6bd'), sill: c.col('#e0d6bd') });
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + h - 0.002, 0.022, c.col('#efe6d0'));
  deck(c, u0, v0, u1, v1, Y0 + h + 0.02);
  waterTank(f, u0 + 0.12, v0 + 0.12, Y0 + h + 0.02, 1.15);
  shaft(c, u1 - 0.07, v0 + 0.07, Y0 + h + 0.02, 0.44 * k, 0.03, 0.022, '#a84e3c', '#3f444a', [0.5], '#dccfb4', 8);
  signBoard(f, (u0 + u1) / 2, v1, 0, 1, -0.2, 0.2, Y0 + h * 0.52, Y0 + h * 0.62, c.col('#efe6d0'), c.col('#7a2f26'), 7, 0.009);
  // raised livestock ramp from the pens to the top floor
  const ru = -hu * 0.5;
  f.quad(s, [ru - 0.035, Y0 + 0.012, hv * 0.86], [ru + 0.035, Y0 + 0.012, hv * 0.86], [ru + 0.035, Y0 + h - 0.06, v1], [ru - 0.035, Y0 + h - 0.06, v1], c.col('#a6794c'));
  for (const du of [-0.035, 0.035]) incline(c, [ru + du, Y0 + 0.03, hv * 0.86], [ru + du, Y0 + h - 0.04, v1], '#6c4a36', 0.004);
  for (const t of [0.3, 0.62]) f.box(f.b.m, ru, Y0, hv * (0.86 - 0.62 * t) - 0.0, 0.07, (h - 0.06) * t, 0.008, c.col('#6c4a36'));
  // stock pens
  fence(f, -hu * 0.86, hv * 0.5, -hu * 0.16, hv * 0.86, 0.035, c.col('#c9b896'), 0.08, Y0);
  fence(f, -hu * 0.16, hv * 0.5, hu * 0.36, hv * 0.86, 0.035, c.col('#c9b896'), 0.0, Y0);
  // cold store with condenser cells
  f.rbox(s, hu * 0.14, -hv * 0.7, hu * 0.86, hv * 0.04, Y0, FLOOR_H * 2.1, c.col('#e6e2d6'), { top: c.col('#c9c6bc') });
  for (const cu of [hu * 0.34, hu * 0.64]) {
    f.rbox(s, cu - 0.06, -hv * 0.5, cu + 0.06, -hv * 0.3, Y0 + FLOOR_H * 2.1, 0.04, c.col('#8f99a3'), { top: c.col('#a8b0b8') });
    f.cyl(f.b.m, cu, Y0 + FLOOR_H * 2.1 + 0.04, -hv * 0.4, 0.04, 0.008, c.col('#4e545c'), 8);
  }
  track(c, hu * 0.9 - 0.04, -hv * 0.7, hu * 0.9, hv * 0.84, false);
  glow(c, hu * 0.5, Y0 + 0.012, hv * 0.04 + 0.008, 0.06, 0.036, 0.008, '#bfefff', 2.6);
  dockCanopy(c, hu * 0.24, hu * 0.76, hv * 0.04, 0.05, Y0 + 0.09, '#8f99a3', '#e6e2d6');
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.4, hv * 0.4, Y0, false, c.col('#e8e4d8'), c.col('#c8442f'));
    propBollards(f, [[hu * 0.2, hv * 0.1], [hu * 0.8, hv * 0.1]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.1, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, hu * 0.82, hv * 0.84, 0.22);
}

/** Bakery works: a cream brick bakehouse with ridge lanterns, a banded oven chimney, flour silos and a van canopy. */
function buildBakeryWorks(lot: Lot): void {
  const c = mk(lot, 313);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9a9488');
  const u0 = -hu * 0.86, u1 = hu * 0.4, v0 = -hv * 0.74, v1 = hv * 0.26, h = FLOOR_H * 1.9;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#dcc9a0'), { top: c.col('#a8a090') });
  wins(c, u0, v0, u1, v1, Y0, 1, [0, 3], { bays: 5, winH: 0.12, wFrac: 0.5, lintel: c.col('#a8503c'), sill: c.col('#efe6d0') }, FLOOR_H * 1.5);
  f.gable(s, um, Y0 + h, vm, u1 - u0, v1 - v0, 0.08, c.col('#a8503c'), true, 0.018);
  for (let i = 0; i < 3; i++) {
    const lu = u0 + (u1 - u0) * (0.2 + 0.3 * i);
    f.box(s, lu, Y0 + h + 0.03, vm, 0.12, 0.05, 0.08, c.col('#8f98a2'), { top: c.col('#6c7783') });
    glass(c, lu, vm + 0.04, 0, 1, -0.045, 0.045, Y0 + h + 0.04, Y0 + h + 0.078, '#8fb4c8');
  }
  signBoard(f, um, v1, 0, 1, -0.2, 0.2, Y0 + h * 0.74, Y0 + h * 0.92, c.col('#efe6d0'), c.col('#a8503c'), 6, 0.009);
  shaft(c, u0 + 0.08, v0 + 0.08, Y0 + h, 0.6 * k, 0.034, 0.024, '#b8704e', '#3f444a', [0.3, 0.6, 0.85], '#efe6d0', 10);
  glow(c, u1 + 0.006, Y0 + 0.04, vm, 0.012, 0.05, 0.06, '#ff9f3c');
  bays(c, 'v', u0 + 0.12, u1 - 0.12, v1, Y0 + 0.004, 3);
  dockCanopy(c, u0 + 0.1, u1 - 0.1, v1, 0.048, Y0 + 0.088, '#a8503c', '#efe6d0');
  for (const [su, sv] of [[hu * 0.62, -hv * 0.6], [hu * 0.62, -hv * 0.1]] as Array<[number, number]>) {
    f.cyl(s, su, Y0 + 0.07, sv, 0.055, 0.3 * k, c.col('#eef0f2'), 10, 0.055, c.col('#c9d0d6'));
    f.cyl(s, su, Y0, sv, 0.012, 0.07, c.col('#c9d0d6'), 8, 0.055);
    f.dome(s, su, Y0 + 0.07 + 0.3 * k, sv, 0.055, c.col('#b8c0c8'), 10, 3, 0.5);
  }
  // delivery canopy on four posts with vans parked under it
  const cy = Y0 + 0.11;
  f.rbox(s, -hu * 0.78, hv * 0.36, hu * 0.3, hv * 0.72, cy, 0.014, c.col('#c8442f'), { top: c.col('#e8e4d8') });
  for (const [pu, pv] of [[-hu * 0.76, hv * 0.4], [hu * 0.28, hv * 0.4], [-hu * 0.76, hv * 0.7], [hu * 0.28, hv * 0.7]]) f.box(f.b.m, pu, Y0, pv, 0.012, 0.11, 0.012, c.col('#9aa3ab'));
  detail(f, () => {
    if (boarded) return;
    const vans = ['#f0d04a', '#efe6d0', '#c8442f', '#efe6d0'];
    for (let i = 0; i < 4; i++) {
      const vu = -hu * 0.6 + i * hu * 0.22, vv = hv * 0.54;
      f.box(f.b.s, vu, Y0 + 0.006, vv, 0.036, 0.04, 0.07, c.col(vans[i]), { top: c.col('#f2eee2') });
      f.box(f.b.g, vu, Y0 + 0.03, vv + 0.036, 0.03, 0.014, 0.004, c.col('#2f3a48'));
    }
    lampPost(f, hu * 0.6, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Daylight assembly works: a four-floor concrete frame with glazed bays between projecting slabs, plus a sawtooth body shop. */
function buildDaylightAssemblyWorks(lot: Lot): void {
  const c = mk(lot, 317);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#a09a8e');
  const u0 = -hu * 0.84, u1 = hu * 0.44, v0 = -hv * 0.6, v1 = hv * 0.3, fl = 4, fh = FLOOR_H * 1.05, h = fl * fh;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#6f7a85'), { top: c.col('#7b838b') });
  for (let i = 0; i <= fl; i++) {
    const yy = Y0 + i * fh - (i === fl ? 0.014 : 0);
    f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, yy, 0.016, c.col('#d3cfc2'), { top: c.col('#e2ded2') });
  }
  for (let i = 0; i < fl; i++) {
    const y0 = Y0 + i * fh + 0.018, y1 = Y0 + (i + 1) * fh - 0.002;
    glass(c, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) / 2 + 0.012, (u1 - u0) / 2 - 0.012, y0, y1, '#7aa3bc', 0.003);
    glass(c, u1, (v0 + v1) / 2, 1, 0, -(v1 - v0) / 2 + 0.012, (v1 - v0) / 2 - 0.012, y0, y1, '#7aa3bc', 0.003);
    glass(c, u0, (v0 + v1) / 2, -1, 0, -(v1 - v0) / 2 + 0.012, (v1 - v0) / 2 - 0.012, y0, y1, '#7aa3bc', 0.003);
  }
  for (let i = 0; i <= 5; i++) {
    f.box(s, u0 + ((u1 - u0) * i) / 5, Y0, v1 + 0.004, 0.016, h - 0.008, 0.012, c.col('#d3cfc2'));
  }
  for (let i = 0; i <= 3; i++) {
    f.box(s, u1 + 0.004, Y0, v0 + ((v1 - v0) * i) / 3, 0.012, h - 0.008, 0.016, c.col('#d3cfc2'));
  }
  // roof: glazed monitor, stair bulkhead and a water tank
  f.rbox(s, u0 + 0.12, -hv * 0.3, u1 - 0.12, hv * 0.02, Y0 + h, 0.05, c.col('#aeb6bd'), { top: c.col('#7b838b') });
  glass(c, (u0 + u1) / 2, hv * 0.02, 0, 1, -(u1 - u0) / 2 + 0.14, (u1 - u0) / 2 - 0.14, Y0 + h + 0.008, Y0 + h + 0.042);
  f.rbox(s, u1 - 0.1, v0 + 0.03, u1 - 0.02, v0 + 0.12, Y0 + h, 0.06, c.col('#d3cfc2'), { top: c.col('#aeb6bd') });
  waterTank(f, u0 + 0.1, v0 + 0.1, Y0 + h, 1.1);
  // low body shop with its own sawtooth roof
  const b0 = hu * 0.44, b1 = hu * 0.86, bv0 = -hv * 0.6, bv1 = hv * 0.1, bh = FLOOR_H * 1.2;
  f.rbox(s, b0, bv0, b1, bv1, Y0, bh, c.col('#b4624a'), { top: c.col('#8f8a80') });
  sawtooth(c, b0, b1, bv0, bv1, Y0 + bh, 3, 0.06, '#7d8791', '#b4624a');
  wins(c, b0, bv0, b1, bv1, Y0, 1, [0, 1], { bays: 3, winH: 0.06, wFrac: 0.5 });
  glow(c, (b0 + b1) / 2, Y0 + 0.012, bv1 + 0.008, 0.05, 0.036, 0.008, '#ffb454');
  bays(c, 'v', b0 + 0.06, b1 - 0.06, bv1, Y0 + 0.004, 3);
  dockCanopy(c, b0 + 0.04, b1 - 0.04, bv1, 0.048, Y0 + 0.088, '#7d8791', '#d3cfc2');
  detail(f, () => {
    if (boarded) return;
    const cols = ['#c43a31', '#e8e6e0', '#2f4a7a', '#c9a23a', '#e8e6e0', '#6b7a8a'];
    for (let i = 0; i < 6; i++) car(f, -hu * 0.7 + (i % 3) * hu * 0.3, hv * 0.52 + (i >> 1 >= 1 ? 1 : 0) * 0 + Math.floor(i / 3) * hv * 0.22, true, c.col(cols[i]), Y0);
    lampPost(f, hu * 0.78, hv * 0.82, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Engine works: a gabled erecting hall with a louvred ridge and a comb of test cells, each with its own exhaust stub. */
function buildEngineTestWorks(lot: Lot): void {
  const c = mk(lot, 331);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8e8a80');
  const u0 = -hu * 0.86, u1 = hu * 0.26, v0 = -hv * 0.74, v1 = hv * 0.06, h = FLOOR_H * 2.3;
  const vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#9a5440'), { top: c.col('#8f8a80') });
  wins(c, u0, v0, u1, v1, Y0, 2, [0, 1, 3], { bays: 5, winH: 0.06, wFrac: 0.5, lintel: c.col('#d9cfb6'), sill: c.col('#d9cfb6') }, FLOOR_H * 1.1);
  // flat roof with a raised glazed monitor over the erecting bay (no gable, so it reads apart from the boiler house)
  roofEdge(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, Y0 + h + 0.003, 0.02, c.col('#d9d3c4'));
  const mu0 = u0 + 0.07, mu1 = u1 - 0.07;
  f.rbox(s, mu0, vm - 0.05, mu1, vm + 0.05, Y0 + h, 0.06, c.col('#6c7783'), { top: c.col('#8f98a2') });
  for (const sg of [1, -1]) glass(c, (mu0 + mu1) / 2, vm + sg * 0.05, 0, sg, -(mu1 - mu0) / 2 + 0.012, (mu1 - mu0) / 2 - 0.012, Y0 + h + 0.012, Y0 + h + 0.05, '#8fb4c8', 0.004);
  // test-cell row along the right edge: brick bays with one exhaust stub each
  const n = lot.w >= 2 ? 6 : 5;
  for (let i = 0; i < n; i++) {
    const cv = -hv * 0.76 + (i * hv * 1.5) / (n - 1), cu = hu * 0.58;
    f.box(s, cu, Y0, cv, 0.2, 0.14, 0.1, c.col(i % 2 ? '#a65a42' : '#9a5440'), { top: c.col('#8f8a80') });
    f.box(s, cu - 0.1, Y0, cv, 0.01, 0.1, 0.07, c.col('#4e545c'));
    const sh = (0.15 + 0.2 * lot.r(3651 + i)) * k;
    f.cyl(f.b.m, cu + 0.05, Y0 + 0.14, cv, 0.011, sh, c.col('#8f98a2'), 6, 0.009, c.col('#3f444a'));
    f.cyl(f.b.m, cu + 0.05, Y0 + 0.14 + sh - 0.024, cv, 0.016, 0.012, c.col('#6f7882'), 8);
    glow(c, cu - 0.1, Y0 + 0.106, cv, 0.012, 0.026, 0.07, '#ffb454');
  }
  portal(c, -hu * 0.76, hu * 0.1, hv * 0.62, Y0, 0.2, 0.14, '#d9a638', 0.6);
  bays(c, 'v', u0 + 0.08, u1 - 0.08, v1, Y0 + 0.004, 3);
  dockCanopy(c, u0 + 0.06, u1 - 0.06, v1, 0.05, Y0 + 0.088, '#8f98a2', '#d9cfb6');
  cycloneCollector(c, u1 - 0.08, v0 + 0.09, Y0 + h, '#cfd6dc', u1 - 0.16, v0 + 0.09, Y0 + h + 0.01);
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 3; i++) f.box(f.b.s, -hu * 0.6 + i * hu * 0.3, Y0, hv * 0.62, 0.07, 0.045, 0.05, c.col('#6f7882'), { top: c.col('#8f98a2') });
    propPallet(f, hu * 0.18, hv * 0.72, Y0, c.col('#6f7882'));
    lampPost(f, hu * 0.3, hv * 0.84, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Denim factory: indigo dye vats and drum dryers around a brick mill with a rooftop water tank and bale dock. */
function buildDenimFinishingMill(lot: Lot): void {
  const c = mk(lot, 337);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#8f8a80');
  const u0 = -hu * 0.84, u1 = hu * 0.12, v0 = -hv * 0.62, v1 = hv * 0.26, fl = 3, h = FLOOR_H * fl;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#b8573d'), { top: c.col('#8f8a80') });
  wins(c, u0, v0, u1, v1, Y0, fl, [0, 1, 3], { bays: 5, winH: 0.06, wFrac: 0.48, lintel: c.col('#e0d6bd'), sill: c.col('#e0d6bd') });
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + h - 0.002, 0.022, c.col('#3a5ca8'));
  deck(c, u0, v0, u1, v1, Y0 + h + 0.02);
  waterTank(f, u1 - 0.12, v0 + 0.12, Y0 + h + 0.02, 1.2);
  signBoard(f, (u0 + u1) / 2, v1, 0, 1, -0.17, 0.17, Y0 + FLOOR_H * 1.1, Y0 + FLOOR_H * 1.35, c.col('#3a5ca8'), c.col('#efe6d0'), 5, 0.009);
  // drum dryers on a plinth
  f.rbox(s, hu * 0.2, -hv * 0.6, hu * 0.86, hv * 0.12, Y0, 0.03, c.col('#a8a69e'), { top: c.col('#bdb8ac') });
  for (let i = 0; i < 4; i++) {
    const dv = -hv * 0.56 + i * hv * 0.19;
    f.hcylU(f.b.m, hu * 0.26, hu * 0.8, dv, Y0 + 0.07, 0.04, c.col(i % 2 ? '#8fa6bc' : '#9db4c8'), 10, true);
    for (const du of [hu * 0.3, hu * 0.76]) f.box(f.b.m, du, Y0 + 0.03, dv, 0.012, 0.03, 0.05, c.col('#6f7882'));
  }
  // indigo vat yard
  for (let i = 0; i < 5; i++) {
    const vu = -hu * 0.72 + (i % 3) * hu * 0.3 + (i >= 3 ? hu * 0.15 : 0), vv = hv * 0.52 + (i >= 3 ? hv * 0.26 : 0);
    f.cyl(s, vu, Y0, vv, 0.05, 0.05, c.col('#6c7783'), 10, 0.05, c.col('#2b4a9a'));
  }
  glow(c, (u0 + u1) / 2, Y0 + 0.012, v1 + 0.012, 0.06, 0.036, 0.008, '#ffb454');
  pipeBridge(c, u1, -hv * 0.24, hu * 0.26, -hv * 0.24, Y0, 0.14, '#8fa6bc', '#3a5ca8');
  dockCanopy(c, u0 + 0.05, u1 - 0.05, v1, 0.05, Y0 + 0.095, '#3a5ca8', '#efe6d0');
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 5; i++) f.box(f.b.s, hu * 0.3 + (i % 3) * 0.055, Y0 + (i >= 3 ? 0.026 : 0), hv * 0.52, 0.05, 0.026, 0.035, c.col('#efe9da'));
    lorry(f, hu * 0.5, hv * 0.74, Y0, true, c.col('#3a5ca8'), c.col('#e4dccb'));
    propBollards(f, [[u0 + 0.04, v1 + 0.06], [u1 - 0.04, v1 + 0.06]], Y0, c.col('#5a636c'));
    lampPost(f, -hu * 0.82, hv * 0.82, Y0, 0.1, c.on);
  });
  yardFlood(c, hu * 0.84, hv * 0.84, 0.22);
}

/** Lager brewery: a stepped cream brewhouse tower under a verdigris roof, a brick chimney, and grass-roofed lagering cellars. */
function buildLagerCellarBrewery(lot: Lot): void {
  const c = mk(lot, 347);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8f897d');
  const u0 = -hu * 0.84, u1 = hu * 0.0, v0 = -hv * 0.62, v1 = hv * 0.3;
  f.rbox(s, u0, v0, u1, v1, Y0, FLOOR_H * 2.6, c.col('#e0d2ae'), { top: c.col('#9a948a') });
  wins(c, u0, v0, u1, v1, Y0, 2, [0, 3], { bays: 4, winH: 0.075, wFrac: 0.42, lintel: c.col('#a8503c'), sill: c.col('#efe6d0') }, FLOOR_H * 1.2);
  f.hip(s, (u0 + u1) / 2, Y0 + FLOOR_H * 2.6, (v0 + v1) / 2, u1 - u0 + 0.02, v1 - v0 + 0.02, 0.07, c.col('#6aa593'));
  // brewhouse tower with step-gable parapet
  const tu = u0 + 0.2, tv = v0 + 0.17, tw = 0.22;
  f.box(s, tu, Y0 + FLOOR_H * 2.6, tv, tw, FLOOR_H * 2.0, tw, c.col('#e8dcba'), { top: c.col('#9a948a') });
  wins(c, tu - tw / 2, tv - tw / 2, tu + tw / 2, tv + tw / 2, Y0 + FLOOR_H * 2.6, 1, [0, 1, 3], { bays: 2, winH: 0.08, wFrac: 0.4, lintel: c.col('#a8503c') }, FLOOR_H * 1.7);
  f.hip(s, tu, Y0 + FLOOR_H * 4.6, tv, tw + 0.025, tw + 0.025, 0.14, c.col('#6aa593'));
  f.cyl(s, tu, Y0 + FLOOR_H * 4.6 + 0.14, tv, 0.012, 0.08, c.col('#d9b25a'), 6, 0.004);
  shaft(c, u1 - 0.06, v0 + 0.06, Y0, 0.78 * k, 0.04, 0.026, '#a8503c', '#3f444a', [0.3, 0.62], '#dccfb4', 8);
  // two grass-roofed lagering cellars with stone portals
  for (const cu of [hu * 0.3, hu * 0.7]) {
    f.rbox(s, cu - 0.09, -hv * 0.62, cu + 0.09, hv * 0.3, Y0, 0.05, c.col('#b8a98a'), { top: c.col('#c9bba0') });
    f.barrelV(s, cu - 0.09, cu + 0.09, -hv * 0.62, hv * 0.3, Y0 + 0.05, 0.09, c.col('#78a456'), 8, 0, c.col('#b8a98a'));
    f.box(s, cu, Y0, hv * 0.3 + 0.01, 0.13, 0.1, 0.02, c.col('#d3c9b3'), { top: c.col('#e0d6bd') });
    f.box(s, cu, Y0, hv * 0.3 + 0.02, 0.08, 0.07, 0.006, c.col('#4e545c'));
  }
  // ice house and a barrel-laden dray yard
  f.rbox(s, -hu * 0.2, hv * 0.46, hu * 0.1, hv * 0.8, Y0, FLOOR_H * 1.2, c.col('#d3c9b3'), { top: c.col('#9a948a') });
  f.hip(s, -hu * 0.05, Y0 + FLOOR_H * 1.2, hv * 0.63, hu * 0.3 + 0.02, hv * 0.34 + 0.02, 0.1, c.col('#6aa593'));
  glow(c, (u0 + u1) / 2, Y0 + 0.012, v1 + 0.01, 0.05, 0.04, 0.008, '#ffb454');
  barrelStack(c, -hu * 0.66, hv * 0.62, Y0, 4);
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.5, hv * 0.62, Y0, true, c.col('#6f7f58'), c.col('#e4dccb'));
    lampPost(f, hu * 0.82, hv * 0.84, Y0, 0.1, c.on);
  });
}

/* ============================================================================================ */
/* AGE III (minEra 4-5): twelve modern and clean-technology plants                              */
/* ============================================================================================ */

/** EV gigafactory: three stepped bays with rooftop PV arrays, a colour stripe and a charging canopy. */
function buildEvGigaHall(lot: Lot): void {
  const c = mk(lot, 349);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#a3a8ad');
  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const bays: Array<[number, number, number]> = [[-hv * 0.86, -hv * 0.4, 0.4], [-hv * 0.4, hv * 0.06, 0.28], [hv * 0.06, hv * 0.38, 0.17]];
  for (const [v0, v1, h] of bays) {
    f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#d3dae0'), { top: c.col('#a8b0b8') });
    f.face(s, 0, v1, 0, 1, -(u1 - u0) / 2, (u1 - u0) / 2, Y0 + h - 0.045, Y0 + h - 0.02, c.col('#2f6fb0'), 0, 0.004);
    f.flat(s, u0 + 0.05, v0 + 0.04, u1 - 0.05, v1 - 0.04, Y0 + h + 0.004, c.col('#2f4a78'));
    for (let i = 1; i < 6; i++) f.flat(s, u0 + 0.05 + ((u1 - u0 - 0.1) * i) / 6 - 0.003, v0 + 0.04, u0 + 0.05 + ((u1 - u0 - 0.1) * i) / 6 + 0.003, v1 - 0.04, Y0 + h + 0.006, c.col('#b8c6d6'));
  }
  glass(c, 0, bays[1][1] + 0.006, 0, 1, -(u1 - u0) / 2 + 0.05, (u1 - u0) / 2 - 0.05, Y0 + 0.17, Y0 + 0.23, '#7aa3bc', 0.012);
  glass(c, 0, bays[2][1] + 0.006, 0, 1, -(u1 - u0) / 2 + 0.05, (u1 - u0) / 2 - 0.05, Y0 + 0.098, Y0 + 0.156, '#7aa3bc', 0.012);
  // lit dock-door strip along the low bay, and office-band windows on the long end walls
  for (let i = 0; i < 6; i++) glow(c, u0 + 0.14 + i * ((u1 - u0 - 0.28) / 5), Y0 + 0.006, bays[2][1], 0.07, 0.07, 0.012, '#ffd08a');
  wins(c, u0, bays[0][0], u1, bays[0][1], Y0, 3, [1, 3], { bays: 4, winH: 0.06, wFrac: 0.5 }, FLOOR_H * 1.2);
  wins(c, u0, bays[1][0], u1, bays[1][1], Y0, 2, [1, 3], { bays: 4, winH: 0.06, wFrac: 0.5 }, FLOOR_H * 1.15);
  // charging canopy with a steady cyan strip
  const cy = Y0 + 0.08;
  f.rbox(s, -hu * 0.62, hv * 0.52, hu * 0.62, hv * 0.8, cy, 0.012, c.col('#e8ecef'), { top: c.col('#c9d0d6') });
  for (const [pu, pv] of [[-hu * 0.6, hv * 0.55], [hu * 0.6, hv * 0.55], [-hu * 0.6, hv * 0.78], [hu * 0.6, hv * 0.78]]) f.box(f.b.m, pu, Y0, pv, 0.012, 0.08, 0.012, c.col('#9aa3ab'));
  glow(c, 0, cy - 0.006, hv * 0.8 - 0.004, hu * 1.1, 0.006, 0.006, '#8fe8ff', 3.4);
  dockCanopy(c, u0 + 0.1, u1 - 0.1, bays[2][1], 0.05, Y0 + 0.092, '#2f6fb0', '#e8ecef');
  sawtoothMonitor(c, u0 + 0.08, u1 - 0.08, bays[0][0] + 0.06, bays[0][1] - 0.06, Y0 + 0.4 + 0.008, 2, 0.036, '#a8b0b8');
  if (hu >= 0.8) {
    container(f, -hu * 0.78, Y0, hv * 0.56, false, c.col('#2f6fb0'));
    container(f, -hu * 0.78, Y0 + 0.07, hv * 0.56, false, c.col('#e8a428'));
  }
  detail(f, () => {
    if (boarded) return;
    const cols = ['#e8e6e0', '#c43a31', '#2f4a7a', '#e8e6e0'];
    for (let i = 0; i < 4; i++) {
      const cu = -hu * 0.45 + i * hu * 0.3;
      f.box(f.b.s, cu, Y0, hv * 0.66, 0.012, 0.03, 0.012, c.col('#eef0f2'));
      car(f, cu, hv * 0.72, false, c.col(cols[i]), Y0);
    }
    propBollards(f, [[-hu * 0.64, hv * 0.82], [hu * 0.64, hv * 0.82]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.8, hv * 0.62, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.24);
}

/** Rooftop test-track plant (after the Lingotto works, Turin): a ribbon-windowed block topped by an oval track and a glass bubble. */
function buildRooftopTrackPlant(lot: Lot): void {
  const c = mk(lot, 353);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#a09a8e');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.58, v1 = hv * 0.58, fl = 4, h = FLOOR_H * fl;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#d8d2bf'), { top: c.col('#b8b2a0') });
  wins(c, u0, v0, u1, v1, Y0, fl, [0, 1, 2, 3], { bays: 10, winH: 0.06, wFrac: 0.7, sill: c.col('#efeadb'), lintel: c.col('#b8b2a0') });
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + h - 0.004, 0.024, c.col('#efeadb'));
  // oval track, banked kerbs and a green infield
  const y = Y0 + h + 0.026, ru = (u1 - u0) / 2 - 0.04, rv = (v1 - v0) / 2 - 0.04;
  ellipseRing(f, 0, 0, ru * 0.8, rv * 0.8, ru, rv, y, c.col('#6b6f75'), 28);
  ellipseRing(f, 0, 0, ru * 0.965, rv * 0.965, ru * 0.99, rv * 0.99, y + 0.003, c.col('#e8e4d8'), 28);
  ellipseRing(f, 0, 0, 0.03, 0.03, ru * 0.76, rv * 0.76, y + 0.002, c.col('#7aa35a'), 28);
  // glass bubble pavilion on the infield
  f.cyl(s, 0, y + 0.002, 0, 0.07, 0.03, c.col('#efeadb'), 12, 0.07, c.col('#d3cdb8'));
  f.dome(f.b.g, 0, y + 0.032, 0, 0.065, c.wc(dayGlassTint(rgb('#9ec6dc'), COOL_LIT, c.on, 0.15)), 12, 4, 0.95, c.on ? 0.19 : 0);
  // helical ramp drum at the left end
  const du = u0 + 0.08;
  f.cyl(s, du, Y0, 0, 0.12, h + 0.032, c.col('#c9c3ae'), 14, 0.12, c.col('#b8b2a0'));
  for (let i = 0; i < 7; i++) f.cyl(s, du, Y0 + 0.04 + i * 0.06, 0, 0.124, 0.014, c.col('#6f7882'), 14);
  glow(c, 0, Y0 + 0.012, v1 + 0.012, 0.08, 0.04, 0.008, '#ffd27a');
  dockCanopy(c, -0.18, 0.18, v1, 0.05, Y0 + 0.095, '#b8b2a0', '#efeadb');
  detail(f, () => {
    if (boarded) return;
    const cols = ['#c43a31', '#e8e6e0', '#2f4a7a', '#c9a23a'];
    for (let i = 0; i < 4; i++) car(f, -hu * 0.5 + i * hu * 0.3, hv * 0.8, true, c.col(cols[i]), Y0);
    propBollards(f, [[-0.2, v1 + 0.06], [0.2, v1 + 0.06]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.8, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.24);
}

/** Glass-and-steel laboratory plant: a curtain-walled block with X-braced front, glazed barrel atrium and fume stacks. */
function buildGlassSteelLabPlant(lot: Lot): void {
  const c = mk(lot, 359);
  const { f, hu, hv, boarded } = c;
  const s = f.b.s;
  ground(c, '#a5a9ac');
  const u0 = -hu * 0.8, u1 = hu * 0.3, v0 = -hv * 0.6, v1 = hv * 0.3, fl = 3, fh = FLOOR_H * 1.05, h = fl * fh;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#7a93a8'), { top: c.col('#6f8f78') });
  for (let i = 0; i <= fl; i++) f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + i * fh - (i === fl ? 0.02 : 0), 0.012, c.col('#e8ecef'));
  for (let i = 0; i < fl; i++) {
    const y0 = Y0 + i * fh + 0.014, y1 = Y0 + (i + 1) * fh - 0.002;
    glass(c, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) / 2 + 0.01, (u1 - u0) / 2 - 0.01, y0, y1, '#6f9bb8', 0.003);
    glass(c, u1, (v0 + v1) / 2, 1, 0, -(v1 - v0) / 2 + 0.01, (v1 - v0) / 2 - 0.01, y0, y1, '#6f9bb8', 0.003);
    glass(c, u0, (v0 + v1) / 2, -1, 0, -(v1 - v0) / 2 + 0.01, (v1 - v0) / 2 - 0.01, y0, y1, '#6f9bb8', 0.003);
    const nb = 4, bw = (u1 - u0) / nb;
    for (let b = 0; b < nb; b++) {
      const a = u0 + b * bw + 0.006, z = u0 + (b + 1) * bw - 0.006;
      incline(c, [a, y0 + 0.004, v1 + 0.014], [z, y1 - 0.004, v1 + 0.014], '#f2f4f6', 0.003);
      incline(c, [z, y0 + 0.004, v1 + 0.014], [a, y1 - 0.004, v1 + 0.014], '#f2f4f6', 0.003);
    }
  }
  // glazed barrel atrium on the right
  const au0 = u1 + 0.02, au1 = hu * 0.84, av0 = -hv * 0.3, av1 = hv * 0.36;
  f.rbox(s, au0, av0, au1, av1, Y0, 0.12, c.col('#d3dae0'), { top: c.col('#a8b0b8') });
  glass(c, (au0 + au1) / 2, av1, 0, 1, -(au1 - au0) / 2 + 0.01, (au1 - au0) / 2 - 0.01, Y0 + 0.02, Y0 + 0.11, '#7aa3bc', 0.004);
  f.barrelV(f.b.g, au0 + 0.01, au1 - 0.01, av0, av1, Y0 + 0.12, 0.07, c.wc(dayGlassTint(rgb('#9ec6dc'), COOL_LIT, c.on, 0.15)), 8, c.on ? 0.19 : 0);
  // roof plant and fume-hood stacks
  f.rbox(s, u0 + 0.06, v0 + 0.06, u0 + 0.3, v0 + 0.2, Y0 + h, 0.05, c.col('#b8bcc0'), { top: c.col('#d3d6d9') });
  for (let i = 0; i < 3; i++) f.cyl(f.b.m, u1 - 0.08 - i * 0.07, Y0 + h, v0 + 0.08, 0.012, 0.07 + i * 0.03, c.col('#cfd6dc'), 8, 0.01, c.col('#6f7882'));
  deck(c, u0, v0, u1, v1, Y0 + h + 0.0, '#e8ecef', '#7da4bc', 0);
  // rooftop lab pods under glass domes
  for (let i = 0; i < 3; i++) {
    const pu = u0 + 0.1 + i * 0.16, pv = v1 - 0.09;
    f.cyl(f.b.m, pu, Y0 + h + 0.004, pv, 0.05, 0.02, c.col('#f2f4f6'), 12, 0.05, c.col('#d3d6d9'));
    f.dome(f.b.g, pu, Y0 + h + 0.024, pv, 0.045, c.wc(dayGlassTint(rgb('#9ec6dc'), COOL_LIT, c.on, 0.15)), 10, 3, 0.8, c.on ? 0.19 : 0);
  }
  // lit office slits on the front, schedule per floor
  for (let i = 0; i < fl; i++) {
    if (lot.r(3660 + i) < 0.3) continue;
    for (let b = 0; b < 4; b++) glow(c, u0 + ((b + 0.5) * (u1 - u0)) / 4, Y0 + i * fh + 0.04, v1, 0.07, 0.024, 0.012, '#fff0d0', 2.6);
  }
  // gas tanks and service dock behind
  f.hcylU(f.b.m, -hu * 0.7, -hu * 0.3, -hv * 0.8, Y0 + 0.04, 0.035, c.col('#eef0f2'), 10, true);
  f.hcylU(f.b.m, -hu * 0.2, hu * 0.2, -hv * 0.8, Y0 + 0.04, 0.035, c.col('#eef0f2'), 10, true);
  glow(c, (au0 + au1) / 2, Y0 + 0.012, av1 + 0.016, 0.04, 0.03, 0.006, '#bfefff', 2.8);
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.5, hv * 0.7, Y0, true, c.col('#e8e4d8'), c.col('#2f6fb0'));
    lampPost(f, -hu * 0.7, hv * 0.7, Y0, 0.1, c.on);
  });
}

/** Cleanroom block: a windowless white box with a comb of HEPA exhaust stacks, an AHU deck, ducts and cooling cells. */
function buildCleanroomBlock(lot: Lot): void {
  const c = mk(lot, 367);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#adb1b4');
  const u0 = -hu * 0.86, u1 = hu * 0.4, v0 = -hv * 0.66, v1 = hv * 0.36, h = FLOOR_H * 2.3;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#e8ebee'), { top: c.col('#c9d0d6') });
  f.rbox(s, u0 - 0.004, v1 - 0.002, u1 + 0.004, v1 + 0.012, Y0 + h * 0.62, 0.03, c.col('#2f6fb0'));
  f.rbox(s, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, Y0 + h, 0.07, c.col('#d3d8dc'), { top: c.col('#b8bcc0') });
  const n = 5;
  for (let i = 0; i < n; i++) {
    const au = u0 + 0.14 + (i * (u1 - u0 - 0.28)) / (n - 1);
    f.box(s, au, Y0 + h + 0.07, v0 + 0.14, 0.07, 0.05, 0.08, c.col('#9aa3ab'), { top: c.col('#c9d0d6') });
    f.cyl(f.b.m, au, Y0 + h + 0.12, v1 - 0.14, 0.012, (0.1 + 0.05 * lot.r(3655 + i)) * k, c.col('#cfd6dc'), 8, 0.01, c.col('#6f7882'));
  }
  for (let i = 0; i < 4; i++) wins(c, u0 + 0.12 + i * 0.2 * hu, v0, u0 + 0.12 + i * 0.2 * hu + 0.06, v1, Y0 + 0.07, 1, [0], { bays: 1, winH: 0.05, wFrac: 0.9 }, FLOOR_H);
  // duct bridge to the utility block with cooling cells
  pipeU(c, u1, hu * 0.7, v0 + 0.14, Y0 + h * 0.8, 0.018, '#cfd6dc');
  for (let i = 0; i < 3; i++) {
    const cv = -hv * 0.6 + i * hv * 0.38;
    f.rbox(s, hu * 0.46, cv - 0.07, hu * 0.86, cv + 0.07, Y0, 0.12, c.col('#aeb8c2'), { top: c.col('#8f98a2') });
    f.cyl(f.b.m, hu * 0.66, Y0 + 0.12, cv, 0.045, 0.008, c.col('#4e545c'), 10);
  }
  glow(c, (u0 + u1) / 2, Y0 + h * 0.62 + 0.008, v1 + 0.018, (u1 - u0) * 0.8, 0.008, 0.004, '#8fe8ff', 3.2);
  // cool LED window rows on the long wall
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 6; i++) glow(c, u0 + 0.08 + i * ((u1 - u0 - 0.16) / 5), Y0 + (r === 0 ? 0.03 : h * 0.62 + 0.05), v1, 0.046, 0.022, 0.012, '#bfefff', 2.8);
  }
  f.box(f.b.g, (u0 + u1) / 2 + 0.2, Y0, v1 + 0.04, 0.12, 0.09, 0.07, c.wc(dayGlassTint(rgb('#9ec6dc'), COOL_LIT, c.on, 0.15)), { e: c.on ? 0.19 : 0 });
  pipeBridge(c, u1, v0 + 0.34, hu * 0.54, v0 + 0.34, Y0, 0.15, '#cfd6dc', '#2f6fb0');
  detail(f, () => {
    if (boarded) return;
    lorry(f, -hu * 0.4, hv * 0.7, Y0, true, c.col('#e8e4d8'), c.col('#2f6fb0'));
    propBollards(f, [[hu * 0.44, hv * 0.22], [hu * 0.84, hv * 0.22]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.8, hv * 0.7, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Biotech pilot plant: a glazed pilot hall beside a courtyard of exposed stainless bioreactors on a steel catwalk. */
function vm0(a: number, b: number): number {
  return (a + b) / 2;
}

function buildBiotechPilotPlant(lot: Lot): void {
  const c = mk(lot, 373);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a7aaad');
  const u0 = -hu * 0.84, u1 = hu * 0.1, v0 = -hv * 0.6, v1 = hv * 0.2, h = FLOOR_H * 2.2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#86a8b4'), { top: c.col('#6f9a86') });
  for (let i = 0; i < 2; i++) {
    const y0 = Y0 + 0.012 + i * (h / 2), y1 = Y0 + (i + 1) * (h / 2) - 0.006;
    glass(c, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) / 2 + 0.01, (u1 - u0) / 2 - 0.01, y0, y1, '#6f9bb8', 0.003);
    glass(c, u0, (v0 + v1) / 2, -1, 0, -(v1 - v0) / 2 + 0.01, (v1 - v0) / 2 - 0.01, y0, y1, '#6f9bb8', 0.003);
  }
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + h / 2 - 0.006, 0.012, c.col('#e8ecef'));
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + h - 0.006, 0.012, c.col('#e8ecef'));
  deck(c, u0, v0, u1, v1, Y0 + h + 0.006, '#e8ecef', '#7da4bc', 0);
  // roof gantry over the pilot hall and two glass bioreactor domes
  portal(c, u0 + 0.08, u1 - 0.08, vm0(v0, v1), Y0 + h + 0.006, 0.08, 0.2, '#d9a638', 0.4);
  for (let i = 0; i < 2; i++) {
    const du = u0 + 0.12 + i * 0.16, dv = v1 - 0.06;
    f.cyl(f.b.m, du, Y0 + h + 0.006, dv, 0.045, 0.02, c.col('#d3dae0'), 12, 0.045, c.col('#b8c0c8'));
    f.dome(f.b.g, du, Y0 + h + 0.026, dv, 0.04, c.wc(dayGlassTint(rgb('#9ec6dc'), COOL_LIT, c.on, 0.15)), 10, 3, 0.8, c.on ? 0.19 : 0);
  }
  // clean-LED slits on the front of each floor
  for (let i = 0; i < 2; i++) for (let b = 0; b < 4; b++) glow(c, u0 + ((b + 0.5) * (u1 - u0)) / 4, Y0 + 0.04 + i * (h / 2), v1, 0.06, 0.022, 0.012, '#bfefff', 2.8);
  // exposed bioreactors
  const vessels: Array<[number, number, number, number]> = [[0.34, -0.5, 0.07, 0.4], [0.68, -0.42, 0.055, 0.32], [0.38, -0.02, 0.05, 0.28], [0.72, 0.1, 0.075, 0.46]];
  for (const [vu, vv, r, vh] of vessels) {
    const x = hu * vu, z = hv * vv, hh = vh * k;
    for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(f.b.m, x + du * r * 0.7, Y0, z + dv * r * 0.7, 0.01, 0.04, 0.01, c.col('#6f7882'));
    f.cyl(f.b.m, x, Y0 + 0.04, z, r, hh, c.col('#d3dae0'), 12, r, c.col('#b8c0c8'));
    f.dome(f.b.m, x, Y0 + 0.04 + hh, z, r, c.col('#cfd6dc'), 12, 3, 0.5);
    f.cyl(f.b.m, x, Y0 + 0.04 + hh * 0.5, z, r * 1.03, 0.01, c.col('#8f98a2'), 12);
    glow(c, x, Y0 + 0.04 + hh * 0.3, z + r + 0.002, 0.012, 0.05, 0.006, '#7cf2b0', 3.2);
  }
  f.rbox(f.b.m, hu * 0.24, -hv * 0.5, hu * 0.8, -hv * 0.42 + 0.012, Y0 + 0.2, 0.008, c.col('#9aa3ab'));
  pipeV(c, -hv * 0.5, hv * 0.1, hu * 0.54, Y0 + 0.24, 0.008, '#c9d0d6');
  for (let i = 0; i < 3; i++) f.box(s, hu * 0.2 + i * 0.1, Y0, hv * 0.62, 0.08, 0.06, 0.05, c.col('#eef0f2'), { top: c.col('#c9d0d6') });
  pipeBridge(c, u1, -hv * 0.2, hu * 0.34, -hv * 0.2, Y0, 0.16, '#cfd6dc', '#86a8b4');
  detail(f, () => {
    if (boarded) return;
    propLadder(f, hu * 0.72, hv * 0.1 + 0.08, 0, 1, Y0 + 0.04, Y0 + 0.3, c.col('#8e99a4'));
    propBollards(f, [[hu * 0.18, hv * 0.48], [hu * 0.82, hv * 0.48]], Y0, c.col('#5a636c'));
    lampPost(f, -hu * 0.7, hv * 0.7, Y0, 0.1, c.on);
  });
  yardFlood(c, hu * 0.84, hv * 0.84, 0.22);
}

/** Vaccine plant: two white octagonal pods with ring glazing, a glass link, a fill-finish hall, WFI tanks and cold-chain boxes. */
function buildVaccinePodPlant(lot: Lot): void {
  const c = mk(lot, 379);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#adb2b5');
  const pods: Array<[number, number, number, number]> = [[-0.36, -0.2, 0.2, 0.28], [0.34, -0.42, 0.14, 0.2]];
  for (const [pu, pv, r, h] of pods) {
    const x = hu * pu, z = hv * pv;
    f.cyl(s, x, Y0, z, r, h, c.col('#e8ecef'), 8, r, c.col('#b8bcc0'));
    f.cyl(f.b.g, x, Y0 + h * 0.4, z, r * 1.02, h * 0.32, c.wc(dayGlassTint(rgb('#7aa3bc'), COOL_LIT, c.on, 0.15)), 8, r * 1.02, c.wc(dayGlassTint(rgb('#7aa3bc'), COOL_LIT, c.on, 0.15)), c.on ? 0.19 : 0);
    f.cyl(s, x, Y0 + h - 0.014, z, r * 1.04, 0.022, c.col('#2f6fb0'), 8);
    f.cyl(s, x, Y0 + h + 0.001, z, r * 0.62, 0.03, c.col('#d3d8dc'), 8, r * 0.5, c.col('#9aa3ab'));
    f.dome(s, x, Y0 + h + 0.031, z, r * 0.3, c.col('#c9d0d6'), 8, 3, 0.7);
  }
  f.rbox(f.b.g, -hu * 0.18, -hv * 0.34, hu * 0.22, -hv * 0.3, Y0 + 0.04, 0.07, c.wc(dayGlassTint(rgb('#7aa3bc'), COOL_LIT, c.on, 0.15)), { e: c.on ? 0.19 : 0 });
  // fill-finish hall and its roof plant
  const u0 = -hu * 0.2, u1 = hu * 0.86, v0 = hv * 0.1, v1 = hv * 0.56, h = 0.15;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#eef0f2'), { top: c.col('#c9d0d6') });
  f.rbox(s, u0 - 0.003, v1 - 0.002, u1 + 0.003, v1 + 0.009, Y0 + 0.045, 0.026, c.col('#2f6fb0'));
  deck(c, u0, v0, u1, v1, Y0 + h, '#e8ecef', '#7da4bc', 2);
  wins(c, u0, v0, u1, v1, Y0 + 0.075, 1, [0], { bays: 6, winH: 0.05, wFrac: 0.6 }, FLOOR_H);
  // WFI tanks, a HEPA stack and cold-chain boxes
  for (let i = 0; i < 3; i++) silo(c, hu * 0.46 + i * 0.1 * (hu + 0.3) * 0.55, -hv * 0.2, Y0, 0.26 * k, 0.04, '#d3dae0', '#b8c0c8', 2, 0.5, 10);
  f.cyl(f.b.m, -hu * 0.74, Y0, hv * 0.4, 0.012, 0.52 * k, c.col('#cfd6dc'), 8, 0.009, c.col('#6f7882'));
  glow(c, -hu * 0.74, Y0 + 0.52 * k + 0.004, hv * 0.4, 0.016, 0.012, 0.016, '#ff6a5a');
  glow(c, hu * 0.36, Y0 + 0.012, v1 + 0.016, 0.06, 0.03, 0.006, '#bfefff', 2.8);
  dockCanopy(c, u0 + 0.05, u1 - 0.05, v1, 0.05, Y0 + 0.09, '#2f6fb0', '#eef0f2');
  if (hu >= 0.8) {
    container(f, -hu * 0.68, Y0, hv * 0.78, true, c.col('#2f6fb0'));
    container(f, -hu * 0.68, Y0 + 0.07, hv * 0.78, true, c.col('#e8ecef'));
  }
  detail(f, () => {
    if (boarded) return;
    f.box(f.b.s, -hu * 0.1, Y0, hv * 0.78, 0.2, 0.07, 0.07, c.col('#e8ecef'), { top: c.col('#c9d0d6') });
    f.box(f.b.s, hu * 0.3, Y0, hv * 0.78, 0.2, 0.07, 0.07, c.col('#cfd6dc'), { top: c.col('#c9d0d6') });
    propBollards(f, [[u0 + 0.04, v1 + 0.06], [u1 - 0.04, v1 + 0.06]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.82, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Electric-arc mini-mill: a tall melt shop with a glowing louvre, a baghouse comb, twin stacks and a magnet-crane scrap yard. */
function buildArcFurnaceMiniMill(lot: Lot): void {
  const c = mk(lot, 383);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8d9094');
  const u0 = -hu * 0.86, u1 = hu * 0.16, v0 = -hv * 0.74, v1 = hv * 0.0, h = 0.34;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#8794a3'), { top: c.col('#7b838b') });
  f.gable(s, um, Y0 + h, vm, u1 - u0, v1 - v0, 0.1, c.col('#a6b0ba'), true, 0.016);
  stripes(f, u0 + 0.03, u1 - 0.03, v0 + 0.02, v1 - 0.02, Y0 + h + 0.004, 7, 0.01, c.col('#7b838b'));
  glow(c, um, Y0 + h * 0.74, v1 + 0.008, (u1 - u0) * 0.7, 0.026, 0.012, '#ff7a2a');
  // baghouse comb behind, ducts and twin stacks
  for (let i = 0; i < 5; i++) {
    const bu = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 4);
    f.box(s, bu, Y0 + 0.06, v0 - 0.0 - 0.07, 0.06, 0.3 * k, 0.07, c.col('#b8c0c8'), { top: c.col('#8f98a2') });
    f.box(s, bu, Y0, v0 - 0.07, 0.036, 0.06, 0.04, c.col('#8f98a2'));
  }
  pipeU(c, u0 + 0.04, hu * 0.5, -hv * 0.86, Y0 + 0.36 * k, 0.014, '#9aa3ab');
  for (const su of [hu * 0.5, hu * 0.7]) shaft(c, su, -hv * 0.86, Y0, 0.62 * k, 0.026, 0.02, '#aeb6be', '#3f444a', [0.5], '#d3dae0', 10);
  // rolling bay along the right
  f.rbox(s, hu * 0.3, -hv * 0.7, hu * 0.86, hv * 0.5, Y0, 0.13, c.col('#9ea7b0'), { top: c.col('#7b838b') });
  f.gable(s, hu * 0.58, Y0 + 0.13, -hv * 0.1, hu * 0.56, hv * 1.2, 0.05, c.col('#b2bac1'), false, 0.012);
  glow(c, hu * 0.58, Y0 + 0.016, hv * 0.5 + 0.008, 0.2, 0.01, 0.006, '#ff6a24');
  // scrap heaps and a magnet portal
  f.dome(s, -hu * 0.6, Y0, hv * 0.55, 0.12, c.col('#8a5a48'), 9, 3, 0.45);
  f.dome(s, -hu * 0.2, Y0, hv * 0.6, 0.1, c.col('#79808a'), 9, 3, 0.45);
  f.dome(s, hu * 0.06, Y0, hv * 0.78, 0.07, c.col('#9a6a54'), 8, 3, 0.45);
  portal(c, -hu * 0.8, hu * 0.1, hv * 0.62, Y0, 0.22, 0.2, '#d9a638', 0.45);
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.5, hv * 0.74, Y0, true, c.col('#8a5a48'), c.col('#e4dccb'));
    propBollards(f, [[-hu * 0.82, hv * 0.78], [hu * 0.14, hv * 0.78]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.8, hv * 0.84, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.24);
}

/** Dairy powder plant: a tall spray-dryer tower on legs with an inverted-cone hopper, milk silos, a tanker bay and process hall. */
function buildSprayDryerDairy(lot: Lot): void {
  const c = mk(lot, 389);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a9adb0');
  const tu = -hu * 0.4, tv = -hv * 0.3, tr = 0.075;
  for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(f.b.m, tu + du * 0.05, Y0, tv + dv * 0.05, 0.012, 0.1, 0.012, c.col('#8f98a2'));
  f.cyl(s, tu, Y0 + 0.02, tv, 0.014, 0.09, c.col('#cfd6dc'), 12, tr);
  f.cyl(s, tu, Y0 + 0.11, tv, tr, 0.55 * k, c.col('#e0e5e9'), 12, tr, c.col('#b8c0c8'));
  f.cyl(s, tu, Y0 + 0.11 + 0.28 * k, tv, tr * 1.04, 0.012, c.col('#8f98a2'), 12);
  f.dome(s, tu, Y0 + 0.11 + 0.55 * k, tv, tr, c.col('#cfd6dc'), 12, 3, 0.4);
  incline(c, [tu + tr + 0.01, Y0 + 0.02, tv + 0.08], [tu + tr + 0.01, Y0 + 0.11 + 0.5 * k, tv + 0.01], '#6f7882', 0.004);
  incline(c, [tu + tr + 0.03, Y0 + 0.02, tv + 0.08], [tu + tr + 0.03, Y0 + 0.11 + 0.5 * k, tv + 0.01], '#6f7882', 0.004);
  glow(c, tu, Y0 + 0.11 + 0.55 * k + 0.022, tv, 0.014, 0.012, 0.014, '#ff6a5a');
  // milk silos in two rows
  for (let i = 0; i < 4; i++) silo(c, hu * 0.42 + (i % 2) * 0.17 * (hu + 0.2) * 0.8, -hv * 0.62 + (i >> 1) * hv * 0.5, Y0, 0.34 * k, 0.062, '#e8ecef', '#c9d0d6', 2, 0.5, 12);
  // process hall with skylights and a tanker canopy
  const u0 = -hu * 0.86, u1 = hu * 0.12, v0 = hv * 0.12, v1 = hv * 0.62, h = 0.17;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#dfe4e8'), { top: c.col('#b8c0c8') });
  f.rbox(s, u0 - 0.003, v1 - 0.002, u1 + 0.003, v1 + 0.008, Y0 + 0.06, 0.024, c.col('#2f7d4f'));
  deck(c, u0, v0, u1, v1, Y0 + h, '#f2f4f6', '#7da4bc', 1);
  wins(c, u0, v0, u1, v1, Y0 + 0.085, 1, [0, 1, 3], { bays: 5, winH: 0.05, wFrac: 0.6 }, FLOOR_H);
  for (let i = 0; i < 3; i++) glow(c, u0 + 0.12 + i * 0.2, Y0 + 0.006, v1, 0.07, 0.05, 0.012, '#ffd08a');
  for (const t of [0.2, 0.38]) glow(c, tu, Y0 + 0.11 + t * k, tv + tr * 0.95, 0.02, 0.03, 0.012, '#ffd08a', 2.8);
  glow(c, tu, Y0 + 0.11 + 0.55 * k + 0.044, tv, 0.01, 0.01, 0.01, '#ffd08a', 2.8);
  f.rbox(s, hu * 0.3, hv * 0.38, hu * 0.86, hv * 0.8, Y0 + 0.1, 0.012, c.col('#e8ecef'), { top: c.col('#c9d0d6') });
  for (const [pu, pv] of [[hu * 0.32, hv * 0.4], [hu * 0.84, hv * 0.4], [hu * 0.32, hv * 0.78], [hu * 0.84, hv * 0.78]]) f.box(f.b.m, pu, Y0, pv, 0.012, 0.1, 0.012, c.col('#9aa3ab'));
  glow(c, hu * 0.58, Y0 + 0.088, hv * 0.8 - 0.004, hu * 0.4, 0.006, 0.006, '#8fe8ff', 3.2);
  pipeBridge(c, tu + tr, -hv * 0.3, hu * 0.36, -hv * 0.3, Y0, 0.18, '#e8ecef', '#2f7d4f');
  cycloneCollector(c, u1 - 0.08, v0 + 0.09, Y0 + h + 0.002, '#e0e5e9', u0 + 0.1, v0 + 0.09, Y0 + h + 0.02);
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.58, hv * 0.58, Y0, true, c.col('#d3dae0'), c.col('#2f7d4f'));
    propBollards(f, [[hu * 0.28, hv * 0.82], [hu * 0.86, hv * 0.82]], Y0, c.col('#5a636c'));
    lampPost(f, -hu * 0.7, hv * 0.82, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.24);
}

/** Industrial megabrewery: cylindroconical fermenters on legs in a tank farm, a copper-domed glass brewhouse and a packaging hall. */
function buildMegaBreweryTankFarm(lot: Lot): void {
  const c = mk(lot, 397);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a7a9a8');
  const brand = stratifiedIndex(lot.tx, lot.ty, 4, 3652);
  const brandHex = ['#2f7d4f', '#c23b32', '#2b74a8', '#d99a2b'][brand];
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 3; i++) {
      const tu = -hu * 0.62 + i * hu * 0.36, tv = hv * 0.0 + r * hv * 0.52, rr = 0.07, hh = (0.2 + 0.03 * ((i + r) % 3)) * k;
      for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(f.b.m, tu + du * 0.04, Y0, tv + dv * 0.04, 0.008, 0.07, 0.008, c.col('#7d848c'));
      f.cyl(f.b.m, tu, Y0 + 0.04, tv, 0.012, 0.06, c.col('#cfd8e0'), 10, rr);
      f.cyl(f.b.m, tu, Y0 + 0.1, tv, rr, hh, c.col('#d8dfe6'), 12, rr, c.col('#b8c0c8'));
      f.cyl(f.b.m, tu, Y0 + 0.1 + hh * 0.55, tv, rr * 1.03, 0.022, c.col(brandHex), 12);
      f.dome(f.b.m, tu, Y0 + 0.1 + hh, tv, rr, c.col('#cfd8e0'), 12, 3, 0.45);
      glow(c, tu, Y0 + 0.1 + hh + rr * 0.45 + 0.002, tv, 0.016, 0.012, 0.016, '#ffd9a0', 2.6);
    }
  }
  // glass brewhouse with copper kettles on its roof
  const u0 = hu * 0.36, u1 = hu * 0.86, v0 = -hv * 0.3, v1 = hv * 0.4, h = 0.2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#8fa6b8'), { top: c.col('#b8bcc0') });
  glass(c, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) / 2 + 0.01, (u1 - u0) / 2 - 0.01, Y0 + 0.012, Y0 + h - 0.012, '#7aa3bc', 0.004);
  glass(c, u0, (v0 + v1) / 2, -1, 0, -(v1 - v0) / 2 + 0.01, (v1 - v0) / 2 - 0.01, Y0 + 0.012, Y0 + h - 0.012, '#7aa3bc', 0.004);
  for (let i = 0; i < 3; i++) {
    const ku = u0 + 0.07 + i * 0.1 * (hu + 0.2) * 0.5;
    f.cyl(f.b.m, ku, Y0 + h, (v0 + v1) / 2, 0.04, 0.05, c.col('#c0724a'), 10, 0.04, c.col('#d08a58'));
    f.dome(f.b.m, ku, Y0 + h + 0.05, (v0 + v1) / 2, 0.04, c.col('#d4905c'), 10, 3, 0.7);
  }
  wins(c, u0, v0, u1, v1, Y0 + 0.02, 1, [1], { bays: 3, winH: 0.06, wFrac: 0.5 }, FLOOR_H);
  // packaging hall behind with a conveyor bridge
  f.rbox(s, -hu * 0.86, -hv * 0.86, hu * 0.3, -hv * 0.5, Y0, 0.15, c.col('#dfe4e8'), { top: c.col('#b8c0c8') });
  f.rbox(s, -hu * 0.86 - 0.003, -hv * 0.5 - 0.002, hu * 0.3 + 0.003, -hv * 0.5 + 0.008, Y0 + 0.05, 0.024, c.col(brandHex));
  wins(c, -hu * 0.86, -hv * 0.86, hu * 0.3, -hv * 0.5, Y0 + 0.075, 1, [0], { bays: 8, winH: 0.04, wFrac: 0.5 }, FLOOR_H);
  incline(c, [hu * 0.3, Y0 + 0.12, -hv * 0.68], [u0 + 0.01, Y0 + 0.17, -hv * 0.3], '#8e99a4', 0.012);
  glow(c, hu * 0.58, Y0 + 0.012, v1 + 0.012, 0.06, 0.03, 0.006, '#ffd27a', 2.8);
  pipeBridge(c, hu * 0.1, -hv * 0.25, u0, -hv * 0.25, Y0, 0.16, '#d8dfe6', '#c0724a');
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.5, hv * 0.72, Y0, true, c.col(brandHex), c.col('#e4dccb'));
    for (let i = 0; i < 3; i++) propPallet(f, -hu * 0.6 + i * 0.09, hv * 0.76, Y0, c.col('#c8d0d8'));
    propBollards(f, [[-hu * 0.68, hv * 0.62], [hu * 0.16, hv * 0.62]], Y0, c.col('#5a636c'));
    lampPost(f, -hu * 0.8, hv * 0.84, Y0, 0.1, c.on);
  });
  yardFlood(c, hu * 0.84, hv * 0.84, 0.24);
}

/** Float-glass line: batch tower, glowing melter, tin bath, long annealing lehr and cutting hall, with A-frame glass racks. */
function buildFloatGlassLine(lot: Lot): void {
  const c = mk(lot, 401);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9c9fa1');
  const v0 = -hv * 0.7, v1 = hv * 0.0, vm = (v0 + v1) / 2;
  // batch house tower with a hopper silo
  f.rbox(s, -hu * 0.86, v0, -hu * 0.62, v1, Y0, 0.3 * k, c.col('#aeb6be'), { top: c.col('#8f98a2') });
  silo(c, -hu * 0.74, vm, Y0 + 0.3 * k, 0.12 * k, 0.05, '#cfd6dc', '#9aa3ab', 1, 0.5, 10);
  // melter, tin bath, lehr, cutting hall
  f.rbox(s, -hu * 0.62, v0, -hu * 0.28, v1, Y0, 0.2, c.col('#8f99a3'), { top: c.col('#7b838b') });
  glow(c, -hu * 0.45, Y0 + 0.08, v1 + 0.006, hu * 0.28, 0.04, 0.012, '#ff7a2a');
  wins(c, -hu * 0.86, v0, -hu * 0.62, v1, Y0, 3, [0], { bays: 1, winH: 0.05, wFrac: 0.5 }, 0.09);
  for (let i = 0; i < 3; i++) glow(c, -hu * 0.2 + (i - 1) * 0.06, Y0 + 0.04, v1 - 0.03, 0.03, 0.02, 0.012, '#ffb454');
  f.rbox(s, -hu * 0.28, v0 + 0.03, hu * 0.0, v1 - 0.03, Y0, 0.1, c.col('#b4bcc4'), { top: c.col('#8f98a2') });
  f.rbox(s, hu * 0.0, v0 + 0.05, hu * 0.5, v1 - 0.05, Y0, 0.08, c.col('#9ab0c4'), { top: c.col('#6f8fb0') });
  stripes(f, hu * 0.02, hu * 0.48, v0 + 0.06, v1 - 0.06, Y0 + 0.082, 6, 0.012, c.col('#c9d6e2'));
  const hu0 = hu * 0.5, hu1 = hu * 0.86;
  f.rbox(s, hu0, v0, hu1, v1, Y0, 0.18, c.col('#cdd3d9'), { top: c.col('#a8b0b8') });
  f.gable(s, (hu0 + hu1) / 2, Y0 + 0.18, vm, hu1 - hu0, v1 - v0, 0.06, c.col('#9aa3ab'), false, 0.012);
  glass(c, (hu0 + hu1) / 2, v1, 0, 1, -(hu1 - hu0) / 2 + 0.01, (hu1 - hu0) / 2 - 0.01, Y0 + 0.04, Y0 + 0.15, '#7aa3bc', 0.004);
  pipeU(c, -hu * 0.62, hu * 0.5, v0 - 0.02, Y0 + 0.24, 0.01, '#8e99a4');
  // A-frame racks of stacked glass sheets
  const gcol = c.wc(dayGlassTint(rgb('#9ec6dc'), COOL_LIT, c.on, 0.15));
  for (let i = 0; i < 4; i++) {
    const ru = -hu * 0.7 + i * hu * 0.36;
    f.prismU(f.b.g, ru - 0.1, ru + 0.1, hv * 0.34, hv * 0.62, Y0 + 0.012, 0.12, gcol);
    f.rbox(f.b.m, ru - 0.1, hv * 0.34 - 0.004, ru + 0.1, hv * 0.34 + 0.004, Y0, 0.012, c.col('#6f7882'));
    f.rbox(f.b.m, ru - 0.1, hv * 0.62 - 0.004, ru + 0.1, hv * 0.62 + 0.004, Y0, 0.012, c.col('#6f7882'));
  }
  sawtoothMonitor(c, hu * 0.04, hu * 0.46, v0 + 0.08, v1 - 0.08, Y0 + 0.084, 2, 0.032, '#9ab0c4');
  detail(f, () => {
    if (boarded) return;
    propForklift(f, hu * 0.6, hv * 0.78, Y0, 1, c.col('#d9a638'));
    propBollards(f, [[-hu * 0.8, hv * 0.68], [hu * 0.46, hv * 0.68]], Y0, c.col('#5a636c'));
    lorry(f, -hu * 0.2, hv * 0.84, Y0, true, c.col('#c8d0d8'), c.col('#e4dccb'));
    lampPost(f, hu * 0.82, hv * 0.84, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
  // crates of packed glass and spare drums behind the cutting hall
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(f.b.s, hu * 0.2 + i * 0.07, Y0, hv * 0.16, 0.05, 0.06, 0.026, c.col('#b98e58'), { top: c.col('#d5ab70'), noBottom: true });
    rearRow(c, hu0, hu1, v0, Y0 + 0.05, Y0 + 0.13, 2);
    drums(f, -hu * 0.86, Y0, hv * 0.12, 3, c.col('#5c6670'), false);
  });
}

/** Textile recycling plant: a sorting shed with a PV mono-pitch roof, a cyclone line, a fibre silo and colourful bale stacks. */
function buildTextileRecyclingPlant(lot: Lot): void {
  const c = mk(lot, 409);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a4a79f');
  const u0 = -hu * 0.86, u1 = hu * 0.42, v0 = -hv * 0.56, v1 = hv * 0.16, h = 0.15, rise = 0.06;
  f.rbox(s, u0, v0, u1, v1, Y0, h, c.col('#9cb8a4'), { top: c.col('#7b838b') });
  const ry = Y0 + h;
  f.quad(s, [u0, ry, v1], [u1, ry, v1], [u1, ry + rise, v0], [u0, ry + rise, v0], c.col('#2f4a78'));
  f.tri(s, [u1, ry, v1], [u1, ry, v0], [u1, ry + rise, v0], c.col('#8caa96'));
  f.tri(s, [u0, ry, v0], [u0, ry, v1], [u0, ry + rise, v0], c.col('#8caa96'));
  f.quad(s, [u1, ry, v0], [u0, ry, v0], [u0, ry + rise, v0], [u1, ry + rise, v0], c.col('#8caa96'));
  for (let i = 1; i < 6; i++) {
    const uu = u0 + ((u1 - u0) * i) / 6;
    f.quad(s, [uu - 0.003, ry + 0.003, v1 - 0.0], [uu + 0.003, ry + 0.003, v1 - 0.0], [uu + 0.003, ry + rise + 0.003, v0], [uu - 0.003, ry + rise + 0.003, v0], c.col('#b8c6d6'));
  }
  wins(c, u0, v0, u1, v1, Y0 + 0.01, 1, [0], { bays: 6, winH: 0.06, wFrac: 0.55 }, FLOOR_H);
  // cyclone line on legs behind the shed, fed by a duct from the fibre silo
  for (let i = 0; i < 4; i++) {
    const cu = u0 + 0.1 + i * ((u1 - u0 - 0.2) / 3), cv = -hv * 0.8;
    for (const [du, dv] of [[-1, -1], [1, 1]]) f.box(f.b.m, cu + du * 0.025, Y0, cv + dv * 0.025, 0.008, 0.12 * k, 0.008, c.col('#7d848c'));
    f.cyl(f.b.m, cu, Y0 + 0.12 * k, cv, 0.01, 0.07, c.col('#b8c0c8'), 8, 0.035);
    f.cyl(f.b.m, cu, Y0 + 0.12 * k + 0.07, cv, 0.035, 0.05, c.col('#cfd6dc'), 10, 0.035, c.col('#9aa3ab'));
  }
  pipeU(c, u0 + 0.06, hu * 0.7, -hv * 0.8, Y0 + 0.12 * k + 0.115, 0.009, '#8e99a4');
  silo(c, hu * 0.7, -hv * 0.6, Y0, 0.4 * k, 0.095, '#6b9a74', '#4f7a5a', 2, 0.5, 12);
  // colourful bale stacks
  const palette = ['#c9a24a', '#c8442f', '#3f6fa8', '#6b9a74', '#d6d0c2', '#8a5a8a'];
  for (let i = 0; i < 8; i++) {
    const bu = -hu * 0.74 + (i % 4) * 0.11 * (hu + 0.3) * 0.9, lvl = i >> 2, bv = hv * 0.5;
    f.box(s, bu, Y0 + lvl * 0.04, bv, 0.09 * (0.5 + hu * 0.5), 0.04, 0.06, c.col(palette[(i * 5 + stratifiedIndex(lot.tx, lot.ty, 6, 3654)) % 6]), { top: c.col('#e8e4d8') });
  }
  glow(c, hu * 0.7, Y0 + 0.012, hv * 0.3, 0.02, 0.02, 0.02, '#8ff0b0', 3.0);
  detail(f, () => {
    if (boarded) return;
    propForklift(f, hu * 0.4, hv * 0.66, Y0, 1, c.col('#d9a638'));
    propBollards(f, [[-hu * 0.78, hv * 0.6], [hu * 0.24, hv * 0.6]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.82, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/** Green-hydrogen works: a grid of white electrolyser modules, two spherical H2 tanks on legs, fin-fan coolers and a PV row. */
function buildHydrogenElectrolyserWorks(lot: Lot): void {
  const c = mk(lot, 419);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#abafb1');
  const cols = lot.w >= 2 ? 4 : 3;
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < cols; i++) {
      const mu = -hu * 0.78 + (i * (hu * 1.0)) / Math.max(1, cols - 1) * 0.9, mv = -hv * 0.34 + r * hv * 0.28;
      f.box(s, mu, Y0, mv, 0.15, 0.075, 0.07, c.col('#eef0f2'), { top: c.col('#c9d0d6') });
      f.box(s, mu, Y0 + 0.02, mv + 0.036, 0.15, 0.016, 0.004, c.col('#2f6fb0'));
      glow(c, mu + 0.05, Y0 + 0.048, mv + 0.037, 0.014, 0.014, 0.004, '#7cf2d0', 3.2);
      detail(f, () => propVent(f, mu - 0.04, mv, Y0 + 0.075, c.col('#8f98a2')));
    }
  }
  pipeU(c, -hu * 0.86, hu * 0.2, -hv * 0.34, Y0 + 0.1, 0.008, '#c9d0d6');
  // hero electrolyser hall behind the module grid, with lit status lights and a window band
  const hl0 = -hu * 0.86, hl1 = hu * 0.0, hb0 = -hv * 0.92, hb1 = -hv * 0.58;
  f.rbox(s, hl0, hb0, hl1, hb1, Y0, 0.18, c.col('#eef0f2'), { top: c.col('#c9d0d6') });
  f.barrelU(s, hl0, hl1, hb0, hb1, Y0 + 0.18, 0.04, c.col('#9fb4c6'), 8, 0, c.col('#eef0f2'));
  wins(c, hl0, hb0, hl1, hb1, Y0 + 0.02, 1, [0], { bays: 6, winH: 0.06, wFrac: 0.5 }, FLOOR_H);
  for (let i = 0; i < 5; i++) glow(c, hl0 + 0.06 + i * ((hl1 - hl0 - 0.12) / 4), Y0 + 0.13, hb1, 0.014, 0.014, 0.012, '#7cf2d0', 3.2);
  // two spheres on leg rings
  for (const [su, sv] of [[hu * 0.5, -hv * 0.5], [hu * 0.5, hv * 0.0]] as Array<[number, number]>) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(f.b.m, su + Math.cos(a) * 0.06, Y0, sv + Math.sin(a) * 0.06, 0.01, 0.1, 0.01, c.col('#8e99a4'));
    }
    f.ellipsoid(f.b.m, su, Y0 + 0.17 * k, sv, 0.095, 0.095, 0.095, c.col('#dfe4e8'), 12, 8);
    f.cyl(f.b.m, su, Y0 + 0.17 * k + 0.09, sv, 0.01, 0.03, c.col('#8e99a4'), 6);
  }
  // fin-fan coolers
  for (let i = 0; i < 3; i++) {
    const fu = -hu * 0.62 + i * hu * 0.3;
    f.rbox(s, fu - 0.06, hv * 0.2, fu + 0.06, hv * 0.34, Y0 + 0.04, 0.03, c.col('#8f99a3'), { top: c.col('#a8b0b8') });
    for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(f.b.m, fu + du * 0.05, Y0, hv * 0.27 + dv * 0.05, 0.008, 0.04, 0.008, c.col('#7d848c'));
    f.cyl(f.b.m, fu, Y0 + 0.07, hv * 0.27, 0.04, 0.006, c.col('#4e545c'), 10);
  }
  // PV row on tilted frames
  for (let i = 0; i < 3; i++) {
    const pu = -hu * 0.74 + i * hu * 0.46;
    f.quad(s, [pu, Y0 + 0.012, hv * 0.8], [pu + hu * 0.4, Y0 + 0.012, hv * 0.8], [pu + hu * 0.4, Y0 + 0.07, hv * 0.62], [pu, Y0 + 0.07, hv * 0.62], c.col('#2f4a78'));
    f.rbox(f.b.m, pu, hv * 0.8 - 0.004, pu + hu * 0.4, hv * 0.8 + 0.004, Y0, 0.012, c.col('#8e99a4'));
  }
  // control building and a vent stack with a steady red lamp
  f.rbox(s, hu * 0.62, hv * 0.16, hu * 0.86, hv * 0.46, Y0, 0.1, c.col('#d3dae0'), { top: c.col('#b8c0c8') });
  glass(c, hu * 0.74, hv * 0.46, 0, 1, -hu * 0.1, hu * 0.1, Y0 + 0.03, Y0 + 0.08, '#7aa3bc', 0.004);
  f.cyl(f.b.m, hu * 0.78, Y0, -hv * 0.84, 0.012, 0.55 * k, c.col('#cfd6dc'), 8, 0.009, c.col('#6f7882'));
  glow(c, hu * 0.78, Y0 + 0.55 * k + 0.004, -hv * 0.84, 0.016, 0.012, 0.016, '#ff4a3a');
  pipeBridge(c, hu * 0.0, -hv * 0.72, hu * 0.42, -hv * 0.72, Y0, 0.15, '#eef0f2', '#2f6fb0');
  detail(f, () => {
    if (boarded) return;
    lorry(f, -hu * 0.1, hv * 0.62, Y0, true, c.col('#dfe4e8'), c.col('#2f6fb0'));
    propBollards(f, [[hu * 0.36, hv * 0.12], [hu * 0.64, hv * 0.12]], Y0, c.col('#5a636c'));
    lampPost(f, hu * 0.5, hv * 0.8, Y0, 0.1, c.on);
  });
  yardFlood(c, -hu * 0.84, hv * 0.84, 0.22);
}

/* ============================================================================================ */
/* Registry                                                                                     */
/* ============================================================================================ */

export const IND_HEAVY_CATALOG: readonly ComIndVariantEntry[] = [
  // Age I
  { name: 'boilerHouseChimney', label: 'Victorian Boiler House & Chimney', style: 'Brick Boiler House', fn: buildBoilerHouse, structures: ['factory'], minEra: 1 },
  { name: 'cupolaIronFoundry', label: 'Cupola Iron Foundry', style: 'Iron Foundry', fn: buildCupolaFoundry, structures: ['factory'], minEra: 1 },
  { name: 'stoneBlastFurnace', label: 'Stone Blast Furnace Works', style: 'Ironmaster Furnace', fn: buildBlastFurnaceWorks, structures: ['factory'], minEra: 1 },
  { name: 'coneKilnGlassworks', label: 'Cone-Kiln Glassworks', style: 'Glass Cone Works', fn: buildGlassworksCone, structures: ['factory'], minEra: 1 },
  { name: 'bottleKilnPotteries', label: 'Bottle-Kiln Potteries', style: 'Staffordshire Potbank', fn: buildBottleKilnPotteries, structures: ['factory'], minEra: 1 },
  { name: 'hoistFlourMill', label: 'Hoist-Loft Flour Mill & Bins', style: 'Timber-Bin Flour Mill', fn: buildHoistFlourMill, structures: ['food_plant'], minEra: 1 },
  { name: 'copperKettleBrewhouse', label: 'Copper-Kettle Tower Brewery', style: 'Victorian Brewhouse', fn: buildCopperKettleBrewhouse, structures: ['brewery'], minEra: 1 },
  { name: 'maltHouseKilns', label: 'Pyramid-Roof Malt House', style: 'Kiln Maltings', fn: buildMaltHouseKilns, structures: ['brewery', 'food_plant'], minEra: 1 },
  { name: 'rickhouseDistillery', label: 'Bonded Rickhouse Distillery', style: 'Rickhouse Row', fn: buildRickhouseDistillery, structures: ['brewery'], minEra: 1 },
  { name: 'sugarRefineryBlock', label: 'Louvred Sugar Refinery', style: 'Sugar-Loaf Refinery', fn: buildSugarRefineryBlock, structures: ['food_plant'], minEra: 1 },
  // Age II
  { name: 'sawtoothWeavingShed', label: 'Sawtooth Weaving Shed', style: 'North-Light Weaving Mill', fn: buildSawtoothWeavingShed, structures: ['textile_plant', 'factory'], minEra: 2 },
  { name: 'juteMillCampanile', label: 'Jute Mill & Campanile Stack', style: 'Italianate Jute Mill', fn: buildJuteMillCampanile, structures: ['textile_plant'], minEra: 2 },
  { name: 'dyeWorksDryingTowers', label: 'Dye Works & Drying Towers', style: 'Slatted Dye Works', fn: buildDyeWorksDryingTowers, structures: ['textile_plant'], minEra: 2 },
  { name: 'rollingMillHall', label: 'Steel Rolling Mill Hall', style: 'Hot-Strip Rolling Mill', fn: buildRollingMillHall, structures: ['factory'], minEra: 3 },
  { name: 'shipbuildingBerth', label: 'Shipbuilding Berth & Gantry', style: 'Shipyard Slipway', fn: buildShipbuildingBerth, structures: ['factory'], minEra: 3 },
  { name: 'cementKilnWorks', label: 'Cement Kiln Works', style: 'Rotary-Kiln Cement Plant', fn: buildCementKilnWorks, structures: ['factory'], minEra: 3 },
  { name: 'royalArsenal', label: 'Royal Arsenal Compound', style: 'Walled Ordnance Arsenal', fn: buildRoyalArsenal, structures: ['factory', 'auto_plant'], minEra: 2 },
  { name: 'meatPackingHouse', label: 'Stockyard Meat-Packing House', style: 'Packinghouse', fn: buildMeatPackingHouse, structures: ['food_plant'], minEra: 3 },
  { name: 'bakeryWorks', label: 'Industrial Bakery Works', style: 'Bakehouse Works', fn: buildBakeryWorks, structures: ['food_plant'], minEra: 3 },
  { name: 'daylightAssemblyWorks', label: 'Daylight Assembly Works', style: 'Concrete-Frame Assembly Plant', fn: buildDaylightAssemblyWorks, structures: ['auto_plant'], minEra: 3 },
  { name: 'engineTestWorks', label: 'Engine Works & Test Cells', style: 'Engine Erecting Works', fn: buildEngineTestWorks, structures: ['auto_plant', 'factory'], minEra: 3 },
  { name: 'denimFinishingMill', label: 'Denim Dye & Finishing Mill', style: 'Indigo Denim Mill', fn: buildDenimFinishingMill, structures: ['textile_plant'], minEra: 3 },
  { name: 'lagerCellarBrewery', label: 'Lager Brewery & Grass-Roof Cellars', style: 'Bavarian Lager Brewery', fn: buildLagerCellarBrewery, structures: ['brewery'], minEra: 2 },
  // Age III
  { name: 'evGigaHall', label: 'EV Gigafactory Stepped Hall', style: 'Solar Gigafactory', fn: buildEvGigaHall, structures: ['auto_plant'], minEra: 5 },
  { name: 'rooftopTrackPlant', label: 'Rooftop Test-Track Plant', style: 'Lingotto-Style Track Factory', fn: buildRooftopTrackPlant, structures: ['auto_plant'], minEra: 4 },
  { name: 'glassSteelLabPlant', label: 'Glass & Steel Lab Plant', style: 'X-Braced Pharma Lab', fn: buildGlassSteelLabPlant, structures: ['pharma_lab'], minEra: 4 },
  { name: 'cleanroomBlock', label: 'Cleanroom Block & HEPA Stacks', style: 'Cleanroom Fab Block', fn: buildCleanroomBlock, structures: ['pharma_lab'], minEra: 4 },
  { name: 'biotechPilotPlant', label: 'Biotech Pilot Bioreactor Plant', style: 'Bioreactor Courtyard', fn: buildBiotechPilotPlant, structures: ['pharma_lab'], minEra: 4 },
  { name: 'vaccinePodPlant', label: 'Vaccine Pod Plant', style: 'Octagon Vaccine Campus', fn: buildVaccinePodPlant, structures: ['pharma_lab'], minEra: 5 },
  { name: 'arcFurnaceMiniMill', label: 'Arc-Furnace Mini-Mill', style: 'EAF Steel Mini-Mill', fn: buildArcFurnaceMiniMill, structures: ['factory'], minEra: 4 },
  { name: 'sprayDryerDairy', label: 'Spray-Dryer Dairy Powder Plant', style: 'Milk-Powder Tower', fn: buildSprayDryerDairy, structures: ['food_plant'], minEra: 4 },
  { name: 'megaBreweryTankFarm', label: 'Megabrewery Fermenter Farm', style: 'Cylindroconical Tank Farm', fn: buildMegaBreweryTankFarm, structures: ['brewery', 'food_plant'], minEra: 4 },
  { name: 'floatGlassLine', label: 'Float-Glass Production Line', style: 'Float Glass Works', fn: buildFloatGlassLine, structures: ['factory'], minEra: 4 },
  { name: 'textileRecyclingPlant', label: 'Textile Recycling Plant', style: 'Circular Fibre Plant', fn: buildTextileRecyclingPlant, structures: ['textile_plant'], minEra: 4 },
  { name: 'hydrogenElectrolyserWorks', label: 'Green-Hydrogen Electrolyser Works', style: 'Hydrogen Sphere Farm', fn: buildHydrogenElectrolyserWorks, structures: ['factory', 'pharma_lab'], minEra: 5 },
];
