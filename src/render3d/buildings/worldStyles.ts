/**
 * Real-world architectural building styles (NYC Brownstone & Pre-War, Parisian Haussmann & Beaux-Arts,
 * Tokyo Contemporary & Machiya, Nordic Timber & Mass-Timber).
 *
 * Pure deterministic builders using reserved salts 461–469. All emissive faces are strictly gated on
 * `lit > 0 && !boarded`, and all facade projections keep clean offsets so zero coplanar faces z-fight.
 */
import type { DistrictArchTheme, StructureType } from '../../types.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { RGB, rgb, shade } from '../geoKit.ts';
import {
  FLOOR_H,
  Lot,
  MARGIN,
  P,
  awning,
  chimneyStack,
  cornice,
  detail,
  hash01,
  lampPost,
  mansard,
  pad,
  pick,
  pitchedRoof,
  plinth,
  waterTank,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import type { LotBuilder } from './registry.ts';
import {
  buildNordicBarcodeRow,
  buildNordicKarlatornet,
  buildNordicMjostarnet,
  buildNordicTurningTorso,
  buildNycChrysler,
  buildNycEmpireState,
  buildNycFlatiron,
  buildNycOneWtc,
  buildParisGrandMagasin,
  buildParisGrandeArche,
  buildParisTourFirst,
  buildParisTourMontparnasse,
  buildTokyoAzabudaiTower,
  buildTokyoCocoonTower,
  buildTokyoMetroGov,
  buildTokyoMoriTower,
} from './worldSkyscrapers.ts';

export {
  buildNordicBarcodeRow,
  buildNordicKarlatornet,
  buildNordicMjostarnet,
  buildNordicTurningTorso,
  buildNycChrysler,
  buildNycEmpireState,
  buildNycFlatiron,
  buildNycOneWtc,
  buildParisGrandMagasin,
  buildParisGrandeArche,
  buildParisTourFirst,
  buildParisTourMontparnasse,
  buildTokyoAzabudaiTower,
  buildTokyoCocoonTower,
  buildTokyoMetroGov,
  buildTokyoMoriTower,
};

const NYC_BROWNSTONE: RGB[] = [rgb('#7c5642'), rgb('#8c624b'), rgb('#6e4c3a'), rgb('#946e54')];
const NYC_BRICK: RGB[] = [rgb('#994a39'), rgb('#884134'), rgb('#a45a42'), rgb('#7d3e33')];
const PARIS_LIMESTONE: RGB[] = [rgb('#e5dccb'), rgb('#dfd4be'), rgb('#d7cbb4')];
const PARIS_ZINC: RGB[] = [rgb('#556372'), rgb('#4c5a68'), rgb('#5e6d7c')];
const TOKYO_CEDAR = rgb('#5c3d28');
const TOKYO_PLASTER: RGB[] = [rgb('#e8e4dc'), rgb('#dde1e6'), rgb('#d4d9df')];
const TOKYO_KAWARA = rgb('#2b323c');
const TOKYO_SIGN_COLS: RGB[] = [rgb('#ef4444'), rgb('#38bdf8'), rgb('#f59e0b'), rgb('#ec4899'), rgb('#22c55e')];
const NORDIC_WALLS: RGB[] = [rgb('#9b342b'), rgb('#c79238'), rgb('#4a667c'), rgb('#b84534'), rgb('#5e7360')];
const NORDIC_SPRUCE = rgb('#cfa778');
const NORDIC_TRIM = rgb('#edeae2');
const IRON_DARK = rgb('#232830');
const WARM_LANTERN = rgb('#ffdf8a');

function clampFloorCount(lot: Lot, baseMin: number, baseMax: number): number {
  const extra = Math.max(0, lot.level - 1);
  return Math.min(baseMax, Math.max(baseMin, baseMin + extra));
}

// ------------------------------------------------------------------ 1. NYC Brownstone & Pre-War

/** Classic Brooklyn / Manhattan Brownstone stoop rowhouse with bay window, iron railings & bracketed cornice. */
export function buildNycBrownstone(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 73 + lot.ty * 31 + 11;

  const stone = wc(pick(NYC_BROWNSTONE, Math.floor(lot.r(461) * 97)));
  const trim = wc(shade(stone, 1.18));
  const roofCol = wc(P.flatRoof[1]);
  const s = f.b.s;
  const m = f.b.m;

  // Front paved sidewalk apron + recessed parlor stoop space
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - Math.min(0.14, hv * 0.28);
  const floors = clampFloorCount(lot, 3, 4);

  // Rusticated stone English basement base + main brownstone body
  const yBase = 0.01;
  const topY = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    yBase,
    floors,
    {
      wall: stone,
      trim,
      roof: roofCol,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: true,
    },
    seed
  );

  // Projecting 2nd-to-top-floor brownstone bay window on the left/right of the stoop
  const w = u1 - u0;
  if (w >= 0.48) {
    const baySide = lot.r(462) < 0.5 ? -1 : 1;
    const bayW = Math.min(0.32, w * 0.42);
    const bayU = baySide * (w * 0.22);
    const bayDepth = Math.min(0.065, hv - v1 - 0.03);
    if (bayDepth >= 0.03) {
      const bayH = Math.max(FLOOR_H * 1.4, topY - yBase - FLOOR_H * 0.85);
      f.rbox(s, bayU - bayW * 0.5, v1 + 0.002, bayU + bayW * 0.5, v1 + bayDepth, yBase + FLOOR_H * 0.55, bayH, shade(stone, 1.05), {
        top: trim,
      });
      // Bay front glazing
      const winCol = on ? WARM_LANTERN : P.winDay;
      const winBatch = on ? f.b.e : f.b.g;
      const eVal = on ? 0.85 : 0;
      const bayFloors = Math.max(1, floors - 1);
      for (let fl = 0; fl < bayFloors; fl++) {
        const wy = yBase + FLOOR_H * (0.72 + fl);
        if (wy + 0.045 >= yBase + FLOOR_H * 0.55 + bayH - 0.01) break;
        f.face(winBatch, bayU, v1 + bayDepth + 0.003, 0, 1, -bayW * 0.34, bayW * 0.34, wy, wy + 0.044, winCol, eVal);
      }
    }

    // Iconic NYC front sandstone stoop staircase + iron railings on the opposite side of the bay
    const stoopU = -baySide * (w * 0.24);
    const stoopW = Math.min(0.22, w * 0.30);
    const stoopOut = Math.min(0.10, hv - v1 - 0.025);
    if (stoopOut >= 0.04) {
      const steps = 4;
      const stoopH = FLOOR_H * 0.55;
      for (let st = 0; st < steps; st++) {
        const frac = (st + 1) / steps;
        const sv0 = v1 + 0.002 + (st / steps) * stoopOut;
        const sv1 = v1 + 0.002 + ((st + 1) / steps) * stoopOut;
        const sh = stoopH * (1 - (st / steps) * 0.72);
        f.rbox(s, stoopU - stoopW * 0.5, sv0, stoopU + stoopW * 0.5, sv1, yBase, sh, shade(trim, 0.94 + frac * 0.04));
      }
      detail(f, () => {
        for (const rs of [-1, 1]) {
          const ru = stoopU + rs * (stoopW * 0.5 + 0.006);
          f.box(m, ru, yBase + stoopH * 0.45, v1 + stoopOut * 0.52, 0.010, stoopH * 0.85, stoopOut, IRON_DARK);
        }
      });
    }
  }

  // Heavy bracketed Italianate brownstone roof cornice & rooftop stair bulkhead
  cornice(f, u0, v0, u1, v1, topY + 0.004, shade(stone, 0.82), 0.024, 0.022);
  f.rbox(s, u0 + 0.06, v0 + 0.06, u0 + Math.min(0.24, w * 0.38), v0 + Math.min(0.24, (v1 - v0) * 0.38), topY + 0.006, 0.065, shade(stone, 0.9), {
    top: roofCol,
  });

  detail(f, () => {
    if (!boarded) {
      lampPost(f, u1 - 0.03, hv - 0.04, yBase, 0.085, on);
    }
  });
}

