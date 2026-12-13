/**
 * NYC architectural style expansion across all 3 densities (Low D1, Medium D2, High D3 / Age 3 Skyline):
 *  - Low Density (D1): Queens Brick Rowhouse, NYC Corner Bodega & Deli, Classic Manhattan Streamline Diner,
 *    West Village Brick Carriage House
 *  - Medium Density (D2): SoHo Cast-Iron Loft, Upper West Side Beaux-Arts Mansion, Brooklyn DUMBO Brick Loft,
 *    Midtown Art Deco Boutique Hotel
 *  - High Density (D3 — Age 3): 30 Rockefeller Plaza (Comcast Building), Citigroup Center (601 Lexington Ave),
 *    432 Park Avenue (Billionaires' Row Pencil Supertall)
 */
import { RGB, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Lot,
  P,
  awning,
  chimneyStack,
  cornice,
  detail,
  lampPost,
  mansard,
  pad,
  pick,
  pitchedRoof,
  plinth,
  stripedAwning,
  waterTank,
  windowedBlock,
} from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  IRON_DARK,
  RED_BEACON,
  WARM_LIT,
  clampFloorCount,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  lotMetrics,
  rectRing,
} from './shared.ts';
import { Face, fireEscape, nycRoof, panel, yellowCab, nycStreet, nycKerb } from './dressing.ts';

const QUEENS_BRICK: RGB[] = [rgb('#9f4b39'), rgb('#8f4232'), rgb('#ab5c44'), rgb('#854033')];
const CAST_IRON_CREAM = rgb('#ece7dc');
const UWS_LIMESTONE = rgb('#e1d7c3');
const DUMBO_BRICK = rgb('#8c3d30');
const ROCK_LIMESTONE = rgb('#d8d0c0');
const ROCK_ALUMINUM = rgb('#b8c1ca');
const CITI_ALUMINUM = rgb('#dce3ea');
const CITI_GLASS = rgb('#4a667c');
const PARK432_CONCRETE = rgb('#ece9e2');
const PARK432_GLASS = rgb('#445a6e');
const DINER_CHROME = rgb('#cfd8e0');
const DINER_RED = rgb('#c4352f');
const BODEGA_GREEN = rgb('#1f6b43');
const BODEGA_YELLOW = rgb('#e8b938');

// ================================================================== LOW DENSITY (D1)

/** Queens / Astoria red-brick semi-detached rowhouse with stone porch stoop, gabled roof & bay dormer. */
export function buildNycQueensRowhouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(pick(QUEENS_BRICK, lot.r(464)));
  const trim = wc(P.limestone[2]);
  const slate = wc(rgb('#556372'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, 0.01);
  const bv1 = v1 - Math.min(0.14, d * 0.24);
  const floors = clampFloorCount(lot, 2, 3);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    bv1,
    0.012,
    floors,
    { wall: brick, trim, roof: slate, lit, boarded, parapet: false },
    seed
  );

  // Covered front porch deck & sandstone steps
  const porchD = Math.min(0.11, hv - bv1 - 0.03);
  if (porchD >= 0.04) {
    f.rbox(s, u0 + 0.03, bv1 + 0.002, u1 - 0.03, bv1 + porchD, 0.012, 0.036, trim);
    f.rbox(s, u0 + 0.02, bv1 + 0.002, u1 - 0.02, bv1 + porchD + 0.01, 0.012 + FLOOR_H * 0.92, 0.022, slate);
    detail(f, () => {
      for (const pu of [u0 + 0.05, u1 - 0.05]) {
        f.box(s, pu, 0.048, bv1 + porchD - 0.01, 0.014, FLOOR_H * 0.88 - 0.036, 0.014, trim);
      }
    });
  }

  const roofTop = pitchedRoof(f, u0, v0, u1, bv1, yTop, 0.135, slate, {
    kind: 'gable',
    overhang: 0.022,
    lit: boarded ? 0 : lit,
    seed,
    trim,
  });
  detail(f, () => {
    chimneyStack(f, u0 + Math.min(0.14, w * 0.22), v0 + 0.12, roofTop - 0.04, 0.06, brick);
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.08, on);
  });
  nycKerb(lot);
}

