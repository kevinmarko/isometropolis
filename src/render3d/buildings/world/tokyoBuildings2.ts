/**
 * Tokyo architectural style expansion II (`tokyo_modern`) — 20 high-craft procedural 3D buildings:
 *  - Low Density (D1, 4): Shinjuku Alley Izakaya, Corner Konbini & Apartment,
 *    Yanaka Traditional Tile House, Retro Showa Kissaten Café
 *  - Medium Density (D2, 6): Ginza Flagship Glass Box, Shibuya Department Corner Block,
 *    Shimbashi Modular Capsule Tower (Nakagin), Daikanyama Architectural Concrete Loft,
 *    Aoyama Kengo Kuma Timber-Screen Block, Kanda Narrow Mid-Rise Office
 *  - High Density (D3 — Age 3 Real-World Skyscrapers, 10): Shinjuku Park Tower, Tokyo Midtown Tower,
 *    Shibuya Scramble Square, Shinjuku Sumitomo Building, Shinjuku Mitsui Building,
 *    Shinjuku Center Building, Bunkyo Civic Center, Marunouchi Building,
 *    Tokiwabashi Tower (Tokyo Torch), Sunshine 60 (Ikebukuro)
 */
import { RGB, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Lot,
  P,
  awning,
  detail,
  lampPost,
  pad,
  pitchedRoof,
  windowedBlock,
} from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  IRON_DARK,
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
} from './shared.ts';
import { sakuraPlaza, tokyoStreet } from './dressing.ts';

// Safe pad margin strictly inside [-hu + 0.03, hu - 0.03]
const PAD_INSET = 0.036;

// Tokyo material palettes
const SHOU_SUGI_BAN = rgb('#3c332f');
const CEDAR_WARM = rgb('#8a5a36');
const HINOKI_WOOD = rgb('#b8834d');
const NOREN_INDIGO = rgb('#1f3b6b');
const KAWARA_TILE = rgb('#586c88');
const SHIKKUI_PLASTER = rgb('#efeae1');
const KONBINI_WHITE = rgb('#eff2f5');
const KONBINI_GREEN = rgb('#1c995c');
const KONBINI_BLUE = rgb('#1a66b8');
const KONBINI_ORANGE = rgb('#ef7d22');
const SHOWA_TILE = rgb('#6c4532');
const SHOWA_BRICK = rgb('#9e5540');
const VERDIGRIS = rgb('#4a8678');
const GINZA_GOLD = rgb('#d4c094');
const GINZA_GLASS = rgb('#7cb4cf');
const ANDO_CONCRETE = rgb('#cdd1d6');
const CREAM_TILE = rgb('#e2dac9');
const PARK_SILVER = rgb('#c8cfd6');
const PARK_GLASS = rgb('#526d82');
const MIDTOWN_STONE = rgb('#ddd4c2');
const MIDTOWN_GLASS = rgb('#7295ac');
const SCRAMBLE_GLASS = rgb('#4e87aa');
const SCRAMBLE_FIN = rgb('#dde4eb');
const SUMITOMO_WHITE = rgb('#e7e9ec');
const SUMITOMO_GLASS = rgb('#435361');
const MITSUI_STEEL = rgb('#343d4b');
const MITSUI_BRACE = rgb('#4e5a6b');
const MITSUI_GLASS = rgb('#43596b');
const CENTER_SILVER = rgb('#d8dde3');
const CENTER_GLASS = rgb('#4d6980');
const BUNKYO_STONE = rgb('#d8d2c6');
const BUNKYO_TITANIUM = rgb('#c4cdd6');
const BUNKYO_GLASS = rgb('#5d839e');
const MARUNOUCHI_STONE = rgb('#d9cdb8');
const MARUNOUCHI_GLASS = rgb('#789ebb');
const TOKIWA_GLASS = rgb('#5a96ba');
const TOKIWA_WHITE = rgb('#eef2f6');
const SUNSHINE_WHITE = rgb('#e5e9ee');
const SUNSHINE_GLASS = rgb('#4b5f70');
const SKY_GARDEN_GREEN = rgb('#4c8e42');

const SHIBUYA_NEONS: RGB[] = [
  rgb('#e03131'),
  rgb('#38bdf8'),
  rgb('#ec4899'),
  rgb('#f59e0b'),
  rgb('#22c55e'),
];

/** Chamfered rectangle ring ordered by decreasing theta -> outward normals and +Y top cap. */
function chamferedRectRing(hw: number, hd: number, ch: number): Pt2[] {
  const c = Math.min(ch, hw * 0.45, hd * 0.45);
  return [
    [hw, hd - c],
    [hw, -hd + c],
    [hw - c, -hd],
    [-hw + c, -hd],
    [-hw, -hd + c],
    [-hw, hd - c],
    [-hw + c, hd],
    [hw - c, hd],
  ];
}

/** Chamfered equilateral triangle ring ordered by decreasing theta -> outward normals and +Y top cap. */
function chamferedTriRing(r: number, chamfFrac = 0.20, rotRad = Math.PI / 2): Pt2[] {
  const verts: Pt2[] = [];
  for (let i = 0; i < 3; i++) {
    const a = rotRad - (i * Math.PI * 2) / 3;
    verts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const out: Pt2[] = [];
  const f = Math.max(0.05, Math.min(0.32, chamfFrac));
  for (let i = 0; i < 3; i++) {
    const prev = verts[(i + 2) % 3];
    const curr = verts[i];
    const next = verts[(i + 1) % 3];
    // Approach corner from prev, then depart toward next (preserves decreasing theta)
    out.push([curr[0] + (prev[0] - curr[0]) * f, curr[1] + (prev[1] - curr[1]) * f]);
    out.push([curr[0] + (next[0] - curr[0]) * f, curr[1] + (next[1] - curr[1]) * f]);
  }
  return out;
}

/** Concave-notched rectangle ring (Shinjuku Center Building vertical recessed central spine), star-convex around (0,0). */
function centerNotchedRing(hw: number, hd: number, notchHw: number, notchDepth: number): Pt2[] {
  const nw = Math.min(notchHw, hw * 0.35);
  const nd = Math.min(notchDepth, hd * 0.35);
  const innerD = hd - nd;
  return [
    [hw, hd],
    [hw, -hd],
    [nw, -hd],
    [nw, -innerD],
    [-nw, -innerD],
    [-nw, -hd],
    [-hw, -hd],
    [-hw, hd],
    [-nw, hd],
    [-nw, innerD],
    [nw, innerD],
    [nw, hd],
  ];
}

/** Tokiwabashi diagonal sky-plaza notched chamfered ring (carves out the +u,+v corner cleanly). */
function tokiwaNotchedRing(hw: number, hd: number, ch: number, cutFrac: number): Pt2[] {
  const c = Math.min(ch, hw * 0.35, hd * 0.35);
  const cutU = hw * (1 - cutFrac);
  const cutV = hd * (1 - cutFrac);
  return [
    [hw, cutV],
    [hw, -hd + c],
    [hw - c, -hd],
    [-hw + c, -hd],
    [-hw, -hd + c],
    [-hw, hd - c],
    [-hw + c, hd],
    [cutU, hd],
  ];
}

/** Bunkyo Civic sweeping curved-arc visor ring (convex forward arc along +v, crisp back along -v). */
function bunkyoArcRing(hw: number, hdBack: number, hdFront: number, bulge: number, segs = 8): Pt2[] {
  const pts: Pt2[] = [
    [hw, hdFront],
    [hw, -hdBack],
    [-hw, -hdBack],
    [-hw, hdFront],
  ];
  for (let i = 1; i < segs; i++) {
    const t = i / segs; // 0..1 from -hw to +hw (angle decreasing from ~+135° to ~+45°)
    const u = -hw + 2 * hw * t;
    const arch = Math.sin(t * Math.PI);
    pts.push([u, hdFront + arch * bulge]);
  }
  return pts;
}

// ================================================================== LOW DENSITY (D1)

/** 1. Shinjuku Alley Izakaya: charred-cedar shou-sugi-ban facade, indigo noren canopy, warm lanterns & gabled wood top. */
export function buildTokyoIzakaya(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const charred = wc(SHOU_SUGI_BAN);
  const cedar = wc(CEDAR_WARM);
  const hinoki = wc(HINOKI_WOOD);
  const indigo = wc(NOREN_INDIGO);
  const kawara = wc(KAWARA_TILE);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const wu0 = u0 + 0.015;
  const wu1 = u1 - 0.015;
  const wv0 = v0 + 0.015;
  const wv1 = v1 - 0.048; // clearance inside [v0, v1] for noren canopy & lanterns
  const mw = wu1 - wu0;

  // Ground charred-cedar tavern story
  const y1 = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    wv1,
    0.012,
    1,
    { wall: charred, trim: cedar, roof: kawara, lit, boarded, parapet: false, shop: true },
    seed
  );

  // Warm shoji tavern window & sliding wood door inset on street front
  f.box(
    f.b.g,
    0,
    0.024,
    wv1 + 0.008,
    mw * 0.56,
    FLOOR_H * 0.62,
    0.008,
    dayGlassTint(P.winDay, AMBER_LIT, on, 0.16),
    { e: on ? 0.72 : 0 }
  );

  // Indigo noren entrance canopy + split indigo cloth curtain panels
  awning(f, 0, wu0 + 0.02, wu1 - 0.02, wv1, y1 + 0.004, 0.044, indigo, 0.022);
  for (let i = -1; i <= 1; i++) {
    const nu = i * (mw * 0.24);
    f.box(s, nu, y1 - 0.036, wv1 + 0.040, mw * 0.19, 0.034, 0.006, shade(indigo, i === 0 ? 1.0 : 0.9));
  }

  // Twin warm chochin lanterns hanging beside the doorway
  for (const side of [-1, 1]) {
    const lu = side * Math.min(mw * 0.38, w * 0.34);
    if (on) {
      f.cyl(f.b.e, lu, y1 - 0.046, wv1 + 0.034, 0.014, 0.032, AMBER_LIT, 8, 0.014, AMBER_LIT, 1.4);
    } else {
      f.cyl(s, lu, y1 - 0.046, wv1 + 0.034, 0.014, 0.032, wc(SHIKKUI_PLASTER), 8, 0.014);
    }
  }

  // Cozy 2nd-story warm cedar gabled upper room (roof stays in far LOD)
  const ins = 0.014;
  const y2 = windowedBlock(
    f,
    wu0 + ins,
    wv0 + ins,
    wu1 - ins,
    wv1 - ins,
    y1 + 0.004,
    1,
    { wall: cedar, trim: charred, roof: kawara, lit, boarded, parapet: false },
    seed + 19
  );
  // Crisp warm hinoki eave fascia trim bar separating dark kawara roof from walls
  f.box(
    s,
    (wu0 + wu1) * 0.5,
    y2 + 0.002,
    (wv0 + wv1) * 0.5,
    wu1 - wu0 - ins * 2 + 0.032,
    0.013,
    wv1 - wv0 - ins * 2 + 0.032,
    hinoki,
    { noBottom: false }
  );
  pitchedRoof(f, wu0 + ins, wv0 + ins, wu1 - ins, wv1 - ins, y2 + 0.019, 0.115, kawara, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.022,
    lit: boarded ? 0 : lit,
    seed,
    trim: hinoki,
    gableWall: charred,
  });

  detail(f, () => {
    f.box(s, wu0 + 0.07, 0.012, wv1 + 0.022, 0.055, 0.036, 0.032, cedar);
  });
  tokyoStreet(lot, 'lantern');
}

