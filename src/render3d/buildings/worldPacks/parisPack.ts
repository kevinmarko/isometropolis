/**
 * Lazy-loaded world architectural theme pack: world-paris
 * Auto-registers into catalogRegistry.ts when imported.
 */
import { registerWorldStyleEntries, type WorldStyleBuilderEntry } from '../catalogRegistry.ts';
import { RGB, rgb, shade } from '../../geoKit.ts';
import { FLOOR_H, Lot, MARGIN, P, awning, chimneyStack, cornice, detail, lampPost, mansard, pad, pick, pitchedRoof, plinth, weatherCol, windowedBlock } from '../kit.ts';
import { door, gableTri, planter } from '../world/dressing.ts';
import { buildParisGrandMagasin, buildParisGrandeArche, buildParisTourFirst, buildParisTourMontparnasse } from '../worldSkyscrapers.ts';
import { buildParisArtDecoImmeuble, buildParisBoulangerie, buildParisCanalBistro, buildParisCornerRotunda, buildParisHotelParticulier, buildParisMontmartreAtelier, buildParisStonePavillon, buildParisTourHekla, buildParisTourMajunga, buildParisTourSaintGobain, buildParisTourTotal } from '../world/parisBuildings.ts';
import { buildParisArtNouveau, buildParisBeauxArtsBank, buildParisBercyBrick, buildParisBookshop, buildParisBrasserie, buildParisButteCottage, buildParisCoeurDefense, buildParisMaraisTownhouse, buildParisOperaImmeuble, buildParisPassageArcade, buildParisRiveGaucheModern, buildParisTourAreva, buildParisTourCarpeDiem, buildParisTourD2, buildParisTourDuo, buildParisTourEqho, buildParisTourGranite, buildParisTourT1, buildParisTourTrinity, buildParisTribunal } from '../world/parisBuildings2.ts';
import { buildParisAuteuilVilla, buildParisBastilleLoft, buildParisBeaubourgLoft, buildParisBellevilleRowhouse, buildParisGrandsMoulins, buildParisIleSaintLouisHouse, buildParisMontparnasseStudio, buildParisPlaceVosgesPavilion, buildParisSaintGermainCafe, buildParisTourAdria, buildParisTourAlto, buildParisTourAriane, buildParisTourAurore, buildParisTourCB21, buildParisTourEgee, buildParisTourLandscape, buildParisTourLink, buildParisTourManhattan, buildParisTourSequana, buildParisTrocaderoBlock } from '../world/parisBuildings3.ts';

const PARIS_LIMESTONE: RGB[] = [rgb('#e5dccb'), rgb('#dfd4be'), rgb('#d7cbb4')];
const PARIS_ZINC: RGB[] = [rgb('#6b7f94'), rgb('#647589'), rgb('#74879b')];
const IRON_DARK = rgb('#232830');

function clampFloorCount(lot: Lot, baseMin: number, baseMax: number): number {
  const extra = Math.max(0, lot.level - 1);
  return Math.min(baseMax, Math.max(baseMin, baseMin + extra));
}

// ------------------------------------------------------------------ 1. NYC Brownstone & Pre-War

/** Classic Brooklyn / Manhattan Brownstone stoop rowhouse with bay window, iron railings & bracketed cornice. */

export function buildParisianMansard(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 83 + lot.ty * 47 + 23;

  const cream = wc(pick(PARIS_LIMESTONE, lot.r(464)));
  const trim = wc(shade(cream, 1.07));
  const zinc = wc(pick(PARIS_ZINC, lot.r(465)));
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
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.035, hv - 0.035, y0, 0.085, on);
  });
  planter(f, -hu + 0.06, y0, hv - 0.045, trim);
}

