/**
 * Venue buildings: the places a city goes to for a show, a game or an afternoon of culture.
 *
 *  - Grand Stadium (`buildModernStadium`, era III+): an open-sided oval bowl under a pale, ribbed membrane canopy with
 *    a see-through oculus ring and a hung LED ring screen (after SoFi Stadium, Los Angeles).
 *  - Indoor Arena (`arena`): a faceted black-glass shell with lines of light wrapped around it, a glowing crown, an
 *    open colonnaded porch under an LED display and a tall silver torch out front (after Allegiant Stadium, Las Vegas).
 *  - Grand Art Gallery (`art_museum`): a Beaux-Arts palace with a pavilion of three arches between paired columns, a
 *    broad staircase and long gallery wings (after the Metropolitan Museum of Art, Fifth Avenue).
 *  - Natural History Museum (`natural_history_museum`): a red-brown Romanesque block with flanking turrets, a
 *    triumphal-arch entrance on four giant columns, a rearing dinosaur skeleton in the forecourt and a globe in a
 *    glass frame behind (after the American Museum of Natural History).
 *
 * Rules every builder here follows (tests in `venues.test.ts`): deterministic from the lot (no Math.random), vertex
 * colours only, everything stays inside the lot, nothing emissive when the lot is dark, no shared face planes.
 * Small props sit inside `detail()` (near LOD only); massing and the night silhouette never do.
 */