/** 2. Corner Konbini & Apartment: crisp white-and-glass ground store with classic blue/green fascia & tiled 2-story apartment. */
export function buildTokyoKonbini(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const white = wc(KONBINI_WHITE);
  const aptTile = wc(CREAM_TILE);
  const green = wc(KONBINI_GREEN);
  const blue = wc(KONBINI_BLUE);
  const orange = wc(KONBINI_ORANGE);
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[0]), 0, 0.01);

  const gu0 = u0 + 0.012;
  const gu1 = u1 - 0.018;
  const gv0 = v0 + 0.012;
  const gv1 = v1 - 0.018;
  const gw = gu1 - gu0;
  const gd = gv1 - gv0;
  const shopH = FLOOR_H * 1.18;

  // Solid ground convenience store core
  f.rbox(s, gu0, gv0, gu1, gv1, 0.012, shopH, white, { top: roof });

  // Bright continuous glass konbini window strip wrapping front (+v) and corner (+u)
  const winH = shopH * 0.48;
  const winCol = dayGlassTint(P.winDay, COOL_LIT, on, 0.16);
  const winE = on ? 0.72 : 0;
  f.box(f.b.g, (gu0 + gu1) * 0.5, 0.022, gv1 + 0.008, gw * 0.88, winH, 0.008, winCol, { e: winE });
  f.box(f.b.g, gu1 + 0.008, 0.022, (gv0 + gv1) * 0.5, 0.008, winH, gd * 0.72, winCol, { e: winE });

  // Classic tri-color Japanese Konbini fascia signboard wrapping +v and +u cleanly below shop roofline
  const signY = 0.012 + shopH * 0.57;
  const stripeH = shopH * 0.095;
  f.box(on ? f.b.e : s, (gu0 + gu1) * 0.5, signY, gv1 + 0.010, gw - 0.004, stripeH, 0.012, green, { e: on ? 0.95 : 0 });
  f.box(s, (gu0 + gu1) * 0.5, signY + stripeH + 0.003, gv1 + 0.010, gw - 0.004, stripeH, 0.012, white);
  f.box(on ? f.b.e : s, (gu0 + gu1) * 0.5, signY + (stripeH + 0.003) * 2, gv1 + 0.010, gw - 0.004, stripeH, 0.012, blue, { e: on ? 0.95 : 0 });

  // Side corner wrap stripe on +u (separated cleanly from +v front stripe at corner)
  f.box(on ? f.b.e : s, gu1 + 0.010, signY, (gv0 + gv1) * 0.5, 0.012, stripeH, gd * 0.90, green, { e: on ? 0.95 : 0 });
  f.box(on ? f.b.e : s, gu1 + 0.010, signY + (stripeH + 0.003) * 2, (gv0 + gv1) * 0.5, 0.012, stripeH, gd * 0.90, orange, { e: on ? 0.95 : 0 });

  // Tidy 2-story tiled apartment block sitting cleanly on top of the konbini roof
  const y1 = 0.012 + shopH + 0.004;
  const aIns = Math.min(0.055, Math.min(w, d) * 0.07);
  const aptFloors = clampFloorCount(lot, 2, 2);
  const yTop = windowedBlock(
    f,
    gu0 + aIns,
    gv0 + aIns,
    gu1 - aIns,
    gv1 - aIns,
    y1,
    aptFloors,
    { wall: aptTile, trim: IRON_DARK, roof, lit, boarded, parapet: true },
    seed + 23
  );

  // Compact apartment balcony slab & rooftop water tank (offset cleanly clear of windowedBlock sills & parapet)
  detail(f, () => {
    const bw = (gu1 - gu0) - aIns * 2;
    const balY = y1 + FLOOR_H - 0.004;
    f.box(s, (gu0 + gu1) * 0.5, balY, gv1 - aIns + 0.023, bw * 0.84, 0.008, 0.022, shade(aptTile, 0.88));
    f.box(f.b.g, (gu0 + gu1) * 0.5, balY + 0.010, gv1 - aIns + 0.032, bw * 0.82, 0.022, 0.005, P.winDay);
    f.box(s, gu0 + aIns + 0.11, yTop + 0.004, gv0 + aIns + 0.11, 0.10, 0.055, 0.09, wc(P.hvac));
  });
  tokyoStreet(lot, 'sign');
}

/** 3. Yanaka Traditional Tile House: dark grey kawara hipped roof with upturned eaves, white plaster, cedar lattice & stone plinth. */
export function buildTokyoYanakaHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const stone = wc(rgb('#8c8880'));
  const plaster = wc(SHIKKUI_PLASTER);
  const cedar = wc(rgb('#553925'));
  const hinoki = wc(HINOKI_WOOD);
  const kawara = wc(KAWARA_TILE);
  const ridgeCol = shade(kawara, 1.32);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(rgb('#788766')), 0, 0.01);

  // Elevated cut-stone entry plinth
  const pu0 = u0 + 0.025;
  const pu1 = u1 - 0.025;
  const pv0 = v0 + 0.025;
  const pv1 = v1 - 0.025;
  const plinthH = 0.032;
  f.rbox(s, pu0, pv0, pu1, pv1, 0.010, plinthH, stone, { top: shade(stone, 1.08) });

  // First-floor white shikkui plaster & dark cedar timber body
  const bIns = 0.020;
  const bu0 = pu0 + bIns;
  const bu1 = pu1 - bIns;
  const bv0 = pv0 + bIns;
  const bv1 = pv1 - bIns;
  const bw = bu1 - bu0;
  const y1 = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.010 + plinthH + 0.002,
    1,
    { wall: plaster, trim: cedar, roof: kawara, lit, boarded, parapet: false },
    seed
  );

  // Traditional cedar koshi lattice screens flanking the glowing shoji doorway on +v
  f.box(f.b.g, 0, 0.046, bv1 + 0.008, bw * 0.28, FLOOR_H * 0.72, 0.008, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.70 : 0,
  });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const lu = side * (bw * 0.22 + i * (bw * 0.08));
      f.box(s, lu, 0.044, bv1 + 0.010, 0.010, FLOOR_H * 0.80, 0.010, cedar);
    }
  }

  // Crisp warm hinoki eave fascia trim bar under the first-floor kawara skirt eave
  f.box(s, (bu0 + bu1) * 0.5, y1 + 0.002, (bv0 + bv1) * 0.5, bu1 - bu0 + 0.032, 0.012, bv1 - bv0 + 0.032, hinoki, {
    noBottom: false,
  });

  // Flared first-floor kawara skirt eave (widens outward cleanly, staying inside [u0, u1])
  const eaveBot = rectRing(bu0 - 0.036, bv0 - 0.036, bu1 + 0.036, bv1 + 0.036);
  const eaveTop = rectRing(bu0 + 0.005, bv0 + 0.005, bu1 - 0.005, bv1 - 0.005);
  emitLoft(f, s, eaveBot, eaveTop, y1 + 0.016, y1 + 0.054, kawara, kawara, 0, true);

  // Upper traditional plaster chamber + upturned hipped kawara roof (in far LOD)
  const uIns = Math.min(0.085, Math.min(w, d) * 0.12);
  const uu0 = bu0 + uIns;
  const uu1 = bu1 - uIns;
  const uv0 = bv0 + uIns;
  const uv1 = bv1 - uIns;
  const y2 = windowedBlock(
    f,
    uu0,
    uv0,
    uu1,
    uv1,
    y1 + 0.056,
    1,
    { wall: plaster, trim: cedar, roof: kawara, lit, boarded, parapet: false },
    seed + 31
  );

  // Crisp warm hinoki eave fascia trim bar separating the dark upper kawara hip roof from white plaster walls
  f.box(s, (uu0 + uu1) * 0.5, y2 + 0.002, (uv0 + uv1) * 0.5, uu1 - uu0 + 0.044, 0.013, uv1 - uv0 + 0.044, hinoki, {
    noBottom: false,
  });

  // Two-stage upturned Japanese kawara hip roof: flared gentle eave sweep + steeper hip crown + ridge beam
  const rFlare = rectRing(uu0 - 0.048, uv0 - 0.048, uu1 + 0.048, uv1 + 0.048);
  const rMid = rectRing(uu0 - 0.010, uv0 - 0.010, uu1 + 0.010, uv1 + 0.010);
  const rPeak = rectRing(-(uu1 - uu0) * 0.16, -0.008, (uu1 - uu0) * 0.16, 0.008);
  emitLoft(f, s, rFlare, rMid, y2 + 0.017, y2 + 0.051, kawara, kawara, 0, false);
  emitLoft(f, s, rMid, rPeak, y2 + 0.051, y2 + 0.160, shade(kawara, 0.94), ridgeCol, 0, true);
  f.box(s, 0, y2 + 0.161, 0, (uu1 - uu0) * 0.36, 0.018, 0.022, ridgeCol);
  tokyoStreet(lot, 'lantern');
}

