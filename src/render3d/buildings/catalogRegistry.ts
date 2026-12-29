/**
 * Runtime registry for lazily loaded building catalogs (world themes, real-world designs,
 * residential, commercial/industrial, and civic style catalogs).
 *
 * Lives inside `engine-core` with zero heavy builder imports so `cityMix.ts`, `registry.ts`,
 * `designCatalog.ts`, and `hud.ts` can resolve registered looks without statically pulling
 * ~6.8 MB of building geometry into the initial bundle.
 */
import type { DistrictArchTheme, StructureType } from '../../types.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { hash01, type Lot } from './kit.ts';
import { latticeXY, seededR, seededXY } from './designSeed.ts';
import { stratifiedIndex } from './spatialVariety.ts';
import type { LotBuilder } from './registry.ts';
import { isNightlifeVenue } from '../../sim/nightlife.ts';
import { dressEntry } from './world/signature.ts';

export type SilhouetteFamily = 'round' | 'stepped';

export interface WorldStyleBuilderEntry {
  name: string;
  label: string;
  city: string;
  theme: DistrictArchTheme;
  st: StructureType;
  density: 1 | 2 | 3;
  skyscraper: boolean;
  fn: LotBuilder;
  silhouette?: SilhouetteFamily;
}

export interface RealWorldDesignRef {
  id?: string;
  label: string;
  inspiredBy: string;
  structure: StructureType;
  minEra: number;
  maxEra?: number;
  minArea?: number;
  maxArea?: number;
  build: LotBuilder;
}

export interface ResidentialCatalogEntry {
  id: string;
  label: string;
  style: string;
  fn: LotBuilder;
  structures: readonly StructureType[];
  minEra: number;
  maxEra?: number;
}

export interface ComIndCatalogEntry {
  name: string;
  label?: string;
  style?: string;
  fn: LotBuilder;
  structures: readonly StructureType[];
  minEra: number;
}

export interface CivicCatalogEntry {
  id: string;
  label: string;
  style: string;
  fn: LotBuilder;
  structure: StructureType;
  minEra: number;
  maxEra?: number;
}

// ============================================================================
// CHANGE LISTENERS (invalidate cityMix / designCatalog caches on lazy load)
// ============================================================================

const changeListeners = new Set<() => void>();
let registryVersion = 0;

export function getCatalogRegistryVersion(): number {
  return registryVersion;
}

export function onCatalogRegistryChanged(cb: () => void): () => void {
  changeListeners.add(cb);
  return () => changeListeners.delete(cb);
}

function notifyChanged(): void {
  registryVersion++;
  for (const cb of changeListeners) cb();
}

// ============================================================================
// STATIC TYPE SETS (tiny metadata so registry.ts / designCatalog.ts never need heavy imports)
// ============================================================================

export const CIVIC_BASE_SLOTS: Partial<Record<StructureType, number>> = {
  fire_station: 3,
  school: 2,
  hospital: 2,
  police_station: 2,
};

export const CIVIC_STYLE_TYPES_STATIC: ReadonlySet<StructureType> = new Set<StructureType>([
  'school',
  'hospital',
  'fire_station',
  'police_station',
  'train_station',
  'library',
  'courthouse',
  'post_office',
  'high_school',
  'academy',
  'university',
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'pool_hall',
  'card_room',
  'nightclub',
  'gay_bar',
  'loft_apartments',
  'gallery_loft',
  'craft_market',
]);

export const WORLD_STYLE_THEMES_STATIC: ReadonlySet<DistrictArchTheme> = new Set<DistrictArchTheme>([
  'nyc_brownstone',
  'parisian_haussmann',
  'tokyo_modern',
  'nordic_timber',
  'classical_mediterranean',
  'brick_art_deco',
  'glass_metropolis',
  'living_pantheon',
  'london_victorian',
  'venetian_waterfront',
  'neo_seoul_cyberpunk',
  'hong_kong_kowloon',
  'chicago_prairie',
  'gulf_arabesque',
  'latin_colonial',
  'dutch_canal',
  'ottoman_bosphorus',
]);

