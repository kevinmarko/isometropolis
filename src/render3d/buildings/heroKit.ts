/**
 * Local helpers shared by the hero-building files (landmarks / civic / industrial / wonders).
 * Kept separate from kit.ts (owned by another engineer).
 */
import type { GeoBatch } from '../geoKit.ts';
import { Frame, P, RGB, rgb, shade } from './kit.ts';

export {
  pitchedRoof,
  chimneyStack,
  mooringBollard,
  timberPiling,
  pierPilings,
  seawallCoping,
  cargoCrates,
  waterfrontGangway,
  plinth,
  cornice,
  awning,
  chamferedBlock,
  chamferedPodium,
  lShapeBlock,
  uShapeCourtyardBlock,
  hShapeBlock,
  groundPlaza,
} from './kit.ts';
export type { PitchedRoofOpts, WingFootprintOpts, GroundPlazaOpts } from './kit.ts';

export const TEAL = rgb('#5fa08c');
export const TEAL_DARK = rgb('#4a8676');
export const LIME_HI = rgb('#d9cfb8');
export const LIME_LO = rgb('#b9a98a');
export const SANDSTONE = rgb('#c9a06a');
export const BRICK = rgb('#a8483a');
export const CONCRETE = rgb('#bfc3c6');

/**
 * Round-headed (arched) vertical panel on the plane with outward normal (nu, nv)
 * through (cu, cv). `tc` is the tangential centre, `hw` the half width.
 */
export function archFace(
  f: Frame,
  bat: GeoBatch,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  tc: number,
  hw: number,
  y0: number,
  y1: number,
  col: RGB,
  e = 0,
  off = 0.004,
  seg = 6
): void {
  const tu = nv, tv = -nu;
  const bu = cu + nu * off, bv = cv + nv * off;
  const ys = Math.max(y0 + 0.01, y1 - hw);
  const r = Math.min(hw, y1 - ys);
  const P3 = (t: number, y: number): [number, number, number] => [bu + tu * (tc + t), y, bv + tv * (tc + t)];
  const c = P3(0, (y0 + ys) / 2);
  const ring: Array<[number, number, number]> = [P3(-hw, y0), P3(hw, y0), P3(hw, ys)];
  for (let i = 1; i < seg; i++) {
    const a = (i / seg) * Math.PI;
    ring.push(P3(Math.cos(a) * hw, ys + Math.sin(a) * r));
  }
  ring.push(P3(-hw, ys));
  for (let i = 0; i < ring.length; i++) {
    f.tri(bat, c, ring[i], ring[(i + 1) % ring.length], col, e);
  }
}

/**
 * Sawtooth factory roof: n teeth running along u, each sloped up toward +v with a
 * vertical glazed face on its +v side. Returns the roof top y.
 */
export function sawtooth(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  n: number,
  h: number,
  col: RGB,
  glass: RGB,
  glassE = 0
): number {
  const s = f.b.s;
  const dv = (v1 - v0) / n;
  for (let i = 0; i < n; i++) {
    const va = v0 + i * dv, vb = va + dv;
    const shadeC = shade(col, i % 2 ? 0.96 : 1.02);
    f.quad(s, [u1, y, va], [u0, y, va], [u0, y + h, vb], [u1, y + h, vb], shadeC);
    f.face(glassE > 0 ? f.b.e : f.b.g, (u0 + u1) / 2, vb, 0, 1, -(u1 - u0) / 2, (u1 - u0) / 2, y, y + h, glass, glassE, 0.0015);
    // corrugation ribs
    for (let k = 1; k < 4; k++) {
      const uu = u0 + (k / 4) * (u1 - u0);
      f.quad(s, [uu + 0.003, y + 0.001, va], [uu - 0.003, y + 0.001, va], [uu - 0.003, y + h + 0.002, vb], [uu + 0.003, y + h + 0.002, vb], shade(col, 0.82));
    }
  }
  // end caps (triangles under each tooth)
  for (let i = 0; i < n; i++) {
    const va = v0 + i * dv, vb = va + dv;
    f.tri(s, [u1, y, va], [u1, y + h, vb], [u1, y, vb], shade(col, 0.8));
    f.tri(s, [u0, y, va], [u0, y, vb], [u0, y + h, vb], shade(col, 0.8));
  }
  return y + h;
}

/** Blue-and-orange ship-to-shore gantry crane facing +v (boom out over water). */
export function gantryCrane(
  f: Frame,
  cu: number,
  y: number,
  cv: number,
  scale: number,
  blue: RGB,
  orange: RGB,
  boomLen: number,
  boxCol: RGB | null,
  lit: boolean
): void {
  const m = f.b.m;
  const ch = 0.5 * scale;
  const w = 0.17 * scale, d = 0.26 * scale;
  const t = 0.022 * scale;
  // portal legs and cross beams
  for (const du of [-w / 2, w / 2]) {
    for (const dv of [-d / 2, d / 2]) {
      f.box(m, cu + du, y, cv + dv, t, ch, t, blue);
    }
    f.box(m, cu + du, y + ch * 0.5, cv, t * 0.8, t * 0.8, d, shade(blue, 0.9));
  }
  f.box(m, cu, y + ch, cv, w + t, t * 1.2, d + t, blue);
  f.box(m, cu, y + ch - t, cv - d / 2, w, t, t, shade(blue, 0.8));
  // machinery house + boom (orange)
  f.box(m, cu, y + ch + t * 1.2, cv - d * 0.3, w * 0.8, t * 2.4, d * 0.5, orange);
  f.box(m, cu, y + ch + t * 0.4, cv + boomLen / 2 - d / 2 + 0.02, t * 1.5, t * 1.3, boomLen, orange);
  // backreach + A-frame mast with stays
  f.box(m, cu, y + ch + t * 0.4, cv - d / 2 - 0.1 * scale, t * 1.4, t * 1.1, 0.2 * scale, shade(orange, 0.92));
  f.box(m, cu, y + ch + t * 1.2, cv - d * 0.05, t * 1.2, 0.12 * scale, t * 1.2, orange);
  // trolley + spreader + hanging container
  const tv = cv + boomLen * 0.72 - d / 2;
  f.box(m, cu, y + ch - t * 0.2, tv, t * 2.2, t * 1.2, t * 2.4, P.steelDark);
  if (boxCol) {
    f.box(m, cu, y + ch * 0.55, tv, t * 0.5, ch * 0.25, t * 0.5, P.steelDark);
    f.box(m, cu, y + ch * 0.42, tv, 0.058 * scale, 0.034 * scale, 0.11 * scale, boxCol);
  }
  if (lit) f.box(f.b.e, cu, y + ch + t * 3.6, cv - d * 0.05, t * 0.9, t * 0.9, t * 0.9, rgb('#ff7a3d'), { e: 1 });
}