/** 4. Retro Showa Kissaten Café: warm brown glazed-tile facade, arched amber café windows, copper-trimmed canopy & brick upper floor. */
export function buildTokyoKissaten(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const tile = wc(SHOWA_TILE);
  const brick = wc(SHOWA_BRICK);
  const copper = wc(VERDIGRIS);
  const brass = wc(rgb('#c59849'));
  const roof = wc(P.flatRoof[1]);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const ku0 = u0 + 0.016;
  const ku1 = u1 - 0.022;
  const kv0 = v0 + 0.016;
  const kv1 = v1 - 0.046; // space inside [v0, v1] for copper canopy
  const kw = ku1 - ku0;
  const cafeH = FLOOR_H * 1.15;

  // Ground warm brown glazed-tile café body
  f.rbox(s, ku0, kv0, ku1, kv1, 0.012, cafeH, tile, { top: shade(tile, 0.9) });

  // Three arched amber Showa café windows across the +v street face
  const winCount = 3;
  const bayW = (kw * 0.84) / winCount;
  const winW = bayW * 0.72;
  const archR = winW * 0.48;
  const rectH = cafeH * 0.44;
  const winBat = f.b.g;
  const winCol = dayGlassTint(P.winDay, AMBER_LIT, on, 0.16);
  const winE = on ? 0.74 : 0;

  for (let i = 0; i < winCount; i++) {
    const wu = -kw * 0.42 + bayW * (i + 0.5);
    // Dark brass surround frame + warm amber lower pane + arched semicircular top pane
    f.box(met, wu, 0.024, kv1 + 0.006, winW + 0.012, rectH + 0.008, 0.006, brass);
    f.box(winBat, wu, 0.028, kv1 + 0.011, winW, rectH, 0.006, winCol, { e: winE });
    f.barrelV(winBat, wu - winW * 0.5, wu + winW * 0.5, kv1 + 0.008, kv1 + 0.015, 0.028 + rectH, archR, winCol, 6, winE, winCol);
  }

  // Copper-trimmed sloped café canopy over the street front
  awning(f, 0, ku0 + 0.015, ku1 - 0.015, kv1, 0.012 + cafeH - 0.010, 0.042, copper, 0.024);

  // Retro vertical coffee sign bracket on +u front corner
  const signY = 0.012 + cafeH * 0.55;
  f.box(met, ku1 + 0.012, signY, kv1 - 0.05, 0.012, 0.095, 0.036, brass);
  if (on) {
    f.box(f.b.e, ku1 + 0.012, signY + 0.010, kv1 - 0.029, 0.008, 0.072, 0.006, AMBER_LIT, { e: 1.35 });
  }

  // Tidy Showa retro brick upper apartment floor with copper cornice coping
  const y1 = 0.012 + cafeH + 0.004;
  const upperFloors = clampFloorCount(lot, 1, 2);
  const yTop = windowedBlock(
    f,
    ku0 + 0.008,
    kv0 + 0.008,
    ku1 - 0.008,
    kv1 - 0.008,
    y1,
    upperFloors,
    { wall: brick, trim: copper, roof, lit, boarded, parapet: true },
    seed + 37
  );
  // Crisp patinated copper cornice collar along upper roof edge (far LOD)
  f.rbox(met, ku0 + 0.002, kv0 + 0.002, ku1 - 0.002, kv1 - 0.002, yTop + 0.003, 0.016, copper);
  tokyoStreet(lot, 'lantern');
}

// ================================================================== MEDIUM DENSITY (D2)

/** 5. Ginza Flagship Glass Box: luminous double-skin vertical finned glass prism with chamfered corner & glowing luxury atrium. */
export function buildTokyoGinzaBoutique(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const gold = wc(GINZA_GOLD);
  const glass = wc(GINZA_GLASS);
  const stone = wc(rgb('#e5e2da'));

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, stone, 0, 0.01);

  const hw = w * 0.42;
  const hd = d * 0.42;
  const ch = Math.min(hw, hd) * 0.26;
  const baseH = FLOOR_H * 1.45;
  const shaftH = Math.max(0.38, 0.46 * Math.min(1.4, heightScale));

  // Glowing double-height luxury ground atrium (slightly inset chamfered glass showcase)
  const atrRing = chamferedRectRing(hw * 0.94, hd * 0.94, ch * 0.94);
  emitLoft(
    f,
    f.b.g,
    atrRing,
    atrRing,
    0.012,
    0.012 + baseH,
    boarded ? rgb('#27323c') : dayGlassTint(glass, WARM_LIT, on, 0.16),
    gold,
    on ? 0.70 : 0,
    true
  );

  // Champagne-gold podium cornice framing the glowing atrium
  const cornRing = chamferedRectRing(hw + 0.010, hd + 0.010, ch);
  emitLoft(f, met, cornRing, cornRing, 0.012 + baseH + 0.002, 0.012 + baseH + 0.022, gold, gold, 0, true);

  // Main watertight chamfered glass prism shaft
  const shaftY0 = 0.012 + baseH + 0.024;
  const yTop = emitCurtainRingStack(
    f,
    () => chamferedRectRing(hw, hd, ch),
    shaftY0,
    shaftH,
    Math.max(4, Math.round(4.4 * Math.min(1.4, heightScale))),
    gold,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed,
    gold
  );

  // Double-skin vertical champagne-gold architectural fins offset cleanly outside the glass planes
  const finSpanU = (hw - ch) * 1.85;
  const finSpanV = (hd - ch) * 1.85;
  const finCount = 5;
  for (let i = 0; i < finCount; i++) {
    const frac = -0.5 + i / (finCount - 1);
    const fu = frac * finSpanU;
    const fv = frac * finSpanV;
    f.box(met, fu, shaftY0, hd + 0.012, 0.009, yTop - shaftY0 + 0.026, 0.014, gold);
    f.box(met, fu, shaftY0, -hd - 0.012, 0.009, yTop - shaftY0 + 0.026, 0.014, gold);
    f.box(met, hw + 0.012, shaftY0, fv, 0.014, yTop - shaftY0 + 0.026, 0.009, gold);
    f.box(met, -hw - 0.012, shaftY0, fv, 0.014, yTop - shaftY0 + 0.026, 0.009, gold);
  }

  // Sculpted luminous glass lantern crown cap (far LOD)
  const crownRing = chamferedRectRing(hw * 0.78, hd * 0.78, ch * 0.78);
  emitLoft(
    f,
    f.b.g,
    crownRing,
    crownRing,
    yTop + 0.003,
    yTop + 0.054,
    boarded ? rgb('#27323c') : dayGlassTint(glass, WARM_LIT, on, 0.16),
    gold,
    on ? 0.22 : 0,
    true
  );
  tokyoStreet(lot, 'sign');
}

