/**
 * The design picker tries an unpaid design on the real building, so it must not outlive the screen it was opened on:
 * another world loaded, or Photo Mode taking the shot.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { WorldState } from '../sim/engine.ts';
import { closeLotDesignPicker, openLotDesignPicker } from '../ui/lotDesignPicker.ts';
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import mainSrc from '../main.ts?raw';
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import photoModeSrc from '../app/photoModeController.ts?raw';

/** Just enough of an element for the picker to build its panel without a page. */
function fakeElement() {
  const parts = new Map<string, unknown>();
  const el = {
    isConnected: true,
    setAttribute: () => {},
    addEventListener: () => {},
    appendChild: () => {},
    remove: vi.fn(),
    focus: vi.fn(),
    querySelectorAll: () => [],
    querySelector: (selector: string): unknown => {
      if (!parts.has(selector)) parts.set(selector, fakeElement());
      return parts.get(selector);
    },
  };
  return el;
}

/** A page where `opener`, the inspector's "Pick…" button, has focus. */
function fakePage() {
  const opener = fakeElement();
  const panel = fakeElement();
  vi.stubGlobal('document', { createElement: () => panel, querySelector: () => null, body: fakeElement(), activeElement: opener });
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
  return { opener, panel };
}

function houseAt30(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  const t = w.tiles[30][30];
  Object.assign(t, { structure: 'house', buildProgress: 100, elevation: 1, terrain: 'grass', ownerCivId: w.chosenCivId });
  return w;
}

afterEach(() => {
  closeLotDesignPicker(false);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('closing the design picker from outside', () => {
  beforeAll(async () => {
    await preloadAllCatalogPacks();
  });
  it('puts the real design back and leaves focus off the hidden Pick button', () => {
    const { opener, panel } = fakePage();
    const world = houseAt30();
    openLotDesignPicker(() => world, 30, 30, () => {});
    expect(world.previewLotDesign(30, 30, 7).ok).toBe(true);

    closeLotDesignPicker(false);

    expect(world.activeLotPreview()).toBeNull();
    expect(panel.remove).toHaveBeenCalled();
    expect(opener.focus).not.toHaveBeenCalled();
  });

  it('never reports a change to a world loaded afterwards', () => {
    vi.useFakeTimers();
    fakePage();
    const onChange = vi.fn();
    let current = houseAt30();
    openLotDesignPicker(() => current, 30, 30, onChange);

    current = houseAt30();
    closeLotDesignPicker(false);
    vi.advanceTimersByTime(1000);

    expect(onChange).not.toHaveBeenCalled();
  });
});

/** main.ts cannot be loaded without a page, so what closes the picker is pinned on its source. */
function body(name: string): string {
  const start = (mainSrc as string).indexOf(`function ${name}(`);
  expect(start).toBeGreaterThan(-1);
  return mainSrc.slice(start, mainSrc.indexOf('\n}', start));
}

describe('what closes the design picker', () => {
  it('loading another world', () => {
    expect(body('resetUiForNewWorld')).toContain('closeLotDesignPicker(false);');
  });

  it('starting Photo Mode', () => {
    const start = (photoModeSrc as string).indexOf('const toggle = (');
    expect(start).toBeGreaterThan(-1);
    const toggleSrc = photoModeSrc.slice(start, photoModeSrc.indexOf('\n  };', start));
    const from = toggleSrc.indexOf('if (photoMode) {');
    expect(toggleSrc.slice(from, toggleSrc.indexOf('\n    }', from))).toContain('deps.closeTransientUi();');
    const closeStart = (mainSrc as string).indexOf('closeTransientUi: () => {');
    expect(closeStart).toBeGreaterThan(-1);
    expect(mainSrc.slice(closeStart, mainSrc.indexOf('\n  },', closeStart))).toContain('closeLotDesignPicker(false);');
  });
});
