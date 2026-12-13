/**
 * Real-world commercial & industrial park landmarks (verified architectural references).
 *
 *   - apple_park_ring          (business_park): Apple Park, Cupertino (Foster + Partners)
 *   - johnson_wax_hq           (business_park): SC Johnson Administration Building & Research Tower, Racine (Frank Lloyd Wright)
 *   - bmw_welt_showroom        (showroom):      BMW Welt, Munich (Coop Himmelb(l)au)
 *   - renault_yellow_masts     (logistics_hub): Renault Distribution Centre / The Spectrum, Swindon (Norman Foster)
 *   - lingotto_test_track      (auto_plant):    Lingotto Building, Turin (Giacomo Mattè-Trucco)
 *   - transparent_car_factory  (auto_plant):    Gläserne Manufaktur (Transparent Factory), Dresden (HENN)
 *   - mclaren_crescent_campus  (pharma_lab):    McLaren Technology Centre, Woking (Norman Foster)
 *   - van_nelle_daylight_works (factory):       Van Nelle Factory (Van Nellefabriek), Rotterdam (Brinkman & Van der Vlugt)
 *
 * Every builder scales cleanly across 1x1..4x4 lots at all 4 rotations, stays strictly inside lot
 * bounds, emits > 100 triangles with near-only `detail()` props, preserves crown height in core/lodFar,
 * has zero degenerate or coplanar-overlapping triangles, and emits zero emissive when unpowered/abandoned.
 */
import { rgb, shade, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  car,
  detail,
  lampPost,
  pad,
  parapet,
  weatherCol,
  windowRows,
  type Lot,
} from '../kit.ts';
import type { RealWorldDesign } from './types.ts';
import { paint, panels, stripes } from '../civicKit.ts';

const Y0 = 0.008;

/** Helper: emits a clean cylindrical ring (annulus) made of N radial trapezoidal wall segments with zero overlaps. */
function buildRingWall(
  lot: Lot,
  rIn: number,
  rOut: number,
  y: number,
  h: number,
  segs: number,
  col: RGB,
  batch: Lot['f']['b']['s'],
  emis = 0
): void {
  const { f } = lot;
  const topC = shade(col, 1.06);
  const sideC = shade(col, 0.94);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const o0x = c0 * rOut, o0z = s0 * rOut;
    const o1x = c1 * rOut, o1z = s1 * rOut;
    const i0x = c0 * rIn, i0z = s0 * rIn;
    const i1x = c1 * rIn, i1z = s1 * rIn;
    // Outer wall
    f.quad(batch, [o1x, y, o1z], [o0x, y, o0z], [o0x, y + h, o0z], [o1x, y + h, o1z], col, emis);
    // Inner courtyard wall
    f.quad(batch, [i0x, y, i0z], [i1x, y, i1z], [i1x, y + h, i1z], [i0x, y + h, i0z], sideC, emis);
    // Top roof ring
    f.quad(batch, [i0x, y + h, i0z], [i1x, y + h, i1z], [o1x, y + h, o1z], [o0x, y + h, o0z], topC, 0);
  }
}

