/**
 * Player-visible text for the living city: news ticker lines about closing businesses and leaving residents, and the
 * inspector card for a closed (vacant) building. Pure text builders, so no DOM or world is needed.
 */
import { describe, expect, it } from 'vitest';
import {
  CLOSURE_LINE_COOLDOWN_TICKS,
  CLOSURE_LINE_MIN_CLOSED,
  CLOSURE_LINE_SHOW_TICKS,
  buildLivingCityHeadlines,
  type LivingCityPlace,
} from '../sim/newsTicker.ts';
import { vacantBuildingNotice } from '../sim/vacancy.ts';
import type { Tile } from '../types.ts';

const BANNED = /vacantSince|blightLevel|missingUtility|undefined|NaN|\[object|null/;

function place(over: Partial<LivingCityPlace> = {}): LivingCityPlace {
  return { id: 3, name: 'Old Harbour', closedShops: 0, closedFactories: 0, ...over };
}

function run(
  cooldown: Map<string, number>,
  tick: number,
  places: LivingCityPlace[],
  extra: { residentsLeaving?: boolean; disastersOn?: boolean } = {}
) {
  return buildLivingCityHeadlines({
    tick,
    places,
    residentsLeaving: extra.residentsLeaving ?? false,
    disastersOn: extra.disastersOn ?? true,
    cooldown,
  });
}

describe('closing-business ticker lines', () => {
  it('stays quiet below the threshold', () => {
    const lines = run(new Map(), 100, [place({ closedShops: CLOSURE_LINE_MIN_CLOSED - 1 })]);
    expect(lines).toEqual([]);
  });

  it('says shops are closing, names the district and what to build, once per cooldown window', () => {
    const cd = new Map<string, number>();
    const shops = place({ closedShops: CLOSURE_LINE_MIN_CLOSED });

    const first = run(cd, 100, [shops]);
    expect(first).toHaveLength(1);
    expect(first[0].text).toContain('Shops are closing in Old Harbour');
    expect(first[0].text).toMatch(/Add homes, parks or transit/);

    // Still on screen, with the same id, while the show window lasts.
    const again = run(cd, 100 + CLOSURE_LINE_SHOW_TICKS - 1, [shops]);
    expect(again.map((h) => h.id)).toEqual(first.map((h) => h.id));

    // Gone for the rest of the cooldown, even though the shops are still closed.
    expect(run(cd, 100 + CLOSURE_LINE_SHOW_TICKS + 5, [shops])).toEqual([]);
    expect(run(cd, 100 + CLOSURE_LINE_COOLDOWN_TICKS - 1, [shops])).toEqual([]);

    // After the cooldown it may speak again.
    const later = run(cd, 100 + CLOSURE_LINE_COOLDOWN_TICKS + 1, [shops]);
    expect(later).toHaveLength(1);
  });

  it('keeps separate cooldowns per district', () => {
    const cd = new Map<string, number>();
    const a = place({ id: 1, name: 'Old Harbour', closedShops: 3 });
    const b = place({ id: 2, name: 'Mill Row', closedShops: 3 });
    expect(run(cd, 100, [a])).toHaveLength(1);
    const both = run(cd, 100 + CLOSURE_LINE_SHOW_TICKS + 10, [a, b]);
    expect(both).toHaveLength(1);
    expect(both[0].text).toContain('Mill Row');
  });

  it('uses different wording for factories than for shops', () => {
    const shop = run(new Map(), 100, [place({ closedShops: 3 })])[0];
    const factory = run(new Map(), 100, [place({ closedFactories: 3 })])[0];
    expect(factory.text).toContain('Factories are closing in Old Harbour');
    expect(factory.text).toMatch(/supplies or workers/);
    expect(factory.text).toMatch(/roads to farms and mines/);
    expect(factory.text).not.toBe(shop.text);
    expect(factory.id).not.toBe(shop.id);
  });
});

describe('residents-leaving ticker line', () => {
  it('names the district and gives general advice when the cause is unclear', () => {
    const lines = run(new Map(), 50, [place({ homes: 20 })], { residentsLeaving: true });
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toContain('Residents are leaving Old Harbour');
    expect(lines[0].text).toMatch(/police|clinic|parks/);
  });

  it('points at crime or pollution when the data says so', () => {
    const crime = run(new Map(), 50, [place({ homes: 20, homeUnsafePct: 90, homeSmog: 5 })], {
      residentsLeaving: true,
    })[0];
    expect(crime.text).toMatch(/crime/i);
    expect(crime.text).toMatch(/police/i);

    const smog = run(new Map(), 50, [place({ homes: 20, homeUnsafePct: 5, homeSmog: 70 })], {
      residentsLeaving: true,
    })[0];
    expect(smog.text).toMatch(/pollution|smog/i);
    expect(smog.text).toMatch(/park/i);
  });

  it('blames the worst district when several have homes', () => {
    const lines = run(
      new Map(),
      50,
      [
        place({ id: 1, name: 'Greenfield', homes: 30, homeUnsafePct: 0, homeSmog: 0 }),
        place({ id: 2, name: 'Cinder Row', homes: 30, homeUnsafePct: 80, homeSmog: 60 }),
      ],
      { residentsLeaving: true }
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toContain('Cinder Row');
  });

  it('is silent when nobody is leaving', () => {
    expect(run(new Map(), 50, [place({ homes: 20, homeUnsafePct: 90 })])).toEqual([]);
  });

  it('repeats only after its cooldown', () => {
    const cd = new Map<string, number>();
    const p = place({ homes: 20 });
    expect(run(cd, 50, [p], { residentsLeaving: true })).toHaveLength(1);
    expect(run(cd, 50 + CLOSURE_LINE_SHOW_TICKS + 1, [p], { residentsLeaving: true })).toEqual([]);
    expect(run(cd, 50 + CLOSURE_LINE_COOLDOWN_TICKS + 1, [p], { residentsLeaving: true })).toHaveLength(1);
  });
});

describe('blight wording respects the disasters toggle', () => {
  it('never says blight when disasters are off', () => {
    const p = place({ closedShops: 4, closedFactories: 4, homes: 20, blightPct: 80, homeUnsafePct: 0, homeSmog: 0 });
    const lines = run(new Map(), 10, [p], { residentsLeaving: true, disastersOn: false });
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l.text).not.toMatch(/blight/i);
  });

  it('may blame run-down blighted homes when disasters are on', () => {
    const p = place({ homes: 20, blightPct: 80, homeUnsafePct: 0, homeSmog: 0 });
    const lines = run(new Map(), 10, [p], { residentsLeaving: true, disastersOn: true });
    expect(lines[0].text).toMatch(/blight/i);
  });
});

describe('every line is plain language', () => {
  it('has no internal names, undefined or NaN', () => {
    const cd = new Map<string, number>();
    const lines = run(
      cd,
      10,
      [
        place({ closedShops: 5, closedFactories: 5, homes: 10, homeUnsafePct: Number.NaN, homeSmog: undefined }),
        place({ id: 9, name: 'Mill Row', closedShops: 3, homes: 10, homeSmog: 80, blightPct: 90 }),
      ],
      { residentsLeaving: true }
    );
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) {
      expect(l.text).not.toMatch(BANNED);
      expect(l.text.length).toBeGreaterThan(20);
      expect(l.text.length).toBeLessThan(220);
    }
  });
});