/** Classic Manhattan Pre-War Brick Apartment / SoHo Loft / Setback Tower with fire escapes & wooden water tower. */
export function buildNycPreWarTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 53 + 17;

  const brick = wc(pick(NYC_BRICK, Math.floor(lot.r(463) * 113)));
  const limestone = wc(P.limestone[1]);
  const roofCol = wc(P.flatRoof[0]);
  const s = f.b.s;
  const m = f.b.m;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const d = v1 - v0;
  const y0 = 0.01;

  // Rusticated 1-2 floor limestone base + warm red-brick shaft
  const baseFloors = lot.level >= 3 ? 2 : 1;
  const shaftFloors = clampFloorCount(lot, 4, 8);
  const yBaseTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    baseFloors,
    {
      wall: limestone,
      trim: shade(limestone, 1.08),
      roof: roofCol,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );
  plinth(f, u0, v0, u1, v1, yBaseTop + 0.002, 0.018, shade(limestone, 1.05), 0.008);

  const yShaftTop = windowedBlock(
    f,
    u0 + 0.012,
    v0 + 0.012,
    u1 - 0.012,
    v1 - 0.012,
    yBaseTop + 0.022,
    shaftFloors,
    {
      wall: brick,
      trim: limestone,
      roof: roofCol,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed + 3
  );
  cornice(f, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, yShaftTop + 0.002, limestone, 0.018, 0.018);

  // Iconic Manhattan wrought-iron fire escape balconies on the street front
  detail(f, () => {
    const feW = Math.min(0.28, w * 0.42);
    for (let fl = 0; fl < Math.min(shaftFloors, 5); fl++) {
      const fy = yBaseTop + 0.026 + fl * FLOOR_H + 0.01;
      f.box(m, 0, fy, v1 + 0.016, feW, 0.010, 0.024, IRON_DARK);
      f.box(m, 0, fy + 0.026, v1 + 0.026, feW, 0.008, 0.008, IRON_DARK);
    }
  });

  // Pre-War upper setback penthouse & iconic NYC wooden rooftop water tower!
  const setU = Math.min(0.14, w * 0.20);
  const setV = Math.min(0.14, d * 0.20);
  let crownTop = yShaftTop + 0.022;
  if (w - setU * 2 >= 0.24 && d - setV * 2 >= 0.24) {
    crownTop = windowedBlock(
      f,
      u0 + setU,
      v0 + setV,
      u1 - setU,
      v1 - setV,
      yShaftTop + 0.024,
      lot.level >= 3 ? 2 : 1,
      {
        wall: shade(brick, 1.06),
        trim: limestone,
        roof: roofCol,
        lit: boarded ? 0 : lit,
        boarded,
        parapet: false,
      },
      seed + 7
    );
    // Wooden NYC rooftop water tank standing on the setback corner
    waterTank(f, u1 - setU - 0.08, v0 + setV + 0.08, crownTop + 0.004, Math.min(1.25, Math.max(0.85, Math.min(w, d) * 0.9)));
  } else {
    waterTank(f, u1 - 0.12, v0 + 0.12, yShaftTop + 0.024, 0.85);
  }

  // Green striped Manhattan doorman lobby awning on street front
  awning(f, 0, -Math.min(0.16, w * 0.22), Math.min(0.16, w * 0.22), v1 + 0.004, y0 + FLOOR_H * 0.72, 0.045, wc(rgb('#1f5138')));

  if (on && lot.level >= 3) {
    // Subtle rooftop mechanical finial lantern (strictly gated on lit > 0)
    f.box(s, 0, crownTop + 0.004, 0, 0.05, 0.05, 0.05, limestone);
    f.box(f.b.e, 0, crownTop + 0.056, 0, 0.032, 0.024, 0.032, WARM_LANTERN, { e: 1.1 });
  }
}