/** 1. Apple Park, Cupertino (`business_park`): 4-storey curved-glass ring, white aluminum canopies & wooded inner park. */
function buildAppleParkRing(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB) => weatherCol(lot, c);

  // Lush meadow lawn base
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#78a455')), 0, Y0);
  const rMax = Math.min(hu, hv) - 0.055;
  const rOut = rMax * 0.92;
  const rIn = rOut * 0.56;
  const segs = 20;
  const whiteAlum = wc(rgb('#eef2f6'));
  const glass = wc(rgb('#4d7f9c'));

  // 4 stacked curved-glass floors alternating with sweeping white anodized-aluminum canopy fins
  let y = Y0 + 0.002;
  const flH = FLOOR_H * 0.64;
  const finH = 0.014;
  for (let fl = 0; fl < 4; fl++) {
    buildRingWall(lot, rIn, rOut, y, flH, segs, glass, f.b.g, activeLit > 0 ? 0.19 : 0);
    y += flH + 0.002;
    // Projecting solar canopy overhang ring (slightly wider outside & inside)
    buildRingWall(lot, rIn - 0.016, rOut + 0.022, y, finH, segs, whiteAlum, f.b.m, 0);
    y += finH + 0.002;
  }
  // Rooftop photovoltaic solar ring on top of the 4th canopy
  buildRingWall(lot, rIn + 0.012, rOut - 0.012, y + 0.002, 0.01, segs, wc(rgb('#3d6a96')), f.b.g, 0);

  // Inner courtyard pond + orchard trees (near-only detail)
  f.cyl(f.b.g, 0, Y0 + 0.006, 0, rIn * 0.36, 0.006, rgb('#3cb4d0'), 12, rIn * 0.36, undefined, activeLit > 0 ? 3.1 : 0);
  detail(f, () => {
    const leaf = wc(rgb('#497a42'));
    const trunk = wc(rgb('#6b4d35'));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const tr = rIn * 0.66;
      const tu = Math.cos(a) * tr, tv = Math.sin(a) * tr;
      f.cyl(f.b.s, tu, Y0 + 0.002, tv, 0.008, 0.036, trunk, 5);
      f.ellipsoid(f.b.s, tu, Y0 + 0.056, tv, 0.032, 0.026, 0.032, leaf, 7, 4);
    }
    if (!boarded) {
      lampPost(f, -rOut * 0.9, hv - 0.06, Y0, 0.09, activeLit > 0);
      lampPost(f, rOut * 0.9, hv - 0.06, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 2. SC Johnson Administration Building & Research Tower, Racine (`business_park`): Cherokee-red brick & Pyrex glass tubes. */
function buildJohnsonWaxHq(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB) => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8c0b2')), 0, Y0);
  const brick = wc(rgb('#9f4334')); // signature Cherokee Red brick
  const pyrex = wc(rgb('#a4cedb'));
  const cream = wc(rgb('#e6dcc8'));

  // Low streamlined horizontal Great Workroom podium on right/front
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.56;
  const pH = FLOOR_H * 1.45;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, pH * 0.62, brick);
  // Continuous horizontal Pyrex glass-tube clerestory ribbon
  f.rbox(f.b.g, u0 + 0.015, v0 + 0.015, u1 - 0.015, v1 - 0.015, Y0 + pH * 0.62 + 0.003, pH * 0.24, pyrex, {
    e: activeLit > 0 ? 0.21 : 0,
  });
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + pH * 0.86 + 0.006, pH * 0.16, brick, { top: cream });

  // Signature Frank Lloyd Wright cantilevered Research Tower rising from narrow taproot core on rear-left
  const tU = -hu * 0.34, tV = -hv * 0.24;
  const tR = Math.min(hu, hv) * 0.3;
  const baseY = Y0 + pH * 1.02 + 0.012;
  // Narrow central taproot core
  f.cyl(f.b.s, tU, baseY, tV, tR * 0.55, 0.06, brick, 10);
  let ty = baseY + 0.062;
  // 5 alternating cantilevered Cherokee-red brick bands & Pyrex glass-tube lab bands
  for (let i = 0; i < 5; i++) {
    const w = tR * 1.02;
    f.rbox(f.b.s, tU - w, tV - w, tU + w, tV + w, ty, 0.036, brick);
    ty += 0.038;
    f.rbox(f.b.g, tU - w * 0.94, tV - w * 0.94, tU + w * 0.94, tV + w * 0.94, ty, 0.04, pyrex, {
      e: activeLit > 0 ? 0.22 : 0,
    });
    ty += 0.042;
  }
  // Rounded brick cap on Research Tower
  f.rbox(f.b.s, tU - tR * 0.98, tV - tR * 0.98, tU + tR * 0.98, tV + tR * 0.98, ty, 0.028, brick, { top: cream });

  detail(f, () => {
    // Carport entrance canopy columns along +v
    for (const cu of [-hu * 0.4, 0, hu * 0.4]) {
      f.cyl(f.b.s, cu, Y0, hv * 0.72, 0.016, 0.075, cream, 8);
      f.cyl(f.b.s, cu, Y0 + 0.076, hv * 0.72, 0.055, 0.012, cream, 8);
    }
    if (!boarded) lampPost(f, hu * 0.68, hv * 0.76, Y0, 0.1, activeLit > 0);
  });
  detail(f, () => {
    // the Great Workroom's lily-pad skylights on the podium roof
    panels(f, u0 + 0.08, v1 - 0.15, u1 - 0.08, v1 - 0.08, Y0 + pH * 1.02 + 0.0085, 6, pyrex, 0.45);
    panels(f, hu * 0.14, v0 + 0.1, u1 - 0.08, v0 + 0.18, Y0 + pH * 1.02 + 0.0085, 3, pyrex, 0.45);
  });
}

