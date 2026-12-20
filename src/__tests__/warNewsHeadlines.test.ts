/**
 * War economy news (sim/war/warNews.ts): veteran names and the plain-language war headlines the ticker shows.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { SIEGE_FIRE_HEADLINE_MIN, WEARINESS_PEACE_PRESSURE_AT } from '../sim/war/warEconomyConfig.ts';
import { veteranName, warHeadlines } from '../sim/war/warNews.ts';
import type { WarNewsEvents, WorldContext } from '../types.ts';

const w = new WorldState('living_pantheon', 11);
/** WorldState gets the `pendingWarNews` field in the lead's wiring; the interface already has it. */
const ctx: WorldContext = w;

function events(over: Partial<WarNewsEvents> = {}): WarNewsEvents {
  return { fallenVeterans: [], weariness: 0, siegeFires: [], ...over };
}

describe('veteran names', () => {
  it('names are stable and use the rank word', () => {
    expect(veteranName(42)).toBe(veteranName(42));
    expect(veteranName(42)).not.toBe(veteranName(43));
    expect(veteranName(42)).toMatch(/^Sergeant [A-Z][a-z]+ [A-Z][a-z]+$/);
    expect(veteranName(42, 0)).toMatch(/^Private /);
    expect(veteranName(42, 1)).toBe(veteranName(42));
    expect(veteranName(42, 2)).toMatch(/^Captain /);
    // Same person whatever the rank.
    expect(veteranName(42, 2).replace(/^Captain /, '')).toBe(veteranName(42).replace(/^Sergeant /, ''));
  });

  it('spreads ids across many different names', () => {
    const names = new Set<string>();
    for (let id = 1; id <= 200; id++) names.add(veteranName(id));
    expect(names.size).toBeGreaterThan(150);
  });

  it('copes with odd ids', () => {
    for (const id of [0, -5, 1.5, Number.NaN, 2 ** 40]) expect(veteranName(id)).toMatch(/^Sergeant \S+ \S+$/);
  });
});

describe('war headlines', () => {
  it('a fallen veteran makes a plain-language headline', () => {
    const h = warHeadlines(w, events({ fallenVeterans: [{ unitId: 42, place: 'Eastgate' }] }));
    expect(h[0].text).toMatch(/fell defending Eastgate\./);
    expect(h[0].text).toContain(veteranName(42));
    expect(h[0].severity).toBe('warn');
  });

  it('announces a declared war', () => {
    const h = warHeadlines(w, events({ warDeclaredOn: 'Sylvan' }));
    expect(h.length).toBe(1);
    expect(h[0].text).toMatch(/War with Sylvan\. Barracks are mustering\./);
  });

  it('weariness of 60 or more adds the peace advice line, under 60 does not', () => {
    const tired = warHeadlines(w, events({ weariness: WEARINESS_PEACE_PRESSURE_AT }));
    expect(tired.some((h) => /People are tired of war\. Consider the next peace offer\./.test(h.text))).toBe(true);
    expect(warHeadlines(w, events({ weariness: 95 })).length).toBe(1);
    expect(warHeadlines(w, events({ weariness: WEARINESS_PEACE_PRESSURE_AT - 0.5 }))).toEqual([]);
    expect(warHeadlines(w, events({ weariness: 0 }))).toEqual([]);
  });

  it('two siege fires get a line each', () => {
    const h = warHeadlines(w, events({ siegeFires: [{ place: 'Eastgate' }, { place: 'Riverside' }] }));
    expect(SIEGE_FIRE_HEADLINE_MIN).toBe(3);
    expect(h.map((x) => x.text)).toEqual([
      expect.stringMatching(/^.*Siege fire in Eastgate\. Fire crews are on the way\.$/),
      expect.stringMatching(/^.*Siege fire in Riverside\. Fire crews are on the way\.$/),
    ]);
    expect(new Set(h.map((x) => x.id)).size).toBe(2);
  });

  it('three siege fires in one tick make one combined headline, not three', () => {
    const h = warHeadlines(
      w,
      events({ siegeFires: [{ place: 'Eastgate' }, { place: 'Eastgate' }, { place: 'Riverside' }] })
    );
    expect(h.length).toBe(1);
    expect(h[0].text).toMatch(/3 siege fires/);
    expect(h[0].text).toMatch(/Eastgate/);
    expect(h[0].text).toMatch(/Riverside/);
    expect(h[0].text).toMatch(/Fire crews are on the way\./);
  });

  it('ids are unique and stable for the same events', () => {
    const ev = events({
      warDeclaredOn: 'Sylvan',
      fallenVeterans: [
        { unitId: 1, place: 'Eastgate' },
        { unitId: 2, place: 'Eastgate' },
      ],
      weariness: 80,
      siegeFires: [{ place: 'Eastgate' }, { place: 'Eastgate' }],
    });
    const a = warHeadlines(w, ev);
    const b = warHeadlines(w, ev);
    expect(a.length).toBe(6);
    expect(new Set(a.map((h) => h.id)).size).toBe(a.length);
    expect(a.map((h) => h.id)).toEqual(b.map((h) => h.id));
    // No variable names leak into the text.
    for (const h of a) expect(h.text).not.toMatch(/weariness|unitId|siegeFires|undefined|NaN/);
  });

  it('copes with a missing event list', () => {
    expect(() => warHeadlines(w, { weariness: 0 } as unknown as WarNewsEvents)).not.toThrow();
  });

  it('the city ticker shows pending war news and does not clear it', () => {
    const before = generateCityHeadlines(w).filter((h) => h.id.startsWith('war-'));
    expect(before).toEqual([]);
    ctx.pendingWarNews = events({ fallenVeterans: [{ unitId: 7, place: 'Eastgate' }] });
    const after = generateCityHeadlines(w);
    expect(after.some((h) => /fell defending Eastgate\./.test(h.text))).toBe(true);
    expect(ctx.pendingWarNews).toBeDefined();
    ctx.pendingWarNews = undefined;
  });
});
