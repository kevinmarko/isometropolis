import { defineConfig } from 'vite';

/** Assign stable Rollup chunk names so heavy dependencies and catalogs cache independently. */
export function resolveManualChunk(id: string): string | undefined {
  const norm = id.replace(/\\/g, '/');
  if (norm.includes('/node_modules/three/')) return 'vendor-three';

  // Keep tiny shared helpers used by engine-core inside engine-core (prevents mixed-import warnings).
  if (
    norm.includes('/src/render3d/buildings/world/shared.ts') ||
    norm.includes('/src/render3d/buildings/world/dressing.ts') ||
    norm.includes('/src/render3d/buildings/world/signature.ts') ||
    norm.includes('/src/render3d/buildings/catalog/mottleWindows.ts') ||
    norm.includes('/src/render3d/buildings/catalog/civicTrim.ts') ||
    norm.includes('/src/render3d/buildings/realWorld/wallDressing.ts') ||
    norm.includes('/src/render3d/buildings/prideCore.ts') ||
    norm.includes('/src/render3d/buildings/catalogRegistry.ts') ||
    norm.includes('/src/render3d/buildings/catalogLoader.ts')
  ) {
    return 'engine-core';
  }

  // Lazy-loaded world architectural theme packs
  if (norm.includes('/src/render3d/buildings/worldSkyscrapers.ts')) return 'catalog-world-skyscrapers';
  if (
    norm.includes('/src/render3d/buildings/worldPacks/nycPack.ts') ||
    norm.includes('/src/render3d/buildings/world/nycBuildings')
  ) {
    return 'catalog-world-nyc';
  }
  if (
    norm.includes('/src/render3d/buildings/worldPacks/parisPack.ts') ||
    norm.includes('/src/render3d/buildings/world/parisBuildings')
  ) {
    return 'catalog-world-paris';
  }
  if (
    norm.includes('/src/render3d/buildings/worldPacks/tokyoPack.ts') ||
    norm.includes('/src/render3d/buildings/world/tokyoBuildings')
  ) {
    return 'catalog-world-tokyo';
  }
  if (
    norm.includes('/src/render3d/buildings/worldPacks/nordicPack.ts') ||
    norm.includes('/src/render3d/buildings/world/nordicBuildings')
  ) {
    return 'catalog-world-nordic';
  }
  if (
    norm.includes('/src/render3d/buildings/worldPacks/classicPack.ts') ||
    norm.includes('/src/render3d/buildings/world/londonVictorianBuildings') ||
    norm.includes('/src/render3d/buildings/world/venetianWaterfrontBuildings') ||
    norm.includes('/src/render3d/buildings/world/mediterraneanBuildings') ||
    norm.includes('/src/render3d/buildings/world/artDecoBuildings') ||
    norm.includes('/src/render3d/buildings/world/chicagoBuildings') ||
    norm.includes('/src/render3d/buildings/world/dutchBuildings')
  ) {
    return 'catalog-world-classic';
  }
  if (
    norm.includes('/src/render3d/buildings/worldPacks/modernPack.ts') ||
    norm.includes('/src/render3d/buildings/world/glassMetropolisBuildings') ||
    norm.includes('/src/render3d/buildings/world/solarpunkBuildings') ||
    norm.includes('/src/render3d/buildings/world/neoSeoulBuildings') ||
    norm.includes('/src/render3d/buildings/world/hongKongBuildings') ||
    norm.includes('/src/render3d/buildings/world/gulfBuildings')
  ) {
    return 'catalog-world-modern';
  }
  if (
    norm.includes('/src/render3d/buildings/worldPacks/heritagePack.ts') ||
    norm.includes('/src/render3d/buildings/world/latinColonialBuildings') ||
    norm.includes('/src/render3d/buildings/world/ottomanBuildings')
  ) {
    return 'catalog-world-heritage';
  }

  // Lazy-loaded extended building catalogs (~4.2 MB + realWorld ~868 KB)
  if (norm.includes('/src/render3d/buildings/realWorld/')) return 'catalog-realworld';
  if (
    norm.includes('/src/render3d/buildings/residentialExpansion') ||
    /\/src\/render3d\/buildings\/catalog\/(res|homes)/.test(norm)
  ) {
    return 'catalog-residential';
  }
  if (
    norm.includes('/src/render3d/buildings/commercialIndustrialVariants') ||
    norm.includes('/src/render3d/buildings/commercialExpansion') ||
    norm.includes('/src/render3d/buildings/industrialExpansion') ||
    /\/src\/render3d\/buildings\/catalog\/(com|ind)/.test(norm)
  ) {
    return 'catalog-commercial';
  }
  if (
    norm.includes('/src/render3d/buildings/civicStyleCatalog') ||
    /\/src\/render3d\/buildings\/catalog\/(civic|nightVenues2|prideVenues)/.test(norm)
  ) {
    return 'catalog-civic';
  }

  if (norm.includes('/src/render3d/') || norm.includes('/src/sim/')) return 'engine-core';
  return undefined;
}

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5189,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 5189,
  },
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks: resolveManualChunk,
      },
    },
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['input-switch-polyfill'],
  },
});
