/**
 * Wonders & Mega-Wonders 3D generators (5 types):
 * wonder, solar_colossus (3x3), poseidon_harbor (3x3), titan_foundry (3x3), world_tree_sanctum (4x4).
 */
import {
  ELEV_UNIT,
  P,
  Lot,
  RGB,
  brazier,
  domeOnDrum,
  lawn,
  orientedFrame,
  pad,
  portico,
  rgb,
  shade,
  weatherCol,
} from './kit.ts';

export type WonderStructureType =
  | 'wonder'
  | 'solar_colossus'
  | 'poseidon_harbor'
  | 'titan_foundry'
  | 'world_tree_sanctum';

function buildWonder(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.limestone[1]), 0, 0.015);

  const gold = wc(P.gold);
  if (era <= 2) {
    // 4-tiered sandstone & lapis ziggurat + golden summit + twin obelisks
    const sand = wc(rgb('#d6be8a'));
    const lapis = wc(rgb('#1d4ed8'));
    let y = 0.015;
    for (let k = 0; k < 4; k++) {
      const m = 0.06 + k * 0.08;
      const h = 0.1;
      f.rbox(s, -hu + m, -hv + m, hu - m, hv - m, y, h, k === 2 ? lapis : sand);
      y += h;
    }
    // Grand front ceremonial staircase
    f.rbox(s, -0.09, 0.02, 0.09, hv - 0.05, 0.015, 0.32, shade(sand, 0.92));
    // Golden sanctuary & levitating pyramidion
    f.box(s, 0, y, 0, 0.16, 0.12, 0.16, gold);
    if (!boarded && lit > 0) {
      f.box(f.b.e, 0, y + 0.18, 0, 0.08, 0.09, 0.08, rgb('#fde047'), { e: 1, rotY: 0.78 });
      brazier(f, -hu + 0.1, hv - 0.08, 0.015, 0.9, true);
      brazier(f, hu - 0.1, hv - 0.08, 0.015, 0.9, true);
    }
  } else if (era <= 4) {
    // Grand classical pantheon / cathedral monument with twin spires + copper dome
    const marble = wc(P.marble[0]);
    const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.08, v1 = hv - 0.12;
    f.rbox(s, u0, v0, u1, v1, 0.015, 0.24, marble);
    portico(f, -hu * 0.55, hu * 0.55, v1 + 0.06, 0.08, 0.015, 0.2, 6, marble, true, wc(P.copper));
    domeOnDrum(f, 0, -0.04, 0.255, Math.min(0.22, hu * 0.36), 0.09, marble, wc(P.copper), true, boarded ? 0 : lit);
    for (const su of [u0 + 0.09, u1 - 0.09]) {
      f.box(s, su, 0.255, v1 - 0.08, 0.1, 0.24, 0.1, marble);
      f.hip(s, su, 0.495, v1 - 0.08, 0.11, 0.11, 0.14, wc(P.copper));
    }
  } else {
    // Era 5 crystalline eco-spire arcology
    const m = f.b.m;
    const white = wc(P.modern[0]);
    const baseR = Math.min(hu, hv);
    f.cyl(s, 0, 0.015, 0, baseR * 0.78, 0.1, white, 12);
    f.cyl(f.b.g, 0, 0.115, 0, baseR * 0.45, 0.65, rgb('#38bdf8'), 8, 0.08);
    f.cyl(m, 0, 0.765, 0, 0.02, 0.25, gold, 6);
    if (lit > 0 && !boarded) {
      f.box(f.b.e, 0, 0.55, 0, 0.22, 0.04, 0.22, rgb('#22d3ee'), { e: 1 });
    }
  }
}

function buildSolarColossus(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const marble = wc(P.marble[0]);
  const gold = wc(P.gold);
  const bronze = wc(rgb('#b45309'));
  // 2-stepped marble & gold temenos
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, marble, 0, 0.04);
  f.rbox(s, -hu + 0.14, -hv + 0.14, hu - 0.14, hv - 0.14, 0.04, 0.04, wc(P.marble[1]));
  // Sunburst floor inlay & reflecting pool
  f.rbox(f.b.g, -0.45, 0.22, 0.45, hv - 0.22, 0.08, 0.008, P.water);
  // NW & NE classical porticos
  portico(f, -hu + 0.22, -0.35, -hv + 0.34, 0.12, 0.08, 0.26, 4, marble, true, gold);
  portico(f, 0.35, hu - 0.22, -hv + 0.34, 0.12, 0.08, 0.26, 4, marble, true, gold);

  // Tiered bronze pedestal & colossal Helios arch cradling glowing sun-disc
  f.cyl(s, 0, 0.08, -0.1, 0.38, 0.2, marble, 12, 0.32);
  f.cyl(m, 0, 0.28, -0.1, 0.28, 0.22, bronze, 12, 0.24);
  // Colossus legs & raised arms
  f.box(m, -0.14, 0.5, -0.1, 0.1, 0.38, 0.1, bronze);
  f.box(m, 0.14, 0.5, -0.1, 0.1, 0.38, 0.1, bronze);
  f.box(m, 0, 0.86, -0.1, 0.34, 0.28, 0.14, bronze);
  f.box(m, -0.22, 1.05, -0.1, 0.07, 0.34, 0.07, bronze);
  f.box(m, 0.22, 1.05, -0.1, 0.07, 0.34, 0.07, bronze);
  // Glowing golden sun-disc
  const active = lit > 0 && !boarded;
  f.cyl(active ? f.b.e : s, 0, 1.28, -0.1, 0.18, 0.06, active ? rgb('#fde047') : bronze, 14, 0.18, undefined, active ? 1 : 0);
  if (active) {
    f.box(f.b.e, 0, 1.28, -0.1, 0.24, 0.24, 0.07, rgb('#f59e0b'), { e: 1 });
  }
  // 4 corner braziers
  for (const [bu, bv] of [[-hu + 0.2, -hv + 0.2], [hu - 0.2, -hv + 0.2], [-hu + 0.2, hv - 0.2], [hu - 0.2, hv - 0.2]]) {
    brazier(f, bu, bv, 0.04, 1.3, lit > 0 && !boarded);
  }
}

