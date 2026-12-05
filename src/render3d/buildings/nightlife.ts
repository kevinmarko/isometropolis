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
 *                     Paris Eiffel, Caesars portico, Mirage volcano, the Sphere; marquee pylon, porte-cochere, palms
 *  - pool_hall        Hong Kong / Manila / Brooklyn billiard hall: green hanging lamps over patio tables, POOL blade
 *  - card_room        Macau / Hong Kong mahjong and poker parlour: red lacquer facade, gold arch, card-suit sign column
 *
 * Rules (docs/guides/adding-a-building.md): everything is deterministic from the lot, every light is gated by
 * `lit` (an unpowered, abandoned or damaged lot draws no emissive geometry at all), nothing leaves the lot,
 * and layered faces keep a millimetre apart so nothing z-fights.
 *
 * Salts 461-476 are reserved for this file's `lot.r` / hash rolls (473 picks the casino theme, 474 the Sphere's LED scheme).
 */
import type { GeoBatch } from '../geoKit.ts';
import type { NightlifeVenue } from '../../sim/nightlife.ts';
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
  windowedBlock,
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
  }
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
    // Roof AC units and a tiny roof lantern
    hvac(f, um, v0 + 0.05, topY, 0.05, 0.035, 0.026);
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

  // Queue rope stanchions (near detail)
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const qu = dw + 0.07 + i * 0.07;
      f.box(c.m, qu, Y0, v1 + 0.09, 0.006, 0.034, 0.006, P.gold);
      f.box(c.m, -qu, Y0, v1 + 0.09, 0.006, 0.034, 0.006, P.gold);
    }
    f.rbox(s, dw + 0.07, v1 + 0.0885, dw + 0.07 + 0.21, v1 + 0.0915, Y0 + 0.024, 0.004, wc(rgb('#7a1f2a')));
    f.rbox(s, -dw - 0.07 - 0.21, v1 + 0.0885, -dw - 0.07, v1 + 0.0915, Y0 + 0.024, 0.004, wc(rgb('#7a1f2a')));
  });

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
/** `lot.r` salt that picks the resort theme (473; 474-476 colour the Sphere). */
export const CASINO_VARIANT_SALT = 473;
export const CASINO_VARIANTS = ['pyramid', 'fountain_tower', 'paris', 'caesars', 'volcano', 'sphere'] as const;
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
const ROCK: RGB[] = [rgb('#6b5c52'), rgb('#5a4d45'), rgb('#7a6a5c')];
/** Two-colour LED schemes for the Sphere (contrasting hues so the banding reads through the bloom). */
const SPHERE_LED: Array<[RGB, RGB]> = [
  [NEON.magenta, NEON.cyan],
  [NEON.violet, NEON.amber],
  [NEON.blue, NEON.magenta],
  [NEON.green, NEON.violet],
  [NEON.red, NEON.cyan],
  [NEON.amber, NEON.blue],
];

/** Regular n-gon, clockwise seen with u to the right and v up (the winding `polyPrism` expects). */
function ngon(cu: number, cv: number, r: number, n: number, rot = 0): UV[] {
  const out: UV[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot - (i / n) * Math.PI * 2;
    out.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r]);
  }
  return out;
}

/** Vertical prism over a convex clockwise polygon (no bottom). */
function polyPrism(f: Frame, bat: GeoBatch, pts: UV[], y: number, h: number, col: RGB, top: RGB = col, e = 0): void {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    f.quad(bat, [a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]], col, e);
  }
  for (let i = 1; i < n - 1; i++) f.tri(bat, [pts[0][0], y + h, pts[0][1]], [pts[i][0], y + h, pts[i][1]], [pts[i + 1][0], y + h, pts[i + 1][1]], top, e);
}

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
    y += tH;
  }
  const apex = y;
  const capHalf = R * (1 - tiers * 0.082) + 0.02;
  if (c.on) pyr(f, c.e, cu, cv, apex, Math.max(0.05, capHalf), 0.1, GOLD_HOT, 0.95);
  else pyr(f, m, cu, cv, apex, Math.max(0.05, capHalf), 0.1, wc(P.gold));
  skyBeam(c, cu, apex + 0.1, cv, 1.5);
  // glowing entrance portal at the foot of the pyramid
  glowRbox(c, cu - 0.14, cv + R + 0.004, cu + 0.14, cv + R + 0.016, Y0, 0.075, NEON.amber);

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
  ringPrism(f, g, outer, inner, Y0, towerTop - Y0, wc(rgb('#3d6a8c')), wc(rgb('#8aa0ae')));
  for (let fl = 1; fl < floors; fl++) {
    if (!c.on || c.rnd(60 + fl) > c.lit * 0.9 + 0.1) continue;
    arcStrips(c, outer, centre, Y0 + fl * fh + 0.02, Y0 + fl * fh + fh * 0.55, NEON.warmWhite, 0.004);
  }
  arcStrips(c, outer, centre, towerTop - 0.05, towerTop - 0.02, GOLD_HOT, 0.004);
  arcStrips(c, outer, centre, Y0 + 0.01, Y0 + 0.03, GOLD_HOT, 0.004);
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

  eiffel(c, 0, 0.4);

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
  frontSign(c, 0, -0.75, tw - 0.22, 0.5, 0.1, GOLD_HOT, 6, 44);
  glowRbox(c, -0.43, -0.745, 0.43, -0.737, tw - 0.05, 0.02, c.n2);
  glowRbox(c, -1.2, -0.445, 1.2, -0.437, podTop - 0.05, 0.02, GOLD_HOT);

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

