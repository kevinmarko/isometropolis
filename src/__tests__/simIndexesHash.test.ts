/**
 * The elements index and the trusted census age (see simIndexes.test.ts) must not change what the simulation does:
 * the showcase city, stepped with both opt-ins on, serialises to the same bytes as with both off.
 *
 * Also audits the index on the way: no tile that needs an elements step may be unflagged at the start of a tick, except
 * the blessing an amphitheater lays on its neighbours (civAi.ts writes `blessedTimer` there without telling the index;
 * the periodic full walk covers it, and the hash still matches). Once civAi calls `noteElementsTile` there, the audit
 * can be made strict.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  elementsIndexStats,
  findUnregisteredElementsTiles,
  setElementsIndexEnabled,
} from '../sim/elements.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { CENSUS_MAX_AGE_S, TRUSTED_CENSUS_MAX_AGE_S, setRealtimeCensusMaxAge, structureCensusStats } from '../sim/structureCensus.ts';
import { MAP_SIZE } from '../types.ts';

const TICKS = 10;
const FRAMES = 24;

function fnv(str: string, seed = 0x811c9dc5): number {
  let h = seed;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

afterEach(() => {
  setElementsIndexEnabled(false);
  setRealtimeCensusMaxAge(CENSUS_MAX_AGE_S);
});

function run(optIn: boolean): { hash: string; walks: number; missed: Array<{ blessed: boolean; nearAmphitheater: boolean }> } {
  setElementsIndexEnabled(optIn);
  setRealtimeCensusMaxAge(optIn ? TRUSTED_CENSUS_MAX_AGE_S : CENSUS_MAX_AGE_S);
  const world = createShowcaseMetropolis();
  const walks0 = structureCensusStats.walks;
  const missed: Array<{ blessed: boolean; nearAmphitheater: boolean }> = [];
  for (let i = 0; i < TICKS; i++) {
    if (optIn) {
      for (const idx of findUnregisteredElementsTiles(world)) {
        const x = idx % MAP_SIZE;
        const y = Math.floor(idx / MAP_SIZE);
        let near = false;
        for (let dy = -3; dy <= 3 && !near; dy++) {
          for (let dx = -3; dx <= 3 && !near; dx++) {
            near = world.tiles[y + dy]?.[x + dx]?.structure === 'amphitheater';
          }
        }
        missed.push({ blessed: world.tiles[y][x].blessedTimer > 0, nearAmphitheater: near });
      }
    }
    for (let f = 0; f < FRAMES; f++) world.stepRealtime(1 / 60, 1 / 60);
    world.stepWorldTick();
  }
  let h = fnv(world.serialize());
  for (const row of world.tiles) h = fnv(JSON.stringify(row), h);
  h = fnv(JSON.stringify(world.units), h);
  h = fnv(JSON.stringify(world.civs), h);
  return { hash: h.toString(16), walks: structureCensusStats.walks - walks0, missed };
}

describe('showcase city, optimisations on vs off', () => {
  it('ends in the same state, with far fewer census walks and a mostly list-driven elements tick', () => {
    const base = run(false);
    const listTicksBefore = elementsIndexStats.listTicks;
    const opt = run(true);
    expect(opt.hash).toBe(base.hash);
    expect(elementsIndexStats.listTicks - listTicksBefore).toBeGreaterThan(0);
    expect(opt.walks).toBeLessThan(base.walks * 0.75);
    // civAi's two unsignalled writers now call noteElementsTile, so no tile that needs a step may be unflagged.
    expect(opt.missed).toEqual([]);
  }, 60_000);
});
