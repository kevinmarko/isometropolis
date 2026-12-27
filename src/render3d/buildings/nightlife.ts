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
import { getNynyCoasterSpec } from './ridePaths.ts';
import { buildGayBar } from './catalog/prideVenues.ts';
import { back, bikeRack, bins, cafeSet, downpipe, drums, left, menuBoard, palletStack, pilasters as wallRibs, right, roofDuct, roofVents, sideDoor, tub } from './tradeDressing.ts';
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
import { paint } from './civicKit.ts';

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
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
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

function glowCyl(c: Ctx, u: number, y: number, v: number, r: number, h: number, col: RGB, seg = 6, dayCol?: RGB, e = 0.95): void {
  if (c.on) c.f.cyl(c.e, u, y, v, r, h, col, seg, r, undefined, e);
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
      wall: brick, trim, roof: wc(rgb('#b4807a')), bayW: 0.15, wFrac: 0.5,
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
    // chalkboard sandwich sign + wrought-iron doorway fanlight canopy & balcony planter boxes
    f.box(c.s, u0 + 0.06, Y0, v1 + 0.075, 0.034, 0.05, 0.006, wc(P.timber));
    f.rbox(c.m, -0.088, v1 + 0.004, 0.088, v1 + 0.044, Y0 + 0.126, 0.007, P.steelDark);
    for (const pu of [u0 + 0.16, u1 - 0.16]) {
      f.box(c.s, pu, Y0 + gH + 0.022, v1 + 0.038, 0.056, 0.014, 0.018, wc(P.timber));
      f.box(c.s, pu, Y0 + gH + 0.036, v1 + 0.038, 0.048, 0.01, 0.014, wc(P.hedge));
    }
  });

  // Round the back and sides: stage door under an awning, drainpipes, bins, beer kegs and a roof water tank.
  sideDoor(f, right(u1), 0.12, Y0, wc(rgb('#3a2a26')), { canopy: awn });
  sideDoor(f, back(v0), -0.18, Y0, wc(rgb('#2d3a46')));
  downpipe(f, right(u1), -0.24, Y0, topY - 0.02);
  downpipe(f, back(v0), 0.3, Y0, topY - 0.02);
  bins(f, u1 + 0.055, 0.12, Y0, 1);
  drums(f, 0.18, v0 - 0.07, Y0, 3, wc(rgb('#a7aeb5')));
  detail(f, () => {
    const tu = u0 + 0.14, tv = v0 + 0.12;
    for (const du of [-0.032, 0.032]) for (const dv of [-0.032, 0.032]) f.box(c.m, tu + du, topY, tv + dv, 0.007, 0.05, 0.007, P.steelDark);
    f.cyl(c.s, tu, topY + 0.05, tv, 0.052, 0.072, wc(P.timber), 8);
    f.cyl(c.s, tu, topY + 0.122, tv, 0.056, 0.03, wc(shade(P.timber, 0.75)), 8, 0.006);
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
  const corrugated = wc(rgb('#3f8a96'));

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
    // Roof AC units and a tiny roof lantern + alley entrance rain eave & stacked beer crates
    hvac(f, um, v0 + 0.05, topY, 0.05, 0.035, 0.026);
    detail(f, () => {
      f.rbox(c.m, uA + 0.014, v1 + 0.002, uB - 0.014, v1 + 0.034, Y0 + 0.082, 0.006, corrugated);
      f.box(s, uA + 0.026, Y0, v1 + 0.022, 0.026, 0.022, 0.022, i % 2 === 0 ? wc(rgb('#c8503a')) : wc(rgb('#e6b83a')));
    });
  }
  // One long string of bulbs and lanterns slung across the alley mouth between two poles
  if (!c.boarded) {
    const fv = vFront + 0.056;
    for (const pu of [-total / 2 - 0.04, total / 2 + 0.04]) f.box(c.m, pu, Y0, fv, 0.006, 0.14, 0.006, P.steelDark);
    festoon(c, -total / 2 - 0.04, total / 2 + 0.04, fv, Y0 + 0.14, 12, 0.026, 0.008, [NEON.warmWhite, LANTERN_RED, NEON.amber]);
  }

  // Service alley behind the bars: crates, kegs, bins, drainpipes and back doors.
  for (const du of [-0.24, 0.02, 0.27]) {
    detail(f, () => {
      f.box(s, du, Y0, -hv + 0.08, 0.05, 0.028, 0.036, wc(rgb('#e6b83a')));
      f.box(s, du + 0.006, Y0 + 0.028, -hv + 0.08, 0.046, 0.026, 0.034, wc(rgb('#c8503a')));
    });
  }
  drums(f, 0.14, -hv + 0.085, Y0, 2, wc(rgb('#a7aeb5')));
  bins(f, -0.11, -hv + 0.085, Y0, 2);
  menuBoard(f, -total / 2 + 0.05, hv - 0.045, Y0);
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

  // Steady pure-hue glowing infinity pool slab (3.62) and a bar counter + lounge pergola & daybeds
  glowRbox(c, u1 - 0.24, v0 + 0.06, u1 - 0.05, v0 + 0.22, deckTop, 0.005, NEON.pool, 3.62, P.water);
  f.rbox(s, u0 + 0.05, v0 + 0.05, u0 + 0.24, v0 + 0.085, deckTop, 0.026, wc(P.timber), { top: wc(P.woodLight) });
  glowRbox(c, u0 + 0.054, v0 + 0.0855, u0 + 0.236, v0 + 0.0905, deckTop + 0.012, 0.006, c.n1);
  detail(f, () => {
    // timber pergola framing the rooftop bar + poolside loungers & corner planter
    for (const pu of [u0 + 0.055, u0 + 0.235]) f.box(c.m, pu, deckTop, v0 + 0.055, 0.007, 0.072, 0.007, P.steelDark);
    f.rbox(s, u0 + 0.048, v0 + 0.044, u0 + 0.242, v0 + 0.096, deckTop + 0.072, 0.008, wc(P.timber));
    for (const lu of [u1 - 0.2, u1 - 0.11]) f.box(s, lu, deckTop, v0 + 0.26, 0.048, 0.012, 0.028, wc(P.white));
    f.box(s, u0 + 0.06, deckTop, v1 - 0.06, 0.045, 0.018, 0.045, wc(P.concrete[2]));
    f.box(s, u0 + 0.06, deckTop + 0.018, v1 - 0.06, 0.036, 0.014, 0.036, wc(P.hedge));
  });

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
      wall, trim: wc(shade(P.limestone[3], 0.8)), roof: wc(rgb('#8a8ab8')), bayW: 0.1, wFrac: 0.6,
      shop: false, entrance: false, cornice: false, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  const wallTop = topY - 0.025;

  // Lobby: dark smoked glass by day, steady warm interior glow at night (2.75) under a neon-edged canopy
  f.face(c.g, 0, v1, 0, 1, -0.13, 0.13, Y0 + 0.012, Y0 + 0.078, wc(rgb('#465464')), c.on ? 2.75 : 0, 0.014);
  detail(f, () => {
    for (const du of [-0.045, 0.045]) f.box(c.m, du, Y0 + 0.012, v1 + 0.017, 0.006, 0.066, 0.006, P.steelDark);
  });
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
  const roofCol = wc(rgb('#54467a'));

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

  // Glowing portal doorway with a neon arch, cantilevered steel acoustic canopy & concrete wall pilasters
  const dw = 0.11;
  f.rbox(s, -dw - 0.012, v1 - 0.002, dw + 0.012, v1 + 0.02, Y0, 0.14, wc(DARK_STEEL));
  glowFace(c, 0, v1 + 0.02, 0, 1, -dw + 0.014, dw - 0.014, Y0 + 0.012, Y0 + 0.125, c.n1, 0.006, 0.92);
  glowBox(c, 0, Y0 + 0.142, v1 + 0.012, (dw + 0.012) * 2 + 0.01, 0.008, 0.008, c.n2);
  glowBox(c, -dw - 0.02, Y0 + 0.05, v1 + 0.012, 0.007, 0.09, 0.007, c.n2);
  glowBox(c, dw + 0.02, Y0 + 0.05, v1 + 0.012, 0.007, 0.09, 0.007, c.n2);
  detail(f, () => {
    // cantilevered steel entrance awning & rhythm pilasters breaking up the windowless facade
    f.rbox(c.m, -dw - 0.04, v1 + 0.004, dw + 0.04, v1 + 0.066, Y0 + 0.148, 0.01, DARK_STEEL);
    for (const pu of [u0 + 0.14, u1 - 0.14]) f.box(s, pu, Y0 + 0.03, v1 + 0.004, 0.024, H - 0.04, 0.01, wc(shade(wall, 0.85)));
    f.rbox(c.m, u0 + 0.14, v0 + 0.18, u0 + 0.3, v0 + 0.3, roofY, 0.044, P.steelDark);
  });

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
  detail(f, () => {
    // a light-up tile floor on the roof terrace
    for (const [k, col] of [c.n1, c.n2, NEON.amber].entries()) {
      paint(f, u0 + 0.1 + k * 0.1, v1 - 0.2, u0 + 0.18 + k * 0.1, v1 - 0.12, roofY + 0.0025, wc(shade(col, 0.82)));
      paint(f, u0 + 0.1 + k * 0.1, v1 - 0.1, u0 + 0.18 + k * 0.1, v1 - 0.04, roofY + 0.0025, wc(shade(k === 1 ? c.n1 : c.n2, 0.7)));
    }
  });

  // Flanks and back of the box: concrete ribs, fire exits, drainpipes, roof ducting and a smokers' yard.
  for (const sd of [-1, 1]) {
    const w = sd > 0 ? right(u1) : left(u0);
    wallRibs(f, w, v0 + 0.06, v1 - 0.06, Y0 + 0.03, Y0 + H - 0.02, 4, wc(shade(wall, 0.85)), 0.026);
    sideDoor(f, w, 0.02, Y0, wc(rgb('#8c2f36')), { canopy: wc(DARK_STEEL) });
  }
  wallRibs(f, back(v0), u0 + 0.06, u1 - 0.06, Y0 + 0.03, Y0 + H - 0.02, 6, wc(shade(wall, 0.85)), 0.026);
  downpipe(f, back(v0), -(u1 - 0.14), Y0, Y0 + H);
  downpipe(f, back(v0), u1 - 0.14, Y0, Y0 + H);
  roofDuct(f, 0.16, v0 + 0.24, u1 - 0.1, v0 + 0.31, roofY, wc(rgb('#8d949c')));
  roofVents(f, roofY, [[-0.18, v0 + 0.26], [-0.02, v0 + 0.22], [u1 - 0.12, 0.02]], wc(rgb('#9aa3ac')));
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
      wall: wine, trim: gold, roof: wc(rgb('#b8745e')), bayW: 0.14, wFrac: 0.5,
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
  f.face(c.g, 0, v1, 0, 1, -mw * 0.36, mw * 0.36, Y0 + 0.016, my - 0.008, wc(rgb('#4d4640')), c.on ? 2.78 : 0, 0.012);
  detail(f, () => {
    for (const du of [-mw * 0.14, mw * 0.14]) f.box(c.m, du, Y0 + 0.012, v1 + 0.016, 0.007, my - Y0 - 0.02, 0.008, gold);
  });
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

  // Stage door, poster cases on the side walls, drainpipes, scenery flats and bins round the back.
  sideDoor(f, right(u1), 0.06, Y0, wc(rgb('#3a1c22')), { canopy: gold });
  detail(f, () => {
    for (const sd of [-1, 1]) {
      const u = sd > 0 ? u1 : u0;
      for (const [pv, col] of [[v1 - 0.13, rgb('#e8b04a')], [v1 - 0.29, rgb('#4f86a6')]] as const) {
        f.face(s, u, pv, sd, 0, -0.04, 0.04, Y0 + 0.028, Y0 + 0.13, gold, 0, 0.0065);
        f.face(s, u, pv, sd, 0, -0.033, 0.033, Y0 + 0.035, Y0 + 0.123, wc(col), 0, 0.011);
      }
    }
    for (const [fu, col] of [[-0.3, rgb('#5f7f9a')], [-0.22, rgb('#9a5f7f')]] as const) {
      f.box(s, fu, Y0, v0 - 0.022, 0.07, 0.1, 0.008, wc(col));
    }
  });
  downpipe(f, back(v0), -(u1 - 0.06), Y0, topY - 0.02);
  downpipe(f, back(v0), u1 - 0.06, Y0, topY - 0.02);
  sideDoor(f, back(v0), 0, Y0, wc(rgb('#2d3a46')));
  bins(f, u1 * 0.55, v0 - 0.045, Y0, 2);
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
  detail(f, () => {
    // a brick-laid aisle with lighter bands down the middle of the market
    const av0 = -hv + 0.29, av1 = gv - 0.06, bands = 7, step = (av1 - av0) / bands;
    for (let k = 0; k < bands; k++) paint(f, -poleU * 0.72, av0 + k * step, poleU * 0.72, av0 + (k + 0.82) * step, Y0 + 0.0025, wc(rgb(k % 2 ? '#b9785a' : '#a4604a')));
  });

  // Food carts and folding tables fill the sides and forecourt, so the square reads as a crowd's place.
  const carts: ReadonlyArray<readonly [number, number, RGB]> = [
    [-hu + 0.17, -0.42, rgb('#d9482f')], [-hu + 0.17, 0.08, rgb('#2f8f5b')], [hu - 0.17, -0.18, rgb('#e0a62e')], [hu - 0.17, 0.34, rgb('#2f6fb3')],
  ];
  for (const [cu, cv, col] of carts) {
    detail(f, () => {
      f.box(s, cu, Y0 + 0.014, cv, 0.11, 0.045, 0.07, wc(rgb('#cfd3d6')), { top: wc(P.woodLight) });
      for (const du of [-0.038, 0.038]) f.box(s, cu + du, Y0, cv, 0.014, 0.02, 0.08, wc(P.steelDark));
      for (const du of [-0.05, 0.05]) f.box(c.m, cu + du, Y0 + 0.059, cv, 0.005, 0.055, 0.005, P.steelDark);
      f.hip(s, cu, Y0 + 0.114, cv, 0.14, 0.1, 0.028, wc(col));
    });
  }
  for (const [tu, tv, col] of [[-0.56, 0.52, rgb('#c84c36')], [0.56, 0.6, rgb('#3f82c4')], [-hu + 0.19, 0.5, rgb('#3f9a52')], [hu - 0.19, -0.6, rgb('#c84c36')]] as const) {
    cafeSet(f, tu, tv, Y0, wc(P.white), wc(col));
  }
  bins(f, -hu + 0.09, hv - 0.11, Y0, 2);
  bins(f, hu - 0.19, hv - 0.11, Y0, 2);
  palletStack(f, hu - 0.13, -hv + 0.14, Y0, 2, wc(rgb('#c8a86e')));
  drums(f, -hu + 0.13, -hv + 0.14, Y0, 3, wc(rgb('#3f82c4')));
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
/** How far a beam's soft edge reaches past its bright middle. */
const BEAM_SOFTNESS = 2.6;
/** Beam brightness along its length as [from, brightness, to, brightness]: strong at the lamp, gone at the tip. */
const BEAM_FADE: ReadonlyArray<readonly [number, number, number, number]> = [[0, 0.62, 0.4, 0.26], [0.4, 0.26, 1, 0]];

/**
 * A searchlight beam from `a` to `b`: see-through, bright down the middle with soft edges, widening and fading to
 * nothing at the tip. Two crossed sheets so it reads from every camera turn. Nothing when unpowered; gone by day.
 * `wa` / `wb` are the half-widths of the bright part at each end; `e` is the strength.
 */
function lightBeam(c: Ctx, a: V3, b: V3, wa: number, wb: number, col: RGB, e = 0.9): void {
  const bat = c.f.b.beam;
  if (!c.on || !bat) return;
  const { f } = c;
  const dim = (k: number): RGB => [col[0] * k * e, col[1] * k * e, col[2] * k * e];
  const off: RGB = [0, 0, 0];
  for (const [du, dv] of [[1, 0], [0, 1]]) {
    // point `t` of the way up, `s` half-widths to one side
    const at = (t: number, s: number): V3 => {
      const w = (wa + (wb - wa) * t) * BEAM_SOFTNESS * s;
      return f.p(a[0] + (b[0] - a[0]) * t + du * w, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t + dv * w);
    };
    for (const [t0, k0, t1, k1] of BEAM_FADE) {
      const lo = dim(k0), hi = dim(k1);
      bat.quadShade(at(t0, -1), at(t0, 0), at(t1, 0), at(t1, -1), off, lo, hi, off);
      bat.quadShade(at(t0, 0), at(t0, 1), at(t1, 1), at(t1, 0), lo, off, off, hi);
    }
  }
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
    const len = 2.0 + 0.8 * c.rnd(k + i);
    const du = -Math.sign(u || 1) * (0.25 + 0.35 * c.rnd(k + 5 + i));
    const dv = -Math.sign(v || 1) * (0.1 + 0.3 * c.rnd(k + 9 + i));
    const tu = Math.max(-hu + 0.06, Math.min(hu - 0.06, u + du));
    const tv = Math.max(-hv + 0.06, Math.min(hv - 0.06, v + dv));
    lightBeam(c, [u, y + 0.04, v], [tu, y + len, tv], 0.011, 0.07, BEAM_WHITE, 0.85);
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

/** Luxor's stepped hotel towers: five setback tiers of bronze glass with discrete guest-room windows and a gold cap (22-storey East / West towers). */
function luxorTower(c: Ctx, u: number, v: number, k: number): void {
  const { f, g, m, wc } = c;
  const tierH = 0.21;
  let y = Y0;
  for (let i = 0; i < 5; i++) {
    const half = 0.22 - i * 0.032;
    f.rbox(g, u - half, v - half, u + half, v + half, y, tierH, wc(shade(rgb('#5b4a30'), 0.94 + 0.03 * i)), { top: wc(rgb('#cdb784')) });
    // Discrete hotel guest-room windows (sleek bronze glass by day, warm twinkling rooms at night)
    for (let side = 0; side < 4; side++) {
      roomWindows(c, u - half, v - half, u + half, v + half, side, y + 0.03, 2, tierH * 0.44, k + i * 7 + side, { bays: Math.max(2, 4 - Math.floor(i / 2)), wFrac: 0.52, winH: 0.036 });
    }
    // Crisp gold setback trim band crowning each ziggurat step
    f.rbox(m, u - half - 0.004, v - half - 0.004, u + half + 0.004, v + half + 0.004, y + tierH - 0.012, 0.01, wc(P.gold));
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

  // Great Sphinx facing the street: carved limestone body, striped blue-and-gold Nemes headdress, uraeus cobra crest & oasis reflecting pool
  const sand = wc(SAND), sandDk = wc(shade(SAND, 0.86));
  const su = -0.5, sv0 = 0.52;
  // Stepped sandstone pedestal & turquoise oasis reflecting moat framing the Sphinx
  f.rbox(s, su - 0.18, sv0 - 0.05, su + 0.18, sv0 + 0.48, Y0, 0.016, sandDk);
  f.flat(g, su - 0.155, sv0 - 0.025, su + 0.155, sv0 + 0.455, Y0 + 0.0175, wc(P.water));
  const spY = Y0 + 0.018;
  f.rbox(s, su - 0.11, sv0, su + 0.11, sv0 + 0.3, spY, 0.1, sand, { top: sandDk });
  f.rbox(s, su - 0.05, sv0 + 0.24, su + 0.05, sv0 + 0.33, spY + 0.1, 0.1, sand, { top: sandDk });
  // Royal blue-and-gold striped Nemes headdress + uraeus cobra brow crest
  f.rbox(s, su - 0.078, sv0 + 0.235, su + 0.078, sv0 + 0.335, spY + 0.148, 0.048, wc(rgb('#265296')), { top: wc(P.gold) });
  detail(f, () => {
    f.box(m, su, spY + 0.168, sv0 + 0.34, 0.148, 0.012, 0.008, wc(P.gold));
    f.box(m, su, spY + 0.196, sv0 + 0.336, 0.022, 0.032, 0.014, wc(P.gold));
    // Pharaoh ceremonial beard & Sphinx chest shrine
    f.box(m, su, spY + 0.105, sv0 + 0.338, 0.02, 0.042, 0.014, wc(P.gold));
    f.box(s, su, spY, sv0 + 0.34, 0.06, 0.045, 0.04, sandDk, { top: wc(P.gold) });
    if (c.on) {
      glowBox(c, su - 0.12, spY + 0.005, sv0 + 0.36, 0.018, 0.014, 0.018, NEON.amber, 0.9, P.gold);
      glowBox(c, su + 0.12, spY + 0.005, sv0 + 0.36, 0.018, 0.014, 0.018, NEON.amber, 0.9, P.gold);
    }
  });
  f.rbox(s, su - 0.09, sv0 + 0.3, su - 0.05, sv0 + 0.44, spY, 0.032, sand, { top: sandDk });
  f.rbox(s, su + 0.05, sv0 + 0.3, su + 0.09, sv0 + 0.44, spY, 0.032, sand, { top: sandDk });
  // Avenue of miniature Sandstone Sphinx pedestals leading from the obelisk to the pylon gate
  detail(f, () => {
    for (const av of [0.58, 0.78]) {
      f.box(s, 0.08, Y0, av, 0.055, 0.042, 0.08, sandDk, { top: wc(P.gold) });
      f.box(s, 0.08, Y0 + 0.042, av + 0.01, 0.036, 0.032, 0.048, sand);
    }
  });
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
  // Dressed Tuscan Pool Courtyard & Vaulted Gallery Skylight on the central Bellagio podium roof
  f.rbox(s, -0.52, -0.82, 0.52, -0.26, podTop + 0.002, 0.018, wc(rgb('#efe6d2')));
  f.flat(g, -0.46, -0.76, 0.46, -0.32, podTop + 0.022, wc(rgb('#3899b5')));
  detail(f, () => {
    for (const cu2 of [-0.52, 0.52]) {
      f.box(s, cu2, podTop + 0.02, -0.54, 0.05, 0.038, 0.16, wc(rgb('#f4ead2')), { top: wc(P.terracotta) });
    }
    f.cyl(s, -0.34, podTop + 0.02, -0.28, 0.028, 0.05, wc(rgb('#356638')), 6, 0.008);
    f.cyl(s, 0.34, podTop + 0.02, -0.28, 0.028, 0.05, wc(rgb('#356638')), 6, 0.008);
  });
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
  // Curved Tuscan-glass tower window bands: sleek dark tinted glass by day (no baked cream stripes), warm champagne hotel glow at night
  for (let fl = 1; fl < floors; fl++) {
    const y0f = Y0 + fl * fh + 0.02, y1f = Y0 + fl * fh + fh * 0.52;
    const isLit = c.on && c.rnd(60 + fl) <= c.lit * 0.85 + 0.12;
    if (isLit) {
      for (let i = 0; i < outer.length - 1; i++) {
        const [au, av] = outer[i], [bu, bv] = outer[i + 1];
        const segLit = c.rnd(90 + fl * 11 + i) < 0.68;
        const mu = (au + bu) / 2, mv = (av + bv) / 2;
        const du = mu - centre[0], dv = mv - centre[1], d = Math.hypot(du, dv) || 1;
        const pu = (du / d) * 0.004, pv = (dv / d) * 0.004;
        if (segLit) {
          f.quad(g, [au + pu, y0f, av + pv], [bu + pu, y0f, bv + pv], [bu + pu, y1f, bv + pv], [au + pu, y1f, av + pv], wc(rgb('#4d5863')), 0.62);
        } else {
          f.quad(g, [au + pu, y0f, av + pv], [bu + pu, y0f, bv + pv], [bu + pu, y1f, bv + pv], [au + pu, y1f, av + pv], wc(rgb('#253545')), 0);
        }
      }
    } else {
      arcPanel(c, outer, centre, y0f, y1f, c.wc(rgb('#253545')), 0.004);
    }
  }
  arcStrips(c, outer, centre, towerTop - 0.05, towerTop - 0.02, GOLD_HOT, 0.004);
  arcStrips(c, outer, centre, Y0 + 0.01, Y0 + 0.03, GOLD_HOT, 0.004);
  // curtain-wall detailing: white mullion fins, a pale spandrel ledge every third floor, terracotta penthouse & rooftop plant
  detail(f, () => {
    arcFins(c, outer, centre, Y0 + 0.03, towerTop - Y0 - 0.09, c.wc(rgb('#d4dbe0')), 0.007);
    for (let fl = 3; fl < floors; fl += 3) arcPanel(c, outer, centre, Y0 + fl * fh - 0.008, Y0 + fl * fh + 0.004, c.wc(rgb('#c9d1d6')), 0.011);
    for (const [pu, pv] of [[-1.0, -1.3], [-0.5, -1.06], [0.5, -1.06], [1.0, -1.3]] as UV[]) hvac(f, pu, pv, towerTop, 0.09, 0.07, 0.03);
  });
  roofBoard(c, 0, -0.99, towerTop, 0.7, 0.1, NEON.amber, NEON.warmWhite, 40);

  // great lake with coping and choreographed multi-tier fan fountain plumes
  const lu0 = -1.38, lu1 = 0.62, lv0 = 0.12, lv1 = 1.08, cp = 0.05;
  const stone = wc(P.limestone[2]);
  f.rbox(s, lu0, lv0, lu1, lv0 + cp, Y0, 0.02, stone);
  f.rbox(s, lu0, lv1 - cp, lu1, lv1, Y0, 0.02, stone);
  f.rbox(s, lu0, lv0 + cp, lu0 + cp, lv1 - cp, Y0, 0.02, stone);
  f.rbox(s, lu1 - cp, lv0 + cp, lu1, lv1 - cp, Y0, 0.02, stone);
  f.flat(g, lu0 + cp, lv0 + cp, lu1 - cp, lv1 - cp, Y0 + 0.0125, wc(P.water));
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 9; i++) {
      const ju = lu0 + 0.2 + ((lu1 - lu0 - 0.4) * i) / 8;
      const jv = 0.42 + row * 0.36;
      const jh = 0.08 + 0.14 * (0.5 + 0.5 * Math.sin(i * 0.9 + row * 1.7));
      // Sculpted tapering water plumes visible by day, steady pure-hue illuminated at night (3.82 / 2.82)
      f.cyl(c.on ? c.e : s, ju, Y0 + 0.014, jv, 0.022, jh, c.on ? JET_WHITE : wc(rgb('#d8e8f0')), 6, 0.004, undefined, c.on ? 3.82 : 0);
      if (c.on && i % 2 === 0) {
        f.cyl(c.e, ju, Y0 + 0.014, jv, 0.036, 0.008, NEON.warmWhite, 6, 0.03, undefined, 2.82);
      }
    }
  }
  for (let i = 0; i < 6; i++) f.cyl(s, lu0 + 0.2 + ((lu1 - lu0 - 0.4) * i) / 5, Y0 + 0.02, lv1 - 0.025, 0.012, 0.05, stone, 6);

  // the Conservatory & Botanical Gardens: a glass pavilion with copper ridge trusses and lush blooming gardens
  {
    const cu0 = 0.78, cu1 = 1.3, cv0 = -0.08, cv1 = 0.4;
    f.rbox(s, cu0, cv0, cu1, cv1, Y0, 0.02, wc(rgb('#efe6d2')));
    f.rbox(g, cu0 + 0.02, cv0 + 0.02, cu1 - 0.02, cv1 - 0.02, Y0 + 0.02, 0.15, wc(rgb('#a9c9c4')), { top: wc(rgb('#c8e0dc')), e: c.on ? 0.48 : 0 });
    f.gable(g, (cu0 + cu1) / 2, Y0 + 0.17, (cv0 + cv1) / 2, cu1 - cu0 - 0.02, cv1 - cv0 - 0.02, 0.09, wc(rgb('#bcd8d2')), true, 0);
    detail(f, () => {
      for (const ribU of [cu0 + 0.1, (cu0 + cu1) / 2, cu1 - 0.1]) {
        f.box(m, ribU, Y0 + 0.02, cv1 - 0.015, 0.008, 0.15, 0.01, wc(P.copperDark));
      }
    });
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
  // Glowing Eiffel Tower restaurant glass pod on the 2nd observation deck (Jules Verne / Eiffel Tower Restaurant)
  detail(f, () => {
    const rHalf = lv[2].h * 0.72;
    f.rbox(c.g, cu - rHalf, cv - rHalf, cu + rHalf, cv + rHalf, Y0 + lv[2].y + 0.02, 0.055, c.wc(rgb('#4d5866')), { e: c.on ? 0.72 : 0 });
    f.rbox(m, cu - rHalf - 0.006, cv - rHalf - 0.006, cu + rHalf + 0.006, cv + rHalf + 0.006, Y0 + lv[2].y + 0.075, 0.01, iron);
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
  // Mon Ami Gabi Parisian boulevard bistro terrace: striped red-and-cream awnings, bistro tables & warm string lights
  detail(f, () => {
    const deckU0 = -0.82, deckU1 = -0.22, deckV0 = 0.04, deckV1 = 0.42;
    f.rbox(s, deckU0, deckV0, deckU1, deckV1, Y0, 0.014, wc(rgb('#8c6848')));
    for (let i = 0; i < 3; i++) {
      const tu = deckU0 + 0.1 + i * 0.2;
      f.box(s, tu, Y0 + 0.082, deckV0 + 0.06, 0.16, 0.012, 0.1, i % 2 === 0 ? wc(rgb('#a83232')) : wc(rgb('#f0e8d4')));
      f.cyl(m, tu, Y0 + 0.014, deckV0 + 0.24, 0.018, 0.026, wc(P.limestone[2]), 6);
      f.cyl(s, tu, Y0 + 0.068, deckV0 + 0.24, 0.052, 0.016, i % 2 === 0 ? wc(rgb('#b83834')) : wc(rgb('#efe6d2')), 6, 0.008);
      if (c.on) {
        f.box(c.e, tu, Y0 + 0.095, deckV0 + 0.2, 0.012, 0.012, 0.012, NEON.amber, { e: 0.9 });
      }
    }
  });
  for (const [lu, lv] of [[-0.5, 1.12], [0.5, 1.12], [-1.05, 0.9], [1.05, 0.9]]) lampPost(f, lu, lv, Y0, 0.12, c.on);

  // the half-scale Eiffel Tower stands astride the casino: its back legs pass down through the roof, as in the real resort
  eiffel(c, 0, -0.55);
  // the 34-storey hotel tower, with an ornate clock surround and gilded finial under its mansard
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
    const mt2 = mansard(f, 0.52, -1.36, 1.1, -0.96, tt, 0.09, wc(P.slate), litFor(c), c.seed + 19);
    f.cyl(m, 0.81, mt2, -1.16, 0.007, 0.08, wc(P.gold), 5, 0.001);
    f.box(s, 0.81, tt - 0.255, -0.955, 0.125, 0.125, 0.014, wc(P.limestone[2]));
    glowCyl(c, 0.81, tt - 0.2, -0.945, 0.05, 0.006, NEON.warmWhite, 12, rgb('#e8e0c8'), 2.86);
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
    // Classical Roman rooftop mechanical pavilion & urns crowning the second tower
    f.rbox(s, -1.12, -1.22, -0.8, -1.0, tw2 + 0.002, 0.045, marble, { top: shade(marble, 0.9) });
    urn(c, -1.14, -0.96, tw2, 0.95);
    urn(c, -0.78, -0.96, tw2, 0.95);
  }
  // Garden of the Gods Pool Oasis on the east podium terrace: circular colonnaded turquoise Temple Pool & Roman cabanas
  {
    const poolU = 0.84, poolV = -0.92;
    f.cyl(s, poolU, podTop + 0.002, poolV, 0.29, 0.02, marble, 14);
    f.cyl(c.g, poolU, podTop + 0.016, poolV, 0.24, 0.01, wc(rgb('#3899b5')), 14);
    detail(f, () => {
      // Swim-up Roman rotunda temple pavilion rising at the center of the turquoise pool
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        f.cyl(s, poolU + Math.cos(a) * 0.085, podTop + 0.024, poolV + Math.sin(a) * 0.085, 0.011, 0.078, marble, 6);
      }
      f.cyl(m, poolU, podTop + 0.102, poolV, 0.105, 0.016, gold, 10);
      f.dome(m, poolU, podTop + 0.118, poolV, 0.088, gold, 10, 4, 0.8);
      if (c.on) {
        f.cyl(c.e, poolU, podTop + 0.026, poolV, 0.055, 0.014, NEON.amber, 8, 0.05, undefined, 0.88);
      }
    });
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

/** One bronze-glass tower: stacked slabs that step in slightly, sleek discrete guest-room windows on the sides and back, and an architectural gold fin crown. Returns its roof height. */
function rwTower(c: Ctx, u0: number, v0: number, u1: number, v1: number, floors: number, fh: number, y0: number, k: number): number {
  const { f, g, s, m, wc } = c;
  const glass = wc(rgb('#58472e')), glassHi = wc(rgb('#705c38'));
  let y = y0;
  for (let i = 0; i < floors; i++) {
    const inset = 0.012 * Math.floor(i / 7);
    f.rbox(g, u0 + inset, v0 + inset, u1 - inset, v1 - inset, y, fh, i % 2 === 0 ? glass : glassHi, { top: wc(rgb('#d9c28a')) });
    y += fh;
  }
  const top = y;
  // Sleek discrete guest-room windows on back and sides (glossy bronze glass by day, twinkling rooms at night)
  detail(f, () => {
    for (let side of [1, 2, 3]) {
      roomWindows(c, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, side, y0 + fh, floors - 2, fh, k + side * 19, {
        bays: side === 2 ? 5 : 3, wFrac: 0.56, winH: fh * 0.44,
      });
    }
  });
  glowRbox(c, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, top - 0.02, 0.016, GOLD_HOT, 0.95, P.gold);
  // Crown penthouse, twin architectural gold fins & rooftop mechanical chillers
  f.rbox(s, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, top, 0.042, wc(rgb('#3a3d46')), { top: wc(P.flatRoof[1]) });
  detail(f, () => {
    const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
    f.box(m, u0 + 0.04, top, mv, 0.014, 0.09, (v1 - v0) * 0.72, wc(P.gold));
    f.box(m, u1 - 0.04, top, mv, 0.014, 0.09, (v1 - v0) * 0.72, wc(P.gold));
    hvac(f, mu, mv, top + 0.042, 0.12, 0.09, 0.032);
  });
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
  // Asian-inspired gold-roofed pavilions & Resorts World Infinity Pool Deck dressing the podium roof
  f.rbox(s, -0.82, -0.68, 0.56, -0.22, podTop + 0.002, 0.018, wc(rgb('#d8d4cc')));
  f.flat(c.g, -0.76, -0.62, 0.5, -0.28, podTop + 0.022, wc(rgb('#3899b5')));
  detail(f, () => {
    for (const [pu, pv] of [[-1.15, 0.0], [0.88, 0.0]] as UV[]) {
      f.rbox(s, pu - 0.1, pv - 0.1, pu + 0.1, pv + 0.1, podTop, 0.07, wc(rgb('#7a1f26')), { top: wc(P.gold) });
      f.hip(m, pu, podTop + 0.07, pv, 0.26, 0.26, 0.1, wc(P.gold));
      glowBox(c, pu, podTop + 0.17, pv, 0.02, 0.02, 0.02, GOLD_HOT, 1, P.gold);
      if (c.on) glowRbox(c, pu - 0.11, pv - 0.11, pu + 0.11, pv + 0.11, podTop + 0.068, 0.008, NEON.red, 0.92, P.gold);
    }
    // Poolside luxury cabanas, skylight atrium & rooftop HVAC
    for (const cu2 of [-0.54, -0.14, 0.26]) {
      f.box(s, cu2, podTop + 0.02, -0.71, 0.12, 0.04, 0.07, wc(rgb('#ece6da')), { top: wc(P.gold) });
    }
    if (c.on) glowRbox(c, -0.76, -0.29, 0.5, -0.275, podTop + 0.022, 0.008, colB, 0.88, P.white);
    hvac(f, 0.86, -0.56, podTop, 0.16, 0.14, 0.036);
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
  // low entertainment hall behind, dressed with silver acoustic skylight louvers & elevated pedestrian skybridge to the Sphere
  const hallTop = windowedBlock(
    f, -1.3, -1.4, 1.3, -1.12, Y0, 2,
    {
      wall: wc(rgb('#cfd2d8')), trim: wc(rgb('#8d939e')), roof: wc(P.flatRoof[2]), bayW: 0.16, wFrac: 0.6,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  detail(f, () => {
    // Silver acoustic louver fins & rooftop plant on the rear entertainment hall
    for (let i = 0; i < 6; i++) {
      const lu = -1.05 + i * 0.42;
      f.box(m, lu, hallTop + 0.004, -1.26, 0.26, 0.024, 0.16, wc(P.steel));
    }
    // Elevated futuristic glass pedestrian skybridge linking rear hall to the Sphere podium (Venetian-Sphere bridge)
    f.rbox(c.g, -0.14, -1.12, 0.14, -0.78, Y0 + FLOOR_H * 1.15, 0.075, wc(rgb('#4d6278')), { e: c.on ? 0.56 : 0 });
    f.rbox(m, -0.15, -1.12, 0.15, -0.78, Y0 + FLOOR_H * 1.15 - 0.012, 0.012, P.steelDark);
    f.rbox(m, -0.15, -1.12, 0.15, -0.78, Y0 + FLOOR_H * 1.15 + 0.075, 0.012, wc(P.steel));
    // Radial futuristic LED paving spokes & illuminated perimeter bollards ringing the Sphere plaza
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const bu = pu + Math.cos(a) * (podR - 0.06);
      const bv = pv + Math.sin(a) * (podR - 0.06);
      f.cyl(m, bu, Y0 + 0.06, bv, 0.012, 0.055, P.steelDark, 6);
      if (c.on) {
        f.cyl(c.e, bu, Y0 + 0.115, bv, 0.014, 0.016, i % 2 === 0 ? colA : colB, 6, 0.014, undefined, 0.92);
      }
    }
  });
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
  // Bora Bora Lagoon Pool Deck & Rock Stage dressing the Hard Rock podium roof
  f.rbox(s, -1.15, -0.44, -0.12, -0.06, podTop + 0.002, 0.016, wc(rgb('#d8d0c2')));
  f.flat(g, -1.09, -0.39, -0.18, -0.11, podTop + 0.02, wc(rgb('#3899b5')));
  detail(f, () => {
    for (const cu2 of [-0.95, -0.62, -0.3]) {
      f.box(s, cu2, podTop + 0.018, -0.42, 0.11, 0.036, 0.055, wc(rgb('#f0e8d8')), { top: wc(rgb('#b8343c')) });
    }
    hvac(f, 1.0, -0.3, podTop, 0.16, 0.14, 0.036);
    if (c.on) glowRbox(c, -1.09, -0.125, -0.18, -0.11, podTop + 0.02, 0.008, NEON.cyan, 0.88, P.white);
  });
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
  // Sleek dark glass guest-room ribbons on both broad faces (rich crimson glass by day, warm twinkling suites at night)
  detail(f, () => {
    for (let i = 1; i < GUITAR_FLOORS; i++) {
      const y = Y0 + i * GUITAR_FLOOR_H + 0.018;
      const t = tOf(y);
      if (t >= GUITAR_HEAD_T) break;
      const hw = guitarHalfWidth(t) - 0.04, d = depthAt(t);
      const litFloor = c.on && c.rnd(60 + i) <= c.lit * 0.85 + 0.12;
      for (const side of [-1, 1]) {
        f.box(g, 0, y, vMid + side * (d + 0.0045), hw * 2 * 0.7, GUITAR_FLOOR_H * 0.4, 0.006, wc(litFloor ? rgb('#464e58') : rgb('#242f3b')), litFloor ? { e: 0.65 } : {});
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
  // headstock: tuning pegs on both edges and the signature 6 vertical "guitar string" sky-beams shooting upward at night
  const yh = yAt(GUITAR_HEAD_T);
  const hh = top - yh;
  for (const side of [-1, 1]) for (let k = 0; k < 3; k++) glowBox(c, side * 0.225, yh + hh * (0.2 + 0.28 * k), vMid, 0.05, 0.035, 0.05, GOLD_HOT, 0.95, P.gold);
  if (c.on) {
    for (let k = 0; k < 6; k++) {
      const su = -0.1 + (0.2 * k) / 5;
      lightBeam(c, [su, top, vMid], [su, top + 0.72, vMid], 0.007, 0.011, k === 0 || k === 5 ? NEON.red : BEAM_WHITE, 0.92);
    }
  } else {
    f.cyl(m, 0, top, vMid, 0.01, 0.12, c.wc(P.steelDark), 5, 0.005);
  }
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

/* --- 8. The Venetian: Campanile, Doge's Palace, Rialto Bridge & Grand Canal --------------------- */
function casinoVenetian(c: Ctx): void {
  const { f, s, g, m, wc, lot } = c;
  const colA = NEON.amber, colB = GOLD_HOT;
  const cream = wc(tintCol(lot, rgb('#efe2c6'), 466));
  const dogePink = wc(rgb('#e6b8ad'));
  const terra = wc(P.terracotta);
  const gold = wc(P.gold);
  const marble = wc(MARBLE);
  const darkRoof = wc(rgb('#54504a'));

  // Rear 36-storey Renaissance hotel tower: central block + two stepped flanking wings (0.04 gap avoids coplanar faces)
  const coreFloors = lot.level >= 3 ? 14 : 12;
  const wingFloors = lot.level >= 3 ? 11 : 9;
  const coreTop = windowedBlock(
    f, -0.84, -1.36, 0.84, -0.78, Y0, coreFloors,
    {
      wall: cream, trim: gold, roof: darkRoof, bayW: 0.14, wFrac: 0.56, floorH: FLOOR_H * 0.96,
      shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  f.hip(s, 0, coreTop, -1.07, 1.68, 0.58, 0.13, terra);
  // Classical Venetian pilasters & gold cornice band on main tower
  pilasters(c, bayStops(-0.84, 0.84, 0.14, (k) => k % 3 === 0), -0.78, Y0 + 0.24, coreTop - 0.045, marble, 0.018);
  glowRbox(c, -0.84, -0.778, 0.84, -0.77, coreTop - 0.03, 0.012, GOLD_HOT, 0.92, P.gold);
  roofBoard(c, 0, -0.88, coreTop + 0.08, 0.68, 0.1, colA, NEON.warmWhite, 760);

  for (const side of [-1, 1]) {
    const wu0 = side < 0 ? -1.26 : 0.88;
    const wu1 = side < 0 ? -0.88 : 1.26;
    const wt = windowedBlock(
      f, wu0, -1.22, wu1, -0.84, Y0, wingFloors,
      {
        wall: wc(shade(cream, 0.96)), trim: gold, roof: darkRoof, bayW: 0.13, wFrac: 0.54, floorH: FLOOR_H * 0.96,
        shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
        lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
      },
      c.seed + (side < 0 ? 11 : 19)
    );
    f.hip(s, (wu0 + wu1) / 2, wt, -1.03, wu1 - wu0, 0.38, 0.09, terra);
    glowRbox(c, wu0 + 0.01, -0.838, wu1 - 0.01, -0.83, wt - 0.025, 0.01, GOLD_HOT, 0.9, P.gold);
    urn(c, side < 0 ? wu0 + 0.04 : wu1 - 0.04, -0.86, wt, 1.0);
  }

  // Doge's Palace Venetian-Gothic arcade frontage (pink-white stone, open ground colonnade, dressed terrace roof & urns)
  const podTop = windowedBlock(
    f, -1.2, -0.68, 0.66, -0.18, Y0, 2,
    {
      wall: dogePink, trim: marble, roof: wc(rgb('#786c60')), bayW: 0.16, wFrac: 0.52, floorH: FLOOR_H * 1.15,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed + 31
  );
  // White marble loggia columns & pointed Gothic arcade spandrels along Doge's Palace street face
  for (let i = 0; i < 10; i++) {
    const cu = -1.14 + (1.74 * i) / 9;
    f.cyl(s, cu, Y0, -0.13, 0.016, 0.15, marble, 6);
  }
  f.rbox(s, -1.2, -0.16, 0.66, -0.105, Y0 + 0.15, 0.024, marble, { top: shade(marble, 0.92) });
  glowRbox(c, -1.18, -0.102, 0.64, -0.095, Y0 + 0.154, 0.012, colA);
  // Dressed Doge's Palace 5th facade: glazed Grand Canal Shoppes skylight barrel (steady 2.52, no occluded inner box)
  f.rbox(s, -0.96, -0.56, 0.34, -0.32, podTop + 0.002, 0.026, marble);
  {
    const su0 = -0.93, su1 = 0.31, sv0 = -0.54, sv1 = -0.34, smv = -0.44, sy0 = podTop + 0.028, sy1 = sy0 + 0.072;
    const skCol = c.on ? wc(rgb('#587684')) : wc(rgb('#9ec2cc'));
    const skE = c.on ? 2.52 : 0;
    f.quad(g, [su0, sy0, sv1], [su1, sy0, sv1], [su1, sy1, smv], [su0, sy1, smv], skCol, skE);
    f.quad(g, [su1, sy0, sv0], [su0, sy0, sv0], [su0, sy1, smv], [su1, sy1, smv], skCol, skE);
    f.tri(g, [su0, sy0, sv0], [su0, sy0, sv1], [su0, sy1, smv], skCol, skE);
    f.tri(g, [su1, sy0, sv1], [su1, sy0, sv0], [su1, sy1, smv], skCol, skE);
  }
  detail(f, () => {
    for (let i = 0; i < 12; i++) {
      const mu = -1.14 + (1.74 * i) / 11;
      f.box(s, mu, podTop + 0.002, -0.19, 0.024, 0.034, 0.016, marble);
    }
    for (const uu of [-1.1, -0.6, -0.1, 0.42]) urn(c, uu, -0.22, podTop + 0.002, 0.95);
    hvac(f, 0.48, -0.52, podTop + 0.002, 0.09, 0.07, 0.03);
  });

  // St. Mark's Campanile (315-ft Venetian brick bell tower with marble loggia belfry & golden winged-lion column beside it)
  {
    const cu = 0.98, cv = 0.08;
    const brick = wc(rgb('#b8543d'));
    f.rbox(s, cu - 0.13, cv - 0.13, cu + 0.13, cv + 0.13, Y0, 0.04, marble);
    f.rbox(s, cu - 0.105, cv - 0.105, cu + 0.105, cv + 0.105, Y0 + 0.04, 1.06, brick, { top: marble });
    detail(f, () => {
      for (const sd of [-1, 1]) {
        f.box(s, cu + sd * 0.055, Y0 + 0.06, cv + 0.109, 0.014, 1.0, 0.008, shade(brick, 0.88));
        f.box(s, cu + sd * 0.055, Y0 + 0.06, cv - 0.109, 0.014, 1.0, 0.008, shade(brick, 0.88));
        f.box(s, cu + 0.109, Y0 + 0.06, cv + sd * 0.055, 0.008, 1.0, 0.014, shade(brick, 0.88));
        f.box(s, cu - 0.109, Y0 + 0.06, cv + sd * 0.055, 0.008, 1.0, 0.014, shade(brick, 0.88));
      }
    });
    const belfryY = Y0 + 1.1;
    f.rbox(s, cu - 0.125, cv - 0.125, cu + 0.125, cv + 0.125, belfryY, 0.024, marble);
    const by = belfryY + 0.024;
    for (const su of [-1, 1]) for (const sv of [-1, 1]) f.box(s, cu + su * 0.09, by, cv + sv * 0.09, 0.028, 0.17, 0.028, marble);
    glowBox(c, cu, by + 0.01, cv, 0.12, 0.15, 0.12, NEON.amber, 0.92, rgb('#363945'));
    const capY = by + 0.17;
    f.rbox(s, cu - 0.13, cv - 0.13, cu + 0.13, cv + 0.13, capY, 0.028, marble);
    glowRbox(c, cu - 0.134, cv + 0.132, cu + 0.134, cv + 0.138, capY + 0.006, 0.014, GOLD_HOT);
    pyr(f, s, cu, cv, capY + 0.028, 0.11, 0.3, wc(P.copper));
    f.cyl(m, cu, capY + 0.328, cv, 0.008, 0.055, gold, 6, 0.003);
    glowBox(c, cu, capY + 0.383, cv, 0.022, 0.022, 0.022, GOLD_HOT, 0.98, P.gold);

    // Piazzetta San Marco column topped with the golden Winged Lion of Venice
    const lu = 0.72, lv = 0.16;
    f.rbox(s, lu - 0.045, lv - 0.045, lu + 0.045, lv + 0.045, Y0, 0.04, marble);
    f.cyl(s, lu, Y0 + 0.04, lv, 0.02, 0.24, marble, 8);
    f.box(m, lu, Y0 + 0.28, lv, 0.048, 0.036, 0.028, gold);
  }

  // Grand Canal waterway with marble coping, Rialto Bridge, mooring poles and Venetian gondolas
  {
    const lu0 = -1.3, lu1 = 0.64, lv0 = 0.24, lv1 = 0.78, cp = 0.045;
    f.rbox(s, lu0, lv0, lu1, lv0 + cp, Y0, 0.02, marble);
    f.rbox(s, lu0, lv1 - cp, lu1, lv1, Y0, 0.02, marble);
    f.rbox(s, lu0, lv0 + cp, lu0 + cp, lv1 - cp, Y0, 0.02, marble);
    f.rbox(s, lu1 - cp, lv0 + cp, lu1, lv1 - cp, Y0, 0.02, marble);
    f.flat(g, lu0 + cp, lv0 + cp, lu1 - cp, lv1 - cp, Y0 + 0.0125, wc(P.water));

    // Rialto Bridge spanning the canal at u = -0.34 .. 0.12 with terracotta roof & recessed arch shadow
    const bu = -0.11;
    f.rbox(s, bu - 0.24, lv0 + 0.04, bu + 0.24, lv0 + 0.14, Y0 + 0.02, 0.06, marble);
    f.rbox(s, bu - 0.24, lv1 - 0.14, bu + 0.24, lv1 - 0.04, Y0 + 0.02, 0.06, marble);
    f.rbox(s, bu - 0.22, lv0 + 0.08, bu + 0.22, lv1 - 0.08, Y0 + 0.08, 0.04, marble);
    f.rbox(s, bu - 0.14, lv0 + 0.12, bu + 0.14, lv1 - 0.12, Y0 + 0.12, 0.085, cream);
    f.gable(s, bu, Y0 + 0.205, (lv0 + lv1) / 2, 0.3, lv1 - lv0 - 0.22, 0.075, terra, false, 0);
    glowBox(c, bu, Y0 + 0.14, lv1 - 0.112, 0.22, 0.036, 0.008, NEON.warmWhite, 0.9, P.white);

    // Striped Venetian mooring poles (pali da casada), gondolas with bow lanterns & canalside street lamps
    detail(f, () => {
      for (const [mu, mv, col] of [[-1.12, 0.36, rgb('#2050a8')], [-0.56, 0.68, rgb('#b82a2a')], [0.24, 0.36, rgb('#2050a8')], [0.5, 0.68, rgb('#b82a2a')]] as Array<[number, number, RGB]>) {
        f.cyl(s, mu, Y0 + 0.013, mv, 0.01, 0.085, wc(col), 6);
        f.cyl(s, mu, Y0 + 0.098, mv, 0.012, 0.014, gold, 6);
      }
      for (const [gu, gv] of [[-0.84, 0.51], [0.34, 0.51]] as UV[]) {
        f.box(s, gu, Y0 + 0.013, gv, 0.22, 0.016, 0.042, wc(rgb('#1d2028')));
        f.box(m, gu + 0.105, Y0 + 0.029, gv, 0.014, 0.026, 0.01, gold);
        glowBox(c, gu - 0.095, Y0 + 0.032, gv, 0.014, 0.016, 0.014, NEON.amber, 0.95, P.gold);
      }
      for (const lu of [-1.18, -0.52, 0.42]) lampPost(f, lu, lv1 + 0.04, Y0, 0.11, c.on);
    });
  }

  resortFrontage(c, {
    pcU: 0.92, pcV0: 0.78, pcV1: 1.12, pcW: 0.56, fountains: [[-0.7, 0.98, 0.11]],
    pylonU: -1.16, pylonV: 1.22, pylonH: 0.92, colA, colB, driveTo: 0.22,
    lights: [[-1.4, 0.5], [1.4, 0.5]], palmSkip: [[-0.7, 0.2]],
  });
}

/* --- 9. MGM Grand: emerald-green cruciform glass tower, rooftop pool deck & colossal bronze lion --- */
function casinoMgmGrand(c: Ctx): void {
  const { f, s, g, m, wc, lot } = c;
  const emeraldNeon = rgb('#1eff78');
  const colA = emeraldNeon, colB = GOLD_HOT;
  const emGlass = wc(rgb('#166846'));
  const emGlassHi = wc(rgb('#1f8258'));
  const emRoof = wc(rgb('#18362a'));
  const gold = wc(P.gold);

  // Helper: stepped emerald-glass hotel wing — sleek reflective emerald glass by day (NO baked white bars!),
  // discrete warm hotel windows & blazing emerald-green neon vertical corner ribs & crown strips at night!
  const emeraldWing = (u0: number, v0: number, u1: number, v1: number, floors: number, k: number): number => {
    const fh = 0.092;
    let y = Y0;
    for (let i = 0; i < floors; i++) {
      f.rbox(g, u0, v0, u1, v1, y, fh, i % 2 === 0 ? emGlass : emGlassHi, { top: emRoof });
      y += fh;
    }
    const top = y;
    // Discrete gridded hotel windows (sleek dark emerald-slate panes by day, warm twinkling guest rooms at night!)
    const baysU = Math.max(3, Math.round((u1 - u0) / 0.14));
    const baysV = Math.max(2, Math.round((v1 - v0) / 0.15));
    roomWindows(c, u0, v0, u1, v1, 0, Y0 + 0.18, floors - 2, fh, k, { bays: baysU, wFrac: 0.56, winH: fh * 0.48 });
    roomWindows(c, u0, v0, u1, v1, 2, Y0 + 0.18, floors - 2, fh, k + 7, { bays: baysU, wFrac: 0.56, winH: fh * 0.48 });
    roomWindows(c, u0, v0, u1, v1, 1, Y0 + 0.18, floors - 2, fh, k + 13, { bays: baysV, wFrac: 0.52, winH: fh * 0.48 });
    roomWindows(c, u0, v0, u1, v1, 3, Y0 + 0.18, floors - 2, fh, k + 19, { bays: baysV, wFrac: 0.52, winH: fh * 0.48 });

    // Signature glowing emerald-green vertical neon ribs on all 4 corners + recessed crown band (sunk below roof top)
    for (const cu of [u0 - 0.005, u1 + 0.005]) {
      for (const cv of [v0 - 0.005, v1 + 0.005]) {
        glowBox(c, cu, Y0 + 0.26, cv, 0.017, top - Y0 - 0.28, 0.017, emeraldNeon, 0.98, rgb('#1e884e'));
      }
    }
    glowRbox(c, u0 - 0.01, v1 + 0.003, u1 + 0.01, v1 + 0.015, top - 0.038, 0.02, emeraldNeon, 0.98);
    glowRbox(c, u0 - 0.01, v0 - 0.015, u1 + 0.01, v0 - 0.003, top - 0.038, 0.02, emeraldNeon, 0.98);
    glowRbox(c, u0 - 0.015, v0, u0 - 0.003, v1, top - 0.038, 0.02, emeraldNeon, 0.98);
    glowRbox(c, u1 + 0.003, v0, u1 + 0.015, v1, top - 0.038, 0.02, emeraldNeon, 0.98);
    // Dressed 5th facade: dark penthouse mechanical enclosure & chillers
    const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
    const pw = (u1 - u0) * 0.46, pd = (v1 - v0) * 0.42;
    f.rbox(s, mu - pw / 2, mv - pd / 2, mu + pw / 2, mv + pd / 2, top + 0.002, 0.036, wc(rgb('#264236')), { top: emRoof });
    return top;
  };

  const cTop = emeraldWing(-0.42, -1.04, 0.42, -0.44, lot.level >= 3 ? 19 : 16, 700);
  emeraldWing(-1.26, -0.94, -0.46, -0.54, lot.level >= 3 ? 15 : 13, 725);
  emeraldWing(0.46, -0.94, 1.26, -0.54, lot.level >= 3 ? 15 : 13, 745);
  emeraldWing(-0.34, -1.38, 0.34, -1.08, lot.level >= 3 ? 16 : 14, 765);
  roofBoard(c, 0, -0.54, cTop + 0.038, 0.68, 0.11, GOLD_HOT, emeraldNeon, 780);

  // Dark emerald-stone gaming podium with gold fascia, glowing green marquee band & dressed Grand Pool rooftop deck!
  const podTop = windowedBlock(
    f, -1.28, -0.38, 1.18, 0.24, Y0, 3,
    {
      wall: wc(rgb('#1e3d32')), trim: gold, roof: wc(rgb('#38443f')), bayW: 0.18, wFrac: 0.56, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  glowRbox(c, -1.24, 0.244, 1.14, 0.256, podTop - 0.055, 0.018, emeraldNeon, 0.98);
  frontSign(c, 0.18, 0.24, Y0 + 0.14, 0.72, 0.095, GOLD_HOT, 7, 790);
  // Dressed podium roof: Grand Pool steady pure-hue turquoise water terrace (3.60), skylight gallery, cabanas & chillers
  f.rbox(s, -1.12, -0.26, -0.18, 0.1, podTop + 0.002, 0.012, wc(rgb('#cfc8b4')));
  glowRbox(c, -1.04, -0.2, -0.26, 0.04, podTop + 0.014, 0.006, NEON.pool, 3.6, P.water);
  f.rbox(s, 0.12, -0.24, 0.88, 0.08, podTop + 0.002, 0.024, wc(rgb('#2a4a3c')));
  f.gable(g, 0.5, podTop + 0.026, -0.08, 0.7, 0.26, 0.065, wc(rgb('#78b4a0')), true, 0);
  detail(f, () => {
    for (const cu of [-1.06, -0.65, -0.24]) {
      f.box(s, cu, podTop + 0.014, 0.14, 0.075, 0.042, 0.055, wc(P.white), { top: gold });
    }
    hvac(f, 1.02, -0.2, podTop + 0.002, 0.1, 0.08, 0.032);
  });

  // Colossal 45-ft Bronze Leo the Lion statue on a 25-ft dark emerald marble pedestal & illuminated pool basin
  {
    const lu = -0.82, lv = 0.68;
    const ped = wc(rgb('#17382b'));
    const bronze = wc(rgb('#c8933a'));
    const bronzeDk = wc(rgb('#9b6d22'));
    // Ornamental stone surround basin
    f.rbox(s, lu - 0.28, lv - 0.22, lu + 0.28, lv + 0.22, Y0, 0.02, ped, { top: gold });
    f.rbox(s, lu - 0.2, lv - 0.15, lu + 0.2, lv + 0.15, Y0 + 0.02, 0.12, ped, { top: gold });
    f.rbox(s, lu - 0.16, lv - 0.12, lu + 0.16, lv + 0.12, Y0 + 0.14, 0.055, shade(ped, 1.15), { top: gold });
    glowRbox(c, lu - 0.18, lv + 0.152, lu + 0.18, lv + 0.16, Y0 + 0.032, 0.014, emeraldNeon, 0.96);
    glowBox(c, lu, Y0 + 0.082, lv + 0.156, 0.16, 0.032, 0.006, GOLD_HOT, 0.92, P.gold);
    const ly = Y0 + 0.195;
    f.box(m, lu, ly, lv - 0.02, 0.12, 0.12, 0.18, bronze);
    f.box(m, lu, ly + 0.06, lv + 0.06, 0.15, 0.14, 0.11, bronzeDk);
    f.box(m, lu, ly + 0.09, lv + 0.12, 0.095, 0.09, 0.075, bronze);
    f.box(m, lu - 0.045, ly, lv + 0.1, 0.036, 0.038, 0.11, bronze);
    f.box(m, lu + 0.045, ly, lv + 0.1, 0.036, 0.038, 0.11, bronze);
    f.box(m, lu, ly + 0.02, lv - 0.12, 0.03, 0.09, 0.03, bronzeDk);
  }

  resortFrontage(c, {
    pcU: 0.24, pcV0: 0.64, pcV1: 1.0, pcW: 0.6, fountains: [[0.92, 0.64, 0.12]],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.96, colA, colB, driveTo: 0.26,
    lights: [[-1.4, 0.4], [1.4, 0.4]], palmSkip: [[-0.82, 0.34]],
  });
}

/* --- 10. Wynn Las Vegas: curved bronze-gold crescent, forested alpine mountain & Lake of Dreams --- */
function casinoWynn(c: Ctx): void {
  const { f, s, g, wc, lot } = c;
  const colA = GOLD_HOT, colB = NEON.warmWhite;
  const bronze = wc(rgb('#6b4728'));
  const bronzeTop = wc(rgb('#4d3b2b'));
  const creamBand = wc(rgb('#eee4ce'));

  // Low curved-luxury bronze & cream arrival podium behind the mountain, with skylight atrium roof
  const podTop = windowedBlock(
    f, -1.24, -0.78, 1.22, -0.22, Y0, 2,
    {
      wall: wc(rgb('#d8c7a6')), trim: wc(rgb('#8c6538')), roof: wc(rgb('#5a4e42')), bayW: 0.18, wFrac: 0.56, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  f.rbox(s, 0.32, -0.64, 1.08, -0.34, podTop + 0.002, 0.02, wc(rgb('#8c6538')));
  f.gable(g, 0.7, podTop + 0.022, -0.49, 0.7, 0.24, 0.06, wc(rgb('#b8c8cc')), true, 0);
  detail(f, () => {
    hvac(f, -0.95, -0.5, podTop + 0.002, 0.12, 0.09, 0.032);
    hvac(f, -0.68, -0.5, podTop + 0.002, 0.1, 0.08, 0.03);
  });

  // Sweeping 45-storey curved dark-bronze glass crescent tower (12 arc segments)
  const centre: UV = [0, -3.28];
  const arc = (r: number, n: number): UV[] => {
    const out: UV[] = [];
    for (let i = 0; i <= n; i++) {
      const a = Math.PI / 2 + (0.52 - (1.04 * i) / n);
      out.push([centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r]);
    }
    return out;
  };
  const outer = arc(2.4, 12), inner = arc(2.04, 12);
  const floors = lot.level >= 3 ? 22 : 19;
  const fh = 0.088;
  const towerTop = Y0 + floors * fh;
  ringPrism(f, g, outer, inner, Y0, towerTop - Y0, bronze, bronzeTop);

  // Signature Wynn crisp white horizontal spandrels (always solid cream!) + dark bronze-glass hotel ribbons (2.65)
  for (let fl = 2; fl < floors; fl += 2) {
    arcPanel(c, outer, centre, Y0 + fl * fh - 0.008, Y0 + fl * fh + 0.008, creamBand, 0.005);
  }
  for (let fl = 1; fl < floors; fl += 2) {
    const litFl = c.on && c.rnd(710 + fl) <= c.lit * 0.85 + 0.15;
    const outPts = outer.map(([pu, pv]): UV => {
      const du = pu - centre[0], dv = pv - centre[1], d = Math.hypot(du, dv) || 1;
      return [pu + (du / d) * 0.004, pv + (dv / d) * 0.004];
    });
    const wy0 = Y0 + fl * fh + 0.015, wy1 = Y0 + fl * fh + fh * 0.55;
    const wCol = wc(litFl ? rgb('#3b2d22') : rgb('#2a1f16'));
    for (let i = 0; i < outPts.length - 1; i++) {
      f.quad(g, [outPts[i][0], wy0, outPts[i][1]], [outPts[i + 1][0], wy0, outPts[i + 1][1]], [outPts[i + 1][0], wy1, outPts[i + 1][1]], [outPts[i][0], wy1, outPts[i][1]], wCol, litFl ? 2.65 : 0);
    }
  }
  arcStrips(c, outer, centre, towerTop - 0.05, towerTop - 0.018, GOLD_HOT, 0.006);
  detail(f, () => {
    arcFins(c, outer, centre, Y0 + 0.04, towerTop - Y0 - 0.08, wc(rgb('#8e6c44')), 0.008);
    for (const [pu, pv] of [[-0.6, -1.16], [-0.15, -1.04], [0.68, -1.18]] as UV[]) hvac(f, pu, pv, towerTop + 0.002, 0.1, 0.07, 0.032);
  });
  roofBoard(c, 0.36, -1.08, towerTop, 0.58, 0.11, GOLD_HOT, NEON.warmWhite, 740);

  // 140-ft Organic Man-Made Pine Mountain, Cascading Waterfall & Lake of Dreams lagoon (front-left to center)
  {
    const rock = wc(rgb('#6b6356'));
    const rockDk = wc(rgb('#544e44'));
    const moss = wc(rgb('#356132'));
    const pineA = wc(rgb('#1e4926'));
    const pineB = wc(rgb('#2b5e30'));
    // Sculpted overlapping organic hillocks (cylindrical rock-and-moss mounds instead of blocky stairs!)
    const mounds: Array<[number, number, number, number, number, RGB]> = [
      [-0.84, 0.16, 0.42, 0.24, 0.24, moss],
      [-0.44, 0.1, 0.44, 0.38, 0.22, rock],
      [-0.12, 0.18, 0.36, 0.26, 0.18, moss],
      [-0.64, 0.08, 0.34, 0.48, 0.14, moss],
      [-0.52, 0.02, 0.26, 0.58, 0.1, rockDk],
      [-1.04, 0.28, 0.24, 0.16, 0.14, rock],
      [0.12, 0.26, 0.24, 0.15, 0.14, moss],
    ];
    for (const [mu, mv, rB, h, rT, col] of mounds) {
      f.cyl(s, mu, Y0, mv, rB, h, col, 8, rT, moss);
    }

    // Lush alpine pine forest (22 multi-tier evergreen trees blanketing the mountain ridges!)
    const pines: Array<[number, number, number, number]> = [
      [-1.16, 0.28, Y0 + 0.12, 0.17], [-1.02, 0.16, Y0 + 0.22, 0.2], [-0.9, 0.32, Y0 + 0.14, 0.16],
      [-0.84, 0.06, Y0 + 0.28, 0.22], [-0.74, 0.22, Y0 + 0.34, 0.2], [-0.66, 0.04, Y0 + 0.46, 0.23],
      [-0.56, -0.02, Y0 + 0.56, 0.22], [-0.46, 0.06, Y0 + 0.52, 0.21], [-0.36, -0.02, Y0 + 0.44, 0.2],
      [-0.24, 0.1, Y0 + 0.34, 0.2], [-0.12, 0.04, Y0 + 0.28, 0.19], [-0.04, 0.22, Y0 + 0.22, 0.17],
      [0.08, 0.14, Y0 + 0.18, 0.18], [0.18, 0.28, Y0 + 0.12, 0.16], [-1.08, 0.02, Y0 + 0.16, 0.18],
      [-0.94, -0.04, Y0 + 0.22, 0.19], [-0.76, -0.04, Y0 + 0.36, 0.21], [-0.28, 0.26, Y0 + 0.24, 0.16],
      [-0.18, 0.34, Y0 + 0.16, 0.15], [-0.8, 0.36, Y0 + 0.12, 0.15],
    ];
    detail(f, () => {
      for (let i = 0; i < pines.length; i++) {
        const [pu, pv, py, ph] = pines[i];
        const col = i % 2 === 0 ? pineA : pineB;
        f.cyl(s, pu, py, pv, 0.062, ph * 0.62, col, 6, 0.015);
        f.cyl(s, pu, py + ph * 0.44, pv, 0.046, ph * 0.56, shade(col, 1.14), 6, 0.004);
      }
    });
    farOnly(f, () => {
      for (let i = 0; i < pines.length; i += 2) {
        const [pu, pv, py, ph] = pines[i];
        f.cyl(s, pu, py, pv, 0.075, ph, pineA, 5, 0.008);
      }
    });

    // Multi-tier steady pure-hue illuminated waterfall + foam splash pool into the Lake of Dreams (3.65..3.78)
    glowBox(c, -0.46, Y0 + 0.28, 0.34, 0.22, 0.16, 0.016, NEON.pool, 3.65, rgb('#80c0d0'));
    glowBox(c, -0.46, Y0 + 0.14, 0.4, 0.28, 0.15, 0.016, JET_WHITE, 3.75, rgb('#96d0de'));
    glowBox(c, -0.46, Y0 + 0.02, 0.46, 0.34, 0.125, 0.016, NEON.pool, 3.68, rgb('#80c0d0'));
    glowCyl(c, -0.46, Y0 + 0.013, 0.5, 0.2, 0.012, JET_WHITE, 10, P.white, 3.78);

    // Lake of Dreams shimmering basin with sleek illuminated fountain jets & Parasol Down umbrellas
    const lu0 = -1.3, lu1 = 0.36, lv0 = 0.48, lv1 = 1.02, cp = 0.045;
    const rim = wc(rgb('#5c554a'));
    f.rbox(s, lu0, lv0, lu1, lv0 + cp, Y0, 0.02, rim);
    f.rbox(s, lu0, lv1 - cp, lu1, lv1, Y0, 0.02, rim);
    f.rbox(s, lu0, lv0 + cp, lu0 + cp, lv1 - cp, Y0, 0.02, rim);
    f.rbox(s, lu1 - cp, lv0 + cp, lu1, lv1 - cp, Y0, 0.02, rim);
    f.flat(g, lu0 + cp, lv0 + cp, lu1 - cp, lv1 - cp, Y0 + 0.0125, wc(P.water));
    if (c.on) {
      const showCols: RGB[] = [NEON.cyan, NEON.magenta, GOLD_HOT, NEON.violet, NEON.pool];
      for (let i = 0; i < 5; i++) {
        glowCone(c, -1.04 + i * 0.28, Y0 + 0.013, 0.76 + (i % 2 === 0 ? -0.05 : 0.05), 0.012, 0.095, 0.026, showCols[i], 6);
      }
    }
    // Signature Parasol Down lakeside terrace umbrellas on the right bank
    detail(f, () => {
      for (const [pu, pv, col] of [[0.46, 0.62, rgb('#d94b3d')], [0.46, 0.84, rgb('#e0a630')]] as Array<[number, number, RGB]>) {
        f.cyl(c.m, pu, Y0, pv, 0.005, 0.06, P.steelDark, 5);
        f.cyl(s, pu, Y0 + 0.052, pv, 0.046, 0.02, wc(col), 8, 0.004);
      }
    });
  }

  resortFrontage(c, {
    pcU: 0.92, pcV0: 0.54, pcV1: 0.94, pcW: 0.56, fountains: [],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.92, colA, colB, driveTo: -0.2,
    lights: [[-1.4, 1.38], [1.4, 0.35]], palmSkip: [[-0.45, 0.85]],
  });
}

/* --- 11. Excalibur: fairytale white medieval castle, colorful turrets, drawbridge chains & moat --- */
function casinoExcalibur(c: Ctx): void {
  const { f, s, g, m, wc, lot } = c;
  const colA = NEON.blue, colB = NEON.red;
  const castleWhite = wc(tintCol(lot, rgb('#f0ece2'), 466));
  const royalBlue = wc(rgb('#1f56c8'));
  const crimson = wc(rgb('#cc2936'));
  const gold = wc(P.gold);
  const slateMem = wc(rgb('#585e68'));

  const turret = (u: number, v: number, yBase: number, r: number, bodyH: number, coneH: number, roofCol: RGB, glowCol: RGB): void => {
    f.cyl(s, u, yBase, v, r, bodyH, castleWhite, 10);
    f.cyl(s, u, yBase + bodyH, v, r * 1.09, 0.022, shade(castleWhite, 0.93), 10);
    glowCyl(c, u, yBase + bodyH + 0.005, v, r * 1.11, 0.012, glowCol, 10, P.gold);
    f.cyl(s, u, yBase + bodyH + 0.022, v, r * 1.18, coneH, roofCol, 10, 0.005);
    f.cyl(m, u, yBase + bodyH + 0.022 + coneH, v, 0.006, 0.055, gold, 5, 0.002);
    glowBox(c, u, yBase + bodyH + 0.077 + coneH, v, 0.016, 0.016, 0.016, GOLD_HOT, 0.98, P.gold);
  };

  // Two 28-storey white crenellated castle hotel towers with dressed central castle keep gables & battlements
  for (const side of [-1, 1]) {
    const tu0 = side < 0 ? -1.3 : 0.28;
    const tu1 = side < 0 ? -0.28 : 1.3;
    const midU = (tu0 + tu1) / 2;
    const tTop = windowedBlock(
      f, tu0, -1.36, tu1, -0.84, Y0, lot.level >= 3 ? 13 : 11,
      {
        wall: castleWhite, trim: gold, roof: slateMem, bayW: 0.14, wFrac: 0.52, floorH: FLOOR_H * 0.96,
        shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
        lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
      },
      c.seed + (side < 0 ? 15 : 27)
    );
    turret(tu0 + 0.09, -0.92, tTop, 0.09, 0.14, 0.24, side < 0 ? royalBlue : crimson, side < 0 ? NEON.cyan : NEON.amber);
    turret(tu1 - 0.09, -0.92, tTop, 0.09, 0.14, 0.24, side < 0 ? crimson : royalBlue, side < 0 ? NEON.amber : NEON.cyan);
    // Central castle penthouse gable & crenellations dressing the tower roof
    f.rbox(s, midU - 0.24, -1.2, midU + 0.24, -0.98, tTop + 0.002, 0.08, castleWhite);
    f.hip(s, midU, tTop + 0.082, -1.09, 0.5, 0.24, 0.095, side < 0 ? royalBlue : crimson);
    detail(f, () => {
      for (let i = 0; i < 7; i++) {
        const mu = tu0 + 0.22 + ((tu1 - tu0 - 0.44) * i) / 6;
        f.box(s, mu, tTop + 0.002, -0.855, 0.044, 0.032, 0.022, castleWhite);
      }
    });
    glowRbox(c, tu0 + 0.02, -0.838, tu1 - 0.02, -0.83, tTop - 0.04, 0.014, side < 0 ? NEON.cyan : NEON.amber);
  }

  // Central fairytale castle keep & battlemented curtain wall
  const keepTop = windowedBlock(
    f, -1.06, -0.68, 1.06, 0.18, Y0, 3,
    {
      wall: castleWhite, trim: gold, roof: slateMem, bayW: 0.16, wFrac: 0.46, floorH: FLOOR_H * 1.1,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed + 41
  );
  // Central castle pitched great-hall roof & crenellated merlons
  f.gable(s, 0, keepTop + 0.002, -0.25, 1.38, 0.46, 0.14, royalBlue, true, 0);
  detail(f, () => {
    for (let i = 0; i < 15; i++) {
      const mu = -1.02 + (2.04 * i) / 14;
      f.box(s, mu, keepTop + 0.002, 0.165, 0.055, 0.038, 0.025, castleWhite);
    }
  });
  turret(0, -0.26, keepTop + 0.08, 0.16, 0.4, 0.46, royalBlue, GOLD_HOT);
  turret(-0.52, -0.18, keepTop, 0.12, 0.28, 0.34, crimson, NEON.amber);
  turret(0.52, -0.18, keepTop, 0.12, 0.28, 0.34, crimson, NEON.amber);
  turret(-0.98, 0.12, Y0, 0.11, keepTop - Y0 + 0.16, 0.28, royalBlue, NEON.cyan);
  turret(0.98, 0.12, Y0, 0.11, keepTop - Y0 + 0.16, 0.28, royalBlue, NEON.cyan);
  turret(-0.34, 0.18, Y0, 0.095, keepTop - Y0 + 0.08, 0.24, gold, NEON.amber);
  turret(0.34, 0.18, Y0, 0.095, keepTop - Y0 + 0.08, 0.24, gold, NEON.amber);
  glowRbox(c, -0.18, 0.182, 0.18, 0.194, Y0, 0.19, NEON.amber, 0.9);
  for (const su of [-1, 1]) flag(c, su * 0.52, 0.16, keepTop + 0.02, 0.24, [royalBlue, gold, crimson]);

  // Blue castle moat with stone coping, drawbridge & angled golden drawbridge chains!
  {
    const lv0 = 0.28, lv1 = 0.72, cp = 0.04;
    const stone = wc(P.limestone[2]);
    for (const [mu0, mu1] of [[-1.22, -0.26], [0.26, 1.22]] as Array<[number, number]>) {
      f.rbox(s, mu0, lv0, mu1, lv0 + cp, Y0, 0.02, stone);
      f.rbox(s, mu0, lv1 - cp, mu1, lv1, Y0, 0.02, stone);
      f.rbox(s, mu0, lv0 + cp, mu0 + cp, lv1 - cp, Y0, 0.02, stone);
      f.rbox(s, mu1 - cp, lv0 + cp, mu1, lv1 - cp, Y0, 0.02, stone);
      f.flat(g, mu0 + cp, lv0 + cp, mu1 - cp, lv1 - cp, Y0 + 0.0125, wc(P.water));
    }
    f.rbox(s, -0.25, lv0, 0.25, lv1, Y0, 0.024, wc(P.wood), { top: wc(P.woodLight) });
    for (const side of [-1, 1]) {
      f.rbox(s, side * 0.23 - 0.014, lv0, side * 0.23 + 0.014, lv1, Y0 + 0.024, 0.03, gold);
      // Angled drawbridge chains running from gatehouse towers down to the bridge rail
      skewBar(f, m, [side * 0.24, Y0 + 0.24, 0.2], [side * 0.23, Y0 + 0.055, lv1 - 0.04], 0.008, 0.008, gold);
      brazier(c, side * 0.23, lv1 + 0.05);
    }
  }

  resortFrontage(c, {
    pcU: 0.84, pcV0: 0.86, pcV1: 1.2, pcW: 0.56, fountains: [],
    pylonU: -1.16, pylonV: 1.22, pylonH: 0.94, colA, colB, driveTo: 0.74,
    lights: [[-1.4, 0.45], [1.4, 0.45]], palmSkip: [[0, 0.3]],
  });
}

/* --- 12. The STRAT: 1,149-ft tripod observation tower, circular SkyPod, thrill arms & pool deck --- */
function casinoStrat(c: Ctx): void {
  const { f, s, g, m, wc, lot } = c;
  const colA = NEON.cyan, colB = NEON.red;
  const white = wc(rgb('#eae6dc'));
  const slateBlue = wc(rgb('#2c3c52'));
  const darkRoof = wc(rgb('#464e5a'));
  const gold = wc(P.gold);

  // Rear casino podium + side hotel wing with dressed pool terrace & mechanical penthouses
  const podTop = windowedBlock(
    f, -1.24, -1.36, 1.24, -0.58, Y0, 3,
    {
      wall: white, trim: slateBlue, roof: darkRoof, bayW: 0.16, wFrac: 0.56, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  // Dressed STRAT podium roof: rooftop Elation Pool deck (pure-hue 3.60) on the right + skylights
  f.rbox(s, 0.08, -1.22, 1.06, -0.7, podTop + 0.002, 0.012, wc(rgb('#d2ccc0')));
  glowRbox(c, 0.18, -1.14, 0.96, -0.78, podTop + 0.014, 0.006, NEON.pool, 3.6, P.water);
  detail(f, () => {
    for (const pu of [0.22, 0.57, 0.92]) {
      f.box(s, pu, podTop + 0.014, -1.19, 0.07, 0.038, 0.05, white, { top: slateBlue });
    }
    hvac(f, -0.25, -1.18, podTop + 0.002, 0.12, 0.09, 0.032);
  });

  const hwTop = windowedBlock(
    f, -1.2, -1.32, -0.5, -0.86, podTop + 0.004, lot.level >= 3 ? 8 : 6,
    {
      wall: wc(shade(white, 0.95)), trim: slateBlue, roof: darkRoof, bayW: 0.13, wFrac: 0.58,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed + 13
  );
  f.rbox(s, -1.04, -1.2, -0.66, -0.98, hwTop + 0.002, 0.035, slateBlue);
  glowRbox(c, -1.2, -0.858, -0.5, -0.85, hwTop - 0.036, 0.014, colA);

  // Iconic 1,149-ft STRAT Observation Tower centred at (0.14, 0.06)
  {
    const tu = 0.14, tv = 0.06;
    const baseY = Y0 + 0.04;
    f.cyl(s, tu, Y0, tv, 0.52, 0.04, slateBlue, 18, 0.5, wc(rgb('#40526a')));
    glowCyl(c, tu, Y0 + 0.04, tv, 0.48, 0.008, colA, 18, rgb('#48586a'));

    const podBase = Y0 + 1.98;
    f.cyl(s, tu, baseY + 0.008, tv, 0.145, podBase - baseY - 0.008, white, 12, 0.108);

    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      const ca = Math.cos(a), sa = Math.sin(a);
      const bPt: V3 = [tu + ca * 0.42, baseY + 0.008, tv + sa * 0.42];
      const midPt: V3 = [tu + ca * 0.22, Y0 + 0.72, tv + sa * 0.22];
      const topPt: V3 = [tu + ca * 0.125, Y0 + 1.24, tv + sa * 0.125];
      skewBar(f, s, bPt, midPt, 0.11, 0.075, white);
      skewBar(f, s, midPt, topPt, 0.075, 0.05, white);
      glowBar(c, [tu + ca * 0.45, baseY + 0.02, tv + sa * 0.45], [tu + ca * 0.145, Y0 + 1.24, tv + sa * 0.145], 0.014, 0.012, colA, 0.94);
      glowBar(c, [tu + ca * 0.132, Y0 + 1.24, tv + sa * 0.132], [tu + ca * 0.115, podBase, tv + sa * 0.115], 0.012, 0.012, colA, 0.94);
    }

    // Multi-level circular SkyPod + mullioned window ribs + twin thrill arms (X-Scream & Insanity!)
    f.cyl(s, tu, podBase, tv, 0.12, 0.12, white, 18, 0.36);
    const restY = podBase + 0.12;
    f.cyl(g, tu, restY, tv, 0.36, 0.075, wc(rgb('#2c3c4e')), 18, 0.38, undefined, c.on ? 2.75 : 0);
    const deckY = restY + 0.075;
    f.cyl(s, tu, deckY, tv, 0.43, 0.055, white, 18, 0.43, wc(rgb('#6b7788')));
    glowCyl(c, tu, deckY + 0.016, tv, 0.438, 0.018, colA, 18, rgb('#4c6074'));
    glowCyl(c, tu, deckY + 0.042, tv, 0.436, 0.01, NEON.magenta, 18, rgb('#664a5c'));
    // SkyPod vertical observation mullions & railing posts
    detail(f, () => {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        f.cyl(m, tu + Math.cos(a) * 0.385, restY, tv + Math.sin(a) * 0.385, 0.005, 0.075, P.steelDark, 4);
      }
    });
    const crownY = deckY + 0.055;
    f.cyl(g, tu, crownY, tv, 0.31, 0.09, wc(rgb('#2b3c4e')), 16, 0.22);
    f.cyl(s, tu, crownY + 0.09, tv, 0.22, 0.035, white, 16, 0.16);

    // Twin thrill ride arms: X-Scream (+u) & Insanity claw (-u)
    const armY = crownY + 0.02;
    const red = wc(rgb('#cc2a34'));
    f.rbox(m, tu + 0.26, tv - 0.025, tu + 0.62, tv + 0.025, armY, 0.028, red);
    glowBox(c, tu + 0.62, armY + 0.004, tv, 0.032, 0.032, 0.032, GOLD_HOT, 0.98, P.gold);
    f.rbox(m, tu - 0.56, tv - 0.02, tu - 0.26, tv + 0.02, armY + 0.015, 0.024, slateBlue);
    glowCyl(c, tu - 0.56, armY - 0.02, tv, 0.048, 0.02, NEON.cyan, 8, P.steel);

    const spireY = crownY + 0.125;
    f.cyl(m, tu, spireY, tv, 0.065, 0.16, red, 8, 0.048);
    f.cyl(m, tu, spireY + 0.16, tv, 0.048, 0.16, white, 8, 0.034);
    f.cyl(m, tu, spireY + 0.32, tv, 0.034, 0.16, red, 8, 0.022);
    f.cyl(m, tu, spireY + 0.48, tv, 0.022, 0.18, white, 8, 0.008);
    glowCyl(c, tu, spireY + 0.2, tv, 0.072, 0.024, GOLD_HOT, 10, gold);
    glowBox(c, tu, spireY + 0.66, tv, 0.028, 0.028, 0.028, NEON.red, 1, rgb('#9a3a30'));
    skyBeam(c, tu, spireY + 0.69, tv, 0.9);
  }

  resortFrontage(c, {
    pcU: -0.78, pcV0: 0.72, pcV1: 1.08, pcW: 0.56, fountains: [[0.72, 0.72, 0.12]],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.95, colA, colB, driveTo: -0.56,
    lights: [[-1.4, 0.35], [1.4, 0.35]], palmSkip: [[0.14, 0.3]],
  });
}

/* --- 13. New York-New York: Manhattan skyline, Statue of Liberty, Brooklyn Bridge & coaster ----- */
function casinoNyNy(c: Ctx): void {
  const { f, s, g, m, wc, lot } = c;
  const taxiYellow = rgb('#ffd433');
  const colA = taxiYellow, colB = NEON.red;
  const lime = wc(rgb('#dfd8c8'));
  const silver = wc(rgb('#cfd6de'));
  const darkRoof = wc(rgb('#4d4b4a'));
  const gold = wc(P.gold);

  // Greenwich Village red-brick casino podium with dressed NYC rooftop water tanks & skylight atrium
  const podTop = windowedBlock(
    f, -1.26, -0.44, 1.12, 0.16, Y0, 2,
    {
      wall: wc(P.bricks[0]), trim: lime, roof: darkRoof, bayW: 0.15, wFrac: 0.54, floorH: FLOOR_H * 1.05,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  frontSign(c, -0.08, 0.16, Y0 + 0.09, 0.66, 0.085, taxiYellow, 7, 730);
  // Times Square-style glowing corner micro-billboards flanking the marquee
  glowBox(c, -0.78, Y0 + 0.1, 0.17, 0.24, 0.075, 0.012, NEON.cyan, 0.92);
  glowBox(c, 0.64, Y0 + 0.1, 0.17, 0.24, 0.075, 0.012, NEON.magenta, 0.92);
  // Iconic NYC wooden rooftop water tower, Central Park glass skylight & HVAC on podium roof
  f.rbox(s, -0.42, -0.34, 0.34, 0.04, podTop + 0.002, 0.02, wc(rgb('#585e64')));
  f.gable(g, -0.04, podTop + 0.022, -0.15, 0.7, 0.32, 0.062, wc(rgb('#9ab6c2')), true, 0);
  detail(f, () => {
    for (const [wu, wv] of [[-1.06, -0.22], [-0.94, 0.0]] as UV[]) {
      f.cyl(m, wu, podTop + 0.002, wv, 0.024, 0.032, P.steelDark, 4);
      f.cyl(s, wu, podTop + 0.034, wv, 0.036, 0.052, wc(P.wood), 8);
      f.cyl(s, wu, podTop + 0.086, wv, 0.04, 0.028, wc(P.slateDark), 8, 0.004);
    }
    hvac(f, 0.62, -0.22, podTop + 0.002, 0.12, 0.09, 0.032);
  });

  // 1. Empire State Building replica (47-storey limestone setbacks + spire + red/white/blue crown rings)
  {
    const eu = -0.14, ev = -0.96;
    const t1 = windowedBlock(f, eu - 0.27, ev - 0.22, eu + 0.27, ev + 0.22, Y0, 9, {
      wall: lime, trim: shade(lime, 0.9), roof: darkRoof, bayW: 0.1, wFrac: 0.52, floorH: 0.095,
      shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    }, c.seed + 5);
    const t2 = windowedBlock(f, eu - 0.18, ev - 0.15, eu + 0.18, ev + 0.15, t1, 5, {
      wall: shade(lime, 0.97), trim: silver, roof: darkRoof, bayW: 0.09, wFrac: 0.54, floorH: 0.092,
      shop: false, entrance: false, cornice: false, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    }, c.seed + 7);
    const t3 = windowedBlock(f, eu - 0.1, ev - 0.09, eu + 0.1, ev + 0.09, t2, 3, {
      wall: lime, trim: silver, roof: darkRoof, bayW: 0.08, wFrac: 0.5, floorH: 0.085,
      shop: false, entrance: false, cornice: false, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    }, c.seed + 9);
    glowRbox(c, eu - 0.106, ev - 0.096, eu + 0.106, ev + 0.096, t3 - 0.04, 0.016, NEON.blue);
    f.cyl(m, eu, t3, ev, 0.068, 0.14, silver, 8, 0.045);
    glowCyl(c, eu, t3 + 0.05, ev, 0.064, 0.022, NEON.warmWhite, 8, P.white);
    glowCyl(c, eu, t3 + 0.1, ev, 0.052, 0.02, NEON.red, 8, rgb('#b03a3a'));
    f.cyl(m, eu, t3 + 0.14, ev, 0.018, 0.34, silver, 6, 0.004);
    glowBox(c, eu, t3 + 0.48, ev, 0.02, 0.02, 0.02, NEON.red, 1, rgb('#9a3a30'));
  }

  // 2. Chrysler Building replica (warm brick/cream shaft + terraced metallic silver sunburst crown + spire)
  {
    const cu = 0.62, cv = -0.94;
    const ct = windowedBlock(f, cu - 0.2, cv - 0.19, cu + 0.2, cv + 0.19, Y0, 11, {
      wall: wc(rgb('#ddd2be')), trim: silver, roof: darkRoof, bayW: 0.1, wFrac: 0.52, floorH: 0.092,
      shop: false, entrance: false, cornice: true, parapet: false, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    }, c.seed + 21);
    let cy = ct;
    const tiers: Array<[number, number]> = [[0.18, 0.085], [0.14, 0.085], [0.1, 0.08], [0.065, 0.075]];
    for (const [hw, h] of tiers) {
      f.rbox(m, cu - hw, cv - hw, cu + hw, cv + hw, cy, h, silver, { top: shade(silver, 1.08) });
      glowRbox(c, cu - hw * 0.72, cv + hw + 0.002, cu + hw * 0.72, cv + hw + 0.008, cy + h * 0.35, h * 0.28, NEON.warmWhite, 0.92, P.white);
      glowRbox(c, cu - hw * 0.72, cv - hw - 0.008, cu + hw * 0.72, cv - hw - 0.002, cy + h * 0.35, h * 0.28, NEON.warmWhite, 0.92, P.white);
      cy += h;
    }
    f.cyl(m, cu, cy, cv, 0.02, 0.24, silver, 6, 0.003);
  }

  // 3. Companion Manhattan towers (dark bronze Seagram slab + teal glass Lever House)
  {
    const st = windowedBlock(f, -1.16, -1.24, -0.64, -0.78, Y0, 12, {
      wall: wc(rgb('#3a3532')), trim: wc(rgb('#6b5a44')), roof: darkRoof, bayW: 0.11, wFrac: 0.62, floorH: 0.092,
      shop: false, entrance: false, cornice: false, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    }, c.seed + 33);
    f.rbox(s, -1.02, -1.12, -0.78, -0.9, st + 0.002, 0.036, wc(rgb('#2a2624')));
    glowRbox(c, -1.14, -0.778, -0.66, -0.77, st - 0.04, 0.012, NEON.amber);
    const lt = windowedBlock(f, -0.84, -0.66, -0.46, -0.46, Y0, 8, {
      wall: wc(rgb('#356e78')), trim: silver, roof: darkRoof, bayW: 0.1, wFrac: 0.64, floorH: 0.092,
      shop: false, entrance: false, cornice: false, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    }, c.seed + 45);
    glowRbox(c, -0.82, -0.458, -0.48, -0.45, lt - 0.036, 0.012, NEON.cyan);
  }

  // 4. Miniature Statue of Liberty in New York Harbor (front-left) with 7-ray crown & star-fort parapet
  {
    const su = -0.86, sv = 0.62;
    const stone = wc(P.limestone[2]);
    const verdigris = wc(rgb('#53ad98'));
    f.rbox(s, -1.24, 0.34, -0.48, 0.38, Y0, 0.02, stone);
    f.rbox(s, -1.24, 0.86, -0.48, 0.9, Y0, 0.02, stone);
    f.rbox(s, -1.24, 0.38, -1.2, 0.86, Y0, 0.02, stone);
    f.rbox(s, -0.52, 0.38, -0.48, 0.86, Y0, 0.02, stone);
    f.flat(g, -1.2, 0.38, -0.52, 0.86, Y0 + 0.0125, wc(P.water));
    f.cyl(s, su, Y0 + 0.014, sv, 0.16, 0.055, shade(stone, 0.9), 8);
    f.cyl(s, su, Y0 + 0.069, sv, 0.105, 0.115, stone, 8, 0.08);
    const ly = Y0 + 0.184;
    f.cyl(s, su, ly, sv, 0.055, 0.24, verdigris, 8, 0.034);
    f.cyl(s, su, ly + 0.24, sv, 0.024, 0.042, verdigris, 8, 0.022);
    // 7-ray crown halo
    detail(f, () => {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        f.box(s, su + Math.cos(a) * 0.028, ly + 0.275, sv + Math.sin(a) * 0.028, 0.008, 0.018, 0.008, verdigris);
      }
    });
    f.box(s, su - 0.042, ly + 0.14, sv + 0.012, 0.022, 0.05, 0.018, verdigris);
    skewBar(f, s, [su + 0.034, ly + 0.2, sv], [su + 0.058, ly + 0.34, sv], 0.018, 0.014, verdigris);
    glowBox(c, su + 0.058, ly + 0.34, sv, 0.028, 0.042, 0.028, GOLD_HOT, 0.98, P.gold);
  }

  // 5. Brooklyn Bridge pedestrian replica across the front plaza
  {
    const bv = 0.54;
    const bridgeStone = wc(rgb('#c8bfa8'));
    f.rbox(s, -0.34, bv - 0.06, 0.62, bv + 0.06, Y0 + 0.075, 0.022, wc(P.wood), { top: wc(P.woodLight) });
    for (const tu of [-0.14, 0.42]) {
      f.rbox(s, tu - 0.05, bv - 0.085, tu + 0.05, bv + 0.085, Y0, 0.32, bridgeStone, { top: shade(bridgeStone, 0.9) });
      glowBox(c, tu, Y0 + 0.32, bv, 0.02, 0.02, 0.02, NEON.warmWhite, 0.95, P.white);
    }
    detail(f, () => {
      for (const sd of [-1, 1]) {
        const cv2 = bv + sd * 0.062;
        skewBar(f, m, [-0.34, Y0 + 0.097, cv2], [-0.14, Y0 + 0.305, cv2], 0.006, 0.006, silver);
        skewBar(f, m, [-0.14, Y0 + 0.305, cv2], [0.14, Y0 + 0.13, cv2], 0.006, 0.006, silver);
        skewBar(f, m, [0.14, Y0 + 0.13, cv2], [0.42, Y0 + 0.305, cv2], 0.006, 0.006, silver);
        skewBar(f, m, [0.42, Y0 + 0.305, cv2], [0.62, Y0 + 0.097, cv2], 0.006, 0.006, silver);
      }
    });
  }

  // 6. Bright Red Big Apple Coaster weaving along the right perimeter (2-car yellow cab train animates in `dynamic/themeParkRides.ts`!)
  {
    const redTrack = wc(rgb('#d92632'));
    const nynyPts = getNynyCoasterSpec().pts;
    for (let i = 0; i < nynyPts.length; i++) {
      const [pu, py, pv] = nynyPts[i];
      f.cyl(m, pu, Y0, pv, 0.014, py - Y0, wc(P.white), 6);
      if (i < nynyPts.length - 1) {
        skewBar(f, m, nynyPts[i], nynyPts[i + 1], 0.038, 0.038, redTrack);
        glowBar(c, [pu, py + 0.024, pv], [nynyPts[i + 1][0], nynyPts[i + 1][1] + 0.024, nynyPts[i + 1][2]], 0.012, 0.012, NEON.red, 0.92);
      }
    }
  }

  resortFrontage(c, {
    pcU: 0.14, pcV0: 0.86, pcV1: 1.2, pcW: 0.58, fountains: [],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.94, colA, colB, driveTo: 0.18,
    lights: [[-1.4, 0.45], [1.4, 0.45]], palmSkip: [[-0.86, 0.38]],
  });
  void gold;
}

/* --- 14. Flamingo Las Vegas: hot-pink neon feather plumes, Go-Pool deck & flamingo habitat ------ */
function casinoFlamingo(c: Ctx): void {
  const { f, s, g, wc, lot } = c;
  const hotPink = rgb('#ff1f8a');
  const coral = rgb('#ff5c42');
  const colA = hotPink, colB = coral;
  const white = wc(rgb('#f4efe8'));
  const blush = wc(rgb('#f0b6c4'));
  const salmon = wc(rgb('#e6828e'));
  // Cool charcoal-slate roof membranes (eliminates simultaneous-contrast green cast next to pink walls!)
  const coolRoof = wc(rgb('#4c515c'));

  // Rear 28-storey white & blush-pink hotel towers (central core + two stepped wings with 0.04 gap)
  const cTop = windowedBlock(
    f, -0.56, -1.36, 0.56, -0.78, Y0, lot.level >= 3 ? 16 : 14,
    {
      wall: white, trim: blush, roof: coolRoof, bayW: 0.13, wFrac: 0.56, floorH: FLOOR_H * 0.96,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed
  );
  // Mechanical penthouse & pink neon roof crown on central tower
  f.rbox(s, -0.34, -1.24, 0.34, -0.96, cTop + 0.002, 0.042, wc(rgb('#3a3e48')), { top: coolRoof });
  glowRbox(c, -0.56, -0.778, 0.56, -0.77, cTop - 0.04, 0.018, hotPink, 0.98);
  for (const side of [-1, 1]) {
    const wu0 = side < 0 ? -1.22 : 0.6;
    const wu1 = side < 0 ? -0.6 : 1.22;
    const wt = windowedBlock(
      f, wu0, -1.26, wu1, -0.84, Y0, lot.level >= 3 ? 12 : 10,
      {
        wall: blush, trim: white, roof: coolRoof, bayW: 0.13, wFrac: 0.54, floorH: FLOOR_H * 0.96,
        shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
        lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
      },
      c.seed + (side < 0 ? 11 : 23)
    );
    f.rbox(s, (wu0 + wu1) / 2 - 0.16, -1.16, (wu0 + wu1) / 2 + 0.16, -0.94, wt + 0.002, 0.032, wc(rgb('#3a3e48')));
    glowRbox(c, wu0 + 0.01, -0.838, wu1 - 0.01, -0.83, wt - 0.036, 0.016, coral, 0.96);
    glowBox(c, side < 0 ? wu0 - 0.005 : wu1 + 0.005, Y0 + 0.25, -0.84, 0.016, wt - Y0 - 0.3, 0.016, hotPink, 0.98);
  }
  roofBoard(c, 0, -0.86, cTop + 0.044, 0.68, 0.11, hotPink, coral, 750);

  // Iconic vintage pink-neon feather-plume casino facade + retro Vegas Go-Pool rooftop sun deck!
  const podTop = windowedBlock(
    f, -1.16, -0.66, 1.16, 0.08, Y0, 2,
    {
      wall: salmon, trim: white, roof: coolRoof, bayW: 0.16, wFrac: 0.54, floorH: FLOOR_H * 1.1,
      shop: false, entrance: false, cornice: true, parapet: true, clutter: false,
      lit: litFor(c), boarded: c.boarded, era: lot.era, style: lot.style, use: 'commercial',
    },
    c.seed + 37
  );
  // Retro Vegas Go-Pool deck on the casino podium roof (pure-hue turquoise pool 3.60 & pink cabanas!)
  f.rbox(s, -1.04, -0.58, 1.04, -0.04, podTop + 0.002, 0.01, wc(rgb('#ebe4d6')));
  glowRbox(c, -0.78, -0.48, 0.52, -0.14, podTop + 0.012, 0.006, NEON.pool, 3.6, P.water);
  detail(f, () => {
    for (const cu of [-0.92, 0.72, 0.9]) {
      f.box(s, cu, podTop + 0.012, -0.32, 0.095, 0.046, 0.08, white, { top: wc(rgb('#ff5c98')) });
    }
    for (const cu of [-0.45, -0.1, 0.25]) {
      f.box(s, cu, podTop + 0.012, -0.53, 0.075, 0.036, 0.055, white, { top: wc(rgb('#ff7e60')) });
    }
  });
  glowRbox(c, -1.14, 0.082, 1.14, 0.094, podTop - 0.04, 0.016, hotPink, 0.98);
  glowRbox(c, -1.12, 0.082, 1.12, 0.092, podTop - 0.068, 0.012, coral, 0.95);
  frontSign(c, 0, 0.08, Y0 + 0.08, 0.78, 0.095, hotPink, 8, 765);

  // Signature two-tier layered glowing hot-pink & coral flamingo feather plumes fanning above the casino roofline!
  for (let i = -4; i <= 4; i++) {
    const pu = i * 0.23;
    const h = 0.46 - Math.abs(i) * 0.048;
    const col = Math.abs(i) % 2 === 0 ? hotPink : coral;
    glowDiamondPlate(c, pu, podTop + h * 0.54, 0.044, 0.098, h * 0.52, col);
    glowBox(c, pu, podTop + 0.004, 0.062, 0.018, h * 0.88, 0.012, NEON.warmWhite, 0.92, P.white);
  }

  // Lush Tropical Flamingo Wildlife Habitat lagoon, wooden footbridge & Flamingo Island (front-left)
  {
    const lu0 = -1.28, lu1 = 0.24, lv0 = 0.24, lv1 = 0.94, cp = 0.045;
    const stone = wc(P.limestone[2]);
    f.rbox(s, lu0, lv0, lu1, lv0 + cp, Y0, 0.02, stone);
    f.rbox(s, lu0, lv1 - cp, lu1, lv1, Y0, 0.02, stone);
    f.rbox(s, lu0, lv0 + cp, lu0 + cp, lv1 - cp, Y0, 0.02, stone);
    f.rbox(s, lu1 - cp, lv0 + cp, lu1, lv1 - cp, Y0, 0.02, stone);
    f.flat(g, lu0 + cp, lv0 + cp, lu1 - cp, lv1 - cp, Y0 + 0.0125, wc(rgb('#2c9eb0')));

    // Mossy green Flamingo Island + rocky waterfall grotto + wooden footbridge + tropical palms
    const iu = -0.54, iv = 0.58;
    f.cyl(s, iu, Y0 + 0.013, iv, 0.27, 0.032, wc(rgb('#40803c')), 12);
    f.cyl(s, iu - 0.14, Y0 + 0.045, iv - 0.1, 0.11, 0.13, wc(rgb('#786c5e')), 8, 0.065);
    f.cyl(s, iu - 0.04, Y0 + 0.045, iv - 0.14, 0.08, 0.08, wc(rgb('#6b6256')), 7, 0.05);
    glowBox(c, iu - 0.14, Y0 + 0.045, iv - 0.01, 0.075, 0.11, 0.012, NEON.pool, 3.62, rgb('#78c0cc'));
    // Timber footbridge connecting Flamingo Island to the right bank
    f.rbox(s, iu + 0.22, iv - 0.055, lu1 - 0.03, iv + 0.055, Y0 + 0.024, 0.016, wc(P.wood), { top: wc(P.woodLight) });
    palm(c, iu + 0.12, iv - 0.1, 0.28, 770, Y0 + 0.045);

    // Flock of bright-pink Chilean flamingos & tropical hibiscus shrubs on Flamingo Island
    detail(f, () => {
      const flamPink = wc(rgb('#ff4492'));
      const spots: UV[] = [
        [iu - 0.02, iv + 0.06], [iu + 0.1, iv + 0.08], [iu - 0.12, iv + 0.1],
        [iu + 0.04, iv - 0.02], [iu + 0.16, iv + 0.01], [iu - 0.18, iv + 0.04],
      ];
      for (const [fu, fv] of spots) {
        f.cyl(s, fu, Y0 + 0.045, fv, 0.004, 0.04, white, 4);
        f.box(s, fu, Y0 + 0.085, fv, 0.026, 0.02, 0.036, flamPink);
        f.cyl(s, fu, Y0 + 0.105, fv + 0.012, 0.005, 0.032, flamPink, 5);
      }
      // Blooming hibiscus bushes around the grotto
      for (const [bu, bv] of [[iu - 0.22, iv - 0.04], [iu + 0.06, iv - 0.16]] as UV[]) {
        f.cyl(s, bu, Y0 + 0.045, bv, 0.04, 0.035, wc(rgb('#2c6a32')), 6);
        f.box(s, bu, Y0 + 0.08, bv, 0.024, 0.014, 0.024, flamPink);
      }
    });
  }

  resortFrontage(c, {
    pcU: 0.78, pcV0: 0.56, pcV1: 0.96, pcW: 0.58, fountains: [],
    pylonU: 1.17, pylonV: 1.22, pylonH: 0.94, colA, colB, driveTo: 0.1,
    lights: [[-1.4, 0.45], [1.4, 0.45]], palmSkip: [[-0.52, 0.8]],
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
    case 'venetian':
      casinoVenetian(c);
      break;
    case 'mgm_grand':
      casinoMgmGrand(c);
      break;
    case 'wynn':
      casinoWynn(c);
      break;
    case 'excalibur':
      casinoExcalibur(c);
      break;
    case 'strat':
      casinoStrat(c);
      break;
    case 'nyny':
      casinoNyNy(c);
      break;
    case 'flamingo':
      casinoFlamingo(c);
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
      wall, trim, roof: wc(rgb('#5f9a7c')), bayW: 0.16, wFrac: 0.78,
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
  detail(f, () => {
    // framing facade pilasters, brass threshold kickplate & rooftop skylight monitor
    for (const pu of [u0 + 0.024, u1 - 0.024]) f.box(s, pu, Y0, v1 + 0.005, 0.026, FLOOR_H * 1.5, 0.012, trim);
    f.rbox(c.m, -0.08, v1 + 0.002, 0.08, v1 + 0.014, Y0, 0.008, P.gold);
    f.rbox(c.m, -0.06, v0 + 0.14, 0.14, v1 - 0.14, topY, 0.016, P.steelDark);
    f.rbox(c.g, -0.052, v0 + 0.148, 0.132, v1 - 0.148, topY + 0.014, 0.008, wc(rgb('#5a7a6c')), c.on ? { e: 2.52 } : {});
  });

  // Roof sign, a neon band under the cornice, an OPEN sign and a festoon over the patio
  if (!c.boarded) {
    roofBoard(c, 0.04, v1 - 0.06, topY, 0.32, 0.06, NEON.green, c.n1, 940);
    glowRbox(c, u0 + 0.03, v1 + 0.002, u1 - 0.03, v1 + 0.01, topY - 0.034, 0.008, c.n2);
    glowRbox(c, -0.27, v1 + 0.003, -0.2, v1 + 0.009, Y0 + 0.068, 0.02, NEON.red);
    glowRbox(c, -0.272, v1 + 0.0025, -0.198, v1 + 0.0095, Y0 + 0.062, 0.004, NEON.warmWhite);
    festoon(c, -0.34, 0.34, tv1 + 0.01, railY - 0.01, 10, 0.03, 0.008, [NEON.warmWhite, LAMP_GREEN, NEON.warmWhite, c.n1]);
  }

  // Side entrance, drainpipes, a bike rack and the back-yard bins and kegs.
  sideDoor(f, right(u1), 0.04, Y0, wc(rgb('#1f4a33')), { canopy: wc(rgb('#1f6b45')) });
  downpipe(f, right(u1), -0.2, Y0, topY - 0.02);
  downpipe(f, back(v0), 0.28, Y0, topY - 0.02);
  sideDoor(f, back(v0), -0.14, Y0, wc(rgb('#2d3a46')));
  bikeRack(f, u0 - 0.055, -0.04, Y0);
  bins(f, 0.08, v0 - 0.055, Y0, 2);
  drums(f, -0.3, v0 - 0.055, Y0, 2, wc(rgb('#a7aeb5')));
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
  f.face(c.g, 0, v1, 0, 1, -ar + 0.012, ar - 0.012, Y0 + 0.012, ay + 0.05, wc(rgb('#4b4038')), c.on ? 2.76 : 0, 0.0095);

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

  // Potted bamboo by the arch, a back door, drainpipes and a bronze incense urn in the side court.
  tub(f, -0.14, v1 + 0.045, Y0, wc(rgb('#8a2a2e')));
  tub(f, 0.14, v1 + 0.045, Y0, wc(rgb('#8a2a2e')));
  sideDoor(f, back(v0), 0.08, Y0, wc(rgb('#3a1c1c')), { canopy: gold });
  downpipe(f, back(v0), -(u1 - 0.05), Y0, topY - 0.02);
  downpipe(f, left(u0), 0.1, Y0, topY - 0.02);
  bins(f, 0.16, v0 - 0.05, Y0, 1);
  detail(f, () => {
    const iu = u0 - 0.07, iv = 0.06;
    f.cyl(c.m, iu, Y0, iv, 0.02, 0.02, wc(rgb('#8a7040')), 6);
    f.cyl(c.m, iu, Y0 + 0.02, iv, 0.03, 0.034, wc(rgb('#a88a4a')), 8, 0.036);
    f.box(s, iu, Y0 + 0.054, iv, 0.004, 0.04, 0.004, wc(rgb('#8c2f36')));
  });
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
  gay_bar: buildGayBar,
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
