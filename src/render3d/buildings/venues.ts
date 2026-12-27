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
import { back, bikeRack, bins, flowerBed, kiosk, rollerDoor, ropeRail, seat, sideDoor } from './tradeDressing.ts';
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

/** Slim floodlight mast; the steady warm-white lamp head glows cleanly all night (`2.78`, zero 7Hz flicker). */
function floodMast(f: Frame, u: number, v: number, y: number, h: number, on: boolean, headCol: RGB): void {
  f.cyl(f.b.m, u, y, v, 0.011, h, P.steel, 6, 0.007);
  f.box(f.b.s, u, y + h, v, 0.052, 0.016, 0.026, P.steelDark);
  if (on) f.box(f.b.e, u, y + h - 0.005, v, 0.044, 0.009, 0.022, headCol, { e: 2.78 });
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
    f.rbox(on ? e : s, u0, vc - pitchV, u1, vc + pitchV, Y(0.004), 0.003, col, on ? { e: 3.08 } : {});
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

    // Open sides: a plinth, a set-back warm-lit glazed concourse (`2.42`) and a white fascia under the canopy rim
    wallOut(f, s, pt, 0.95, baseY, 0.95, Y(0.04), a0, a1, white);
    ringUp(f, s, pt, 0.95, Y(0.04), 0.93, Y(0.04), a0, a1, concrete);
    wallOut(f, on ? e : g, pt, 0.93, Y(0.04), 0.93, Y(0.2), a0, a1, on ? rgb('#ffdca6') : glassWall, on ? 2.42 : 0);
    ringDown(f, s, pt, 0.95, Y(0.2), 0.93, Y(0.2), a0, a1, shade(white, 0.9));
    wallOut(f, s, pt, 0.95, Y(0.2), 0.95, Y(0.245), a0, a1, white);
    ringUp(f, s, pt, 0.95, Y(0.245), 0.9, Y(0.245), a0, a1, shade(white, 0.96));
    wallIn(f, s, pt, 0.9, Y(0.21), 0.9, Y(0.245), a0, a1, concrete);

    // Sunlit PTFE membrane canopy (`s` white by day; cool backlit pure-hue PTFE `3.065..3.095` at night for rich contrast!)
    const memBat = on ? e : s;
    const colA = on ? rgb('#cfe4f2') : panelA;
    const colB = on ? rgb('#bed6e8') : panelB;
    ringUp(f, memBat, pt, 1.02, Y(roofY(1.02)), 0.74, Y(roofY(0.74)), a0, a1, i % 2 === 0 ? colA : colB, on ? 3.065 : 0);
    ringUp(f, memBat, pt, 0.74, Y(roofY(0.74)), 0.5, Y(roofY(0.5)), a0, a1, i % 2 === 0 ? colB : colA, on ? 3.095 : 0);
    ringDown(f, s, pt, 1.02, Y(roofY(1.02) - 0.012), 0.5, Y(roofY(0.5) - 0.012), a0, a1, shade(steel, 0.9));
    wallOut(f, s, pt, 1.02, Y(roofY(1.02) - 0.012), 1.02, Y(roofY(1.02)), a0, a1, white);

    // Oculus: compression ring and the hung steady vivid LED ring screen (`3.40`, two-sided, zero 7Hz dropout!)
    wallIn(f, m, pt, 0.5, Y(roofY(0.5) - 0.032), 0.5, Y(roofY(0.5) - 0.012), a0, a1, steel);
    const led = LED_COLS[(i + Math.floor(lot.r(11) * LED_COLS.length)) % LED_COLS.length];
    const screenB = on ? e : s;
    const screenCol = on ? led : wc(rgb('#2a2e34'));
    wallOut(f, screenB, pt, 0.46, Y(0.285), 0.46, Y(0.335), a0, a1, screenCol, on ? 3.4 : 0);
    wallIn(f, screenB, pt, 0.42, Y(0.285), 0.42, Y(0.335), a0, a1, screenCol, on ? 3.4 : 0);
    ringUp(f, m, pt, 0.46, Y(0.335), 0.42, Y(0.335), a0, a1, wc(P.steelDark));
    ringDown(f, m, pt, 0.46, Y(0.285), 0.42, Y(0.285), a0, a1, wc(P.steelDark));

    // Steady architectural cool-white luminous rim halo at night (`3.32`)
    if (on) wallOut(f, e, pt, 1.028, Y(roofY(1.02) - 0.01), 1.028, Y(roofY(1.02) - 0.002), a0, a1, rgb('#b8d6ff'), 3.32);
  }

  // Cable-net ribs over the membrane + steady pure-hue roof LED pucks (`3.42`)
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
        const p = pt(k, Y(roofY(k) + 0.008), a);
        const col = LED_COLS[(i + Math.round(k * 10)) % LED_COLS.length];
        f.flat(e, p[0] - 0.017, p[2] - 0.017, p[0] + 0.017, p[2] + 0.017, p[1], col, 3.55);
      }
    }
  }

  detail(f, () => {
    // Structural blade columns supporting the sweeping outer canopy ring
    for (let i = 0; i < segs; i++) {
      const a = ((i - 0.5) / segs) * TAU;
      const p = pt(0.965, baseY, a);
      f.box(s, p[0], baseY, p[2], 0.016, (roofY(1.0) - 0.012) * hs, 0.016, white);
    }
    // Forecourt lamp posts, illuminated reflecting pools (`3.10` moonlit sheen) & civic flagstaffs
    for (const lu of [-0.5, 0.5]) lampPost(f, lu, hv - 0.06, baseY, 0.1, on);
    for (const [pu0, pu1] of [[-hu + 0.15, -0.3], [0.3, hu - 0.15]]) {
      f.rbox(s, pu0, hv - 0.2, pu1, hv - 0.07, baseY, 0.008, wc(rgb('#a9bcc6')));
      f.rbox(on ? e : s, pu0 + 0.014, hv - 0.186, pu1 - 0.014, hv - 0.084, baseY + 0.006, 0.004, wc(rgb('#4d96bd')), on ? { e: 3.1 } : {});
    }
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
    col: wc(rgb('#8b8f97')),
    curb: wc(rgb('#b9b3a8')),
    h: 0.014,
  });
  const Y = (y: number): number => baseY + y * hs;

  // 16 straight facets: the angular plan is what makes it read as a faceted shell rather than a drum
  const segs = 16;
  const ru = hu - 0.1, rv = hv - 0.2, vc = -0.1;
  const pt = oval(ru, rv, vc);
  const stone = wc(rgb('#454b57'));
  const ledge = wc(rgb('#59616e'));
  const glassA = wc(rgb('#263447'));
  const glassB = wc(rgb('#37495f'));
  const metalA = wc(rgb('#4c586a'));
  const metalB = wc(rgb('#627086'));
  const panelSilver = wc(rgb('#98a3b0'));
  const silver = wc(rgb('#aeb4bb'));
  const light = rgb('#e6f0ff');
  const accent = lot.civCol;

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
    const odd = i % 2 === 0;
    // Plinth and the lower black-glass wall, leaning in with steady architectural light ribbons (`3.38`, zero dropout!)
    wallOut(f, s, pt, 1.0, baseY, 1.0, Y(0.03), a0, a1, stone);
    ringUp(f, s, pt, 1.0, Y(0.03), 0.97, Y(0.03), a0, a1, ledge);
    wallOut(f, g, pt, 0.97, Y(0.03), 0.925, Y(0.138), a0, a1, odd ? glassA : glassB);
    wallOut(f, on ? e : g, pt, 0.925, Y(0.138), 0.92, Y(0.152), a0, a1, on ? light : glassA, on ? 3.38 : 0);
    // The trench, then a steeper upper wall of dark metal panels with a second civ-accent LED ribbon (`3.40`)
    ringUp(f, s, pt, 0.92, Y(0.152), 0.88, Y(0.152), a0, a1, ledge);
    wallOut(f, m, pt, 0.88, Y(0.152), 0.8416, Y(0.198), a0, a1, i % 4 === 2 ? panelSilver : odd ? metalA : metalB);
    wallOut(f, on ? e : m, pt, 0.8416, Y(0.198), 0.832, Y(0.212), a0, a1, on ? mix(light, accent, 0.35) : metalA, on ? 3.4 : 0);
    wallOut(f, m, pt, 0.832, Y(0.212), 0.78, Y(0.275), a0, a1, i % 4 === 0 ? panelSilver : odd ? metalB : metalA);
    // Steady glowing crown (`3.36`), shallow faceted roof with crisp silver structural ribs & subtle skylight (`3.11`)
    ringUp(f, on ? e : s, pt, 0.78, Y(0.275), 0.755, Y(0.275), a0, a1, on ? light : ledge, on ? 3.36 : 0);
    ringUp(f, m, pt, 0.755, Y(0.275), 0.46, Y(0.33), a0, a1, i % 4 === 1 ? panelSilver : odd ? metalA : metalB);
    ringUp(f, on ? e : s, pt, 0.46, Y(0.33), 0.28, Y(0.348), a0, a1, on ? rgb('#6aa6e2') : wc(rgb('#8ca5ba')), on ? 3.11 : 0);
    f.tri(m, [0, Y(0.348), vc], pt(0.28, Y(0.348), a1), pt(0.28, Y(0.348), a0), metalA);
  }
  // Crisp silver radial roof structural ribs framing the faceted shell
  for (let i = 0; i < segs; i += 2) {
    const a = (i / segs) * TAU;
    const d = 0.012;
    ringUp(f, m, pt, 0.755, Y(0.278), 0.46, Y(0.333), a - d, a + d, silver);
    ringUp(f, m, pt, 0.46, Y(0.333), 0.28, Y(0.351), a - d, a + d, silver);
  }

  // Front porch: an open colonnade over a steady warm lobby (`2.55`), topped by a vivid LED marquee (`3.45`)
  const pu = Math.min(0.34, ru * 0.36);
  const pv0 = vc + rv * 0.9, pv1 = Math.min(hv - 0.1, pv0 + 0.26);
  const porchH = 0.2 * hs;
  f.rbox(s, -pu, pv0, pu, pv1, baseY, 0.014, stone);
  f.rbox(g, -pu + 0.02, pv0, pu - 0.02, pv1 - 0.03, baseY + 0.014, 0.1 * hs, glassA);
  if (on) f.face(e, 0, pv1 - 0.03 + 0.004, 0, 1, -pu + 0.04, pu - 0.04, baseY + 0.03, baseY + 0.092 * hs, rgb('#ffdfa0'), 2.55);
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
    f.face(on ? e : s, (c0 + c1) / 2, pv0 + 0.044, 0, 1, -(c1 - c0) / 2, (c1 - c0) / 2, ledY0 + 0.004, ledY1 - 0.004, col, on ? 3.45 : 0, 0);
  }

  // The eternal torch: tall brushed-silver monument with warm pedestal uplight (`2.50`) & sculpted orange flame (`3.72`)
  const tu = -hu + 0.2, tv = hv - 0.13;
  f.cyl(s, tu, baseY, tv, 0.062, 0.018, ledge, 8);
  if (on) f.cyl(e, tu, baseY + 0.018, tv, 0.052, 0.008, rgb('#ffdca0'), 8, 0.052, undefined, 2.5);
  f.cyl(m, tu, baseY + 0.026, tv, 0.04, 0.044 * hs, silver, 8, 0.028);
  f.cyl(m, tu, baseY + 0.026 + 0.044 * hs, tv, 0.028, 0.2 * hs, silver, 8, 0.016);
  const flameY = baseY + 0.026 + 0.244 * hs;
  if (on) {
    f.cyl(e, tu, flameY, tv, 0.028, 0.026 * hs, rgb('#ffdc78'), 8, 0.022, undefined, 2.86);
    f.cyl(e, tu, flameY + 0.026 * hs, tv, 0.024, 0.072 * hs, rgb('#ff6c1a'), 8, 0.003, undefined, 3.72);
  } else {
    f.cyl(m, tu, flameY, tv, 0.018, 0.056 * hs, wc(P.steelDark), 6, 0.003);
  }

  // Steady illuminated plaza guide lines leading toward the colonnaded porch (`3.32`)
  if (on) {
    for (const lu of [-0.5, -0.4, 0.4, 0.5]) {
      f.rbox(e, lu - 0.007, pv0 + 0.1, lu + 0.007, hv - 0.04, baseY, 0.004, light, { e: 3.32 });
    }
  }
  detail(f, () => {
    for (const lu of [-0.28, 0.28]) lampPost(f, lu, hv - 0.06, baseY, 0.1, on);
    // Brushed-steel VIP plaza security bollards along the front promenade
    for (const bu of [-0.62, -0.34, -0.14, 0.14, 0.34, 0.62]) {
      f.cyl(m, bu, baseY, hv - 0.035, 0.007, 0.028, silver, 6);
    }
  });
  for (const [mu, mv] of [[-hu + 0.07, -hv + 0.07], [hu - 0.07, -hv + 0.07], [hu - 0.07, hv - 0.07]]) {
    floodMast(f, mu, mv, baseY, 0.26 * hs, on, rgb('#e8f2ff'));
  }

  // Fan side of the forecourt: ticket booths with queue rails, banner poles, benches, bins and planting.
  const roofTint = wc(rgb('#b8463c'));
  for (const sd of [-1, 1]) {
    kiosk(f, sd * 0.6, hv - 0.17, baseY, wc(rgb('#e4e0d6')), roofTint);
    ropeRail(f, sd * 0.5, hv - 0.085, sd * 0.72, hv - 0.085, baseY, silver, wc(rgb('#8c2f36')));
    seat(f, sd * (hu - 0.14), hv - 0.3, baseY, false);
    flowerBed(f, sd * hu - sd * 0.075 - 0.03, 0.34, sd * hu - sd * 0.075 + 0.03, 0.56, baseY, 31 + sd, ledge);
    detail(f, () => {
      for (const pv of [hv - 0.28, hv - 0.44]) {
        f.box(m, sd * 0.43, baseY, pv, 0.009, 0.15, 0.009, silver);
        f.box(s, sd * 0.43 + sd * 0.022, baseY + 0.075, pv, 0.034, 0.068, 0.005, accent);
      }
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Grand Art Gallery (after the Metropolitan Museum of Art)                                    */
/* ------------------------------------------------------------------------------------------ */
export function buildArtMuseum(lot: Lot): void {
  const { f, hu, hv, lit, civCol } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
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

  // Two long gallery wings crowned with raised Beaux-Arts barrel crystal skylights (soft `2.16` gallery glow at night!)
  const skyDay = wc(rgb('#a8c5d0'));
  for (const side of [-1, 1]) {
    const u0 = side < 0 ? -hu + 0.08 : 0.3;
    const u1 = side < 0 ? -0.3 : hu - 0.08;
    const topY = windowedBlock(f, u0, -hv + 0.2, u1, 0.3, plazaY, 2, {
      wall: stone, trim, roof: roofCol, bayW: 0.2, piers: true, lit, boarded, entrance: false, clutter: false,
    }, seed + side);
    const skU0 = u0 + 0.09, skU1 = u1 - 0.09;
    const skV0 = -0.52, skV1 = 0.05;
    if (skU1 - skU0 > 0.1) {
      // Limestone skylight curb + calibrated warm museum barrel laylight (`2.075`) + bold steel ribs & apex ridge bar
      f.rbox(s, skU0 - 0.012, skV0 - 0.012, skU1 + 0.012, skV1 + 0.012, topY, 0.018, trim);
      f.barrelV(on ? e : s, skU0, skU1, skV0 + 0.01, skV1 - 0.01, topY + 0.018, 0.048, on ? rgb('#e2c694') : skyDay, 8, on ? 2.075 : 0);
      f.barrelV(m, skU0 - 0.002, skU1 + 0.002, skV0, skV0 + 0.01, topY + 0.019, 0.052, wc(P.steelDark), 8, 0, wc(P.steelDark));
      f.barrelV(m, skU0 - 0.002, skU1 + 0.002, skV1 - 0.01, skV1, topY + 0.019, 0.052, wc(P.steelDark), 8, 0, wc(P.steelDark));
      for (const rv of [skV0 + (skV1 - skV0) * 0.33, skV0 + (skV1 - skV0) * 0.67]) {
        f.barrelV(m, skU0 - 0.002, skU1 + 0.002, rv - 0.007, rv + 0.007, topY + 0.019, 0.052, wc(P.steelDark), 8);
      }
      f.rbox(m, (skU0 + skU1) * 0.5 - 0.008, skV0, (skU0 + skU1) * 0.5 + 0.008, skV1, topY + 0.068, 0.009, wc(P.steelDark));
    }
  }

  // Central Beaux-Arts pavilion with stepped saucer skylight dome & steady warm arched portico
  const pw = 0.4;
  const stepsH = 0.072;
  const yE = plazaY + stepsH;
  const bodyH = 0.275;
  f.rbox(s, -pw, -hv + 0.26, pw, 0.44, plazaY, bodyH, stone, { top: roofCol });
  // Grand staircase, widest and lowest at the front
  for (let j = 0; j < 6; j++) {
    const hw = 0.34 + 0.012 * j;
    f.rbox(s, -hw, 0.4 + 0.005 * j, hw, 0.44 + 0.045 * (j + 1), plazaY, 0.012 * (6 - j), shade(trim, j % 2 === 0 ? 1 : 0.95));
  }
  // Three steady warm arched grand portals (`2.54`) between four pairs of classical Corinthian columns
  for (const au of [-0.24, 0, 0.24]) {
    archFace(f, s, au, 0.44, 0, 1, 0, 0.078, yE, yE + 0.17, wc(rgb('#bdb094')), 0, 0.004);
    archFace(f, on ? e : s, au, 0.44, 0, 1, 0, 0.062, yE, yE + 0.158, on ? warm : wc(P.door), on ? 2.54 : 0, 0.008);
  }
  for (const cu of [-0.355, -0.12, 0.12, 0.355]) {
    for (const d of [-0.022, 0.022]) {
      const x = cu + d;
      f.box(s, x, yE, 0.47, 0.042, 0.012, 0.042, shade(trim, 0.95));
      f.cyl(s, x, yE + 0.012, 0.47, 0.016, 0.158, trim, 8);
      f.box(s, x, yE + 0.17 - 0.008, 0.47, 0.044, 0.012, 0.044, shade(trim, 1.04));
    }
  }
  f.rbox(s, -pw - 0.03, 0.38, pw + 0.03, 0.5, yE + 0.17, 0.043, shade(trim, 1.02));
  const atticTop = plazaY + bodyH + 0.065;
  f.rbox(s, -pw + 0.02, -hv + 0.3, pw - 0.02, 0.4, plazaY + bodyH - 0.005, 0.07, shade(stone, 0.97), { top: roofCol });
  // Central Beaux-Arts domed rotunda lantern (`2.10` soft dome + `2.52` lantern cupola ring under copper finial!)
  const rotV = (-hv + 0.3 + 0.4) * 0.5 - 0.04;
  f.cyl(s, 0, atticTop, rotV, 0.24, 0.032, trim, 12);
  f.dome(on ? e : s, 0, atticTop + 0.032, rotV, 0.21, on ? rgb('#ebd4a8') : skyDay, 12, 4, 0.55, on ? 2.1 : 0);
  const cupBase = atticTop + 0.032 + 0.21 * 0.55 - 0.006;
  f.cyl(on ? e : s, 0, cupBase, rotV, 0.052, 0.024, on ? warm : trim, 10, 0.052, undefined, on ? 2.52 : 0);
  f.cyl(m, 0, cupBase + 0.024, rotV, 0.056, 0.024, wc(P.copper), 10, 0.006);
  if (on) f.face(e, 0, 0.5, 0, 1, -pw - 0.03, pw + 0.03, yE + 0.186, yE + 0.196, warm, 2.46, 0.003);
  detail(f, () => {
    // Sculpted bronze statues on stone plinths along the attic cornice + bronze forecourt centerpiece sculpture
    for (const su of [-0.3, -0.1, 0.1, 0.3]) {
      f.box(s, su, atticTop, 0.37, 0.03, 0.03, 0.03, trim);
      f.cyl(m, su, atticTop + 0.03, 0.37, 0.012, 0.044, wc(P.copperDark), 6, 0.008);
    }
    // Forecourt monumental bronze plinth flanked by the twin fountains
    f.box(s, 0, plazaY, 0.8, 0.068, 0.036, 0.068, trim);
    f.cyl(m, 0, plazaY + 0.036, 0.8, 0.02, 0.056, wc(P.copperDark), 8, 0.014);
    // Civ-colour exhibition banners down the wings
    for (const bu of [-0.78, -0.55, 0.55, 0.78]) f.box(s, bu, plazaY + 0.07, 0.308, 0.045, 0.13, 0.006, civCol);
    for (const lu of [-hu + 0.12, hu - 0.12]) {
      lampPost(f, lu, hv - 0.08, plazaY, 0.1, on);
      f.tree(lu, hv - 0.22, 0.7, 0.9, false, plazaY);
    }
  });
  // Exact animated fountain coordinates preserved for `kineticInfra.ts` (-0.7, 0.74) & (0.7, 0.74)!
  for (const fu of [-0.7, 0.7]) fountain(f, fu, 0.74, 0.1, plazaY, on);
  if (on) {
    for (const lu of [-0.5, -0.25, 0.25, 0.5]) {
      f.cyl(m, lu, plazaY, 0.82, 0.006, 0.02, P.steelDark, 5);
      f.box(e, lu, plazaY + 0.02, 0.82, 0.02, 0.01, 0.02, rgb('#fff1c9'), { e: 2.7 });
    }
  }

  // A forecourt people use: clipped beds along the wings, benches, rope lines at the stair and the art-handling door.
  for (const sd of [-1, 1]) {
    flowerBed(f, sd * 0.44, 0.335, sd * 0.86, 0.39, plazaY, seed + 11 + sd, trim);
    seat(f, sd * 0.53, 0.55, plazaY, true);
    seat(f, sd * 0.53, 0.45, plazaY, true);
    ropeRail(f, sd * 0.14, 0.73, sd * 0.14, 0.9, plazaY, wc(rgb('#b89452')), wc(rgb('#8c2f36')));
    bikeRack(f, sd * 0.5, hv - 0.1, plazaY);
  }
  rollerDoor(f, back(-hv + 0.26), 0.08, plazaY, 0.15, 0.11, wc(rgb('#8c8a80')), trim);
  sideDoor(f, back(-hv + 0.26), -0.14, plazaY, wc(P.door), { canopy: trim });
  bins(f, 0.2, -hv + 0.18, plazaY, 2);
  if (!boarded) kiosk(f, -0.34, hv - 0.14, plazaY, wc(rgb('#2f5570')), wc(P.copper));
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
function dinosaurSkeleton(f: Frame, cu: number, cv: number, y: number, bone: RGB, on = false): void {
  const s = f.b.s;
  const bBat = on ? f.b.e : s;
  const bOpt = on ? { e: 2.08 } : {};
  f.rbox(s, cu - 0.17, cv - 0.07, cu + 0.2, cv + 0.07, y, 0.012, shade(P.slateDark, 1.2));
  const y0 = y + 0.012;
  // hind legs
  for (const dv of [-0.022, 0.022]) f.box(bBat, cu + 0.1, y0, cv + dv, 0.014, 0.075, 0.012, bone, bOpt);
  // tail, hips and torso
  for (let i = 0; i < 6; i++) f.box(bBat, cu + 0.1 + 0.03 * (i + 1), y0 + 0.07 - 0.008 * i, cv, 0.03 - 0.002 * i, 0.016 - 0.001 * i, 0.016 - 0.001 * i, bone, bOpt);
  for (let i = 0; i < 4; i++) f.box(bBat, cu + 0.1 - 0.03 * i, y0 + 0.075 + 0.006 * i, cv, 0.03, 0.02, 0.02, bone, bOpt);
  for (let i = 0; i < 4; i++) for (const dv of [-0.016, 0.016]) f.box(bBat, cu + 0.085 - 0.03 * i, y0 + 0.05 + 0.006 * i, cv + dv, 0.01, 0.034, 0.008, bone, bOpt);
  // neck rises in a long curve, then the head
  for (let i = 0; i < 9; i++) {
    const t = (i + 1) / 9;
    f.box(bBat, cu - 0.02 - 0.1 * Math.pow(t, 1.5), y0 + 0.1 + 0.2 * t, cv, 0.022, 0.026 - 0.008 * t, 0.014, bone, bOpt);
  }
  f.box(bBat, cu - 0.14, y0 + 0.31, cv, 0.034, 0.016, 0.014, bone, bOpt);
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

  // Main Romanesque block (three storeys) crowned with a steep pitched slate hip roof & copper ridge cresting
  const mainTop = windowedBlock(f, -0.8, -0.5, 0.8, 0.14, plazaY, 3, {
    wall: brown, trim: brownTrim, roof: slate, bayW: 0.17, piers: true, lit, boarded, parapet: false, entrance: false, clutter: false,
  }, seed);
  f.hip(s, 0, mainTop, -0.18, 1.56, 0.6, 0.115, slate);
  f.box(m, 0, mainTop + 0.115, -0.18, 0.96, 0.016, 0.014, copper);

  // Flanking turrets with conical copper roofs, gilded finials & steady warm arrow-slit windows (`2.48`)
  const towerTop = plazaY + 0.46;
  for (const side of [-1, 1]) {
    const tu = side * 0.64;
    f.rbox(s, tu - 0.1, -0.06, tu + 0.1, 0.2, plazaY, 0.445, brown, { top: wc(rgb('#6f4636')) });
    f.rbox(s, tu - 0.108, -0.068, tu + 0.108, 0.208, towerTop - 0.03, 0.03, brownTrim);
    f.cyl(s, tu, towerTop, 0.07, 0.15, 0.2, copper, 8, 0.004);
    for (const fu of [-0.045, 0.045]) {
      archFace(f, on ? e : s, tu + fu, 0.2, 0, 1, 0, 0.018, plazaY + 0.28, plazaY + 0.4, on ? warm : wc(rgb('#2a313a')), on ? 2.48 : 0, 0.004);
    }
    archFace(f, on ? e : s, tu + side * 0.1, 0.07, side, 0, 0, 0.018, plazaY + 0.28, plazaY + 0.4, on ? warm : wc(rgb('#2a313a')), on ? 2.48 : 0, 0.004);
    f.cyl(m, tu, towerTop + 0.2, 0.07, 0.004, 0.06, P.white, 6);
    f.box(s, tu + 0.026, towerTop + 0.24, 0.07, 0.048, 0.024, 0.004, civCol);
  }

  // Triumphal-arch entrance: granite pavilion, four giant columns, steady warm grand arch (`2.56`), statues above
  const pw = 0.38;
  const stepsH = 0.06;
  const yE = plazaY + stepsH;
  f.rbox(s, -pw, -0.2, pw, 0.42, plazaY, 0.35, granite, { top: slate });
  for (let j = 0; j < 5; j++) {
    const hw = 0.3 + 0.014 * j;
    f.rbox(s, -hw, 0.38 + 0.005 * j, hw, 0.42 + 0.05 * (j + 1), plazaY, 0.012 * (5 - j), shade(graniteTrim, j % 2 === 0 ? 1 : 0.95));
  }
  archFace(f, s, 0, 0.42, 0, 1, 0, 0.1, yE, yE + 0.24, wc(rgb('#a99c84')), 0, 0.004);
  archFace(f, on ? e : s, 0, 0.42, 0, 1, 0, 0.082, yE, yE + 0.226, on ? warm : wc(P.door), on ? 2.56 : 0, 0.008);
  for (const du of [-0.24, 0.24]) {
    f.face(s, du, 0.42, 0, 1, -0.03, 0.03, yE, yE + 0.12, wc(P.door), 0, 0.004);
  }
  for (const cu of [-0.29, -0.14, 0.14, 0.29]) {
    f.box(s, cu, yE, 0.455, 0.056, 0.014, 0.056, shade(graniteTrim, 0.94));
    f.cyl(s, cu, yE + 0.014, 0.455, 0.024, 0.246, graniteTrim, 8);
    f.box(s, cu, yE + 0.26 - 0.01, 0.455, 0.062, 0.014, 0.062, shade(graniteTrim, 1.04));
  }
  f.rbox(s, -pw - 0.03, 0.36, pw + 0.03, 0.49, yE + 0.26, 0.045, shade(graniteTrim, 1.02));
  f.rbox(s, -pw + 0.02, -0.14, pw - 0.02, 0.38, plazaY + 0.345, 0.06, shade(granite, 0.97), { top: slate });
  if (on) f.face(e, 0, 0.49, 0, 1, -pw - 0.03, pw + 0.03, yE + 0.29, yE + 0.3, warm, 2.46, 0.003);
  for (const su of [-0.27, -0.09, 0.09, 0.27]) {
    f.box(s, su, plazaY + 0.405, 0.36, 0.034, 0.026, 0.034, graniteTrim);
    f.cyl(m, su, plazaY + 0.431, 0.36, 0.013, 0.05, wc(P.copperDark), 6, 0.009);
  }

  // Rose Center Earth & Space Cube: white steel space-frame + translucent base plinth + cosmic azure planet sphere (`3.26`) & brass equatorial ring!
  const gcu = 0, gcv = -0.76;
  const frameH = 0.4;
  f.rbox(s, -0.27, gcv - 0.21, 0.27, gcv + 0.21, plazaY, 0.022, graniteTrim);
  for (const pu of [-0.26, 0.26]) for (const pv of [gcv - 0.2, gcv + 0.2]) f.box(m, pu, plazaY + 0.022, pv, 0.016, frameH - 0.022, 0.016, P.white);
  for (const ry of [0.18, frameH]) {
    f.rbox(m, -0.268, gcv - 0.208, 0.268, gcv - 0.192, plazaY + ry, 0.012, P.white);
    f.rbox(m, -0.268, gcv + 0.192, 0.268, gcv + 0.208, plazaY + ry, 0.012, P.white);
    f.rbox(m, -0.268, gcv - 0.192, -0.252, gcv + 0.192, plazaY + ry, 0.012, P.white);
    f.rbox(m, 0.252, gcv - 0.192, 0.268, gcv + 0.192, plazaY + ry, 0.012, P.white);
  }
  // Support pedestal + glowing cosmic blue-azure Hayden Planetarium Sphere (`3.26`) with gilded equatorial ring
  f.cyl(m, gcu, plazaY + 0.022, gcv, 0.024, 0.08, P.steel, 8);
  sphere(f, on ? e : s, gcu, plazaY + 0.22, gcv, 0.148, on ? rgb('#78c0ff') : wc(rgb('#5c96bd')), on ? 3.26 : 0);
  f.cyl(m, gcu, plazaY + 0.214, gcv, 0.168, 0.012, wc(P.gold), 12, 0.168);

  detail(f, () => {
    // Museum dinosaur exhibit on wider dark-granite pedestal (clear of stairs & bollards!) with plaque & spotlight sheen
    f.rbox(s, -0.84, 0.63, -0.38, 0.85, plazaY, 0.016, wc(P.slateDark));
    dinosaurSkeleton(f, -0.62, 0.74, plazaY + 0.016, wc(rgb('#ebe2cb')), on);
    f.box(m, -0.41, plazaY + 0.016, 0.83, 0.034, 0.022, 0.012, wc(P.gold));
    if (on) {
      f.box(e, -0.81, plazaY + 0.016, 0.82, 0.018, 0.009, 0.014, rgb('#ffe6a8'), { e: 2.66 });
      f.box(e, -0.41, plazaY + 0.016, 0.65, 0.018, 0.009, 0.014, rgb('#ffe6a8'), { e: 2.66 });
    }
    for (const lu of [-hu + 0.12, hu - 0.12]) {
      lampPost(f, lu, hv - 0.08, plazaY, 0.1, on);
      f.tree(lu, hv - 0.22, 0.7, 0.9, false, plazaY);
    }
    // Civ-colour banners between the turrets and the entrance
    for (const bu of [-0.48, 0.48]) f.box(s, bu, plazaY + 0.08, 0.148, 0.045, 0.16, 0.006, civCol);
  });
  if (on) {
    // 4 forecourt uplight bollards framing the grand entrance stairs cleanly (well clear of dinosaur pedestal at u <= -0.38!)
    for (const lu of [-0.34, -0.17, 0.17, 0.34]) {
      f.cyl(m, lu, plazaY, 0.74, 0.006, 0.02, P.steelDark, 5);
      f.box(e, lu, plazaY + 0.02, 0.74, 0.02, 0.01, 0.02, rgb('#fff1c9'), { e: 2.7 });
    }
  }

  // Visitor life round the stairs: beds below the turrets, benches, a ticket booth and queue, bikes by the gate.
  for (const sd of [-1, 1]) {
    flowerBed(f, sd * 0.43, 0.225, sd * 0.78, 0.29, plazaY, seed + 7 + sd, graniteTrim);
    seat(f, sd * 0.56, 0.38, plazaY, true);
  }
  if (!boarded) kiosk(f, 0.6, 0.66, plazaY, wc(rgb('#5f947f')), wc(rgb('#8b5a46')));
  ropeRail(f, 0.46, 0.76, 0.76, 0.76, plazaY, wc(rgb('#b89452')), wc(rgb('#8c2f36')));
  bikeRack(f, 0.52, hv - 0.11, plazaY);
  bins(f, 0.72, hv - 0.12, plazaY, 2);
  sideDoor(f, back(-0.5), 0.56, plazaY, wc(P.door), { canopy: brownTrim });
}

export const VENUE_BUILDERS: Record<VenueStructureType, (lot: Lot) => void> = {
  arena: buildArena,
  art_museum: buildArtMuseum,
  natural_history_museum: buildNaturalHistoryMuseum,
};
