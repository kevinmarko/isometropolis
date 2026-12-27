/**
 * Lazy-loaded world architectural theme pack: world-nyc
 * Auto-registers into catalogRegistry.ts when imported.
 */
import { registerWorldStyleEntries, type WorldStyleBuilderEntry } from '../catalogRegistry.ts';
import { RGB, rgb, shade } from '../../geoKit.ts';
import { FLOOR_H, Lot, MARGIN, P, awning, cornice, detail, lampPost, pad, pick, plinth, waterTank, weatherCol, windowedBlock } from '../kit.ts';
import { planter, yellowCab } from '../world/dressing.ts';
import { buildNycChrysler, buildNycEmpireState, buildNycFlatiron, buildNycOneWtc } from '../worldSkyscrapers.ts';
import { buildNyc30Rock, buildNyc432Park, buildNycBodega, buildNycCarriageHouse, buildNycCitigroupCenter, buildNycDiner, buildNycDumboLoft, buildNycMidtownHotel, buildNycQueensRowhouse, buildNycSohoCastIron, buildNycUwsLimestone } from '../world/nycBuildings.ts';
import { buildNyc111West57, buildNyc30HudsonYards, buildNyc550Madison, buildNycArtDecoApt, buildNycAutoGarage, buildNycBankOfAmerica, buildNycBronxRowhouse, buildNycCentralParkTower, buildNycChelseaBrick, buildNycCornerPub, buildNycDakotaMansion, buildNycHarlemRenaissance, buildNycHearstTower, buildNycMeatpackingStudio, buildNycMetLife, buildNycOneVanderbilt, buildNycSeagram, buildNycTribecaCastIron, buildNycVictorianFlatbush, buildNycWoolworth } from '../world/nycBuildings2.ts';
import { buildNyc220CentralParkSouth, buildNyc270ParkAve, buildNyc40WallStreet, buildNyc53W53, buildNyc70Pine, buildNycAnsoniaHotel, buildNycBeresfordApt, buildNycBrooklynWarehouse, buildNycChinatownTenement, buildNycFlatironLoft, buildNycGEBuilding570Lex, buildNycGramercyClub, buildNycHudsonSquareLoft, buildNycLeverHouse, buildNycOne57, buildNycOneWorldwidePlaza, buildNycParkSlopeLimestone, buildNycQueensBungalow, buildNycRedHookRowhouse, buildNycSpiralHudsonYards } from '../world/nycBuildings3.ts';

const NYC_BROWNSTONE: RGB[] = [rgb('#7c5642'), rgb('#8c624b'), rgb('#6e4c3a'), rgb('#946e54')];
const NYC_BRICK: RGB[] = [rgb('#994a39'), rgb('#884134'), rgb('#a45a42'), rgb('#7d3e33')];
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

  const stone = wc(pick(NYC_BROWNSTONE, lot.r(461)));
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
  planter(f, -hu + 0.06, 0.01, hv - 0.045, wc(rgb('#cbbfa8')));
  planter(f, hu - 0.06, 0.01, hv - 0.045, wc(rgb('#cbbfa8')));
}

/** Classic Manhattan Pre-War Brick Apartment / SoHo Loft / Setback Tower with fire escapes & wooden water tower. */
export function buildNycPreWarTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 53 + 17;

  const brick = wc(pick(NYC_BRICK, lot.r(463)));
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
  yellowCab(f, -hu + 0.1, 0.012, hv - 0.028);
}

// ------------------------------------------------------------------ 2. Parisian Haussmann & Beaux-Arts

/** Classic Boulevard Haussmann limestone apartment/shop block with zinc mansard roof & wrought-iron balconies. */