export const COMMERCIAL_INDUSTRIAL_VARIANT_TYPES_STATIC: ReadonlySet<StructureType> = new Set<StructureType>([
  'auto_plant',
  'bank',
  'bistro',
  'boutique_arcade',
  'brewery',
  'business_park',
  'cocktail_bar',
  'data_center',
  'department_store',
  'electronics_plant',
  'emporium',
  'factory',
  'food_plant',
  'freight_depot',
  'furniture_mill',
  'granary',
  'grocer',
  'logistics_hub',
  'market',
  'office_tower',
  'pharma_lab',
  'showroom',
  'taproom',
  'tavern',
  'textile_plant',
  'warehouse',
  'workshop',
]);

// ============================================================================
// SILHOUETTE LATTICE (shared by worldStyles.ts and cityMix.ts)
// ============================================================================

export function silhouetteSaltFor(theme: DistrictArchTheme): number {
  return 463 + theme.length * 31 + theme.charCodeAt(0) * 17;
}

export function silhouetteSlotCell(tx: number, ty: number, salt: number): [number, number] | null {
  const c = salt % 5;
  const k = (((tx + 2 * ty + c) % 5) + 5) % 5;
  if (k !== 0) return null;
  return [(tx + 2 * ty + c) / 5, (-2 * tx + ty - 2 * c) / 5];
}

export function isSilhouetteSlot(tx: number, ty: number, salt: number): boolean {
  return silhouetteSlotCell(tx, ty, salt) !== null;
}

const SLOT_STEPS: ReadonlyArray<readonly [number, number]> = [[1, 0], [0, 1], [1, -2], [2, 1], [3, -1], [-1, -3]];
const SLOT_SHEAR_CACHE = new Map<number, number>();

function silhouetteIndex(a: number, b: number, count: number, salt: number): number {
  if (count <= 1) return 0;
  const key = count * 65537 + (salt & 0xffff);
  let shear = SLOT_SHEAR_CACHE.get(key);
  if (shear === undefined) {
    const home = stratifiedIndex(0, 0, count, salt);
    let best = 0;
    let bestScore: boolean[] = [];
    for (let k = 0; k < count; k++) {
      const score = SLOT_STEPS.map(([du, dv]) => stratifiedIndex(du, dv + k * du, count, salt) !== home);
      const better = (() => {
        for (let i = 0; i < score.length; i++) if (score[i] !== bestScore[i]) return score[i] === true;
        return false;
      })();
      if (k === 0 || better) {
        best = k;
        bestScore = score;
      }
    }
    shear = best;
    SLOT_SHEAR_CACHE.set(key, shear);
  }
  return stratifiedIndex(a, b + shear * a, count, salt);
}

// ============================================================================
// RUNTIME STORES
// ============================================================================

const worldStylePacks = new Map<string, readonly WorldStyleBuilderEntry[]>();
let worldStylesAll: WorldStyleBuilderEntry[] = [];
const worldEntryByName = new Map<string, WorldStyleBuilderEntry>();
const worldByTheme = new Map<DistrictArchTheme, WorldStyleBuilderEntry[]>();
const worldByStruct = new Map<StructureType, WorldStyleBuilderEntry[]>();
const genericThemeCache = new Map<string, readonly string[]>();

const realWorldPacks = new Map<string, readonly RealWorldDesignRef[]>();
let realWorldAll: RealWorldDesignRef[] = [];
const realWorldByStruct = new Map<StructureType, RealWorldDesignRef[]>();

const residentialPacks = new Map<string, readonly ResidentialCatalogEntry[]>();
let residentialAll: ResidentialCatalogEntry[] = [];
const residentialByStruct = new Map<StructureType, ResidentialCatalogEntry[]>();

const comIndPacks = new Map<string, readonly ComIndCatalogEntry[]>();
let comIndAll: ComIndCatalogEntry[] = [];
const comIndByStruct = new Map<StructureType, ComIndCatalogEntry[]>();

const civicPacks = new Map<string, readonly CivicCatalogEntry[]>();
let civicAll: CivicCatalogEntry[] = [];
const civicByStruct = new Map<StructureType, CivicCatalogEntry[]>();

