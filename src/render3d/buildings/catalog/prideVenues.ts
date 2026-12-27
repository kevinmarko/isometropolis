/**
 * Extended Gay Bar look catalog (7 variants). Base builders (buildGayBar, buildNaturistCamp) and shared
 * helpers live in ../prideCore.ts so they stay in engine-core without pulling this catalog eagerly.
 */
import { rgb, shade, type V3 } from '../../geoKit.ts';
import {
  FLOOR_H,
  detail,
  lampPost,
  mansard,
  pitchedRoof,
  steppedGable,
  weatherCol,
  windowRows,
  type Lot,
} from '../kit.ts';
import { wallKit } from './civicTrim.ts';
import { WARM_LIT, dayGlassTint } from '../world/shared.ts';
import type { CivicStyleEntry } from '../civicStyleCatalog.ts';
import {
  type C, type Rect, type ShopO, type WallO,
  Y0, STEEL, DARK, WARM, PRIDE, SAPPHIC,
  mk, K, fr, patch, pane, lamp, tube, tubeRing, disc, arch, archWin,
  walls, edge, letters, sign, roofSign, blade, shopfront, bandAwning,
  glass, glassBox, door, festoon, pole, table, shadeTable, planter,
  bush, plant, stack, steps, flag, crossing,
  buildGayBar, buildNaturistCamp,
} from '../prideCore.ts';

export {
  type C, type Rect, type ShopO, type WallO,
  Y0, STEEL, DARK, WARM,
  mk, K, fr, patch, pane, lamp, tube, tubeRing, disc, arch, archWin,
  walls, edge, letters, sign, roofSign, blade, shopfront, bandAwning,
  glass, glassBox, door, festoon, pole, table, shadeTable, planter,
  bush, plant, stack, steps,
  buildGayBar, buildNaturistCamp,
};

function buildVaultDanceBar(lot: Lot): void {
  const c = mk(lot, 103, '#8f8c8e');
  const { f, s } = c;
  const r = fr(c, -0.72, -0.86, 0.72, 0.5);
  const [u0, v0, u1, v1] = r;
  const wall = K(c, '#75568c'), trim = K(c, '#efe6d6'), zinc = K(c, '#b9c0c6');
  const H = 0.13 + 0.03 * c.sz, rise = 0.17 + 0.09 * c.sz;
  f.rbox(s, u0, v0, u1, v1, Y0, H, wall, { top: zinc });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.026, shade(wall, 0.7));
  f.barrelV(s, u0, u1, v0, v1, Y0 + H, rise, zinc, 12, 0, wall);
  // standing seams across the vault
  const hw = (u1 - u0) / 2, ribs = 4 * c.sz;
  for (let k = 0; k <= ribs; k++) {
    const v = v0 + 0.012 + (k / ribs) * (v1 - v0 - 0.024);
    f.barrelV(s, u0 - 0.007, u1 + 0.007, v - 0.007, v + 0.007, Y0 + H, rise + 0.007, k === ribs ? trim : shade(zinc, 0.85), 12, 0, k === ribs ? trim : shade(zinc, 0.85));
  }
  // fan window: six wedges, one per stripe, red at the left
  const cy = Y0 + H + 0.012, fv = v1 + 0.0125;
  for (let i = 0; i < 6; i++) {
    const a = Math.PI - (i / 6) * Math.PI - 0.03, b = Math.PI - ((i + 1) / 6) * Math.PI + 0.03;
    const p = (t: number, k: number): V3 => [Math.cos(t) * hw * k, cy + Math.sin(t) * (rise - 0.012) * k, fv];
    // steady stained-glass light (the window schedule would switch single colours off)
    if (c.on) f.quad(f.b.e, p(b, 0.26), p(b, 0.84), p(a, 0.84), p(a, 0.26), PRIDE[i], 3.35);
    else f.quad(s, p(b, 0.26), p(b, 0.84), p(a, 0.84), p(a, 0.26), shade(weatherCol(lot, PRIDE[i]), 0.6));
  }
  // doors under a deep canopy with bulbs
  glass(c, 0, v1, -hw * 0.5, hw * 0.5, Y0 + 0.006, Y0 + 0.09, 4, undefined, trim, 0.84);
  f.rbox(s, -hw * 0.62, v1, hw * 0.62, v1 + 0.1, Y0 + 0.1, 0.022, trim, { top: shade(wall, 1.2) });
  letters(c, -hw * 0.5, hw * 0.5, v1 + 0.1025, Y0 + 0.104, Y0 + 0.119, rgb('#ff5fae'), 9);
  for (let i = 0; i < 5; i++) lamp(c, -hw * 0.5 + i * hw * 0.25, Y0 + 0.092, v1 + 0.07, 0.012, 0.007, 0.012);
  for (const d of [1, 3]) windowRows(f, u0, v0, u1, v1, d, [Y0 + 0.05], c.seed + d, { bays: 4 * c.sz, wFrac: 0.5, winH: 0.05, col: rgb('#5a6c86'), lit: c.lit, sill: trim });
  // mirror ball on the ridge
  const by = Y0 + H + rise + 0.006, br = 0.036 + 0.01 * c.sz, bv = v1 - 0.12;
  pole(c, 0, by, bv, 0.03, DARK, 0.007);
  f.ellipsoid(c.m, 0, by + 0.026 + br, bv, br, br, br, K(c, '#dfe6ee'), 10, 6);
  detail(f, () => {
    for (let i = 0; i < 8; i++) lamp(c, Math.cos(i * 0.785) * (br + 0.001), by + 0.02 + br + (i % 2) * 0.018 - 0.009, bv + Math.sin(i * 0.785) * (br + 0.001), 0.008, 0.008, 0.008, rgb('#d8f0ff'));
    for (const k of [-1, 1]) for (let i = 0; i < 3; i++) pole(c, k * hw * 0.5, Y0, v1 + 0.12 + i * 0.035, 0.036, rgb('#d7b14a'), 0.004);
  });
  planter(c, -c.hu * 0.78, Y0, c.hv - 0.06, 0.09, 0.03);
  planter(c, c.hu * 0.78, Y0, c.hv - 0.06, 0.09, 0.03);
}

