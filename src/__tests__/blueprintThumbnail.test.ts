/**
 * BP5: each blueprint card shows a small plan view, the list can be searched by name and contents, and one blueprint
 * can be exported on its own. No DOM library here, so the panel is driven with a small hand-made dialog stub.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlueprintLibrary, BlueprintPanel, type StorageLike } from '../ui/blueprintPanel.ts';
import { blueprintThumbnailSvg, filterBlueprints } from '../ui/blueprintThumbnail.ts';
import { BLUEPRINT_VERSION, type Blueprint, type BlueprintCell } from '../sim/blueprints.ts';
import type { StructureType } from '../types.ts';

const bp = (id: string, width: number, height: number, cells: BlueprintCell[], name = id): Blueprint => ({
  version: BLUEPRINT_VERSION,
  id,
  name,
  width,
  height,
  cells,
});

const road = (dx: number, dy: number): BlueprintCell => ({ dx, dy, road: { style: 'street', level: 1 } });
const home = (dx: number, dy: number): BlueprintCell => ({ dx, dy, zone: { category: 'residential', density: 1 } });
const building = (dx: number, dy: number, id: StructureType, w = 1, h = 1): BlueprintCell => ({
  dx,
  dy,
  building: { id, w, h },
});

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

function rects(svg: string): Rect[] {
  return [...svg.matchAll(/<rect ([^>]*)\/>/g)].map((m) => {
    const attr = (name: string): string => new RegExp(`(?:^| )${name}="([^"]*)"`).exec(m[1])?.[1] ?? '';
    return { x: Number(attr('x') || 0), y: Number(attr('y') || 0), w: Number(attr('width')), h: Number(attr('height')), fill: attr('fill') };
  });
}

/** The colour showing at the middle of tile (x, y): the last shape drawn over it. */
function colourAt(svg: string, x: number, y: number): string {
  let fill = '';
  for (const r of rects(svg)) {
    if (x + 0.5 > r.x && x + 0.5 < r.x + r.w && y + 0.5 > r.y && y + 0.5 < r.y + r.h) fill = r.fill;
  }
  return fill;
}

const shapeCount = (svg: string): number => (svg.match(/<(rect|path|circle|polygon|line)\b/g) ?? []).length;

describe('blueprint thumbnails', () => {
  it('roads, zones and buildings draw differently', () => {
    const svg = blueprintThumbnailSvg(bp('a', 4, 1, [road(0, 0), home(1, 0), building(2, 0, 'school')]));
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox="0 0 4 1"');
    const ground = colourAt(svg, 3, 0);
    const colours = [colourAt(svg, 0, 0), colourAt(svg, 1, 0), colourAt(svg, 2, 0)];
    expect(new Set([...colours, ground]).size).toBe(4);
  });

  it('an unknown building type still draws', () => {
    const svg = blueprintThumbnailSvg(bp('b', 3, 3, [building(0, 0, 'sky_garden' as StructureType, 2, 2)]));
    const ground = colourAt(svg, 2, 2);
    for (const [x, y] of [[0, 0], [1, 1]]) expect(colourAt(svg, x, y)).not.toBe(ground);
  });

  it('a 64×64 blueprint stays under 1,500 shapes', () => {
    const checker: BlueprintCell[] = [];
    const huts: BlueprintCell[] = [];
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        checker.push((x + y) % 2 ? road(x, y) : home(x, y));
        huts.push(building(x, y, 'park'));
      }
    }
    for (const [id, cells] of [['checker', checker], ['huts', huts]] as const) {
      const svg = blueprintThumbnailSvg(bp(id, 64, 64, cells));
      expect(shapeCount(svg), id).toBeLessThan(1500);
      expect(svg).toContain('viewBox="0 0 64 64"');
      // Still a picture of the whole block, not a truncated one
      const ground = colourAt(blueprintThumbnailSvg(bp(`${id}-none`, 64, 64, [])), 1, 1);
      for (const [x, y] of [[1, 1], [62, 62], [1, 62]]) expect(colourAt(svg, x, y), id).not.toBe(ground);
    }
  });

  it('redraws when a blueprint with the same id holds something else', () => {
    const first = blueprintThumbnailSvg(bp('same', 1, 1, [road(0, 0)]));
    const second = blueprintThumbnailSvg(bp('same', 1, 1, [home(0, 0)]));
    expect(colourAt(second, 0, 0)).not.toBe(colourAt(first, 0, 0));
  });
});

describe('searching blueprints', () => {
  const list = [
    bp('1', 2, 1, [road(0, 0), building(1, 0, 'fire_station')], 'North corner'),
    bp('2', 2, 1, [home(0, 0), home(1, 0)], 'Cul-de-sac'),
    bp('3', 1, 1, [{ dx: 0, dy: 0, rail: true }], 'Sidings'),
  ];
  const found = (q: string): string[] => filterBlueprints(list, q).map((b) => b.id);

  it('search finds by name and contents', () => {
    expect(found('')).toEqual(['1', '2', '3']);
    expect(found('  CORNER ')).toEqual(['1']);
    expect(found('fire station')).toEqual(['1']);
    expect(found('residential')).toEqual(['2']);
    expect(found('houses')).toEqual(['2']);
    expect(found('rail')).toEqual(['3']);
    expect(found('street')).toEqual(['1']);
    // every word must match, in the name or the contents
    expect(found('north road')).toEqual(['1']);
    expect(found('north rail')).toEqual([]);
  });
});

function fakeStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe('exporting one blueprint', () => {
  it('one exported blueprint imports as itself', () => {
    const lib = new BlueprintLibrary(fakeStorage());
    lib.add(bp('1', 2, 2, [road(0, 0), home(1, 0), building(0, 1, 'school', 2, 1)], 'North corner'), 1234);
    lib.add(bp('2', 1, 1, [home(0, 0)], 'Other'));
    const other = new BlueprintLibrary(fakeStorage());
    expect(other.importJson(lib.exportJson(['1']))).toMatchObject({ added: 1, rejected: 0 });
    expect(other.list()).toEqual([lib.get('1')]);
  });
});

describe('the Blueprints panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  interface FakeField {
    innerHTML: string;
    value: string;
    textContent: string;
  }

  function open(lib: BlueprintLibrary) {
    const focused: string[] = [];
    const listeners: Record<string, ((e: unknown) => void)[]> = {};
    const fields = new Map<string, FakeField>();
    const dlg = {
      open: false,
      innerHTML: '',
      setAttribute() {},
      getAttribute: () => null,
      addEventListener: (type: string, fn: (e: unknown) => void) => void (listeners[type] ??= []).push(fn),
      querySelector: (sel: string) => {
        if (sel.startsWith('[data-bp-action=')) return { focus: () => void focused.push(sel) };
        if (!['#bp-list', '#bp-json-box', '#bp-message'].includes(sel)) return null;
        let f = fields.get(sel);
        if (!f) fields.set(sel, (f = { innerHTML: '', value: '', textContent: '' }));
        return f;
      },
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
      },
    };
    vi.stubGlobal('HTMLDialogElement', class {});
    vi.stubGlobal('document', { createElement: () => dlg, body: { appendChild() {}, contains: () => true } });
    const panel = new BlueprintPanel({ library: lib, onStartCapture: () => {}, onStartStamp: () => {}, announce: () => {} });
    panel.open();
    return {
      focused: () => focused.at(-1),
      html: () => dlg.innerHTML,
      field: (sel: string) => fields.get(sel),
      press: (action: string, id = '') => {
        const target = { closest: () => ({ dataset: { bpAction: action, bpId: id } }) };
        for (const fn of listeners.click ?? []) fn({ target });
      },
      type: (value: string) => {
        for (const fn of listeners.input ?? []) fn({ target: { id: 'bp-search', value, dataset: {} } });
      },
    };
  }

  function twoCards(): BlueprintLibrary {
    const lib = new BlueprintLibrary(fakeStorage());
    lib.add(bp('1', 2, 1, [road(0, 0), building(1, 0, 'fire_station')], 'North corner'));
    lib.add(bp('2', 2, 1, [home(0, 0), home(1, 0)], 'Cul-de-sac'));
    return lib;
  }

  it('shows a picture and an Export button on each card', () => {
    const ui = open(twoCards());
    expect(ui.html().match(/<img class="bp-thumb" src="data:image\/svg\+xml/g)).toHaveLength(2);
    expect(ui.html().match(/data-bp-action="export-one"/g)).toHaveLength(2);
  });

  it('Export on a card puts just that blueprint in the box', () => {
    const lib = twoCards();
    const ui = open(lib);
    ui.press('export-one', '2');
    expect(ui.field('#bp-json-box')!.value).toBe(lib.exportJson(['2']));
    expect(ui.field('#bp-message')!.textContent).toContain('Exported "Cul-de-sac"');
  });

  it('typing in the search box narrows the cards', () => {
    const ui = open(twoCards());
    expect(ui.html()).toContain('id="bp-search"');
    ui.type('fire');
    expect(ui.field('#bp-list')!.innerHTML).toContain('North corner');
    expect(ui.field('#bp-list')!.innerHTML).not.toContain('Cul-de-sac');
    ui.type('harbour');
    expect(ui.field('#bp-list')!.innerHTML).toContain('No blueprint matches');
    ui.type('');
    expect(ui.field('#bp-list')!.innerHTML).toContain('Cul-de-sac');
  });

  it('keeps the keyboard somewhere sensible when a card is redrawn', () => {
    const ui = open(twoCards());
    ui.press('delete', '1');
    expect(ui.focused()).toBe('[data-bp-action="edit-cancel"][data-bp-id="1"]');
    ui.press('edit-cancel', '1');
    expect(ui.focused()).toBe('[data-bp-action="delete"][data-bp-id="1"]');
    ui.press('delete', '1');
    ui.press('delete-ok', '1');
    expect(ui.focused()).toBe('[data-bp-action="stamp"][data-bp-id="2"]');
    ui.press('rename-ok', '2');
    expect(ui.focused()).toBe('[data-bp-action="rename"][data-bp-id="2"]');
  });
});