/** NYC Corner Bodega & Delicatessen: 2-story brick corner storefront, striped awning, produce & glowing sign. */
export function buildNycBodega(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(pick(QUEENS_BRICK, lot.r(465)));
  const trim = wc(P.limestone[1]);
  const roof = wc(rgb('#9d958a'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  const floors = clampFloorCount(lot, 2, 3);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: brick, trim, roof, lit, boarded, parapet: true, shop: true },
    seed
  );

  // Iconic bright green-and-yellow NYC deli awning + glowing fascia signbox
  stripedAwning(f, 0, u0 + 0.02, u1 - 0.02, v1 + 0.004, 0.012 + FLOOR_H * 0.78, 0.052, wc(BODEGA_GREEN), wc(BODEGA_YELLOW));
  const signW = Math.min(w * 0.76, 0.62);
  f.box(s, 0, 0.012 + FLOOR_H * 0.92, v1 + 0.014, signW, 0.040, 0.016, wc(BODEGA_GREEN));
  if (on) {
    f.box(f.b.e, 0, 0.012 + FLOOR_H * 0.93, v1 + 0.025, signW - 0.03, 0.028, 0.006, AMBER_LIT, { e: 0.92 });
  }

  // Rooftop stair bulkhead & HVAC condenser
  f.rbox(s, u0 + 0.06, v0 + 0.06, u0 + Math.min(0.24, w * 0.36), v0 + Math.min(0.22, d * 0.36), yTop + 0.004, 0.058, shade(brick, 0.88), {
    top: roof,
  });
  detail(f, () => {
    // Sidewalk fruit/flower crate display stands
    const standV = Math.min(hv - 0.03, v1 + 0.035);
    f.box(s, -w * 0.24, 0.012, standV, Math.min(0.14, w * 0.24), 0.034, 0.036, wc(rgb('#d96636')));
    f.box(s, w * 0.24, 0.012, standV, Math.min(0.14, w * 0.24), 0.034, 0.036, wc(rgb('#4d9a3e')));
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.085, on);
  });
  fireEscape(f, { side: 0, plane: v1, half: w / 2 }, u1 - 0.14, 0.012, yTop, FLOOR_H);
}

/** Classic Manhattan Streamline Stainless-Steel Diner Car with chrome overhang & neon rooftop sign. */
export function buildNycDiner(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, d, boarded, on, wc } = m;
  const s = f.b.s;
  const met = f.b.m;

  const chrome = wc(DINER_CHROME);
  const accent = wc(DINER_RED);
  const darkBase = wc(IRON_DARK);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  const du0 = u0 + 0.02;
  const du1 = u1 - 0.02;
  const dv0 = v0 + d * 0.10;
  const dv1 = v1 - d * 0.14;
  const bodyH = FLOOR_H * 1.35;

  // Lower dark-red enamel wainscot + upper fluted stainless diner body + glowing wrap-around counter windows
  f.rbox(s, du0, dv0, du1, dv1, 0.012, bodyH * 0.34, accent);
  const winY0 = 0.012 + bodyH * 0.34;
  const winH = bodyH * 0.42;
  const winCol = dayGlassTint(P.winDay, WARM_LIT, on, 0.16);
  f.rbox(f.b.g, du0 + 0.008, dv0 + 0.008, du1 - 0.008, dv1 - 0.008, winY0 + 0.002, winH - 0.004, winCol, { e: on ? 0.58 : 0 });
  const fasciaY = winY0 + winH;
  f.rbox(met, du0 - 0.012, dv0 - 0.012, du1 + 0.012, dv1 + 0.012, fasciaY, bodyH * 0.26, chrome, { top: shade(chrome, 0.92) });

  // Streamline red stripe wrapping the chrome canopy
  f.rbox(s, du0 - 0.016, dv0 - 0.016, du1 + 0.016, dv1 + 0.016, fasciaY + 0.010, 0.012, accent);

  // Iconic neon DINER rooftop pylon sign (strictly gated on `on`)
  const roofY = fasciaY + bodyH * 0.26 + 0.003;
  const signW = Math.min(0.42, (du1 - du0) * 0.65);
  f.box(met, 0, roofY, (dv0 + dv1) * 0.5 + 0.04, signW, 0.085, 0.026, darkBase);
  if (on) {
    f.box(f.b.e, 0, roofY + 0.014, (dv0 + dv1) * 0.5 + 0.056, signW - 0.03, 0.055, 0.008, RED_BEACON, { e: 0.92 });
  }
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.085, on);
  });
  const fr: Face = { side: 0, plane: lot.hv - 0.061, half: 1 };
  if (!boarded) for (let i = 0; i < 2; i++) panel(f, fr, -0.16 + i * 0.2, -0.04 + i * 0.2, 0.012, 0.03, rgb('#38b7b0'), 0.012);
  yellowCab(f, lot.hu - 0.1, 0.01, lot.hv - 0.04);
}