/** Women's bar: a green-tiled pub front under a tall mansard, flower boxes, and an awning edge in dark orange, white and dark rose. */
function buildTiledWomensBar(lot: Lot): void {
  const c = mk(lot, 107, '#c2b6a4');
  const { f, s } = c;
  const r = fr(c, -0.8, -0.82, 0.3, 0.44);
  const [u0, v0, u1, v1] = r;
  const tile = K(c, '#2f7d74'), brick = K(c, '#d9b48c'), cream = K(c, '#f6ecd8');
  const floors = 2 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, floors, { wall: brick, trim: cream, gh: 0.145, shop: true, bay: 0.17 });
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.145, { frame: K(c, '#e0b85c'), fascia: tile, rise: tile, door: K(c, '#a8475c'), ink: rgb('#ffe9c0'), letters: 7, doorI: 0 });
  bandAwning(c, u0 + 0.04, u1 - 0.02, v1, Y0 + 0.08, 0.075, SAPPHIC.map((k) => weatherCol(lot, k)), c.sz);
  const mt = mansard(f, u0, v0, u1, v1, top, 0.11, K(c, '#7d6a86'), c.lit, c.seed);
  f.rbox(s, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, mt - 0.012, 0.022, cream, { top: K(c, '#a99fae') });
  stack(c, u1 - 0.1, v0 + 0.12, mt, 0.09, brick, 0.05, true);
  // garden room on the right with a pitched glass roof
  const g: Rect = [u1 + 0.012, v0 + 0.1, c.hu * 0.86, v1 - 0.1];
  const gt = glassBox(c, g, Y0, 0.1, 0.09, cream, { frame: cream, ov: 0.008, e: 0.76 });
  f.gable(c.g, (g[0] + g[2]) / 2, gt, (g[1] + g[3]) / 2, g[2] - g[0], g[3] - g[1], 0.07, K(c, '#8fc0c4'), false, 0.004);
  // window boxes in bloom
  for (let i = 0; i < 3 * c.sz; i++) {
    const u = u0 + 0.06 + (i + 0.5) * ((u1 - u0 - 0.12) / (3 * c.sz));
    f.box(s, u, Y0 + 0.147, v1 + 0.018, 0.07, 0.012, 0.022, cream);
    f.box(s, u, Y0 + 0.159, v1 + 0.018, 0.062, 0.012, 0.018, K(c, i % 2 ? '#e2688f' : '#f0924a'));
  }
  // side terrace
  patch(c, [u1 + 0.03, v1 - 0.06, c.hu * 0.9, c.hv - 0.05], '#d9c6a0');
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = u1 + 0.09 + (i % c.sz) * 0.24 + (i >= c.sz ? 0.06 : 0), v = v1 + (i >= c.sz ? 0.16 : 0.03);
    shadeTable(c, Math.min(u, c.hu - 0.09), Y0 + 0.003, Math.min(v, c.hv - 0.09), K(c, i % 2 ? '#f4ecdc' : '#c9557c'));
  }
  flag(c, u1 - 0.05, Y0 + 0.17, v1 + 0.016, 0.13, 0.1, 0.11, 0.17, 1, SAPPHIC);
  bush(c, c.hu - 0.1, Y0, -c.hv + 0.12, 0.07, K(c, '#5b9a4c'), 0.07);
  lampPost(f, u0 + 0.02, c.hv - 0.07, Y0, 0.13, c.on);
}

