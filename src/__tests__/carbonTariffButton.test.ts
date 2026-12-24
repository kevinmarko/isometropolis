import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { ModalsController } from '../ui/modals.ts';

class FakeEl {
  innerHTML = '';
  textContent = '';
  value = '';
  className = '';
  checked = false;
  disabled = false;
  hidden = false;
  open = false;
  dataset: Record<string, string> = {};
  style = { setProperty: () => {} } as Record<string, unknown>;
  classList = { contains: () => false, toggle: () => {}, add: () => {}, remove: () => {} };
  addEventListener(): void {}
  setAttribute(): void {}
  getAttribute(): null {
    return null;
  }
  removeAttribute(): void {}
  appendChild<T>(child: T): T {
    return child;
  }
  insertBefore<T>(child: T): T {
    return child;
  }
  querySelector(): null {
    return null;
  }
  querySelectorAll(): never[] {
    return [];
  }
  closest(): null {
    return null;
  }
  scrollIntoView(): void {}
  showModal(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }
}

/** Opens the Pantheon dialog with set net CO₂ figures and returns the tariff button offered against the first rival. */
function tariffButton(
  myNet: number,
  theirNet: number,
  opts: { war?: boolean; levied?: boolean } = {}
): { label: string; title: string; disabled: boolean } {
  const w = new WorldState();
  w.stepWorldTick(); // builds the sea level report
  const me = w.getChosenCiv();
  const rival = w.civs.find((c) => c.id !== me.id && c.isAlive)!;
  rival.name = 'Salt & Sons';
  const report = w.seaLevelReport!;
  const byCiv = report.byCiv!;
  byCiv[me.id] = { ...byCiv[me.id], netCarbonPerTick: myNet };
  byCiv[rival.id] = { ...byCiv[rival.id], netCarbonPerTick: theirNet };
  me.relations[rival.id] = opts.war ? 'war' : 'neutral';
  if (opts.levied) expect(w.toggleCarbonTariff(rival.id).active).toBe(true);
  w.seaLevelReport = report;

  const els = new Map<string, FakeEl>();
  const get = (id: string) => els.get(id) ?? els.set(id, new FakeEl()).get(id)!;
  vi.stubGlobal('document', {
    getElementById: get,
    createElement: () => new FakeEl(),
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  const modals = new ModalsController({
    getState: () => w,
    replaceState: () => {},
    focusTile: () => {},
    onStateMutated: () => {},
    saveToLocalStorage: () => true,
    loadFromLocalStorage: () => true,
  });
  modals.openPantheon();
  const html = get('pantheon-dialog-body').innerHTML;
  const match = new RegExp(`<button[^>]*data-carbon-tariff="${rival.id}"([^>]*)>([^<]*)</button>`).exec(html)!;
  return {
    title: /title="([^"]*)"/.exec(match[1])![1],
    disabled: /\sdisabled(\s|$)/.test(match[1]),
    label: match[2],
  };
}

describe('Carbon Tariff button', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('quotes both sides of the one tariff rule', () => {
    const b = tariffButton(1, 4);
    expect(b.label).toContain('you +12%');
    expect(b.label).toContain('them -20%');
    expect(b.title).toContain('12%');
    expect(b.title).toContain('20%');
    expect(b.title).toContain('Salt &amp; Sons');
    expect(b.title).not.toContain('&amp;amp;');
    expect(b.disabled).toBe(false);
  });

  it('says you collect nothing from a cleaner rival, who still loses trade gold', () => {
    const b = tariffButton(5, 4);
    expect(b.label).toContain('them -20%');
    expect(b.label).not.toContain('you +');
    expect(b.title).toContain('you collect nothing');
    expect(b.title).toContain('20%');
  });

  it('says it does nothing to a rival with no net CO₂', () => {
    const b = tariffButton(3, 0);
    expect(b.label).toContain('no effect');
    expect(b.title).toContain('no net CO₂');
  });

  it('cannot be started during a war', () => {
    const b = tariffButton(1, 4, { war: true });
    expect(b.disabled).toBe(true);
    expect(b.title).toContain('during war');
  });

  it('shows what a standing tariff is worth', () => {
    const b = tariffButton(1, 4, { levied: true });
    expect(b.label).toContain('Lift Tariff');
    expect(b.label).toContain('you +12%');
    expect(b.disabled).toBe(false);
  });
});
