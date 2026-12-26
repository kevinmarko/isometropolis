import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { isLotLit, tileSig } from '../render3d/renderer3d.ts';
import { isAbandonedLook } from '../sim/vacancy.ts';
import type { Tile } from '../types.ts';
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import buildings3dSrc from '../render3d/buildings3d.ts?raw';
// @ts-ignore vite ?raw imports
import civicExpansionSrc from '../render3d/buildings/civicExpansion.ts?raw';
// @ts-ignore vite ?raw imports
import lampPoolsSrc from '../render3d/core/lampPools.ts?raw';
// @ts-ignore vite ?raw imports
import chunkSignaturesSrc from '../render3d/core/chunkSignatures.ts?raw';
// @ts-ignore vite ?raw imports
import pedestriansSrc from '../render3d/dynamic/pedestrians.ts?raw';

function shop(): Tile {
  const w = new WorldState();
  const t = w.tiles[60][60];
  t.structure = 'market';
  t.buildProgress = 100;
  t.missingUtility = 'none';
  t.plagueTimer = 0;
  t.powered = true;
  t.vacantSince = undefined;
  return t;
}

const SOURCES: Record<string, string> = {
  'buildings3d.ts': buildings3dSrc as string,
  'civicExpansion.ts': civicExpansionSrc as string,
  'lampPools.ts': lampPoolsSrc as string,
  'pedestrians.ts': pedestriansSrc as string,
};

describe('boarded-up look for vacant buildings', () => {
  it('tileSig differs when vacantSince is set, and returns when it is cleared', () => {
    const t = shop();
    const open = tileSig(t);
    t.vacantSince = 100;
    expect(tileSig(t)).not.toBe(open);
    t.vacantSince = 0; // a stamp from tick zero is still vacant
    expect(tileSig(t)).not.toBe(open);
    t.vacantSince = undefined;
    expect(tileSig(t)).toBe(open);
  });

  it('tileSig does not change when only blightLevel drifts', () => {
    const t = shop();
    const base = tileSig(t);
    for (const b of [0, 3, 17, 42, 80, 100]) {
      t.blightLevel = b;
      expect(tileSig(t)).toBe(base);
    }
    t.vacantSince = 5;
    const vacant = tileSig(t);
    t.blightLevel = 63;
    expect(tileSig(t)).toBe(vacant);
  });

  it('isLotLit is false for a vacant building', () => {
    const t = shop();
    expect(isLotLit(t)).toBe(true);
    t.vacantSince = 7;
    expect(isLotLit(t)).toBe(false);
  });

  it('behaviour for the old conditions is unchanged', () => {
    const t = shop();
    expect(isAbandonedLook(t)).toBe(false);
    t.missingUtility = 'road';
    expect(isAbandonedLook(t)).toBe(true);
    expect(isLotLit(t)).toBe(false);
    t.missingUtility = 'job';
    expect(isAbandonedLook(t)).toBe(true);
    expect(isLotLit(t)).toBe(false);
    t.missingUtility = 'none';
    t.plagueTimer = 4;
    expect(isAbandonedLook(t)).toBe(true);
    expect(isLotLit(t)).toBe(false);
    // missing power alone is dark but not abandoned
    t.plagueTimer = 0;
    t.missingUtility = 'power';
    expect(isAbandonedLook(t)).toBe(false);
    expect(isLotLit(t)).toBe(false);
  });

  it('every call site uses isAbandonedLook and the old inline condition is gone', () => {
    for (const [file, src] of Object.entries(SOURCES)) {
      expect(src, file).toContain('isAbandonedLook');
      expect(src, file).not.toMatch(/missingUtility === 'road'\s*\|\|\s*\w+\.missingUtility === 'job'/);
      expect(src, file).not.toMatch(/missingUtility === 'job'\s*\|\|\s*\w+\.plagueTimer > 0/);
      expect(src, file).not.toMatch(/missingUtility !== 'job'/);
    }
    // raw blightLevel drifts every tick and must never feed tileSig (comments may name it)
    const sigBody = (chunkSignaturesSrc as string).slice((chunkSignaturesSrc as string).indexOf('export function tileSig'));
    const sigFn = sigBody.slice(0, sigBody.indexOf('\n}\n'));
    expect(sigFn.replace(/\/\/.*$/gm, '')).not.toMatch(/blightLevel/);
  });
});