/** 6. Shibuya Department Corner Block: stepped white-and-glass retail block with colorful vertical neon sign blades & rooftop garden. */
export function buildTokyoShibuyaDept(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(rgb('#eef0f3'));
  const roof = wc(P.flatRoof[0]);
  const garden = wc(SKY_GARDEN_GREEN);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[0]), 0, 0.01);

  // Leave clean perimeter clearance inside [u0,u1] x [v0,v1] for projecting vertical neon sign blades
  const bu0 = u0 + 0.012;
  const bu1 = u1 - 0.044;
  const bv0 = v0 + 0.012;
  const bv1 = v1 - 0.044;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const lowFloors = Math.max(3, Math.min(4, Math.round(3.2 * Math.min(1.35, heightScale))));
  const yMid = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    lowFloors,
    { wall: white, trim: IRON_DARK, roof, lit, boarded, parapet: true, shop: true, clutter: false },
    seed
  );

  // Bright luxury street-level display showcase band
  f.box(
    f.b.g,
    (bu0 + bu1) * 0.5,
    0.020,
    bv1 + 0.008,
    bw * 0.86,
    FLOOR_H * 0.72,
    0.008,
    dayGlassTint(P.winDay, WARM_LIT, on, 0.16),
    { e: on ? 0.72 : 0 }
  );

  // Stepped-back upper retail block creating a lush street-facing setback terrace
  const stepV1 = bv1 - bd * 0.28;
  const hiFloors = Math.max(2, Math.min(4, Math.round(2.6 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    bu0 + 0.010,
    bv0 + 0.010,
    bu1 - 0.010,
    stepV1,
    yMid + 0.004,
    hiFloors,
    { wall: white, trim: rgb('#4e6274'), roof, lit, boarded, parapet: true, office: true, clutter: false },
    seed + 41
  );

  // Landscaped setback terrace & rooftop garden planters (inset cleanly clear of parapet walls & coping top)
  f.rbox(s, bu0 + 0.052, stepV1 + 0.028, bu1 - 0.052, bv1 - 0.052, yMid + 0.004, 0.012, garden);
  f.rbox(s, bu0 + 0.062, bv0 + 0.062, bu1 - 0.062, stepV1 - 0.062, yTop + 0.004, 0.012, garden);

  // Colorful vertical Shibuya neon sign blades projecting cleanly from +v and +u street corners
  const bladeH = Math.min(yMid - 0.08, FLOOR_H * 2.6);
  for (let i = 0; i < 3; i++) {
    const col = SHIBUYA_NEONS[(seed + i * 2) % SHIBUYA_NEONS.length];
    const bu = bu0 + bw * (0.20 + i * 0.30);
    const by = 0.012 + FLOOR_H * (0.85 + (i % 2) * 0.25);
    f.box(met, bu, by, bv1 + 0.025, 0.014, bladeH, 0.020, IRON_DARK);
    if (on) {
      f.box(f.b.e, bu, by + 0.010, bv1 + 0.039, 0.010, bladeH - 0.020, 0.005, col, { e: 1.4 });
    }
  }
  // Tall vertical blade along +u corner
  const cornerCol = SHIBUYA_NEONS[(seed + 1) % SHIBUYA_NEONS.length];
  f.box(met, bu1 + 0.025, 0.012 + FLOOR_H, bv1 - bd * 0.22, 0.020, bladeH * 1.05, 0.014, IRON_DARK);
  if (on) {
    f.box(f.b.e, bu1 + 0.039, 0.012 + FLOOR_H + 0.012, bv1 - bd * 0.22, 0.005, bladeH * 0.90, 0.010, cornerCol, {
      e: 1.4,
    });
  }

  detail(f, () => {
    if (!boarded && w > 0.7 && d > 0.7) {
      lampPost(f, u1 - 0.02, v1 - 0.02, 0.01, 0.08, on);
    }
  });
  tokyoStreet(lot, 'sign');
}

/** 7. Shimbashi Modular Capsule Tower (Nakagin): twin dark concrete service shafts studded with cantilevered white modular pods & round portholes. */
export function buildTokyoNakaginBlock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, on, wc } = m;
  const s = f.b.s;

  const shaftDark = wc(rgb('#4d535c'));
  const podWhite = wc(rgb('#eeece6'));
  const podWarm = wc(rgb('#dedbd2'));
  const maxU = hu - 0.042;
  const maxV = hv - 0.042;

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const totalH = Math.max(0.50, 0.64 * Math.min(1.4, heightScale));
  const shaftW = Math.max(0.11, w * 0.21);
  const shaftD = Math.max(0.11, d * 0.21);

  // Twin staggered dark brutalist concrete service shafts (Kisho Kurokawa's iconic dual-core layout)
  const s1u = -w * 0.16;
  const s1v = -d * 0.11;
  const s2u = w * 0.16;
  const s2v = d * 0.11;
  const h1 = totalH + 0.07;
  const h2 = totalH * 0.86 + 0.05;

  f.box(s, s1u, 0.012, s1v, shaftW, h1, shaftD, shaftDark, { top: shade(shaftDark, 0.88) });
  f.box(s, s2u, 0.012, s2v, shaftW, h2, shaftD, shade(shaftDark, 0.93), { top: shade(shaftDark, 0.84) });

  // Ground entry bridge linking the twin shafts
  f.box(s, 0, 0.012, 0, w * 0.44, FLOOR_H * 0.9, d * 0.34, shade(shaftDark, 1.12));

  // Cantilevered white modular living pods with round porthole windows studded around both shafts
  const basePodY = 0.012 + FLOOR_H * 0.85;
  const tiers = Math.max(4, Math.min(7, Math.round((totalH - FLOOR_H * 0.85) / 0.105)));
  const podH = 0.080;
  const podL = Math.max(0.10, Math.min(w, d) * 0.24);
  const podW = Math.max(0.085, Math.min(w, d) * 0.19);
  const stepY = (totalH - FLOOR_H * 0.85) / tiers;
  const portR = Math.min(podH, podW) * 0.24;

  for (let i = 0; i < tiers; i++) {
    const cy = basePodY + i * stepY;
    const alt = i % 2 === 0;
    const colA = alt ? podWhite : podWarm;
    const colB = alt ? podWarm : podWhite;

    // Pods attached to shaft 1 (taller back-left shaft) and shaft 2 (front-right shaft)
    const pods: Array<[number, number, number, number, RGB, number]> = [
      [s1u - shaftW * 0.5 - podL * 0.44, s1v + (alt ? 0.03 : -0.02), podL, podW, colA, 0],
      [s1u + (alt ? 0.02 : -0.03), s1v + shaftD * 0.5 + podL * 0.44, podW, podL, colB, 0],
      [s2u + shaftW * 0.5 + podL * 0.44, s2v + (alt ? -0.02 : 0.03), podL, podW, colB, 1],
      [s2u + (alt ? -0.02 : 0.02), s2v - shaftD * 0.5 - podL * 0.44, podW, podL, colA, 1],
    ];

    for (let k = 0; k < pods.length; k++) {
      const [pu, pv, su, sv, pCol, shaftIdx] = pods[k];
      if (shaftIdx === 1 && cy + podH > h2 - 0.04) continue;
      if (Math.abs(pu) + su * 0.5 + 0.012 >= maxU || Math.abs(pv) + sv * 0.5 + 0.012 >= maxV) continue;

      // Watertight cantilevered pod (noBottom: false so undersides are solid!)
      f.box(s, pu, cy, pv, su, podH, sv, pCol, { top: shade(pCol, 1.04), noBottom: false });

      // Iconic dark round porthole rim + glowing circular porthole pane on +v face
      const pZ = pv + sv * 0.5;
      const isLit = on && ((i + k) % 3 !== 2 || (i === 0 && k === 0));
      const podE = isLit ? 0.56 + ((i * 7 + k * 13) % 11) * 0.028 : 0;
      f.hcylV(s, pZ + 0.002, pZ + 0.009, pu, cy + podH * 0.52, portR * 1.18, IRON_DARK, 8, true);
      f.box(
        f.b.g,
        pu,
        cy + podH * 0.52 - portR * 0.7,
        pZ + 0.011,
        portR * 1.4,
        portR * 1.4,
        0.004,
        dayGlassTint(P.winDay, WARM_LIT, isLit, 0.16),
        { e: podE }
      );
    }
  }

  // Glazed vertical stairwell slit on the taller concrete core
  f.box(
    f.b.g,
    s1u,
    0.04,
    s1v + shaftD * 0.5 + 0.005,
    shaftW * 0.24,
    h1 * 0.72,
    0.005,
    dayGlassTint(P.winDay, WARM_LIT, on, 0.16),
    { e: on ? 0.65 : 0 }
  );
  tokyoStreet(lot, 'sign');
}

/** 8. Daikanyama Architectural Concrete Loft: Tadao Ando-inspired exposed pale concrete frames, recessed glass courtyards & rooftop greenery. */
export function buildTokyoDaikanyamaLoft(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const concrete = wc(ANDO_CONCRETE);
  const concDark = shade(concrete, 0.90);
  const green = wc(SKY_GARDEN_GREEN);
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[0]), 0, 0.01);

  const floors = Math.max(3, Math.min(5, Math.round(3.4 * Math.min(1.4, heightScale))));
  const totalH = floors * FLOOR_H;

  // Rear solid exposed-concrete studio wing
  const splitV = v0 + d * 0.54;
  const yRear = windowedBlock(
    f,
    u0 + 0.010,
    v0 + 0.010,
    u1 - 0.010,
    splitV,
    0.012,
    floors,
    { wall: concrete, trim: IRON_DARK, roof, lit, boarded, parapet: true },
    seed
  );

  // Left concrete wing framing the deep recessed courtyard
  const splitU = u0 + w * 0.44;
  const yLeft = windowedBlock(
    f,
    u0 + 0.010,
    splitV + 0.006,
    splitU,
    v1 - 0.014,
    0.012,
    Math.max(2, floors - 1),
    { wall: concDark, trim: IRON_DARK, roof, lit, boarded, parapet: true },
    seed + 47
  );

  // Deep recessed double-height glass courtyard wall on the front-right corner (+u, +v)
  const courtW = (u1 - 0.025) - (splitU + 0.012);
  const courtU = (splitU + 0.012 + u1 - 0.025) * 0.5;
  const courtH = FLOOR_H * 1.95;
  f.box(f.b.g, courtU, 0.016, splitV + 0.012, courtW * 0.92, courtH, 0.010, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.68 : 0,
  });

  // Sculptural Tadao Ando cantilevered exposed-concrete portal frame enclosing the courtyard (solid underside!)
  const beamY = 0.012 + courtH + 0.008;
  const beamH = Math.max(0.08, totalH - courtH - 0.02);
  // Outer right architectural concrete pier stops cleanly beneath the cantilevered upper concrete gallery bridge
  f.rbox(s, u1 - 0.068, v1 - 0.072, u1 - 0.014, v1 - 0.016, 0.012, beamY - 0.016, concrete);
  f.box(
    s,
    (splitU + 0.006 + u1 - 0.014) * 0.5,
    beamY,
    (splitV + 0.006 + v1 - 0.014) * 0.5,
    (u1 - 0.014) - (splitU + 0.006),
    beamH,
    (v1 - 0.014) - (splitV + 0.006),
    concrete,
    { top: roof, noBottom: false }
  );

  // Courtyard planter greenery + recessed rooftop planter troughs (cleanly below parapet coping top)
  f.rbox(s, splitU + 0.035, splitV + 0.06, u1 - 0.09, v1 - 0.04, 0.012, 0.032, green);
  f.rbox(s, u0 + 0.06, v0 + 0.06, u1 - 0.06, splitV - 0.05, yRear + 0.004, 0.019, green);
  f.rbox(s, u0 + 0.05, splitV + 0.04, splitU - 0.04, v1 - 0.05, yLeft + 0.004, 0.019, shade(green, 1.08));
  tokyoStreet(lot, 'sign');
}

/** 9. Aoyama Kengo Kuma Timber-Screen Block: warm interlocking cedar wood lattice grille framing a glazed contemporary mid-rise. */
export function buildTokyoAoyamaTimber(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const hinoki = wc(HINOKI_WOOD);
  const cedarDark = shade(hinoki, 0.84);
  const glass = wc(rgb('#4d6b7c'));
  const stone = wc(rgb('#dedad0'));

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, stone, 0, 0.01);

  // Inner watertight glazed contemporary mid-rise block (inset for outer timber lattice!)
  const hw = w * 0.37;
  const hd = d * 0.37;
  const totalH = Math.max(0.58, 0.72 * Math.min(1.45, heightScale));
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    totalH,
    Math.max(5, Math.round(5.5 * Math.min(1.4, heightScale))),
    cedarDark,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    stone
  );

  // Warm ground gallery glazing behind the timber screen
  f.box(
    f.b.g,
    0,
    0.020,
    hd + 0.004,
    hw * 1.5,
    FLOOR_H * 0.85,
    0.004,
    boarded ? rgb('#27313b') : dayGlassTint(glass, AMBER_LIT, on, 0.16),
    { e: on ? 0.68 : 0 }
  );

  // Kengo Kuma interlocking cedar wood lattice grille (verticals at +0.014, horizontals/diagonals at +0.026 -> zero z-fighting!)
  const cols = 5;
  const rows = 4;
  for (let i = 0; i < cols; i++) {
    const frac = -0.92 + (1.84 * i) / (cols - 1);
    const fu = frac * hw;
    const fv = frac * hd;
    f.box(s, fu, 0.014, hd + 0.014, 0.011, yTop + 0.025, 0.011, hinoki);
    f.box(s, hw + 0.014, 0.014, fv, 0.011, yTop + 0.025, 0.011, hinoki);
    f.box(s, -hw - 0.014, 0.014, fv, 0.011, yTop + 0.025, 0.011, cedarDark);
  }
  for (let r = 0; r < rows; r++) {
    const ry = 0.06 + ((yTop - 0.08) * r) / (rows - 1);
    f.box(s, 0, ry, hd + 0.026, hw * 2.04, 0.011, 0.011, cedarDark);
    f.box(s, hw + 0.026, ry, 0, 0.011, 0.011, hd * 2.04, cedarDark);
  }

  // Signature Kengo Kuma diagonal interlocking timber braces across front street screen
  const brZ = hd + 0.036;
  emitStrut(f, s, [-hw, 0.04, brZ], [hw * 0.4, yTop * 0.72, brZ], 0.007, hinoki);
  emitStrut(f, s, [hw, 0.04, brZ], [-hw * 0.4, yTop * 0.72, brZ], 0.007, hinoki);
  emitStrut(f, s, [-hw * 0.6, yTop * 0.35, brZ], [hw, yTop, brZ], 0.007, hinoki);

  // Cantilevered cedar pergola roof canopy (far LOD)
  f.box(s, 0, yTop + 0.038, 0, hw * 2.12, 0.016, hd * 2.12, hinoki, { noBottom: false });
  tokyoStreet(lot, 'sign');
}