/** West Village Historic Brick Carriage House with arched timber carriage doors & skylight studio dormer. */
export function buildNycCarriageHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(rgb('#8c4335'));
  const timber = wc(rgb('#4d3324'));
  const trim = wc(P.limestone[1]);
  const roof = wc(rgb('#38404a'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[0]), 0, 0.01);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    2,
    { wall: brick, trim, roof, lit, boarded, parapet: true },
    seed
  );

  // Wide recessed timber carriage door bay facing the cobblestone street (+v)
  const doorW = Math.min(0.30, w * 0.48);
  f.box(s, 0, 0.014, v1 + 0.008, doorW, FLOOR_H * 0.88, 0.012, timber);
  f.box(s, 0, 0.014 + FLOOR_H * 0.88, v1 + 0.010, doorW + 0.04, 0.018, 0.016, trim);

  // Rooftop artist studio skylight monitor (classic Greenwich Village renovation)
  const monW = w * 0.58;
  const monD = (v1 - v0) * 0.42;
  f.box(s, 0, yTop + 0.004, -0.02, monW, 0.068, monD, shade(brick, 0.92), { top: roof });
  f.box(f.b.g, 0, yTop + 0.016, monD * 0.5 - 0.016, monW * 0.82, 0.046, 0.010, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.58 : 0,
  });

  detail(f, () => {
    if (!boarded) lampPost(f, u0 + 0.04, hv - 0.04, 0.01, 0.08, on);
  });
  nycKerb(lot);
}

// ================================================================== MEDIUM DENSITY (D2)