/** Drag cabaret: a little Art Deco theatre with a stepped cream front, a bulb-lined marquee, red drapes and rainbow risers up to the doors. */
function buildDragCabaret(lot: Lot): void {
  const c = mk(lot, 109, '#a79f98');
  const { f, s } = c;
  const r = fr(c, -0.8, -0.86, 0.8, 0.3);
  const [u0, v0, u1, v1] = r;
  const cream = K(c, '#f0dfc2'), rose = K(c, '#c65a72'), gold = K(c, '#dcb24c'), red = K(c, '#a82a3c');
  const H = 0.26 + 0.05 * c.sz;
  f.rbox(s, u0, v0, u1, v1 - 0.04, Y0, H - 0.06, rose, { top: K(c, '#b9aaa8') });
  edge(c, [u0, v0, u1, v1 - 0.04], Y0 + H - 0.06, cream);
  for (const d of [1, 3]) windowRows(f, u0, v0, u1, v1 - 0.04, d, [Y0 + 0.07], c.seed + d, { bays: 3 * c.sz, wFrac: 0.4, winH: 0.08, col: rgb('#55627a'), lit: c.lit, sill: cream });
  // stepped screen front: five fins, tallest in the middle
  const W = u1 - u0;
  for (const [k, hh] of [[0, 0.17], [1, 0.09], [2, 0]] as const) {
    const a = W * (0.1 + k * 0.197);
    f.rbox(s, -a, v1 - 0.04 - k * 0.002, a, v1 - k * 0.012, Y0, H + hh, k === 0 ? cream : k === 1 ? shade(cream, 0.94) : rose, { top: gold });
  }
  for (const k of [-1, 1]) for (const j of [0.13, 0.17, 0.21]) tube(c, k * W * j - 0.004, v1 - 0.012, k * W * j + 0.004, v1 - 0.003, Y0 + 0.2, H - 0.16, j === 0.17 ? rgb('#ffd05a') : rgb('#ff6f9f'));
  // vertical window with drapes under a gold sunburst star
  pane(c, 0, v1, 0, 1, -W * 0.06, W * 0.06, Y0 + 0.2, Y0 + H + 0.05, rgb('#6a5a70'), 2.55);
  for (const k of [-1, 1]) f.rbox(s, k > 0 ? W * 0.035 : -W * 0.064, v1, k > 0 ? W * 0.064 : -W * 0.035, v1 + 0.01, Y0 + 0.2, H - 0.15, red);
  const sy = Y0 + H + 0.215, sr = 0.05 + 0.012 * c.sz;
  pole(c, 0, Y0 + H + 0.16, v1 - 0.02, 0.05, gold, 0.006);
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + i * (Math.PI * 0.4), n = 0.42;
    for (const q of [-1, 1]) {
      const b = a + q * Math.PI * 0.2;
      const A: V3 = [0, sy + 0.02, v1 - 0.008], T: V3 = [Math.cos(a) * sr, sy + 0.02 + Math.sin(a) * sr, v1 - 0.014], N: V3 = [Math.cos(b) * sr * n, sy + 0.02 + Math.sin(b) * sr * n, v1 - 0.014];
      const col = shade(rgb('#ffd45e'), q > 0 ? 1 : 0.86);
      const bat = c.on ? f.b.e : s;
      if (q > 0) f.tri(bat, A, T, N, col, c.on ? 2.6 : 0);
      else f.tri(bat, A, N, T, col, c.on ? 2.6 : 0);
    }
  }
  // porch floor, marquee and doors
  const ph = 0.036;
  f.rbox(s, -W * 0.3, v1, W * 0.3, v1 + 0.07, Y0, ph, shade(cream, 0.9), { top: K(c, '#d9c9b2') });
  glass(c, 0, v1, -W * 0.2, W * 0.2, Y0 + ph + 0.002, Y0 + 0.125, 4, rgb('#76606a'), gold, 2.55);
  f.rbox(s, -W * 0.34, v1 + 0.004, W * 0.34, v1 + 0.12, Y0 + 0.14, 0.045, cream, { top: rose });
  letters(c, -W * 0.3, W * 0.3, v1 + 0.1225, Y0 + 0.149, Y0 + 0.176, rgb('#ff4f7e'), 10);
  const nb = 9 * c.sz;
  for (let i = 0; i < nb; i++) lamp(c, -W * 0.33 + (i * W * 0.66) / (nb - 1), Y0 + 0.13, v1 + 0.112, 0.011, 0.009, 0.011);
  // the rainbow: six shallow steps, violet at the pavement and red at the top
  const run = Math.min(0.021, (c.hv - 0.03 - v1 - 0.07) / 6);
  for (let i = 0; i < 6; i++) {
    const back = v1 + 0.07, front = back + run * (6 - i);
    f.rbox(s, -W * 0.18, back, W * 0.18, front, Y0 + i * 0.006, 0.006, weatherCol(lot, PRIDE[5 - i]), { top: weatherCol(lot, PRIDE[5 - i]) });
  }
  for (const k of [-1, 1]) {
    planter(c, k * W * 0.42, Y0, c.hv - 0.06, 0.09, 0.034, cream);
    detail(f, () => {
      f.rbox(s, k * W * 0.27 - 0.03, v1 + 0.135, k * W * 0.27 + 0.03, v1 + 0.143, Y0, 0.07, gold);
      f.face(s, k * W * 0.27, v1 + 0.143, 0, 1, -0.022, 0.022, Y0 + 0.01, Y0 + 0.06, rose, 0, 0.002);
    });
  }
  plant(c, -W * 0.25, v0 + 0.14, Y0 + H - 0.06);
  // a stage door and dressing-room windows behind, bins and a queue rail
  detail(f, () => {
    for (let i = 0; i < 3 * c.sz; i++) pane(c, u0 + (i + 0.5) * ((u1 - u0) / (3 * c.sz)), v0, 0, -1, -0.026, 0.026, Y0 + 0.11, Y0 + 0.17, rgb('#55627a'), 2.55);
    wallKit(f, u0, v0, u1, v1 - 0.04, Y0, Y0 + H - 0.06, { pipe: shade(rose, 0.65), trim: cream, door: red, hu: c.hu, hv: c.hv });
    for (const k of [-1, 1]) for (let i = 0; i < 3; i++) f.box(s, k * (W * 0.3 + i * 0.045), Y0, v1 + 0.05, 0.0085, 0.05, 0.0085, gold, { noBottom: true });
    for (const k of [-1, 1]) f.box(s, k * (W * 0.3 + 0.045), Y0 + 0.045, v1 + 0.05, 0.1, 0.0065, 0.0065, red);
  });
}

