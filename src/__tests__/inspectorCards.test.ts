/**
 * Tile inspector card stacking (ui/inspectorCards.ts): a tile that has both a tourism card and a nature reserve /
 * waterfront card shows both, tourism first; a tile with only one card shows exactly that card.
 */
import { describe, expect, it } from 'vitest';
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import hudSrc from '../ui/hud.ts?raw';
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import tileInspectorSrc from '../ui/hud/tileInspector.ts?raw';
import { stackInspectorCards } from '../ui/inspectorCards.ts';

const TOURISM = '<div class="insp-upgrade"><div class="insp-k"><strong>🚍 Tour Bus Stop</strong></div></div>';
const RESERVE = '<div class="aviation-card" data-reserve="1"><strong>🌿 Nature Reserve</strong></div>';
const WATERFRONT = '<div class="aviation-card" data-waterfront-score="40"><strong>🏖️ Beach Waterfront</strong></div>';

describe('stackInspectorCards', () => {
  it('a tile with a single card shows exactly that card, untouched', () => {
    expect(stackInspectorCards(TOURISM)).toBe(TOURISM);
    expect(stackInspectorCards('', RESERVE, '')).toBe(RESERVE);
    expect(stackInspectorCards('', '', WATERFRONT)).toBe(WATERFRONT);
  });

  it('a tile with no cards shows nothing (empty, null and blank cards are ignored)', () => {
    expect(stackInspectorCards()).toBe('');
    expect(stackInspectorCards('', '', '')).toBe('');
    expect(stackInspectorCards(null, undefined, '   ')).toBe('');
  });

  it('tourism card plus reserve card shows both, tourism first', () => {
    const html = stackInspectorCards(TOURISM, RESERVE, '');
    expect(html).toContain(TOURISM);
    expect(html).toContain(RESERVE);
    expect(html.indexOf(TOURISM)).toBeLessThan(html.indexOf(RESERVE));
    expect(html.startsWith(TOURISM)).toBe(true);
  });

  it('tourism card plus waterfront card shows both, tourism first', () => {
    const html = stackInspectorCards(TOURISM, '', WATERFRONT);
    expect(html.startsWith(TOURISM)).toBe(true);
    expect(html).toContain(WATERFRONT);
    expect(html.indexOf(TOURISM)).toBeLessThan(html.indexOf(WATERFRONT));
  });

  it('all three present: tourism, then reserve, then waterfront, nothing dropped', () => {
    const html = stackInspectorCards(TOURISM, RESERVE, WATERFRONT);
    const at = [TOURISM, RESERVE, WATERFRONT].map((c) => html.indexOf(c));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at[0]).toBeLessThan(at[1]);
    expect(at[1]).toBeLessThan(at[2]);
  });

  it('each stacked card after the first is set apart from the one above it', () => {
    const html = stackInspectorCards(TOURISM, RESERVE);
    expect(html).toBe(`${TOURISM}<div class="insp-card-stacked" style="margin-top:6px">${RESERVE}</div>`);
  });
});

describe('the inspector wires the cards through the stack', () => {
  it('hud.ts stacks the reserve and waterfront cards under the tourism card instead of assigning over it', () => {
    const src = `${hudSrc as string}\n${tileInspectorSrc as string}`;
    expect(src).toMatch(/stackInspectorCards\(\s*tourismCardHtml,\s*reserveInspectorForTile\(/);
    expect(src).not.toMatch(/tourismCardHtml\s*=\s*reserveCard/);
    expect(src).not.toMatch(/tourismCardHtml\s*=\s*waterfrontCard/);
  });
});