/** SoHo Cast-Iron Loft Building: iconic cream Corinthian columned iron facade, tall arched windows & bracketed cornice. */
export function buildNycSohoCastIron(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, heightScale, boarded, on, lit, wc, seed } = m;
  const met = f.b.m;

  const cream = wc(CAST_IRON_CREAM);
  const trim = wc(shade(CAST_IRON_CREAM, 0.90));
  const roof = wc(rgb('#9d958a'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  const floors = Math.max(4, Math.min(7, Math.round(4.6 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: cream, trim, roof, lit, boarded, parapet: false, shop: true, piers: true },
    seed
  );

  // Horizontal cast-iron floor entablatures + ornate vertical pilasters proud of piers
  for (let fl = 1; fl < floors; fl++) {
    plinth(f, u0, v0, u1, v1, 0.012 + fl * FLOOR_H - 0.004, 0.014, trim, 0.014);
  }
  // Heavy bracketed cast-iron Italianate roof cornice
  cornice(f, u0, v0, u1, v1, yTop + 0.003, cream, 0.028, 0.024);

  // SoHo freight loading dock stoop & black wrought-iron fire escape
  detail(f, () => {
    f.box(met, 0, 0.012, v1 + 0.018, w * 0.86, 0.026, 0.026, IRON_DARK);
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.085, on);
  });
  nycRoof(f, u0, v0, u1, v1, yTop + 0.027, seed, wc(rgb('#8f8a84')));
  fireEscape(f, { side: 0, plane: v1, half: w / 2 }, u1 - 0.14, 0.012, yTop, FLOOR_H);
}

/** Upper West Side / Fifth Ave Beaux-Arts Limestone Mansion with rusticated base, mansard roof & copper cresting. */
export function buildNycUwsLimestone(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, heightScale, boarded, on, lit, wc, seed } = m;
  const met = f.b.m;

  const limestone = wc(UWS_LIMESTONE);
  const trim = wc(shade(UWS_LIMESTONE, 1.07));
  const slate = wc(rgb('#424f5c'));
  const copper = wc(rgb('#5d9a86'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);

  const floors = Math.max(3, Math.min(6, Math.round(3.8 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: limestone, trim, roof: slate, lit, boarded, parapet: false, piers: true },
    seed
  );

  // Classical Beaux-Arts stone balustrade cornice & steep slate mansard attic with verdigris cresting
  cornice(f, u0, v0, u1, v1, yTop + 0.003, trim, 0.024, 0.022);
  const mansTop = mansard(f, u0, v0, u1, v1, yTop + 0.030, 0.125, slate, boarded ? 0 : lit, seed);
  f.box(met, 0, mansTop + 0.004, 0, Math.max(0.12, w * 0.48), 0.020, 0.016, copper);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, u0 + 0.04, hv - 0.04, 0.01, 0.085, on);
      lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.085, on);
    }
  });
  nycKerb(lot);
}

/** Brooklyn DUMBO Brick Warehouse Loft: rugged brick factory conversion with multi-pane glazing & wooden water tower. */
export function buildNycDumboLoft(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(DUMBO_BRICK);
  const trim = wc(rgb('#3d4249'));
  const roof = wc(rgb('#9d958a'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  const floors = Math.max(3, Math.min(6, Math.round(4.2 * Math.min(1.35, heightScale))));
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: brick, trim, roof, lit, boarded, parapet: true, shop: true, piers: true },
    seed
  );

  // Painted brick rooftop elevator penthouse + iconic Brooklyn rooftop wooden water tower
  f.rbox(s, u0 + w * 0.10, v0 + d * 0.12, u0 + w * 0.44, v0 + d * 0.44, yTop + 0.004, 0.095, shade(brick, 0.90), { top: roof });
  waterTank(f, u1 - w * 0.24, v0 + d * 0.24, yTop + 0.004, Math.min(1.1, Math.max(0.70, Math.min(w, d) * 0.80)));

  detail(f, () => {
    // Steel fire escape ladder & industrial canopy
    f.box(met, 0, 0.012 + FLOOR_H * 0.85, v1 + 0.020, Math.min(0.32, w * 0.45), 0.014, 0.032, IRON_DARK);
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.085, on);
  });
  fireEscape(f, { side: 0, plane: v1, half: w / 2 }, u1 - 0.15, 0.012, yTop, FLOOR_H);
}

