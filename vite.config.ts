/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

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
  },
  optimizeDeps: {
    exclude: ['input-switch-polyfill'],
  },
  test: {
    // Gives each worker's event loop a turn between tests, so vitest's 60 s worker RPC timeout cannot fire
    // during long runs of synchronous tests. See src/test/vitestSetup.ts.
    setupFiles: ['src/test/vitestSetup.ts'],
  },
});