/* --- 5. Volcano: Mirage ---------------------------------------------------------------------- */
function casinoVolcano(c: Ctx): void {
  const { f, s, g, m, wc, lot } = c;
  const gold = wc(P.gold);
  const cream = wc(tintCol(lot, rgb('#e9d9b5'), 466));
  const podTop = windowedBlock(
    f, -1.35, -1.38, 1.35, -0.65, Y0, 2,
    {
      wall: cream, trim: gold, roof: wc(P.flatRoof[1]), bayW: 0.16, wFrac: 0.56, floorH: FLOOR_H * 1.1,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  // gold-glass octagonal tower
  const tcu = 0.5, tcv = -1.0, tr = 0.38;
  const floors = lot.level >= 3 ? 15 : 13;
  const fh = FLOOR_H * 0.98;
  const oct = ngon(tcu, tcv, tr, 8, Math.PI / 8);
  const topY = podTop + floors * fh;
  polyPrism(f, g, oct, podTop, floors * fh, wc(rgb('#b79a52')), wc(rgb('#8a7a52')));
  for (let fl = 0; fl < floors; fl++) {
    if (!c.on || c.rnd(70 + fl) > c.lit * 0.85 + 0.1) continue;
    const y = podTop + fl * fh + 0.025;
    const o2 = ngon(tcu, tcv, tr + 0.004, 8, Math.PI / 8);
    for (let i = 0; i < 8; i++) {
      const a = o2[i], b = o2[(i + 1) % 8];
      f.quad(c.e, [a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + fh * 0.5, b[1]], [a[0], y + fh * 0.5, a[1]], NEON.warmWhite, 0.85);
    }
  }
  const crown = ngon(tcu, tcv, tr + 0.008, 8, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = crown[i], b = crown[(i + 1) % 8];
    const bat = c.on ? c.e : c.s;
    f.quad(bat, [a[0], topY - 0.055, a[1]], [b[0], topY - 0.055, b[1]], [b[0], topY - 0.025, b[1]], [a[0], topY - 0.025, a[1]], c.on ? GOLD_HOT : dayNeon(c, GOLD_HOT), c.on ? 0.95 : 0);
  }
  roofBoard(c, tcu, tcv + 0.1, topY, 0.4, 0.09, NEON.amber, NEON.red, 41);
  frontSign(c, -0.45, -0.65, podTop - 0.135, 0.7, 0.1, NEON.red, 6, 50);

  // the volcano, in rings of faux rock
  const vu = -0.62, vv = 0.14;
  const tiersR: Array<[number, number, number]> = [[0.62, 0.46, 0.2], [0.46, 0.31, 0.17], [0.31, 0.17, 0.15]];
  let vy = Y0 + 0.012;
  const seg = 12;
  const cosS = Math.cos(Math.PI / seg);
  const bases: number[] = [];
  tiersR.forEach(([r0, r1, h], i) => {
    f.cyl(s, vu, vy, vv, r0, h, c.wc(ROCK[i % ROCK.length]), seg, r1, c.wc(shade(ROCK[i % ROCK.length], 0.85)));
    bases.push(vy);
    vy += h;
  });
  // lava streaks running down the faces
  const streaks = [0.5, 3.5, 8.5];
  streaks.forEach((fi, si) => {
    const a = ((fi + 0.5) / seg) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    tiersR.forEach(([r0, r1, h], ti) => {
      if (ti === 0 && si === 1) return;
      const yb = bases[ti];
      const rb = r0 * cosS + 0.006, rt = r1 * cosS + 0.006;
      const w = 0.02 + 0.01 * si;
      const bat = c.on ? c.e : c.s;
      const col = c.on ? rgb('#ff6a1a') : c.wc(rgb('#7a3a22'));
      f.quad(bat, [vu + ca * rb - sa * w, yb, vv + sa * rb + ca * w], [vu + ca * rb + sa * w, yb, vv + sa * rb - ca * w], [vu + ca * rt + sa * w * 0.7, yb + h, vv + sa * rt - ca * w * 0.7], [vu + ca * rt - sa * w * 0.7, yb + h, vv + sa * rt + ca * w * 0.7], col, c.on ? 0.95 : 0);
    });
  });
  // crater glow and eruption plume
  glowCyl(c, vu, vy + 0.002, vv, 0.15, 0.01, rgb('#ff7a1f'), 12, rgb('#7a3a22'));
  glowCone(c, vu, vy + 0.012, vv, 0.09, 0.14, 0.012, rgb('#ffb02e'), 8, rgb('#6e4a30'));
  // boulders around the base
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + c.rnd(80 + i) * 0.3;
    const rr = 0.62 + 0.08 * c.rnd(90 + i);
    const bs = 0.07 + 0.07 * c.rnd(100 + i);
    f.box(s, vu + Math.cos(a) * rr, Y0 + 0.012, vv + Math.sin(a) * rr, bs, bs * 0.75, bs * 0.9, c.wc(ROCK[i % ROCK.length]));
  }
  // lagoon behind the rocks
  const stone = wc(P.limestone[2]);
  f.rbox(s, -1.38, -0.32, -0.04, -0.28, Y0, 0.02, stone);
  f.rbox(s, -1.38, 1.04, -0.04, 1.08, Y0, 0.02, stone);
  f.rbox(s, -1.38, -0.28, -1.34, 1.04, Y0, 0.02, stone);
  f.rbox(s, -0.08, -0.28, -0.04, 1.04, Y0, 0.02, stone);
  f.flat(g, -1.34, -0.28, -0.08, 1.04, Y0 + 0.0125, wc(P.water));
  // ring of palms around the lagoon
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const pu = vu + Math.cos(a) * 0.97, pv = vv + Math.sin(a) * 0.72;
    if (pu < -1.3 || pu > -0.16 || pv > 0.98 || pv < -0.28) continue;
    palm(c, pu, pv, 0.22 + 0.08 * c.rnd(110 + i), 110 + i * 7);
  }
  void m;

  resortFrontage(c, {
    pcU: 0.78, pcV0: 0.64, pcV1: 1.0, pcW: 0.56, fountains: [],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.85, colA: NEON.red, colB: NEON.amber, driveTo: -0.62,
    lights: [[-1.4, 1.38], [1.4, 0.2]], palmSkip: [[-0.7, 0.62]],
  });
}

