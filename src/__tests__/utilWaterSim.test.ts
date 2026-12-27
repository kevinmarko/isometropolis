/**
 * Utilities overhaul, workstream B: in a whole-world sim the AI civs build the new water / sewage structures and
 * the untreated-sewage penalty does not wreck their health (balance guard for docs §6).
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';

describe('AI water & sewage in a 300-tick world sim', () => {
  it('builds wells / pumps / towers and outfalls / sewage plants; health stays healthy', async () => {
    const w = new WorldState('living_pantheon', 2026);
    for (let i = 0; i < 300; i++) {
      await yieldToEventLoop();
      w.stepWorldTick();
    }
    const kinds = new Set<string>();
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.ownerCivId !== null && /^(water_(well|pump|tower)|sewage_(outfall|plant))$/.test(t.structure)) {
          kinds.add(t.structure);
        }
      }
    }
    expect(kinds.size, [...kinds].join(',')).toBeGreaterThanOrEqual(2);
    expect([...kinds].some((k) => k.startsWith('sewage_'))).toBe(true);
    let checkedAiCivs = 0;
    for (const c of w.civs) {
      if (c.isAlive && c.autoBuild && c.era >= 2) {
        checkedAiCivs++;
        expect(c.health, `civ ${c.id}`).toBeGreaterThanOrEqual(60);
      }
    }
    expect(checkedAiCivs).toBeGreaterThanOrEqual(1);
  }, 240_000);
});