function tile(over: Partial<Tile>): Tile {
  return {
    x: 10,
    y: 10,
    structure: 'market',
    vacantSince: 100,
    buildProgress: 100,
    ...over,
  } as unknown as Tile;
}

describe('vacant building inspector notice', () => {
  it('is null for an occupied building', () => {
    expect(vacantBuildingNotice(tile({ vacantSince: undefined }))).toBeNull();
  });

  it('says Closed, gives a reason and a fix, and promises reopening or replacement', () => {
    const text = vacantBuildingNotice(tile({}))!;
    expect(text).toMatch(/^Closed: /);
    expect(text).toMatch(/customers/i);
    expect(text).toMatch(/Build|Add/);
    expect(text).toMatch(/reopen|replaced/);
    expect(text).not.toMatch(BANNED);
  });

  it('picks the reason from the lot', () => {
    const noRoad = vacantBuildingNotice(tile({ missingUtility: 'road' }))!;
    expect(noRoad).toMatch(/road/i);

    const noWorkers = vacantBuildingNotice(tile({ missingUtility: 'job' }))!;
    expect(noWorkers).toMatch(/workers|jobs/i);
    expect(noWorkers).toMatch(/homes/i);

    const factory = vacantBuildingNotice(tile({ structure: 'factory' }))!;
    expect(factory).toMatch(/supplies|workers/i);
    expect(factory).toMatch(/roads to farms and mines|homes/i);

    for (const t of [noRoad, noWorkers, factory]) {
      expect(t).toMatch(/^Closed: /);
      expect(t).toMatch(/reopen|replaced/);
      expect(t).not.toMatch(BANNED);
    }
  });
});