/** Canonical lazy-pack order matching ALL_CATALOG_PACK_IDS so parallel dynamic imports never change building picks. */
export const CANONICAL_PACK_ORDER: readonly string[] = [
  'world-nyc',
  'world-paris',
  'world-tokyo',
  'world-nordic',
  'world-classic',
  'world-modern',
  'world-heritage',
  'catalog-realworld',
  'catalog-residential',
  'catalog-commercial',
  'catalog-civic',
];
const CANONICAL_PACK_RANK = new Map<string, number>(CANONICAL_PACK_ORDER.map((id, i) => [id, i]));

export function orderedPackValues<T>(map: Map<string, T>): T[] {
  const keys = Array.from(map.keys());
  keys.sort((a, b) => {
    const ra = CANONICAL_PACK_RANK.get(a);
    const rb = CANONICAL_PACK_RANK.get(b);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return a.localeCompare(b);
  });
  return keys.map((k) => map.get(k)!);
}

function rebuildWorldIndices(): void {
  worldStylesAll = [];
  worldEntryByName.clear();
  worldByTheme.clear();
  worldByStruct.clear();
  genericThemeCache.clear();
  for (const entries of orderedPackValues(worldStylePacks)) {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (worldEntryByName.has(e.name)) continue;
      worldStylesAll.push(e);
      worldEntryByName.set(e.name, e);
      let tl = worldByTheme.get(e.theme);
      if (!tl) { tl = []; worldByTheme.set(e.theme, tl); }
      tl.push(e);
      let sl = worldByStruct.get(e.st);
      if (!sl) { sl = []; worldByStruct.set(e.st, sl); }
      sl.push(e);
    }
  }
}

export function registerWorldStyleEntries(packId: string, entries: readonly WorldStyleBuilderEntry[]): void {
  if (worldStylePacks.has(packId)) return;
  worldStylePacks.set(packId, entries.map(dressEntry));
  rebuildWorldIndices();
  notifyChanged();
}

export function registerRealWorldDesigns(packId: string, designs: readonly RealWorldDesignRef[]): void {
  if (realWorldPacks.has(packId)) return;
  realWorldPacks.set(packId, designs);
  realWorldAll = [];
  realWorldByStruct.clear();
  for (const list of orderedPackValues(realWorldPacks)) {
    for (const d of list) {
      realWorldAll.push(d);
      let sl = realWorldByStruct.get(d.structure);
      if (!sl) { sl = []; realWorldByStruct.set(d.structure, sl); }
      sl.push(d);
    }
  }
  notifyChanged();
}

export function registerResidentialCatalog(packId: string, entries: readonly ResidentialCatalogEntry[]): void {
  if (residentialPacks.has(packId)) return;
  residentialPacks.set(packId, entries);
  residentialAll = [];
  residentialByStruct.clear();
  for (const list of orderedPackValues(residentialPacks)) {
    for (const e of list) {
      residentialAll.push(e);
      for (const st of e.structures) {
        let sl = residentialByStruct.get(st);
        if (!sl) { sl = []; residentialByStruct.set(st, sl); }
        sl.push(e);
      }
    }
  }
  notifyChanged();
}

export function registerCommercialIndustrialCatalog(packId: string, entries: readonly ComIndCatalogEntry[]): void {
  if (comIndPacks.has(packId)) return;
  comIndPacks.set(packId, entries);
  comIndAll = [];
  comIndByStruct.clear();
  for (const list of orderedPackValues(comIndPacks)) {
    for (const e of list) {
      comIndAll.push(e);
      for (const st of e.structures) {
        let sl = comIndByStruct.get(st);
        if (!sl) { sl = []; comIndByStruct.set(st, sl); }
        sl.push(e);
      }
    }
  }
  notifyChanged();
}

export function registerCivicStyleCatalog(packId: string, entries: readonly CivicCatalogEntry[]): void {
  if (civicPacks.has(packId)) return;
  civicPacks.set(packId, entries);
  civicAll = [];
  civicByStruct.clear();
  for (const list of orderedPackValues(civicPacks)) {
    for (const e of list) {
      civicAll.push(e);
      let sl = civicByStruct.get(e.structure);
      if (!sl) { sl = []; civicByStruct.set(e.structure, sl); }
      sl.push(e);
    }
  }
  notifyChanged();
}

