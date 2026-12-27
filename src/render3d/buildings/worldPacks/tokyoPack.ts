/**
 * Lazy-loaded world architectural theme pack: world-tokyo
 * Auto-registers into catalogRegistry.ts when imported.
 */
import { registerWorldStyleEntries, type WorldStyleBuilderEntry } from '../catalogRegistry.ts';
import { RGB, rgb, shade } from '../../geoKit.ts';
import { FLOOR_H, Lot, MARGIN, P, awning, detail, pad, pick, pitchedRoof, weatherCol, windowedBlock } from '../kit.ts';
import { tokyoStreet } from '../world/dressing.ts';
import { buildTokyoAzabudaiTower, buildTokyoCocoonTower, buildTokyoMetroGov, buildTokyoMoriTower } from '../worldSkyscrapers.ts';
import { buildTokyoAkihabaraArcade, buildTokyoCapsuleBlock, buildTokyoDocomoTower, buildTokyoManshon, buildTokyoMicroHouse, buildTokyoOmotesandoBoutique, buildTokyoRamenShop, buildTokyoSetagayaHome, buildTokyoSompoTower, buildTokyoTeaHouse, buildTokyoToranomonTower } from '../world/tokyoBuildings.ts';
import { buildTokyoAoyamaTimber, buildTokyoBunkyoCivic, buildTokyoCenterBldg, buildTokyoDaikanyamaLoft, buildTokyoGinzaBoutique, buildTokyoIzakaya, buildTokyoKandaOffice, buildTokyoKissaten, buildTokyoKonbini, buildTokyoMarunouchi, buildTokyoMidtownTower, buildTokyoMitsui, buildTokyoNakaginBlock, buildTokyoShibuyaDept, buildTokyoShibuyaScramble, buildTokyoShinjukuPark, buildTokyoSumitomo, buildTokyoSunshine60, buildTokyoTokiwabashi, buildTokyoYanakaHouse } from '../world/tokyoBuildings2.ts';
import { buildTokyoAsakusaShopHouse, buildTokyoEbisuBrickBlock, buildTokyoGrandTokyoNorth, buildTokyoHarajukuFlagship, buildTokyoJiyugaokaTerrace, buildTokyoKabukichoTower, buildTokyoKagurazakaTownhouse, buildTokyoKichijojiBakery, buildTokyoMidtownHibiya, buildTokyoMidtownYaesu, buildTokyoNECSupertower, buildTokyoNakameguroHouse, buildTokyoOtemachiOne, buildTokyoRoppongiGallery, buildTokyoShimbashiOffice, buildTokyoShinMarunouchi, buildTokyoShinjukuILand, buildTokyoShinjukuNomura, buildTokyoToranomonStation, buildTokyoUenoCultureBlock } from '../world/tokyoBuildings3.ts';

const TOKYO_CEDAR = rgb('#5c3d28');
const TOKYO_PLASTER: RGB[] = [rgb('#e8e4dc'), rgb('#dde1e6'), rgb('#d4d9df')];
const TOKYO_KAWARA = rgb('#586c88');
const TOKYO_SIGN_COLS: RGB[] = [rgb('#ef4444'), rgb('#38bdf8'), rgb('#f59e0b'), rgb('#ec4899'), rgb('#22c55e')];
const WARM_LANTERN = rgb('#ffdf8a');

function clampFloorCount(lot: Lot, baseMin: number, baseMax: number): number {
  const extra = Math.max(0, lot.level - 1);
  return Math.min(baseMax, Math.max(baseMin, baseMin + extra));
}

// ------------------------------------------------------------------ 1. NYC Brownstone & Pre-War

/** Classic Brooklyn / Manhattan Brownstone stoop rowhouse with bay window, iron railings & bracketed cornice. */

export function buildTokyoMachiya(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 101 + lot.ty * 59 + 37;

  const cedar = wc(TOKYO_CEDAR);
  const plaster = wc(pick(TOKYO_PLASTER, lot.r(467)));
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
  tokyoStreet(lot, 'lantern');
}

/** Modern Tokyo slim mixed-use apartment / Shinjuku pencil tower with recessed glass balconies & vertical signage. */
export function buildTokyoPencilTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 109 + lot.ty * 61 + 43;

  const tileWall = wc(pick(TOKYO_PLASTER, lot.r(468)));
  const steel = wc(P.steelDark);
  const roofCol = wc(P.flatRoof[0]);
  const signCol = pick(TOKYO_SIGN_COLS, lot.r(469));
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
  tokyoStreet(lot, 'sign');
}

