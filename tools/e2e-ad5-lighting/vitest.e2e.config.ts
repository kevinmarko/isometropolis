import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from '../../vite.config.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MAX_WORKERS = Math.max(1, Math.min(4, availableParallelism()));

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      root: ROOT,
      environment: 'node',
      maxWorkers: MAX_WORKERS,
      testTimeout: 60_000,
      setupFiles: ['src/test/vitestSetup.ts'],
      include: ['tools/e2e-ad5-lighting/**/*.suite.ts'],
    },
  })
);