function buildPoseidonHarbor(lot: Lot): void {
  const waterIdx = lot.waterWorld.findIndex(Boolean);
  const rot = waterIdx >= 0 ? waterIdx : lot.f.rot;
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m, g = f.b.g;
  const { lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const marble = wc(P.marble[0]);
  const aqua = wc(P.copper);
  const gold = wc(P.gold);
  // U-shaped limestone & verdigris breakwater moles framing a turquoise lagoon
  const pileBot = -ELEV_UNIT - 0.16;
  f.rbox(s, -hu + 0.02, -hv + 0.02, hu - 0.02, -hv + 0.38, 0, 0.08, marble);
  f.rbox(s, -hu + 0.02, -hv + 0.02, -hu + 0.36, hv + 0.1, 0, 0.08, marble);
  f.rbox(s, hu - 0.36, -hv + 0.02, hu - 0.02, hv + 0.1, 0, 0.08, marble);
  // Breakwater pilings into seabed
  f.rbox(s, -hu + 0.04, hv - 0.02, -hu + 0.34, hv + 0.1, pileBot, -pileBot, wc(P.concrete[2]));
  f.rbox(s, hu - 0.34, hv - 0.02, hu - 0.04, hv + 0.1, pileBot, -pileBot, wc(P.concrete[2]));
  // Lagoon water basin
  f.rbox(g, -hu + 0.36, -hv + 0.38, hu - 0.36, hv - 0.02, 0.008, 0.014, P.water);

  // Twin lighthouse gate pylons at sea entrance (+v)
  for (const lu of [-hu + 0.19, hu - 0.19]) {
    f.cyl(s, lu, 0.08, hv - 0.08, 0.13, 0.42, marble, 10, 0.1);
    if (!boarded && lit > 0) {
      f.box(f.b.e, lu, 0.5, hv - 0.08, 0.12, 0.08, 0.12, lot.t.blockaded ? P.red : rgb('#38bdf8'), { e: 1 });
    }
    f.dome(s, lu, 0.58, hv - 0.08, 0.11, aqua, 10, 3, 1.1);
  }

  // Central circular colonnaded marble sea-rotunda + Poseidon trident spire
  f.cyl(s, 0, 0.01, -0.05, 0.42, 0.1, marble, 16);
  const rTop = domeOnDrum(f, 0, -0.05, 0.11, 0.28, 0.18, marble, aqua, true, boarded ? 0 : lit);
  f.cyl(m, 0, rTop - 0.04, -0.05, 0.02, 0.32, gold, 8);
  f.box(m, 0, rTop + 0.24, -0.05, 0.16, 0.025, 0.025, gold);
  f.box(m, -0.07, rTop + 0.29, -0.05, 0.02, 0.1, 0.02, gold);
  f.box(m, 0.07, rTop + 0.29, -0.05, 0.02, 0.1, 0.02, gold);
}

function buildTitanFoundry(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const basalt = wc(rgb('#2c3036'));
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, basalt, 0, 0.035);
  // Yellow hazard stripes
  f.rbox(s, -hu + 0.04, hv - 0.09, hu - 0.04, hv - 0.04, 0.035, 0.008, P.yellow);

  // 3-bay sawtooth steel forge cathedral glowing fiery orange inside
  const hallU0 = -hu + 0.26, hallU1 = hu - 0.26, hallV0 = -hv + 0.2, hallV1 = hv - 0.28;
  const bw = (hallU1 - hallU0) / 3;
  f.rbox(s, hallU0, hallV0, hallU1, hallV1, 0.035, 0.36, wc(P.steelDark));
  for (let i = 0; i < 3; i++) {
    const bu0 = hallU0 + i * bw, bu1 = bu0 + bw;
    f.prismU(s, bu0, bu1, hallV0, hallV1, 0.395, 0.14, wc(P.slate), basalt);
  }
  if (lit > 0 && !boarded) {
    // Glowing molten cascade & furnace bays
    f.face(f.b.e, 0, hallV1, 0, 1, -0.32, 0.32, 0.045, 0.26, rgb('#f97316'), 1, 0.008);
    f.rbox(f.b.e, -0.18, hallV1, 0.18, hv - 0.12, 0.036, 0.014, rgb('#fde047'), { e: 1 });
  } else {
    f.face(s, 0, hallV1, 0, 1, -0.32, 0.32, 0.045, 0.26, rgb('#1e293b'), 0, 0.008);
  }

  // 4 tall riveted blast-furnace smokestacks with glowing ember tops
  for (const [su, sv] of [[-hu + 0.16, -hv + 0.22], [hu - 0.16, -hv + 0.22], [-hu + 0.16, 0.24], [hu - 0.16, 0.24]]) {
    f.cyl(m, su, 0.035, sv, 0.09, 0.82, wc(P.steelDark), 10, 0.06);
    if (!boarded && lit > 0) f.box(f.b.e, su, 0.86, sv, 0.07, 0.03, 0.07, rgb('#f97316'), { e: 1 });
  }
  // Overhead yellow gantry bridge crane
  f.box(m, -hu + 0.22, 0.035, hv - 0.16, 0.04, 0.45, 0.04, P.yellow);
  f.box(m, hu - 0.22, 0.035, hv - 0.16, 0.04, 0.45, 0.04, P.yellow);
  f.box(m, 0, 0.48, hv - 0.16, hu * 2 - 0.4, 0.045, 0.05, P.yellow);
}