/** 3. BMW Welt, Munich (`showroom`): Twisted hourglass glass Double Cone & sweeping stainless-steel Cloud roof. */
function buildBmwWeltShowroom(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB) => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cdc6b8')), 0, Y0);
  const steel = wc(rgb('#e2e9f0'));
  const pvDark = wc(rgb('#344252'));
  const glass = wc(rgb('#6296b4'));

  // Main glazed exhibition hall on left & rear
  const u0 = -hu * 0.84, u1 = hu * 0.24, v0 = -hv * 0.76, v1 = hv * 0.48;
  const hallH = FLOOR_H * 2.0;
  f.rbox(f.b.g, u0, v0, u1, v1, Y0, hallH, glass, { e: activeLit > 0 ? 0.2 : 0 });

  // Signature hourglass Double Cone vortex on front-right (+u, +v)
  const cU = hu * 0.44, cV = hv * 0.18;
  const rBase = Math.min(hu, hv) * 0.36;
  const rWaist = rBase * 0.52;
  const hLow = hallH * 0.56;
  const hHigh = hallH * 0.48;
  // Lower cone tapering inward to waist
  f.cyl(f.b.g, cU, Y0, cV, rBase, hLow, glass, 14, rWaist, undefined, activeLit > 0 ? 0.22 : 0);
  // Upper cone flaring outward up to the Cloud roof
  f.cyl(f.b.g, cU, Y0 + hLow + 0.002, cV, rWaist, hHigh, glass, 14, rBase * 1.12, undefined, activeLit > 0 ? 0.22 : 0);
  // Structural steel waist collar ring
  f.cyl(f.b.m, cU, Y0 + hLow - 0.008, cV, rWaist + 0.016, 0.018, steel, 14);

  // Sweeping floating stainless-steel "Cloud" space-frame roof over both hall & Double Cone
  const roofY = Y0 + hLow + hHigh + 0.006;
  f.rbox(f.b.m, -hu * 0.88, -hv * 0.8, hu * 0.88, hv * 0.62, roofY, 0.036, steel);
  // Integrated black glass-foil photovoltaic array on upper cloud surface
  f.rbox(f.b.g, -hu * 0.74, -hv * 0.66, hu * 0.22, hv * 0.42, roofY + 0.038, 0.01, pvDark);

  detail(f, () => {
    // Structural steel perimeter columns under the floating Cloud edge
    for (const cu of [-hu * 0.76, -hu * 0.24, hu * 0.76]) {
      f.cyl(f.b.m, cu, Y0, hv * 0.56, 0.014, roofY - Y0, steel, 6);
    }
    if (!boarded) {
      car(f, -hu * 0.46, hv * 0.72, true, wc(rgb('#265ea8')), Y0);
      car(f, -hu * 0.08, hv * 0.72, true, steel, Y0);
      lampPost(f, hu * 0.72, hv * 0.76, Y0, 0.11, activeLit > 0);
    }
  });
  detail(f, () => {
    // standing seams on the cloud roof and a red-carpet approach to the cone
    stripes(f, hu * 0.3, hu * 0.82, -hv * 0.72, hv * 0.54, roofY + 0.0385, 4, 0.016, wc(rgb('#8fa6bc')));
    paint(f, cU - 0.05, cV + rBase + 0.01, cU + 0.05, hv * 0.9, Y0 + 0.0025, wc(rgb('#b04a3c')));
  });
}