// ------------------------------------------------------------------ 2. Parisian Haussmann & Beaux-Arts

/** Classic Boulevard Haussmann limestone apartment/shop block with zinc mansard roof & wrought-iron balconies. */
export function buildParisianMansard(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 83 + lot.ty * 47 + 23;

  const cream = wc(pick(PARIS_LIMESTONE, Math.floor(lot.r(464) * 89)));
  const trim = wc(shade(cream, 1.07));
  const zinc = wc(pick(PARIS_ZINC, Math.floor(lot.r(465) * 71)));
  const m = f.b.m;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 3, 5);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: cream,
      trim,
      roof: zinc,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );

  // Iconic continuous Haussmann 2nd-floor & top-floor wrought-iron filants balconies
  const balFloors = floors >= 4 ? [1, floors - 1] : [floors - 1];
  for (const bf of balFloors) {
    const by = y0 + bf * FLOOR_H + 0.008;
    plinth(f, u0, v0, u1, v1, by, 0.012, trim, 0.020);
    detail(f, () => {
      f.box(m, 0, by + 0.012, v1 + 0.022, w + 0.02, 0.022, 0.007, IRON_DARK);
      f.box(m, 0, by + 0.012, v0 - 0.022, w + 0.02, 0.022, 0.007, IRON_DARK);
    });
  }

  // Steep blue-grey zinc Haussmann mansard roof with dormer windows & terracotta chimney pairs
  cornice(f, u0, v0, u1, v1, yTop + 0.002, trim, 0.022, 0.020);
  const mansTop = mansard(f, u0, v0, u1, v1, yTop + 0.024, 0.115, zinc, boarded ? 0 : lit, seed);
  detail(f, () => {
    chimneyStack(f, u0 + Math.min(0.14, w * 0.22), v0 + 0.14, mansTop + 0.004, 0.052, wc(rgb('#b86b4b')));
    if (w >= 0.6) {
      chimneyStack(f, u1 - Math.min(0.14, w * 0.22), v1 - 0.14, mansTop + 0.004, 0.052, wc(rgb('#b86b4b')));
    }
    if (!boarded) {
      awning(f, 0, -w * 0.34, w * 0.34, v1 + 0.004, y0 + FLOOR_H * 0.78, 0.048, wc(rgb('#8c2d2d')));
      lampPost(f, u0 + 0.04, hv - 0.04, y0, 0.085, on);
    }
  });
}