/** Midtown Art Deco Boutique Hotel: warm buff-terracotta setbacks, gold lobby marquee & stepped rooftop crown. */
export function buildNycMidtownHotel(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const terra = wc(rgb('#c8a782'));
  const trim = wc(rgb('#e3d3b8'));
  const gold = wc(rgb('#c99f44'));
  const roof = wc(rgb('#b1a898'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  const lowerFl = Math.max(2, Math.min(3, Math.round(2.4 * Math.min(1.3, heightScale))));
  const y1 = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    lowerFl,
    { wall: terra, trim, roof, lit, boarded, parapet: false, shop: true, clutter: false },
    seed
  );
  cornice(f, u0, v0, u1, v1, y1 + 0.003, trim, 0.016, 0.016);

  const ins = Math.min(0.11, Math.min(w, d) * 0.16);
  const upperFl = Math.max(2, Math.min(3, Math.round(1.9 * Math.min(1.3, heightScale))));
  const y2 = windowedBlock(
    f,
    u0 + ins,
    v0 + ins,
    u1 - ins,
    v1 - ins,
    y1 + 0.022,
    upperFl,
    { wall: shade(terra, 1.04), trim: gold, roof, lit, boarded, parapet: true, clutter: false },
    seed + 13
  );

  // Illuminated gold hotel lobby marquee + glass rooftop Deco crown lantern
  awning(f, 0, -Math.min(0.18, w * 0.25), Math.min(0.18, w * 0.25), v1 + 0.004, 0.012 + FLOOR_H * 0.78, 0.052, gold);
  f.rbox(s, u0 + ins * 1.6, v0 + ins * 1.6, u1 - ins * 1.6, v1 - ins * 1.6, y2 + 0.004, 0.040, trim, { top: roof });
  f.box(
    f.b.g,
    0,
    y2 + 0.048,
    0,
    Math.max(0.06, (w - ins * 3) * 0.45),
    0.020,
    Math.max(0.06, (d - ins * 3) * 0.45),
    dayGlassTint(P.winDay, WARM_LIT, on, 0.16),
    { e: on ? 0.58 : 0 }
  );
}

// ================================================================== HIGH DENSITY (D3 — AGE 3 SKYSCRAPERS)

/**
 * 30 Rockefeller Plaza (Comcast Building, Midtown NYC — 70 stories, 260 m).
 * Raymond Hood's Art Deco Indiana limestone waterfall slab stepping inward symmetrically along its long axis,
 * accented with vertical aluminum spandrel ribs and the illuminated Top of the Rock observation crown!
 */
export function buildNyc30Rock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(ROCK_LIMESTONE);
  const trim = wc(shade(ROCK_LIMESTONE, 1.07));
  const alum = wc(ROCK_ALUMINUM);
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  // Slender monumental slab depth (d * 0.56) stepping symmetrically inward along u (30 Rock's signature cascade!)
  const sd = Math.min(d * 0.62, w * 0.72);
  const sv0 = -sd * 0.5;
  const sv1 = sd * 0.5;

  // Tier 1: Full-width broad plaza base
  const y1 = windowedBlock(
    f,
    u0,
    sv0,
    u1,
    sv1,
    0.012,
    Math.max(3, Math.round(3.4 * heightScale)),
    { wall: stone, trim: alum, roof, lit, boarded, parapet: false, shop: true, office: true, piers: true },
    seed
  );

  // Tier 2: First lateral waterfall setback (inset 11% on left/right u edges, flush along v!)
  const y2 = windowedBlock(
    f,
    u0 + w * 0.11,
    sv0 + 0.008,
    u1 - w * 0.11,
    sv1 - 0.008,
    y1 + 0.004,
    Math.max(3, Math.round(3.8 * heightScale)),
    { wall: shade(stone, 1.02), trim: alum, roof, lit, boarded, parapet: false, office: true, piers: true },
    seed + 9
  );

  // Tier 3: Second lateral waterfall setback (inset 21% on u)
  const y3 = windowedBlock(
    f,
    u0 + w * 0.21,
    sv0 + 0.016,
    u1 - w * 0.21,
    sv1 - 0.016,
    y2 + 0.004,
    Math.max(4, Math.round(4.4 * heightScale)),
    { wall: stone, trim: alum, roof, lit, boarded, parapet: false, office: true, piers: true },
    seed + 19
  );

  // Tier 4: Soaring central crest slab (inset 30% on u) rising to Top of the Rock!
  const tu0 = u0 + w * 0.30;
  const tu1 = u1 - w * 0.30;
  const tv0 = sv0 + 0.024;
  const tv1 = sv1 - 0.024;
  const y4 = windowedBlock(
    f,
    tu0,
    tv0,
    tu1,
    tv1,
    y3 + 0.004,
    Math.max(4, Math.round(4.8 * heightScale)),
    { wall: trim, trim: alum, roof, lit, boarded, parapet: true, office: true, piers: true },
    seed + 31
  );

  // Illuminated Top of the Rock observation terrace crown + crisp Art Deco rooftop fin
  const cw = tu1 - tu0;
  const cd = tv1 - tv0;
  f.rbox(s, tu0 + cw * 0.12, tv0 + cd * 0.12, tu1 - cw * 0.12, tv1 - cd * 0.12, y4 + 0.004, 0.048, trim, { top: roof });
  f.rbox(
    f.b.g,
    tu0 + cw * 0.16,
    tv0 + cd * 0.16,
    tu1 - cw * 0.16,
    tv1 - cd * 0.16,
    y4 + 0.056,
    0.024,
    dayGlassTint(P.winDay, WARM_LIT, on, 0.16),
    { e: on ? 0.58 : 0 }
  );
  f.box(met, 0, y4 + 0.084, 0, cw * 0.45, 0.024, 0.018, alum);
}

