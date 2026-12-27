import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { setPostAiIncrementalEnabled } from '../sim/citySystems.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

function runTicks(world: WorldState, ticks: number, incremental: boolean): string {
  setPostAiIncrementalEnabled(incremental);
  try {
    for (let i = 0; i < ticks; i++) world.stepWorldTick();
    return world.serialize();
  } finally {
    setPostAiIncrementalEnabled(true);
  }
}

describe('Post-AI incremental evaluateCitySystems equivalence', () => {
  it('matches forced-full Pass 2 bit-for-bit on the showcase metropolis across 15 ticks', () => {
    const a = cachedWorldFromKey('post-ai-eq:showcase', () => createShowcaseMetropolis());
    const b = cachedWorldFromKey('post-ai-eq:showcase', () => createShowcaseMetropolis());
    const jsonA = runTicks(a, 15, true);
    const jsonB = runTicks(b, 15, false);
    expect(jsonA).toBe(jsonB);
  });

  it('matches forced-full Pass 2 bit-for-bit on living_pantheon across 20 ticks', () => {
    const a = cachedWorldFromKey('post-ai-eq:lp:2026', () => new WorldState('living_pantheon', 2026));
    const b = cachedWorldFromKey('post-ai-eq:lp:2026', () => new WorldState('living_pantheon', 2026));
    const jsonA = runTicks(a, 20, true);
    const jsonB = runTicks(b, 20, false);
    expect(jsonA).toBe(jsonB);
  });
});