/** 10. Kanda Narrow Mid-Rise Office: slender cream-tile commercial block with external steel side-stair bay & rooftop sign frame. */
export function buildTokyoKandaOffice(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const tile = wc(CREAM_TILE);
  const taupe = wc(rgb('#948b7c'));
  const steel = wc(rgb('#3b434d'));
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const floors = Math.max(5, Math.min(8, Math.round(5.4 * Math.min(1.4, heightScale))));
  const mainU1 = u1 - Math.max(0.14, w * 0.24);
  const yTop = windowedBlock(
    f,
    u0 + 0.010,
    v0 + 0.012,
    mainU1,
    v1 - 0.012,
    0.012,
    floors,
    { wall: tile, trim: taupe, roof, lit, boarded, parapet: true, office: true, shop: true },
    seed
  );

  // Crisp external steel side-stair bay along the right (+u) flank
  const stU0 = mainU1 + 0.010;
  const stU1 = u1 - 0.012;
  const stUc = (stU0 + stU1) * 0.5;
  const stW = stU1 - stU0;
  const stV0 = v0 + d * 0.14;
  const stV1 = v1 - d * 0.14;
  const stD = stV1 - stV0;

  // Vertical corner steel stanchions framing the external Tokyo fire-escape stair bay
  for (const sv of [stV0, stV1]) {
    f.box(met, stU1 - 0.008, 0.012, sv, 0.014, yTop - 0.012, 0.014, steel);
  }
  for (let fl = 1; fl < floors; fl++) {
    const ly = 0.012 + fl * FLOOR_H;
    // Landing plate + safety rail
    f.box(met, stUc, ly, (stV0 + stV1) * 0.5, stW, 0.012, stD, steel, { noBottom: false });
    f.box(met, stU1 - 0.006, ly + 0.014, (stV0 + stV1) * 0.5, 0.008, 0.032, stD, shade(steel, 1.15));
    // Zigzagging external diagonal stair flight stringer
    const vStart = fl % 2 === 0 ? stV0 + 0.02 : stV1 - 0.02;
    const vEnd = fl % 2 === 0 ? stV1 - 0.02 : stV0 + 0.02;
    emitStrut(f, met, [stUc, ly - FLOOR_H + 0.01, vStart], [stUc, ly, vEnd], 0.008, steel);
  }

  // Rooftop illuminated Tokyo commercial steel sign frame (far LOD!)
  const signW = (mainU1 - u0) * 0.84;
  const signU = (u0 + 0.010 + mainU1) * 0.5;
  const signH = 0.135;
  f.box(met, signU - signW * 0.38, yTop + 0.004, v1 - 0.055, 0.014, signH, 0.014, steel);
  f.box(met, signU + signW * 0.38, yTop + 0.004, v1 - 0.055, 0.014, signH, 0.014, steel);
  f.box(met, signU, yTop + 0.026, v1 - 0.055, signW, signH - 0.022, 0.018, steel);
  if (on) {
    f.box(f.b.e, signU, yTop + 0.036, v1 - 0.042, signW - 0.024, signH - 0.044, 0.006, COOL_LIT, { e: 1.4 });
  }
  // Rooftop penthouse box behind the sign frame
  f.rbox(s, u0 + 0.06, v0 + 0.06, mainU1 - 0.06, v0 + d * 0.42, yTop + 0.004, 0.068, shade(tile, 0.88), { top: roof });
  tokyoStreet(lot, 'sign');
}

// ================================================================== HIGH DENSITY (D3 — AGE 3 SKYSCRAPERS)

/**
 * 11. Shinjuku Park Tower (Kenzo Tange, 235 m).
 * Iconic trio of staggered interlocking silver-grey rectangular towers crowned by three crisp triangular pitched pyramid roofs!
 */
export function buildTokyoShinjukuPark(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(PARK_SILVER);
  const glass = wc(PARK_GLASS);
  const roofSilver = wc(rgb('#bcc8d4'));

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const baseH = Math.max(1.38, 1.68 * heightScale);
  const hw = w * 0.43;
  const hd = Math.min(d * 0.35, hw * 0.86);

  // Subtle dark-granite podium plinth connecting all three shafts
  const podH = 0.065;
  f.rbox(s, -hw, -hd, hw, hd, 0.012, podH, shade(silver, 0.78), { top: silver });

  // Three cleanly separated staggered shafts (small 0.008 reveal gap prevents any coplanar side z-fighting!)
  const gap = 0.008;
  const sliceW = (hw * 2 - gap * 2) / 3;
  const towers: Array<{ uA: number; uB: number; vScale: number; hFrac: number; bands: number; sOff: number }> = [
    { uA: -hw, uB: -hw + sliceW, vScale: 0.98, hFrac: 1.0, bands: Math.max(14, Math.round(15 * heightScale)), sOff: 0 },
    { uA: -hw + sliceW + gap, uB: hw - sliceW - gap, vScale: 0.90, hFrac: 0.84, bands: Math.max(12, Math.round(13 * heightScale)), sOff: 17 },
    { uA: hw - sliceW, uB: hw, vScale: 0.82, hFrac: 0.68, bands: Math.max(9, Math.round(10 * heightScale)), sOff: 33 },
  ];

  // Solid recessed central core spine linking the three towers cleanly inside the reveal gap
  f.rbox(s, -hw + sliceW - 0.01, -hd * 0.62, hw - sliceW + 0.01, hd * 0.62, 0.012 + podH, baseH * 0.66, shade(silver, 0.82));

  const yStart = 0.012 + podH + 0.003;
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    const thd = hd * t.vScale;
    const tH = baseH * t.hFrac;
    const yTop = emitCurtainRingStack(
      f,
      () => rectRing(t.uA, -thd, t.uB, thd),
      yStart,
      tH,
      t.bands,
      silver,
      boarded ? rgb('#242c34') : glass,
      WARM_LIT,
      on,
      seed + t.sOff,
      silver
    );

    // Subtle glazed crown collar directly beneath each signature triangular roof
    const collarH = 0.026;
    const cRing = rectRing(t.uA + 0.006, -thd + 0.006, t.uB - 0.006, thd - 0.006);
    emitLoft(
      f,
      f.b.g,
      cRing,
      cRing,
      yTop + 0.002,
      yTop + 0.002 + collarH,
      boarded ? rgb('#242c34') : dayGlassTint(glass, COOL_LIT, on, 0.16),
      silver,
      on ? 0.22 : 0,
      true
    );

    // Iconic Kenzo Tange tall triangular pitched silver pyramid roofs atop each of the 3 staggered towers (far LOD!)
    const pyrY0 = yTop + 0.004 + collarH;
    const pyrH = Math.max(0.16, sliceW * 0.90);
    const cu = (t.uA + t.uB) * 0.5;
    const baseRing = rectRing(t.uA, -thd, t.uB, thd);
    const apexRing = rectRing(cu - 0.008, -0.008, cu + 0.008, 0.008);
    emitLoft(f, met, baseRing, apexRing, pyrY0, pyrY0 + pyrH, roofSilver, shade(roofSilver, 1.14), 0, true);
  }
}

/**
 * 12. Tokyo Midtown Tower (Roppongi, 248 m).
 * Tall refined pale-granite & glass tower with vertical fin rhythm, subtle upper-third setback & floating recessed crown cap.
 */