/** Piano bar: a slim stone house whose ground-floor awning is a run of piano keys, with a bowed upstairs window and a small flag. */
function buildPianoBar(lot: Lot): void {
  const c = mk(lot, 113, '#b2aca2');
  const { f, s } = c;
  const r = fr(c, -0.62, -0.84, 0.62, 0.4);
  const [u0, v0, u1, v1] = r;
  const stone = K(c, '#e6d8bb'), navy = K(c, '#34496f'), brass = K(c, '#d6ab4a');
  const floors = 3 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, floors, { wall: stone, trim: K(c, '#f8f0de'), gh: 0.15, shop: true, blind: [0], bay: 0.16 });
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.15, { frame: brass, fascia: navy, rise: navy, door: navy, ink: WARM, letters: 6, units: 4 * c.sz + 1, doorI: 4 * c.sz });
  // bowed window: a half drum over the shopfront with glazing bars
  const br = Math.min(0.2, (u1 - u0) * 0.3), by = Y0 + 0.152, bh = top - by - 0.03, bu = u0 + (u1 - u0) * 0.5;
  f.cyl(s, bu, by, v1 - 0.02, br, bh, shade(stone, 1.04), 14, br, navy);
  for (let k = 0; k < floors - 1; k++) {
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.14 + i * 0.144), b = Math.PI * (0.14 + (i + 1) * 0.144) - 0.05;
      const q = (t: number, y: number): V3 => [bu + Math.cos(t) * (br + 0.004), y, v1 - 0.02 + Math.sin(t) * (br + 0.004)];
      const y = by + 0.022 + k * FLOOR_H;
      f.quad(c.g, q(b, y), q(a, y), q(a, y + 0.066), q(b, y + 0.066), dayGlassTint(rgb('#5d7488'), WARM_LIT, c.on, 0.15), c.on ? 0.6 + 0.05 * i : 0);
    }
  }
  f.cyl(c.m, bu, by + bh, v1 - 0.02, br + 0.012, 0.012, brass, 14, br + 0.012);
  const mt = mansard(f, u0, v0, u1, v1, top, 0.12, K(c, '#5f6e80'), c.lit, c.seed);
  f.rbox(s, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, mt - 0.012, 0.022, stone, { top: K(c, '#9aa2a8') });
  stack(c, u0 + 0.09, v0 + 0.1, mt, 0.1, stone, 0.05, true);
  stack(c, u1 - 0.09, v0 + 0.1, mt, 0.1, stone, 0.05, true);
  // keyboard canopy: white keys with black keys raised between them
  const kv0 = v1 + 0.016, kv1 = v1 + 0.13, ky = Y0 + 0.108, keys = 14 * c.sz, kw = (u1 - u0 - 0.02) / keys;
  if (!c.boarded) {
    for (let i = 0; i < keys; i++) f.rbox(s, u0 + 0.01 + i * kw + 0.0015, kv0, u0 + 0.01 + (i + 1) * kw - 0.0015, kv1, ky, 0.012, K(c, '#fbf7ec'));
    for (let i = 1; i < keys; i++) if (![0, 3].includes(i % 7)) f.rbox(s, u0 + 0.01 + i * kw - kw * 0.28, kv0, u0 + 0.01 + i * kw + kw * 0.28, kv0 + 0.07, ky + 0.012, 0.009, K(c, '#3a3d48'));
  }
  for (const u of [u0 + 0.01, u1 - 0.01]) pole(c, u, Y0, kv1 - 0.012, ky - Y0, brass);
  flag(c, u1 - 0.07, Y0 + 0.2, v1 + 0.01, 0.15, 0.09, 0.11, 0.17, 1, PRIDE);
  for (let i = 0; i < 2 * c.sz + 1; i++) table(c, u0 + 0.06 + i * ((u1 - u0 - 0.12) / (2 * c.sz)), Y0, c.hv - 0.07);
  for (const k of [-1, 1]) {
    bush(c, k * c.hu * 0.82, Y0, -c.hv * 0.1, 0.06, K(c, '#4f8d46'), 0.05);
    lampPost(f, k * c.hu * 0.84, c.hv - 0.1, Y0, 0.13, c.on);
  }
}

