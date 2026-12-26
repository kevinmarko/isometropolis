/**
 * The resource strip's overflow arrows, the population chip's compact figures, and the gold-for-emphasis colours that
 * hudArt.css restates. The browser behaviour (arrows appear, a click brings Pop into view) is checked by hand in the
 * built game; these pin the arithmetic and the rules that keep it working.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { formatPopCount } from '../ui/rateText';
import { overflowSides, pageTarget } from '../ui/topBarOverflow';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
let hudArt = '';
let hudTs = '';
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  hudArt = fsMod.readFileSync(`${REPO_ROOT}src/ui/hudArt.css`, 'utf8');
  hudTs = fsMod.readFileSync(`${REPO_ROOT}src/ui/hud.ts`, 'utf8');
});

describe('overflowSides', () => {
  it('shows only the "more" arrow at the start of a strip that is too wide', () => {
    expect(overflowSides({ scrollLeft: 0, clientWidth: 500, scrollWidth: 730 })).toEqual({ before: false, after: true });
  });
  it('shows both arrows in the middle and only the "back" arrow at the end', () => {
    expect(overflowSides({ scrollLeft: 100, clientWidth: 500, scrollWidth: 730 })).toEqual({ before: true, after: true });
    expect(overflowSides({ scrollLeft: 230, clientWidth: 500, scrollWidth: 730 })).toEqual({ before: true, after: false });
  });
  it('shows none when every chip fits, including the strip\'s own end padding (4 to 8 px)', () => {
    expect(overflowSides({ scrollLeft: 0, clientWidth: 650, scrollWidth: 650 })).toEqual({ before: false, after: false });
    expect(overflowSides({ scrollLeft: 0, clientWidth: 650, scrollWidth: 654 })).toEqual({ before: false, after: false });
    expect(overflowSides({ scrollLeft: 0, clientWidth: 650, scrollWidth: 658 })).toEqual({ before: false, after: false });
  });
  it('shows the arrow once a chip is really cut off', () => {
    expect(overflowSides({ scrollLeft: 0, clientWidth: 650, scrollWidth: 680 }).after).toBe(true);
  });
});

describe('pageTarget', () => {
  const m = (scrollLeft: number) => ({ scrollLeft, clientWidth: 400, scrollWidth: 700 });
  it('moves three quarters of a strip width, so one chip stays in view', () => {
    expect(pageTarget(m(0), 1)).toBe(300);
    expect(pageTarget(m(300), -1)).toBe(0);
  });
  it('never scrolls past either end', () => {
    expect(pageTarget(m(250), 1)).toBe(300);
    expect(pageTarget(m(100), -1)).toBe(0);
  });
  it('still moves on a very narrow strip', () => {
    expect(pageTarget({ scrollLeft: 0, clientWidth: 40, scrollWidth: 300 }, 1)).toBe(48);
  });
});

describe('formatPopCount', () => {
  it('keeps whole numbers up to 99,999 as they are', () => {
    expect(formatPopCount(0)).toBe('0');
    expect(formatPopCount(880)).toBe('880');
    expect(formatPopCount(12880)).toBe('12880');
    expect(formatPopCount(99999)).toBe('99999');
  });
  it('shortens from 100,000 up so a big city cannot push the chip out of the row', () => {
    expect(formatPopCount(100000)).toBe('100k');
    expect(formatPopCount(123456)).toBe('123k');
    expect(formatPopCount(999499)).toBe('999k');
    expect(formatPopCount(999500)).toBe('1.0M');
    expect(formatPopCount(1_400_000)).toBe('1.4M');
  });
  it('shows nothing odd for a bad number', () => {
    expect(formatPopCount(Number.NaN)).toBe('0');
    expect(formatPopCount(-5)).toBe('0');
    expect(formatPopCount(12.6)).toBe('13');
  });
});

describe('population chip and gold emphasis (hudArt.css, hud.ts)', () => {
  it('drops the growth figure on narrow windows but keeps "Full"', () => {
    expect(hudArt).toMatch(/@media \(max-width: 1400px\) \{\s*#hud-pop \.pop-growth:not\(\[data-kind='full'\]\) \{\s*display: none;/);
    expect(hudTs).toContain("this.popGrowth.dataset.kind = attract.vacancy <= 0 ? 'full' : 'rate'");
  });
  it('keeps the exact figures in the chip tooltip', () => {
    expect(hudTs).toContain('`Population ${chosen.population.toLocaleString()} of ${chosen.housingCap.toLocaleString()} homes');
  });
  it('floats the arrows over the strip so they take no room of their own', () => {
    const rule = hudArt.match(/#app > \.top-bar > \.metrics-arrow \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('position: absolute');
    expect(hudArt).toMatch(/#app > \.top-bar \{\s*position: relative;/);
  });
  it('restates the emphasis colours in gold and leaves none of them sky blue', () => {
    const block = hudArt.slice(hudArt.indexOf('Selection and emphasis are gold'));
    for (const sel of ['.play-mode-age-btn', '.map-gen-sculpt-btn', '.supply-info-card', '.event-chip', '.brand-slider']) {
      expect(block, sel).toContain(sel);
    }
    expect(block).not.toMatch(/#38bdf8|56,\s*189,\s*248/i);
  });
});