export function buildTokyoMidtownTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(MIDTOWN_STONE);
  const glass = wc(MIDTOWN_GLASS);
  const finSilver = wc(rgb('#bcc4cc'));
  const garden = wc(SKY_GARDEN_GREEN);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Refined landscaped Roppongi podium plinth
  const podH = 0.072;
  f.rbox(s, u0, v0, u1, v1, 0.012, podH, stone, { top: garden });

  const hw = w * 0.40;
  const hd = Math.min(d * 0.34, hw * 0.86);
  const totalH = Math.max(1.56, 1.88 * heightScale);
  const lowerH = totalH * 0.66;
  const upperH = totalH * 0.34;

  // Lower 2/3 shaft
  const y0 = 0.012 + podH + 0.003;
  const yMid = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    y0,
    lowerH,
    Math.max(10, Math.round(11 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    stone
  );

  // Crisp subtle upper-third setback shaft
  const uHw = hw * 0.86;
  const uHd = hd * 0.88;
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-uHw, -uHd, uHw, uHd),
    yMid + 0.003,
    upperH,
    Math.max(5, Math.round(6 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 51,
    stone
  );

  // Refined vertical champagne-limestone & aluminum fin rhythm along front/back faces (offset +0.010 -> zero z-fighting)
  const finCount = 5;
  for (let i = 0; i < finCount; i++) {
    const frac = -0.82 + (1.64 * i) / (finCount - 1);
    const fu = frac * hw;
    f.box(met, fu, y0, hd + 0.010, 0.010, yMid - y0, 0.010, finSilver);
    f.box(met, fu, y0, -hd - 0.010, 0.010, yMid - y0, 0.010, finSilver);
    const ufu = frac * uHw;
    f.box(met, ufu, yMid + 0.004, uHd + 0.010, 0.009, yTop - yMid - 0.004, 0.010, finSilver);
    f.box(met, ufu, yMid + 0.004, -uHd - 0.010, 0.009, yTop - yMid - 0.004, 0.010, finSilver);
  }

  // Signature floating taller recessed Midtown crown cap: recessed glazed lantern collar + overhanging wafer roof (far LOD!)
  const neckRing = rectRing(-uHw * 0.78, -uHd * 0.78, uHw * 0.78, uHd * 0.78);
  const capY = yTop + 0.003;
  const neckH = 0.095;
  emitLoft(
    f,
    f.b.g,
    neckRing,
    neckRing,
    capY,
    capY + neckH,
    boarded ? rgb('#27313b') : dayGlassTint(glass, WARM_LIT, on, 0.16),
    stone,
    on ? 0.22 : 0,
    true
  );
  // Thin hovering champagne-limestone crown wafer projecting cleanly past the recessed neck
  f.box(s, 0, capY + neckH + 0.002, 0, uHw * 2.06, 0.024, uHd * 2.06, stone, { top: shade(stone, 1.06), noBottom: false });
  emitSpireBeacon(f, 0, 0, capY + neckH + 0.028, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 13. Shibuya Scramble Square (230 m).
 * Crisp monumental blue-silver glass monolith with clean vertical louver planes & signature glowing open-air rooftop sky-deck crown!
 */
export function buildTokyoShibuyaScramble(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(SCRAMBLE_GLASS);
  const finCol = wc(SCRAMBLE_FIN);
  const darkDeck = wc(rgb('#2c3540'));

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const hw = w * 0.42;
  const hd = Math.min(d * 0.35, hw * 0.85);
  const totalH = Math.max(1.34, 1.64 * heightScale);

  // Monumental crisp teal-cobalt glass monolith
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    totalH,
    Math.max(13, Math.round(15 * heightScale)),
    finCol,
    boarded ? rgb('#24303b') : glass,
    COOL_LIT,
    on,
    seed,
    darkDeck
  );

  // Staggered vertical architectural louver planes wrapping the monolith (stop cleanly beneath cantilevered sky-deck!)
  const louverCount = 6;
  for (let i = 0; i < louverCount; i++) {
    const frac = -0.92 + (1.84 * i) / (louverCount - 1);
    const lu = frac * hw;
    f.box(met, lu, 0.02, hd + 0.012, 0.011, yTop - 0.02, 0.014, finCol);
    f.box(met, lu, 0.02, -hd - 0.012, 0.011, yTop - 0.02, 0.014, finCol);
  }
  for (const side of [-1, 1]) {
    f.box(met, side * (hw + 0.012), 0.02, -hd * 0.45, 0.014, yTop - 0.02, 0.012, finCol);
    f.box(met, side * (hw + 0.012), 0.02, hd * 0.45, 0.014, yTop - 0.02, 0.012, finCol);
  }

  // Signature Shibuya Sky prominent cantilevered open-air sky-deck crown frame with glowing perimeter strip (all in far LOD!)
  const deckY = yTop + 0.003;
  const deckHw = Math.min(hu - 0.044, hw + 0.024);
  const deckHd = Math.min(hv - 0.044, hd + 0.024);
  const soffitH = 0.018;
  f.box(s, 0, deckY, 0, deckHw * 2, soffitH, deckHd * 2, finCol, { top: darkDeck, noBottom: false });

  // Glowing perimeter strip wrapping the cantilevered soffit rim
  const stripY = deckY + 0.005;
  const stripH = 0.008;
  const stripCol = dayGlassTint(finCol, COOL_LIT, on, 0.18);
  const stripE = on ? 0.80 : 0;
  f.box(f.b.g, 0, stripY, deckHd + 0.004, deckHw * 2, stripH, 0.004, stripCol, { e: stripE });
  f.box(f.b.g, 0, stripY, -deckHd - 0.004, deckHw * 2, stripH, 0.004, stripCol, { e: stripE });
  f.box(f.b.g, deckHw + 0.004, stripY, 0, 0.004, stripH, Math.max(0.04, deckHd * 2 - 0.008), stripCol, { e: stripE });
  f.box(f.b.g, -deckHw - 0.004, stripY, 0, 0.004, stripH, Math.max(0.04, deckHd * 2 - 0.008), stripCol, { e: stripE });

  // Open-air sky-deck glazed perimeter parapet walls
  const railY = deckY + soffitH + 0.002;
  const railH = 0.056;
  const railT = 0.010;
  const deckCol = boarded ? rgb('#24303b') : dayGlassTint(glass, COOL_LIT, on, 0.16);
  const deckE = on ? 0.22 : 0;
  const rHw = deckHw - 0.006;
  const rHd = deckHd - 0.006;
  f.box(f.b.g, 0, railY, rHd - railT * 0.5, rHw * 2, railH, railT, deckCol, { e: deckE });
  f.box(f.b.g, 0, railY, -rHd + railT * 0.5, rHw * 2, railH, railT, deckCol, { e: deckE });
  f.box(f.b.g, rHw - railT * 0.5, railY, 0, railT, railH, Math.max(0.04, (rHd - railT - 0.004) * 2), deckCol, { e: deckE });
  f.box(f.b.g, -rHw + railT * 0.5, railY, 0, railT, railH, Math.max(0.04, (rHd - railT - 0.004) * 2), deckCol, { e: deckE });

  // Crisp cantilevered metallic sky-deck crown frame top rim
  const frameY = railY + railH + 0.002;
  const frameH = 0.011;
  const frameT = 0.014;
  const fHw = deckHw - 0.002;
  const fHd = deckHd - 0.002;
  f.box(met, 0, frameY, fHd - frameT * 0.5, fHw * 2, frameH, frameT, finCol);
  f.box(met, 0, frameY, -fHd + frameT * 0.5, fHw * 2, frameH, frameT, finCol);
  f.box(met, fHw - frameT * 0.5, frameY, 0, frameT, frameH, Math.max(0.04, (fHd - frameT - 0.004) * 2), finCol);
  f.box(met, -fHw + frameT * 0.5, frameY, 0, frameT, frameH, Math.max(0.04, (fHd - frameT - 0.004) * 2), finCol);

  // Open-air observation stage & glazed sky-deck skylight pad inside the crown
  f.box(s, 0, railY, 0, hw * 1.36, 0.014, hd * 1.36, darkDeck);
  f.box(f.b.g, 0, railY + 0.016, 0, hw * 0.72, 0.008, hd * 0.72, deckCol, { e: deckE });
}

/**
 * 14. Shinjuku Sumitomo Building (210 m — "Sankaku Biru").
 * Unmistakable chamfered equilateral triangular skyscraper with bold white concrete chamfer corners & recessed sky-well roof!
 */
export function buildTokyoSumitomo(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(SUMITOMO_WHITE);
  const glass = wc(SUMITOMO_GLASS);
  const wellDark = wc(rgb('#343c46'));

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Circumradius strictly inside lot half-extents (with clearance for corner piers)
  const triR = Math.min(w, d) * 0.45;
  const totalH = Math.max(1.26, 1.54 * heightScale);

  // Watertight chamfered equilateral triangle shaft
  const yTop = emitCurtainRingStack(
    f,
    () => chamferedTriRing(triR, 0.19, Math.PI / 2),
    0.012,
    totalH,
    Math.max(11, Math.round(13 * heightScale)),
    white,
    boarded ? rgb('#232b34') : glass,
    COOL_LIT,
    on,
    seed,
    wellDark
  );

  // Bold white precast concrete chamfer corner columns projecting cleanly at the 3 cut vertices
  const pierR = triR * 0.88;
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 - (i * Math.PI * 2) / 3;
    const pu = Math.cos(a) * pierR;
    const pv = Math.sin(a) * pierR;
    f.cyl(s, pu, 0.012, pv, Math.max(0.022, triR * 0.095), yTop + 0.044, white, 6, Math.max(0.022, triR * 0.095), white);
  }

  // Signature recessed triangular sky-well roof (outer white parapet + glowing central triangular atrium skylight!)
  const outerRim = chamferedTriRing(triR * 1.01, 0.19, Math.PI / 2);
  const rimH = 0.046;
  emitLoft(f, s, outerRim, outerRim, yTop + 0.002, yTop + 0.002 + rimH, white, shade(white, 0.96), 0, true);

  const wellRing = chamferedTriRing(triR * 0.56, 0.16, Math.PI / 2);
  const wellCol = boarded ? rgb('#232b34') : dayGlassTint(glass, COOL_LIT, on, 0.16);
  emitLoft(
    f,
    f.b.g,
    wellRing,
    wellRing,
    yTop + 0.004 + rimH,
    yTop + 0.018 + rimH,
    wellCol,
    wellCol,
    on ? 0.22 : 0,
    true
  );
  emitSpireBeacon(f, 0, 0, yTop + 0.020 + rimH, 0.009, 0.020, on, RED_BEACON);
}

/**
 * 15. Shinjuku Mitsui Building (225 m).
 * Bold dark obsidian-steel skyscraper slab wrapped in giant diagonal X-brace exoskeleton trusses across its broad faces!
 */
