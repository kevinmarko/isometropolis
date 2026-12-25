/**
 * The tile inspector's Crematorium line shows the city's real yearly figure, or no figure at all: it used to fall back
 * to "48 / yr", a number the game never produces.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { HudView } from '../ui/hud.ts';
import type { DeathcareReport, Tile } from '../types.ts';

/** An element that holds what the HUD writes and swallows every method it calls. */
function stubEl(): Record<string, unknown> {
  const store: Record<string, unknown> = {
    textContent: '',
    innerHTML: '',
    value: '',
    dataset: {},
    style: { setProperty: () => {}, removeProperty: () => {} },
  };
  const noop = (): undefined => undefined;
  return new Proxy(store, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === 'classList') return { add: noop, remove: noop, toggle: noop, contains: () => false };
      if (p === 'querySelectorAll') return () => [];
      if (p === 'querySelector' || p === 'closest' || p === 'getAttribute') return () => null;
      return noop;
    },
  });
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

function inspectCrematorium(report: Partial<DeathcareReport> | undefined): string {
  const els = new Map<string, Record<string, unknown>>();
  const g = globalThis as { document?: unknown };
  const prev = g.document;
  g.document = {
    getElementById: (id: string) => els.get(id) ?? els.set(id, stubEl()).get(id),
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  restore = () => {
    if (prev === undefined) delete g.document;
    else g.document = prev;
  };

  const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
  const me = w.getChosenCiv();
  const t: Tile = w.tiles[50][50];
  Object.assign(t, {
    terrain: 'grass',
    elevation: 1,
    ownerCivId: me.id,
    structure: 'crematorium',
    buildProgress: 100,
    hp: 100,
    maxHp: 100,
    multiTileOrigin: null,
    multiTileSize: null,
    roadConnected: true,
    powered: true,
    watered: true,
  });
  me.deathcareReport = report as DeathcareReport | undefined;
  new HudView().updateInspector(t, w, false);
  return String(els.get('tile-inspector')?.innerHTML);
}

describe('crematorium line in the inspector', () => {
  it('shows the yearly figure the city reports', () => {
    expect(inspectCrematorium({ crematoriumCapacityPerYear: 384 })).toContain('384 / yr active');
  });

  it('invents no yearly figure before there is a report', () => {
    const html = inspectCrematorium(undefined);
    expect(html).toContain('Cremation');
    expect(html).not.toContain('/ yr');
    expect(html).toContain('Active (');
  });
});
