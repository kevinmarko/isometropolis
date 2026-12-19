/**
 * Tool pickers that must stay visible while their tool is active (park style, casino design, district brush) are floating
 * panels inside .viewport-wrap. A card inside a `.rail-flyout[popover]` is hidden the moment a tool is picked, because
 * selecting a tool closes the flyout. City Hall also has to hand off to the map: a way to paint a district, not just create one.
 */
import { describe, expect, it } from 'vitest';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import html from '../../index.html?raw';

describe('floating tool pickers', () => {
  for (const id of ['park-style-card', 'plaza-style-card', 'canal-style-card', 'casino-theme-card', 'district-brush-card']) {
    it(`${id} sits in the viewport after the tool banner, not in a flyout popover`, () => {
      const at = html.indexOf(`id="${id}"`);
      expect(at, id).toBeGreaterThan(-1);
      expect(html.slice(at, at + 120)).toContain('picker-float');
      // The floating cards are siblings placed between the tool banner and the line-builder bar, inside .viewport-wrap.
      expect(at).toBeGreaterThan(html.indexOf('id="active-tool-banner"'));
      expect(at).toBeLessThan(html.indexOf('id="line-builder-bar"'));
    });
  }

  it('City Hall can paint a district on the map as well as create one', () => {
    expect(html).toContain('id="btn-new-district"');
    expect(html).toContain('id="btn-paint-district"');
  });
});