/** Bookshop café-bar: a step-gabled house with books shelved by colour in the window, a book barrow and a reading terrace. */
function buildBookshopBar(lot: Lot): void {
  const c = mk(lot, 127, '#bdb09a');
  const { f, s } = c;
  const r = fr(c, -0.56, -0.84, 0.36, 0.34);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#a65b43'), cream = K(c, '#f3e8d0'), blue = K(c, '#2f5f7c'), wood = K(c, '#8b6240');
  const floors = 2 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, floors, { wall: brick, trim: cream, gh: 0.15, shop: true, cornice: false, bay: 0.16 });
  pitchedRoof(f, u0, v0, u1, v1 - 0.03, top, 0.17, K(c, '#b4684a'), { kind: 'gable', ridgeU: false, overhang: 0.016, gableWall: brick, trim: cream });
  steppedGable(f, u0, u1, v1, top, 0.185, brick, cream, 5);
  archWin(c, (u0 + u1) / 2, top + 0.03, v1 + 0.004, 0.036, 0.04, cream, rgb('#536c82'), 0.7);
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.15, { frame: cream, fascia: blue, rise: blue, door: blue, ink: WARM, letters: 9, units: 2 * c.sz + 1, doorI: 2 * c.sz, e: 0.82 });
  // the rainbow: books shelved by colour behind the glass, one shelf per stripe
  const bw = (u1 - u0 - 0.04) / (2 * c.sz + 1) * 2 * c.sz;
  for (let i = 0; i < 6; i++) {
    const y = Y0 + 0.106 - (i + 1) * 0.0112;
    f.rbox(s, u0 + 0.03, v1 + 0.002, u0 + 0.02 + bw - 0.01, v1 + 0.0085, y, 0.0088, weatherCol(lot, PRIDE[i]));
  }
  // lean-to reading room on the right
  const l: Rect = [u1 + 0.004, v0 + 0.08, c.hu * 0.86, v1 - 0.12];
  const lt = walls(c, l, Y0, 1, { wall: cream, trim: blue, gh: 0.12, bay: 0.11, wFrac: 0.7, blind: [3], cornice: false });
  f.quad(s, [l[0], lt + 0.003, l[3] + 0.02], [l[2] + 0.02, lt + 0.003, l[3] + 0.02], [l[2] + 0.02, lt + 0.007, l[1] - 0.02], [l[0], lt + 0.007, l[1] - 0.02], K(c, '#78a08c'));
  f.rbox(s, l[0] + 0.003, l[1] - 0.02, l[2] + 0.02, l[3] + 0.02, lt - 0.012, 0.01, blue);
  for (let i = 0; i < 2 * c.sz; i++) f.rbox(c.g, l[0] + 0.05, l[1] + 0.05 + i * ((l[3] - l[1] - 0.06) / (2 * c.sz)), l[2] - 0.04, l[1] + 0.05 + (i + 0.55) * ((l[3] - l[1] - 0.06) / (2 * c.sz)), lt + 0.001, 0.02, K(c, '#8fb7c6'));
  // terrace: timber deck with benches, festoon and a book barrow with an awning
  const dk: Rect = [u1 - 0.02, v1 - 0.08, c.hu * 0.9, c.hv - 0.05];
  f.rbox(s, dk[0] + 0.05, dk[1], dk[2], dk[3], Y0, 0.012, shade(wood, 0.8), { top: K(c, '#c49a68') });
  for (let i = 0; i < 2 * c.sz; i++) table(c, dk[0] + 0.12 + (i % c.sz) * 0.2, Y0 + 0.012, dk[1] + 0.06 + Math.floor(i / c.sz) * 0.12);
  for (const v of [dk[1] + 0.01, dk[3] - 0.012]) for (const u of [dk[0] + 0.06, dk[2] - 0.012]) pole(c, u, Y0 + 0.012, v, 0.13, wood, 0.005);
  festoon(c, [dk[0] + 0.06, Y0 + 0.14, dk[3] - 0.012], [dk[2] - 0.012, Y0 + 0.14, dk[3] - 0.012], 7, 0.018);
  festoon(c, [dk[2] - 0.012, Y0 + 0.14, dk[1] + 0.01], [dk[2] - 0.012, Y0 + 0.14, dk[3] - 0.012], 7, 0.018);
  const bu = u0 + 0.12;
  f.box(s, bu, Y0 + 0.024, c.hv - 0.1, 0.15, 0.022, 0.06, wood, { top: K(c, '#d9c39a') });
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.box(s, bu - 0.06 + i * 0.015, Y0 + 0.046, c.hv - 0.1, 0.01, 0.016 + (i % 3) * 0.003, 0.03, K(c, ['#b2483c', '#3f6f8e', '#d8b64e', '#57875a', '#efe6d2'][i % 5]));
    for (const k of [-1, 1]) f.cyl(c.m, bu + k * 0.055, Y0, c.hv - 0.068, 0.012, 0.024, DARK, 8);
  });
  flag(c, u0 + 0.05, Y0 + 0.2, v1 + 0.012, 0.13, 0.09, 0.11, 0.17, -1, PRIDE);
  bush(c, -c.hu * 0.78, Y0, -c.hv * 0.4, 0.07, K(c, '#5a9447'), 0.07);
}