/** Grand Parisian Beaux-Arts pavilion/townhouse with rusticated base, slate hip roof & copper cresting. */
export function buildBeauxArtsPavilion(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 67 + lot.ty * 41 + 29;

  const cream = wc(pick(PARIS_LIMESTONE, Math.floor(lot.r(466) * 79)));
  const trim = wc(shade(cream, 1.09));
  const slate = wc(PARIS_ZINC[1]);
  const copper = wc(rgb('#5d9a86'));
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 2, 3);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: cream,
      trim,
      roof: slate,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed
  );

  // Decorative front stone pediment over the central entrance bay
  const pedW = Math.min(0.28, w * 0.42);
  f.box(s, 0, yTop - 0.01, v1 + 0.014, pedW, 0.055, 0.020, trim);
  cornice(f, u0, v0, u1, v1, yTop + 0.002, trim, 0.020, 0.018);
  const roofTop = pitchedRoof(f, u0, v0, u1, v1, yTop + 0.024, 0.13, slate, {
    kind: 'hip',
    overhang: 0.016,
    lit: boarded ? 0 : lit,
    seed,
    trim,
  });
  // Patinated verdigris copper ridge cresting
  f.box(f.b.m, 0, roofTop + 0.003, 0, Math.max(0.08, w * 0.42), 0.018, 0.014, copper);
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, y0, 0.085, on);
  });
}

// ------------------------------------------------------------------ 3. Tokyo Contemporary & Machiya

/** Traditional-modern Kyoto/Tokyo Machiya townhouse & neighborhood shop with cedar slats & Kawara tiled roof. */
export function buildTokyoMachiya(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 101 + lot.ty * 59 + 37;

  const cedar = wc(TOKYO_CEDAR);
  const plaster = wc(pick(TOKYO_PLASTER, Math.floor(lot.r(467) * 83)));
  const kawara = wc(TOKYO_KAWARA);
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[0]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;

  // Ground floor in dark cedar wood with warm shoji-lit storefront + projecting mid-eave pent roof
  const y1 = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    1,
    {
      wall: cedar,
      trim: shade(cedar, 0.78),
      roof: kawara,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );
  // Iconic Japanese mid-floor projecting Kawara pent-eave canopy (`hisashi`)
  awning(f, 0, u0 + 0.01, u1 - 0.01, v1 + 0.004, y1 + 0.008, 0.055, kawara, 0.022);

  // Upper floor(s) in crisp white Japanese plaster with cedar timber lattice strips
  const upperFloors = clampFloorCount(lot, 1, 2);
  const yTop = windowedBlock(
    f,
    u0 + 0.01,
    v0 + 0.01,
    u1 - 0.01,
    v1 - 0.01,
    y1 + 0.004,
    upperFloors,
    {
      wall: plaster,
      trim: cedar,
      roof: kawara,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed + 5
  );

  // Deep overhanging charcoal Kawara tiled gable roof
  pitchedRoof(f, u0, v0, u1, v1, yTop, 0.125, kawara, {
    kind: 'gable',
    overhang: 0.036,
    lit: boarded ? 0 : lit,
    seed,
    trim: shade(kawara, 1.25),
  });

  // Vertical wooden koshi lattice slats + warm paper shop lantern (strictly gated on lit > 0)
  detail(f, () => {
    const slats = Math.max(3, Math.min(7, Math.floor(w * 9)));
    for (let i = 0; i < slats; i++) {
      const su = u0 + 0.05 + ((w - 0.10) * i) / Math.max(1, slats - 1);
      f.box(s, su, y1 + 0.018, v1 + 0.006, 0.010, FLOOR_H * 0.78, 0.010, cedar);
    }
    if (on) {
      // Glowing warm chochin paper lantern hanging under the hisashi eave
      f.box(f.b.e, u1 - 0.09, y1 - 0.036, v1 + 0.034, 0.026, 0.034, 0.026, WARM_LANTERN, { e: 1.3 });
    }
  });
}

/** Modern Tokyo slim mixed-use apartment / Shinjuku pencil tower with recessed glass balconies & vertical signage. */
export function buildTokyoPencilTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 109 + lot.ty * 61 + 43;

  const tileWall = wc(pick(TOKYO_PLASTER, Math.floor(lot.r(468) * 103)));
  const steel = wc(P.steelDark);
  const roofCol = wc(P.flatRoof[0]);
  const signCol = pick(TOKYO_SIGN_COLS, Math.floor(lot.r(469) * 97));
  const s = f.b.s;
  const m = f.b.m;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 4, 9);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: tileWall,
      trim: steel,
      roof: roofCol,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: true,
      shop: true,
    },
    seed
  );

  // Stacked Tokyo cantilevered horizontal balcony slabs with translucent glass guardrails on street front
  for (let fl = 1; fl < floors; fl++) {
    const by = y0 + fl * FLOOR_H + 0.005;
    f.box(s, 0, by, v1 + 0.022, w * 0.88, 0.012, 0.036, shade(tileWall, 0.92));
    f.box(f.b.g, 0, by + 0.012, v1 + 0.037, w * 0.86, 0.028, 0.006, P.winDay);
  }

  // Rooftop steel mechanical penthouse & slim Tokyo rooftop antenna mast (mast in main batch so far LOD retains skyline silhouette)
  const mechW = Math.min(0.28, w * 0.44);
  f.box(s, -w * 0.14, yTop + 0.006, -0.04, mechW, 0.075, Math.min(0.26, (v1 - v0) * 0.42), shade(tileWall, 0.84), {
    top: roofCol,
  });
  f.box(m, w * 0.16, yTop + 0.006, 0.02, 0.014, 0.18, 0.014, steel);
  detail(f, () => {
    f.box(m, w * 0.16, yTop + 0.12, 0.02, 0.06, 0.008, 0.008, steel);
  });

  // Iconic Tokyo vertical projecting street-side neon/LED blade sign (strictly gated on lit > 0)
  const signH = Math.min(0.26, (floors - 1) * FLOOR_H * 0.55);
  const signY = y0 + FLOOR_H * 1.15;
  const signU = u1 + 0.026;
  if (signU <= hu - 0.008) {
    f.box(m, signU, signY, v1 - 0.08, 0.018, signH, 0.052, steel);
    if (on) {
      f.box(f.b.e, signU + 0.010, signY + 0.01, v1 - 0.08, 0.006, signH - 0.02, 0.042, signCol, { e: 1.45 });
    }
  }
}

