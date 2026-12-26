import { defineConfig } from 'vite';

/** Assign stable Rollup chunk names so heavy dependencies and catalogs cache independently. */
export function resolveManualChunk(id: string): string | undefined {
  const norm = id.replace(/\\/g, '/');
  if (norm.includes('/node_modules/three/')) return 'vendor-three';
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
  optimizeDeps: {
    exclude: ['input-switch-polyfill'],
  },
});
