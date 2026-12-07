/**
 * City event notifications live in the bottom Gazette news ticker (not as a floating pop-up banner over the map).
 * They show soonest/most active phase first, keep reserved slots even in a busy city, and carry click-to-focus coords.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import type { CityEvent } from '../types.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
let hudSrc = '';
let cssSrc = '';
let modalsSrc = '';
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  hudSrc = fsMod.readFileSync(`${REPO_ROOT}src/ui/hud.ts`, 'utf8');
  cssSrc = fsMod.readFileSync(`${REPO_ROOT}src/style.css`, 'utf8');
  modalsSrc = fsMod.readFileSync(`${REPO_ROOT}src/ui/modals.ts`, 'utf8');
});

function ev(id: number, civId: number, phase: CityEvent['phase'], title: string, x = 10, y = 12): CityEvent {
  return { id, civId, kind: 'football_game', phase, title, x, y, attendance: 2400, issues: [] } as unknown as CityEvent;
}

describe('city event notifications in bottom Gazette ticker', () => {
  it('places active events in the bottom ticker sorted by active phase first with click-to-focus tile', () => {
    const world = new WorldState();
    const civId = world.chosenCivId;
    world.events = [
      ev(1, civId, 'announced', 'Sunday concert', 14, 18),
      ev(2, civId, 'live', 'Derby day', 20, 22),
      ev(3, civId, 'egress', 'Parade', 30, 32),
      ev(4, civId, 'arriving', 'Art show', 40, 42),
    ];
    const heads = generateCityHeadlines(world);
    const evHeads = heads.filter((h) => h.id.startsWith('event-'));
    expect(evHeads.length).toBe(2);
    expect(evHeads[0].text).toContain('Derby day');
    expect(evHeads[0].text).toContain('Live now');
    expect(evHeads[0].text).toContain('+2 more');
    expect(evHeads[0].focusTile).toEqual({ x: 20, y: 22 });
    expect(evHeads[1].text).toContain('Parade');
    expect(evHeads[1].focusTile).toEqual({ x: 30, y: 32 });
  });

  it('keeps event notices in the ticker even when many standing alerts fill the feed', () => {
    const world = new WorldState();
    const chosen = world.getChosenCiv();
    chosen.utilityPeakReport = {
      civId: chosen.id,
      gridStatus: 'rolling_brownouts',
      waterStatus: 'low_pressure',
      priorityMode: 'balanced',
      effectivePowerCap: 100,
      powerLoadPct: 131,
      substationCount: 0,
      substationBufferBonusPct: 0,
      brownoutBuildingCount: 14,
      lowPressureBuildingCount: 9,
      peakingFuelCostGold: 0,
      industrialOutputMult: 1,
      residentialHealthDelta: 0,
    } as never;
    for (let i = 0; i < 6; i++) world.chronicle.unshift({ id: 500 + i, text: `Chron ${i}`, severity: 'info' });
    world.events = [ev(9, chosen.id, 'announced', 'Opera premiere', 16, 24)];
    const heads = generateCityHeadlines(world);
    expect(heads.length).toBeLessThanOrEqual(10);
    const found = heads.find((h) => h.id.startsWith('event-9-'));
    expect(found).toBeDefined();
    expect(found!.text).toContain('Opera premiere');
    expect(found!.text).toContain('Announced');
    expect(found!.focusTile).toEqual({ x: 16, y: 24 });
  });

  it('does not mount a floating top-right event pop-up banner in the HUD or modals', () => {
    expect(hudSrc).not.toContain('event-banner-host');
    expect(hudSrc).not.toContain('updateEventBanner');
    expect(modalsSrc).not.toContain('event-banner-host');
    expect(cssSrc).not.toContain('.event-banner-host');
  });
});