// ------------------------------------------------------------------ 4. Nordic Timber & Mass-Timber

/** Iconic Scandinavian steep-gabled timber & brick townhouse (Falun red, ochre, fjord blue) with crisp white trim. */
export function buildNordicGableHouse(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 79 + lot.ty * 37 + 53;

  const wall = wc(pick(NORDIC_WALLS, Math.floor(lot.r(461) * 107)));
  const trim = wc(NORDIC_TRIM);
  const slate = wc(rgb('#2f3742'));
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 2, 3);

  // Granite foundation plinth + colorful Scandinavian clapboard walls
  plinth(f, u0, v0, u1, v1, y0, 0.032, wc(P.concrete[1]), 0.006);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0 + 0.032,
    floors,
    {
      wall,
      trim,
      roof: slate,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed
  );

  // Crisp white Scandinavian timber corner pilaster boards
  detail(f, () => {
    const hBody = yTop - (y0 + 0.032);
    for (const cu of [u0 - 0.004, u1 + 0.004]) {
      for (const cv of [v0 - 0.004, v1 + 0.004]) {
        f.box(s, cu, y0 + 0.032, cv, 0.016, hBody, 0.016, trim);
      }
    }
  });

  // Steep Nordic snow-shedding slate gable roof + brick hearth chimney
  const roofTop = pitchedRoof(f, u0, v0, u1, v1, yTop, 0.175, slate, {
    kind: 'gable',
    overhang: 0.024,
    lit: boarded ? 0 : lit,
    seed,
    trim,
  });
  detail(f, () => {
    chimneyStack(f, u0 + Math.min(0.16, w * 0.25), 0, roofTop - 0.04, 0.085, wc(rgb('#7e3b31')));
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, y0, 0.08, on);
  });
}

/** Contemporary Scandinavian mass-timber apartment & office block with warm spruce fins & green sedum roof garden. */
export function buildNordicMassTimber(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 91 + lot.ty * 43 + 61;

  const spruce = wc(NORDIC_SPRUCE);
  const darkTimber = wc(shade(NORDIC_SPRUCE, 0.72));
  const sedum = wc(P.lawn);
  const trim = wc(NORDIC_TRIM);
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const d = v1 - v0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 3, 6);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: spruce,
      trim,
      roof: sedum,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );

  // Vertical Nordic laminated-timber solar fins along the street facade
  detail(f, () => {
    const fins = Math.max(4, Math.min(9, Math.floor(w * 9)));
    const finH = (floors - 1) * FLOOR_H;
    for (let i = 0; i < fins; i++) {
      const fu = u0 + 0.04 + ((w - 0.08) * i) / Math.max(1, fins - 1);
      f.box(s, fu, y0 + FLOOR_H, v1 + 0.008, 0.012, finH, 0.016, darkTimber);
    }
  });

  // Stepped green-sedum living terrace roof + recessed Scandinavian timber penthouse
  pad(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, sedum, yTop + 0.004, 0.012);
  if (w >= 0.45 && d >= 0.45) {
    const pU0 = u0 + w * 0.14;
    const pU1 = u1 - w * 0.14;
    const pV0 = v0 + d * 0.14;
    const pV1 = v1 - d * 0.28;
    if (pU1 - pU0 >= 0.2 && pV1 - pV0 >= 0.2) {
      const pTop = windowedBlock(
        f,
        pU0,
        pV0,
        pU1,
        pV1,
        yTop + 0.018,
        1,
        {
          wall: trim,
          trim: darkTimber,
          roof: sedum,
          lit: boarded ? 0 : lit,
          boarded,
          parapet: false,
        },
        seed + 9
      );
      pad(f, pU0 + 0.02, pV0 + 0.02, pU1 - 0.02, pV1 - 0.02, sedum, pTop + 0.003, 0.010);
    }
  }
}