export function buildTokyoMitsui(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const obsidian = wc(MITSUI_STEEL);
  const braceCol = wc(MITSUI_BRACE);
  const glass = wc(MITSUI_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const hw = w * 0.42;
  const hd = Math.min(d * 0.28, hw * 0.68);
  const totalH = Math.max(1.30, 1.60 * heightScale);

  // Watertight dark obsidian-steel & slate-glass slab shaft
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    totalH,
    Math.max(12, Math.round(14 * heightScale)),
    obsidian,
    boarded ? rgb('#1d2228') : glass,
    WARM_LIT,
    on,
    seed,
    obsidian
  );

  // Giant exterior diagonal X-brace exoskeleton trusses on both broad faces (+v and -v)
  const xTiers = 4;
  const tierH = (yTop - 0.024) / xTiers;
  const braceZ = hd + 0.014;
  const strutR = Math.max(0.009, Math.min(0.014, w * 0.013));

  for (const side of [-1, 1]) {
    const vz = side * braceZ;
    // Vertical steel corner mega-columns
    emitStrut(f, met, [-hw, 0.014, vz], [-hw, yTop, vz], strutR * 1.1, obsidian);
    emitStrut(f, met, [hw, 0.014, vz], [hw, yTop, vz], strutR * 1.1, obsidian);

    for (let t = 0; t < xTiers; t++) {
      const yA = 0.016 + t * tierH;
      const yB = yA + tierH;
      // Giant crossing diagonal X-braces spanning full width of the slab
      emitStrut(f, met, [-hw, yA, vz], [hw, yB, vz], strutR, braceCol);
      emitStrut(f, met, [hw, yA, vz], [-hw, yB, vz], strutR, braceCol);
      // Horizontal transfer belt beam cleanly inset by 0.003 in depth so zero coplanarity with diagonals
      f.box(met, 0, yB - 0.008, side * (hd + 0.010), hw * 2.02, 0.016, 0.012, obsidian);
    }
  }

  // Lifted steel mechanical crown parapet + glazed observation band & twin red aviation beacons
  const crownH = 0.052;
  f.box(s, 0, yTop + 0.003, 0, hw * 1.94, crownH, hd * 1.90, obsidian, { top: shade(obsidian, 1.18) });
  const obsCol = boarded ? rgb('#1d2228') : dayGlassTint(glass, AMBER_LIT, on, 0.16);
  const obsE = on ? 0.22 : 0;
  f.box(f.b.g, 0, yTop + 0.016, hd * 0.95 + 0.005, hw * 1.65, 0.018, 0.005, obsCol, { e: obsE });
  f.box(f.b.g, 0, yTop + 0.016, -hd * 0.95 - 0.005, hw * 1.65, 0.018, 0.005, obsCol, { e: obsE });
  emitSpireBeacon(f, -hw * 0.65, 0, yTop + crownH + 0.005, 0.009, 0.024, on, RED_BEACON);
  emitSpireBeacon(f, hw * 0.65, 0, yTop + crownH + 0.005, 0.009, 0.024, on, RED_BEACON);
}

/**
 * 16. Shinjuku Center Building (223 m).
 * Distinctive silver-and-glass slab featuring bold V-shaped structural chevrons at its base & a crisp vertical recessed central spine!
 */