// ------------------------------------------------------------------ 4. Nordic Timber & Mass-Timber

/** Iconic Scandinavian steep-gabled timber & brick townhouse (Falun red, ochre, fjord blue) with crisp white trim. */

export const TOKYO_WORLD_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  { name: 'tokyoMachiya', label: 'Kyoto / Tokyo Machiya', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoMachiya, st: 'house' },
  { name: 'tokyoMicroHouse', label: 'Tokyo Concrete Micro-House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoMicroHouse, st: 'house' },
  { name: 'tokyoRamenShop', label: 'Shimokitazawa Ramen & Izakaya', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoRamenShop, st: 'tavern' },
  { name: 'tokyoSetagayaHome', label: 'Setagaya Contemporary Home', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoSetagayaHome, st: 'house' },
  { name: 'tokyoTeaHouse', label: 'Yanaka Kawara Tea House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoTeaHouse, st: 'market' },
  { name: 'tokyoIzakaya', label: 'Shinjuku Alley Izakaya', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoIzakaya, st: 'tavern' },
  { name: 'tokyoKonbini', label: 'Corner Konbini & Apartment', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKonbini, st: 'market' },
  { name: 'tokyoYanakaHouse', label: 'Yanaka Traditional Tile House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoYanakaHouse, st: 'house' },
  { name: 'tokyoKissaten', label: 'Showa Retro Kissaten Café', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKissaten, st: 'tavern' },
  { name: 'tokyoKagurazakaTownhouse', label: 'Kagurazaka Black-Cedar Townhouse', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKagurazakaTownhouse, st: 'house' },
  { name: 'tokyoKichijojiBakery', label: 'Kichijoji Timber-Trim Bakery', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKichijojiBakery, st: 'market' },
  { name: 'tokyoAsakusaShopHouse', label: 'Asakusa Kawara-Roof Shop House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoAsakusaShopHouse, st: 'tavern' },
  { name: 'tokyoNakameguroHouse', label: 'Nakameguro Riverfront Concrete House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoNakameguroHouse, st: 'house' },
  { name: 'tokyoPencilTower', label: 'Shinjuku Pencil Tower', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoPencilTower, st: 'apartment' },
  { name: 'tokyoOmotesandoBoutique', label: 'Omotesando Glass Boutique', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoOmotesandoBoutique, st: 'bank' },
  { name: 'tokyoManshon', label: 'Tokyo Manshon Condo Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoManshon, st: 'townhouse' },
  { name: 'tokyoAkihabaraArcade', label: 'Akihabara Neon Arcade', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoAkihabaraArcade, st: 'emporium' },
  { name: 'tokyoCapsuleBlock', label: 'Metabolist Capsule Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoCapsuleBlock, st: 'villa' },
  { name: 'tokyoGinzaBoutique', label: 'Ginza Flagship Glass Box', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoGinzaBoutique, st: 'bank' },
  { name: 'tokyoShibuyaDept', label: 'Shibuya Department Corner Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoShibuyaDept, st: 'emporium' },
  { name: 'tokyoNakaginBlock', label: 'Shimbashi Modular Capsule Tower', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoNakaginBlock, st: 'apartment' },
  { name: 'tokyoDaikanyamaLoft', label: 'Daikanyama Concrete Loft', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoDaikanyamaLoft, st: 'villa' },
  { name: 'tokyoAoyamaTimber', label: 'Aoyama Timber-Screen Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoAoyamaTimber, st: 'townhouse' },
  { name: 'tokyoKandaOffice', label: 'Kanda Narrow Mid-Rise Office', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKandaOffice, st: 'bank' },
  { name: 'tokyoRoppongiGallery', label: 'Roppongi Louvered Glass Gallery', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoRoppongiGallery, st: 'emporium' },
  { name: 'tokyoHarajukuFlagship', label: 'Harajuku Cedar-Lattice Flagship', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoHarajukuFlagship, st: 'bank' },
  { name: 'tokyoEbisuBrickBlock', label: 'Ebisu Garden Red-Brick Residence', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoEbisuBrickBlock, st: 'apartment' },
  { name: 'tokyoUenoCultureBlock', label: 'Ueno Brutalist Cantilever Hall', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoUenoCultureBlock, st: 'emporium' },
  { name: 'tokyoShimbashiOffice', label: 'Shimbashi Neon-Sign Mid-Rise Office', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoShimbashiOffice, st: 'bank' },
  { name: 'tokyoJiyugaokaTerrace', label: 'Jiyugaoka Stepped-Balcony Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoJiyugaokaTerrace, st: 'townhouse' },
  { name: 'tokyoMetroGov', label: 'Tokyo Metropolitan Gov. Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMetroGov, st: 'office_tower' },
  { name: 'tokyoCocoonTower', label: 'Mode Gakuen Cocoon Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoCocoonTower, st: 'office_tower' },
  { name: 'tokyoAzabudaiTower', label: 'Azabudai Hills Mori JP Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoAzabudaiTower, st: 'office_tower' },
  { name: 'tokyoMoriTower', label: 'Roppongi Hills Mori Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMoriTower, st: 'office_tower' },
  { name: 'tokyoSompoTower', label: 'Sompo Japan Building (Shinjuku)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoSompoTower, st: 'office_tower' },
  { name: 'tokyoDocomoTower', label: 'NTT Docomo Yoyogi Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoDocomoTower, st: 'office_tower' },
  { name: 'tokyoToranomonTower', label: 'Toranomon Hills Mori Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoToranomonTower, st: 'office_tower' },
  { name: 'tokyoShinjukuPark', label: 'Shinjuku Park Tower (Kenzo Tange)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShinjukuPark, st: 'office_tower' },
  { name: 'tokyoMidtownTower', label: 'Tokyo Midtown Tower (Roppongi)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMidtownTower, st: 'office_tower' },
  { name: 'tokyoShibuyaScramble', label: 'Shibuya Scramble Square', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShibuyaScramble, st: 'office_tower' },
  { name: 'tokyoSumitomo', label: 'Shinjuku Sumitomo Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoSumitomo, st: 'office_tower' },
  { name: 'tokyoMitsui', label: 'Shinjuku Mitsui Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMitsui, st: 'office_tower' },
  { name: 'tokyoCenterBldg', label: 'Shinjuku Center Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoCenterBldg, st: 'office_tower' },
  { name: 'tokyoBunkyoCivic', label: 'Bunkyo Civic Center', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoBunkyoCivic, st: 'office_tower' },
  { name: 'tokyoMarunouchi', label: 'Marunouchi Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMarunouchi, st: 'office_tower' },
  { name: 'tokyoTokiwabashi', label: 'Tokiwabashi Tower (Tokyo Torch)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoTokiwabashi, st: 'office_tower' },
  { name: 'tokyoSunshine60', label: 'Sunshine 60 (Ikebukuro)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoSunshine60, st: 'office_tower' },
  { name: 'tokyoToranomonStation', label: 'Toranomon Hills Station Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoToranomonStation, st: 'office_tower' },
  { name: 'tokyoMidtownYaesu', label: 'Tokyo Midtown Yaesu', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMidtownYaesu, st: 'office_tower' },
  { name: 'tokyoMidtownHibiya', label: 'Tokyo Midtown Hibiya', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMidtownHibiya, st: 'office_tower' },
  { name: 'tokyoOtemachiOne', label: 'Otemachi One Twin Towers', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoOtemachiOne, st: 'office_tower' },
  { name: 'tokyoShinMarunouchi', label: 'Shin-Marunouchi Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShinMarunouchi, st: 'office_tower' },
  { name: 'tokyoShinjukuNomura', label: 'Shinjuku Nomura Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShinjukuNomura, st: 'office_tower' },
  { name: 'tokyoShinjukuILand', label: 'Shinjuku I-Land Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShinjukuILand, st: 'office_tower' },
  { name: 'tokyoKabukichoTower', label: 'Tokyu Kabukicho Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoKabukichoTower, st: 'office_tower' },
  { name: 'tokyoNECSupertower', label: 'NEC Supertower (Minato)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoNECSupertower, st: 'office_tower' },
  { name: 'tokyoGrandTokyoNorth', label: 'GranTokyo Crystal Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoGrandTokyoNorth, st: 'office_tower' },
];

registerWorldStyleEntries('world-tokyo', TOKYO_WORLD_ENTRIES);