// ------------------------------------------------------------------ Dispatch

export const WORLD_STYLE_THEMES: ReadonlySet<DistrictArchTheme> = new Set<DistrictArchTheme>([
  'nyc_brownstone',
  'parisian_haussmann',
  'tokyo_modern',
  'nordic_timber',
]);

export interface WorldStyleBuilderEntry {
  name: string;
  label: string;
  city: string;
  skyscraper: boolean;
  theme: DistrictArchTheme;
  fn: LotBuilder;
  st: StructureType;
}

export const WORLD_STYLE_BUILDERS: ReadonlyArray<WorldStyleBuilderEntry> = [
  // NYC Brownstone, Pre-War & Manhattan Skyline (6)
  { name: 'nycBrownstone', label: 'Brooklyn Brownstone Rowhouse', city: 'New York City', skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBrownstone, st: 'townhouse' },
  { name: 'nycPreWarTower', label: 'Manhattan Pre-War Brick Loft', city: 'New York City', skyscraper: false, theme: 'nyc_brownstone', fn: buildNycPreWarTower, st: 'apartment' },
  { name: 'nycEmpireState', label: 'Empire State Building', city: 'New York City', skyscraper: true, theme: 'nyc_brownstone', fn: buildNycEmpireState, st: 'office_tower' },
  { name: 'nycChrysler', label: 'Chrysler Building', city: 'New York City', skyscraper: true, theme: 'nyc_brownstone', fn: buildNycChrysler, st: 'office_tower' },
  { name: 'nycOneWtc', label: 'One World Trade Center', city: 'New York City', skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOneWtc, st: 'office_tower' },
  { name: 'nycFlatiron', label: 'Flatiron Building', city: 'New York City', skyscraper: true, theme: 'nyc_brownstone', fn: buildNycFlatiron, st: 'bank' },

  // Parisian Haussmann & La Défense (6)
  { name: 'parisianMansard', label: 'Boulevard Haussmann Block', city: 'Paris', skyscraper: false, theme: 'parisian_haussmann', fn: buildParisianMansard, st: 'apartment' },
  { name: 'beauxArtsPavilion', label: 'Beaux-Arts Townhouse Pavilion', city: 'Paris', skyscraper: false, theme: 'parisian_haussmann', fn: buildBeauxArtsPavilion, st: 'villa' },
  { name: 'parisTourFirst', label: 'Tour First (La Défense)', city: 'Paris', skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourFirst, st: 'office_tower' },
  { name: 'parisGrandeArche', label: 'La Grande Arche de la Défense', city: 'Paris', skyscraper: true, theme: 'parisian_haussmann', fn: buildParisGrandeArche, st: 'office_tower' },
  { name: 'parisTourMontparnasse', label: 'Tour Montparnasse', city: 'Paris', skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourMontparnasse, st: 'office_tower' },
  { name: 'parisGrandMagasin', label: 'Galeries Lafayette Haussmann', city: 'Paris', skyscraper: false, theme: 'parisian_haussmann', fn: buildParisGrandMagasin, st: 'emporium' },

  // Tokyo Contemporary, Machiya & Shinjuku Skyline (6)
  { name: 'tokyoMachiya', label: 'Kyoto / Tokyo Machiya', city: 'Tokyo', skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoMachiya, st: 'tavern' },
  { name: 'tokyoPencilTower', label: 'Shinjuku Pencil Tower', city: 'Tokyo', skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoPencilTower, st: 'apartment' },
  { name: 'tokyoMetroGov', label: 'Tokyo Metropolitan Gov. Building', city: 'Tokyo', skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMetroGov, st: 'office_tower' },
  { name: 'tokyoCocoonTower', label: 'Mode Gakuen Cocoon Tower', city: 'Tokyo', skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoCocoonTower, st: 'office_tower' },
  { name: 'tokyoAzabudaiTower', label: 'Azabudai Hills Mori JP Tower', city: 'Tokyo', skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoAzabudaiTower, st: 'office_tower' },
  { name: 'tokyoMoriTower', label: 'Roppongi Hills Mori Tower', city: 'Tokyo', skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMoriTower, st: 'emporium' },

  // Nordic Timber, Gable & Scandinavian Skyline (6)
  { name: 'nordicGableHouse', label: 'Nordic Steep-Gable Townhouse', city: 'Scandinavia', skyscraper: false, theme: 'nordic_timber', fn: buildNordicGableHouse, st: 'house' },
  { name: 'nordicMassTimber', label: 'Scandinavian Mass-Timber Block', city: 'Scandinavia', skyscraper: false, theme: 'nordic_timber', fn: buildNordicMassTimber, st: 'apartment' },
  { name: 'nordicTurningTorso', label: 'Turning Torso', city: 'Malmö, Sweden', skyscraper: true, theme: 'nordic_timber', fn: buildNordicTurningTorso, st: 'office_tower' },
  { name: 'nordicKarlatornet', label: 'Karlatornet', city: 'Gothenburg, Sweden', skyscraper: true, theme: 'nordic_timber', fn: buildNordicKarlatornet, st: 'office_tower' },
  { name: 'nordicMjostarnet', label: 'Mjøstårnet Timber Tower', city: 'Brumunddal, Norway', skyscraper: true, theme: 'nordic_timber', fn: buildNordicMjostarnet, st: 'apartment' },
  { name: 'nordicBarcodeRow', label: 'Oslo Barcode Waterfront', city: 'Oslo, Norway', skyscraper: true, theme: 'nordic_timber', fn: buildNordicBarcodeRow, st: 'emporium' },
];