export function getRegisteredWorldStyles(): readonly WorldStyleBuilderEntry[] {
  return worldStylesAll;
}
export function getRegisteredRealWorldDesigns(): readonly RealWorldDesignRef[] {
  return realWorldAll;
}
export function getRegisteredResidentialCatalog(): readonly ResidentialCatalogEntry[] {
  return residentialAll;
}
export function getRegisteredCommercialIndustrialCatalog(): readonly ComIndCatalogEntry[] {
  return comIndAll;
}
export function getRegisteredCivicStyleCatalog(): readonly CivicCatalogEntry[] {
  return civicAll;
}

// ============================================================================
// LOOKUP FUNCTIONS (match original catalog modules identically)
// ============================================================================

const MIXED_REAL_WORLD_SHOPS: ReadonlySet<string> = new Set([
  'peranakan_shophouses',
  'amsterdam_canal_houses',
  'kyoto_machiya',
]);

const MIXED_RES_SHOPHOUSES: ReadonlySet<string> = new Set([
  't2_hoi_an_lantern',
  't2_singapore_deco',
  't2_penang_straits',
  't2_macau_arcade',
  't2_porto_ribeira',
  't2_bologna_portico',
  't2_zanzibar_baraza',
]);

const MIXED_WORLD_SHOPHOUSE_NAMES: ReadonlySet<string> = new Set([
  'parisCanalBistro', 'parisBookshop', 'parisSaintGermainCafe', 'parisBoulangerie', 'parisBrasserie',
  'tokyoAsakusaShopHouse', 'tokyoKichijojiBakery', 'tokyoMachiya', 'tokyoKonbini', 'tokyoRamenShop',
  'nycBodega', 'nycChinatownTenement', 'nycCornerPub', 'nycDiner',
  'hkTongLauShophouse', 'hkSheungWanArcadedTongLau', 'hkDaiPaiDong', 'hkChaChaanTeng',
  'venetianRialtoOsteria', 'venetianFondacoCottage',
  'nordicFikaCafe', 'nordicStockholmBakery',
  'medOsteriaCorner', 'medCatalanTownhouse',
  'decoMarqueeShop', 'decoStreamlineCafe',
  'glassAtriumCafe', 'glassLoftStudio',
  'solarBambooCafe', 'solarGreenhouseMarket',
  'londonVictorianPub', 'londonMayfairMews',
  'neoSeoulEuljiroShop', 'neoSeoulHongdaeCafe',
  'chiMaxwellMarket', 'chiWrigleyTavern',
  'dutchBrownCafe', 'dutchCheeseWeighHouse',
  'gulfSpiceSouk', 'gulfCoffeeMajlis',
  'latinTianguisMarket', 'latinCantina',
  'ottoArastaStalls', 'ottoKahvehaneTeaGarden',
]);

const MIXED_WORLD_BLOCK_NAMES: ReadonlySet<string> = new Set([
  'parisianMansard', 'parisCornerRotunda', 'parisPassageArcade', 'parisPlaceVosgesPavilion',
  'tokyoPencilTower', 'tokyoAkihabaraArcade', 'tokyoShibuyaDept', 'tokyoJiyugaokaTerrace',
  'nycTribecaCastIron', 'nycFlatironLoft', 'nycSohoCastIron', 'nycHarlemRenaissance',
  'hkMongKokNeonWalkup', 'hkChungkingMansions', 'hkWesternMarket', 'hkMongKokMall',
  'venetianPorticoBlock', 'venetianSanMarcoArcade', 'venetianCanalCourtyard',
  'nordicBryggenRow', 'nordicTrondheimWharf', 'nordicGothenburgLandshovding',
  'medNeoclassicArcade', 'medVenetianCanalHouse', 'medRomanInsula',
  'decoPylonGallery', 'decoCopperMansardLoft', 'decoChevronCourt',
  'glassGalleriaBlock', 'glassWaveFacadeBlock', 'glassCantileverLoft',
  'solarBotanicArcade', 'solarHangingGardenBlock', 'solarTerraceCommons',
  'londonRedBrickArcade', 'londonLeadenhallHall', 'londonSohoCornerHouse',
  'neoSeoulMyeongdongArcade', 'neoSeoulGangnamMediaBlock', 'neoSeoulMapoNeonTerrace',
  'chiRelianceStore', 'chiIronworkCornerStore', 'chiFultonFoodHall', 'chiCourtyardApartments',
  'dutchMarkthalArch', 'dutchBijenkorfStore', 'dutchSilodamStack',
  'gulfSouqWaqif', 'gulfGoldSouq', 'gulfWindTowerMall',
  'latinHavanaPortales', 'latinCondesaDecoFlats', 'latinGaleriaArcade',
  'ottoSpiceBazaarLHall', 'ottoPeraPassage', 'ottoGrandBazaarHall',
]);