/** Grand Parisian Beaux-Arts pavilion/townhouse with rusticated base, slate hip roof & copper cresting. */
export function buildBeauxArtsPavilion(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 67 + lot.ty * 41 + 29;

  const cream = wc(pick(PARIS_LIMESTONE, lot.r(466)));
  const trim = wc(shade(cream, 1.09));
  const slate = wc(rgb('#6fae98'));
  const copper = wc(rgb('#d9b148'));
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
  const face = { side: 0 as const, plane: v1, half: w / 2 };
  gableTri(f, face, -pedW / 2 - 0.01, pedW / 2 + 0.01, yTop + 0.045, 0.055, trim, 0.026);
  door(f, face, 0, y0, 0.07, 0.09, wc(rgb('#2f5d52')), trim, true, 0.012);
  planter(f, -hu + 0.06, y0, hv - 0.045, trim);
}

// ------------------------------------------------------------------ 3. Tokyo Contemporary & Machiya

/** Traditional-modern Kyoto/Tokyo Machiya townhouse & neighborhood shop with cedar slats & Kawara tiled roof. */

export const PARIS_WORLD_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  { name: 'beauxArtsPavilion', label: 'Beaux-Arts Townhouse Pavilion', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildBeauxArtsPavilion, st: 'house' },
  { name: 'parisBoulangerie', label: 'Parisian Corner Boulangerie', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBoulangerie, st: 'market' },
  { name: 'parisMontmartreAtelier', label: 'Montmartre Artist Atelier', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisMontmartreAtelier, st: 'house' },
  { name: 'parisStonePavillon', label: 'Île-de-France Meulière Pavillon', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisStonePavillon, st: 'house' },
  { name: 'parisCanalBistro', label: 'Canal Saint-Martin Bistro Row', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisCanalBistro, st: 'tavern' },
  { name: 'parisMaraisTownhouse', label: 'Le Marais Half-Timber House', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisMaraisTownhouse, st: 'house' },
  { name: 'parisBookshop', label: 'Left Bank Librairie & Café', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBookshop, st: 'market' },
  { name: 'parisButteCottage', label: 'Butte-aux-Cailles Town Cottage', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisButteCottage, st: 'house' },
  { name: 'parisBrasserie', label: 'Belle Époque Corner Brasserie', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBrasserie, st: 'tavern' },
  { name: 'parisSaintGermainCafe', label: 'Saint-Germain-des-Prés Corner Café', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisSaintGermainCafe, st: 'tavern' },
  { name: 'parisBellevilleRowhouse', label: 'Belleville Ochre Courtyard House', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBellevilleRowhouse, st: 'house' },
  { name: 'parisIleSaintLouisHouse', label: 'Île Saint-Louis Limestone Townhouse', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisIleSaintLouisHouse, st: 'house' },
  { name: 'parisMontparnasseStudio', label: 'Montparnasse Glass-Roof Studio', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisMontparnasseStudio, st: 'market' },
  { name: 'parisianMansard', label: 'Boulevard Haussmann Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisianMansard, st: 'apartment' },
  { name: 'parisGrandMagasin', label: 'Galeries Lafayette Haussmann', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisGrandMagasin, st: 'emporium' },
  { name: 'parisCornerRotunda', label: 'Haussmann Corner Rotunda Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisCornerRotunda, st: 'townhouse' },
  { name: 'parisHotelParticulier', label: 'Le Marais Hôtel Particulier', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisHotelParticulier, st: 'villa' },
  { name: 'parisArtDecoImmeuble', label: 'Parisian 1930s Art Deco Immeuble', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisArtDecoImmeuble, st: 'bank' },
  { name: 'parisBeauxArtsBank', label: 'Beaux-Arts Limestone Bank', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBeauxArtsBank, st: 'bank' },
  { name: 'parisPassageArcade', label: 'Parisian Covered Passage Gallery', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisPassageArcade, st: 'emporium' },
  { name: 'parisOperaImmeuble', label: 'Grands Boulevards Balcony Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisOperaImmeuble, st: 'apartment' },
  { name: 'parisArtNouveau', label: '16th Arrondissement Art Nouveau Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisArtNouveau, st: 'villa' },
  { name: 'parisBercyBrick', label: 'Bercy Polychrome Brick Loft', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBercyBrick, st: 'townhouse' },
  { name: 'parisRiveGaucheModern', label: 'Paris Rive Gauche Modern Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisRiveGaucheModern, st: 'apartment' },
  { name: 'parisPlaceVosgesPavilion', label: 'Place des Vosges Brick-Stone Arcade', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisPlaceVosgesPavilion, st: 'townhouse' },
  { name: 'parisBastilleLoft', label: 'Faubourg Saint-Antoine Courtyard Loft', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBastilleLoft, st: 'apartment' },
  { name: 'parisTrocaderoBlock', label: 'Trocadéro Curved Limestone Immeuble', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisTrocaderoBlock, st: 'apartment' },
  { name: 'parisBeaubourgLoft', label: 'Marais Exposed-Steel Gallery Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBeaubourgLoft, st: 'emporium' },
  { name: 'parisAuteuilVilla', label: 'Auteuil Modernist Stucco Villa Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisAuteuilVilla, st: 'villa' },
  { name: 'parisGrandsMoulins', label: 'Paris Rive Gauche Stone Mill Loft', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisGrandsMoulins, st: 'bank' },
  { name: 'parisTourFirst', label: 'Tour First (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourFirst, st: 'office_tower' },
  { name: 'parisGrandeArche', label: 'La Grande Arche de la Défense', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisGrandeArche, st: 'office_tower' },
  { name: 'parisTourMontparnasse', label: 'Tour Montparnasse', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourMontparnasse, st: 'office_tower' },
  { name: 'parisTourHekla', label: 'Tour Hekla (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourHekla, st: 'office_tower' },
  { name: 'parisTourMajunga', label: 'Tour Majunga (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourMajunga, st: 'office_tower' },
  { name: 'parisTourTotal', label: 'Tour Total Coupole (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourTotal, st: 'office_tower' },
  { name: 'parisTourSaintGobain', label: 'Tour Saint-Gobain (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourSaintGobain, st: 'office_tower' },
  { name: 'parisTourDuo', label: 'Tours Duo (Jean Nouvel)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourDuo, st: 'office_tower' },
  { name: 'parisTourD2', label: 'Tour D2 (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourD2, st: 'office_tower' },
  { name: 'parisTourCarpeDiem', label: 'Tour Carpe Diem (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourCarpeDiem, st: 'office_tower' },
  { name: 'parisTourTrinity', label: 'Tour Trinity (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourTrinity, st: 'office_tower' },
  { name: 'parisCoeurDefense', label: 'Cœur Défense', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisCoeurDefense, st: 'office_tower' },
  { name: 'parisTourAreva', label: 'Tour Areva (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAreva, st: 'office_tower' },
  { name: 'parisTourEqho', label: 'Tour Eqho (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourEqho, st: 'office_tower' },
  { name: 'parisTourGranite', label: 'Tour Granite (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourGranite, st: 'office_tower' },
  { name: 'parisTourT1', label: 'Tour T1 (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourT1, st: 'office_tower' },
  { name: 'parisTribunal', label: 'Tribunal de Paris (Renzo Piano)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTribunal, st: 'office_tower' },
  { name: 'parisTourAlto', label: 'Tour Alto (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAlto, st: 'office_tower' },
  { name: 'parisTourLandscape', label: 'Tour Landscape (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourLandscape, st: 'office_tower' },
  { name: 'parisTourAurore', label: 'Tour Aurore (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAurore, st: 'office_tower' },
  { name: 'parisTourCB21', label: 'Tour CB21 (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourCB21, st: 'office_tower' },
  { name: 'parisTourAriane', label: 'Tour Ariane (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAriane, st: 'office_tower' },
  { name: 'parisTourAdria', label: 'Tour Adria (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAdria, st: 'office_tower' },
  { name: 'parisTourEgee', label: 'Tour Égée (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourEgee, st: 'office_tower' },
  { name: 'parisTourSequana', label: 'Tour Sequana (Issy)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourSequana, st: 'office_tower' },
  { name: 'parisTourManhattan', label: 'Tour Manhattan (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourManhattan, st: 'office_tower' },
  { name: 'parisTourLink', label: 'The Link (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourLink, st: 'office_tower' },
];

registerWorldStyleEntries('world-paris', PARIS_WORLD_ENTRIES);