export const NYC_WORLD_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  { name: 'nycBrownstone', label: 'Brooklyn Brownstone Rowhouse', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBrownstone, st: 'house' },
  { name: 'nycQueensRowhouse', label: 'Queens Brick Rowhouse', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycQueensRowhouse, st: 'house' },
  { name: 'nycBodega', label: 'NYC Corner Bodega & Deli', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBodega, st: 'market' },
  { name: 'nycDiner', label: 'Manhattan Streamline Diner', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycDiner, st: 'tavern' },
  { name: 'nycCarriageHouse', label: 'West Village Carriage House', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycCarriageHouse, st: 'house' },
  { name: 'nycVictorianFlatbush', label: 'Ditmas Park Victorian Porch House', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycVictorianFlatbush, st: 'house' },
  { name: 'nycBronxRowhouse', label: 'Bronx Limestone Rowhouse', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBronxRowhouse, st: 'house' },
  { name: 'nycCornerPub', label: 'Irish Brick Corner Tavern', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycCornerPub, st: 'tavern' },
  { name: 'nycAutoGarage', label: 'Art Deco Corner Garage & Deli', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycAutoGarage, st: 'market' },
  { name: 'nycParkSlopeLimestone', label: 'Park Slope Bow-Front Limestone', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycParkSlopeLimestone, st: 'house' },
  { name: 'nycChinatownTenement', label: 'Chinatown Brick Tenement & Noodle Shop', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycChinatownTenement, st: 'tavern' },
  { name: 'nycRedHookRowhouse', label: 'Red Hook Federal Brick Rowhouse', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycRedHookRowhouse, st: 'house' },
  { name: 'nycQueensBungalow', label: 'Astoria Brick Two-Family Porch House', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycQueensBungalow, st: 'house' },
  { name: 'nycPreWarTower', label: 'Manhattan Pre-War Brick Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycPreWarTower, st: 'apartment' },
  { name: 'nycSohoCastIron', label: 'SoHo Cast-Iron Loft Building', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycSohoCastIron, st: 'townhouse' },
  { name: 'nycUwsLimestone', label: 'Upper West Side Limestone Mansion', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycUwsLimestone, st: 'villa' },
  { name: 'nycDumboLoft', label: 'DUMBO Brick Warehouse Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycDumboLoft, st: 'emporium' },
  { name: 'nycMidtownHotel', label: 'Midtown Art Deco Boutique Hotel', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycMidtownHotel, st: 'bank' },
  { name: 'nycDakotaMansion', label: 'Upper West Side Château (The Dakota)', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycDakotaMansion, st: 'villa' },
  { name: 'nycChelseaBrick', label: 'Chelsea Brick Gallery Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycChelseaBrick, st: 'emporium' },
  { name: 'nycArtDecoApt', label: 'Grand Concourse Art Deco Apartment', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycArtDecoApt, st: 'apartment' },
  { name: 'nycTribecaCastIron', label: 'TriBeCa Cast-Iron Arcade Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycTribecaCastIron, st: 'townhouse' },
  { name: 'nycHarlemRenaissance', label: 'Harlem Renaissance Limestone Block', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycHarlemRenaissance, st: 'apartment' },
  { name: 'nycMeatpackingStudio', label: 'Meatpacking Glass-over-Brick Studio', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycMeatpackingStudio, st: 'bank' },
  { name: 'nycGramercyClub', label: 'Gramercy Park Brick Townhouse Club', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycGramercyClub, st: 'townhouse' },
  { name: 'nycFlatironLoft', label: "Ladies' Mile Beaux-Arts Storefront Loft", city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycFlatironLoft, st: 'emporium' },
  { name: 'nycAnsoniaHotel', label: 'Upper West Side Turret Block (The Ansonia)', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycAnsoniaHotel, st: 'villa' },
  { name: 'nycBeresfordApt', label: 'Central Park West Twin-Tower (The Beresford)', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBeresfordApt, st: 'apartment' },
  { name: 'nycBrooklynWarehouse', label: 'Navy Yard Sawtooth Brick Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBrooklynWarehouse, st: 'emporium' },
  { name: 'nycHudsonSquareLoft', label: 'Hudson Square Industrial Print Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycHudsonSquareLoft, st: 'bank' },
  { name: 'nycEmpireState', label: 'Empire State Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycEmpireState, st: 'office_tower' },
  { name: 'nycChrysler', label: 'Chrysler Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycChrysler, st: 'office_tower' },
  { name: 'nycOneWtc', label: 'One World Trade Center', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOneWtc, st: 'office_tower' },
  { name: 'nycFlatiron', label: 'Flatiron Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycFlatiron, st: 'bank' },
  { name: 'nyc30Rock', label: '30 Rockefeller Plaza', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc30Rock, st: 'office_tower' },
  { name: 'nycCitigroupCenter', label: 'Citigroup Center (601 Lexington)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycCitigroupCenter, st: 'office_tower' },
  { name: 'nyc432Park', label: '432 Park Avenue', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc432Park, st: 'apartment' },
  { name: 'nycWoolworth', label: 'Woolworth Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycWoolworth, st: 'office_tower' },
  { name: 'nycSeagram', label: 'Seagram Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycSeagram, st: 'office_tower' },
  { name: 'nycMetLife', label: 'MetLife Building (200 Park Ave)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycMetLife, st: 'office_tower' },
  { name: 'nycHearstTower', label: 'Hearst Tower', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycHearstTower, st: 'office_tower' },
  { name: 'nycOneVanderbilt', label: 'One Vanderbilt', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOneVanderbilt, st: 'office_tower' },
  { name: 'nyc30HudsonYards', label: '30 Hudson Yards (The Edge)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc30HudsonYards, st: 'office_tower' },
  { name: 'nycCentralParkTower', label: 'Central Park Tower', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycCentralParkTower, st: 'apartment' },
  { name: 'nyc111West57', label: '111 West 57th St (Steinway Tower)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc111West57, st: 'apartment' },
  { name: 'nycBankOfAmerica', label: 'Bank of America Tower (One Bryant Park)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycBankOfAmerica, st: 'office_tower' },
  { name: 'nyc550Madison', label: '550 Madison Avenue (AT&T / Sony)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc550Madison, st: 'office_tower' },
  { name: 'nyc70Pine', label: '70 Pine Street (Cities Service)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc70Pine, st: 'office_tower' },
  { name: 'nyc40WallStreet', label: '40 Wall Street', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc40WallStreet, st: 'office_tower' },
  { name: 'nycOneWorldwidePlaza', label: 'One Worldwide Plaza', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOneWorldwidePlaza, st: 'office_tower' },
  { name: 'nycLeverHouse', label: 'Lever House (390 Park Ave)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycLeverHouse, st: 'office_tower' },
  { name: 'nyc270ParkAve', label: '270 Park Avenue (JPMorgan Chase)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc270ParkAve, st: 'office_tower' },
  { name: 'nyc53W53', label: '53W53 (MoMA Tower)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc53W53, st: 'apartment' },
  { name: 'nyc220CentralParkSouth', label: '220 Central Park South', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc220CentralParkSouth, st: 'apartment' },
  { name: 'nycSpiralHudsonYards', label: 'The Spiral (66 Hudson Blvd)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycSpiralHudsonYards, st: 'office_tower' },
  { name: 'nycOne57', label: 'One57 (Billionaires Row)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOne57, st: 'apartment' },
  { name: 'nycGEBuilding570Lex', label: '570 Lexington Ave (GE Building)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycGEBuilding570Lex, st: 'office_tower' },
];

registerWorldStyleEntries('world-nyc', NYC_WORLD_ENTRIES);
