/**
 * On-demand dynamic importer for extended building catalogs and world architectural themes.
 *
 * Splits ~6.8 MB of catalog geometry out of `engine-core` into independent Rollup chunks loaded
 * only when a city's districts, era, or Architecture Catalog UI need them.
 */
import type { DistrictArchTheme } from '../../types.ts';

export type CatalogPackId =
  | 'world-nyc'
  | 'world-paris'
  | 'world-tokyo'
  | 'world-nordic'
  | 'world-classic'
  | 'world-modern'
  | 'world-heritage'
  | 'catalog-realworld'
  | 'catalog-residential'
  | 'catalog-commercial'
  | 'catalog-civic';

export const ALL_CATALOG_PACK_IDS: readonly CatalogPackId[] = [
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

const THEME_TO_PACK: Partial<Record<DistrictArchTheme, CatalogPackId>> = {
  nyc_brownstone: 'world-nyc',
  parisian_haussmann: 'world-paris',
  tokyo_modern: 'world-tokyo',
  nordic_timber: 'world-nordic',
  london_victorian: 'world-classic',
  venetian_waterfront: 'world-classic',
  classical_mediterranean: 'world-classic',
  brick_art_deco: 'world-classic',
  chicago_prairie: 'world-classic',
  dutch_canal: 'world-classic',
  glass_metropolis: 'world-modern',
  living_pantheon: 'world-modern',
  neo_seoul_cyberpunk: 'world-modern',
  hong_kong_kowloon: 'world-modern',
  gulf_arabesque: 'world-modern',
  latin_colonial: 'world-heritage',
  ottoman_bosphorus: 'world-heritage',
};

const LOADERS: Record<CatalogPackId, () => Promise<unknown>> = {
  'world-nyc': () => import('./worldPacks/nycPack.ts'),
  'world-paris': () => import('./worldPacks/parisPack.ts'),
  'world-tokyo': () => import('./worldPacks/tokyoPack.ts'),
  'world-nordic': () => import('./worldPacks/nordicPack.ts'),
  'world-classic': () => import('./worldPacks/classicPack.ts'),
  'world-modern': () => import('./worldPacks/modernPack.ts'),
  'world-heritage': () => import('./worldPacks/heritagePack.ts'),
  'catalog-realworld': () => import('./realWorld/index.ts'),
  'catalog-residential': () => import('./residentialExpansion.ts'),
  'catalog-commercial': () => import('./commercialIndustrialVariants.ts'),
  'catalog-civic': () => import('./civicStyleCatalog.ts'),
};

const loadedPacks = new Set<CatalogPackId>();
const inFlightPacks = new Map<CatalogPackId, Promise<void>>();
const packLoadedListeners = new Set<(packIds: readonly CatalogPackId[]) => void>();

export function packsForTheme(theme: DistrictArchTheme | undefined): CatalogPackId[] {
  if (!theme || theme === 'auto_era') return [];
  const p = THEME_TO_PACK[theme];
  return p ? [p] : [];
}

/**
 * Returns the catalog packs needed by a world's painted districts and highest civ era.
 * Explicit district themes always load immediately; Age II+ unlocks the 4 core catalogs;
 * Age III+ adds the 4 flagship world packs for street-level architectural mix while leaving
 * regional theme packs deferred until a district uses them.
 */
export function packsForWorld(
  districts: ReadonlyArray<{ archTheme?: DistrictArchTheme }>,
  maxEra: number
): CatalogPackId[] {
  const out = new Set<CatalogPackId>();
  for (let i = 0; i < districts.length; i++) {
    const theme = districts[i].archTheme;
    const p = theme ? THEME_TO_PACK[theme] : undefined;
    if (p) out.add(p);
  }
  if (maxEra >= 2) {
    out.add('catalog-realworld');
    out.add('catalog-residential');
    out.add('catalog-commercial');
    out.add('catalog-civic');
  }
  if (maxEra >= 3) {
    out.add('world-nyc');
    out.add('world-paris');
    out.add('world-tokyo');
    out.add('world-nordic');
  }
  return Array.from(out);
}

export function getLoadedPackIds(): CatalogPackId[] {
  return Array.from(loadedPacks);
}

export function getPendingCatalogLoadCount(): number {
  return inFlightPacks.size;
}

export function onCatalogPackLoaded(cb: (packIds: readonly CatalogPackId[]) => void): () => void {
  packLoadedListeners.add(cb);
  return () => packLoadedListeners.delete(cb);
}

export function requestCatalogPacks(packs: Iterable<CatalogPackId>): Promise<void> {
  const toWait: Promise<void>[] = [];
  const newlyLoaded: CatalogPackId[] = [];
  for (const id of packs) {
    if (loadedPacks.has(id)) continue;
    const existing = inFlightPacks.get(id);
    if (existing) {
      toWait.push(existing);
      continue;
    }
    const loader = LOADERS[id];
    if (!loader) continue;
    const p = loader()
      .then(() => {
        loadedPacks.add(id);
        newlyLoaded.push(id);
      })
      .finally(() => {
        inFlightPacks.delete(id);
      });
    inFlightPacks.set(id, p);
    toWait.push(p);
  }
  if (toWait.length === 0) return Promise.resolve();
  return Promise.all(toWait).then(() => {
    if (newlyLoaded.length > 0) {
      for (const cb of packLoadedListeners) cb(newlyLoaded);
    }
  });
}

let lastWorldPackSig = '';
export function ensurePacksForWorld(
  districts: ReadonlyArray<{ archTheme?: DistrictArchTheme }>,
  maxEra: number
): void {
  let sig = `${maxEra}|`;
  for (let i = 0; i < districts.length; i++) {
    const t = districts[i].archTheme;
    if (t && t !== 'auto_era') sig += t + ',';
  }
  if (sig === lastWorldPackSig) return;
  lastWorldPackSig = sig;
  const packs = packsForWorld(districts, maxEra);
  if (packs.length > 0) {
    void requestCatalogPacks(packs);
  }
}

export function preloadAllCatalogPacks(): Promise<void> {
  return requestCatalogPacks(ALL_CATALOG_PACK_IDS);
}