const MIXED_WORLD_TOWER_NAMES: ReadonlySet<string> = new Set([
  'parisTourMajunga', 'parisTourTrinity', 'parisTourD2', 'parisTourAlto', 'parisTourCarpeDiem', 'parisTourSaintGobain',
  'tokyoAzabudaiTower', 'tokyoMidtownHibiya', 'tokyoMidtownYaesu', 'tokyoShibuyaScramble', 'tokyoKabukichoTower',
  'nycOneWorldwidePlaza', 'nycSpiralHudsonYards', 'nyc53W53', 'nycOne57', 'nycPreWarTower', 'nycArtDecoApt',
  'hkTimesSquare', 'hkTheArch', 'hkHarbourfrontLandmark', 'hkLippoCentre', 'hkPublicHousingTrident', 'hkTheCenter',
  'venetianLidoColonnadeTower', 'venetianAdriaticTower', 'venetianGrandCanalCrown',
  'nordicBarcodeRow', 'nordicMjostarnet', 'nordicNorraTornen', 'nordicLoisto',
  'medMediterraneanBelvedere', 'medMilaneseVelasca', 'medSolsticePalazzoTower',
  'decoRedBrickCitadel', 'decoStreamlineSlab', 'decoOctagonCrown',
  'glassStackedCubes', 'glassTwinSkybridge', 'glassSteppedCrystal',
  'solarVerticalForest', 'solarHangingArcology', 'solarCascadingOasis',
  'londonWalkieTalkieCurve', 'londonCheesegraterWedge', 'londonVictorianIronTower',
  'neoSeoulNeonArcology', 'neoSeoulCheonggyeSkybridge', 'neoSeoulHanRiverCrown',
  'chiAquaTower', 'chiMarinaCity', 'chiLakePointTower', 'chiMerchandiseMart',
  'dutchRedApple', 'dutchMontevideo', 'dutchZalmhaven', 'dutchAtriumEmporium',
  'gulfCayanTwist', 'gulfPrincess', 'gulfFutureTorus',
  'latinEdificioCopan', 'latinEdificioItalia', 'latinGlassDepartmentTower',
  'ottoPodiumBalconyTower', 'ottoSteppedTerraceResidence', 'ottoCanyonMall',
]);

export function fittingRealWorld(
  st: StructureType,
  area: number,
  era: number,
  district: VisualDistrict,
  theme: DistrictArchTheme
): RealWorldDesignRef[] {
  if (theme !== 'auto_era' || district === 'oldtown' || district === 'port') return [];
  const base =
    st === 'shophouse' || st === 'mixed_block'
      ? realWorldAll.filter((d) => d.id !== undefined && MIXED_REAL_WORLD_SHOPS.has(d.id))
      : (realWorldByStruct.get(st) ?? []);
  return base.filter(
    (d) => era >= d.minEra && era <= (d.maxEra ?? 5) && area >= (d.minArea ?? 1) && area <= (d.maxArea ?? Infinity)
  );
}

