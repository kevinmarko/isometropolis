import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoasterDesignerModal } from '../ui/coasterDesignerModal.ts';
import { CoasterLibrary } from '../ui/coasterLibrary.ts';

/** Just enough of an element for the designer's controls. */
class FakeEl {
  textContent = '';
  title = '';
  className = '';
  type = '';
  value = '';
  maxLength = 0;
  disabled = false;
  hidden = false;
  open = false;
  id = '';
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  children: FakeEl[] = [];
  parentElement: FakeEl | null = null;
  private listeners: Record<string, ((e: unknown) => void)[]> = {};
  addEventListener(type: string, fn: (e: unknown) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string, event: Record<string, unknown> = {}): void {
    for (const fn of this.listeners[type] ?? []) fn({ preventDefault: () => {}, stopPropagation: () => {}, ...event });
  }
  click(): void {
    this.fire('click');
  }
  append(...els: FakeEl[]): void {
    this.children.push(...els);
  }
  replaceChildren(...els: FakeEl[]): void {
    this.children = els;
  }
  insertBefore(el: FakeEl, before: FakeEl): void {
    el.parentElement = this;
    this.children.splice(this.children.indexOf(before), 0, el);
  }
  querySelectorAll(selector: string): FakeEl[] {
    const attr = /\[data-([a-z-]+)\]/.exec(selector)?.[1];
    if (!attr) return [];
    const name = camel(attr);
    return this.descendants().filter((c) => name in c.dataset);
  }
  /** Only `[data-x="y"]` selectors, and like a browser it throws on one that a stray quote has broken. */
  querySelector(selector: string): FakeEl | null {
    const part = /\[data-([a-z-]+)="((?:[^"\\]|\\.)*)"\]/g;
    const parts = [...selector.matchAll(part)];
    if (parts.map((m) => m[0]).join('') !== selector) throw new SyntaxError(`'${selector}' is not a valid selector`);
    return this.descendants().find((c) => parts.every((m) => c.dataset[camel(m[1])] === m[2])) ?? null;
  }
  private descendants(): FakeEl[] {
    return this.children.flatMap((c) => [c, ...c.descendants()]);
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  focus(): void {
    focused = this;
  }
  setPointerCapture(): void {}
  getContext(): null {
    return null;
  }
  showModal(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }
}

const camel = (attr: string): string => attr.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
let focused: FakeEl | null = null;
const byId = new Map<string, FakeEl>();
const el = (id: string): FakeEl => byId.get(id)!;
let frame: ((now: number) => void) | null = null;
let clock = 0;
let calmPlease = false;

/** Runs the designer's animation loop for `seconds`. */
function run(seconds: number): void {
  for (let t = 0; t < seconds; t += 0.05) {
    clock += 50;
    frame?.(clock);
  }
}

function openDesigner(shelf = new Map<string, string>()) {
  const storage = {
    getItem: (k: string) => shelf.get(k) ?? null,
    setItem: (k: string, v: string) => void shelf.set(k, v),
    removeItem: (k: string) => void shelf.delete(k),
  };
  const modal = new CoasterDesignerModal({
    getState: () =>
      ({
        getChosenCiv: () => ({}),
        tiles: [],
        customCoasterQuote: () => ({ woodCost: 1, stoneCost: 1, goldCost: 1, lockedReason: null, affordable: true }),
      }) as never,
    onUpdateExisting: () => ({ ok: true }),
    onStartPlaceOnMap: () => {},
    playClick: () => {},
    playSuccess: () => {},
    playAlert: () => {},
    library: new CoasterLibrary(storage),
  });
  modal.open(null);
  return modal;
}

/** Time passes with nothing drawn. */
const wait = (seconds: number): void => void (clock += seconds * 1000);

