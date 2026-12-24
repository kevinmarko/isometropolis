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
    const key = /data-cd-(\w+)/.exec(selector)?.[1];
    const name = key && `cd${key[0].toUpperCase()}${key.slice(1)}`;
    return name ? this.children.filter((c) => name in c.dataset) : [];
  }
  querySelector(): null {
    return null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  focus(): void {}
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

beforeEach(() => {
  byId.clear();
  frame = null;
  calmPlease = false;
  clock = performance.now();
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

afterEach(() => vi.unstubAllGlobals());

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
    button('Delete?').click();
    expect(el('cd-shelf').children).toHaveLength(0);
    expect(el('cd-shelf-note').textContent).toContain('Nothing saved yet');
  });
});