/** 4. Renault Distribution Centre / The Spectrum, Swindon (`logistics_hub`): Bright Renault-yellow steel masts & tension umbrellas. */
function buildRenaultYellowMasts(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB) => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#71777d')), 0, Y0);
  const yellow = wc(rgb('#f0be24')); // signature Renault-yellow structural steel
  const silver = wc(rgb('#d4dce2'));
  const roofMem = wc(rgb('#c8cdd2'));
  const glass = wc(rgb('#4d7f9c'));

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.34;
  const h = FLOOR_H * 1.85;
  // Column-free modular warehouse volume with silver ribbed panels + front glass showroom band
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, silver, { top: roofMem });
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.42, (u1 - u0) * 0.42, Y0 + 0.025, Y0 + h * 0.76, glass, activeLit > 0 ? 0.2 : 0, 0.005);

  // Iconic bright yellow external tubular steel masts rising cleanly above the roof + umbrella suspension arches
  const mastH = h + 0.2;
  const roofY = Y0 + h + 0.004;
  const muList = [u0 + 0.06, 0, u1 - 0.06];
  const mvList = [v0 + 0.06, v1 - 0.06];
  for (const mu of muList) {
    for (const mv of mvList) {
      f.cyl(f.b.m, mu, Y0, mv, 0.018, mastH, yellow, 8);
      // Yellow umbrella arch beams radiating across the roof
      f.box(f.b.m, mu, roofY + 0.025, mv, 0.16, 0.018, 0.018, yellow);
      f.box(f.b.m, mu, roofY + 0.025, mv, 0.018, 0.018, 0.16, yellow);
    }
  }
  // Longitudinal yellow ridge beams connecting masts
  for (const mv of mvList) {
    f.rbox(f.b.m, u0 + 0.06, mv - 0.01, u1 - 0.06, mv + 0.01, roofY + 0.06, 0.016, yellow);
  }

  detail(f, () => {
    // Diagonal tension rods from mast tops to mid-span roof beams
    for (const mu of muList) {
      f.rbox(f.b.m, mu - 0.008, v0 + 0.06, mu + 0.008, v1 - 0.06, roofY + 0.085, 0.012, yellow);
    }
    if (!boarded) {
      car(f, -hu * 0.4, hv * 0.68, true, yellow, Y0);
      car(f, hu * 0.4, hv * 0.68, true, silver, Y0);
      lampPost(f, -hu * 0.78, hv * 0.76, Y0, 0.11, activeLit > 0);
    }
  });
  detail(f, () => {
    // roof lights between the masts and yellow bay lines on the apron
    panels(f, u0 + 0.13, (v0 + v1) * 0.5 - 0.05, u1 - 0.13, (v0 + v1) * 0.5 + 0.05, roofY + 0.0025, 4, glass, 0.45);
    stripes(f, -hu * 0.72, hu * 0.72, hv * 0.78, hv * 0.9, Y0 + 0.0025, 6, 0.014, yellow);
  });
}