/* --- 6. The Sphere ----------------------------------------------------------------------------- */
function casinoSphere(c: Ctx): void {
  const { f, s, m, wc, lot } = c;
  const [colA, colB] = SPHERE_LED[Math.min(SPHERE_LED.length - 1, Math.floor(lot.r(474) * SPHERE_LED.length))];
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
  const colFn = (i: number, j: number): RGB => {
    const noise = hash01(i * 7 + lot.tx, j * 13 + lot.ty, 476);
    if (c.on) {
      if (noise < 0.05) return rgb('#ffffff');
      return j % 4 < 2 ? colA : colB;
    }
    return wc(shade(mix(rgb('#43474f'), j % 2 === 0 ? colA : colB, 0.08), 0.9 + 0.1 * noise));
  };
  // The night shader gives every glowing cell the same strength (hue only), and a screen-sized blob of it blows out
  // in the bloom pass, so the LED skin is a lit/dark pattern: two glowing latitude bands per cycle, dark seams between.
  const litCell = (i: number, j: number): boolean => c.on && (j % 4 !== 1 || hash01(i * 5 + lot.tx, j * 3 + lot.ty, 477) < 0.3);
  const cellBat = (i: number, j: number): GeoBatch => (litCell(i, j) ? c.e : c.s);
  const cellCol = (i: number, j: number): RGB => (litCell(i, j) || !c.on ? colFn(i, j) : shade(colFn(i, j), 0.28));
  const em = (i: number, j: number): number => (litCell(i, j) ? 0.95 : 0);
  detail(f, () => bandedSphere(f, cellBat, pu, yc, pv, R, R, R, 24, 14, cellCol, em));
  farOnly(f, () => bandedSphere(f, cellBat, pu, yc, pv, R, R, R, 12, 6, cellCol, em));
  // faint halo ring and a beacon on top
  if (c.on) lightBeam(c, [pu, yc + R, pv], [pu, yc + R + 0.7, pv], 0.012, 0.02, BEAM_WHITE, 0.92);

  resortFrontage(c, {
    pcU: 0, pcV0: 1.0, pcV1: 1.32, pcW: 0.6, fountains: [[-1.1, 1.1, 0.12], [1.1, 1.1, 0.12]],
    pylonU: 1.17, pylonV: 1.24, pylonH: 0.8, colA, colB, driveTo: pv + podR - 0.04,
    lights: [[-1.4, 0.55], [1.4, 0.55]], palmSkip: [[0, 0.15]],
  });
}

export function buildNeonCasino(lot: Lot): void {
  const c = makeCtx(lot);
  resortPad(c);
  switch (casinoVariantFromRoll(lot.r(CASINO_VARIANT_SALT))) {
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
    case 'volcano':
      casinoVolcano(c);
      break;
    case 'sphere':
      casinoSphere(c);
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