/**
 * Citigroup Center / 601 Lexington Ave (Midtown East, NYC — 59 stories, 279 m).
 * Hugh Stubbins & William LeMessurier's unmistakable bright anodized aluminum & glass shaft perched on
 * FOUR CENTERED MEGA-STILTS (cantilevered open corners!) topped with its famous 45°-slanted triangular crown!
 */
export function buildNycCitigroupCenter(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const alum = wc(CITI_ALUMINUM);
  const glass = wc(CITI_GLASS);
  const stiltCol = wc(shade(CITI_ALUMINUM, 0.88));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const halfS = Math.min(w, d) * 0.40;
  const stiltH = Math.max(0.18, 0.22 * heightScale);
  const stiltW = Math.max(0.05, halfS * 0.34);

  // 1. Iconic 4 centered mega-columns (at middle of each side, leaving all 4 corners dramatically cantilevered!)
  const stiltDist = halfS - stiltW * 0.5;
  f.box(s, 0, 0.012, stiltDist, stiltW, stiltH, stiltW, stiltCol);
  f.box(s, 0, 0.012, -stiltDist, stiltW, stiltH, stiltW, stiltCol);
  f.box(s, stiltDist, 0.012, 0, stiltW, stiltH, stiltW, stiltCol);
  f.box(s, -stiltDist, 0.012, 0, stiltW, stiltH, stiltW, stiltCol);
  // Central recessed elevator core between stilts
  f.box(s, 0, 0.012, 0, halfS * 0.72, stiltH, halfS * 0.72, shade(glass, 0.65));

  // 2. Watertight bright aluminum & dark reflective glass square tower cantilevered above stilts
  const yShaft0 = 0.012 + stiltH + 0.002;
  const shaftH = Math.max(1.02, 1.24 * heightScale);
  const yRoof = emitCurtainRingStack(
    f,
    () => rectRing(-halfS, -halfS, halfS, halfS),
    yShaft0,
    shaftH,
    Math.max(10, Math.round(11 * heightScale)),
    alum,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed,
    alum
  );

  // 3. Unmistakable 45°-slanted triangular Citigroup aluminum roof prism! (sloping upward from +v to -v)
  const slantH = Math.max(0.24, halfS * 1.45);
  const yCrown0 = yRoof + 0.002;
  const yPeak = yCrown0 + slantH;
  const crownCol = shade(alum, 1.04);
  // Slanted bright-aluminum front slope facing +v/+y
  f.quad(met, [-halfS, yCrown0, halfS], [halfS, yCrown0, halfS], [halfS, yPeak, -halfS], [-halfS, yPeak, -halfS], crownCol);
  // Vertical rear wall facing -v
  f.quad(s, [halfS, yCrown0, -halfS], [-halfS, yCrown0, -halfS], [-halfS, yPeak, -halfS], [halfS, yPeak, -halfS], shade(alum, 0.92));
  // Left (-u) and right (+u) triangular gable side walls
  f.tri(s, [halfS, yCrown0, halfS], [halfS, yCrown0, -halfS], [halfS, yPeak, -halfS], shade(alum, 0.96));
  f.tri(s, [-halfS, yCrown0, -halfS], [-halfS, yCrown0, halfS], [-halfS, yPeak, -halfS], shade(alum, 0.88));
  // Crisp glazed skylight / crown accent strip along the slanted roof face
  f.quad(
    f.b.g,
    [-halfS * 0.78, yCrown0 + slantH * 0.14, halfS * 0.78 + 0.005],
    [halfS * 0.78, yCrown0 + slantH * 0.14, halfS * 0.78 + 0.005],
    [halfS * 0.78, yCrown0 + slantH * 0.24, halfS * 0.58 + 0.005],
    [-halfS * 0.78, yCrown0 + slantH * 0.24, halfS * 0.58 + 0.005],
    dayGlassTint(glass, COOL_LIT, on, 0.16),
    on ? 0.20 : 0
  );
}

