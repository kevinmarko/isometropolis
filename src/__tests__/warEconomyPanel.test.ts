import { describe, expect, it } from 'vitest';
import type { WarEconomyState } from '../types.ts';
import { renderCivWarEconomyCard, renderWarEconomyCard, warEconomyAdvice } from '../ui/warEconomyPanel.ts';

const calm: WarEconomyState = { weariness: 0, conscripts: 0, outputMult: 1, armorySupply: 1, lossesThisTick: 0 };

describe('warEconomyAdvice', () => {
  it('advises in plain words, most urgent first', () => {
    const s = { weariness: 70, conscripts: 40, outputMult: 0.7, armorySupply: 0.4, lossesThisTick: 0 };
    const a = warEconomyAdvice(s, true);
    expect(a.length).toBeLessThanOrEqual(3);
    expect(a[0]).toMatch(/tired of war/i);
    expect(a.join(' ')).toMatch(/40 workers/);
    expect(a.join(' ')).toMatch(/forge|factory|warehouse/i);
    expect(a.join(' ')).not.toMatch(/outputMult|armorySupply|weariness/);
  });

  it('says all is well in peace with no draw', () => {
    expect(warEconomyAdvice(calm, false)).toEqual([]);
  });

  it('rounds the conscript count', () => {
    const a = warEconomyAdvice({ ...calm, conscripts: 12.6, outputMult: 0.8 }, true);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatch(/13 workers/);
  });

  it('stays quiet about small draws and nearly full supply', () => {
    expect(warEconomyAdvice({ ...calm, weariness: 59, conscripts: 4, outputMult: 0.95, armorySupply: 0.85 }, true)).toEqual(
      []
    );
  });

  it('warns about weariness at the peace-pressure threshold', () => {
    expect(warEconomyAdvice({ ...calm, weariness: 60 }, true)[0]).toMatch(/tired of war/i);
  });
});

describe('renderWarEconomyCard', () => {
  it('renders an old save (undefined state) without throwing', () => {
    expect(renderWarEconomyCard(undefined, false)).toContain('War');
  });

  it('shows full supply and no weariness for an old save', () => {
    const html = renderWarEconomyCard(undefined, false);
    expect(html).toContain('At peace');
    expect(html).toMatch(/100%/);
    expect(html).toMatch(/Weariness[^<]*<\/span>\s*<span[^>]*>0\/100/);
    expect(html).toContain('width:0%');
  });

  it('shows war status, conscripts, output, weariness bar and advice', () => {
    const html = renderWarEconomyCard(
      { weariness: 72.4, conscripts: 40, outputMult: 0.7, armorySupply: 0.4, lossesThisTick: 0 },
      true
    );
    expect(html).toContain('At war');
    expect(html).toContain('40');
    expect(html).toContain('70%');
    expect(html).toContain('width:72%');
    expect(html).toContain('40%');
    expect(html).toMatch(/tired of war/i);
    expect(html).not.toMatch(/outputMult|armorySupply|lossesThisTick/);
  });

  it('says how much mood weariness costs instead of "not hurting" once it does', () => {
    const html = renderWarEconomyCard({ weariness: 24, conscripts: 0, outputMult: 1, armorySupply: 1, lossesThisTick: 0 }, true);
    expect(html).not.toMatch(/not hurting/);
    expect(html).toMatch(/lowering mood by 5/);
    const calmHtml = renderWarEconomyCard({ weariness: 1, conscripts: 0, outputMult: 1, armorySupply: 1, lossesThisTick: 0 }, true);
    expect(calmHtml).toMatch(/not hurting/);
  });

  it('keeps each stat on one line', () => {
    const html = renderWarEconomyCard(undefined, true);
    for (const label of ['At war', 'Workers lost to the army', 'Job output', 'Armory supply']) {
      expect(html).toMatch(new RegExp(`<span[^>]*white-space:nowrap[^>]*>[^<]*${label}`));
    }
  });

  it('clamps out-of-range values', () => {
    const html = renderWarEconomyCard({ weariness: 140, conscripts: -3, outputMult: 1.4, armorySupply: 2, lossesThisTick: 0 }, false);
    expect(html).toContain('width:100%');
    expect(html).not.toContain('140');
    expect(html).not.toContain('-3');
  });
});

describe('renderCivWarEconomyCard', () => {
  it('reads war from the civ relations', () => {
    expect(renderCivWarEconomyCard({ relations: { 2: 'war' }, warEconomy: calm })).toContain('At war');
    expect(renderCivWarEconomyCard({ relations: { 2: 'trade', 3: 'neutral' } })).toContain('At peace');
  });

  it('does not let any text in the card inject HTML', () => {
    const html = renderCivWarEconomyCard({ relations: {}, warEconomy: { ...calm, conscripts: 50, outputMult: 0.6 } });
    expect(html).not.toMatch(/<script/i);
  });
});