export function buildTokyoCenterBldg(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(CENTER_SILVER);
  const chevronCol = wc(rgb('#adb6c0'));
  const glass = wc(CENTER_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const hw = w * 0.42;
  const hd = Math.min(d * 0.30, hw * 0.72);
  const notchHw = hw * 0.14;
  const notchDepth = hd * 0.26;
  const totalH = Math.max(1.24, 1.50 * heightScale);

  // Watertight concave-notched silver-and-glass slab (unmistakable vertical recessed central spine!)
  const yTop = emitCurtainRingStack(
    f,
    () => centerNotchedRing(hw, hd, notchHw, notchDepth),
    0.012,
    totalH,
    Math.max(12, Math.round(14 * heightScale)),
    silver,
    boarded ? rgb('#232d36') : glass,
    COOL_LIT,
    on,
    seed,
    silver
  );

  // Bold V-shaped structural chevrons at the base on both broad faces (+v and -v)
  const vH = totalH * 0.30;
  const vzOff = hd + 0.014;
  const strutR = Math.max(0.010, Math.min(0.016, w * 0.015));

  for (const side of [-1, 1]) {
    const vz = side * vzOff;
    // Lower and upper nested V-chevrons converging cleanly to the central vertical spine
    emitStrut(f, met, [-hw * 0.94, 0.016 + vH * 0.52, vz], [0, 0.016, vz], strutR, chevronCol);
    emitStrut(f, met, [hw * 0.94, 0.016 + vH * 0.52, vz], [0, 0.016, vz], strutR, chevronCol);
    emitStrut(f, met, [-hw * 0.94, 0.016 + vH, vz], [0, 0.016 + vH * 0.46, vz], strutR, chevronCol);
    emitStrut(f, met, [hw * 0.94, 0.016 + vH, vz], [0, 0.016 + vH * 0.46, vz], strutR, chevronCol);
    // Transfer belt framing the top of the base chevrons
    f.box(met, 0, 0.016 + vH - 0.006, side * (hd + 0.008), hw * 1.98, 0.018, 0.010, silver);
  }

  // Crisp silver rooftop parapet, glazed observatory crown strip & central aviation beacon
  const crownRing = centerNotchedRing(hw * 0.96, hd * 0.96, notchHw, notchDepth);
  emitLoft(f, s, crownRing, crownRing, yTop + 0.003, yTop + 0.048, shade(silver, 0.92), silver, 0, true);
  f.box(
    f.b.g,
    0,
    yTop + 0.050,
    0,
    hw * 1.15,
    0.018,
    hd * 0.72,
    boarded ? rgb('#232d36') : dayGlassTint(glass, COOL_LIT, on, 0.16),
    { e: on ? 0.22 : 0 }
  );
  emitSpireBeacon(f, 0, 0, yTop + 0.070, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 17. Bunkyo Civic Center (142 m landmark).
 * Dramatic flared terraced stone-and-glass civic tower crowned by its famous sweeping curved-arc sky-observatory visor!
 */
export function buildTokyoBunkyoCivic(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const stone = wc(BUNKYO_STONE);
  const titanium = wc(BUNKYO_TITANIUM);
  const glass = wc(BUNKYO_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Dramatic flared terraced civic stone podium stepping cleanly upward
  const t1H = 0.085;
  const t2H = 0.075;
  f.rbox(s, u0, v0, u1, v1, 0.012, t1H, stone, { top: shade(stone, 1.05) });
  f.rbox(s, u0 + w * 0.06, v0 + d * 0.06, u1 - w * 0.06, v1 - d * 0.08, 0.012 + t1H + 0.002, t2H, shade(stone, 0.96), {
    top: stone,
  });

  // Tapered civic stone-and-glass tower shaft rising cleanly from the terraced base
  const hw = w * 0.38;
  const hd = Math.min(d * 0.30, hw * 0.80);
  const shaftH = Math.max(0.76, 0.90 * heightScale);
  const shaftY0 = 0.012 + t1H + t2H + 0.005;

  const bunkyoShaftRing = (t: number): Pt2[] => {
    const flare = 1.0 + Math.pow(Math.max(0, 1 - t * 2.0), 1.8) * 0.14;
    return rectRing(-hw * flare, -hd * flare, hw * flare, hd * flare);
  };

  const yShaftTop = emitCurtainRingStack(
    f,
    bunkyoShaftRing,
    shaftY0,
    shaftH,
    Math.max(9, Math.round(10 * heightScale)),
    stone,
    boarded ? rgb('#27323b') : glass,
    WARM_LIT,
    on,
    seed,
    titanium
  );

  // Famous Bunkyo Civic sweeping curved-arc sky-observatory visor cantilevered over the +v face (far LOD!)
  const maxBulge = Math.max(0.06, (hv - 0.045) - (hd * 0.92));
  const visorBulge = Math.min(d * 0.16, maxBulge);
  const vHw = Math.min(hw * 1.06, w * 0.43);
  const vBack = hd * 0.92;
  const vFront = hd * 0.82;

  const visorBot = bunkyoArcRing(vHw * 0.92, vBack, vFront, visorBulge * 0.62, 8);
  const visorMid = bunkyoArcRing(vHw, vBack, vFront, visorBulge, 8);
  const visorTop = bunkyoArcRing(vHw * 0.88, vBack * 0.92, vFront * 0.86, visorBulge * 0.72, 8);

  const vY0 = yShaftTop + 0.003;
  // Flared under-visor titanium soffit collar
  emitLoft(f, s, visorBot, visorMid, vY0, vY0 + 0.042, shade(titanium, 0.88), titanium, 0, false);
  // Sweeping curved panoramic sky-observatory glass band
  emitLoft(
    f,
    f.b.g,
    visorMid,
    visorMid,
    vY0 + 0.042,
    vY0 + 0.118,
    boarded ? rgb('#27323b') : dayGlassTint(glass, WARM_LIT, on, 0.16),
    titanium,
    on ? 0.22 : 0,
    false
  );
  // Sweeping sloped titanium visor roof cap
  emitLoft(f, s, visorMid, visorTop, vY0 + 0.118, vY0 + 0.175, titanium, shade(titanium, 1.06), 0, true);
  emitSpireBeacon(f, 0, -vBack * 0.35, vY0 + 0.178, 0.009, 0.026, on, RED_BEACON);
}

/**
 * 18. Marunouchi Building (180 m, Tokyo Station front).
 * Classic warm-limestone historic colonnaded lower block crowned by a sleek setback silver-and-glass office tower!
 */
export function buildTokyoMarunouchi(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const limestone = wc(MARUNOUCHI_STONE);
  const limeTrim = shade(limestone, 0.86);
  const silver = wc(rgb('#dce2e8'));
  const glass = wc(MARUNOUCHI_GLASS);
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // 1. Classic historic warm-limestone lower Marunouchi podium block
  const pu0 = u0 + 0.012;
  const pu1 = u1 - 0.012;
  const pv0 = v0 + 0.012;
  const pv1 = v1 - 0.016;
  const pw = pu1 - pu0;
  const baseFloors = Math.max(3, Math.min(4, Math.round(3.0 * Math.min(1.35, heightScale))));
  const yBase = windowedBlock(
    f,
    pu0,
    pv0,
    pu1,
    pv1,
    0.012,
    baseFloors,
    { wall: limestone, trim: limeTrim, roof, lit, boarded, parapet: false, shop: true, piers: true },
    seed
  );

  // Grand Tokyo Station-style projecting classical colonnade pilasters along +v street facade
  const colCount = 5;
  for (let i = 0; i < colCount; i++) {
    const cu = pu0 + 0.04 + ((pw - 0.08) * i) / (colCount - 1);
    f.box(s, cu, 0.012, pv1 + 0.008, 0.022, yBase - 0.012, 0.014, shade(limestone, 1.04));
  }
  // Warm glazed grand ground-floor Marunouchi atrium portals
  f.box(f.b.g, 0, 0.018, pv1 + 0.004, pw * 0.72, FLOOR_H * 0.85, 0.005, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.68 : 0,
  });

  // Heavy classical limestone cornice belt capping the historic lower block
  f.rbox(s, pu0 - 0.008, pv0 - 0.008, pu1 + 0.008, pv1 + 0.008, yBase + 0.002, 0.026, limeTrim, { top: limestone });

  // 2. Sleek crisp recessed setback silver-and-glass office tower rising cleanly from the historic roof
  const tHw = w * 0.31;
  const tHd = Math.min(d * 0.26, tHw * 0.88);
  const towerH = Math.max(0.74, 0.92 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-tHw, -tHd, tHw, tHd),
    yBase + 0.030,
    towerH,
    Math.max(8, Math.round(9 * heightScale)),
    silver,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed + 61,
    silver
  );

  // Sleek stepped silver-glass crown frame & glazed top sky-restaurant band (far LOD)
  const crRing = rectRing(-tHw * 0.86, -tHd * 0.86, tHw * 0.86, tHd * 0.86);
  emitLoft(
    f,
    f.b.g,
    crRing,
    crRing,
    yTop + 0.003,
    yTop + 0.044,
    boarded ? rgb('#27313b') : dayGlassTint(glass, WARM_LIT, on, 0.16),
    silver,
    on ? 0.22 : 0,
    true
  );
  f.rbox(s, -tHw * 0.90, -tHd * 0.90, tHw * 0.90, tHd * 0.90, yTop + 0.049, 0.018, silver);
}

/**
 * 19. Tokiwabashi Tower (Tokyo Torch, 212 m).
 * Tall sleek chamfered crystalline glass tower featuring a dramatic diagonal green sky-plaza notch carved halfway up the shaft!
 */
export function buildTokyoTokiwabashi(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(TOKIWA_GLASS);
  const white = wc(TOKIWA_WHITE);
  const green = wc(SKY_GARDEN_GREEN);
  const timberSoffit = wc(HINOKI_WOOD);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const hw = w * 0.39;
  const hd = Math.min(d * 0.33, hw * 0.86);
  const ch = Math.min(hw, hd) * 0.22;
  const totalH = Math.max(1.58, 1.94 * heightScale);

  const lowH = totalH * 0.44;
  const notchH = totalH * 0.20;
  const hiH = totalH * 0.36;

  // 1. Lower chamfered crystalline shaft
  const yLowTop = emitCurtainRingStack(
    f,
    () => chamferedRectRing(hw, hd, ch),
    0.012,
    lowH,
    Math.max(6, Math.round(8 * heightScale)),
    white,
    boarded ? rgb('#24303b') : glass,
    COOL_LIT,
    on,
    seed,
    timberSoffit
  );

  // 2. Mid-height dramatic diagonal green sky-plaza notch (carves out +u,+v corner cleanly!)
  const yNotchTop = emitCurtainRingStack(
    f,
    () => tokiwaNotchedRing(hw, hd, ch, 0.62),
    yLowTop + 0.003,
    notchH,
    Math.max(3, Math.round(4 * heightScale)),
    white,
    boarded ? rgb('#24303b') : glass,
    WARM_LIT,
    on,
    seed + 71,
    white
  );

  // Lush green sky-garden foliage terrace & glazed lounge accent inside the carved +u,+v sky-plaza notch
  f.box(s, hw * 0.56, yLowTop + 0.004, hd * 0.56, hw * 0.66, 0.030, hd * 0.64, green, { top: shade(green, 1.12) });
  f.box(s, hw * 0.62, yLowTop + 0.036, hd * 0.54, hw * 0.38, 0.026, hd * 0.38, shade(green, 0.90));
  f.box(
    f.b.g,
    hw * 0.42,
    yLowTop + 0.036,
    hd * 0.42,
    hw * 0.22,
    Math.max(0.06, notchH * 0.68 - 0.018),
    hd * 0.22,
    boarded ? rgb('#24303b') : dayGlassTint(glass, WARM_LIT, on, 0.16),
    { e: on ? 0.22 : 0 }
  );

  // Dramatic diagonal platinum-white exoskeleton struts framing the open green sky-plaza cutout
  emitStrut(f, met, [hw * 0.94, yLowTop, hd * 0.38], [hw * 0.38, yNotchTop, hd * 0.94], 0.011, white);
  emitStrut(f, met, [hw * 0.38, yLowTop, hd * 0.94], [hw * 0.94, yNotchTop, hd * 0.38], 0.011, white);

  // Solid warm-timber soffit plate closing the cantilevered upper shaft underside cleanly (noBottom: false!)
  f.box(s, hw * 0.46, yNotchTop - 0.004, hd * 0.46, hw * 0.86, 0.016, hd * 0.86, timberSoffit, { noBottom: false });

  // 3. Upper chamfered crystalline shaft cantilevering back out cleanly over the sky-plaza
  const yTop = emitCurtainRingStack(
    f,
    () => chamferedRectRing(hw, hd, ch),
    yNotchTop + 0.014,
    hiH,
    Math.max(5, Math.round(7 * heightScale)),
    white,
    boarded ? rgb('#24303b') : glass,
    COOL_LIT,
    on,
    seed + 79,
    white
  );

  // Luminous crystalline Tokyo Torch glazed crown collar (far LOD)
  const crRing = chamferedRectRing(hw * 0.92, hd * 0.92, ch * 0.92);
  emitLoft(
    f,
    f.b.g,
    crRing,
    crRing,
    yTop + 0.003,
    yTop + 0.056,
    boarded ? rgb('#24303b') : dayGlassTint(glass, COOL_LIT, on, 0.16),
    white,
    on ? 0.22 : 0,
    true
  );
  emitSpireBeacon(f, 0, 0, yTop + 0.060, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 20. Sunshine 60 (Ikebukuro, 240 m).
 * Classic towering fluted vertical-rib silver-white skyscraper with unmistakable crisp continuous pinstripe fins & beaconed crown!
 */
export function buildTokyoSunshine60(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(SUNSHINE_WHITE);
  const glass = wc(SUNSHINE_GLASS);
  const crownDark = wc(rgb('#3d4854'));
  const heliMark = wc(rgb('#e6cf7e'));

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Crisp low Ikebukuro plaza plinth
  const podH = 0.056;
  f.rbox(s, u0, v0, u1, v1, 0.012, podH, shade(white, 0.90), { top: white });

  const hw = w * 0.42;
  const hd = Math.min(d * 0.31, hw * 0.75);
  const totalH = Math.max(1.66, 2.02 * heightScale);
  const y0 = 0.012 + podH + 0.003;

  // Towering monolithic silver-white & slate-glass hero shaft
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    y0,
    totalH,
    Math.max(15, Math.round(18 * heightScale)),
    white,
    boarded ? rgb('#232b34') : glass,
    COOL_LIT,
    on,
    seed,
    crownDark
  );

  // Unmistakable continuous Sunshine 60 vertical fluted pinstripe fins (offset +0.010 -> zero z-fighting)
  const finH = yTop - y0 + 0.036;
  const broadFins = 7;
  for (let i = 0; i < broadFins; i++) {
    const fu = -hw * 0.94 + (hw * 1.88 * i) / (broadFins - 1);
    f.box(met, fu, y0, hd + 0.010, 0.011, finH, 0.012, white);
    f.box(met, fu, y0, -hd - 0.010, 0.011, finH, 0.012, white);
  }
  const sideFins = 3;
  for (let i = 0; i < sideFins; i++) {
    const fv = -hd * 0.72 + (hd * 1.44 * i) / (sideFins - 1);
    f.box(met, hw + 0.010, y0, fv, 0.012, finH, 0.011, white);
    f.box(met, -hw - 0.010, y0, fv, 0.012, finH, 0.011, white);
  }

  // Iconic Sunshine 60 2-stepped mechanical & observatory crown + rooftop helipad + twin communication masts (far LOD!)
  const crownY = yTop + 0.003;
  const crownH1 = 0.058;
  f.box(s, 0, crownY, 0, hw * 1.84, crownH1, hd * 1.80, crownDark, { top: shade(crownDark, 1.15) });
  const obsCol = boarded ? rgb('#232b34') : dayGlassTint(glass, COOL_LIT, on, 0.16);
  const obsE = on ? 0.22 : 0;
  f.box(f.b.g, 0, crownY + 0.016, hd * 0.90 + 0.005, hw * 1.62, 0.024, 0.005, obsCol, { e: obsE });
  f.box(f.b.g, 0, crownY + 0.016, -hd * 0.90 - 0.005, hw * 1.62, 0.024, 0.005, obsCol, { e: obsE });

  // Upper stepped mechanical penthouse tier
  const crownY2 = crownY + crownH1 + 0.003;
  const crownH2 = 0.044;
  f.box(s, 0, crownY2, 0, hw * 1.46, crownH2, hd * 1.38, shade(white, 0.92), { top: shade(crownDark, 1.10) });

  // Rooftop octagonal helipad deck with crisp H marking
  const heliY = crownY2 + crownH2 + 0.003;
  const heliH = 0.014;
  const heliR = Math.min(hw * 0.36, hd * 0.44);
  f.cyl(s, 0, heliY, 0, heliR, heliH, shade(crownDark, 0.88), 8, heliR, shade(crownDark, 1.06));
  const markY = heliY + heliH + 0.002;
  const markH = 0.004;
  const hSpan = heliR * 0.34;
  const hThick = Math.max(0.008, heliR * 0.15);
  const hLen = heliR * 1.04;
  f.box(s, -hSpan, markY, 0, hThick, markH, hLen, heliMark);
  f.box(s, hSpan, markY, 0, hThick, markH, hLen, heliMark);
  f.box(s, 0, markY, 0, Math.max(0.006, hSpan * 2 - hThick - 0.004), markH, hThick, heliMark);

  // Twin tall stepped red-and-white communication masts with aviation beacons
  for (const side of [-1, 1]) {
    const mastU = side * hw * 0.56;
    f.cyl(met, mastU, crownY2 + crownH2 + 0.002, 0, 0.011, 0.115, white, 6, 0.007);
    f.cyl(met, mastU, crownY2 + crownH2 + 0.119, 0, 0.007, 0.085, RED_BEACON, 6, 0.003);
    emitSpireBeacon(f, mastU, 0, crownY2 + crownH2 + 0.206, 0.009, 0.022, on, RED_BEACON);
  }
}