export function eligibleResidential(
  st: StructureType,
  era: number,
  d: VisualDistrict,
  theme: string
): ResidentialCatalogEntry[] {
  if (theme !== 'auto_era' || d === 'oldtown') return [];
  const base =
    st === 'shophouse' || st === 'mixed_block'
      ? residentialAll.filter((e) => MIXED_RES_SHOPHOUSES.has(e.id))
      : (residentialByStruct.get(st) ?? []);
  return base.filter((e) => era >= e.minEra && era <= (e.maxEra ?? 5));
}

const DISTRICT_FREE_GUARD = new Set<StructureType>(['freight_depot', 'granary']);

export function eligibleCommercialIndustrial(
  st: StructureType,
  era: number,
  d: VisualDistrict,
  theme: string
): ComIndCatalogEntry[] {
  if (d === 'oldtown' && !DISTRICT_FREE_GUARD.has(st)) return [];
  if (st === 'office_tower' && theme !== 'auto_era') return [];
  return (comIndByStruct.get(st) ?? []).filter((e) => era >= e.minEra);
}

export function fittingCivicStyles(
  st: StructureType,
  era: number,
  theme: DistrictArchTheme
): CivicCatalogEntry[] {
  if (theme !== 'auto_era' && !isNightlifeVenue(st)) return [];
  return (civicByStruct.get(st) ?? []).filter((e) => era >= e.minEra && era <= (e.maxEra ?? 5));
}

export function filterWorldEntriesForStruct(
  entries: readonly WorldStyleBuilderEntry[],
  st: StructureType
): WorldStyleBuilderEntry[] {
  if (st === 'shophouse') return entries.filter((e) => MIXED_WORLD_SHOPHOUSE_NAMES.has(e.name));
  if (st === 'mixed_block') return entries.filter((e) => MIXED_WORLD_BLOCK_NAMES.has(e.name));
  if (st === 'mixed_tower') return entries.filter((e) => MIXED_WORLD_TOWER_NAMES.has(e.name));
  return entries.filter((e) => e.st === st);
}

export function worldStylesFor(
  st: StructureType,
  area: number,
  era: number,
  d: VisualDistrict,
  theme: DistrictArchTheme
): WorldStyleBuilderEntry[] {
  if (theme !== 'auto_era' || st === 'stock_exchange' || era < 3 || d === 'oldtown') return [];
  const isHighRiseType = st === 'office_tower' || st === 'apartment' || st === 'emporium' || st === 'bank' || st === 'mixed_tower';
  if (area > 4 && !isHighRiseType) return [];
  if (st === 'shophouse' || st === 'mixed_block' || st === 'mixed_tower') {
    return filterWorldEntriesForStruct(worldStylesAll, st);
  }
  return worldByStruct.get(st) ?? [];
}

const GENERIC_THEME_SLOTS: Partial<
  Record<
    StructureType,
    { short: [readonly StructureType[], readonly number[]]; tall?: [readonly StructureType[], readonly number[]] }
  >
> = {
  house: { short: [['house', 'townhouse', 'villa'], [1]] },
  market: { short: [['market', 'tavern', 'house'], [1, 2]] },
  tavern: { short: [['tavern', 'market', 'house'], [1, 2]] },
  townhouse: { short: [['townhouse', 'villa', 'house', 'apartment'], [1, 2]] },
  villa: { short: [['villa', 'townhouse', 'house', 'apartment'], [1, 2]] },
  bank: { short: [['bank', 'emporium', 'office_tower'], [2, 3]] },
  emporium: { short: [['emporium', 'bank', 'market', 'apartment'], [2]], tall: [['emporium', 'bank', 'office_tower'], [3]] },
  apartment: { short: [['apartment', 'townhouse', 'villa', 'emporium'], [2]], tall: [['apartment', 'office_tower'], [3]] },
  office_tower: { short: [['office_tower', 'apartment', 'bank', 'emporium'], [3]] },
  stock_exchange: { short: [['office_tower', 'bank', 'apartment', 'emporium'], [3]] },
  shophouse: { short: [['market', 'tavern', 'townhouse', 'house'], [1]] },
  mixed_block: { short: [['apartment', 'emporium', 'market', 'tavern', 'townhouse'], [2]] },
  mixed_tower: { short: [['apartment', 'emporium', 'office_tower'], [3]] },
};

