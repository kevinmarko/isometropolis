/**
 * Nightlife district venues: eight neon-lit late-night buildings, each drawn from a real nightlife quarter.
 *
 *  - jazz_club        New Orleans Frenchmen Street / Harlem brick townhouse: iron balcony, neon blade sign
 *  - izakaya_alley    Tokyo Golden Gai: three narrow stacked slivers, red paper lanterns, vertical sign stacks
 *  - rooftop_bar      Bangkok / New York sky bar: glass-edged roof terrace, glowing pool, parasols, "SKY" blade
 *  - karaoke_tower    Seoul / Kabukicho / Hong Kong: slim tower wrapped in stacked neon sign boards, LED crown
 *  - nightclub (2x1)  Berlin / Ibiza: windowless concrete box, glowing portal door, laser beams over the roof
 *  - cabaret (2x1)    Paris Pigalle: wine-red facade, rooftop windmill, bulb-chased marquee
 *  - night_market 2x2 Taipei / Bangkok: stalls under canopies, strings of lights, lanterns, gateway arch
 *  - neon_casino 3x3  Las Vegas mega-resort, six themes by lot.r: Luxor pyramid, Bellagio fountain tower,
 *                     Paris Eiffel, Caesars portico, Resorts World LED towers, the Sphere; marquee pylon, porte-cochere, palms.
 *                     A seventh design, the Hard Rock guitar tower, is a player pick only (not in the random roll)
 *  - pool_hall        Hong Kong / Manila / Brooklyn billiard hall: green hanging lamps over patio tables, POOL blade
 *  - card_room        Macau / Hong Kong mahjong and poker parlour: red lacquer facade, gold arch, card-suit sign column
 *
 * Rules (docs/guides/adding-a-building.md): everything is deterministic from the lot, every light is gated by
 * `lit` (an unpowered, abandoned or damaged lot draws no emissive geometry at all), nothing leaves the lot,
 * and layered faces keep a millimetre apart so nothing z-fights.
 *
 * Salts 461-476 are reserved for this file's `lot.r` / hash rolls (473 picks the casino theme; 476 jitters the Sphere's dead panel).
 * `c.rnd` offsets 900-999 belong to the street-venue lighting (roof boards: 910 jazz, 920 karaoke, 930 nightclub, 940 pool hall,
 * 950 card room, 960 cabaret; 970-989 night-market stall boards); 700-799 are the resort helpers (window seeds c.seed+700..735 on the
 * Luxor steps; `hash01` salts 741-743 for the Mirage tower panes and 751-754 for its volcano rock jitter).
 */
import type { GeoBatch } from '../geoKit.ts';
import { LCD_COLS, LCD_ROWS, lcdEmisTag } from '../lcdSphere.ts';
import type { NightlifeVenue } from '../../sim/nightlife.ts';
import type { CasinoTheme } from '../../types.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  MARGIN,
  P,
  RGB,
  balconyRow,
  car,
  detail,
  farOnly,
  fountain,
  hash01,
  hvac,
  lampPost,
  mansard,
  mix,
  pad,
  parapet,
  pick,
  rgb,
  shade,
  tintCol,
  weatherCol,
  WinOpts,
  windowedBlock,
  windowRows,
  rowYs,
} from './kit.ts';

export type NightlifeBuilderType = NightlifeVenue;
export type LotBuilder = (lot: Lot) => void;

/* ------------------------------------------------------------------------------------------ */
/* Palettes & context                                                                          */
/* ------------------------------------------------------------------------------------------ */
const Y0 = 0.008;

/** Shared neon tube colours; each lot picks its own accent pair so neighbouring venues differ. */
const NEON = {
  magenta: rgb('#ff3fae'),
  cyan: rgb('#3fe8ff'),
  amber: rgb('#ffb02e'),
  red: rgb('#ff3b3b'),
  violet: rgb('#a76bff'),
  green: rgb('#52ffa0'),
  blue: rgb('#4f86ff'),
  warmWhite: rgb('#ffe3a6'),
  pool: rgb('#3ff0e0'),
} as const;

/** Incandescent / gas-tube era (style eras 1-3): warm, reds, ambers and deep blues. */
const WARM_TUBES: RGB[] = [NEON.amber, NEON.red, NEON.blue, NEON.green, NEON.magenta];
/** LED era (style eras 4-5): saturated magenta, cyan and violet. */
const LED_TUBES: RGB[] = [NEON.magenta, NEON.cyan, NEON.violet, NEON.green, NEON.amber];

const SIGN_BOARD = rgb('#23232b');
const DARK_STEEL = rgb('#3a3d46');
const DAY_GREY: RGB = [0.6, 0.6, 0.58];

interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  hu: number;
  hv: number;
  boarded: boolean;
  lit: number;
  on: boolean;
  /** Warm incandescent look (style eras 1-3) rather than LED. */
  warm: boolean;
  wc: (c: RGB) => RGB;
  rnd: (k: number) => number;
  seed: number;
  /** Two distinct accent neon colours for this lot. */
  n1: RGB;
  n2: RGB;
}

function makeCtx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  const lit = boarded ? 0 : lot.lit;
  const warm = lot.era <= 3;
  const pal = warm ? WARM_TUBES : LED_TUBES;
  const i1 = Math.min(pal.length - 1, Math.floor(lot.r(461) * pal.length));
  const i2 = (i1 + 1 + Math.min(pal.length - 2, Math.floor(lot.r(462) * (pal.length - 1)))) % pal.length;
  const base = Math.floor(lot.r(463) * 1e6);
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    e: lot.f.b.e,
    g: lot.f.b.g,
    m: lot.f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit,
    on: lit > 0,
    warm,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    rnd: (k: number): number => hash01(base + lot.tx * 19, lot.ty * 23 + k, 464),
    seed: (base % 8191) + lot.tx * 37 + lot.ty * 13,
    n1: pal[i1],
    n2: pal[i2],
  };
}

/** Switched-off neon tubing is pale and muted: a grey-tinted, darkened version of the glow colour. */
function dayNeon(c: Ctx, col: RGB): RGB {
  return c.wc(mix(shade(col, 0.72), DAY_GREY, 0.38));
}

/** Core glowing box: emissive on a powered lot, muted painted tube otherwise (so dark lots emit nothing). */
function glowBox(c: Ctx, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, e = 0.96, dayCol?: RGB): void {
  if (c.on) c.f.box(c.e, u, y, v, su, sy, sv, col, { e });
  else c.f.box(c.s, u, y, v, su, sy, sv, dayCol ? c.wc(dayCol) : dayNeon(c, col));
}

function glowRbox(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, e = 0.96, dayCol?: RGB): void {
  if (c.on) c.f.rbox(c.e, u0, v0, u1, v1, y, h, col, { e });
  else c.f.rbox(c.s, u0, v0, u1, v1, y, h, dayCol ? c.wc(dayCol) : dayNeon(c, col));
}

function glowFace(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, col: RGB, off: number, e = 0.95): void {
  if (c.on) c.f.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, col, e, off);
  else c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, dayNeon(c, col), 0, off);
}

function glowCyl(c: Ctx, u: number, y: number, v: number, r: number, h: number, col: RGB, seg = 6, dayCol?: RGB): void {
  if (c.on) c.f.cyl(c.e, u, y, v, r, h, col, seg, r, undefined, 0.95);
  else c.f.cyl(c.s, u, y, v, r, h, dayCol ? c.wc(dayCol) : dayNeon(c, col), seg);
}

function glowCone(c: Ctx, u: number, y: number, v: number, r: number, h: number, topR: number, col: RGB, seg = 8, dayCol?: RGB): void {
  if (c.on) c.f.cyl(c.e, u, y, v, r, h, col, seg, topR, undefined, 0.95);
  else c.f.cyl(c.s, u, y, v, r, h, dayCol ? c.wc(dayCol) : dayNeon(c, col), seg, topR);
}

/** A glowing diamond (vertical quad facing +v) centred on (u, ym) at plane `v`, half-width `hw`, half-height `hh`. */
function glowDiamond(c: Ctx, u: number, ym: number, v: number, hw: number, hh: number, col: RGB): void {
  const bat = c.on ? c.e : c.s;
  const colour = c.on ? col : dayNeon(c, col);
  const e = c.on ? 0.95 : 0;
  c.f.quad(bat, [u, ym - hh, v], [u + hw, ym, v], [u, ym + hh, v], [u - hw, ym, v], colour, e);
}

/**
 * A dark sign board on the +v face of a wall with a row of chunky neon "letters" in front (varied heights read as
 * text without needing a font). The board stands 4 mm off the wall, the letters 1 mm off the board.
 */
function frontSign(c: Ctx, uc: number, vWall: number, y: number, w: number, h: number, col: RGB, n: number, salt: number): void {
  c.f.rbox(c.s, uc - w / 2, vWall + 0.004, uc + w / 2, vWall + 0.016, y, h, c.wc(SIGN_BOARD));
  const slot = w / n;
  for (let i = 0; i < n; i++) {
    const lh = h * (0.5 + 0.38 * c.rnd(salt + i));
    glowBox(c, uc - w / 2 + slot * (i + 0.5), y + (h - lh) / 2, vWall + 0.0205, slot * 0.56, lh, 0.007, col);
  }
}

/**
 * A blade sign sticking out of a +v wall (board faces +/-u) with stacked neon segments on both faces.
 * `vWall` is the wall plane; the board runs `depth` out from it.
 */
function bladeSign(c: Ctx, u: number, vWall: number, y: number, depth: number, h: number, colA: RGB, colB: RGB, segs: number): void {
  c.f.box(c.s, u, y, vWall + 0.004 + depth / 2, 0.016, h, depth, c.wc(SIGN_BOARD));
  const segH = (h * 0.86) / segs;
  for (let i = 0; i < segs; i++) {
    const col = i % 2 === 0 ? colA : colB;
    for (const side of [-1, 1]) {
      glowBox(c, u + side * 0.0125, y + h * 0.07 + i * segH + segH * 0.12, vWall + 0.004 + depth / 2, 0.006, segH * 0.76, depth * 0.7, col);
    }
  }
}

/** A saxophone-ish neon glyph (stem, bell, mouthpiece, keys) on both faces of a blade sign. */
function saxGlyph(c: Ctx, u: number, vc: number, yb: number, col: RGB): void {
  for (const side of [-1, 1]) {
    const ug = u + side * 0.0125;
    glowBox(c, ug, yb + 0.03, vc - 0.012, 0.006, 0.12, 0.012, col); // body tube
    glowBox(c, ug, yb + 0.012, vc + 0.004, 0.006, 0.012, 0.03, col); // curved bell sweep
    glowBox(c, ug, yb + 0.012, vc + 0.026, 0.006, 0.034, 0.014, col); // bell flare
    glowBox(c, ug, yb + 0.15, vc - 0.024, 0.006, 0.012, 0.022, col); // mouthpiece
  }
}

/** Row of small glowing bulbs along a straight run on the +v side (marquee chasers, festoon strings). */
function bulbRowU(c: Ctx, u0: number, u1: number, v: number, y: number, n: number, size: number, col: RGB): void {
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? (u0 + u1) / 2 : u0 + ((u1 - u0) * i) / (n - 1);
    glowBox(c, u, y, v, size, size, size, col, 0.98, P.white);
  }
}

function bulbRowV(c: Ctx, v0: number, v1: number, u: number, y: number, n: number, size: number, col: RGB): void {
  for (let i = 0; i < n; i++) {
    const v = n === 1 ? (v0 + v1) / 2 : v0 + ((v1 - v0) * i) / (n - 1);
    glowBox(c, u, y, v, size, size, size, col, 0.98, P.white);
  }
}

/** Lit window floors need a lit probability; a boarded lot passes 0 so every pane stays dark. */
function litFor(c: Ctx): number {
  return c.boarded ? 0 : c.lit;
}