const ENTRY_BY_NAME: Readonly<Record<string, WorldStyleBuilderEntry>> = Object.fromEntries(
  WORLD_STYLE_BUILDERS.map((entry) => [entry.name, entry])
);

function selectEntryForTheme(
  theme: DistrictArchTheme,
  st: StructureType,
  r462: number,
  r463: number,
  level: number,
  area: number
): WorldStyleBuilderEntry | null {
  const tall = level >= 3 || area >= 4;
  switch (theme) {
    case 'nyc_brownstone':
      if (st === 'house' || st === 'townhouse' || st === 'villa') return ENTRY_BY_NAME.nycBrownstone;
      if (st === 'market' || st === 'tavern') return r462 < 0.55 ? ENTRY_BY_NAME.nycBrownstone : ENTRY_BY_NAME.nycPreWarTower;
      if (st === 'bank') return r463 < 0.62 ? ENTRY_BY_NAME.nycFlatiron : ENTRY_BY_NAME.nycChrysler;
      if (st === 'emporium') {
        if (r463 < 0.48) return ENTRY_BY_NAME.nycFlatiron;
        if (r463 < 0.80) return ENTRY_BY_NAME.nycPreWarTower;
        return ENTRY_BY_NAME.nycEmpireState;
      }
      if (st === 'apartment') {
        if (!tall) return ENTRY_BY_NAME.nycPreWarTower;
        if (r463 < 0.52) return ENTRY_BY_NAME.nycPreWarTower;
        if (r463 < 0.78) return ENTRY_BY_NAME.nycChrysler;
        return ENTRY_BY_NAME.nycEmpireState;
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        if (r463 < 0.34) return ENTRY_BY_NAME.nycEmpireState;
        if (r463 < 0.64) return ENTRY_BY_NAME.nycChrysler;
        if (r463 < 0.88) return ENTRY_BY_NAME.nycOneWtc;
        return ENTRY_BY_NAME.nycFlatiron;
      }
      return null;

    case 'parisian_haussmann':
      if (st === 'house' || st === 'villa' || st === 'tavern') return ENTRY_BY_NAME.beauxArtsPavilion;
      if (st === 'townhouse' || st === 'market') return ENTRY_BY_NAME.parisianMansard;
      if (st === 'emporium') return r463 < 0.68 ? ENTRY_BY_NAME.parisGrandMagasin : ENTRY_BY_NAME.parisianMansard;
      if (st === 'bank') return r463 < 0.55 ? ENTRY_BY_NAME.parisGrandMagasin : ENTRY_BY_NAME.parisGrandeArche;
      if (st === 'apartment') {
        if (!tall) return ENTRY_BY_NAME.parisianMansard;
        return r463 < 0.60 ? ENTRY_BY_NAME.parisianMansard : ENTRY_BY_NAME.parisTourMontparnasse;
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        if (r463 < 0.36) return ENTRY_BY_NAME.parisTourFirst;
        if (r463 < 0.70) return ENTRY_BY_NAME.parisGrandeArche;
        if (r463 < 0.92) return ENTRY_BY_NAME.parisTourMontparnasse;
        return ENTRY_BY_NAME.parisGrandMagasin;
      }
      return null;

    case 'tokyo_modern':
      if (st === 'house' || st === 'townhouse' || st === 'villa' || st === 'market' || st === 'tavern') {
        return ENTRY_BY_NAME.tokyoMachiya;
      }
      if (st === 'bank' || st === 'emporium') {
        return r463 < 0.55 ? ENTRY_BY_NAME.tokyoMoriTower : ENTRY_BY_NAME.tokyoPencilTower;
      }
      if (st === 'apartment') {
        if (!tall) return ENTRY_BY_NAME.tokyoPencilTower;
        if (r463 < 0.44) return ENTRY_BY_NAME.tokyoPencilTower;
        if (r463 < 0.74) return ENTRY_BY_NAME.tokyoCocoonTower;
        return ENTRY_BY_NAME.tokyoAzabudaiTower;
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        if (r463 < 0.28) return ENTRY_BY_NAME.tokyoMetroGov;
        if (r463 < 0.54) return ENTRY_BY_NAME.tokyoCocoonTower;
        if (r463 < 0.80) return ENTRY_BY_NAME.tokyoAzabudaiTower;
        return ENTRY_BY_NAME.tokyoMoriTower;
      }
      return null;

    case 'nordic_timber':
      if (st === 'house' || st === 'townhouse' || st === 'villa' || st === 'market' || st === 'tavern') {
        return ENTRY_BY_NAME.nordicGableHouse;
      }
      if (st === 'emporium' || st === 'bank') {
        return r463 < 0.55 ? ENTRY_BY_NAME.nordicBarcodeRow : ENTRY_BY_NAME.nordicMjostarnet;
      }
      if (st === 'apartment') {
        if (!tall) return ENTRY_BY_NAME.nordicMassTimber;
        if (r463 < 0.34) return ENTRY_BY_NAME.nordicMassTimber;
        if (r463 < 0.62) return ENTRY_BY_NAME.nordicTurningTorso;
        if (r463 < 0.84) return ENTRY_BY_NAME.nordicMjostarnet;
        return ENTRY_BY_NAME.nordicBarcodeRow;
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        if (r463 < 0.30) return ENTRY_BY_NAME.nordicTurningTorso;
        if (r463 < 0.58) return ENTRY_BY_NAME.nordicKarlatornet;
        if (r463 < 0.80) return ENTRY_BY_NAME.nordicMjostarnet;
        return ENTRY_BY_NAME.nordicBarcodeRow;
      }
      return null;

    default:
      return null;
  }
}