// Optional override hook installed by `worldStyles.ts` when loaded so legacy themes use exact hand-tuned pools.
type ThemeSelectorFn = (
  theme: DistrictArchTheme,
  st: StructureType,
  tx: number,
  ty: number,
  level: number,
  area: number,
  customRoll?: number
) => WorldStyleBuilderEntry | null;

let legacyThemeSelector: ThemeSelectorFn | null = null;
export function setWorldThemeSelector(fn: ThemeSelectorFn): void {
  legacyThemeSelector = fn;
}

function selectRegisteredThemeEntry(
  theme: DistrictArchTheme,
  st: StructureType,
  tx: number,
  ty: number,
  level: number,
  area: number,
  customRoll?: number
): WorldStyleBuilderEntry | null {
  if (legacyThemeSelector) {
    const picked = legacyThemeSelector(theme, st, tx, ty, level, area, customRoll);
    if (picked) return picked;
  }
  const slot = GENERIC_THEME_SLOTS[st];
  if (!slot) return null;
  const tall = level >= 3 || area >= 4;
  const key = `${theme}|${st}|${tall ? 1 : 0}`;
  let names = genericThemeCache.get(key);
  if (!names) {
    const [types, densities] = tall && slot.tall ? slot.tall : slot.short;
    const pool = worldByTheme.get(theme) ?? [];
    names = pool
      .filter((e) => types.includes(e.st) && densities.includes(e.density))
      .map((e) => e.name);
    genericThemeCache.set(key, names);
  }
  if (!names.length) return null;
  const pickFromNames = (list: readonly string[]): WorldStyleBuilderEntry => {
    const idx =
      customRoll !== undefined
        ? Math.min(list.length - 1, Math.max(0, Math.floor(customRoll * list.length)))
        : stratifiedIndex(tx, ty, list.length, 463 + theme.length * 7 + st.length * 13);
    return worldEntryByName.get(list[idx])!;
  };
  if (customRoll !== undefined) return pickFromNames(names);
  const family = names.filter((n) => worldEntryByName.get(n)?.silhouette !== undefined);
  if (family.length < 2) return pickFromNames(names);
  const rest = names.filter((n) => worldEntryByName.get(n)?.silhouette === undefined);
  if (rest.length < 4) return pickFromNames(names);
  if (area > 1) return pickFromNames(rest);
  const themeSalt = silhouetteSaltFor(theme);
  const cell = silhouetteSlotCell(tx, ty, themeSalt);
  if (!cell) return pickFromNames(rest);
  return worldEntryByName.get(family[silhouetteIndex(cell[0], cell[1], family.length, themeSalt + 29)])!;
}

export function pickExplicitWorldStyleVariant(st: StructureType, lot: Lot): LotBuilder | null {
  if (!WORLD_STYLE_THEMES_STATIC.has(lot.theme)) return null;
  const r463 = lot.r(463);
  const customRng = Math.abs(r463 - hash01(lot.tx, lot.ty, 463)) > 1e-9;
  const entry = selectRegisteredThemeEntry(
    lot.theme,
    st,
    ...latticeXY(lot),
    lot.level,
    lot.w * lot.h,
    customRng ? r463 : undefined
  );
  return entry ? entry.fn : null;
}

export function describeExplicitWorldStyleBuilding(
  st: StructureType,
  tx: number,
  ty: number,
  w: number,
  h: number,
  level: number,
  theme: DistrictArchTheme,
  seed = 0
): { label: string; city: string; skyscraper: boolean } | null {
  if (!WORLD_STYLE_THEMES_STATIC.has(theme)) return null;
  const [lx, ly] = seededXY(tx, ty, 0, w, h);
  const entry = selectRegisteredThemeEntry(
    theme,
    st,
    lx,
    ly,
    level,
    w * h,
    seed ? seededR(tx, ty, seed)(463) : undefined
  );
  return entry ? { label: entry.label, city: entry.city, skyscraper: entry.skyscraper } : null;
}