/** 5. Lingotto Building, Turin (`auto_plant`): 5-storey reinforced-concrete grid factory with banked rooftop oval test track. */
function buildLingottoTestTrack(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB) => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty * 59;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8d8a82')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.82, v1 = hv * 0.56;
  const conc = wc(rgb('#d6d0c4'));
  const trackGrey = wc(rgb('#4d535a'));
  const greenGarden = wc(rgb('#55874d'));
  const h = FLOOR_H * 3.1;

  // Massive disciplined reinforced-concrete factory monolith
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, conc, { top: trackGrey });
  const ys = [Y0 + 0.04, Y0 + FLOOR_H * 0.95, Y0 + FLOOR_H * 1.75, Y0 + FLOOR_H * 2.45];
  for (const side of [0, 1, 2, 3] as const) {
    windowRows(f, u0, v0, u1, v1, side, ys, seed + side * 13, {
      bays: Math.max(4, Math.round((u1 - u0) / 0.16)),
      winH: 0.045,
      wFrac: 0.74,
      lit: activeLit,
      office: true,
      col: rgb('#4d6b80'),
      sill: shade(conc, 0.88),
    });
  }

  // Iconic rooftop banked oval test track framing the lush hanging garden!
  const ry = Y0 + h + 0.004;
  // Outer safety wall parapet around perimeter of track
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, ry, 0.044, 0.022, conc);
  // Raised banked parabolic curve decks at east & west ends of the oval
  const bankW = (u1 - u0) * 0.16;
  f.rbox(f.b.s, u0 + 0.036, v0 + 0.036, u0 + 0.036 + bankW, v1 - 0.036, ry, 0.028, wc(rgb('#5c636b')));
  f.rbox(f.b.s, u1 - 0.036 - bankW, v0 + 0.036, u1 - 0.036, v1 - 0.036, ry, 0.028, wc(rgb('#5c636b')));
  // Inner Renzo Piano rooftop hanging garden framed cleanly inside the oval straightaways
  const gU0 = u0 + 0.06 + bankW, gU1 = u1 - 0.06 - bankW;
  const gV0 = v0 + (v1 - v0) * 0.28, gV1 = v1 - (v1 - v0) * 0.28;
  if (gU1 - gU0 > 0.1 && gV1 - gV0 > 0.08) {
    parapet(f, gU0, gV0, gU1, gV1, ry, 0.018, 0.014, conc);
    f.rbox(f.b.s, gU0 + 0.016, gV0 + 0.016, gU1 - 0.016, gV1 - 0.016, ry, 0.008, greenGarden);
  }

  detail(f, () => {
    if (!boarded) {
      // Test cars speeding along the rooftop straightaways!
      car(f, 0, v1 - 0.08, true, wc(rgb('#d13b32')), ry + 0.004);
      car(f, -hu * 0.16, v0 + 0.08, true, wc(rgb('#f0c42d')), ry + 0.004);
      lampPost(f, -hu * 0.72, hv * 0.76, Y0, 0.11, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.76, Y0, 0.11, activeLit > 0);
    }
  });
  detail(f, () => {
    // lane markings on the two straights of the rooftop track
    if (gV0 - v0 > 0.1) {
      stripes(f, u0 + 0.06 + bankW, u1 - 0.06 - bankW, gV0 - 0.04, gV0 - 0.028, ry + 0.0025, 5, 0.05, wc(rgb('#f2ead4')));
      stripes(f, u0 + 0.06 + bankW, u1 - 0.06 - bankW, gV1 + 0.028, gV1 + 0.04, ry + 0.0025, 5, 0.05, wc(rgb('#f2ead4')));
    }
  });
}

/** 6. Gläserne Manufaktur / Transparent Factory, Dresden (`auto_plant`): All-glass pavilion & cylindrical glass Car Tower. */
function buildTransparentCarFactory(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB) => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#77a356')), 0, Y0);
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.84, hu * 0.86, hv * 0.82, Y0, 0.006, wc(rgb('#d6d2c8')));
  const y1 = Y0 + 0.006;

  const glass = wc(rgb('#6aa0bc'));
  const maple = wc(rgb('#c89c66')); // signature maple-wood assembly floor glow
  const alum = wc(rgb('#e4e9ee'));

  // Transparent glass assembly pavilion on left/center with warm maple floor deck visible through glass
  const u0 = -hu * 0.8, u1 = hu * 0.18, v0 = -hv * 0.74, v1 = hv * 0.56;
  const pavH = FLOOR_H * 2.15;
  f.rbox(f.b.s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, y1, 0.022, maple);
  f.rbox(f.b.g, u0, v0, u1, v1, y1 + 0.024, pavH, glass, { e: activeLit > 0 ? 0.2 : 0 });
  f.rbox(f.b.m, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, y1 + 0.024 + pavH + 0.004, 0.022, alum);

  // Signature 40-meter cylindrical glass Car Delivery Tower on front-right!
  const tU = hu * 0.52, tV = hv * 0.1;
  const tR = Math.min(hu, hv) * 0.28;
  const tH = FLOOR_H * 4.4;
  f.cyl(f.b.g, tU, y1, tV, tR, tH, glass, 14, tR, undefined, activeLit > 0 ? 0.22 : 0);
  // Horizontal aluminum shelf rings inside the cylindrical car silo
  for (let i = 1; i <= 5; i++) {
    f.cyl(f.b.m, tU, y1 + (i / 6) * tH, tV, tR + 0.006, 0.01, alum, 14);
  }
  f.cyl(f.b.m, tU, y1 + tH + 0.003, tV, tR + 0.014, 0.022, alum, 14);
  if (activeLit > 0) {
    f.cyl(f.b.e, tU, y1 + tH + 0.026, tV, tR * 0.55, 0.012, rgb('#90e6ff'), 12, tR * 0.55, undefined, 2.95);
  }

  detail(f, () => {
    // External vertical glass curtain-wall mullions
    for (let i = 0; i < 4; i++) {
      const mu = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 3);
      f.box(f.b.m, mu, y1 + 0.024, v1 + 0.008, 0.01, pavH, 0.01, alum);
    }
    if (!boarded) {
      car(f, -hu * 0.36, hv * 0.72, true, wc(rgb('#2c6cb0')), y1);
      lampPost(f, hu * 0.72, hv * 0.72, y1, 0.11, activeLit > 0);
    }
  });
  detail(f, () => {
    // roof lights on the pavilion and a tree-lined walk to the tower
    panels(f, u0 + 0.05, v0 + 0.12, u1 - 0.05, v1 - 0.12, y1 + 0.024 + pavH + 0.0285, 3, glass, 0.3);
    for (const k of [0, 1, 2, 3]) paint(f, -hu * 0.7 + k * hu * 0.36, hv * 0.64, -hu * 0.56 + k * hu * 0.36, hv * 0.7, y1 + 0.0025, wc(rgb('#4f7a3c')));
  });
}