/** Leafy patio bar: a low L of whitewashed rooms round a walled garden with a vine pergola, trees, lanterns and a striped path to the gate. */
function buildLeafyPatioBar(lot: Lot): void {
  const c = mk(lot, 131, '#c8b28c');
  const { f, s } = c;
  const { hu, hv } = c;
  const white = K(c, '#f3ead8'), terra = K(c, '#c4704a'), teal = K(c, '#2f7f86'), wood = K(c, '#8a6242');
  const a = fr(c, -0.88, -0.88, 0.88, -0.36), b = fr(c, -0.88, -0.36, -0.36, 0.4);
  const o: WallO = { wall: white, trim: terra, gh: 0.13, cornice: false, bay: 0.16, wFrac: 0.6 };
  const top = walls(c, a, Y0, 1, o);
  walls(c, [b[0], b[1] + 0.001, b[2], b[3]], Y0, 1, { ...o, gh: 0.124, blind: [2] });
  pitchedRoof(f, a[0], a[1], a[2], a[3], top, 0.1, terra, { kind: 'hip', ridgeU: true, overhang: 0.02, trim: white });
  edge(c, [b[0], b[1] + 0.03, b[2], b[3]], Y0 + 0.124, terra, 0.022);
  // patio paving and wall with a gate gap
  patch(c, [b[2] + 0.004, a[3] + 0.004, hu * 0.9, hv * 0.92], '#d9a679');
  const wh = 0.05, gu0 = hu * 0.12, gu1 = hu * 0.52;
  f.rbox(s, b[2], hv * 0.86, gu0, hv * 0.86 + 0.02, Y0, wh, white, { top: terra });
  f.rbox(s, gu1, hv * 0.86, hu * 0.88, hv * 0.86 + 0.02, Y0, wh, white, { top: terra });
  f.rbox(s, hu * 0.88 - 0.02, a[3], hu * 0.88, hv * 0.86, Y0, wh, white, { top: terra });
  // the rainbow: six painted bars of a path running in through the gate
  crossing(c, gu0 + 0.012, hv * 0.44, gu1 - 0.012, hv - 0.03, PRIDE);
  for (const u of [gu0, gu1]) {
    f.box(s, u, Y0, hv * 0.86 + 0.01, 0.034, 0.1, 0.034, white, { top: terra });
    lamp(c, u, Y0 + 0.1, hv * 0.86 + 0.01, 0.02, 0.026, 0.02);
  }
  // vine pergola along the back of the patio
  const p: Rect = [b[2] + 0.04, a[3] + 0.02, hu * 0.8, hv * 0.12];
  for (const u of [p[0], (p[0] + p[2]) / 2, p[2]]) f.box(s, u, Y0, p[3], 0.014, 0.13, 0.014, wood);
  f.rbox(s, p[0] - 0.02, p[3] - 0.008, p[2] + 0.02, p[3] + 0.008, Y0 + 0.13, 0.012, wood);
  const bars = 6 * c.sz;
  for (let i = 0; i < bars; i++) {
    const u = p[0] + (i + 0.5) * ((p[2] - p[0]) / bars);
    f.rbox(s, u - 0.005, p[1] - 0.014, u + 0.005, p[3] + 0.024, Y0 + 0.142, 0.008, wood);
    if (i % 3 !== 2) f.ellipsoid(s, u, Y0 + 0.156, p[1] + (p[3] - p[1]) * (0.3 + 0.4 * (i % 2)), 0.05, 0.02, 0.06, K(c, i % 2 ? '#5f9e4a' : '#4b8a40'), 7, 4);
  }
  // tables, trees, festoons
  for (let i = 0; i < 3 * c.sz; i++) table(c, p[0] + 0.05 + i * ((p[2] - p[0] - 0.08) / (3 * c.sz - 1)), Y0 + 0.003, (p[1] + p[3]) / 2, K(c, '#efe2c4'), teal);
  shadeTable(c, hu * 0.68, Y0 + 0.003, hv * 0.36, teal);
  shadeTable(c, hu * 0.68, Y0 + 0.003, hv * 0.68, K(c, '#e8b445'));
  if (!c.boarded) {
    festoon(c, [b[2] + 0.01, Y0 + 0.13, hv * 0.34], [hu * 0.87, Y0 + 0.12, hv * 0.34], 11, 0.024);
    pole(c, hu * 0.87, Y0, hv * 0.34, 0.12, wood, 0.005);
  }
  f.tree(-hu * 0.2, hv * 0.5, 0.34, 0.3, false, Y0);
  f.tree(hu * 0.72, hv * 0.12 + 0.08, 0.3, 0.7, false, Y0);
  for (let i = 0; i < 3; i++) planter(c, b[0] + 0.06 + i * 0.075, Y0, b[3] + 0.05, 0.06, 0.036, terra);
  sign(c, b[0] + 0.03, b[2] - 0.03, b[3], Y0 + 0.094, 0.028, teal, WARM, 5);
  tube(c, -hu * 0.1, a[3] + 0.006, hu * 0.7, a[3] + 0.012, Y0 + 0.108, 0.007, rgb('#ff8fb8'));
  stack(c, a[2] - 0.12, (a[1] + a[3]) / 2, top + 0.05, 0.08, white, 0.05, true);
}