beforeEach(() => {
  byId.clear();
  focused = null;
  frame = null;
  calmPlease = false;
  clock = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  const ids = [
    'coaster-designer-dialog', 'cd-preview-canvas', 'cd-name-input', 'cd-status', 'cd-ride-btn', 'cd-ride-pause',
    'cd-ride-restart', 'cd-ride-readout', 'cd-ride-mph', 'cd-ride-g', 'cd-save-btn', 'cd-shelf', 'cd-shelf-note',
  ];
  for (const id of ids) byId.set(id, new FakeEl());
  for (const arch of ['steel_looper', 'wooden_cyclone']) {
    const b = new FakeEl();
    b.dataset.cdArch = arch;
    el('coaster-designer-dialog').append(b);
  }
  vi.stubGlobal('document', { getElementById: (id: string) => byId.get(id) ?? null, createElement: () => new FakeEl(), activeElement: null });
  vi.stubGlobal('window', { devicePixelRatio: 1, matchMedia: () => ({ matches: calmPlease }) });
  vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
    frame = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const mph = (): number => Number(el('cd-ride-mph').textContent);
const rideIsUnderWay = (): boolean => mph() !== 18 || el('cd-ride-g').textContent !== '1.0';

describe('the designer ride cam', () => {
  it('shows the ride controls only while riding', () => {
    openDesigner();
    for (const id of ['cd-ride-pause', 'cd-ride-restart', 'cd-ride-readout']) expect(el(id).hidden, id).toBe(true);
    el('cd-ride-btn').click();
    for (const id of ['cd-ride-pause', 'cd-ride-restart', 'cd-ride-readout']) expect(el(id).hidden, id).toBe(false);
    expect(el('cd-ride-pause').textContent).toContain('Pause');
    el('cd-ride-btn').click();
    expect(el('cd-ride-readout').hidden).toBe(true);
  });

  it('rides, pauses and restarts from the station', () => {
    openDesigner();
    el('cd-ride-btn').click();
    expect(mph()).toBe(18);
    run(14);
    expect(rideIsUnderWay()).toBe(true);

    el('cd-ride-pause').click();
    const held = [mph(), el('cd-ride-g').textContent];
    run(3);
    expect([mph(), el('cd-ride-g').textContent]).toEqual(held);

    el('cd-ride-restart').click();
    expect(rideIsUnderWay()).toBe(false);
    expect(el('cd-ride-pause').textContent).toContain('Play');
  });

  it('waits for Play when reduced motion is asked for', () => {
    calmPlease = true;
    openDesigner();
    el('cd-ride-btn').click();
    expect(el('cd-ride-pause').textContent).toContain('Play');
    expect(el('cd-status').textContent).toContain('Press Play');
    run(14);
    expect(rideIsUnderWay()).toBe(false);
    el('cd-preview-canvas').fire('keydown', { key: ' ' });
    run(14);
    expect(rideIsUnderWay()).toBe(true);
    el('cd-preview-canvas').fire('keydown', { key: 'r' });
    expect(rideIsUnderWay()).toBe(false);
  });
});

describe('the designer keeps names and coasters', () => {
  it('keeps a typed name when the type changes', () => {
    openDesigner();
    const [, wooden] = el('coaster-designer-dialog').children;
    wooden.click();
    expect(el('cd-name-input').value).toBe('Boardwalk Cyclone');
    el('cd-name-input').value = 'Sea Serpent';
    el('cd-name-input').fire('input');
    el('coaster-designer-dialog').children[0].click();
    expect(el('cd-name-input').value).toBe('Sea Serpent');
  });

  it('saves to the shelf, loads back and deletes only on the second press', () => {
    const shelf = new Map<string, string>();
    openDesigner(shelf);
    el('cd-name-input').value = 'Sea Serpent';
    el('cd-name-input').fire('input');
    el('cd-save-btn').click();
    const row = () => el('cd-shelf').children[0];
    const button = (label: string) => row().children.find((c) => c.textContent === label)!;
    expect(row().children[0].textContent).toBe('Sea Serpent');
    expect(el('cd-shelf-note').hidden).toBe(true);

    el('cd-name-input').value = 'Something else';
    el('cd-name-input').fire('input');
    button('Load').click();
    expect(el('cd-name-input').value).toBe('Sea Serpent');

    button('🗑️').click();
    expect(el('cd-shelf').children).toHaveLength(1);
    wait(0.5);
    button('Delete?').click();
    expect(el('cd-shelf').children).toHaveLength(0);
    expect(el('cd-shelf-note').textContent).toContain('Nothing saved yet');
  });
});

/** The shelf as the browser would hold it, with one saved coaster under `id`. */
const shelfWith = (id: string): Map<string, string> =>
  new Map([
    [
      'isometropolis.coasters',
      JSON.stringify({
        format: 'isometropolis-coasters',
        version: 1,
        coasters: [{ id, name: 'Kept', savedAt: 1, design: { archetype: 'lsm_launch', preset: 'strata_tophat' } }],
      }),
    ],
  ]);

const rowButton = (label: string): FakeEl => el('cd-shelf').children[0].children.find((c) => c.textContent === label)!;

/** Presses Enter on `target`; true when the browser was told not to turn it into a click. */
function enterIsSwallowed(target: FakeEl, repeat: boolean): boolean {
  let swallowed = false;
  target.fire('keydown', { key: 'Enter', repeat, preventDefault: () => (swallowed = true) });
  return swallowed;
}

describe('deleting a saved coaster takes two separate presses', () => {
  it('ignores the second half of a double-click', () => {
    openDesigner(shelfWith('a'));
    rowButton('🗑️').click();
    rowButton('Delete?').click();
    expect(el('cd-shelf').children).toHaveLength(1);
    wait(0.3);
    rowButton('Delete?').click();
    expect(el('cd-shelf').children).toHaveLength(1);
    wait(0.1);
    rowButton('Delete?').click();
    expect(el('cd-shelf').children).toHaveLength(0);
  });

  it('ignores a held Enter, on the delete button and on the Save button focus moves to after it', () => {
    openDesigner(shelfWith('a'));
    expect(enterIsSwallowed(rowButton('🗑️'), false)).toBe(false);
    expect(enterIsSwallowed(rowButton('🗑️'), true)).toBe(true);
    rowButton('🗑️').click();
    expect(enterIsSwallowed(rowButton('Delete?'), true)).toBe(true);
    wait(0.5);
    rowButton('Delete?').click();
    expect(focused).toBe(el('cd-save-btn'));
    expect(enterIsSwallowed(el('cd-save-btn'), false)).toBe(false);
    expect(enterIsSwallowed(el('cd-save-btn'), true)).toBe(true);
  });
});

describe('the shelf copes with what is stored', () => {
  it('finds its buttons again for an id with quotes in it', () => {
    openDesigner(shelfWith('a"b]\\c'));
    rowButton('Load').click();
    expect(focused).toBe(rowButton('Load'));
    rowButton('Rename').click();
    expect(focused).toBe(el('cd-shelf').children[0].children[0]);
  });

  it('says when a damaged list was set aside', () => {
    openDesigner(new Map([['isometropolis.coasters', '{"format":"isometropolis-coast']]));
    expect(el('cd-shelf-note').textContent).toContain('could not be read');
    expect(el('cd-shelf-note').textContent).not.toContain('Nothing saved yet');
    expect(el('cd-shelf-note').hidden).toBe(false);
  });
});

describe('the ride takes the keys its buttons advertise', () => {
  it('puts focus on the view when the ride starts', () => {
    openDesigner();
    expect(focused).not.toBe(el('cd-preview-canvas'));
    el('cd-ride-btn').focus();
    el('cd-ride-btn').click();
    expect(focused).toBe(el('cd-preview-canvas'));
    // The readout sits on the view and takes the pointer, so pressing it must not take the keys away.
    let kept = false;
    el('cd-ride-readout').fire('mousedown', { preventDefault: () => (kept = true) });
    expect(kept).toBe(true);
  });
});

describe('dragging the preview follows one finger', () => {
  function drag() {
    const modal = openDesigner();
    const canvas = el('cd-preview-canvas');
    const yaw = (): number => (modal as unknown as { view: { yaw: number } }).view.yaw;
    const at = (type: string, pointerId: number, clientX = 100, button = 0): void =>
      canvas.fire(type, { pointerId, button, clientX, clientY: 100 });
    return { at, yaw };
  }

  it('ignores a second finger, and its lifting', () => {
    const { at, yaw } = drag();
    const start = yaw();
    at('pointerdown', 1, 100);
    at('pointermove', 1, 110);
    const turned = yaw();
    expect(turned).toBeGreaterThan(start);
    at('pointerdown', 2, 300);
    at('pointermove', 2, 290);
    at('pointermove', 1, 110);
    expect(yaw()).toBeCloseTo(turned, 9);
    at('pointerup', 2, 290);
    at('pointermove', 1, 120);
    expect(yaw() - turned).toBeCloseTo(turned - start, 9);
  });

  it('turns only for the main button', () => {
    const { at, yaw } = drag();
    const start = yaw();
    at('pointerdown', 1, 100, 2);
    at('pointermove', 1, 200);
    expect(yaw()).toBe(start);
  });

  it('ends when the capture is lost or the touch is cancelled', () => {
    for (const end of ['lostpointercapture', 'pointercancel', 'pointerup']) {
      const { at, yaw } = drag();
      const start = yaw();
      at('pointerdown', 1, 100);
      at(end, 1);
      at('pointermove', 1, 200);
      expect(yaw(), end).toBe(start);
      at('pointerdown', 7, 100);
      at('pointermove', 7, 110);
      expect(yaw(), `${end}, next drag`).toBeGreaterThan(start);
    }
  });
});

describe('the ride readout', () => {
  it('lets the pointer reach the G figure, so its explanation can show', async () => {
    const fs = (await import('node:fs' as string)) as { readFileSync(path: string, encoding: string): string };
    const css = fs.readFileSync(new URL('../style.css', import.meta.url).pathname, 'utf8');
    const rule = /\n\.cd-ride-readout span \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/pointer-events:\s*auto/);
  });
});