/** 7. McLaren Technology Centre, Woking (`pharma_lab`): Sweeping curved-glass crescent campus & formal semicircular lake. */
function buildMcLarenCrescentCampus(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB) => weatherCol(lot, c);

  // Green Surrey park landscape
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6f9c52')), 0, Y0);
  const r = Math.min(hu, hv) - 0.055;
  const silver = wc(rgb('#dce4ec'));
  const roofGrey = wc(rgb('#aab9c6'));
  const glass = wc(rgb('#4d86a4'));
  const h = FLOOR_H * 1.85;
  const segs = 12;

  // Rear semicircular curved-glass & silver-aluminum crescent building (-v half)
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI + (i / segs) * Math.PI;
    const a1 = Math.PI + ((i + 1) / segs) * Math.PI;
    const x0 = Math.cos(a0) * r, z0 = Math.sin(a0) * r;
    const x1 = Math.cos(a1) * r, z1 = Math.sin(a1) * r;
    // Curved rear wall & roof pie wedge
    f.quad(f.b.s, [x1, Y0, z1], [x0, Y0, z0], [x0, Y0 + h, z0], [x1, Y0 + h, z1], silver);
    f.tri(f.b.s, [0, Y0 + h, 0], [x1, Y0 + h, z1], [x0, Y0 + h, z0], i % 2 ? roofGrey : shade(roofGrey, 1.1));
  }
  // Sweeping straight/gently curved lakeside glass facade along v = 0 + cantilevered silver roof overhang
  f.face(f.b.g, 0, 0, 0, 1, -r * 0.96, r * 0.96, Y0 + 0.01, Y0 + h - 0.02, glass, activeLit > 0 ? 0.2 : 0, 0.005);
  f.rbox(f.b.m, -r * 0.98, -0.02, r * 0.98, 0.08, Y0 + h + 0.003, 0.02, silver);

  // Front semicircular cooling lake completing the exact circle (+v half)!
  const waterY = Y0 + 0.006;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI;
    const a1 = ((i + 1) / segs) * Math.PI;
    const x0 = Math.cos(a0) * r * 0.94, z0 = Math.sin(a0) * r * 0.94;
    const x1 = Math.cos(a1) * r * 0.94, z1 = Math.sin(a1) * r * 0.94;
    f.tri(f.b.g, [0, waterY, 0.03], [x1, waterY, Math.max(0.03, z1)], [x0, waterY, Math.max(0.03, z0)], rgb('#36aac8'), activeLit > 0 ? 3.1 : 0);
  }

  detail(f, () => {
    // Lakeside steel louver struts under cantilevered canopy
    for (let i = -3; i <= 3; i++) {
      f.cyl(f.b.m, i * (r * 0.25), Y0, 0.055, 0.008, h, silver, 6);
    }
    if (!boarded) {
      lampPost(f, -r * 0.72, 0.09, Y0, 0.1, activeLit > 0);
      lampPost(f, r * 0.72, 0.09, Y0, 0.1, activeLit > 0);
    }
  });
  detail(f, () => {
    // slot roof lights across the crescent
    for (let i = 0; i < 3; i++) paint(f, -r * (0.56 - i * 0.1), -r * (0.3 + i * 0.2), r * (0.56 - i * 0.1), -r * (0.23 + i * 0.2), Y0 + h + 0.0025, glass);
    // lakeside terrace and clipped planting beyond the water
    paint(f, -r * 0.98, 0.085, -r * 0.55, 0.115, Y0 + 0.0025, wc(rgb('#d9d2c2')));
    paint(f, r * 0.55, 0.085, r * 0.98, 0.115, Y0 + 0.0025, wc(rgb('#d9d2c2')));
    for (const su of [-1, 1]) {
      paint(f, su * hu * 0.9 - 0.035, hv * 0.62, su * hu * 0.9 + 0.035, hv * 0.9, Y0 + 0.0025, wc(rgb('#4f7a3c')));
      paint(f, su * hu * 0.68 - 0.06, hv * 0.84, su * hu * 0.68 + 0.06, hv * 0.9, Y0 + 0.0025, wc(rgb('#d8a84e')));
    }
  });
}