/** Rooftop terrace bar: three glassy floors with a deck on top, six parasols in flag order and a Progress flag at the prow. */
function buildPrideRooftopTerrace(lot: Lot): void {
  const c = mk(lot, 137, '#b7b9b8');
  const { f, s } = c;
  const r = fr(c, -0.78, -0.8, 0.78, 0.56);
  const [u0, v0, u1, v1] = r;
  const white = K(c, '#ece9e2'), wood = K(c, '#b98a58'), dark = K(c, '#5b6674');
  const floors = 3 + (c.sz > 1 ? 1 : 0);
  f.rbox(s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, Y0, 0.13, dark);
  glass(c, 0, v1 - 0.03, u0 + 0.04, u1 - 0.04, Y0 + 0.008, Y0 + 0.122, 5 * c.sz, rgb('#6d8ea2'), white, 0.84);
  glass(c, 1, u1 - 0.03, v0 + 0.04, v1 - 0.04, Y0 + 0.008, Y0 + 0.122, 4 * c.sz, rgb('#6d8ea2'), white, 0.7);
  const top = walls(c, r, Y0 + 0.13, floors - 1, { wall: white, trim: dark, gh: FLOOR_H, plinth: null, cornice: false, bay: 0.2, wFrac: 0.8, winH: 0.064 });
  // timber fins on the street face
  for (let i = 0; i < 9 * c.sz; i++) {
    const u = u0 + 0.02 + i * ((u1 - u0 - 0.04) / (9 * c.sz - 1));
    f.rbox(s, u - 0.004, v1 + 0.006, u + 0.004, v1 + 0.022, Y0 + 0.132, top - Y0 - 0.136, wood);
  }
  // deck, glass balustrade, stair hut and bar
  f.rbox(s, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.03, top - 0.002, 0.014, shade(wood, 0.8), { top: K(c, '#cfa673') });
  const dy = top + 0.012, gh = 0.036, gl = K(c, '#a8c9d6');
  f.rbox(c.g, u0 - 0.014, v1 + 0.018, u1 + 0.014, v1 + 0.024, dy, gh, gl);
  f.rbox(c.g, u1 + 0.008, v0 - 0.014, u1 + 0.014, v1 + 0.018, dy, gh, gl);
  f.rbox(c.g, u0 - 0.014, v0 - 0.014, u0 - 0.008, v1 + 0.018, dy, gh, gl);
  f.rbox(s, u0 + 0.02, v0 + 0.01, u0 + 0.02 + (u1 - u0) * 0.42, v0 + 0.16, dy, 0.1, white, { top: K(c, '#8fae7a') });
  glass(c, 0, v0 + 0.16, u0 + 0.05, u0 + (u1 - u0) * 0.42 - 0.01, dy + 0.03, dy + 0.088, 3, undefined, dark, 0.86);
  f.rbox(s, u0 + 0.04, v0 + 0.19, u0 + (u1 - u0) * 0.42, v0 + 0.216, dy, 0.032, dark, { top: K(c, '#e6d3ae') });
  tube(c, u0 + 0.045, v0 + 0.217, u0 + (u1 - u0) * 0.42 - 0.005, v0 + 0.221, dy + 0.012, 0.007, rgb('#7fe6ff'));
  // the rainbow: one parasol per stripe along the front, red first
  for (let i = 0; i < 6; i++) shadeTable(c, u0 + 0.07 + i * ((u1 - u0 - 0.14) / 5), dy, v1 - 0.055 - (i % 2) * 0.05, weatherCol(lot, PRIDE[i]), 0.044 + 0.014 * c.sz);
  for (let i = 0; i < 3 * c.sz; i++) planter(c, u1 - 0.03, dy, v0 + 0.05 + i * 0.09, 0.034, 0.07, white);
  flag(c, u1 - 0.1, dy, v0 + 0.05, 0.27, 0.0, 0.15, 0.2, -1, PRIDE, true);
  // street level
  door(c, -0.02, v1 - 0.03, Y0, 0.08, 0.09, wood, dark);
  sign(c, u0 + 0.06, u0 + 0.3, v1 + 0.022, Y0 + 0.14, 0.034, dark, rgb('#8fe8ff'), 6);
  for (const k of [-1, 1]) for (let i = 0; i < c.sz; i++) planter(c, k * (0.18 + i * 0.3), Y0, c.hv - 0.07, 0.1, 0.04, dark);
}