import {
  P,
  detail,
  fountain,
  groundPlaza,
  lampPost,
  mix,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
  type Frame,
  type Lot,
  type RGB,
  type V3,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import type { GeoBatch } from '../geoKit.ts';

export type VenueStructureType = 'arena' | 'art_museum' | 'natural_history_museum';

const TAU = Math.PI * 2;

function isOn(lot: Lot): boolean {
  return lot.lit > 0 && !lot.abandoned && !lot.damaged;
}

/** Point on an oval of scale (ru, rv) centred at v = vc, at radius factor k, height y, angle a. */
type OvalPt = (k: number, y: number, a: number) => V3;
function oval(ru: number, rv: number, vc: number): OvalPt {
  return (k, y, a) => [Math.cos(a) * ru * k, y, vc + Math.sin(a) * rv * k];
}

/** Segment quads (winding as in the Grand Stadium builder): facing up, down, outward and inward. */
function ringUp(f: Frame, b: GeoBatch, pt: OvalPt, kOut: number, yOut: number, kIn: number, yIn: number, a0: number, a1: number, col: RGB, e = 0): void {
  f.quad(b, pt(kOut, yOut, a0), pt(kIn, yIn, a0), pt(kIn, yIn, a1), pt(kOut, yOut, a1), col, e);
}
function ringDown(f: Frame, b: GeoBatch, pt: OvalPt, kOut: number, yOut: number, kIn: number, yIn: number, a0: number, a1: number, col: RGB, e = 0): void {
  f.quad(b, pt(kIn, yIn, a0), pt(kOut, yOut, a0), pt(kOut, yOut, a1), pt(kIn, yIn, a1), col, e);
}
function wallOut(f: Frame, b: GeoBatch, pt: OvalPt, kBot: number, yBot: number, kTop: number, yTop: number, a0: number, a1: number, col: RGB, e = 0): void {
  f.quad(b, pt(kBot, yBot, a0), pt(kTop, yTop, a0), pt(kTop, yTop, a1), pt(kBot, yBot, a1), col, e);
}
function wallIn(f: Frame, b: GeoBatch, pt: OvalPt, kBot: number, yBot: number, kTop: number, yTop: number, a0: number, a1: number, col: RGB, e = 0): void {
  f.quad(b, pt(kBot, yBot, a1), pt(kTop, yTop, a1), pt(kTop, yTop, a0), pt(kBot, yBot, a0), col, e);
}

/** Slim floodlight mast; the lamp head glows only on a powered, intact lot. */
function floodMast(f: Frame, u: number, v: number, y: number, h: number, on: boolean, headCol: RGB): void {
  f.cyl(f.b.m, u, y, v, 0.011, h, P.steel, 6, 0.007);
  f.box(f.b.s, u, y + h, v, 0.05, 0.016, 0.026, P.steelDark);
  if (on) f.box(f.b.e, u, y + h - 0.0, v, 0.044, 0.008, 0.022, headCol, { e: 1 });
}

const LED_COLS: RGB[] = ['#ff6aa8', '#6ad0ff', '#ffd35a', '#9a7bff', '#f4f7ff', '#5affb4'].map(rgb);

/* ------------------------------------------------------------------------------------------ */
/* Grand Stadium, modern bowl (after SoFi Stadium)                                             */
/* ------------------------------------------------------------------------------------------ */
export function buildModernStadium(lot: Lot): void {
  const { f, hu, hv, civCol } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const hs = Math.min(1.3, Math.max(1, Math.min(hu, hv))); // taller on a bigger lot

  const baseY = groundPlaza(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, {
    col: wc(rgb('#dcdad3')),
    curb: wc(P.limestone[2]),
    h: 0.014,
  });

  // The bowl sits back from the street so a forecourt is left at the front
  const ru = hu - 0.08, rv = hv - 0.16, vc = -0.07;
  const pt = oval(ru, rv, vc);
  const segs = 24;
  const Y = (y: number): number => baseY + y * hs;
  const white = wc(rgb('#f1f0ec'));
  const concrete = wc(rgb('#cfcdc6'));
  const seatLow = wc(rgb('#46617e'));
  const seatHigh = wc(rgb('#6f8fae'));
  const seatPop = wc(mix(rgb('#8aa4bd'), civCol, 0.55));
  const glassWall = wc(rgb('#27323e'));
  const panelA = wc(rgb('#e6eef2'));
  const panelB = wc(rgb('#d3e0e8'));
  const steel = wc(rgb('#c4c8cc'));

  // Field: turf in end-zone colours inside a concrete apron
  for (let i = 0; i < segs; i++) {
    const a0 = ((i - 0.5) / segs) * TAU, a1 = ((i + 0.5) / segs) * TAU;
    f.tri(s, [0, Y(0.004), vc], pt(0.4, Y(0.004), a1), pt(0.4, Y(0.004), a0), concrete);
  }
  const pitchU = ru * 0.3, pitchV = rv * 0.17;
  const stripes = 6;
  for (let i = 0; i < stripes; i++) {
    const u0 = -pitchU + (i / stripes) * pitchU * 2, u1 = -pitchU + ((i + 1) / stripes) * pitchU * 2;
    const endZone = i === 0 || i === stripes - 1;
    const col = endZone ? wc(shade(civCol, 0.85)) : wc(i % 2 === 0 ? P.lawn : P.lawnDark);
    f.rbox(s, u0, vc - pitchV, u1, vc + pitchV, Y(0.004), 0.003, col);
  }
  f.rbox(s, -0.004, vc - pitchV + 0.01, 0.004, vc + pitchV - 0.01, Y(0.004) + 0.003, 0.0015, wc(P.white));

  const roofY = (k: number): number => {
    // piecewise-linear roof profile: rim (k 1.02) -> mid (0.74) -> oculus edge (0.5)
    if (k >= 0.74) return 0.285 + ((1.02 - k) / 0.28) * 0.055;
    return 0.34 + ((0.74 - k) / 0.24) * 0.035;
  };

  for (let i = 0; i < segs; i++) {
    const a0 = ((i - 0.5) / segs) * TAU, a1 = ((i + 0.5) / segs) * TAU;
    const tint = i % 2 === 0 ? 1 : 0.94;

    // Seating bowl: lower tier, accent riser, concourse ledge, upper tier
    wallIn(f, s, pt, 0.4, Y(0.004), 0.4, Y(0.008), a0, a1, concrete);
    ringUp(f, s, pt, 0.62, Y(0.09), 0.4, Y(0.008), a0, a1, shade(seatLow, tint));
    wallIn(f, s, pt, 0.62, Y(0.09), 0.62, Y(0.105), a0, a1, seatPop);
    ringUp(f, s, pt, 0.68, Y(0.105), 0.62, Y(0.105), a0, a1, concrete);
    ringUp(f, s, pt, 0.9, Y(0.21), 0.68, Y(0.112), a0, a1, shade(seatHigh, tint));
    wallIn(f, s, pt, 0.68, Y(0.105), 0.68, Y(0.112), a0, a1, concrete);

    // Open sides: a plinth, a set-back glazed concourse and a white fascia under the canopy rim
    wallOut(f, s, pt, 0.95, baseY, 0.95, Y(0.04), a0, a1, white);
    ringUp(f, s, pt, 0.95, Y(0.04), 0.93, Y(0.04), a0, a1, concrete);
    wallOut(f, on ? e : g, pt, 0.93, Y(0.04), 0.93, Y(0.2), a0, a1, on ? rgb('#ffd6a0') : glassWall, on ? 0.75 : 0);
    ringDown(f, s, pt, 0.95, Y(0.2), 0.93, Y(0.2), a0, a1, shade(white, 0.9));
    wallOut(f, s, pt, 0.95, Y(0.2), 0.95, Y(0.245), a0, a1, white);
    ringUp(f, s, pt, 0.95, Y(0.245), 0.9, Y(0.245), a0, a1, shade(white, 0.96));
    wallIn(f, s, pt, 0.9, Y(0.21), 0.9, Y(0.245), a0, a1, concrete);

    // Translucent canopy: two rings of pale panels rising toward the oculus, a soffit under them
    ringUp(f, g, pt, 1.02, Y(roofY(1.02)), 0.74, Y(roofY(0.74)), a0, a1, i % 2 === 0 ? panelA : panelB);
    ringUp(f, g, pt, 0.74, Y(roofY(0.74)), 0.5, Y(roofY(0.5)), a0, a1, i % 2 === 0 ? panelB : panelA);
    ringDown(f, s, pt, 1.02, Y(roofY(1.02) - 0.012), 0.5, Y(roofY(0.5) - 0.012), a0, a1, shade(steel, 0.9));
    wallOut(f, s, pt, 1.02, Y(roofY(1.02) - 0.012), 1.02, Y(roofY(1.02)), a0, a1, white);

    // Oculus: compression ring and the hung LED ring screen (two-sided)
    wallIn(f, m, pt, 0.5, Y(roofY(0.5) - 0.032), 0.5, Y(roofY(0.5) - 0.012), a0, a1, steel);
    const led = LED_COLS[(i + Math.floor(lot.r(11) * LED_COLS.length)) % LED_COLS.length];
    const screenB = on ? e : s;
    const screenCol = on ? led : wc(rgb('#2a2e34'));
    wallOut(f, screenB, pt, 0.46, Y(0.285), 0.46, Y(0.335), a0, a1, screenCol, on ? 1 : 0);
    wallIn(f, screenB, pt, 0.42, Y(0.285), 0.42, Y(0.335), a0, a1, screenCol, on ? 1 : 0);
    ringUp(f, m, pt, 0.46, Y(0.335), 0.42, Y(0.335), a0, a1, wc(P.steelDark));
    ringDown(f, m, pt, 0.46, Y(0.285), 0.42, Y(0.285), a0, a1, wc(P.steelDark));

    // Lit outline of the rim at night
    if (on) wallOut(f, e, pt, 1.028, Y(roofY(1.02) - 0.008), 1.028, Y(roofY(1.02) - 0.002), a0, a1, rgb('#d8e4ff'), 0.95);
  }

  // Cable-net ribs over the membrane and LED pucks on it: the roof reads as a lit net at night
  for (let i = 0; i < segs; i += 2) {
    const a = (i / segs) * TAU;
    const d = 0.011;
    ringUp(f, m, pt, 1.02, Y(roofY(1.02) + 0.004), 0.74, Y(roofY(0.74) + 0.004), a - d, a + d, steel);
    ringUp(f, m, pt, 0.74, Y(roofY(0.74) + 0.004), 0.5, Y(roofY(0.5) + 0.004), a - d, a + d, steel);
  }
  if (on) {
    for (const k of [0.62, 0.8, 0.94]) {
      for (let i = 1; i < segs; i += 2) {
        const a = (i / segs) * TAU;
        const p = pt(k, Y(roofY(k) + 0.006), a);
        const col = LED_COLS[(i + Math.round(k * 10)) % LED_COLS.length];
        f.flat(e, p[0] - 0.012, p[2] - 0.012, p[0] + 0.012, p[2] + 0.012, p[1], col, 1);
      }
    }
  }

  detail(f, () => {
    // blade columns between the open bays
    for (let i = 0; i < segs; i++) {
      const a = ((i - 0.5) / segs) * TAU;
      const p = pt(0.965, baseY, a);
      f.box(s, p[0], baseY, p[2], 0.016, (roofY(1.0) - 0.012) * hs, 0.016, white);
    }
    // sponsor-free scoreboards over the gates, and lamp posts along the forecourt
    for (const lu of [-0.5, 0.5]) lampPost(f, lu, hv - 0.06, baseY, 0.1, on);
    // reflecting pool and flags at the front gate
    f.rbox(s, -hu + 0.15, hv - 0.2, -0.3, hv - 0.07, baseY, 0.006, wc(rgb('#a9bcc6')), { top: wc(rgb('#5f9fc2')) });
    f.rbox(s, 0.3, hv - 0.2, hu - 0.15, hv - 0.07, baseY, 0.006, wc(rgb('#a9bcc6')), { top: wc(rgb('#5f9fc2')) });
    for (const fu of [-0.18, 0.18]) {
      f.cyl(m, fu, baseY, hv - 0.1, 0.005, 0.13, P.white, 6);
      f.box(s, fu + 0.026, baseY + 0.1, hv - 0.1, 0.048, 0.026, 0.004, civCol);
    }
  });

  // Ground floodlights at the four plaza corners, lit only when powered
  for (const [mu, mv] of [[-hu + 0.07, -hv + 0.07], [hu - 0.07, -hv + 0.07], [-hu + 0.07, hv - 0.07], [hu - 0.07, hv - 0.07]]) {
    floodMast(f, mu, mv, baseY, 0.26 * hs, on, rgb('#fff6d6'));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Indoor Arena (after Allegiant Stadium)                                                      */
/* ------------------------------------------------------------------------------------------ */
export function buildArena(lot: Lot): void {
  const { f, hu, hv } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const hs = Math.min(1.3, Math.max(1, Math.min(hu, hv)));

  const baseY = groundPlaza(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, {
    col: wc(rgb('#4a4e55')),
    curb: wc(rgb('#2d3036')),
    h: 0.014,
  });
  const Y = (y: number): number => baseY + y * hs;

  // 16 straight facets: the angular plan is what makes it read as a faceted shell rather than a drum
  const segs = 16;
  const ru = hu - 0.1, rv = hv - 0.2, vc = -0.1;
  const pt = oval(ru, rv, vc);
  const stone = wc(rgb('#2b2e34'));
  const ledge = wc(rgb('#3a3e45'));
  const glassA = wc(rgb('#1a1f27'));
  const glassB = wc(rgb('#2a323c'));
  const metalA = wc(rgb('#343a43'));
  const metalB = wc(rgb('#454c56'));
  const panelSilver = wc(rgb('#7c848d'));
  const silver = wc(rgb('#aeb4bb'));
  const light = rgb('#e6f0ff');
  const accent = lot.civCol;

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
    const odd = i % 2 === 0;
    // Plinth and the lower black-glass wall, leaning in
    wallOut(f, s, pt, 1.0, baseY, 1.0, Y(0.03), a0, a1, stone);
    ringUp(f, s, pt, 1.0, Y(0.03), 0.97, Y(0.03), a0, a1, ledge);
    wallOut(f, g, pt, 0.97, Y(0.03), 0.925, Y(0.138), a0, a1, odd ? glassA : glassB);
    wallOut(f, on ? e : g, pt, 0.925, Y(0.138), 0.92, Y(0.15), a0, a1, on ? light : glassA, on ? 0.9 : 0);
    // The trench, then a steeper upper wall of dark metal panels with a second line of light
    ringUp(f, s, pt, 0.92, Y(0.15), 0.88, Y(0.15), a0, a1, ledge);
    wallOut(f, m, pt, 0.88, Y(0.15), 0.8416, Y(0.198), a0, a1, i % 4 === 2 ? panelSilver : odd ? metalA : metalB);
    wallOut(f, on ? e : m, pt, 0.8416, Y(0.198), 0.832, Y(0.21), a0, a1, on ? mix(light, accent, 0.25) : metalA, on ? 0.9 : 0);
    wallOut(f, m, pt, 0.832, Y(0.21), 0.78, Y(0.275), a0, a1, i % 4 === 0 ? panelSilver : odd ? metalB : metalA);
    // Glowing crown, shallow roof facets, a pale skylight band and a dark cap
    ringUp(f, on ? e : s, pt, 0.78, Y(0.275), 0.76, Y(0.275), a0, a1, on ? light : ledge, on ? 0.85 : 0);
    ringUp(f, m, pt, 0.76, Y(0.275), 0.46, Y(0.33), a0, a1, i % 4 === 1 ? panelSilver : odd ? metalA : metalB);
    ringUp(f, on ? e : g, pt, 0.46, Y(0.33), 0.3, Y(0.345), a0, a1, on ? rgb('#b8d2ff') : wc(rgb('#7e93a8')), on ? 0.45 : 0);
    f.tri(m, [0, Y(0.345), vc], pt(0.3, Y(0.345), a1), pt(0.3, Y(0.345), a0), metalA);
  }

  // Front porch: an open colonnade over a glowing lobby, topped by a mesh LED display
  const pu = Math.min(0.34, ru * 0.36);
  const pv0 = vc + rv * 0.9, pv1 = Math.min(hv - 0.1, pv0 + 0.26);
  const porchH = 0.2 * hs;
  f.rbox(s, -pu, pv0, pu, pv1, baseY, 0.014, stone);
  f.rbox(g, -pu + 0.02, pv0, pu - 0.02, pv1 - 0.03, baseY + 0.014, 0.1 * hs, glassA);
  if (on) f.face(e, 0, pv1 - 0.03 + 0.004, 0, 1, -pu + 0.04, pu - 0.04, baseY + 0.03, baseY + 0.09 * hs, rgb('#ffd9a0'), 0.8);
  for (let i = 0; i < 6; i++) {
    const cu = -pu + 0.03 + (i / 5) * (pu * 2 - 0.06);
    f.cyl(m, cu, baseY + 0.014, pv1 - 0.012, 0.009, 0.1 * hs, silver, 6);
  }
  f.rbox(s, -pu - 0.02, pv0, pu + 0.02, pv1 + 0.01, baseY + 0.114 * hs, 0.02, metalB);
  const ledY0 = baseY + 0.134 * hs, ledY1 = baseY + porchH;
  f.rbox(s, -pu - 0.02, pv0, pu + 0.02, pv0 + 0.04, ledY0, ledY1 - ledY0, metalA);
  const cells = 8;
  for (let i = 0; i < cells; i++) {
    const c0 = -pu + (i / cells) * pu * 2 + 0.004, c1 = -pu + ((i + 1) / cells) * pu * 2 - 0.004;
    const col = on ? LED_COLS[(i * 5 + Math.floor(lot.r(12) * 6)) % LED_COLS.length] : wc(rgb('#20242a'));
    f.face(on ? e : s, (c0 + c1) / 2, pv0 + 0.044, 0, 1, -(c1 - c0) / 2, (c1 - c0) / 2, ledY0 + 0.004, ledY1 - 0.004, col, on ? 0.9 : 0, 0);
  }

  // The torch: a tall silver sculpture with a flame that burns when the arena is lit
  const tu = -hu + 0.2, tv = hv - 0.13;
  f.cyl(m, tu, baseY, tv, 0.034, 0.05 * hs, silver, 8, 0.024);
  f.cyl(m, tu, baseY + 0.05 * hs, tv, 0.024, 0.2 * hs, silver, 8, 0.012);
  if (on) f.cyl(e, tu, baseY + 0.25 * hs, tv, 0.02, 0.07 * hs, rgb('#ffa23a'), 6, 0.003, undefined, 1);
  else f.cyl(m, tu, baseY + 0.25 * hs, tv, 0.016, 0.05 * hs, wc(P.steelDark), 6, 0.003);

  // Lines of light drawn across the plaza toward the porch
  if (on) {
    for (const lu of [-0.5, -0.4, 0.4, 0.5]) {
      f.rbox(e, lu - 0.006, pv0 + 0.1, lu + 0.006, hv - 0.04, baseY, 0.0035, light, { e: 0.8 });
    }
  }
  detail(f, () => {
    for (const lu of [-0.28, 0.28]) lampPost(f, lu, hv - 0.06, baseY, 0.1, on);
  });
  for (const [mu, mv] of [[-hu + 0.07, -hv + 0.07], [hu - 0.07, -hv + 0.07], [hu - 0.07, hv - 0.07]]) {
    floodMast(f, mu, mv, baseY, 0.26 * hs, on, rgb('#e8f2ff'));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Grand Art Gallery (after the Metropolitan Museum of Art)                                    */
/* ------------------------------------------------------------------------------------------ */
export function buildArtMuseum(lot: Lot): void {
  const { f, hu, hv, lit, civCol } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty * 7;
  const stone = wc(rgb('#e0d6c0'));
  const trim = wc(rgb('#efe8d6'));
  const roofCol = wc(rgb('#aaa59a'));
  const warm = rgb('#ffd890');

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[2]),
    curb: wc(P.limestone[3]),
    h: 0.01,
  });

  // Two long gallery wings; a roof skylight strip on each
  for (const side of [-1, 1]) {
    const u0 = side < 0 ? -hu + 0.08 : 0.3;
    const u1 = side < 0 ? -0.3 : hu - 0.08;
    const topY = windowedBlock(f, u0, -hv + 0.2, u1, 0.3, plazaY, 2, {
      wall: stone, trim, roof: roofCol, bayW: 0.2, piers: true, lit, boarded, entrance: false, clutter: false,
    }, seed + side);
    f.box(g, (u0 + u1) / 2, topY, -0.24, Math.max(0.1, u1 - u0 - 0.2), 0.022, 0.55, wc(rgb('#9db7c4')));
  }

  // Central pavilion
  const pw = 0.4;
  const stepsH = 0.072;
  const yE = plazaY + stepsH;
  const bodyH = 0.275;
  f.rbox(s, -pw, -hv + 0.26, pw, 0.44, plazaY, bodyH, stone, { top: roofCol });
  // grand staircase, widest and lowest at the front
  for (let j = 0; j < 6; j++) {
    const hw = 0.34 + 0.012 * j;
    f.rbox(s, -hw, 0.4 + 0.005 * j, hw, 0.44 + 0.045 * (j + 1), plazaY, 0.012 * (6 - j), shade(trim, j % 2 === 0 ? 1 : 0.95));
  }
  // three arched openings between four pairs of columns
  for (const au of [-0.24, 0, 0.24]) {
    archFace(f, s, au, 0.44, 0, 1, 0, 0.078, yE, yE + 0.17, wc(rgb('#bdb094')), 0, 0.004);
    archFace(f, on ? e : s, au, 0.44, 0, 1, 0, 0.062, yE, yE + 0.158, on ? warm : wc(P.door), on ? 0.85 : 0, 0.008);
  }
  for (const cu of [-0.355, -0.12, 0.12, 0.355]) {
    for (const d of [-0.022, 0.022]) {
      const x = cu + d;
      f.cyl(s, x, yE, 0.47, 0.016, 0.17, trim, 8);
      f.box(s, x, yE + 0.17 - 0.008, 0.47, 0.044, 0.012, 0.044, shade(trim, 1.04));
    }
  }
  f.rbox(s, -pw - 0.03, 0.38, pw + 0.03, 0.5, yE + 0.17, 0.043, shade(trim, 1.02));
  const atticTop = plazaY + bodyH + 0.065;
  f.rbox(s, -pw + 0.02, -hv + 0.3, pw - 0.02, 0.4, plazaY + bodyH - 0.005, 0.07, shade(stone, 0.97), { top: roofCol });
  if (on) f.face(e, 0, 0.5, 0, 1, -pw - 0.03, pw + 0.03, yE + 0.187, yE + 0.195, warm, 0.8, 0.003);
  detail(f, () => {
    // statue plinths along the attic
    for (const su of [-0.3, -0.1, 0.1, 0.3]) {
      f.box(s, su, atticTop, 0.37, 0.03, 0.03, 0.03, trim);
      f.box(s, su, atticTop + 0.03, 0.37, 0.016, 0.04, 0.016, shade(stone, 0.9));
    }
    // civ-colour exhibition banners down the wings
    for (const bu of [-0.78, -0.55, 0.55, 0.78]) f.box(s, bu, plazaY + 0.07, 0.308, 0.045, 0.13, 0.006, civCol);
    for (const lu of [-hu + 0.12, hu - 0.12]) {
      lampPost(f, lu, hv - 0.08, plazaY, 0.1, on);
      f.tree(lu, hv - 0.22, 0.7, 0.9, false, plazaY);
    }
  });
  for (const fu of [-0.7, 0.7]) fountain(f, fu, 0.74, 0.1, plazaY, on);
  if (on) {
    for (const lu of [-0.5, -0.25, 0.25, 0.5]) {
      f.cyl(m, lu, plazaY, 0.82, 0.006, 0.02, P.steelDark, 5);
      f.box(e, lu, plazaY + 0.02, 0.82, 0.02, 0.008, 0.02, rgb('#fff1c9'), { e: 1 });
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Natural History Museum (after the American Museum of Natural History)                       */
/* ------------------------------------------------------------------------------------------ */

/** A lat/long band sphere (outward quads), used for the globe. */
function sphere(f: Frame, b: GeoBatch, cu: number, cy: number, cv: number, r: number, col: RGB, e = 0, seg = 10, rings = 6): void {
  for (let j = 0; j < rings; j++) {
    const l0 = -Math.PI / 2 + (j / rings) * Math.PI, l1 = -Math.PI / 2 + ((j + 1) / rings) * Math.PI;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const p = (l: number, a: number): V3 => [cu + Math.cos(l) * Math.cos(a) * r, cy + Math.sin(l) * r, cv + Math.cos(l) * Math.sin(a) * r];
      const c = shade(col, 0.94 + 0.06 * ((i + j) % 2));
      if (j === 0) f.tri(b, p(l0, a0), p(l1, a0), p(l1, a1), c, e);
      else if (j === rings - 1) f.tri(b, p(l0, a0), p(l1, a0), p(l0, a1), c, e);
      else f.quad(b, p(l0, a0), p(l1, a0), p(l1, a1), p(l0, a1), c, e);
    }
  }
}

/** A rearing long-necked dinosaur skeleton from small bone boxes, standing broadside along u. */
function dinosaurSkeleton(f: Frame, cu: number, cv: number, y: number, bone: RGB): void {
  const s = f.b.s;
  f.rbox(s, cu - 0.17, cv - 0.07, cu + 0.2, cv + 0.07, y, 0.012, shade(bone, 0.8));
  const y0 = y + 0.012;
  // hind legs
  for (const dv of [-0.022, 0.022]) f.box(s, cu + 0.1, y0, cv + dv, 0.014, 0.075, 0.012, bone);
  // tail, hips and torso
  for (let i = 0; i < 6; i++) f.box(s, cu + 0.1 + 0.03 * (i + 1), y0 + 0.07 - 0.008 * i, cv, 0.03 - 0.002 * i, 0.016 - 0.001 * i, 0.016 - 0.001 * i, bone);
  for (let i = 0; i < 4; i++) f.box(s, cu + 0.1 - 0.03 * i, y0 + 0.075 + 0.006 * i, cv, 0.03, 0.02, 0.02, bone);
  for (let i = 0; i < 4; i++) for (const dv of [-0.016, 0.016]) f.box(s, cu + 0.085 - 0.03 * i, y0 + 0.05 + 0.006 * i, cv + dv, 0.01, 0.034, 0.008, bone);
  // neck rises in a long curve, then the head
  for (let i = 0; i < 9; i++) {
    const t = (i + 1) / 9;
    f.box(s, cu - 0.02 - 0.1 * Math.pow(t, 1.5), y0 + 0.1 + 0.2 * t, cv, 0.022, 0.026 - 0.008 * t, 0.014, bone);
  }
  f.box(s, cu - 0.14, y0 + 0.31, cv, 0.034, 0.016, 0.014, bone);
}

export function buildNaturalHistoryMuseum(lot: Lot): void {
  const { f, hu, hv, lit, civCol } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 137 + lot.ty * 5;
  const brown = wc(rgb('#8b5a46'));
  const brownTrim = wc(rgb('#d3bfa0'));
  const granite = wc(rgb('#d9cdb8'));
  const graniteTrim = wc(rgb('#ece3d0'));
  const slate = wc(rgb('#76807f'));
  const copper = wc(rgb('#5f947f'));
  const warm = rgb('#ffd890');

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[2]),
    curb: wc(P.limestone[3]),
    h: 0.01,
  });

  // Main Romanesque block, three storeys
  windowedBlock(f, -0.8, -0.5, 0.8, 0.14, plazaY, 3, {
    wall: brown, trim: brownTrim, roof: slate, bayW: 0.17, piers: true, lit, boarded, entrance: false, clutter: false,
  }, seed);

  // Flanking turrets with conical copper roofs and lit arrow-slit windows
  const towerTop = plazaY + 0.46;
  for (const side of [-1, 1]) {
    const tu = side * 0.64;
    f.rbox(s, tu - 0.1, -0.06, tu + 0.1, 0.2, plazaY, 0.445, brown, { top: wc(rgb('#6f4636')) });
    f.rbox(s, tu - 0.108, -0.068, tu + 0.108, 0.208, towerTop - 0.03, 0.03, brownTrim);
    f.cyl(s, tu, towerTop, 0.07, 0.15, 0.2, copper, 8, 0.004);
    for (const fu of [-0.045, 0.045]) {
      archFace(f, on ? e : s, tu + fu, 0.2, 0, 1, 0, 0.018, plazaY + 0.28, plazaY + 0.4, on ? warm : wc(rgb('#2a313a')), on ? 0.85 : 0, 0.004);
    }
    archFace(f, on ? e : s, tu + side * 0.1, 0.07, side, 0, 0, 0.018, plazaY + 0.28, plazaY + 0.4, on ? warm : wc(rgb('#2a313a')), on ? 0.85 : 0, 0.004);
    f.cyl(m, tu, towerTop + 0.2, 0.07, 0.004, 0.06, P.white, 6);
    f.box(s, tu + 0.026, towerTop + 0.24, 0.07, 0.048, 0.024, 0.004, civCol);
  }

  // Triumphal-arch entrance: granite pavilion, four giant columns, a great central arch, statues above
  const pw = 0.38;
  const stepsH = 0.06;
  const yE = plazaY + stepsH;
  f.rbox(s, -pw, -0.2, pw, 0.42, plazaY, 0.35, granite, { top: slate });
  for (let j = 0; j < 5; j++) {
    const hw = 0.3 + 0.014 * j;
    f.rbox(s, -hw, 0.38 + 0.005 * j, hw, 0.42 + 0.05 * (j + 1), plazaY, 0.012 * (5 - j), shade(graniteTrim, j % 2 === 0 ? 1 : 0.95));
  }
  archFace(f, s, 0, 0.42, 0, 1, 0, 0.1, yE, yE + 0.24, wc(rgb('#a99c84')), 0, 0.004);
  archFace(f, on ? e : s, 0, 0.42, 0, 1, 0, 0.082, yE, yE + 0.226, on ? warm : wc(P.door), on ? 0.85 : 0, 0.008);
  for (const du of [-0.24, 0.24]) {
    f.face(s, du, 0.42, 0, 1, -0.03, 0.03, yE, yE + 0.12, wc(P.door), 0, 0.004);
  }
  for (const cu of [-0.29, -0.14, 0.14, 0.29]) {
    f.cyl(s, cu, yE, 0.455, 0.024, 0.26, graniteTrim, 8);
    f.box(s, cu, yE + 0.26 - 0.01, 0.455, 0.062, 0.014, 0.062, shade(graniteTrim, 1.04));
  }
  f.rbox(s, -pw - 0.03, 0.36, pw + 0.03, 0.49, yE + 0.26, 0.045, shade(graniteTrim, 1.02));
  f.rbox(s, -pw + 0.02, -0.14, pw - 0.02, 0.38, plazaY + 0.345, 0.06, shade(granite, 0.97), { top: slate });
  if (on) f.face(e, 0, 0.49, 0, 1, -pw - 0.03, pw + 0.03, yE + 0.292, yE + 0.298, warm, 0.8, 0.003);
  for (const su of [-0.27, -0.09, 0.09, 0.27]) {
    f.box(s, su, plazaY + 0.405, 0.36, 0.034, 0.026, 0.034, graniteTrim);
    f.box(s, su, plazaY + 0.431, 0.36, 0.02, 0.05, 0.02, shade(granite, 0.88));
  }

  // Globe in a frame of glass: posts and rails around a pale sphere, which glows at night
  const gcu = 0, gcv = -0.76;
  const frameH = 0.4;
  for (const pu of [-0.26, 0.26]) for (const pv of [gcv - 0.2, gcv + 0.2]) f.box(m, pu, plazaY, pv, 0.016, frameH, 0.016, P.white);
  for (const ry of [0.16, frameH]) {
    f.rbox(m, -0.268, gcv - 0.208, 0.268, gcv - 0.192, plazaY + ry, 0.012, P.white);
    f.rbox(m, -0.268, gcv + 0.192, 0.268, gcv + 0.208, plazaY + ry, 0.012, P.white);
    f.rbox(m, -0.268, gcv - 0.192, -0.252, gcv + 0.192, plazaY + ry, 0.012, P.white);
    f.rbox(m, 0.252, gcv - 0.192, 0.268, gcv + 0.192, plazaY + ry, 0.012, P.white);
  }
  sphere(f, on ? e : s, gcu, plazaY + 0.22, gcv, 0.15, on ? rgb('#cfe4ff') : wc(rgb('#cfd3d8')), on ? 0.85 : 0);

  detail(f, () => {
    dinosaurSkeleton(f, -0.62, 0.74, plazaY, wc(rgb('#ebe2cb')));
    for (const lu of [-hu + 0.12, hu - 0.12]) {
      lampPost(f, lu, hv - 0.08, plazaY, 0.1, on);
      f.tree(lu, hv - 0.22, 0.7, 0.9, false, plazaY);
    }
    // civ-colour banners between the turrets and the entrance
    for (const bu of [-0.48, 0.48]) f.box(s, bu, plazaY + 0.08, 0.148, 0.045, 0.16, 0.006, civCol);
  });
  if (on) {
    for (const lu of [-0.5, -0.25, 0.25, 0.5]) {
      f.cyl(m, lu, plazaY, 0.7, 0.006, 0.02, P.steelDark, 5);
      f.box(e, lu, plazaY + 0.02, 0.7, 0.02, 0.008, 0.02, rgb('#fff1c9'), { e: 1 });
    }
  }
}

export const VENUE_BUILDERS: Record<VenueStructureType, (lot: Lot) => void> = {
  arena: buildArena,
  art_museum: buildArtMuseum,
  natural_history_museum: buildNaturalHistoryMuseum,
};