/**
 * Explicit District Theme override (runs first when a district has selected one of the 4 real-world styles).
 * Supports all footprints from 1×1 townhouses up to 4×4 landmark skyscrapers.
 */
export function pickExplicitWorldStyleVariant(st: StructureType, lot: Lot): LotBuilder | null {
  if (!WORLD_STYLE_THEMES.has(lot.theme)) return null;
  const entry = selectEntryForTheme(lot.theme, st, lot.r(462), lot.r(463), lot.level, lot.w * lot.h);
  return entry ? entry.fn : null;
}

/**
 * Organic city variety picker (runs at the end of AD5_R8_PICKERS for `auto_era` lots left on base design,
 * mixing ~22% of eligible Era 3+ RCI & downtown skyscraper lots into NYC, Parisian, Tokyo & Nordic icons).
 * Leaves `stock_exchange` untouched in `auto_era` to preserve DISTRICT_FREE_TYPES visual-district invariance.
 */
export function pickOrganicWorldStyleVariant(st: StructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  if (lot.theme !== 'auto_era') return null;
  if (st === 'stock_exchange') return null;
  if (lot.era < 3 || d === 'oldtown') return null;
  const area = lot.w * lot.h;
  const isHighRiseType = st === 'office_tower' || st === 'apartment' || st === 'emporium' || st === 'bank';
  if (area > 4 && !isHighRiseType) return null;
  const gate = lot.r(461);
  if (gate >= 0.22) return null;
  const r = lot.r(462);
  const chosen: DistrictArchTheme =
    r < 0.28 ? 'nyc_brownstone' : r < 0.54 ? 'parisian_haussmann' : r < 0.78 ? 'tokyo_modern' : 'nordic_timber';
  const entry = selectEntryForTheme(chosen, st, r, lot.r(463), lot.level, area);
  return entry ? entry.fn : null;
}

/**
 * Deterministic architectural descriptor for the Living Inspector UI when a lot belongs to one of
 * the 4 real-world district themes (matches `pickExplicitWorldStyleVariant` salt math exactly).
 */
export function describeExplicitWorldStyleBuilding(
  st: StructureType,
  tx: number,
  ty: number,
  w: number,
  h: number,
  level: number,
  theme: DistrictArchTheme
): { label: string; city: string; skyscraper: boolean } | null {
  if (!WORLD_STYLE_THEMES.has(theme)) return null;
  const r462 = hash01(tx, ty, 462);
  const r463 = hash01(tx, ty, 463);
  const entry = selectEntryForTheme(theme, st, r462, r463, level, w * h);
  return entry ? { label: entry.label, city: entry.city, skyscraper: entry.skyscraper } : null;
}
