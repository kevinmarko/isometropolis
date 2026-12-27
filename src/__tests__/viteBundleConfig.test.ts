import { describe, expect, it } from 'vitest';
import { resolveManualChunk } from '../../vite.config.ts';

const POSIX_ROOT = '/workspace/isometropolis';
const WIN_ROOT = 'C:\\workspace\\isometropolis';

function toPosix(relPath: string): string {
  return `${POSIX_ROOT}/${relPath}`;
}

function toWindows(relPath: string): string {
  return `${WIN_ROOT}\\${relPath.replace(/\//g, '\\')}`;
}

describe('resolveManualChunk', () => {
  it.each([
    ['node_modules/three/build/three.module.js', 'vendor-three'],
    ['src/render3d/buildings/catalog/civicStyleCatalog.ts', 'catalog-civic'],
    ['src/render3d/renderer3d.ts', 'engine-core'],
    ['src/sim/engine.ts', 'engine-core'],
    ['src/ui/hud.ts', undefined],
    ['src/main.ts', undefined],
    ['src/app/stampSessions.ts', undefined],
    ['node_modules/popover/index.js', undefined],
  ] as const)('maps %s to %s on POSIX and Windows paths', (relPath, expected) => {
    expect(resolveManualChunk(toPosix(relPath))).toBe(expected);
    expect(resolveManualChunk(toWindows(relPath))).toBe(expected);
  });
});