export const PRIDE_VENUES_CATALOG: readonly CivicStyleEntry[] = [
  { id: 'gay_bar_vault_dance', label: 'Fan-Window Dance Bar', style: 'Converted barrel-vaulted garage', fn: buildVaultDanceBar, structure: 'gay_bar', minEra: 3 },
  { id: 'gay_bar_tiled_womens', label: 'Garden Room Lesbian Bar', style: 'Glazed-tile pub front with a mansard', fn: buildTiledWomensBar, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_drag_cabaret', label: 'Starlight Drag Cabaret', style: 'Art Deco pocket theatre', fn: buildDragCabaret, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_piano', label: 'Ivory Keys Piano Bar', style: 'Stone townhouse with a bowed window', fn: buildPianoBar, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_bookshop', label: 'Bookshop Café-Bar', style: 'Step-gabled brick shophouse', fn: buildBookshopBar, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_leafy_patio', label: 'Leafy Patio Bar', style: 'Whitewashed garden courtyard', fn: buildLeafyPatioBar, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_rooftop_terrace', label: 'Six Parasols Terrace Bar', style: 'Contemporary glass and timber', fn: buildPrideRooftopTerrace, structure: 'gay_bar', minEra: 3 },
];

/* ------------------------------------------------------------------------------------------ */
/* Naturist campground                                                                         */
