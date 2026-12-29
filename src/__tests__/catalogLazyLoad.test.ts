import { describe, expect, it } from 'vitest';
import {
  ALL_CATALOG_PACK_IDS,
  getLoadedPackIds,
  onCatalogPackLoaded,
  packsForTheme,
  packsForWorld,
  preloadAllCatalogPacks,
  requestCatalogPacks,
} from '../render3d/buildings/catalogLoader.ts';
import {
  CANONICAL_PACK_ORDER,
  getCatalogRegistryVersion,
  onCatalogRegistryChanged,
  orderedPackValues,
} from '../render3d/buildings/catalogRegistry.ts';
import { resolveManualChunk } from '../../vite.config.ts';

describe('lazy-loaded building catalogs', () => {
  it('maps district themes and world eras to the expected catalog packs', () => {
    expect(packsForTheme(undefined)).toEqual([]);
    expect(packsForTheme('auto_era')).toEqual([]);
    expect(packsForTheme('nyc_brownstone')).toEqual(['world-nyc']);
    expect(packsForTheme('parisian_haussmann')).toEqual(['world-paris']);
    expect(packsForTheme('tokyo_modern')).toEqual(['world-tokyo']);
    expect(packsForTheme('nordic_timber')).toEqual(['world-nordic']);
    expect(packsForTheme('london_victorian')).toEqual(['world-classic']);
    expect(packsForTheme('glass_metropolis')).toEqual(['world-modern']);
    expect(packsForTheme('ottoman_bosphorus')).toEqual(['world-heritage']);

    // Era 1 with no themed districts needs no lazy packs at startup.
    expect(packsForWorld([], 1)).toEqual([]);

    // Era 2 unlocks the 4 core catalogs plus any explicit district themes.
    const era2 = packsForWorld([{ archTheme: 'ottoman_bosphorus' }], 2);
    expect(era2).toContain('world-heritage');
    expect(era2).toContain('catalog-realworld');
    expect(era2).toContain('catalog-residential');
    expect(era2).toContain('catalog-commercial');
    expect(era2).toContain('catalog-civic');
    expect(era2).not.toContain('world-nyc');

    // Era 3 adds the 4 flagship world packs for street-level variety.
    const era3 = packsForWorld([], 3);
    expect(era3).toContain('world-nyc');
    expect(era3).toContain('world-paris');
    expect(era3).toContain('world-tokyo');
    expect(era3).toContain('world-nordic');
    expect(era3).not.toContain('world-heritage');
  });

  it('keeps heavy building catalogs out of engine-core in resolveManualChunk', () => {
    expect(resolveManualChunk('/repo/src/render3d/buildings/worldPacks/nycPack.ts')).toBe('catalog-world-nyc');
    expect(resolveManualChunk('/repo/src/render3d/buildings/world/nycBuildings.ts')).toBe('catalog-world-nyc');
    expect(resolveManualChunk('/repo/src/render3d/buildings/worldPacks/parisPack.ts')).toBe('catalog-world-paris');
    expect(resolveManualChunk('/repo/src/render3d/buildings/worldPacks/tokyoPack.ts')).toBe('catalog-world-tokyo');
    expect(resolveManualChunk('/repo/src/render3d/buildings/worldPacks/nordicPack.ts')).toBe('catalog-world-nordic');
    expect(resolveManualChunk('/repo/src/render3d/buildings/worldPacks/classicPack.ts')).toBe('catalog-world-classic');
    expect(resolveManualChunk('/repo/src/render3d/buildings/worldPacks/modernPack.ts')).toBe('catalog-world-modern');
    expect(resolveManualChunk('/repo/src/render3d/buildings/worldPacks/heritagePack.ts')).toBe('catalog-world-heritage');
    expect(resolveManualChunk('/repo/src/render3d/buildings/worldSkyscrapers.ts')).toBe('catalog-world-skyscrapers');
    expect(resolveManualChunk('/repo/src/render3d/buildings/realWorld/index.ts')).toBe('catalog-realworld');
    expect(resolveManualChunk('/repo/src/render3d/buildings/residentialExpansion.ts')).toBe('catalog-residential');
    expect(resolveManualChunk('/repo/src/render3d/buildings/catalog/resLow1.ts')).toBe('catalog-residential');
    expect(resolveManualChunk('/repo/src/render3d/buildings/commercialIndustrialVariants.ts')).toBe('catalog-commercial');
    expect(resolveManualChunk('/repo/src/render3d/buildings/catalog/comMid1.ts')).toBe('catalog-commercial');
    expect(resolveManualChunk('/repo/src/render3d/buildings/civicStyleCatalog.ts')).toBe('catalog-civic');
    expect(resolveManualChunk('/repo/src/render3d/buildings/catalog/prideVenues.ts')).toBe('catalog-civic');

    // Tiny shared modules stay inside engine-core to prevent mixed-import warnings.
    expect(resolveManualChunk('/repo/src/render3d/buildings/catalogRegistry.ts')).toBe('engine-core');
    expect(resolveManualChunk('/repo/src/render3d/buildings/catalogLoader.ts')).toBe('engine-core');
    expect(resolveManualChunk('/repo/src/render3d/buildings/prideCore.ts')).toBe('engine-core');
    expect(resolveManualChunk('/repo/src/render3d/buildings/world/shared.ts')).toBe('engine-core');
    expect(resolveManualChunk('/repo/src/render3d/buildings/world/dressing.ts')).toBe('engine-core');
    expect(resolveManualChunk('/repo/src/render3d/buildings/catalog/mottleWindows.ts')).toBe('engine-core');
  });

  it('loads packs on demand and notifies listeners + bumps registry version', async () => {
    const loadedEvents: string[][] = [];
    const unsubPack = onCatalogPackLoaded((packs) => loadedEvents.push([...packs]));
    let registryBumps = 0;
    const unsubReg = onCatalogRegistryChanged(() => {
      registryBumps++;
    });
    const vBefore = getCatalogRegistryVersion();

    try {
      await requestCatalogPacks(['world-heritage']);
      expect(getLoadedPackIds()).toContain('world-heritage');
      expect(getCatalogRegistryVersion()).toBeGreaterThan(vBefore);
      expect(registryBumps).toBeGreaterThan(0);
      expect(loadedEvents.some((e) => e.includes('world-heritage'))).toBe(true);

      const vAfterHeritage = getCatalogRegistryVersion();
      await requestCatalogPacks(['world-heritage']);
      expect(getCatalogRegistryVersion()).toBe(vAfterHeritage);

      await preloadAllCatalogPacks();
      const loaded = new Set(getLoadedPackIds());
      for (const id of ALL_CATALOG_PACK_IDS) {
        expect(loaded.has(id)).toBe(true);
      }
    } finally {
      unsubPack();
      unsubReg();
    }
  });

  it('orders registered catalog packs canonically regardless of insertion order', () => {
    expect(CANONICAL_PACK_ORDER).toEqual([...ALL_CATALOG_PACK_IDS]);
    const m1 = new Map<string, string>([
      ['world-nordic', 'nordic'],
      ['__zeta', 'zeta'],
      ['world-paris', 'paris'],
      ['__alpha', 'alpha'],
      ['world-nyc', 'nyc'],
    ]);
    const m2 = new Map<string, string>([
      ['__alpha', 'alpha'],
      ['world-nyc', 'nyc'],
      ['world-paris', 'paris'],
      ['__zeta', 'zeta'],
      ['world-nordic', 'nordic'],
    ]);
    expect(orderedPackValues(m1)).toEqual(['nyc', 'paris', 'nordic', 'alpha', 'zeta']);
    expect(orderedPackValues(m2)).toEqual(['nyc', 'paris', 'nordic', 'alpha', 'zeta']);
  });
});