function buildWorldTreeSanctum(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, g = f.b.g;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // 2-tiered jade-limestone & emerald terrace ringed by cyan bio-canal
  const jade = wc(rgb('#a7f3d0'));
  const stone = wc(P.limestone[2]);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  f.rbox(g, -hu + 0.16, -hv + 0.16, hu - 0.16, hv - 0.16, 0.008, 0.012, rgb('#22d3ee'), { e: lit > 0 && !boarded ? 0.4 : 0 });
  f.rbox(s, -hu + 0.28, -hv + 0.28, hu - 0.28, hv - 0.28, 0.008, 0.06, stone);

  // 4 corner geodesic glass conservatory shrines & groves
  for (const [cu, cv] of [[-hu + 0.45, -hv + 0.45], [hu - 0.45, -hv + 0.45], [-hu + 0.45, hv - 0.45], [hu - 0.45, hv - 0.45]]) {
    f.cyl(s, cu, 0.068, cv, 0.24, 0.04, stone, 10);
    f.dome(g, cu, 0.108, cv, 0.22, boarded ? rgb('#232a33') : jade, 10, 4, 1.0);
    f.tree(cu * 0.72, cv * 0.72, 0.75, r(Math.abs(cu * 10)));
  }

  // Colossal silver-barked gnarled World-Tree with root buttresses & multi-tiered canopy
  const silver = wc(rgb('#d6d3d1'));
  for (const [ru, rv] of [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]]) {
    f.box(s, ru, 0.068, rv, 0.16, 0.24, 0.16, shade(silver, 0.88), { rotY: 0.5 });
  }
  f.cyl(s, 0, 0.068, 0, 0.28, 0.92, silver, 12, 0.18);
  if (!boarded && lit > 0) {
    // Pulsing emerald astral bark veins
    for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      f.face(f.b.e, nu * 0.22, nv * 0.22, nu, nv, -0.025, 0.025, 0.14, 0.88, rgb('#34d399'), 1, 0.01);
    }
  }
  // 5 lush canopy spheres
  const leaf = wc(rgb('#22c55e'));
  f.ellipsoid(s, 0, 1.18, 0, 0.76, 0.42, 0.76, leaf, 12, 6);
  f.ellipsoid(s, -0.45, 0.98, 0.2, 0.44, 0.3, 0.44, shade(leaf, 0.9), 10, 5);
  f.ellipsoid(s, 0.45, 0.98, -0.2, 0.44, 0.3, 0.44, shade(leaf, 1.05), 10, 5);
  f.ellipsoid(s, 0.2, 1.02, 0.45, 0.42, 0.28, 0.42, shade(leaf, 0.95), 10, 5);
  f.ellipsoid(s, -0.2, 1.38, -0.1, 0.48, 0.3, 0.48, rgb('#4ade80'), 10, 5);
}

export const WONDER_BUILDERS: Record<WonderStructureType, (lot: Lot) => void> = {
  wonder: buildWonder,
  solar_colossus: buildSolarColossus,
  poseidon_harbor: buildPoseidonHarbor,
  titan_foundry: buildTitanFoundry,
  world_tree_sanctum: buildWorldTreeSanctum,
};