/** 8. Van Nelle Factory, Rotterdam (`factory`): Modernist glass-and-steel daylight factory, diagonal conveyor bridges & rooftop tearoom rotunda. */
function buildVanNelleFactory(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB) => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8d877c')), 0, Y0);
  const cream = wc(rgb('#e4e6e8'));
  const steel = wc(rgb('#788490'));
  const glass = wc(rgb('#6496b2'));

  // Main tall 4-storey Modernist curtain-wall factory bar at rear
  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const mV0 = -hv * 0.82, mV1 = -hv * 0.14;
  const mainH = FLOOR_H * 3.5;
  f.rbox(f.b.s, u0, mV0, u1, mV1, Y0, mainH, cream, { top: wc(rgb('#b9a88a')) });
  // Continuous horizontal steel-and-glass daylight bands wrapping front & sides
  for (let fl = 0; fl < 4; fl++) {
    const fy = Y0 + 0.03 + fl * (FLOOR_H * 0.82);
    f.face(f.b.g, 0, mV1, 0, 1, -(u1 - u0) * 0.48, (u1 - u0) * 0.48, fy, fy + 0.056, glass, activeLit > 0 ? 0.2 : 0, 0.005);
  }

  // Signature circular cantilevered glass-and-steel Rooftop Tearoom Rotunda!
  const rotY = Y0 + mainH + 0.004;
  const rotR = Math.min(u1 - u0, mV1 - mV0) * 0.34;
  f.cyl(f.b.s, hu * 0.24, rotY, (mV0 + mV1) * 0.5, rotR * 0.6, 0.04, steel, 10);
  f.cyl(f.b.g, hu * 0.24, rotY + 0.042, (mV0 + mV1) * 0.5, rotR, 0.085, glass, 12, rotR, undefined, activeLit > 0 ? 0.22 : 0);
  f.cyl(f.b.m, hu * 0.24, rotY + 0.129, (mV0 + mV1) * 0.5, rotR * 1.12, 0.018, cream, 12);

  // Parallel lower expedition & warehouse bar across internal factory street (+v)
  const wV0 = hv * 0.28, wV1 = hv * 0.78;
  const whH = FLOOR_H * 1.35;
  f.rbox(f.b.s, u0, wV0, u1, wV1, Y0, whH, cream, { top: wc(rgb('#82995c')) });
  f.face(f.b.g, 0, wV1, 0, 1, -(u1 - u0) * 0.46, (u1 - u0) * 0.46, Y0 + 0.04, Y0 + whH - 0.03, glass, activeLit > 0 ? 0.19 : 0, 0.005);

  // Iconic diagonal enclosed glass-and-steel conveyor bridges spanning high across the factory street!
  for (const bu of [-hu * 0.44, hu * 0.22]) {
    const bU0 = bu - 0.045, bU1 = bu + 0.045;
    const yHi = Y0 + mainH * 0.66;
    const yLo = Y0 + whH + 0.01;
    // Sloped bridge deck + glass side walls + roof
    f.quad(f.b.m, [bU0, yHi, mV1 + 0.008], [bU1, yHi, mV1 + 0.008], [bU1, yLo, wV0 - 0.008], [bU0, yLo, wV0 - 0.008], steel);
    f.quad(f.b.g, [bU0, yHi, mV1 + 0.008], [bU0, yLo, wV0 - 0.008], [bU0, yLo + 0.055, wV0 - 0.008], [bU0, yHi + 0.055, mV1 + 0.008], glass, activeLit > 0 ? 0.2 : 0);
    f.quad(f.b.g, [bU1, yLo, wV0 - 0.008], [bU1, yHi, mV1 + 0.008], [bU1, yHi + 0.055, mV1 + 0.008], [bU1, yLo + 0.055, wV0 - 0.008], glass, activeLit > 0 ? 0.2 : 0);
    f.quad(f.b.m, [bU1, yHi + 0.055, mV1 + 0.008], [bU0, yHi + 0.055, mV1 + 0.008], [bU0, yLo + 0.055, wV0 - 0.008], [bU1, yLo + 0.055, wV0 - 0.008], cream);
  }

  detail(f, () => {
    // External vertical steel stair-tower ribs on main bar
    for (const ru of [-hu * 0.72, 0, hu * 0.72]) {
      f.box(f.b.m, ru, Y0, mV1 + 0.01, 0.018, mainH, 0.014, steel);
    }
    if (!boarded) {
      lampPost(f, -hu * 0.72, hv * 0.06, Y0, 0.1, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.06, Y0, 0.1, activeLit > 0);
    }
  });
  detail(f, () => {
    // factory street markings and a skylight run on the low bar
    stripes(f, -hu * 0.8, hu * 0.8, hv * 0.04, hv * 0.075, Y0 + 0.0025, 6, 0.09, cream);
    panels(f, u0 + 0.06, wV0 + 0.04, u1 - 0.06, wV0 + 0.09, Y0 + whH + 0.0025, 5, glass, 0.3);
  });
}