/**
 * 432 Park Avenue (Midtown / Billionaires' Row, NYC — 85 stories, 425.5 m).
 * Rafael Viñoly's ultra-slender white Portland-concrete minimalist supertall segmented into crisp square
 * blocks separated by dark open double-story wind-relief mechanical floors!
 */
export function buildNyc432Park(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const concrete = wc(PARK432_CONCRETE);
  const glass = wc(PARK432_GLASS);
  const windDark = wc(rgb('#262d36'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  // Ultra-slender pencil footprint (1:15 proportions adapted cleanly for isometric visibility!)
  const halfS = Math.max(0.11, Math.min(w, d) * 0.27);
  const segCount = 5;
  const segH = Math.max(0.24, 0.30 * heightScale);
  const windH = Math.max(0.042, 0.048 * heightScale);
  let yCur = 0.012;

  for (let seg = 0; seg < segCount; seg++) {
    // 12-story crisp white concrete residential segment
    const ySegTop = emitCurtainRingStack(
      f,
      () => rectRing(-halfS, -halfS, halfS, halfS),
      yCur,
      segH,
      4,
      concrete,
      boarded ? rgb('#27313b') : glass,
      WARM_LIT,
      on,
      seed + seg * 23,
      concrete
    );
    yCur = ySegTop;

    // Signature recessed dark double-story wind-relief mechanical floor between segments!
    if (seg < segCount - 1) {
      const inner = halfS * 0.80;
      // Recessed dark mechanical core + 4 outer corner white concrete structural columns
      emitLoft(f, s, rectRing(-inner, -inner, inner, inner), rectRing(-inner, -inner, inner, inner), yCur + 0.001, yCur + windH, windDark, windDark, 0, false);
      const colS = Math.max(0.018, halfS * 0.20);
      for (const su of [-1, 1]) {
        for (const sv of [-1, 1]) {
          f.box(s, su * (halfS - colS * 0.5), yCur + 0.001, sv * (halfS - colS * 0.5), colS, windH - 0.001, colS, concrete);
        }
      }
      // Subtle dark glazed band inside wind-relief bays (sleek dark by day, warm night glow!)
      f.box(f.b.g, 0, yCur + windH * 0.32, 0, inner * 2.04, windH * 0.36, inner * 2.04, dayGlassTint(windDark, WARM_LIT, on, 0.16), {
        e: on ? 0.58 : 0,
      });
      yCur += windH + 0.001;
    }
  }

  // Crisp flat white concrete penthouse crown + subtle red aviation beacon
  f.rbox(s, -halfS * 0.92, -halfS * 0.92, halfS * 0.92, halfS * 0.92, yCur + 0.003, 0.036, concrete, { top: shade(concrete, 0.94) });
  emitSpireBeacon(f, 0, 0, yCur + 0.042, 0.009, 0.020, on, RED_BEACON);
}