/* ------------------------------------------------------------------------------------------ */
/* 1. Jazz club: New Orleans / Harlem                                                          */
/* ------------------------------------------------------------------------------------------ */
export function buildJazzClub(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const bw = Math.min(0.74, (hu - MARGIN) * 2);
  const bd = Math.min(0.7, (hv - MARGIN) * 2);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.06, v0 = Math.max(-hv + MARGIN, v1 - bd);
  const brick = wc(tintCol(lot, pick(c.warm ? P.bricks : P.brownstone, c.rnd(1)), 465));
  const trim = wc(P.limestone[2]);
  const awn = wc(c.warm ? rgb('#7a2430') : rgb('#233a63'));
  const floors = lot.level >= 3 ? 3 : 2;
  const gH = FLOOR_H * 1.5;

  const topY = windowedBlock(
    f, u0, v0, u1, v1, Y0, floors,
    {
      wall: brick, trim, roof: wc(P.flatRoof[1]), bayW: 0.15, wFrac: 0.5,
      shop: true, awning: awn, lit: litFor(c), boarded: c.boarded, clutter: false,
      era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );

  // Wrought-iron balcony across the first floor
  balconyRow(f, u0 + 0.1, u1 - 0.1, v1, Y0 + gH + 0.013, 0.045, wc(P.steelDark), wc(P.steelDark), true, 0);

  // Neon strip along the shopfront fascia and a neon door frame
  glowRbox(c, u0 + 0.05, v1 + 0.008, u1 - 0.05, v1 + 0.02, Y0 + gH - 0.004, 0.01, c.n1);
  glowBox(c, -0.07, Y0 + 0.05, v1 + 0.012, 0.007, 0.07, 0.005, c.n2);
  glowBox(c, 0.07, Y0 + 0.05, v1 + 0.012, 0.007, 0.07, 0.005, c.n2);
  glowBox(c, 0, Y0 + 0.12, v1 + 0.012, 0.147, 0.007, 0.005, c.n2);

  // Blade sign with a neon saxophone
  const bu = u1 - 0.04;
  const by = Y0 + gH + 0.07;
  bladeSign(c, bu, v1, by, 0.09, 0.2, c.n1, c.n2, 1);
  saxGlyph(c, bu, v1 + 0.05, by + 0.02, c.n2);

  // Rooftop: water tank and a small neon arrow so the club reads from a distance
  if (!c.boarded) {
    glowBox(c, u0 + 0.12, topY + 0.004, v1 - 0.1, 0.12, 0.012, 0.012, c.n2);
    glowBox(c, u0 + 0.12, topY + 0.016, v1 - 0.1, 0.02, 0.03, 0.012, c.n2);
    // standing roof sign over the street, a neon band under the cornice line and a lit balcony string
    roofBoard(c, -0.06, v1 - 0.05, topY, 0.3, 0.06, c.n1, NEON.warmWhite, 910);
    glowRbox(c, u0 + 0.03, v1 + 0.002, u1 - 0.03, v1 + 0.01, topY - 0.032, 0.008, c.n2);
    festoon(c, u0 + 0.1, u1 - 0.12, v1 + 0.062, Y0 + gH + 0.075, 9, 0.012, 0.008, [NEON.warmWhite, c.n1, NEON.warmWhite, c.n2]);
  }
  // Street string lights over the queue, then the velvet-rope lane out of the door
  if (!c.boarded) {
    for (const pu of [-0.2, 0.2]) c.f.box(c.m, pu, Y0, v1 + 0.1, 0.006, 0.135, 0.006, P.steelDark);
    festoon(c, -0.2, 0.2, v1 + 0.1, Y0 + 0.135, 8, 0.022, 0.009, [NEON.warmWhite, c.n1, NEON.amber, c.n2]);
  }
  queueLane(c, 0, v1 + 0.004, 0.085, 0.06);
  hvac(f, u1 - 0.14, v0 + 0.12, topY, 0.07, 0.05, 0.035);
  detail(f, () => {
    lampPost(f, u0 - 0.03, v1 + 0.05, 0, 0.1, c.on);
    // chalkboard sandwich sign
    f.box(c.s, u0 + 0.06, Y0, v1 + 0.075, 0.034, 0.05, 0.006, wc(P.timber));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 2. Izakaya alley: Tokyo Golden Gai                                                          */
/* ------------------------------------------------------------------------------------------ */
const IZAKAYA_WALLS: RGB[] = ['#5b4636', '#8a6a4f', '#46505c', '#7b5a4a', '#6a5a52', '#3f3a3a'].map(rgb);
const LANTERN_RED = rgb('#ff3a22');

export function buildIzakayaAlley(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(shade(P.paving, 0.8)));

  const n = 3;
  const total = Math.min(0.78, (hu - MARGIN) * 2);
  const gap = 0.014;
  const sw = (total - gap * (n - 1)) / n;
  const vFront = hv - MARGIN - 0.05;
  const depth = Math.min(0.6, (hv - MARGIN) * 2 - 0.06);
  const corrugated = wc(rgb('#5f7f86'));

  for (let i = 0; i < n; i++) {
    const uA = -total / 2 + i * (sw + gap);
    const uB = uA + sw;
    const um = (uA + uB) / 2;
    const v1 = vFront - (i % 2) * 0.03;
    const v0 = Math.max(-hv + MARGIN, v1 - depth);
    const floors = 2 + (c.rnd(10 + i) > 0.5 ? 1 : 0);
    const wall = wc(tintCol(lot, pick(IZAKAYA_WALLS, c.rnd(20 + i)), 466 + i));
    const topY = windowedBlock(
      f, uA, v0, uB, v1, Y0, floors,
      {
        wall, trim: wc(shade(P.timber, 1.4)), roof: corrugated, bayW: 0.1, wFrac: 0.5,
        shop: true, cornice: false, parapet: false, clutter: false, bands: true,
        lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
      },
      c.seed + i * 17
    );

    // Hanging red paper lanterns (akachochin) on a rail above the door
    f.box(c.m, um, Y0 + 0.108, v1 + 0.03, sw * 0.82, 0.004, 0.006, P.steelDark);
    for (let k = 0; k < 3; k++) {
      glowCyl(c, uA + (sw * (k + 0.5)) / 3, Y0 + 0.074, v1 + 0.03, 0.011, 0.032, LANTERN_RED, 6, rgb('#a8362a'));
    }
    // Noren curtain over the door
    f.rbox(s, um - 0.026, v1 + 0.004, um + 0.026, v1 + 0.01, Y0 + 0.042, 0.03, wc(rgb('#2d3a6b')));

    // Vertical neon sign stack on the right of the facade
    const sx = uB - 0.034;
    const sy0 = Y0 + FLOOR_H * 1.7;
    const segs = floors === 3 ? 3 : 2;
    f.rbox(s, sx - 0.016, v1 + 0.012, sx + 0.016, v1 + 0.022, sy0, segs * 0.05 + 0.01, wc(SIGN_BOARD));
    for (let k = 0; k < segs; k++) {
      glowBox(c, sx, sy0 + 0.008 + k * 0.05, v1 + 0.0265, 0.022, 0.04, 0.007, k % 2 === 0 ? c.n1 : c.n2);
    }
    // Second lantern pair on a rail at the upper floor, a neon bar sign under the eave and a glowing roof lantern
    f.box(c.m, um, Y0 + FLOOR_H * 1.6, v1 + 0.028, sw * 0.7, 0.004, 0.006, P.steelDark);
    for (const k of [0, 1]) {
      glowCyl(c, um + (k === 0 ? -1 : 1) * sw * 0.2, Y0 + FLOOR_H * 1.6 - 0.034, v1 + 0.028, 0.0105, 0.03, LANTERN_RED, 6, rgb('#a8362a'));
    }
    if (!c.boarded) {
      glowRbox(c, uA + 0.012, v1 + 0.002, uB - 0.012, v1 + 0.01, topY - 0.036, 0.008, i % 2 === 0 ? c.n2 : c.n1);
      glowCyl(c, uB - 0.04, topY, v0 + 0.1, 0.01, 0.026, LANTERN_RED, 6, rgb('#a8362a'));
    }
    // Roof AC units and a tiny roof lantern
    hvac(f, um, v0 + 0.05, topY, 0.05, 0.035, 0.026);
  }
  // One long string of bulbs and lanterns slung across the alley mouth between two poles
  if (!c.boarded) {
    const fv = vFront + 0.056;
    for (const pu of [-total / 2 - 0.04, total / 2 + 0.04]) f.box(c.m, pu, Y0, fv, 0.006, 0.14, 0.006, P.steelDark);
    festoon(c, -total / 2 - 0.04, total / 2 + 0.04, fv, Y0 + 0.14, 12, 0.026, 0.008, [NEON.warmWhite, LANTERN_RED, NEON.amber]);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 3. Rooftop bar: Bangkok / New York sky bar                                                  */
/* ------------------------------------------------------------------------------------------ */
export function buildRooftopBar(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const bw = Math.min(0.66, (hu - MARGIN) * 2);
  const bd = Math.min(0.62, (hv - MARGIN) * 2);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.06, v0 = Math.max(-hv + MARGIN, v1 - bd);
  const wall = wc(tintCol(lot, c.warm ? pick(P.stucco, c.rnd(1)) : pick(P.modern, c.rnd(1)), 467));
  const trim = wc(c.warm ? P.limestone[1] : P.steel);
  const floors = lot.level >= 3 ? 4 : 3;

  const topY = windowedBlock(
    f, u0, v0, u1, v1, Y0, floors,
    {
      wall, trim, roof: wc(P.flatRoof[0]), bayW: 0.13, wFrac: 0.58,
      shop: true, awning: wc(rgb('#1c6a6a')), cornice: false, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );

  // Timber terrace deck with a glass-panel balustrade
  const deckTop = topY + 0.006;
  f.rbox(s, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY, 0.006, wc(P.wood), { top: wc(P.woodLight) });
  const gl = wc(P.curtain[0]);
  const t = 0.006, gh = 0.04;
  f.rbox(c.g, u0 + 0.012, v1 - 0.02, u1 - 0.012, v1 - 0.014, deckTop, gh, gl);
  f.rbox(c.g, u0 + 0.012, v0 + 0.014, u1 - 0.012, v0 + 0.02, deckTop, gh, gl);
  f.rbox(c.g, u0 + 0.012, v0 + 0.02, u0 + 0.012 + t, v1 - 0.02, deckTop, gh, gl);
  f.rbox(c.g, u1 - 0.012 - t, v0 + 0.02, u1 - 0.012, v1 - 0.02, deckTop, gh, gl);

  // Glowing infinity pool slab and a bar counter
  glowRbox(c, u1 - 0.24, v0 + 0.06, u1 - 0.05, v0 + 0.22, deckTop, 0.005, NEON.pool, 0.92, P.water);
  f.rbox(s, u0 + 0.05, v0 + 0.05, u0 + 0.24, v0 + 0.085, deckTop, 0.026, wc(P.timber), { top: wc(P.woodLight) });
  glowRbox(c, u0 + 0.054, v0 + 0.0855, u0 + 0.236, v0 + 0.0905, deckTop + 0.012, 0.006, c.n1);

  // Parasols (pole + cone canopy)
  const par = [rgb('#f4efe2'), rgb('#e8826a'), rgb('#f4efe2')];
  for (let i = 0; i < 3; i++) {
    const pu = u0 + 0.12 + i * 0.16;
    const pv = v1 - 0.12;
    f.box(c.m, pu, deckTop, pv, 0.005, 0.05, 0.005, P.steelDark);
    f.cyl(s, pu, deckTop + 0.044, pv, 0.034, 0.016, wc(par[i]), 8, 0.003);
  }

  // Festoon string lights between two posts
  const fy = deckTop + 0.075;
  for (const pu of [u0 + 0.05, u1 - 0.05]) f.box(c.m, pu, deckTop, v1 - 0.06, 0.006, 0.075, 0.006, P.steelDark);
  bulbRowU(c, u0 + 0.06, u1 - 0.06, v1 - 0.06, fy, 7, 0.01, NEON.warmWhite);

  // Neon rim on top of the glass balustrade, a second festoon across mid-deck, a neon cocktail on the bar and a lane at the lift
  if (!c.boarded) {
    neonRing(c, u0 + 0.012, v0 + 0.014, u1 - 0.012, v1 - 0.014, deckTop + gh, c.n2, 0.006, 0.006);
    const mv = (v0 + v1) / 2;
    for (const pu of [u0 + 0.05, u1 - 0.05]) f.box(c.m, pu, deckTop, mv, 0.006, 0.08, 0.006, P.steelDark);
    festoon(c, u0 + 0.05, u1 - 0.05, mv, deckTop + 0.08, 8, 0.016, 0.009, [NEON.warmWhite, c.n1, NEON.warmWhite, c.n2]);
    martiniNeon(c, u0 + 0.14, deckTop + 0.026, v0 + 0.065, c.n1);
    glowRbox(c, u0 + 0.02, v1 + 0.002, u1 - 0.02, v1 + 0.01, topY - 0.012, 0.008, c.n2);
  }
  queueLane(c, 0, v1 + 0.004, 0.09, 0.07);

  // Tall "SKY" blade sign rising above the roofline on the front corner
  const bu = u1 - 0.035;
  const by = Y0 + 0.12;
  const bh = topY - Y0 - 0.12 + 0.17;
  bladeSign(c, bu, v1, by, 0.08, bh, c.n1, c.n2, 3);
}

/* ------------------------------------------------------------------------------------------ */
/* 4. Karaoke tower: Seoul / Kabukicho / Hong Kong                                             */
/* ------------------------------------------------------------------------------------------ */
export function buildKaraokeTower(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const bw = Math.min(0.5, (hu - MARGIN) * 2 - 0.12);
  const bd = Math.min(0.5, (hv - MARGIN) * 2 - 0.1);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.1, v0 = Math.max(-hv + MARGIN, v1 - bd);
  const wall = wc(shade(tintCol(lot, pick(P.concrete, c.rnd(1)), 468), 0.72));
  const floors = (lot.level >= 3 ? 7 : 5) + (c.warm ? 0 : 1);

  const topY = windowedBlock(
    f, u0, v0, u1, v1, Y0, floors,
    {
      wall, trim: wc(shade(P.limestone[3], 0.8)), roof: wc(P.flatRoof[2]), bayW: 0.1, wFrac: 0.6,
      shop: false, entrance: false, cornice: false, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  const wallTop = topY - 0.025;

  // Lobby: lit glazing under a neon-edged canopy
  glowFace(c, 0, v1, 0, 1, -0.13, 0.13, Y0 + 0.012, Y0 + 0.078, NEON.warmWhite, 0.014, 0.85);
  f.rbox(s, -0.15, v1, 0.15, v1 + 0.07, Y0 + 0.09, 0.008, wc(DARK_STEEL), { top: wc(shade(DARK_STEEL, 1.2)) });
  glowRbox(c, -0.15, v1 + 0.07, 0.15, v1 + 0.077, Y0 + 0.09, 0.008, c.n2);

  // Flat "KTV" fascia over the entrance
  frontSign(c, 0, v1, Y0 + 0.108, 0.22, 0.05, c.n1, 3, 30);
  // Velvet-rope lane out of the lobby, glowing LED edges up both front corners and neon floor bands on the facade
  queueLane(c, 0, v1 + 0.004, 0.11, 0.1);
  if (!c.boarded) {
    for (const side of [-1, 1]) {
      glowRbox(c, side > 0 ? u1 - 0.012 : u0 + 0.002, v1 + 0.0025, side > 0 ? u1 - 0.002 : u0 + 0.012, v1 + 0.0105, Y0 + 0.1, topY - Y0 - 0.14, side > 0 ? c.n2 : c.n1);
    }
    for (let k = 2; k < floors; k += 2) {
      glowRbox(c, u0 + 0.014, v1 + 0.0035, u1 - 0.014, v1 + 0.0105, Y0 + FLOOR_H * k, 0.006, k % 4 === 2 ? c.n2 : NEON.warmWhite);
    }
  }

  // Sign forest: vertical boards hanging off both front corners and flat boards on the side faces
  const cols = [c.n1, c.n2, NEON.warmWhite];
  const segs = Math.min(floors, 4);
  for (const side of [-1, 1]) {
    const bx = side * (bw / 2 + 0.034);
    const by = Y0 + FLOOR_H * 1.4;
    const bh = segs * 0.09 + 0.01;
    f.rbox(s, bx - 0.026, v1 - 0.034, bx + 0.026, v1 - 0.02, by, bh, wc(SIGN_BOARD));
    for (let k = 0; k < segs; k++) {
      const col = cols[(k + (side > 0 ? 1 : 0)) % 3];
      glowBox(c, bx, by + 0.008 + k * 0.09, v1 - 0.0125, 0.036, 0.074, 0.007, col);
    }
    // wall-mounted side board (faces +/-u)
    const wx = side * (bw / 2);
    const wy = Y0 + FLOOR_H * (2.2 + (side > 0 ? 0 : 0.6));
    const wv = (v0 + v1) / 2 + 0.02;
    f.rbox(s, Math.min(wx, wx + side * 0.016), wv - 0.06, Math.max(wx, wx + side * 0.016), wv + 0.06, wy, 0.2, wc(SIGN_BOARD));
    for (let k = 0; k < 3; k++) {
      glowBox(c, wx + side * 0.0215, wy + 0.012 + k * 0.062, wv, 0.007, 0.05, 0.095, cols[(k + 1 + (side > 0 ? 1 : 0)) % 3]);
    }
  }

  // LED crown ring and antenna mast with an aviation beacon
  const ring = 0.012;
  glowRbox(c, u0 - 0.006, v1 - ring + 0.006, u1 + 0.006, v1 + 0.006, wallTop + 0.002, 0.014, c.n1);
  glowRbox(c, u0 - 0.006, v0 - 0.006, u1 + 0.006, v0 + ring - 0.006, wallTop + 0.002, 0.014, c.n1);
  glowRbox(c, u0 - 0.006, v0 + ring - 0.006, u0 + ring - 0.006, v1 - ring + 0.006, wallTop + 0.002, 0.014, c.n1);
  glowRbox(c, u1 - ring + 0.006, v0 + ring - 0.006, u1 + 0.006, v1 - ring + 0.006, wallTop + 0.002, 0.014, c.n1);
  f.cyl(c.m, 0, topY + 0.004, 0, 0.006, 0.12, P.steelDark, 5);
  glowBox(c, 0, topY + 0.124, 0, 0.016, 0.016, 0.016, NEON.red, 1, rgb('#9a3a30'));
  // Standing roof sign facing the street
  if (!c.boarded) roofBoard(c, 0, v1 - 0.06, topY, 0.26, 0.06, c.n2, NEON.warmWhite, 920);
}

/* ------------------------------------------------------------------------------------------ */
/* 5. Nightclub: Berlin / Ibiza (2x1)                                                          */
/* ------------------------------------------------------------------------------------------ */
export function buildNightclub(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(shade(P.paving, 0.78)));

  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02;
  const v1 = hv - MARGIN - 0.07, v0 = -hv + MARGIN + 0.02;
  const H = FLOOR_H * 2.1;
  const wall = wc(shade(tintCol(lot, pick(P.concrete, c.rnd(1)), 469), 0.62));
  const roofCol = wc(shade(P.flatRoof[2], 0.8));

  // Windowless concrete box with a thin parapet
  f.rbox(s, u0, v0, u1, v1, Y0, H, wall, { top: roofCol });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.03, wc(shade(wall, 0.8)));
  parapet(f, u0, v0, u1, v1, Y0 + H, 0.02, 0.02, wc(shade(wall, 1.12)));
  const roofY = Y0 + H;

  // Industrial vents / stacks on the roof
  const nv = Math.max(2, Math.round((u1 - u0) / 0.45));
  for (let i = 0; i < nv; i++) {
    const vu = u0 + 0.12 + ((u1 - u0 - 0.24) * (i + 0.5)) / nv;
    f.cyl(c.m, vu, roofY, v0 + 0.1, 0.03, 0.05, P.steelDark, 8);
    f.cyl(c.m, vu, roofY + 0.05, v0 + 0.1, 0.038, 0.008, P.steel, 8);
  }
  if (c.warm) {
    f.cyl(s, u1 - 0.1, roofY, v0 + 0.14, 0.03, 0.2, wc(P.bricks[6]), 8, 0.024);
  }

  // Glowing portal doorway with a neon arch and surround
  const dw = 0.11;
  f.rbox(s, -dw - 0.012, v1 - 0.002, dw + 0.012, v1 + 0.02, Y0, 0.14, wc(DARK_STEEL));
  glowFace(c, 0, v1 + 0.02, 0, 1, -dw + 0.014, dw - 0.014, Y0 + 0.012, Y0 + 0.125, c.n1, 0.006, 0.92);
  glowBox(c, 0, Y0 + 0.142, v1 + 0.012, (dw + 0.012) * 2 + 0.01, 0.008, 0.008, c.n2);
  glowBox(c, -dw - 0.02, Y0 + 0.05, v1 + 0.012, 0.007, 0.09, 0.007, c.n2);
  glowBox(c, dw + 0.02, Y0 + 0.05, v1 + 0.012, 0.007, 0.09, 0.007, c.n2);

  // Neon strip along the top of the facade, in the second accent
  glowRbox(c, u0 + 0.04, v1 + 0.002, u1 - 0.04, v1 + 0.012, Y0 + H - 0.05, 0.008, c.n2);
  // Club name board above the door
  frontSign(c, 0, v1, Y0 + 0.16, 0.34, 0.05, c.n1, 5, 40);

  // Velvet-rope lane out of the portal (red carpet, glowing runway edges, gold stanchions and ropes)
  queueLane(c, 0, v1 + 0.024, 0.1, dw + 0.07);

  // Light wall: vertical LED bars along the facade, a low LED skirt and a festoon string over the queue
  if (!c.boarded) {
    const nb = Math.max(4, Math.round((u1 - u0) / 0.23));
    for (let i = 0; i < nb; i++) {
      const bu = u0 + 0.06 + ((u1 - u0 - 0.12) * (i + 0.5)) / nb;
      if (Math.abs(bu) < 0.2) continue;
      glowRbox(c, bu - 0.005, v1 + 0.0025, bu + 0.005, v1 + 0.0085, Y0 + 0.045, 0.12, i % 2 === 0 ? c.n1 : c.n2);
    }
    glowRbox(c, u0 + 0.04, v1 + 0.0065, -dw - 0.03, v1 + 0.0135, Y0 + 0.032, 0.006, c.n2);
    glowRbox(c, dw + 0.03, v1 + 0.0065, u1 - 0.04, v1 + 0.0135, Y0 + 0.032, 0.006, c.n2);
    for (const pu of [-0.5, 0.5]) f.box(c.m, pu, Y0, v1 + 0.112, 0.006, 0.2, 0.006, P.steelDark);
    festoon(c, -0.5, 0.5, v1 + 0.112, Y0 + 0.2, 12, 0.03, 0.009, [NEON.warmWhite, c.n1, c.n2]);
    roofBoard(c, u1 - 0.3, v1 - 0.08, roofY, 0.36, 0.07, c.n1, c.n2, 930);
  }

  // Laser beams fanning out of a roof emitter (double-sided quads, only when the lot is lit)
  f.box(c.m, 0, roofY + 0.02, (v0 + v1) / 2, 0.05, 0.03, 0.04, P.steelDark);
  if (c.on) {
    const beams = 5;
    for (let i = 0; i < beams; i++) {
      const t = i / (beams - 1) - 0.5;
      const col = i % 2 === 0 ? c.n1 : c.n2;
      const bu = 0, bv = (v0 + v1) / 2, by = roofY + 0.036;
      const tu = bu + t * Math.min(0.9, (u1 - u0) * 0.7), ty = by + 0.3 - Math.abs(t) * 0.08;
      const w = 0.004;
      for (const flip of [false, true]) {
        const a: [number, number, number] = [bu - w, by, bv];
        const b: [number, number, number] = [bu + w, by, bv];
        const cc: [number, number, number] = [tu + w * 0.4, ty, bv];
        const d: [number, number, number] = [tu - w * 0.4, ty, bv];
        if (flip) f.quad(c.e, d, cc, b, a, col, NIGHT_ONLY + 0.95);
        else f.quad(c.e, a, b, cc, d, col, NIGHT_ONLY + 0.95);
      }
      // the cross-plane keeps the beam visible from the side
      for (const flip of [false, true]) {
        const a: [number, number, number] = [bu, by, bv - w];
        const b: [number, number, number] = [bu, by, bv + w];
        const cc: [number, number, number] = [tu, ty, bv + w * 0.4];
        const d: [number, number, number] = [tu, ty, bv - w * 0.4];
        if (flip) f.quad(c.e, d, cc, b, a, col, NIGHT_ONLY + 0.95);
        else f.quad(c.e, a, b, cc, d, col, NIGHT_ONLY + 0.95);
      }
    }
  }

  // Ibiza-style white upper terrace at LED eras
  if (!c.warm) {
    const tu0 = u0 + 0.1, tu1 = tu0 + Math.min(0.8, (u1 - u0) * 0.4);
    const tv0 = v0 + 0.2, tv1 = Math.min(v1 - 0.12, tv0 + 0.3);
    if (tu1 > tu0 && tv1 > tv0) {
      f.rbox(s, tu0, tv0, tu1, tv1, roofY + 0.002, 0.07, wc(P.white), { top: wc(shade(P.white, 0.95)) });
      glowRbox(c, tu0 + 0.01, tv1, tu1 - 0.01, tv1 + 0.006, roofY + 0.05, 0.008, c.n1);
      f.rbox(c.g, tu0 + 0.004, tv1 - 0.012, tu1 - 0.004, tv1 - 0.006, roofY + 0.072, 0.03, wc(P.curtain[2]));
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 6. Cabaret theatre: Paris Pigalle (2x1)                                                     */
/* ------------------------------------------------------------------------------------------ */
export function buildCabaretTheater(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const bw = Math.min(1.8, (hu - MARGIN) * 2 - 0.02);
  const bd = Math.min(0.62, (hv - MARGIN) * 2 - 0.08);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.06, v0 = Math.max(-hv + MARGIN, v1 - bd);
  const wine = wc(tintCol(lot, rgb('#6f2432'), 465));
  const gold = wc(P.gold);
  const floors = lot.level >= 3 ? 4 : 3;

  const topY = windowedBlock(
    f, u0, v0, u1, v1, Y0, floors,
    {
      wall: wine, trim: gold, roof: wc(P.flatRoof[1]), bayW: 0.14, wFrac: 0.5,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false, piers: true,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );

  // Entrance marquee with a chaser-bulb border and the name board above
  const mw = Math.min(0.5, bw * 0.4);
  const my = Y0 + 0.1;
  f.rbox(s, -mw / 2, v1 + 0.004, mw / 2, v1 + 0.075, my, 0.016, gold, { top: wc(shade(P.gold, 0.8)) });
  bulbRowU(c, -mw / 2 + 0.01, mw / 2 - 0.01, v1 + 0.0775, my + 0.008, Math.max(5, Math.round(mw / 0.045)), 0.008, NEON.warmWhite);
  bulbRowV(c, v1 + 0.015, v1 + 0.065, -mw / 2 + 0.002, my + 0.008, 3, 0.008, NEON.warmWhite);
  bulbRowV(c, v1 + 0.015, v1 + 0.065, mw / 2 - 0.002, my + 0.008, 3, 0.008, NEON.warmWhite);
  glowFace(c, 0, v1, 0, 1, -mw * 0.36, mw * 0.36, Y0 + 0.016, my - 0.008, NEON.amber, 0.012, 0.8);
  frontSign(c, 0, v1, my + 0.026, mw * 0.95, 0.052, c.n1, 7, 50);
  // Neon script bar under the cornice
  glowRbox(c, u0 + 0.06, v1 + 0.004, u1 - 0.06, v1 + 0.012, topY - 0.07, 0.008, c.n2);
  // Velvet-rope lane under the marquee, festoons on either side of it and glowing front corner tubes
  queueLane(c, 0, v1 + 0.004, 0.1, 0.13);
  if (!c.boarded) {
    const fe = mw / 2 + 0.06;
    for (const pu of [u0 + 0.05, -fe, fe, u1 - 0.05]) f.box(c.m, pu, Y0, v1 + 0.075, 0.006, 0.17, 0.006, P.steelDark);
    festoon(c, u0 + 0.05, -fe, v1 + 0.075, Y0 + 0.17, 10, 0.024, 0.008, [NEON.warmWhite, c.n1, NEON.amber]);
    festoon(c, fe, u1 - 0.05, v1 + 0.075, Y0 + 0.17, 10, 0.024, 0.008, [NEON.warmWhite, c.n1, NEON.amber]);
    for (const side of [-1, 1]) {
      glowRbox(c, side > 0 ? u1 - 0.03 : u0 + 0.018, v1 + 0.003, side > 0 ? u1 - 0.018 : u0 + 0.03, v1 + 0.0115, Y0 + 0.03, topY - Y0 - 0.14, c.n2);
    }
    roofBoard(c, u1 * 0.45, v1 - 0.08, topY, 0.5, 0.075, c.n1, NEON.warmWhite, 960);
  }

  // Rooftop windmill: pedestal, hub and four sails outlined in glowing red
  const wu = u0 + bw * 0.28;
  const ped = 0.09;
  f.rbox(s, wu - 0.07, v1 - 0.16, wu + 0.07, v1 - 0.04, topY, ped, wc(rgb('#8a2a2e')), { top: wc(shade(rgb('#8a2a2e'), 0.8)) });
  const hubY = topY + ped + 0.115;
  const wv = v1 - 0.04 + 0.014;
  const red = rgb('#ff2a2a');
  const dayRed = rgb('#b02a2a');
  glowBox(c, wu, hubY - 0.115, wv, 0.022, 0.23, 0.007, red, 0.95, dayRed); // vertical sails
  glowBox(c, wu, hubY - 0.011, wv + 0.0095, 0.23, 0.022, 0.007, red, 0.95, dayRed); // horizontal sails (in front)
  f.cyl(c.m, wu, hubY - 0.02, wv + 0.017, 0.018, 0.03, wc(P.steelDark), 8);
  f.box(c.s, wu - 0.075, hubY - 0.1, wv + 0.0035, 0.03, 0.18, 0.003, wc(rgb('#d8c8a0')));
  f.box(c.s, wu + 0.075, hubY - 0.1, wv + 0.0035, 0.03, 0.18, 0.003, wc(rgb('#d8c8a0')));
  // Gold finials on the roofline
  detail(f, () => {
    for (const fu of [u0 + 0.06, u1 - 0.06]) f.cyl(c.m, fu, topY, v1 - 0.03, 0.012, 0.05, P.gold, 6, 0.004);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 7. Night market: Taipei / Bangkok (2x2)                                                     */
/* ------------------------------------------------------------------------------------------ */
const STALL_CANOPIES: RGB[] = ['#d9482f', '#2f8f5b', '#e0a62e', '#2f6fb3', '#b04a8f', '#e0e0d6', '#e07a2f', '#2a9a9a'].map(rgb);
const STALL_GOODS: RGB[] = ['#d94f3a', '#e6c24a', '#5fa046', '#e2822f', '#8a4a82'].map(rgb);

export function buildNightMarket(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(shade(P.paving, 0.82)));

  // Two columns of stalls either side of a central aisle, plus a back row
  const colU = Math.min(0.5, hu * 0.5);
  const rows = 3;
  const v0r = -hv * 0.5;
  const dv = (hv * 0.85) / rows;
  const stallW = 0.24, stallD = 0.15;
  let idx = 0;
  const addStall = (u: number, v: number, faceFront: boolean): void => {
    const canopy = wc(pick(STALL_CANOPIES, c.rnd(60 + idx)));
    const wood = wc(P.wood);
    f.rbox(s, u - stallW / 2, v - stallD / 2, u + stallW / 2, v + stallD / 2, Y0, 0.034, wood, { top: wc(P.woodLight) });
    // goods on the counter
    for (let k = 0; k < 3; k++) {
      const gu = u - stallW / 2 + 0.04 + k * 0.08;
      f.box(s, gu, Y0 + 0.034, v + (faceFront ? 0.02 : -0.02), 0.045, 0.014, 0.04, wc(pick(STALL_GOODS, c.rnd(80 + idx * 3 + k))));
    }
    // canopy on posts
    detail(f, () => {
      for (const du of [-stallW / 2 + 0.006, stallW / 2 - 0.006]) {
        f.box(c.m, u + du, Y0 + 0.034, v + (faceFront ? stallD / 2 - 0.008 : -stallD / 2 + 0.008), 0.005, 0.05, 0.005, P.steelDark);
      }
    });
    f.rbox(s, u - stallW / 2 - 0.012, v - stallD / 2 - 0.012, u + stallW / 2 + 0.012, v + stallD / 2 + 0.012, Y0 + 0.086, 0.01, canopy, { top: wc(shade(canopy, 1.12)) });
    // glowing lantern under the canopy, and (LED eras) a neon banner on its front lip
    glowBox(c, u, Y0 + 0.07, v, 0.02, 0.016, 0.02, NEON.warmWhite, 0.96, rgb('#e8d6a0'));
    if (!c.warm) glowBox(c, u, Y0 + 0.088, v + (faceFront ? 1 : -1) * (stallD / 2 + 0.0175), stallW * 0.7, 0.006, 0.004, idx % 2 === 0 ? c.n1 : c.n2, 0.95);
    // standing price board above the canopy with neon lettering
    const vb = v + (faceFront ? 1 : -1) * (stallD / 2 - 0.012);
    f.box(s, u, Y0 + 0.097, vb, stallW * 0.58, 0.028, 0.01, wc(SIGN_BOARD));
    glowBox(c, u, Y0 + 0.104, vb + (faceFront ? 1 : -1) * 0.0075, stallW * 0.46, 0.014 + 0.006 * c.rnd(970 + idx), 0.006, idx % 2 === 0 ? c.n2 : NEON.warmWhite);
    idx++;
  };
  for (let r = 0; r < rows; r++) {
    const v = v0r + dv * (r + 0.5);
    addStall(-colU, v, true);
    addStall(colU, v, true);
  }
  addStall(-colU * 0.5, -hv + 0.18, true);
  addStall(colU * 0.5, -hv + 0.18, true);

  // Strings of lights crossing the aisle between poles
  const poleU = colU - stallW / 2 - 0.05;
  for (let r = 0; r < rows; r++) {
    const v = v0r + dv * (r + 0.5) + stallD / 2 + 0.04;
    for (const pu of [-poleU, poleU]) f.box(c.m, pu, Y0, v, 0.006, 0.16, 0.006, P.steelDark);
    f.box(c.m, 0, Y0 + 0.155, v, poleU * 2, 0.003, 0.003, P.steelDark);
    bulbRowU(c, -poleU + 0.02, poleU - 0.02, v, Y0 + 0.144, 9, 0.008, NEON.warmWhite);
    // a sagging festoon and a red lantern hanging off each pole, so the aisle is lit from several heights
    festoon(c, -poleU, poleU, v + 0.024, Y0 + 0.158, 9, 0.026, 0.007, [NEON.warmWhite, r % 2 === 0 ? c.n1 : c.n2, NEON.amber]);
    for (const pu of [-poleU, poleU]) glowCyl(c, pu * 0.86, Y0 + 0.118, v + 0.012, 0.012, 0.03, LANTERN_RED, 6, rgb('#a8362a'));
  }
  // a line of paper lanterns along the back edge of the market
  {
    const bv = -hv + 0.07;
    f.box(c.m, 0, Y0 + 0.13, bv, hu * 1.5, 0.003, 0.003, P.steelDark);
    for (let k = 0; k < 9; k++) glowCyl(c, -hu * 0.72 + (hu * 1.44 * k) / 8, Y0 + 0.098, bv, 0.012, 0.03, k % 2 === 0 ? LANTERN_RED : NEON.amber, 6, rgb('#a8362a'));
  }

  // Gateway arch (paifang): red pillars, gold beam, tiled cap and a neon name board
  const gv = hv - 0.14;
  const gu = Math.min(0.32, hu * 0.34);
  const pillar = wc(rgb('#b02a2a'));
  for (const side of [-1, 1]) {
    f.cyl(s, side * gu, Y0, gv, 0.026, 0.22, pillar, 8, 0.022);
    f.box(s, side * gu, Y0, gv, 0.07, 0.016, 0.07, wc(rgb('#d8c8a0')));
  }
  f.rbox(s, -gu - 0.04, gv - 0.03, gu + 0.04, gv + 0.03, Y0 + 0.22, 0.026, pillar, { top: wc(P.gold) });
  f.gable(s, 0, Y0 + 0.246, gv, gu * 2 + 0.16, 0.08, 0.04, wc(rgb('#2f5f6a')), true, 0.012);
  frontSign(c, 0, gv + 0.03, Y0 + 0.17, gu * 1.7, 0.044, c.n1, 8, 70);
  // A festoon strung just behind the gate beam
  festoon(c, -gu, gu, gv - 0.036, Y0 + 0.212, 9, 0.034, 0.008, [NEON.warmWhite, c.n1, c.n2]);
  // Lantern clusters flanking the gate
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      glowCyl(c, side * (gu + 0.1) + (k - 1) * 0.026, Y0 + 0.17 - (k % 2) * 0.02, gv + 0.05, 0.014, 0.036, LANTERN_RED, 6, rgb('#a8362a'));
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 8. Neon casino resort: a themed Las Vegas mega-resort (3x3, six designs)                    */
/* ------------------------------------------------------------------------------------------ */
/** `lot.r` salt that picks the resort theme (473). */
export const CASINO_VARIANT_SALT = 473;
// The roll pool stays at these six so existing cities keep their random looks; the Hard Rock guitar tower is a player pick only.
export const CASINO_VARIANTS = ['pyramid', 'fountain_tower', 'paris', 'caesars', 'resorts_world', 'sphere'] as const satisfies readonly CasinoTheme[];
export type CasinoVariant = (typeof CASINO_VARIANTS)[number];

/** Resort theme for a uniform roll in [0, 1). */
export function casinoVariantFromRoll(r: number): CasinoVariant {
  return CASINO_VARIANTS[Math.min(CASINO_VARIANTS.length - 1, Math.max(0, Math.floor(r * CASINO_VARIANTS.length)))];
}

/** Resort theme a casino whose primary tile is (tx, ty) is built with. */
export function casinoVariantAt(tx: number, ty: number): CasinoVariant {
  return casinoVariantFromRoll(hash01(tx, ty, CASINO_VARIANT_SALT));
}

type V3 = [number, number, number];
type UV = [number, number];

const GLASS_BLACK = rgb('#141a26');
const SAND = rgb('#d8bd86');
const MARBLE = rgb('#efe9dc');
const GOLD_HOT = rgb('#ffcf4a');
const BEAM_WHITE = rgb('#cffaff');
const JET_WHITE = rgb('#e8f7ff');
const PALM_LEAF: RGB[] = [rgb('#3f8f35'), rgb('#4fa443'), rgb('#367f2f')];

/**
 * A curved slab: `outer` (front) and `inner` (back) polylines, both listed left to right. Emits the outer and
 * inner walls, the roof and both end caps (no bottom), so a crescent tower is a handful of quads.
 */
function ringPrism(f: Frame, bat: GeoBatch, outer: UV[], inner: UV[], y: number, h: number, col: RGB, top: RGB): void {
  const n = outer.length - 1;
  for (let i = 0; i < n; i++) {
    const o0 = outer[i], o1 = outer[i + 1], i0 = inner[i], i1 = inner[i + 1];
    f.quad(bat, [o0[0], y, o0[1]], [o1[0], y, o1[1]], [o1[0], y + h, o1[1]], [o0[0], y + h, o0[1]], col);
    f.quad(bat, [i1[0], y, i1[1]], [i0[0], y, i0[1]], [i0[0], y + h, i0[1]], [i1[0], y + h, i1[1]], shade(col, 0.9));
    f.quad(bat, [o0[0], y + h, o0[1]], [o1[0], y + h, o1[1]], [i1[0], y + h, i1[1]], [i0[0], y + h, i0[1]], top);
  }
  const l0 = inner[0], l1 = outer[0], r0 = outer[n], r1 = inner[n];
  f.quad(bat, [l0[0], y, l0[1]], [l1[0], y, l1[1]], [l1[0], y + h, l1[1]], [l0[0], y + h, l0[1]], shade(col, 0.95));
  f.quad(bat, [r0[0], y, r0[1]], [r1[0], y, r1[1]], [r1[0], y + h, r1[1]], [r0[0], y + h, r0[1]], shade(col, 0.95));
}

/** Four-sided tapered bar from `a` to `b` (square section `w0` at a, `w1` at b). Eight triangles, no caps. */
function skewBar(f: Frame, bat: GeoBatch, a: V3, b: V3, w0: number, w1: number, col: RGB, e = 0): void {
  const h0 = w0 / 2, h1 = w1 / 2;
  const lo = (su: number, sv: number): V3 => [a[0] + su * h0, a[1], a[2] + sv * h0];
  const hi = (su: number, sv: number): V3 => [b[0] + su * h1, b[1], b[2] + sv * h1];
  f.quad(bat, lo(-1, 1), lo(1, 1), hi(1, 1), hi(-1, 1), col, e);
  f.quad(bat, lo(1, 1), lo(1, -1), hi(1, -1), hi(1, 1), shade(col, 0.92), e);
  f.quad(bat, lo(1, -1), lo(-1, -1), hi(-1, -1), hi(1, -1), shade(col, 0.85), e);
  f.quad(bat, lo(-1, -1), lo(-1, 1), hi(-1, 1), hi(-1, -1), shade(col, 0.95), e);
}

/** Square pyramid (four triangles) with its base centred on (cu, cv). */
function pyr(f: Frame, bat: GeoBatch, cu: number, cv: number, y: number, half: number, h: number, col: RGB, e = 0): void {
  const ap: V3 = [cu, y + h, cv];
  f.tri(bat, [cu - half, y, cv + half], [cu + half, y, cv + half], ap, col, e);
  f.tri(bat, [cu + half, y, cv + half], [cu + half, y, cv - half], ap, shade(col, 0.92), e);
  f.tri(bat, [cu + half, y, cv - half], [cu - half, y, cv - half], ap, shade(col, 0.84), e);
  f.tri(bat, [cu - half, y, cv - half], [cu - half, y, cv + half], ap, shade(col, 0.95), e);
}

/** Quad drawn from both sides (same plane, opposite normals, so the z-fight probe ignores it). */
function dq(f: Frame, bat: GeoBatch, a: V3, b: V3, c: V3, d: V3, col: RGB, e: number): void {
  f.quad(bat, a, b, c, d, col, e);
  f.quad(bat, d, c, b, a, col, e);
}

/** Triangle drawn from both sides. */
function dt(f: Frame, bat: GeoBatch, a: V3, b: V3, c: V3, col: RGB, e: number): void {
  f.tri(bat, a, b, c, col, e);
  f.tri(bat, c, b, a, col, e);
}

/** A glowing diamond plate standing on its own (visible from both sides); muted paint when unpowered. */
function glowDiamondPlate(c: Ctx, u: number, ym: number, v: number, hw: number, hh: number, col: RGB): void {
  const bat = c.on ? c.e : c.s;
  dq(c.f, bat, [u, ym - hh, v], [u + hw, ym, v], [u, ym + hh, v], [u - hw, ym, v], c.on ? col : dayNeon(c, col), c.on ? 0.95 : 0);
}

/** Thin emissive bar between two points; muted metal when unpowered. */
function glowBar(c: Ctx, a: V3, b: V3, w0: number, w1: number, col: RGB, e = 0.85): void {
  if (c.on) skewBar(c.f, c.e, a, b, w0, w1, col, e);
  else skewBar(c.f, c.m, a, b, w0, w1, c.wc(P.steelDark));
}

/** Emissive offset the chunk shader reads as "night-only": the geometry fades out by day (see materials3d). */
const NIGHT_ONLY = 4;

/** A tapering beam of light: two crossed double-sided ribbons from `a` to `b`. Nothing when unpowered; gone by day. */
function lightBeam(c: Ctx, a: V3, b: V3, wa: number, wb: number, col: RGB, e = 0.9): void {
  if (!c.on) return;
  const { f } = c;
  dq(f, c.e, [a[0] - wa, a[1], a[2]], [a[0] + wa, a[1], a[2]], [b[0] + wb, b[1], b[2]], [b[0] - wb, b[1], b[2]], col, NIGHT_ONLY + e);
  dq(f, c.e, [a[0], a[1], a[2] - wa], [a[0], a[1], a[2] + wa], [b[0], b[1], b[2] + wb], [b[0], b[1], b[2] - wb], col, NIGHT_ONLY + e);
}

/** Sphere / balloon whose every cell is coloured by `colFn(i, j)`; `bat` decides glow vs painted. */
function bandedSphere(
  f: Frame, batOf: GeoBatch | ((i: number, j: number) => GeoBatch), u: number, yc: number, v: number, ru: number, ry: number, rv: number,
  seg: number, rings: number, colFn: (i: number, j: number) => RGB, e: number | ((i: number, j: number) => number)
): void {
  const pt = (i: number, j: number): V3 => {
    const a = (i / seg) * Math.PI * 2, p = -Math.PI / 2 + (j / rings) * Math.PI;
    return [u + Math.cos(a) * Math.cos(p) * ru, yc + Math.sin(p) * ry, v + Math.sin(a) * Math.cos(p) * rv];
  };
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const col = colFn(i, j);
      const em = typeof e === 'number' ? e : e(i, j);
      const bat = typeof batOf === 'function' ? batOf(i, j) : batOf;
      if (j === 0) f.tri(bat, pt(i, 0), pt(i, 1), pt(i + 1, 1), col, em);
      else if (j === rings - 1) f.tri(bat, pt(i, j), pt(i, j + 1), pt(i + 1, j), col, em);
      else f.quad(bat, pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j), col, em);
    }
  }
}

/** Cheap palm: tapering trunk and six drooping double-sided fronds. Near-only, with a cone-crown stand-in far away. */
function palm(c: Ctx, u: number, v: number, h: number, k: number, y = Y0): void {
  const { f } = c;
  const trunk = c.wc(rgb('#7a5c3e'));
  const leaf = c.wc(PALM_LEAF[Math.min(PALM_LEAF.length - 1, Math.floor(c.rnd(k) * PALM_LEAF.length))]);
  detail(f, () => {
    f.cyl(c.s, u, y, v, 0.014, h, trunk, 5, 0.009);
    const top = y + h, rot = c.rnd(k + 1) * Math.PI * 2;
    for (let i = 0; i < 6; i++) {
      const a = rot + (i / 6) * Math.PI * 2, du = Math.cos(a), dv = Math.sin(a);
      const L = 0.115 + 0.03 * c.rnd(k + 2 + i);
      const pu = -dv * 0.024, pv = du * 0.024;
      const crown: V3 = [u, top, v];
      const tip: V3 = [u + du * L, top - 0.05, v + dv * L];
      const mu = u + du * L * 0.5, mv = v + dv * L * 0.5;
      const l1: V3 = [mu + pu, top + 0.012, mv + pv];
      const l2: V3 = [mu - pu, top + 0.012, mv - pv];
      const fc = shade(leaf, 0.92 + 0.16 * c.rnd(k + 9 + i));
      dt(f, c.s, crown, l1, tip, fc, 0);
      dt(f, c.s, crown, tip, l2, fc, 0);
    }
  });
  farOnly(f, () => f.cyl(c.s, u, y + h * 0.55, v, 0.05, h * 0.5, leaf, 5, 0.012));
}

/** A row of palms along v = `v`, skipping any (centre, halfWidth) gap in `skip`. */
function palmRow(c: Ctx, u0: number, u1: number, v: number, n: number, skip: Array<[number, number]>, k: number): void {
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? (u0 + u1) / 2 : u0 + ((u1 - u0) * i) / (n - 1);
    if (skip.some(([cu, hw]) => Math.abs(u - cu) < hw)) continue;
    palm(c, u, v, 0.2 + 0.07 * c.rnd(k + i * 3), k + i * 11);
  }
}

/** Dark paving for the whole resort lot. */
function resortPad(c: Ctx): void {
  const { f, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(shade(P.paving, 0.88)));
}

/**
 * Giant Vegas marquee pylon: two posts, a tall dark board with rows of neon lettering on both faces, a chaser-bulb
 * border down both edges, a starburst crown and a far-away glow outline.
 */
function marqueePylon(c: Ctx, u: number, v: number, h: number, colA: RGB, colB: RGB, k: number): void {
  const { f, s, m, wc } = c;
  const w = 0.34, th = 0.025, py = Y0 + 0.3;
  for (const side of [-1, 1]) f.box(m, u + side * (w / 2 - 0.035), Y0, v, 0.02, py - Y0, 0.02, P.steelDark);
  f.rbox(s, u - w / 2, v - th, u + w / 2, v + th, py, h, wc(SIGN_BOARD), { top: wc(P.gold) });
  const rows = Math.max(2, Math.floor(h / 0.2));
  const rowH = (h - 0.1) / rows;
  for (let r = 0; r < rows; r++) {
    const col = r % 2 === 0 ? colA : colB;
    const yb = py + 0.05 + r * rowH;
    for (let i = 0; i < 5; i++) {
      const lh = rowH * (0.42 + 0.36 * c.rnd(k + r * 5 + i));
      const lu = u - w / 2 + 0.05 + ((w - 0.1) * (i + 0.5)) / 5;
      for (const side of [-1, 1]) glowBox(c, lu, yb + (rowH * 0.7 - lh) / 2 + 0.01, v + side * (th + 0.0045), ((w - 0.1) / 5) * 0.58, lh, 0.007, col);
    }
    if (r > 0) for (const side of [-1, 1]) glowBox(c, u, yb - rowH * 0.12, v + side * (th + 0.0035), w - 0.08, 0.007, 0.005, NEON.warmWhite, 0.9, P.white);
  }
  // starburst crown standing on the board
  const cy = py + h + 0.12;
  glowDiamondPlate(c, u, cy, v, 0.1, 0.13, colA);
  glowDiamondPlate(c, u - 0.14, cy - 0.04, v, 0.045, 0.07, colB);
  glowDiamondPlate(c, u + 0.14, cy - 0.04, v, 0.045, 0.07, colB);
  glowBox(c, u, py + h + 0.002, v, 0.026, 0.026, 0.026, GOLD_HOT, 1, P.gold);
  // chaser bulbs on the front edges and top
  detail(f, () => {
    const n = Math.max(4, Math.floor((h - 0.06) / 0.07));
    for (let i = 0; i < n; i++) {
      const by = py + 0.02 + ((h - 0.06) * i) / Math.max(1, n - 1);
      const col = i % 3 === 0 ? colA : NEON.warmWhite;
      for (const side of [-1, 1]) glowBox(c, u + side * (w / 2 - 0.012), by, v + th + 0.007, 0.011, 0.011, 0.011, col, 0.98, P.white);
    }
    bulbRowU(c, u - w / 2 + 0.03, u + w / 2 - 0.03, v + th + 0.007, py + h - 0.014, 6, 0.011, NEON.warmWhite);
    bulbRowU(c, u - w / 2 + 0.03, u + w / 2 - 0.03, v + th + 0.007, py + 0.012, 6, 0.011, NEON.warmWhite);
  });
  farOnly(f, () => {
    for (const side of [-1, 1]) glowBox(c, u + side * (w / 2 - 0.012), py, v + th + 0.004, 0.014, h, 0.008, NEON.warmWhite, 0.98, P.white);
    glowBox(c, u, py + h * 0.5, v + th + 0.004, w * 0.55, h * 0.45, 0.008, colA, 0.95);
  });
}

/** Porte-cochere: gold canopy on four white columns, glow lip with a bulb row, lit under-edge, valet cars below. */
function porteCochere(c: Ctx, u: number, v0: number, v1: number, w: number, accent: RGB, k: number): void {
  const { f, s, wc } = c;
  const cy = Y0 + 0.15;
  const gold = wc(P.gold);
  f.rbox(s, u - w / 2, v0, u + w / 2, v1, cy, 0.016, gold, { top: wc(shade(P.gold, 0.85)) });
  for (const su of [-1, 1]) for (const sv of [v0 + 0.04, v1 - 0.04]) f.cyl(s, u + su * (w / 2 - 0.035), Y0, sv, 0.014, cy - Y0, wc(P.white), 8);
  glowRbox(c, u - w / 2, v1, u + w / 2, v1 + 0.007, cy, 0.016, accent);
  detail(f, () => {
    bulbRowU(c, u - w / 2 + 0.03, u + w / 2 - 0.03, v1 + 0.0035, cy + 0.0165, 9, 0.009, NEON.warmWhite);
    // valet cars waiting under the canopy
    const vm = (v0 + v1) / 2;
    const cols = P.cars;
    car(f, u - w * 0.22, vm, false, pick(cols, c.rnd(k)), Y0);
    car(f, u + w * 0.22, vm + 0.02, false, pick(cols, c.rnd(k + 1)), Y0);
    car(f, u, v0 - 0.06, false, pick(cols, c.rnd(k + 2)), Y0);
  });
}

/** Two or more searchlights: a dark housing with a lens, and a long beam tilted toward the lot centre. */
function searchlights(c: Ctx, bases: Array<[number, number]>, k: number, y = Y0): void {
  const { f, m, hu, hv } = c;
  for (let i = 0; i < bases.length; i++) {
    const [u, v] = bases[i];
    f.cyl(m, u, y, v, 0.026, 0.03, P.steelDark, 6);
    glowCyl(c, u, y + 0.03, v, 0.019, 0.008, NEON.warmWhite, 6, P.white);
    const len = 1.5 + 0.7 * c.rnd(k + i);
    const du = -Math.sign(u || 1) * (0.25 + 0.35 * c.rnd(k + 5 + i));
    const dv = -Math.sign(v || 1) * (0.1 + 0.3 * c.rnd(k + 9 + i));
    const tu = Math.max(-hu + 0.06, Math.min(hu - 0.06, u + du));
    const tv = Math.max(-hv + 0.06, Math.min(hv - 0.06, v + dv));
    lightBeam(c, [u, y + 0.04, v], [tu, y + len, tv], 0.012, 0.04, BEAM_WHITE, 0.92);
  }
}

/** Tall sky beam (white-cyan) straight up from a point: crossed ribbons, a dark mast when unpowered. */
function skyBeam(c: Ctx, u: number, y: number, v: number, h: number): void {
  if (c.on) lightBeam(c, [u, y, v], [u, y + h, v], 0.016, 0.026, BEAM_WHITE, 0.95);
  else c.f.cyl(c.m, u, y, v, 0.008, 0.22, c.wc(P.steelDark), 5, 0.004);
}

interface Frontage {
  pcU: number;
  pcV0: number;
  pcV1: number;
  pcW: number;
  /** Kit fountains as [u, v, radius]. */
  fountains: Array<[number, number, number]>;
  pylonU: number;
  pylonV: number;
  pylonH: number;
  colA: RGB;
  colB: RGB;
  /** Local v where the driveway stops at the back. */
  driveTo: number;
  lights: Array<[number, number]>;
  /** Extra palm-row gaps (centre u, half-width). */
  palmSkip?: Array<[number, number]>;
}

/** Everything every resort shares at the street edge: driveway, porte-cochere, fountains, pylon, palm row, searchlights. */
function resortFrontage(c: Ctx, o: Frontage): void {
  const { f, s, hv, wc } = c;
  f.rbox(s, o.pcU - o.pcW * 0.42, o.driveTo, o.pcU + o.pcW * 0.42, hv - 0.02, 0.008, 0.003, wc(P.asphalt));
  porteCochere(c, o.pcU, o.pcV0, o.pcV1, o.pcW, o.colB, 480);
  for (const [fu, fv, fr] of o.fountains) fountain(f, fu, fv, fr, Y0, c.on);
  marqueePylon(c, o.pylonU, o.pylonV, o.pylonH, o.colA, o.colB, 490);
  palmRow(c, -1.3, 1.3, 1.3, 9, [[o.pcU, o.pcW / 2 + 0.12], [o.pylonU, 0.3], ...(o.palmSkip ?? [])], 500);
  searchlights(c, o.lights, 520);
}

/** Gold neon crown strips drawn on a curved or straight run of wall points (outer face normals from a centre). */
function arcStrips(c: Ctx, pts: UV[], centre: UV, y0: number, y1: number, col: RGB, off: number): void {
  const bat = c.on ? c.e : c.s;
  const colour = c.on ? col : dayNeon(c, col);
  const e = c.on ? 0.92 : 0;
  const out = pts.map(([pu, pv]): UV => {
    const du = pu - centre[0], dv = pv - centre[1], d = Math.hypot(du, dv) || 1;
    return [pu + (du / d) * off, pv + (dv / d) * off];
  });
  for (let i = 0; i < out.length - 1; i++) {
    c.f.quad(bat, [out[i][0], y0, out[i][1]], [out[i + 1][0], y0, out[i + 1][1]], [out[i + 1][0], y1, out[i + 1][1]], [out[i][0], y1, out[i][1]], colour, e);
  }
}

/** Standing roof billboard (posts, dark board, neon lettering on both faces). */
function roofBoard(c: Ctx, u: number, v: number, y: number, w: number, h: number, colA: RGB, colB: RGB, k: number): void {
  const { f, s, m, wc } = c;
  for (const side of [-1, 1]) f.box(m, u + side * (w / 2 - 0.03), y, v, 0.016, 0.07, 0.016, P.steelDark);
  const by = y + 0.07;
  f.rbox(s, u - w / 2, v - 0.012, u + w / 2, v + 0.012, by, h, wc(SIGN_BOARD), { top: wc(P.gold) });
  const n = Math.max(4, Math.round(w / 0.07));
  for (let i = 0; i < n; i++) {
    const lh = h * (0.42 + 0.4 * c.rnd(k + i));
    const lu = u - w / 2 + 0.04 + ((w - 0.08) * (i + 0.5)) / n;
    for (const side of [-1, 1]) glowBox(c, lu, by + (h - lh) / 2, v + side * 0.0165, ((w - 0.08) / n) * 0.58, lh, 0.007, i % 2 === 0 ? colA : colB);
  }
}

/* --- Resort detailing helpers (c.rnd offsets 700-799 are reserved for them) ------------------------ */

/** Hotel-room window grid on one face of a rect: dark panes by day, warm panes by night (flicker band, lit only when powered). */
function roomWindows(c: Ctx, u0: number, v0: number, u1: number, v1: number, side: number, y0: number, floors: number, floorH: number, k: number, o: WinOpts = {}): void {
  windowRows(c.f, u0, v0, u1, v1, side, rowYs(y0, floors, floorH, 0.02), c.seed + k, { wFrac: 0.56, winH: floorH * 0.5, lit: litFor(c), ...o });
}

/** Local u of the bay boundaries `windowedBlock` leaves between its panes (every `bayW`), filtered by `want(k, n)`. */
function bayStops(u0: number, u1: number, bayW: number, want: (k: number, n: number) => boolean): number[] {
  const n = Math.max(1, Math.round((u1 - u0) / bayW));
  const out: number[] = [];
  for (let k = 0; k <= n; k++) if (want(k, n)) out.push(u0 + ((u1 - u0) * k) / n);
  return out;
}

/** Pilasters on the +v face of a block: a slim shaft standing 12 mm proud with a plinth and a capital. */
function pilasters(c: Ctx, us: number[], vWall: number, y0: number, y1: number, col: RGB, w = 0.02): void {
  const { f, s } = c;
  const light = shade(col, 1.06);
  for (const u of us) {
    f.rbox(s, u - w / 2, vWall - 0.002, u + w / 2, vWall + 0.012, y0 + 0.012, y1 - y0 - 0.024, col);
    f.rbox(s, u - w / 2 - 0.005, vWall - 0.002, u + w / 2 + 0.005, vWall + 0.016, y0, 0.012, light);
    f.rbox(s, u - w / 2 - 0.005, vWall - 0.002, u + w / 2 + 0.005, vWall + 0.016, y1 - 0.012, 0.012, light);
  }
}

/** Solid (never glowing) band on a polyline wall, pushed `off` outward from `centre`: spandrels, dark panes, ledges. */
function arcPanel(c: Ctx, pts: UV[], centre: UV, y0: number, y1: number, col: RGB, off: number, closed = false): void {
  const out = pts.map(([pu, pv]): UV => {
    const du = pu - centre[0], dv = pv - centre[1], d = Math.hypot(du, dv) || 1;
    return [pu + (du / d) * off, pv + (dv / d) * off];
  });
  const n = closed ? out.length : out.length - 1;
  for (let i = 0; i < n; i++) {
    const a = out[i], b = out[(i + 1) % out.length];
    c.f.quad(c.s, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col);
  }
}

/** Slim vertical fins (thin 4-sided posts) standing `off` outside a polyline wall: curtain-wall mullions. */
function arcFins(c: Ctx, pts: UV[], centre: UV, y0: number, h: number, col: RGB, off: number, r = 0.0065): void {
  for (const [pu, pv] of pts) {
    const du = pu - centre[0], dv = pv - centre[1], d = Math.hypot(du, dv) || 1;
    c.f.cyl(c.s, pu + (du / d) * off, y0, pv + (dv / d) * off, r, h, col, 4);
  }
}

/** Flagpole with a banner in vertical stripes (both faces) hanging toward +u from the pole top. */
function flag(c: Ctx, u: number, v: number, y: number, h: number, cols: RGB[]): void {
  const { f, m, wc } = c;
  f.cyl(m, u, y, v, 0.0045, h, P.steelDark, 5);
  f.box(m, u, y + h, v, 0.011, 0.011, 0.011, P.gold);
  const w = 0.13, fh = 0.075, top = y + h - 0.006, n = cols.length;
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const a = u + 0.005 + (w * i) / n, b = u + 0.005 + (w * (i + 1)) / n;
      dq(f, c.s, [a, top - fh, v], [b, top - fh, v], [b, top, v], [a, top, v], wc(cols[i]), 0);
    }
  });
}

/** Stone urn on a roofline or plinth: a foot and a flared belly (near-only). */
function urn(c: Ctx, u: number, v: number, y: number, k = 1): void {
  const { f, s, wc } = c;
  const stone = wc(P.limestone[2]);
  detail(f, () => {
    f.cyl(s, u, y, v, 0.011 * k, 0.012 * k, stone, 6, 0.008 * k);
    f.cyl(s, u, y + 0.012 * k, v, 0.008 * k, 0.03 * k, stone, 6, 0.018 * k, shade(stone, 0.8));
  });
}

/** Bronze brazier on a stem with a flickering flame (flame is emissive only on a powered lot). */
function brazier(c: Ctx, u: number, v: number, y = Y0): void {
  const { f, s, wc } = c;
  const bronze = wc(rgb('#6a5236'));
  f.cyl(s, u, y, v, 0.015, 0.05, bronze, 6, 0.007);
  f.cyl(s, u, y + 0.05, v, 0.007, 0.018, bronze, 6, 0.026, shade(bronze, 0.6));
  glowCone(c, u, y + 0.068, v, 0.02, 0.05, 0.004, rgb('#ff9a2a'), 6, rgb('#6e4a30'));
}

/** Arc de Triomphe in miniature: two piers, an attic with a glowing frieze on both faces, a cornice and an eternal flame. */
function arcDeTriomphe(c: Ctx, cu: number, cv: number): void {
  const { f, s, wc } = c;
  const stone = wc(rgb('#e6dcc6')), dk = shade(stone, 0.86);
  const w = 0.42, d = 0.2, h = 0.34, pier = 0.1, openH = 0.21;
  for (const side of [-1, 1]) {
    const pc = cu + side * (w / 2 - pier / 2);
    f.rbox(s, pc - pier / 2, cv - d / 2, pc + pier / 2, cv + d / 2, Y0, openH, stone, { top: dk });
  }
  f.rbox(s, cu - w / 2, cv - d / 2, cu + w / 2, cv + d / 2, Y0 + openH, h - openH, stone, { top: dk });
  f.rbox(s, cu - w / 2 - 0.012, cv - d / 2 - 0.012, cu + w / 2 + 0.012, cv + d / 2 + 0.012, Y0 + h - 0.03, 0.034, wc(P.limestone[2]), { top: dk });
  // base plinths flush with the piers' foot
  for (const side of [-1, 1]) {
    const pc = cu + side * (w / 2 - pier / 2);
    f.rbox(s, pc - pier / 2 - 0.008, cv - d / 2 - 0.008, pc + pier / 2 + 0.008, cv + d / 2 + 0.008, Y0, 0.022, dk);
  }
  for (const side of [-1, 1]) {
    const vf = cv + side * (d / 2);
    glowRbox(c, cu - w / 2 + 0.035, Math.min(vf + side * 0.003, vf + side * 0.009), cu + w / 2 - 0.035, Math.max(vf + side * 0.003, vf + side * 0.009), Y0 + openH + 0.028, 0.022, NEON.amber);
    glowRbox(c, cu - w / 2 + 0.035, Math.min(vf + side * 0.003, vf + side * 0.009), cu + w / 2 - 0.035, Math.max(vf + side * 0.003, vf + side * 0.009), Y0 + openH + 0.07, 0.01, NEON.warmWhite, 0.9, P.white);
  }
  glowBox(c, cu, Y0 + openH - 0.012, cv, w - 2 * pier - 0.02, 0.012, 0.012, NEON.amber);
  brazier(c, cu, cv);
}

/** Luxor's stepped hotel towers: five setback tiers of bronze glass with lit room bands and a gold cap (22-storey East / West towers). */
function luxorTower(c: Ctx, u: number, v: number, k: number): void {
  const { f, g, wc } = c;
  const tierH = 0.21;
  let y = Y0;
  for (let i = 0; i < 5; i++) {
    const half = 0.22 - i * 0.032;
    f.rbox(g, u - half, v - half, u + half, v + half, y, tierH, wc(shade(rgb('#6d5a3a'), 0.94 + 0.03 * i)), { top: wc(rgb('#cdb784')) });
    const by = y + tierH * 0.4;
    const lit = c.on && c.rnd(k + i) <= c.lit * 0.9 + 0.1;
    for (const sd of [-1, 1]) {
      if (lit) {
        glowBox(c, u, by, v + sd * (half + 0.005), half * 1.7, tierH * 0.34, 0.006, NEON.warmWhite, 0.93, P.white);
        glowBox(c, u + sd * (half + 0.005), by, v, 0.006, tierH * 0.34, half * 1.7, NEON.warmWhite, 0.93, P.white);
      } else {
        f.box(c.s, u, by, v + sd * (half + 0.005), half * 1.7, tierH * 0.34, 0.006, wc(rgb('#27323f')));
        f.box(c.s, u + sd * (half + 0.005), by, v, 0.006, tierH * 0.34, half * 1.7, wc(rgb('#27323f')));
      }
    }
    y += tierH;
  }
  if (c.on) pyr(f, c.e, u, v, y, 0.06, 0.07, GOLD_HOT, 0.95);
  else pyr(f, c.m, u, v, y, 0.06, 0.07, wc(P.gold));
}

/* --- 1. Pyramid: Luxor ------------------------------------------------------------------------ */
function casinoPyramid(c: Ctx): void {
  const { f, s, g, m, wc } = c;
  const cu = 0, cv = -0.52, R = 0.9, tiers = 11, tH = 0.105;
  let y = Y0;
  for (let i = 0; i < tiers; i++) {
    const h = R * (1 - i * 0.082);
    const col = wc(shade(GLASS_BLACK, 0.9 + 0.05 * i));
    f.rbox(g, cu - h, cv - h, cu + h, cv + h, y, tH, col, { top: wc(rgb('#262833')) });
    const band = i % 4 === 3 ? NEON.amber : NEON.cyan;
    const by = y + tH * 0.5;
    glowRbox(c, cu - h + 0.03, cv + h + 0.002, cu + h - 0.03, cv + h + 0.009, by, 0.012, band);
    glowRbox(c, cu - h + 0.03, cv - h - 0.009, cu + h - 0.03, cv - h - 0.002, by, 0.012, band);
    glowRbox(c, cu + h + 0.002, cv - h + 0.03, cu + h + 0.009, cv + h - 0.03, by, 0.012, band);
    glowRbox(c, cu - h - 0.009, cv - h + 0.03, cu - h - 0.002, cv + h - 0.03, by, 0.012, band);
    // hotel-room panes in the lower half of each glass step (the neon band keeps the upper half) ...
    if (i < 9) {
      const bays = Math.max(3, Math.round((2 * h) / 0.2));
      for (let side = 0; side < 4; side++) {
        roomWindows(c, cu - h, cv - h, cu + h, cv + h, side, y + 0.012, 1, tH, 700 + i * 4 + side, { bays, wFrac: 0.5, winH: 0.03 });
      }
    }
    // ... and a glowing "inclinator" lamp on every step corner, climbing the four edges to the apex
    detail(c.f, () => {
      for (const su of [-1, 1]) for (const sv of [-1, 1]) glowBox(c, cu + su * h, y, cv + sv * h, 0.02, tH, 0.02, i % 2 === 0 ? NEON.cyan : NEON.warmWhite, 0.96, P.white);
    });
    y += tH;
  }
  const apex = y;
  const capHalf = R * (1 - tiers * 0.082) + 0.02;
  if (c.on) pyr(f, c.e, cu, cv, apex, Math.max(0.05, capHalf), 0.1, GOLD_HOT, 0.95);
  else pyr(f, m, cu, cv, apex, Math.max(0.05, capHalf), 0.1, wc(P.gold));
  skyBeam(c, cu, apex + 0.1, cv, 1.5);
  // the two stepped hotel towers that flank the pyramid in the real resort
  luxorTower(c, -1.2, -1.12, 540);
  luxorTower(c, 1.2, -1.12, 560);
  // glowing entrance portal at the foot of the pyramid
  glowRbox(c, cu - 0.14, cv + R + 0.004, cu + 0.14, cv + R + 0.016, Y0, 0.075, NEON.amber);
  // Egyptian gateway: two tapering pylons with glowing glyph marks, a gold lintel and winged-sun medallion, braziers
  {
    const pv = cv + R + 0.07, sandDk2 = wc(shade(SAND, 0.9));
    for (const side of [-1, 1]) {
      skewBar(f, s, [side * 0.27, Y0, pv], [side * 0.27, Y0 + 0.3, pv], 0.12, 0.085, wc(SAND));
      f.rbox(s, side * 0.27 - 0.05, pv - 0.05, side * 0.27 + 0.05, pv + 0.05, Y0 + 0.3, 0.018, sandDk2, { top: wc(P.gold) });
      for (let g2 = 0; g2 < 3; g2++) {
        const gy = Y0 + 0.07 + g2 * 0.07, half = 0.06 - ((gy - Y0) / 0.3) * 0.0175;
        glowBox(c, side * 0.27, gy, pv + half, 0.034 - g2 * 0.004, 0.026, 0.01, g2 % 2 === 0 ? NEON.amber : NEON.cyan);
      }
    }
    f.rbox(s, -0.205, pv - 0.05, 0.205, pv + 0.05, Y0 + 0.09, 0.03, wc(P.gold), { top: wc(shade(P.gold, 0.85)) });
    glowDiamondPlate(c, 0, Y0 + 0.105, pv + 0.058, 0.04, 0.026, NEON.amber);
    brazier(c, -0.12, cv + R + 0.22);
    brazier(c, 0.12, cv + R + 0.22);
  }

  // Sphinx, facing the street
  const sand = wc(SAND), sandDk = wc(shade(SAND, 0.86));
  const su = -0.5, sv0 = 0.52;
  f.rbox(s, su - 0.11, sv0, su + 0.11, sv0 + 0.3, Y0, 0.1, sand, { top: sandDk });
  f.rbox(s, su - 0.05, sv0 + 0.24, su + 0.05, sv0 + 0.33, Y0 + 0.1, 0.1, sand, { top: sandDk });
  f.rbox(s, su - 0.075, sv0 + 0.235, su + 0.075, sv0 + 0.335, Y0 + 0.15, 0.045, wc(rgb('#2f5fa8')), { top: sandDk });
  f.rbox(s, su - 0.09, sv0 + 0.3, su - 0.05, sv0 + 0.44, Y0, 0.03, sand, { top: sandDk });
  f.rbox(s, su + 0.05, sv0 + 0.3, su + 0.09, sv0 + 0.44, Y0, 0.03, sand, { top: sandDk });
  // Obelisk with a glowing cap
  const ou = -1.1, ov = 0.75;
  f.rbox(s, ou - 0.07, ov - 0.07, ou + 0.07, ov + 0.07, Y0, 0.03, sandDk);
  skewBar(f, s, [ou, Y0 + 0.03, ov], [ou, Y0 + 0.55, ov], 0.075, 0.045, sand);
  if (c.on) pyr(f, c.e, ou, ov, Y0 + 0.55, 0.0225, 0.05, NEON.amber, 0.95);
  else pyr(f, m, ou, ov, Y0 + 0.55, 0.0225, 0.05, wc(P.gold));
  glowBox(c, ou, Y0 + 0.4, ov - 0.0235, 0.03, 0.04, 0.004, NEON.cyan, 0.9);

  resortFrontage(c, {
    pcU: 0.52, pcV0: 0.84, pcV1: 1.2, pcW: 0.56, fountains: [[1.1, 0.5, 0.12]],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.8, colA: NEON.cyan, colB: NEON.amber, driveTo: cv + R + 0.02,
    lights: [[-1.4, 0.35], [1.4, 0.1]],
  });
}

/* --- 2. Fountain tower: Bellagio -------------------------------------------------------------- */
function casinoFountainTower(c: Ctx): void {
  const { f, s, g, m, wc, lot } = c;
  const gold = wc(P.gold);
  const villa = wc(tintCol(lot, rgb('#ead7b4'), 466));
  // Italian-villa podium with terracotta end pavilions
  const podTop = windowedBlock(
    f, -1.2, -1.0, 1.2, -0.15, Y0, 3,
    {
      wall: villa, trim: gold, roof: wc(P.flatRoof[1]), bayW: 0.17, wFrac: 0.58, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  for (const su of [-1, 1]) f.hip(s, su * 0.85, podTop, -0.575, 0.5, 0.7, 0.1, wc(P.terracotta));
  // villa detailing: pilasters between the arcade bays, urns on the cornice, a terrace balustrade and lakeside lamps
  pilasters(c, bayStops(-1.2, 1.2, 0.17, (k) => k % 2 === 0), -0.15, Y0 + 0.03, podTop - 0.045, wc(rgb('#f4ead2')));
  for (let i = 0; i < 9; i++) urn(c, -1.15 + i * 0.2875, -0.17, podTop, 1.1);
  detail(f, () => {
    const rail = wc(rgb('#efe6d2'));
    f.rbox(s, -1.2, 0.035, 0.68, 0.055, Y0 + 0.045, 0.012, rail);
    f.rbox(s, -1.2, 0.035, 0.68, 0.055, Y0, 0.012, rail);
    for (let i = 0; i <= 12; i++) f.cyl(s, -1.2 + (1.88 * i) / 12, Y0 + 0.012, 0.045, 0.008, 0.033, rail, 6, 0.006);
    for (let i = 0; i < 6; i++) lampPost(f, -1.3 + i * 0.34, 1.14, Y0, 0.12, c.on);
  });
  // curved glass tower rising behind it
  const centre: UV = [0, -2.75];
  const arc = (r: number, n: number): UV[] => {
    const out: UV[] = [];
    for (let i = 0; i <= n; i++) {
      const a = Math.PI / 2 + (0.6 - (1.2 * i) / n);
      out.push([centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r]);
    }
    return out;
  };
  const outer = arc(1.9, 8), inner = arc(1.62, 8);
  const floors = lot.level >= 3 ? 15 : 13;
  const fh = FLOOR_H * 0.98;
  const towerTop = Y0 + floors * fh;
  ringPrism(f, g, outer, inner, Y0, towerTop - Y0, wc(rgb('#bfa882')), wc(rgb('#d8c9a8')));
  // every floor gets a ribbon window: warm and glowing when its floor is lit, a dark pane otherwise
  for (let fl = 1; fl < floors; fl++) {
    if (c.on && c.rnd(60 + fl) <= c.lit * 0.9 + 0.1) arcStrips(c, outer, centre, Y0 + fl * fh + 0.02, Y0 + fl * fh + fh * 0.55, NEON.warmWhite, 0.004);
    else arcPanel(c, outer, centre, Y0 + fl * fh + 0.02, Y0 + fl * fh + fh * 0.5, c.wc(rgb('#27394a')), 0.004);
  }
  arcStrips(c, outer, centre, towerTop - 0.05, towerTop - 0.02, GOLD_HOT, 0.004);
  arcStrips(c, outer, centre, Y0 + 0.01, Y0 + 0.03, GOLD_HOT, 0.004);
  // curtain-wall detailing: white mullion fins, a pale spandrel ledge every third floor, rooftop plant
  detail(f, () => {
    arcFins(c, outer, centre, Y0 + 0.03, towerTop - Y0 - 0.09, c.wc(rgb('#d4dbe0')), 0.007);
    for (let fl = 3; fl < floors; fl += 3) arcPanel(c, outer, centre, Y0 + fl * fh - 0.008, Y0 + fl * fh + 0.004, c.wc(rgb('#c9d1d6')), 0.011);
    for (const [pu, pv] of [[-1.0, -1.3], [-0.5, -1.06], [0.5, -1.06], [1.0, -1.3]] as UV[]) hvac(f, pu, pv, towerTop, 0.09, 0.07, 0.03);
  });
  roofBoard(c, 0, -0.99, towerTop, 0.7, 0.1, NEON.amber, NEON.warmWhite, 40);

  // great lake with coping and choreographed jets
  const lu0 = -1.38, lu1 = 0.62, lv0 = 0.12, lv1 = 1.08, cp = 0.05;
  const stone = wc(P.limestone[2]);
  f.rbox(s, lu0, lv0, lu1, lv0 + cp, Y0, 0.02, stone);
  f.rbox(s, lu0, lv1 - cp, lu1, lv1, Y0, 0.02, stone);
  f.rbox(s, lu0, lv0 + cp, lu0 + cp, lv1 - cp, Y0, 0.02, stone);
  f.rbox(s, lu1 - cp, lv0 + cp, lu1, lv1 - cp, Y0, 0.02, stone);
  f.flat(g, lu0 + cp, lv0 + cp, lu1 - cp, lv1 - cp, Y0 + 0.0125, wc(P.water));
  if (c.on) {
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 9; i++) {
        const ju = lu0 + 0.2 + ((lu1 - lu0 - 0.4) * i) / 8;
        const jh = 0.07 + 0.11 * (0.5 + 0.5 * Math.sin(i * 0.9 + row * 1.7));
        f.box(c.e, ju, Y0 + 0.0125, 0.42 + row * 0.36, 0.012, jh, 0.012, JET_WHITE, { e: 0.9 });
      }
    }
  }
  for (let i = 0; i < 6; i++) f.cyl(s, lu0 + 0.2 + ((lu1 - lu0 - 0.4) * i) / 5, Y0 + 0.02, lv1 - 0.025, 0.012, 0.05, stone, 6);

  // the Conservatory & Botanical Gardens: a glass pavilion with a pitched roof and a bed of flowers, beside the entrance
  {
    const cu0 = 0.78, cu1 = 1.3, cv0 = -0.08, cv1 = 0.4;
    f.rbox(s, cu0, cv0, cu1, cv1, Y0, 0.02, wc(rgb('#efe6d2')));
    f.rbox(g, cu0 + 0.02, cv0 + 0.02, cu1 - 0.02, cv1 - 0.02, Y0 + 0.02, 0.15, wc(rgb('#a9c9c4')), { top: wc(rgb('#c8e0dc')) });
    f.gable(g, (cu0 + cu1) / 2, Y0 + 0.17, (cv0 + cv1) / 2, cu1 - cu0 - 0.02, cv1 - cv0 - 0.02, 0.09, wc(rgb('#bcd8d2')), true, 0);
    const flowers: RGB[] = [NEON.magenta, NEON.amber, NEON.red, NEON.violet];
    for (let i = 0; i < 8; i++) {
      const fu = cu0 + 0.06 + ((cu1 - cu0 - 0.12) * i) / 7;
      glowBox(c, fu, Y0 + 0.022, cv1 - 0.014, 0.03, 0.02, 0.012, flowers[i % 4], 0.85, rgb('#b8667a'));
    }
    glowBox(c, (cu0 + cu1) / 2, Y0 + 0.265, (cv0 + cv1) / 2, cu1 - cu0 - 0.06, 0.006, 0.006, GOLD_HOT, 0.9, P.gold);
  }
  resortFrontage(c, {
    pcU: 1.0, pcV0: 0.64, pcV1: 1.0, pcW: 0.56, fountains: [],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.85, colA: NEON.amber, colB: NEON.warmWhite, driveTo: -0.12,
    lights: [[-1.4, 1.38], [1.4, 0.3]], palmSkip: [],
  });
  void m;
}

/* --- 3. Paris: half-scale Eiffel Tower and balloon ---------------------------------------------- */
function eiffel(c: Ctx, cu: number, cv: number): void {
  const { f, m, s } = c;
  const iron = c.wc(rgb('#6b5a4a'));
  const lv = [
    { y: 0, h: 0.4, w: 0.06 },
    { y: 0.22, h: 0.29, w: 0.045 },
    { y: 0.58, h: 0.16, w: 0.03 },
    { y: 0.88, h: 0.07, w: 0.02 },
  ];
  const top = { y: 1.16, h: 0.02, w: 0.012 };
  const all = [...lv, top];
  for (let i = 0; i < all.length - 1; i++) {
    const a = all[i], b = all[i + 1];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        glowBar(c, [cu + sx * a.h, Y0 + a.y, cv + sz * a.h], [cu + sx * b.h, Y0 + b.y, cv + sz * b.h], a.w, b.w, NEON.amber, 0.92);
      }
    }
  }
  // platforms with a glowing edge
  for (let i = 1; i <= 3; i++) {
    const l = lv[i], half = l.h + 0.03 - i * 0.004;
    f.rbox(m, cu - half, cv - half, cu + half, cv + half, Y0 + l.y, 0.016, iron, { top: shade(iron, 1.15) });
    const ey = Y0 + l.y + 0.016;
    glowBox(c, cu, ey, cv + half - 0.006, half * 2 - 0.01, 0.005, 0.006, NEON.amber, 0.9, P.gold);
    glowBox(c, cu, ey, cv - half + 0.006, half * 2 - 0.01, 0.005, 0.006, NEON.amber, 0.9, P.gold);
    glowBox(c, cu + half - 0.006, ey, cv, 0.006, 0.005, half * 2 - 0.03, NEON.amber, 0.9, P.gold);
    glowBox(c, cu - half + 0.006, ey, cv, 0.006, 0.005, half * 2 - 0.03, NEON.amber, 0.9, P.gold);
  }
  // base arches between the legs and lattice cross-braces
  const hb = lv[0].h;
  const hA = 0.31;
  const archY = Y0 + 0.13;
  f.rbox(m, cu - hA, cv + hb * 0.78 - 0.01, cu + hA, cv + hb * 0.78 + 0.01, archY, 0.02, iron);
  f.rbox(m, cu - hA, cv - hb * 0.78 - 0.01, cu + hA, cv - hb * 0.78 + 0.01, archY, 0.02, iron);
  f.rbox(m, cu + hb * 0.78 - 0.01, cv - hA, cu + hb * 0.78 + 0.01, cv + hA, archY, 0.02, iron);
  f.rbox(m, cu - hb * 0.78 - 0.01, cv - hA, cu - hb * 0.78 + 0.01, cv + hA, archY, 0.02, iron);
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const a = all[i], b = all[i + 1];
      for (const sgn of [-1, 1]) {
        // faces facing +/-v: diagonals across u
        glowBar(c, [cu - a.h * 0.96, Y0 + a.y + 0.01, cv + sgn * a.h], [cu + b.h * 0.96, Y0 + b.y - 0.01, cv + sgn * b.h], 0.008, 0.008, NEON.amber, 0.92);
        glowBar(c, [cu + a.h * 0.96, Y0 + a.y + 0.01, cv + sgn * a.h], [cu - b.h * 0.96, Y0 + b.y - 0.01, cv + sgn * b.h], 0.008, 0.008, NEON.amber, 0.92);
        // faces facing +/-u: diagonals across v
        glowBar(c, [cu + sgn * a.h, Y0 + a.y + 0.01, cv - a.h * 0.96], [cu + sgn * b.h, Y0 + b.y - 0.01, cv + b.h * 0.96], 0.008, 0.008, NEON.amber, 0.92);
        glowBar(c, [cu + sgn * a.h, Y0 + a.y + 0.01, cv + a.h * 0.96], [cu + sgn * b.h, Y0 + b.y - 0.01, cv - b.h * 0.96], 0.008, 0.008, NEON.amber, 0.92);
      }
    }
  });
  f.cyl(m, cu, Y0 + top.y, cv, 0.01, 0.2, iron, 5, 0.003);
  glowBox(c, cu, Y0 + top.y + 0.2, cv, 0.016, 0.016, 0.016, NEON.red, 1, rgb('#9a3a30'));
  void s;
}

function casinoParis(c: Ctx): void {
  const { f, s, m, wc, lot } = c;
  const stone = wc(tintCol(lot, rgb('#e8dcc4'), 466));
  const u0 = -1.25, u1 = 1.25, v0 = -1.4, v1 = -0.5;
  const roofY = windowedBlock(
    f, u0, v0, u1, v1, Y0, 6,
    {
      wall: stone, trim: wc(P.limestone[2]), roof: wc(P.slate), bayW: 0.14, wFrac: 0.56, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  const mansTop = mansard(f, u0, v0, u1, v1, roofY, 0.09, wc(P.slate), litFor(c), c.seed + 3);
  const bandY = roofY - 0.09;
  const third = (u1 - u0 - 0.1) / 3;
  const tri3: RGB[] = [NEON.blue, rgb('#f4f7ff'), NEON.red];
  for (let i = 0; i < 3; i++) glowRbox(c, u0 + 0.05 + third * i, v1 + 0.014, u0 + 0.05 + third * (i + 1), v1 + 0.024, bandY, 0.02, tri3[i], 0.95, i === 1 ? P.white : undefined);
  frontSign(c, 0, v1, Y0 + FLOOR_H * 2.15, 0.9, 0.11, NEON.amber, 6, 30);
  glowRbox(c, -0.17, v1 + 0.014, 0.17, v1 + 0.022, Y0, 0.09, NEON.amber);
  f.rbox(s, -0.2, v1, 0.2, v1 + 0.012, Y0, 0.1, wc(P.gold));
  void mansTop;
  // Haussmann detailing: pilasters between the window bays, wrought-iron balconies, chimney stacks, tricolour flags
  {
    const fh6 = FLOOR_H * 1.05;
    const cream = wc(rgb('#efe6d0'));
    const stops = bayStops(u0, u1, 0.14, (k) => k % 3 === 0);
    pilasters(c, stops.filter((u) => Math.abs(u) >= 0.5), v1, Y0 + 0.04, roofY - 0.05, cream);
    pilasters(c, stops.filter((u) => Math.abs(u) < 0.5), v1, Y0 + FLOOR_H * 2.15 + 0.12, roofY - 0.05, cream);
    for (let i = 0; i + 1 < stops.length; i++) {
      const a = stops[i] + 0.03, b = stops[i + 1] - 0.03, mid = (a + b) / 2;
      if (Math.abs(mid) >= 0.5) balconyRow(f, a, b, v1, Y0 + 2 * fh6 + 0.012, 0.04, wc(P.limestone[2]), P.steelDark, true);
      balconyRow(f, a, b, v1, Y0 + 4 * fh6 + 0.012, 0.04, wc(P.limestone[2]), P.steelDark, true);
    }
    for (const cu2 of [-0.9, -0.3, 0.3]) f.rbox(s, cu2 - 0.035, -1.0, cu2 + 0.035, -0.96, mansTop, 0.07, wc(P.bricks[0]), { top: wc(P.slate) });
    for (const su of [-1, 1]) flag(c, su * 1.18, -0.92, mansTop, 0.24, [rgb('#3f5fae'), rgb('#f4f7ff'), rgb('#c0392b')]);
  }
  arcDeTriomphe(c, 0.98, 0.12);
  for (const [lu, lv] of [[-0.5, 1.12], [0.5, 1.12], [-1.05, 0.9], [1.05, 0.9]]) lampPost(f, lu, lv, Y0, 0.12, c.on);

  // the half-scale Eiffel Tower stands astride the casino: its back legs pass down through the roof, as in the real resort
  eiffel(c, 0, -0.55);
  // the 34-storey hotel tower, with a clock face under its mansard
  {
    const tt = windowedBlock(
      f, 0.52, -1.36, 1.1, -0.96, mansTop, 8,
      {
        wall: stone, trim: wc(P.limestone[2]), roof: wc(P.slate), bayW: 0.1, wFrac: 0.56, floorH: FLOOR_H * 1.05,
        shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
        lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
      },
      c.seed + 17
    );
    mansard(f, 0.52, -1.36, 1.1, -0.96, tt, 0.09, wc(P.slate), litFor(c), c.seed + 19);
    glowCyl(c, 0.81, tt - 0.2, -0.945, 0.05, 0.006, NEON.warmWhite, 12, rgb('#e8e0c8'));
  }

  // hot-air-balloon sign on a pole
  const bu = -1.0, bv = 0.55;
  f.cyl(m, bu, Y0, bv, 0.012, 0.5, P.steelDark, 6);
  const gore: RGB[] = [NEON.blue, rgb('#f4f7ff'), NEON.red];
  const dull: RGB[] = [rgb('#3f5fae'), rgb('#cfd2d8'), rgb('#a8403a')];
  const by = Y0 + 0.5 + 0.2;
  detail(f, () => {
    bandedSphere(f, c.on ? c.e : c.s, bu, by, bv, 0.17, 0.2, 0.17, 12, 8, (i) => (c.on ? gore[Math.floor(i / 4) % 3] : wc(dull[Math.floor(i / 4) % 3])), c.on ? 0.9 : 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) skewBar(f, m, [bu + sx * 0.03, Y0 + 0.5, bv + sz * 0.03], [bu + sx * 0.1, by - 0.12, bv + sz * 0.1], 0.004, 0.004, P.steelDark);
  });
  farOnly(f, () => bandedSphere(f, c.on ? c.e : c.s, bu, by, bv, 0.17, 0.2, 0.17, 6, 4, (i) => (c.on ? gore[Math.floor(i / 2) % 3] : wc(dull[Math.floor(i / 2) % 3])), c.on ? 0.9 : 0));
  f.box(c.s, bu, Y0 + 0.5, bv, 0.05, 0.03, 0.05, wc(P.wood));

  resortFrontage(c, {
    pcU: 0, pcV0: 1.0, pcV1: 1.32, pcW: 0.7, fountains: [[-0.72, 0.98, 0.12], [0.72, 0.98, 0.12]],
    pylonU: 1.17, pylonV: 1.2, pylonH: 0.85, colA: NEON.blue, colB: NEON.red, driveTo: v1 + 0.02,
    lights: [[-1.4, 0.05], [1.4, 0.05]], palmSkip: [[0, 0.15]],
  });
}

/* --- 4. Caesars: columned portico, gold statuary, cypress ------------------------------------- */
function statue(c: Ctx, u: number, v: number, k: number): void {
  const { f, s } = c;
  const gold = c.wc(P.gold), stone = c.wc(P.limestone[2]);
  f.rbox(s, u - 0.035, v - 0.035, u + 0.035, v + 0.035, Y0, 0.09, stone, { top: shade(stone, 0.9) });
  f.cyl(f.b.m, u, Y0 + 0.09, v, 0.016, 0.075, gold, 6, 0.011);
  f.cyl(f.b.m, u, Y0 + 0.165, v, 0.011, 0.02, gold, 6, 0.008);
  f.box(f.b.m, u + (c.rnd(k) < 0.5 ? 0.02 : -0.02), Y0 + 0.14, v, 0.008, 0.045, 0.008, gold);
}

function quadriga(c: Ctx, u: number, v: number, k: number): void {
  const { f, s } = c;
  const gold = c.wc(P.gold), stone = c.wc(P.limestone[2]);
  f.rbox(s, u - 0.1, v - 0.07, u + 0.1, v + 0.07, Y0, 0.1, stone, { top: shade(stone, 0.9) });
  detail(f, () => {
    const y = Y0 + 0.1;
    f.box(f.b.m, u, y, v - 0.04, 0.07, 0.04, 0.06, gold);
    f.cyl(f.b.m, u, y + 0.04, v - 0.04, 0.012, 0.045, gold, 5, 0.009);
    for (let i = 0; i < 4; i++) {
      const hu = u - 0.066 + i * 0.044;
      f.box(f.b.m, hu, y, v + 0.02, 0.018, 0.03, 0.06, gold);
      f.box(f.b.m, hu, y + 0.02, v + 0.055, 0.014, 0.036, 0.028, gold);
    }
    void k;
  });
  farOnly(f, () => f.box(f.b.m, u, Y0 + 0.1, v, 0.19, 0.06, 0.12, gold));
}

function casinoCaesars(c: Ctx): void {
  const { f, s, m, wc, lot } = c;
  const marble = wc(tintCol(lot, MARBLE, 466));
  const gold = wc(P.gold);
  const podTop = windowedBlock(
    f, -1.25, -1.4, 1.25, -0.45, Y0, 4,
    {
      wall: marble, trim: gold, roof: wc(P.flatRoof[1]), bayW: 0.15, wFrac: 0.54, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  const tw = windowedBlock(
    f, -0.45, -1.3, 0.45, -0.75, podTop, lot.level >= 3 ? 9 : 7,
    {
      wall: wc(shade(marble, 0.96)), trim: gold, roof: wc(P.flatRoof[0]), bayW: 0.11, wFrac: 0.6,
      shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed + 11
  );
  // a second, slimmer marble tower (the real resort has six) with a gilded crown
  {
    const tw2 = windowedBlock(
      f, -1.2, -1.3, -0.72, -0.92, podTop, lot.level >= 3 ? 6 : 5,
      {
        wall: wc(shade(marble, 0.93)), trim: gold, roof: wc(P.flatRoof[0]), bayW: 0.1, wFrac: 0.6,
        shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
        lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
      },
      c.seed + 23
    );
    glowRbox(c, -1.19, -0.925, -0.73, -0.917, tw2 - 0.05, 0.02, GOLD_HOT);
  }
  frontSign(c, 0, -0.75, tw - 0.22, 0.5, 0.1, GOLD_HOT, 6, 44);
  glowRbox(c, -0.43, -0.745, 0.43, -0.737, tw - 0.05, 0.02, c.n2);
  glowRbox(c, -1.2, -0.445, 1.2, -0.437, podTop - 0.05, 0.02, GOLD_HOT);
  // Roman detailing: end pilasters, roofline urns, hotel-tower balconies and a gilded dome with a glowing drum
  pilasters(c, bayStops(-1.25, 1.25, 0.15, (k, n) => k === 0 || k === 2 || k === n - 2 || k === n), -0.45, Y0 + 0.04, podTop - 0.045, wc(shade(MARBLE, 0.97)));
  for (const su of [-1, 1]) for (const uu of [0.98, 1.1, 1.22]) urn(c, su * uu, -0.48, podTop, 1.1);
  for (const su of [-1, 1]) urn(c, su * 0.38, -0.8, tw, 1.1);
  for (let fl = 1; fl < (lot.level >= 3 ? 9 : 7) - 2; fl += 2) {
    for (const [ua, ub] of [[-0.4, -0.16], [-0.1, 0.1], [0.16, 0.4]]) balconyRow(f, ua, ub, -0.75, podTop + fl * FLOOR_H + 0.012, 0.035, wc(MARBLE), gold, false);
  }
  f.dome(m, 0, tw, -1.025, 0.2, gold, 12, 4, 0.9);
  glowCyl(c, 0, tw, -1.025, 0.205, 0.014, NEON.amber, 12, P.gold);
  f.cyl(m, 0, tw + 0.18, -1.025, 0.014, 0.05, gold, 6, 0.006);
  glowBox(c, 0, tw + 0.23, -1.025, 0.02, 0.02, 0.02, GOLD_HOT, 1, P.gold);

  // columned portico: stylobate, 8 front columns, entablature, pediment
  const pu = 0.85, pv0 = -0.45, pv1 = 0.07;
  f.rbox(s, -pu - 0.05, pv0, pu + 0.05, pv1 + 0.04, Y0, 0.03, marble, { top: shade(marble, 0.95) });
  const colY = Y0 + 0.03, colH = 0.34;
  for (let i = 0; i < 8; i++) {
    const cu = -pu + 0.06 + ((2 * pu - 0.12) * i) / 7;
    f.cyl(s, cu, colY, pv1 - 0.04, 0.028, colH, marble, 8);
    f.rbox(s, cu - 0.04, pv1 - 0.08, cu + 0.04, pv1, colY + colH, 0.022, wc(gold));
  }
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const cu = -pu + 0.2 + ((2 * pu - 0.4) * i) / 3;
      f.cyl(s, cu, colY, pv0 + 0.12, 0.026, colH, marble, 8);
    }
  });
  const entY = colY + colH + 0.022;
  f.rbox(s, -pu - 0.02, pv0, pu + 0.02, pv1 + 0.02, entY, 0.03, marble, { top: shade(marble, 0.92) });
  f.gable(s, 0, entY + 0.03, (pv0 + pv1 + 0.02) / 2, (pu + 0.02) * 2, pv1 + 0.02 - pv0, 0.17, wc(rgb('#d9cdb6')), false, 0);
  glowRbox(c, -pu, pv1 + 0.02 + 0.002, pu, pv1 + 0.02 + 0.009, entY + 0.012, 0.012, GOLD_HOT);
  glowRbox(c, -0.1, pv0 + 0.006, 0.1, pv0 + 0.014, colY, 0.2, NEON.amber);
  // pediment: a dark tympanum carrying a glowing medallion between two lesser diamonds, torches at the steps
  {
    const vf = pv1 + 0.02 + 0.003, py0 = entY + 0.03;
    f.tri(s, [-0.58, py0 + 0.012, vf], [0.58, py0 + 0.012, vf], [0, py0 + 0.012 + 0.58 * (0.17 / (pu + 0.02)), vf], wc(rgb('#3a3d4a')));
    glowDiamond(c, 0, py0 + 0.058, vf + 0.003, 0.07, 0.048, NEON.amber);
    for (const side of [-1, 1]) glowDiamond(c, side * 0.3, py0 + 0.036, vf + 0.003, 0.035, 0.024, GOLD_HOT);
    for (const side of [-1, 1]) brazier(c, side * 0.34, 0.24);
  }

  // the colossal statue of Augustus on a marble plinth before the portico
  {
    const au = 0, av = 0.3, gold2 = wc(P.gold);
    f.rbox(s, au - 0.07, av - 0.07, au + 0.07, av + 0.07, Y0, 0.14, marble, { top: shade(marble, 0.9) });
    f.cyl(m, au, Y0 + 0.14, av, 0.03, 0.17, gold2, 7, 0.022);
    f.cyl(m, au, Y0 + 0.31, av, 0.018, 0.04, gold2, 7, 0.016);
    f.box(m, au + 0.04, Y0 + 0.24, av, 0.012, 0.1, 0.012, gold2);
    glowBox(c, au, Y0 + 0.35, av, 0.014, 0.014, 0.014, GOLD_HOT, 1, P.gold);
  }
  // statuary and cypresses
  detail(f, () => {
    for (let i = 0; i < 3; i++) for (const side of [-1, 1]) statue(c, side * 1.12, 0.35 + i * 0.28, 600 + i * 2 + (side + 1));
  });
  for (const side of [-1, 1]) quadriga(c, side * 0.52, 0.25, 640 + side);
  const cyp = c.wc(rgb('#2f6a3a'));
  for (let i = 0; i < 6; i++) {
    for (const side of [-1, 1]) {
      const cu = side * 1.34, cv = -0.1 + i * 0.22;
      if (Math.abs(cv - 1.22) < 0.1 && side > 0) continue;
      f.cyl(s, cu, Y0, cv, 0.04, 0.26 + 0.05 * c.rnd(650 + i + side), cyp, 6, 0.006);
    }
  }

  resortFrontage(c, {
    pcU: 0, pcV0: 0.62, pcV1: 0.96, pcW: 0.6, fountains: [[-0.8, 0.9, 0.13], [0.8, 0.9, 0.13]],
    pylonU: 1.15, pylonV: 1.2, pylonH: 1.3, colA: GOLD_HOT, colB: NEON.red, driveTo: pv1 + 0.06,
    lights: [[-1.4, 1.38], [1.4, 1.38]], palmSkip: [],
  });
  void m;
}

/* --- 5. Resorts World: twin glass towers wrapped in LED ----------------------------------------- */
/**
 * Resorts World Las Vegas (opened 2021, replacing the old Mirage site's neighbour on the north Strip): two tall bronze-glass hotel towers
 * (Hilton / Conrad / Crockfords) whose Strip faces are giant LED screens (a 100,000 sq ft screen on the west tower, a smaller one on the east),
 * over a low gaming podium with Asian-inspired gold pavilions. The screens reuse the Sphere's GPU-driven LCD picture (see lcdSphere.ts):
 * each cell only carries its grid position, so the animation costs nothing on the CPU.
 */
function ledWall(
  c: Ctx, cu: number, cv: number, nu: number, nv: number, tA: number, tB: number, y0: number, y1: number,
  r0: number, r1: number, c0: number, c1: number
): void {
  const { f } = c;
  if (!c.on) {
    // a switched-off screen is a dark glossy panel
    f.face(c.s, cu, cv, nu, nv, tA, tB, y0, y1, c.wc(rgb('#1d2028')), 0, 0.006);
    return;
  }
  const w = (tB - tA) / (c1 - c0), h = (y1 - y0) / (r1 - r0);
  detail(f, () => {
    for (let j = r0; j < r1; j++) {
      for (let i = c0; i < c1; i++) {
        f.face(c.e, cu, cv, nu, nv, tA + (i - c0) * w, tA + (i - c0 + 1) * w, y0 + (j - r0) * h, y0 + (j - r0 + 1) * h, NEON.cyan, lcdEmisTag(j, i), 0.006);
      }
    }
  });
  // far away the pixels are unreadable: a dark panel with one lit stripe stands in
  farOnly(f, () => {
    f.face(c.s, cu, cv, nu, nv, tA, tB, y0, y1, rgb('#1d2028'), 0, 0.006);
    f.face(c.e, cu, cv, nu, nv, tA + (tB - tA) * 0.1, tA + (tB - tA) * 0.9, y0 + (y1 - y0) * 0.35, y0 + (y1 - y0) * 0.6, NEON.magenta, 0.92, 0.01);
  });
}

/** One bronze-glass tower: stacked slabs that step in slightly, lit room ribbons on the sides and back, a gold crown. Returns its roof height. */
function rwTower(c: Ctx, u0: number, v0: number, u1: number, v1: number, floors: number, fh: number, y0: number, k: number): number {
  const { f, g, s, wc } = c;
  const glass = wc(rgb('#6b5638')), glassHi = wc(rgb('#86703f'));
  let y = y0;
  for (let i = 0; i < floors; i++) {
    const inset = 0.012 * Math.floor(i / 7);
    f.rbox(g, u0 + inset, v0 + inset, u1 - inset, v1 - inset, y, fh, i % 2 === 0 ? glass : glassHi, { top: wc(rgb('#d9c28a')) });
    y += fh;
  }
  const top = y;
  // room ribbons on the back and both ends (the street face is the LED screen)
  detail(f, () => {
    for (let i = 1; i < floors; i++) {
      const wy = y0 + i * fh + 0.015;
      const inset = 0.012 * Math.floor(i / 7);
      const litFloor = c.on && c.rnd(k + i) <= c.lit * 0.9 + 0.1;
      const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
      const du = (u1 - u0) / 2 - inset, dv = (v1 - v0) / 2 - inset;
      const put = (bu: number, bv: number, su: number, sv: number): void => {
        if (litFloor) glowBox(c, bu, wy, bv, su, fh * 0.42, sv, NEON.warmWhite, 0.93, P.white);
        else f.box(s, bu, wy, bv, su, fh * 0.42, sv, c.wc(rgb('#27323f')));
      };
      put(mu, mv - dv - 0.0045, (u1 - u0) * 0.8, 0.006);
      for (const sd of [-1, 1]) put(mu + sd * (du + 0.0045), mv, 0.006, (v1 - v0) * 0.8);
    }
  });
  glowRbox(c, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, top - 0.02, 0.016, GOLD_HOT, 0.95, P.gold);
  f.rbox(s, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, top, 0.03, wc(rgb('#3a3d46')), { top: wc(P.flatRoof[1]) });
  return top;
}

function casinoResortsWorld(c: Ctx): void {
  const { f, s, m, wc, lot } = c;
  const colA = NEON.magenta, colB = NEON.cyan;
  // low gaming podium: charcoal with gold trim
  const podTop = windowedBlock(
    f, -1.35, -0.78, 1.1, 0.1, Y0, 3,
    {
      wall: wc(rgb('#33343c')), trim: wc(P.gold), roof: wc(P.flatRoof[2]), bayW: 0.18, wFrac: 0.56, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  // the two towers: west (tall, the big screen) and east (shorter, the smaller screen)
  const wTop = rwTower(c, -1.2, -1.38, -0.35, -0.82, lot.level >= 3 ? 28 : 24, 0.085, Y0, 200);
  const eTop = rwTower(c, 0.0, -1.34, 0.72, -0.86, lot.level >= 3 ? 22 : 19, 0.085, Y0, 260);
  // the screens on the street faces, starting above the podium: full-height on the west tower, a narrower slice of the picture on the east
  ledWall(c, 0, -0.82, 0, 1, -1.2, -0.35, podTop + 0.03, wTop - 0.06, 0, 28, 0, 24);
  ledWall(c, 0, -0.86, 0, 1, 0.0, 0.72, podTop + 0.03, eTop - 0.06, 2, 26, 40, 52);
  // a wide billboard screen along the podium roofline
  const bbY0 = podTop + 0.07;
  for (const su of [-1, 1]) f.box(m, su * 0.6 - 0.12, podTop, -0.05, 0.016, 0.07, 0.016, P.steelDark);
  ledWall(c, 0, -0.05, 0, 1, -0.78, 0.54, bbY0, bbY0 + 0.3, 8, 19, 0, 40);
  // Asian-inspired gold-roofed pavilions on the podium corners, with glowing ridge lines
  detail(f, () => {
    for (const [pu, pv] of [[-1.15, 0.0], [0.88, 0.0]] as UV[]) {
      f.rbox(s, pu - 0.1, pv - 0.1, pu + 0.1, pv + 0.1, podTop, 0.07, wc(rgb('#7a1f26')), { top: wc(P.gold) });
      f.hip(m, pu, podTop + 0.07, pv, 0.26, 0.26, 0.1, wc(P.gold));
      glowBox(c, pu, podTop + 0.17, pv, 0.02, 0.02, 0.02, GOLD_HOT, 1, P.gold);
    }
  });
  // a lit ring for the arrival plaza and a globe-like fountain
  glowCyl(c, 0.2, Y0, 0.78, 0.5, 0.006, colB, 20, rgb('#4a4f5a'));
  f.cyl(s, 0.2, Y0 + 0.006, 0.78, 0.44, 0.012, wc(rgb('#262932')), 20, 0.44, wc(rgb('#30343e')));
  fountain(f, 0.2, 0.78, 0.15, Y0 + 0.018, c.on);
  void lot;

  resortFrontage(c, {
    pcU: 0.2, pcV0: 0.9, pcV1: 1.25, pcW: 0.6, fountains: [[-1.0, 0.85, 0.12]],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.85, colA, colB, driveTo: 1.08,
    lights: [[-1.4, 1.38], [1.4, 0.2]], palmSkip: [[0.2, 0.55]],
  });
}

/* --- 6. The Sphere ----------------------------------------------------------------------------- */
function casinoSphere(c: Ctx): void {
  const { f, s, m, wc, lot } = c;
  // marquee pylon / podium ring accents: cyan and amber suit the screen's blue-violet wash and gold chase lights
  const colA = NEON.cyan, colB = NEON.amber;
  const pu = 0, pv = -0.05, podR = 1.25;
  // low plaza podium with a glowing ring
  f.cyl(s, pu, Y0, pv, podR, 0.06, wc(rgb('#3a3d46')), 24, podR, wc(rgb('#555a66')));
  glowCyl(c, pu, Y0 + 0.06, pv, podR - 0.14, 0.005, colB, 24, rgb('#4a4f5a'));
  f.cyl(s, pu, Y0 + 0.065, pv, podR - 0.26, 0.012, wc(rgb('#262932')), 24, podR - 0.26, wc(rgb('#30343e')));
  // low entertainment hall behind
  windowedBlock(
    f, -1.3, -1.4, 1.3, -1.12, Y0, 2,
    {
      wall: wc(rgb('#cfd2d8')), trim: wc(rgb('#8d939e')), roof: wc(P.flatRoof[2]), bayW: 0.16, wFrac: 0.6,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  // the orb on a dark cradle
  const R = 0.82, yc = Y0 + 0.14 + R;
  f.cyl(m, pu, Y0 + 0.077, pv, 0.4, 0.12, wc(P.steelDark), 16, 0.3);
  // The skin is an LCD screen: a 64 x 28 pixel grid whose picture (a strip of pixel-art emoji scrolling around the
  // equator, chase lights above and below, a slow colour wash behind) is drawn by the chunk emissive shader from the
  // shared clock. Each cell only carries its grid position in the emissive tag (see lcdSphere.ts), so the geometry
  // is static and the animation costs nothing on the CPU. Unpowered, the same cells are a dead, glossy black panel.
  const panelDark = wc(rgb('#1d2028'));
  const panelBat = (): GeoBatch => (c.on ? c.e : c.s);
  detail(f, () =>
    bandedSphere(
      f, panelBat, pu, yc, pv, R, R, R, LCD_COLS, LCD_ROWS,
      (i, j) => (c.on ? NEON.cyan : shade(panelDark, 0.92 + 0.08 * hash01(i * 7 + lot.tx, j * 13 + lot.ty, 476))),
      (i, j) => (c.on ? lcdEmisTag(j, i) : 0)
    )
  );
  // far away the pixel grid is unreadable: a dark orb with one lit equatorial band stands in for the screen
  const farBand = (_i: number, j: number): boolean => c.on && (j === 2 || j === 3);
  farOnly(f, () =>
    bandedSphere(
      f, (i, j) => (farBand(i, j) ? c.e : c.s), pu, yc, pv, R, R, R, 12, 6,
      (i, j) => (farBand(i, j) ? GOLD_HOT : panelDark),
      (i, j) => (farBand(i, j) ? 0.92 : 0)
    )
  );
  // beacon on top
  if (c.on) lightBeam(c, [pu, yc + R, pv], [pu, yc + R + 0.7, pv], 0.012, 0.02, BEAM_WHITE, 0.92);

  resortFrontage(c, {
    pcU: 0, pcV0: 1.0, pcV1: 1.32, pcW: 0.6, fountains: [[-1.1, 1.1, 0.12], [1.1, 1.1, 0.12]],
    pylonU: 1.17, pylonV: 1.24, pylonH: 0.8, colA, colB, driveTo: pv + podR - 0.04,
    lights: [[-1.4, 0.55], [1.4, 0.55]], palmSkip: [[0, 0.15]],
  });
}

/* --- 7. Hard Rock: the guitar-shaped hotel tower ------------------------------------------------ */
/**
 * Silhouette of the tower seen from the street, as (t, half-width) pairs along the guitar from its base (t = 0) to the tip
 * of the headstock (t = 1): Les Paul lower bout, waist, upper bout, horns closing on the neck, long neck, flared headstock.
 */
const GUITAR_PROFILE: Array<[number, number]> = [
  [0, 0.6], [0.04, 0.76], [0.12, 0.86], [0.2, 0.8], [0.27, 0.58], [0.33, 0.62], [0.4, 0.66], [0.46, 0.42], [0.5, 0.15],
  [0.53, 0.1], [0.86, 0.1], [0.88, 0.17], [1, 0.2],
];
/** Floors in the guitar tower (each `GUITAR_FLOOR_H` tall). */
export const GUITAR_FLOORS = 26;
const GUITAR_FLOOR_H = 0.092;
const GUITAR_NECK_T = 0.5;
const GUITAR_HEAD_T = 0.87;

/** Half-width of the guitar silhouette at fraction `t` along it (piecewise linear). */
export function guitarHalfWidth(t: number): number {
  const p = GUITAR_PROFILE;
  if (t <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) {
    if (t <= p[i][0]) {
      const [t0, w0] = p[i - 1], [t1, w1] = p[i];
      return t1 === t0 ? w1 : w0 + ((w1 - w0) * (t - t0)) / (t1 - t0);
    }
  }
  return p[p.length - 1][1];
}

function casinoGuitar(c: Ctx): void {
  const { f, s, m, g, wc, lot } = c;
  const colA = NEON.red, colB = NEON.warmWhite;
  const body = wc(rgb('#8f242c')), bodyHi = wc(rgb('#b8404a')), wood = wc(rgb('#3b2a20')), cream = wc(rgb('#efe3c4'));
  // rock-and-roll podium: charcoal casino floor with gold trim and a big guitar-pick sign over the door
  const podTop = windowedBlock(
    f, -1.3, -0.52, 1.3, 0.22, Y0, 2,
    {
      wall: wc(rgb('#2f3038')), trim: wc(P.gold), roof: wc(P.flatRoof[2]), bayW: 0.18, wFrac: 0.56, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  roofBoard(c, -0.7, 0.0, podTop, 0.7, 0.12, colA, colB, 40);
  // guitar-pick sign on the podium front: a rounded triangle of glowing plates pointing down
  glowDiamondPlate(c, 0.55, podTop + 0.2, 0.1, 0.13, 0.16, colA);
  glowDiamondPlate(c, 0.55, podTop + 0.2, 0.1 + 0.006, 0.075, 0.1, colB);

  // the tower: floor slabs whose width follows the guitar outline
  const v0 = -1.35, v1 = -0.63;
  const top = Y0 + GUITAR_FLOORS * GUITAR_FLOOR_H;
  const tOf = (y: number): number => (y - Y0) / (top - Y0);
  const vMid = (v0 + v1) / 2;
  const depthAt = (t: number): number => (t < GUITAR_NECK_T ? 0.36 : t < GUITAR_HEAD_T ? 0.2 : 0.15);
  for (let i = 0; i < GUITAR_FLOORS; i++) {
    const y = Y0 + i * GUITAR_FLOOR_H;
    const t = tOf(y + GUITAR_FLOOR_H / 2);
    const hw = guitarHalfWidth(t);
    const d = depthAt(t);
    const col = t < GUITAR_NECK_T ? (i % 2 === 0 ? body : bodyHi) : t < GUITAR_HEAD_T ? wood : cream;
    f.rbox(g, -hw, vMid - d, hw, vMid + d, y, GUITAR_FLOOR_H, col, { top: wc(rgb('#d9c28a')) });
    // lit edge caps trace the outline, so the guitar reads at a glance from any side
    const edge = t < GUITAR_NECK_T ? NEON.red : t < GUITAR_HEAD_T ? NEON.amber : NEON.warmWhite;
    for (const side of [-1, 1]) glowBox(c, side * hw, y + 0.003, vMid, 0.016, GUITAR_FLOOR_H * 0.94, d * 2 * 0.96, edge, 0.94, P.gold);
  }
  // window ribbons on both broad faces and the ends: warm and glowing on lit floors, dark panes otherwise
  detail(f, () => {
    for (let i = 1; i < GUITAR_FLOORS; i++) {
      const y = Y0 + i * GUITAR_FLOOR_H + 0.018;
      const t = tOf(y);
      if (t >= GUITAR_HEAD_T) break;
      const hw = guitarHalfWidth(t) - 0.04, d = depthAt(t);
      const litFloor = c.on && c.rnd(60 + i) <= c.lit * 0.9 + 0.1;
      for (const side of [-1, 1]) {
        if (litFloor) glowBox(c, 0, y, vMid + side * (d + 0.0045), hw * 2 * 0.7, GUITAR_FLOOR_H * 0.4, 0.006, NEON.warmWhite, 0.93, P.white);
        else f.box(s, 0, y, vMid + side * (d + 0.0045), hw * 2 * 0.7, GUITAR_FLOOR_H * 0.4, 0.006, c.wc(rgb('#27323f')));
      }
    }
  });
  // pickups and bridge across the body, with a glowing control panel of knobs
  const yAt = (t: number): number => Y0 + t * (top - Y0);
  for (const [t, col, w] of [[0.3, cream, 0.3], [0.37, cream, 0.3]] as Array<[number, RGB, number]>) {
    for (const side of [-1, 1]) {
      if (c.on) glowBox(c, 0, yAt(t), vMid + side * (0.36 + 0.012), w * 2, 0.045, 0.012, NEON.amber, 0.9, P.gold);
      else f.box(s, 0, yAt(t), vMid + side * (0.36 + 0.012), w * 2, 0.045, 0.012, col);
    }
  }
  for (const side of [-1, 1]) {
    glowBox(c, 0, yAt(0.17), vMid + side * (0.36 + 0.012), 0.5, 0.04, 0.012, GOLD_HOT, 0.92, P.gold);
    for (const ku of [-0.62, -0.5, 0.5, 0.62]) glowBox(c, ku, yAt(0.09), vMid + side * (0.36 + 0.012), 0.04, 0.04, 0.012, colA, 0.9, P.white);
  }
  // six strings down the front and back, and a glowing fret across the neck every few floors
  detail(f, () => {
    for (let k = 0; k < 6; k++) {
      const su = -0.075 + (0.15 * k) / 5;
      for (const side of [-1, 1]) {
        glowBox(c, su, yAt(0.15), vMid + side * (0.36 + 0.0095), 0.006, yAt(GUITAR_NECK_T) - yAt(0.15), 0.004, NEON.warmWhite, 0.85, P.white);
        glowBox(c, su, yAt(GUITAR_NECK_T), vMid + side * (0.2 + 0.0095), 0.006, yAt(0.86) - yAt(GUITAR_NECK_T), 0.004, NEON.warmWhite, 0.85, P.white);
      }
    }
    for (let k = 0; k < 8; k++) {
      const ty = yAt(GUITAR_NECK_T + 0.04 + k * 0.042);
      for (const side of [-1, 1]) glowBox(c, 0, ty, vMid + side * (0.2 + 0.0095), 0.2, 0.012, 0.004, NEON.cyan, 0.9, P.white);
    }
  });
  // headstock: tuning pegs on both edges and a beacon above
  const yh = yAt(GUITAR_HEAD_T);
  const hh = top - yh;
  for (const side of [-1, 1]) for (let k = 0; k < 3; k++) glowBox(c, side * 0.225, yh + hh * (0.2 + 0.28 * k), vMid, 0.05, 0.035, 0.05, GOLD_HOT, 0.95, P.gold);
  if (c.on) lightBeam(c, [0, top, vMid], [0, top + 0.6, vMid], 0.012, 0.02, NEON.red, 0.92);
  else f.cyl(m, 0, top, vMid, 0.01, 0.12, c.wc(P.steelDark), 5, 0.005);
  // far away the windows and strings are unreadable: one lit spine up the middle and a bright body band stand in
  farOnly(f, () => {
    glowBox(c, 0, Y0, vMid + 0.372, 0.16, top - Y0, 0.012, NEON.warmWhite, 0.9, P.white);
    glowBox(c, 0, yAt(0.3), vMid + 0.372, 1.0, 0.18, 0.012, colA, 0.9, P.white);
  });

  resortFrontage(c, {
    pcU: 0.95, pcV0: 0.55, pcV1: 0.93, pcW: 0.56, fountains: [[-0.4, 0.85, 0.12]],
    pylonU: -1.17, pylonV: 1.22, pylonH: 0.9, colA, colB, driveTo: 0.2,
    lights: [[-1.4, 0.55], [1.4, 0.55]], palmSkip: [[-0.4, 0.2]],
  });
}

export function buildNeonCasino(lot: Lot): void {
  const c = makeCtx(lot);
  resortPad(c);
  // the player's pick (casino tool theme row) wins; otherwise the lot's own roll, as before
  switch (lot.t.casinoTheme ?? casinoVariantFromRoll(lot.r(CASINO_VARIANT_SALT))) {
    case 'pyramid':
      casinoPyramid(c);
      break;
    case 'fountain_tower':
      casinoFountainTower(c);
      break;
    case 'paris':
      casinoParis(c);
      break;
    case 'caesars':
      casinoCaesars(c);
      break;
    case 'resorts_world':
      casinoResortsWorld(c);
      break;
    case 'sphere':
      casinoSphere(c);
      break;
    case 'guitar':
      casinoGuitar(c);
      break;
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 9. Pool hall: Hong Kong / Manila / Brooklyn                                                 */
/* ------------------------------------------------------------------------------------------ */
const FELT_GREEN = rgb('#2f8a52');
const LAMP_GREEN = rgb('#7dff9a');

export function buildPoolHall(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const bw = Math.min(0.72, (hu - MARGIN) * 2);
  const bd = Math.min(0.58, (hv - MARGIN) * 2 - 0.1);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.1, v0 = Math.max(-hv + MARGIN, v1 - bd);
  const wall = wc(tintCol(lot, c.warm ? pick(P.bricks, c.rnd(1)) : pick(P.paint, c.rnd(1)), 470));
  const trim = wc(P.limestone[2]);
  const floors = lot.level >= 3 ? 2 : 1;

  const topY = windowedBlock(
    f, u0, v0, u1, v1, Y0, floors,
    {
      wall, trim, roof: wc(P.flatRoof[2]), bayW: 0.16, wFrac: 0.78,
      shop: true, awning: wc(rgb('#1f6b45')), cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );

  // Neon outline over the big window row
  glowRbox(c, u0 + 0.05, v1 + 0.008, u1 - 0.05, v1 + 0.018, Y0 + FLOOR_H * 1.5 - 0.004, 0.008, c.n1);

  // Front patio: two felt tables under a pergola rail with hanging green lamps
  const tv0 = v1 + 0.06, tv1 = tv0 + 0.07;
  const tw = 0.2;
  const tuc = [-0.19, 0.19];
  for (const tu of tuc) {
    f.rbox(s, tu - tw / 2, tv0, tu + tw / 2, tv1, Y0, 0.032, wc(P.wood), { top: wc(shade(P.wood, 0.9)) });
    f.rbox(s, tu - tw / 2 + 0.012, tv0 + 0.012, tu + tw / 2 - 0.012, tv1 - 0.012, Y0 + 0.032, 0.004, wc(FELT_GREEN));
    detail(f, () => {
      for (let k = 0; k < 3; k++) {
        f.cyl(s, tu - 0.05 + k * 0.05, Y0 + 0.036, (tv0 + tv1) / 2 + (k % 2 === 0 ? 0.008 : -0.008), 0.0075, 0.0075, wc(pick([rgb('#d94f3a'), rgb('#f2f0ea'), rgb('#e6c24a')], hash01(k, c.seed, 471))), 6);
      }
    });
  }
  const railY = Y0 + 0.17;
  const rv = (tv0 + tv1) / 2;
  for (const pu of [-0.34, 0.34]) f.box(c.m, pu, Y0, tv1 + 0.01, 0.006, railY - Y0, 0.006, P.steelDark);
  f.box(c.m, 0, railY, tv1 + 0.01, 0.68, 0.005, 0.006, P.steelDark);
  for (const tu of tuc) {
    f.box(c.m, tu, railY - 0.04, tv1 + 0.01, 0.003, 0.04, 0.003, P.steelDark);
    glowCone(c, tu, railY - 0.062, rv + 0.0, 0.032, 0.022, 0.012, LAMP_GREEN, 8, rgb('#2e7a46'));
  }

  // POOL blade sign (green / red) and a flat POOL board above the awning
  bladeSign(c, u1 - 0.035, v1, Y0 + FLOOR_H * 1.5 + 0.06, 0.08, 0.2, NEON.green, NEON.red, 4);
  if (floors > 1) frontSign(c, -0.1, v1, Y0 + FLOOR_H * 1.5 + 0.04, 0.26, 0.05, NEON.green, 4, 100);
  hvac(f, u0 + 0.14, v0 + 0.1, topY, 0.07, 0.05, 0.03);

  // Roof sign, a neon band under the cornice, an OPEN sign and a festoon over the patio
  if (!c.boarded) {
    roofBoard(c, 0.04, v1 - 0.06, topY, 0.32, 0.06, NEON.green, c.n1, 940);
    glowRbox(c, u0 + 0.03, v1 + 0.002, u1 - 0.03, v1 + 0.01, topY - 0.034, 0.008, c.n2);
    glowRbox(c, -0.27, v1 + 0.003, -0.2, v1 + 0.009, Y0 + 0.068, 0.02, NEON.red);
    glowRbox(c, -0.272, v1 + 0.0025, -0.198, v1 + 0.0095, Y0 + 0.062, 0.004, NEON.warmWhite);
    festoon(c, -0.34, 0.34, tv1 + 0.01, railY - 0.01, 10, 0.03, 0.008, [NEON.warmWhite, LAMP_GREEN, NEON.warmWhite, c.n1]);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 10. Card room: Macau / Hong Kong mahjong and poker parlour                                  */
/* ------------------------------------------------------------------------------------------ */
const LACQUER_RED = rgb('#a3262a');
const GLAZED_GOLD = rgb('#cfa233');

export function buildCardRoom(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const bw = Math.min(0.62, (hu - MARGIN) * 2 - 0.2);
  const bd = Math.min(0.62, (hv - MARGIN) * 2 - 0.08);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.06, v0 = Math.max(-hv + MARGIN, v1 - bd);
  const gold = wc(P.gold);
  const lacquer = wc(tintCol(lot, LACQUER_RED, 472));

  const topY = windowedBlock(
    f, u0, v0, u1, v1, Y0, 2,
    {
      wall: lacquer, trim: gold, roof: wc(P.flatRoof[1]), bayW: 0.13, wFrac: 0.5, piers: true,
      shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  const H = topY - Y0;

  // Glazed-tile hip roof
  f.hip(s, 0, topY, (v0 + v1) / 2, bw + 0.04, bd + 0.04, 0.06, wc(GLAZED_GOLD));

  // Gold arch entrance: jambs and a ring of blocks over a lit door
  const ar = 0.07;
  const ay = Y0 + 0.06;
  for (const side of [-1, 1]) f.box(s, side * ar, Y0, v1 + 0.01, 0.016, 0.06, 0.012, gold);
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    f.box(s, Math.cos(a) * ar, ay + Math.sin(a) * ar - 0.008, v1 + 0.01, 0.016, 0.016, 0.012, gold);
  }
  glowFace(c, 0, v1, 0, 1, -ar + 0.012, ar - 0.012, Y0 + 0.012, ay + 0.05, NEON.warmWhite, 0.0095, 0.85);

  // Red neon outline: roofline strip and both front corners
  const strip = c.warm ? NEON.red : c.n1;
  glowRbox(c, u0 + 0.01, v1 + 0.002, u1 - 0.01, v1 + 0.012, topY - 0.07, 0.008, strip);
  for (const side of [-1, 1]) {
    glowRbox(c, side > 0 ? u1 - 0.026 : u0 + 0.014, v1 + 0.002, side > 0 ? u1 - 0.014 : u0 + 0.026, v1 + 0.012, Y0 + 0.05, H - 0.12 - 0.05, strip);
  }

  // Hanging lanterns either side of the arch
  for (const side of [-1, 1]) {
    f.box(c.m, side * 0.17, Y0 + 0.118, v1 + 0.02, 0.005, 0.004, 0.04, P.steelDark);
    glowCyl(c, side * 0.17, Y0 + 0.08, v1 + 0.04, 0.014, 0.036, LANTERN_RED, 6, rgb('#a8362a'));
  }

  // Velvet-rope lane out of the arch, a roof name board, a festoon over the lane and a neon band under the eave
  queueLane(c, 0, v1 + 0.02, 0.07, 0.09);
  if (!c.boarded) {
    roofBoard(c, 0, v1 - 0.08, topY, 0.3, 0.06, NEON.red, NEON.amber, 950);
    for (const pu of [-0.2, 0.2]) f.box(c.m, pu, Y0, v1 + 0.09, 0.006, 0.15, 0.006, P.steelDark);
    festoon(c, -0.2, 0.2, v1 + 0.09, Y0 + 0.15, 8, 0.02, 0.008, [NEON.warmWhite, NEON.red, NEON.amber]);
    glowRbox(c, u0 + 0.03, v1 + 0.004, u1 - 0.03, v1 + 0.0105, Y0 + 0.032, 0.006, strip);
  }

  // Card-suit sign column on a pole beside the building: heart, spade, club, diamond in blocky neon
  const cu = Math.min(hu - 0.07, u1 + 0.1);
  const cv = v1 - 0.03;
  const colY = Y0 + 0.2;
  const cell = 0.062;
  f.box(c.m, cu, Y0, cv, 0.008, colY - Y0, 0.008, P.steelDark);
  f.rbox(s, cu - 0.04, cv - 0.006, cu + 0.04, cv + 0.006, colY, cell * 4 + 0.012, wc(SIGN_BOARD));
  const face = cv + 0.0065;
  const suitCols = [NEON.red, c.n1, NEON.warmWhite, NEON.amber];
  for (let i = 0; i < 4; i++) {
    const ym = colY + 0.006 + cell * (3 - i) + cell / 2;
    const col = suitCols[i];
    if (i === 0) {
      // heart: diamond with two lobes on top
      glowDiamond(c, cu, ym - 0.004, face + 0.001, 0.026, 0.026, col);
      glowBox(c, cu - 0.012, ym + 0.01, face + 0.0045, 0.02, 0.016, 0.004, col);
      glowBox(c, cu + 0.012, ym + 0.01, face + 0.0045, 0.02, 0.016, 0.004, col);
    } else if (i === 1) {
      // spade: diamond with two lobes underneath and a stem
      glowDiamond(c, cu, ym + 0.004, face + 0.001, 0.026, 0.026, col);
      glowBox(c, cu - 0.012, ym - 0.016, face + 0.0045, 0.02, 0.014, 0.004, col);
      glowBox(c, cu + 0.012, ym - 0.016, face + 0.0045, 0.02, 0.014, 0.004, col);
      glowBox(c, cu, ym - 0.028, face + 0.0045, 0.008, 0.012, 0.004, col);
    } else if (i === 2) {
      // club: three lobes and a stem
      glowBox(c, cu, ym + 0.008, face + 0.0045, 0.02, 0.018, 0.004, col);
      glowBox(c, cu - 0.014, ym - 0.008, face + 0.0045, 0.02, 0.018, 0.004, col);
      glowBox(c, cu + 0.014, ym - 0.008, face + 0.0045, 0.02, 0.018, 0.004, col);
      glowBox(c, cu, ym - 0.026, face + 0.0045, 0.008, 0.014, 0.004, col);
    } else {
      glowDiamond(c, cu, ym, face + 0.001, 0.026, 0.028, col);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Registry table                                                                              */
/* ------------------------------------------------------------------------------------------ */
export const NIGHTLIFE_BUILDERS: Record<NightlifeBuilderType, LotBuilder> = {
  jazz_club: buildJazzClub,
  izakaya_alley: buildIzakayaAlley,
  rooftop_bar: buildRooftopBar,
  karaoke_tower: buildKaraokeTower,
  nightclub: buildNightclub,
  cabaret_theater: buildCabaretTheater,
  night_market: buildNightMarket,
  neon_casino: buildNeonCasino,
  pool_hall: buildPoolHall,
  card_room: buildCardRoom,
};

/* ------------------------------------------------------------------------------------------ */
/* Street-venue lighting helpers: festoon strings, velvet-rope queue lanes, neon rings, martini  */
/* (c.rnd offsets 900-999 belong to this section's callers: 910 jazz roof board, 920 karaoke    */
/*  roof board, 930 nightclub roof board, 940 pool-hall roof board, 950-953 card-room name board) */
/* ------------------------------------------------------------------------------------------ */
const ROPE_RED = rgb('#7a1f2a');
const CARPET_RED = rgb('#8f2433');

/**
 * A sagging string of festoon bulbs along +u at plane `v`: a thin dark wire following the sag (wire height `y` at the
 * ends, `sag` lower mid-span) with a bulb sitting on it every span. Muted painted bulbs when the lot has no power.
 */
function festoon(c: Ctx, u0: number, u1: number, v: number, y: number, count: number, sag: number, size: number, cols: RGB[]): void {
  // an odd bulb count keeps every wire segment sloped: a level skewBar along u would collapse to a zero-area sliver
  const n = Math.max(3, count % 2 === 0 ? count + 1 : count);
  const at = (i: number): V3 => {
    const t = i / (n - 1);
    return [u0 + (u1 - u0) * t, y - sag * 4 * t * (1 - t), v];
  };
  for (let i = 0; i < n; i++) {
    const p = at(i);
    if (i < n - 1) skewBar(c.f, c.m, p, at(i + 1), 0.003, 0.003, P.steelDark);
    glowBox(c, p[0], p[1] - size, v, size, size, size, cols[i % cols.length], 0.98, P.white);
  }
}

/**
 * A velvet-rope entrance lane running out of a door along +v: a red carpet with glowing runway strips, gold
 * stanchions and dark-red ropes on both sides. The crowd of queueing people stands on the sidewalk beyond it.
 */
function queueLane(c: Ctx, uc: number, vDoor: number, len: number, halfW: number): void {
  if (c.boarded || len < 0.05) return;
  const { f, s, wc } = c;
  const vEnd = vDoor + len;
  f.rbox(s, uc - halfW + 0.008, vDoor, uc + halfW - 0.008, vEnd, Y0, 0.003, wc(shade(CARPET_RED, 0.8)), { top: wc(CARPET_RED) });
  for (const side of [-1, 1]) {
    const lu = uc + side * (halfW - 0.024);
    glowRbox(c, lu - 0.002, vDoor + 0.006, lu + 0.002, vEnd - 0.004, Y0 + 0.003, 0.002, c.n1);
  }
  detail(f, () => {
    const posts = Math.max(2, Math.round(len / 0.035));
    const step = (len - 0.03) / (posts - 1);
    for (let i = 0; i < posts; i++) {
      const v = vDoor + 0.015 + i * step;
      for (const side of [-1, 1]) {
        const pu = uc + side * halfW;
        f.box(c.m, pu, Y0, v, 0.007, 0.034, 0.007, P.gold);
        if (i < posts - 1) f.rbox(s, pu - 0.0025, v + 0.0045, pu + 0.0025, v + step - 0.0045, Y0 + 0.024, 0.004, wc(ROPE_RED));
      }
    }
  });
}

/** Four glowing tubes round a rectangle at height `y` (roof or parapet outline). */
function neonRing(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, t = 0.01, h = 0.012): void {
  glowRbox(c, u0, v1 - t, u1, v1, y, h, col);
  glowRbox(c, u0, v0, u1, v0 + t, y, h, col);
  glowRbox(c, u0, v0 + t, u0 + t, v1 - t, y, h, col);
  glowRbox(c, u1 - t, v0 + t, u1, v1 - t, y, h, col);
}

/** A free-standing neon cocktail glass: base, stem, inverted-cone bowl and a green olive. */
function martiniNeon(c: Ctx, u: number, y: number, v: number, col: RGB): void {
  glowCyl(c, u, y, v, 0.018, 0.004, col, 8);
  glowBox(c, u, y + 0.004, v, 0.006, 0.046, 0.006, col);
  glowCone(c, u, y + 0.05, v, 0.003, 0.034, 0.026, col, 8);
  glowBox(c, u + 0.012, y + 0.086, v + 0.004, 0.008, 0.008, 0.008, NEON.green);
}