export const COMMERCIAL_INDUSTRIAL_REAL_WORLD: readonly RealWorldDesign[] = [
  {
    id: 'apple_park_ring',
    structure: 'business_park',
    label: 'Ring-shaped glass corporate campus',
    inspiredBy: 'Apple Park, Cupertino',
    minEra: 4,
    build: buildAppleParkRing,
  },
  {
    id: 'johnson_wax_hq',
    structure: 'business_park',
    label: 'Red-brick campus with cantilevered research tower',
    inspiredBy: 'SC Johnson Administration Building & Research Tower, Racine',
    minEra: 3,
    build: buildJohnsonWaxHq,
  },
  {
    id: 'bmw_welt_showroom',
    structure: 'showroom',
    label: 'Double-cone glass showroom under steel cloud roof',
    inspiredBy: 'BMW Welt, Munich',
    minEra: 4,
    build: buildBmwWeltShowroom,
  },
  {
    id: 'renault_yellow_masts',
    structure: 'logistics_hub',
    label: 'Yellow-masted suspension distribution hub',
    inspiredBy: 'Renault Distribution Centre (The Spectrum), Swindon',
    minEra: 4,
    build: buildRenaultYellowMasts,
  },
  {
    id: 'lingotto_test_track',
    structure: 'auto_plant',
    label: 'Concrete assembly plant with rooftop test track',
    inspiredBy: 'Lingotto Building, Turin',
    minEra: 3,
    build: buildLingottoTestTrack,
  },
  {
    id: 'transparent_car_factory',
    structure: 'auto_plant',
    label: 'All-glass car factory with cylindrical delivery tower',
    inspiredBy: 'Gläserne Manufaktur (Transparent Factory), Dresden',
    minEra: 4,
    build: buildTransparentCarFactory,
  },
  {
    id: 'mclaren_crescent_campus',
    structure: 'pharma_lab',
    label: 'Crescent glass clean-tech campus on cooling lake',
    inspiredBy: 'McLaren Technology Centre, Woking',
    minEra: 4,
    build: buildMcLarenCrescentCampus,
  },
  {
    id: 'van_nelle_daylight_works',
    structure: 'factory',
    label: 'Glass daylight factory with diagonal conveyor bridges',
    inspiredBy: 'Van Nelle Factory (Van Nellefabriek), Rotterdam',
    minEra: 3,
    build: buildVanNelleFactory,
  },
];
