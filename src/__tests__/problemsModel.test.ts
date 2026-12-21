import { describe, expect, it } from 'vitest';
import type { BuildRecommendation } from '../sim/civAi.ts';
import { recommendSmartToolForTile } from '../sim/smartTools.ts';
import type { Coord, Tile, ToolId } from '../types.ts';
import {
  OUTLINE_RING_RADIUS,
  buildProblemGroups,
  createRuinLotCache,
  findRuinLots,
  formatToolCost,
  outlineKeys,
  ringTileKeys,
  stripEmoji,
  weakestServiceGap,
} from '../ui/problemsModel.ts';
import type { ProblemEntry, ProblemGroups } from '../ui/problemsModel.ts';

function grid(n: number): Tile[][] {
  const g: Tile[][] = [];
  for (let y = 0; y < n; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < n; x++) {
      row.push({
        x,
        y,
        terrain: 'grass',
        elevation: 1,
        structure: 'none',
        zone: 'none',
        onFire: 0,
        trafficLoad: 0,
        ownerCivId: 1,
      } as unknown as Tile);
    }
    g.push(row);
  }
  return g;
}

function ruin(g: Tile[][], x: number, y: number, extra: Partial<Tile> = {}): void {
  Object.assign(g[y][x], { structure: 'ruins', ruinKind: 'collapsed' }, extra);
}

function rec(id: string, priority: BuildRecommendation['priority'], extra: Partial<BuildRecommendation> = {}): BuildRecommendation {
  return {
    id,
    priority,
    icon: 'x',
    headline: `Headline ${id}`,
    detail: `Detail ${id}`,
    toolId: 'civ_road',
    buttonLabel: `Button ${id}`,
    ...extra,
  };
}

function groupsOf(recommendations: BuildRecommendation[], ruinLots: Coord[][] = [], smartToolFor: (c: Coord) => ToolId = () => 'smite_clear'): ProblemGroups {
  return buildProblemGroups({ recommendations, ruinLots, infiniteMana: false, smartToolFor });
}

const keysOf = (cs: readonly Coord[]): string[] => cs.map((c) => `${c.x},${c.y}`);

describe('problems model: grouping', () => {
  it('maps priority to severity and drops the filler', () => {
    const g = groupsOf([rec('a', 'critical'), rec('b', 'high'), rec('c', 'opportunity'), rec('thriving', 'opportunity')]);
    expect(g.urgent).toHaveLength(1);
    expect(g.soon).toHaveLength(1);
    expect(g.grow).toHaveLength(1);
    expect(g.urgent[0].severity).toBe('urgent');
    expect(g.soon[0].severity).toBe('soon');
    expect(g.grow[0].severity).toBe('grow');
    expect(g.badgeCount).toBe(2);
    expect(g.isEmpty).toBe(false);
  });

  it('is empty when only the filler is present', () => {
    const g = groupsOf([rec('thriving', 'opportunity')]);
    expect(g.isEmpty).toBe(true);
    expect(g.badgeCount).toBe(0);
    expect(g.urgent).toEqual([]);
    expect(g.soon).toEqual([]);
    expect(g.grow).toEqual([]);
    expect(g.rebuild).toEqual([]);
  });

  it('copies title, cause, label and focus; keeps selectAtFocus and problem', () => {
    const r = rec('health', 'critical', { focus: { x: 7, y: 9 }, problem: 'plague', selectAtFocus: true, toolId: 'civ_hospital' });
    const e = groupsOf([r]).urgent[0];
    expect(e.id).toBe('health');
    expect(e.title).toBe(r.headline);
    expect(e.cause).toBe(r.detail);
    expect(e.fixLabel).toBe(r.buttonLabel);
    expect(e.focus).toEqual({ x: 7, y: 9 });
    expect(e.problem).toBe('plague');
    expect(e.selectAtFocus).toBe(true);
    expect(e.toolId).toBe('civ_hospital');
  });

  it('leaves focus unset when the recommendation has no map spot', () => {
    const e = groupsOf([rec('commerce', 'opportunity')]).grow[0];
    expect(e.focus).toBeUndefined();
    expect(e.problem).toBeUndefined();
  });

  it('keeps the recommendation order inside each group', () => {
    const g = groupsOf([rec('a', 'high'), rec('b', 'critical'), rec('c', 'high'), rec('d', 'critical')]);
    expect(g.urgent.map((e) => e.id)).toEqual(['b', 'd']);
    expect(g.soon.map((e) => e.id)).toEqual(['a', 'c']);
  });

  it('puts the cost of the recommendation tool on each row, and none when mana is infinite', () => {
    const r = rec('a', 'critical', { toolId: 'civ_hospital' });
    const withCost = buildProblemGroups({ recommendations: [r], ruinLots: [], infiniteMana: false, smartToolFor: () => 'smite_clear' });
    const free = buildProblemGroups({ recommendations: [r], ruinLots: [], infiniteMana: true, smartToolFor: () => 'smite_clear' });
    expect(withCost.urgent[0].costText).not.toBe('');
    expect(free.urgent[0].costText).toBe('');
  });
});

describe('problems model: cost text', () => {
  it('formats cost', () => {
    expect(formatToolCost({ faithCost: 0, woodCost: 12, stoneCost: 14, goldCost: 8 }, false)).toBe('12 wood, 14 stone, 8 gold');
    expect(formatToolCost({ faithCost: 2, woodCost: 0, stoneCost: 0, goldCost: 0 }, false)).toBe('2 faith');
    expect(formatToolCost({ faithCost: 0, woodCost: 0, stoneCost: 0, goldCost: 0 }, false)).toBe('');
    expect(formatToolCost({ faithCost: 2, woodCost: 12, stoneCost: 14, goldCost: 8 }, true)).toBe('');
  });

  it('lists faith after the materials', () => {
    expect(formatToolCost({ faithCost: 3, woodCost: 0, stoneCost: 5, goldCost: 0 }, false)).toBe('5 stone, 3 faith');
  });
});

describe('problems model: ruin lots', () => {
  it('finds ruin lots', () => {
    const g = grid(12);
    ruin(g, 1, 1);
    ruin(g, 2, 1);
    ruin(g, 1, 2);
    ruin(g, 5, 5);
    // Each of these is left out: zoned land rebuilds on its own, another civ's land is not ours, ancient ruins have no ruinKind.
    ruin(g, 9, 9, { zone: 'residential' as Tile['zone'] });
    ruin(g, 10, 2, { ownerCivId: 2 });
    Object.assign(g[3][10], { structure: 'ruins' });
    const lots = findRuinLots(g, 1, { x: 0, y: 0 });
    expect(lots).toHaveLength(2);
    expect(lots[0]).toHaveLength(3);
    expect(lots[1]).toHaveLength(1);
    expect(lots[0][0]).toEqual({ x: 1, y: 1 });
    expect(keysOf(lots[0]).sort()).toEqual(['1,1', '1,2', '2,1']);
    expect(lots[1]).toEqual([{ x: 5, y: 5 }]);
  });

  it('sorts lots by their nearest tile to the origin point, and tiles nearest first', () => {
    const g = grid(12);
    ruin(g, 1, 1);
    ruin(g, 2, 1);
    ruin(g, 8, 8);
    ruin(g, 8, 7);
    ruin(g, 8, 6);
    const from = { x: 9, y: 4 };
    const lots = findRuinLots(g, 1, from);
    expect(lots[0][0]).toEqual({ x: 8, y: 6 });
    expect(keysOf(lots[0])).toEqual(['8,6', '8,7', '8,8']);
    expect(keysOf(lots[1])).toEqual(['2,1', '1,1']);
  });

  it('does not join ruins that only touch at a corner', () => {
    const g = grid(8);
    ruin(g, 2, 2);
    ruin(g, 3, 3);
    expect(findRuinLots(g, 1, { x: 0, y: 0 })).toHaveLength(2);
  });

  it('returns no lots for a map with no ruins', () => {
    expect(findRuinLots(grid(8), 1, { x: 0, y: 0 })).toEqual([]);
  });

  it('copes with one lot that fills a large map without recursion', () => {
    const g = grid(256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) ruin(g, x, y);
    const lots = findRuinLots(g, 1, { x: 128, y: 128 });
    expect(lots).toHaveLength(1);
    expect(lots[0]).toHaveLength(256 * 256);
    expect(lots[0][0]).toEqual({ x: 128, y: 128 });
  });

  it('ruin cache reuses within a window', () => {
    const g = grid(12);
    ruin(g, 1, 1);
    const cache = createRuinLotCache();
    const from = { x: 0, y: 0 };
    const first = cache.get(g, 1, from, 0);
    expect(cache.get(g, 1, from, 9)).toBe(first);
    const later = cache.get(g, 1, from, 10);
    expect(later).not.toBe(first);
    expect(later).toEqual(first);
    // A different civ inside the window is a fresh scan, not the old civ's lots.
    const other = cache.get(g, 2, from, 11);
    expect(other).not.toBe(later);
    expect(other).toEqual([]);
  });

  it('ruin cache drops a ruin the player cleared without waiting for the next scan', () => {
    const g = grid(12);
    ruin(g, 1, 1);
    ruin(g, 2, 1);
    ruin(g, 8, 8);
    const cache = createRuinLotCache();
    const from = { x: 0, y: 0 };
    expect(cache.get(g, 1, from, 5)).toHaveLength(2);
    // Same tick (a paused game): clearing one tile of a lot shrinks it, clearing the other lot's only tile removes it.
    Object.assign(g[1][2], { structure: 'none', ruinKind: undefined });
    Object.assign(g[8][8], { structure: 'none', ruinKind: undefined });
    const after = cache.get(g, 1, from, 5);
    expect(after).toEqual([[{ x: 1, y: 1 }]]);
    expect(cache.get(g, 1, from, 5)).toBe(after);
  });

  it('ruin cache honours its own window length', () => {
    const g = grid(8);
    const cache = createRuinLotCache(3);
    const first = cache.get(g, 1, { x: 0, y: 0 }, 100);
    expect(cache.get(g, 1, { x: 0, y: 0 }, 102)).toBe(first);
    expect(cache.get(g, 1, { x: 0, y: 0 }, 103)).not.toBe(first);
  });

  it('ruin cache rescans when the map is replaced or the tick count goes backwards', () => {
    const a = grid(8);
    ruin(a, 1, 1);
    const b = grid(8);
    const cache = createRuinLotCache();
    const from = { x: 0, y: 0 };
    const first = cache.get(a, 1, from, 50);
    const second = cache.get(b, 1, from, 51);
    expect(second).not.toBe(first);
    expect(second).toEqual([]);
    expect(cache.get(b, 1, from, 52)).toBe(second);
    // A save loaded mid-window restarts the tick count; the old window must not stay alive.
    expect(cache.get(b, 1, from, 2)).not.toBe(second);
  });
});

describe('problems model: rebuild rows', () => {
  it('ruin rows use the injected tool', () => {
    const g = groupsOf([], [[{ x: 3, y: 3 }, { x: 4, y: 3 }]], () => 'civ_fire');
    expect(g.rebuild).toHaveLength(1);
    const e = g.rebuild[0];
    expect(e.severity).toBe('rebuild');
    expect(e.focus).toEqual({ x: 3, y: 3 });
    expect(e.smartFixAt).toEqual({ x: 3, y: 3 });
    expect(e.toolId).toBe('civ_fire');
    expect(e.title).toContain('(3, 3)');
    expect(e.title).toBe('Ruined lot near (3, 3)');
    expect(e.cause).toBe('Rubble on land that is not zoned never clears on its own. Clear it, then build again.');
    expect(e.fixLabel).toBe('Clear ruins');
    expect(g.isEmpty).toBe(false);
  });

  it('ruin rows do not count toward the badge', () => {
    const g = groupsOf([], [[{ x: 3, y: 3 }]]);
    expect(g.badgeCount).toBe(0);
    expect(g.isEmpty).toBe(false);
  });

  it('asks smartToolFor about the nearest tile of each lot, and prices that tool', () => {
    const asked: string[] = [];
    const g = buildProblemGroups({
      recommendations: [],
      ruinLots: [[{ x: 2, y: 2 }, { x: 3, y: 2 }], [{ x: 9, y: 9 }]],
      infiniteMana: false,
      smartToolFor: (c) => {
        asked.push(`${c.x},${c.y}`);
        return 'smite_clear';
      },
    });
    expect(asked).toEqual(['2,2', '9,9']);
    expect(g.rebuild.map((e) => e.id)).toEqual(['rebuild-2-2', 'rebuild-9-9']);
    expect(new Set(g.rebuild.map((e) => e.id)).size).toBe(2);
  });

  it('skips an empty lot', () => {
    expect(groupsOf([], [[]]).rebuild).toEqual([]);
  });

  it('rebuild tool matches Smart Fix', () => {
    for (const excavated of [true, false]) {
      const g = grid(2);
      ruin(g, 1, 1, { onFire: 0, excavated } as Partial<Tile>);
      expect(recommendSmartToolForTile(g[1][1], 1).tool).toBe('smite_clear');
    }
    const g = grid(6);
    ruin(g, 4, 4, { onFire: 0 });
    const groups = buildProblemGroups({
      recommendations: [],
      ruinLots: findRuinLots(g, 1, { x: 0, y: 0 }),
      infiniteMana: false,
      smartToolFor: (c) => recommendSmartToolForTile(g[c.y][c.x], 1).tool,
    });
    expect(groups.rebuild[0].toolId).toBe('smite_clear');
  });
});

describe('problems model: outlines', () => {
  it('ring tiles', () => {
    const ring = ringTileKeys({ x: 5, y: 5 }, 1);
    for (const k of ['5,5', '4,5', '6,5', '5,4', '5,6']) expect(ring.has(k)).toBe(true);
    expect(ring.has('7,5')).toBe(false);
    expect(ring.has('6,6')).toBe(false);
    const corner = ringTileKeys({ x: 0, y: 0 }, 2);
    expect(corner.size).toBeGreaterThan(0);
    for (const k of corner) {
      const [x, y] = k.split(',').map(Number);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
    }
  });

  it('clips the ring at the far edge of the map too', () => {
    const edge = ringTileKeys({ x: 255, y: 255 }, 3);
    for (const k of edge) {
      const [x, y] = k.split(',').map(Number);
      expect(x).toBeLessThanOrEqual(255);
      expect(y).toBeLessThanOrEqual(255);
    }
    expect(edge.has('255,255')).toBe(true);
  });

  it('uses a Euclidean disc of the generic radius', () => {
    expect(OUTLINE_RING_RADIUS).toBe(6);
    const ring = ringTileKeys({ x: 20, y: 20 }, OUTLINE_RING_RADIUS);
    expect(ring.has('26,20')).toBe(true);
    expect(ring.has('27,20')).toBe(false);
    expect(ring.has('24,24')).toBe(true); // dx 4, dy 4: 32 <= 36
    expect(ring.has('25,24')).toBe(false); // dx 5, dy 4: 41 > 36, a square would include it
  });

  it('outline falls back to a ring', () => {
    const g = grid(12);
    expect(outlineKeys({ focus: { x: 5, y: 5 }, tiles: g, civId: 1 })).toEqual(ringTileKeys({ x: 5, y: 5 }, 6));
  });

  it('outlines the problem tiles when the row names a problem', () => {
    const g = grid(12);
    (g[5][5] as unknown as { plagueTimer: number }).plagueTimer = 5;
    (g[6][5] as unknown as { plagueTimer: number }).plagueTimer = 5;
    const keys = outlineKeys({ problem: 'plague', focus: { x: 5, y: 5 }, tiles: g, civId: 1 });
    expect([...keys].sort()).toEqual(['5,5', '5,6']);
  });
});

describe('problems model: weakest service gap', () => {
  const entry = (id: string): ProblemEntry => ({ id, severity: 'soon', title: id, cause: '', fixLabel: '', costText: '' });

  it('weakest service gap', () => {
    const g = groupsOf([]);
    g.soon.push(entry('service-fire'), entry('health'));
    expect(weakestServiceGap(g, 'fire')?.id).toBe('service-fire');
    expect(weakestServiceGap(g, 'health')?.id).toBe('health');
    expect(weakestServiceGap(g, 'all')?.id).toBe('service-fire');
    expect(weakestServiceGap(g, 'police')).toBeUndefined();
    expect(weakestServiceGap(g, 'education')).toBeUndefined();
  });

  it('with every service showing, picks the row with the most underserved residents', () => {
    const g = groupsOf([]);
    g.urgent.push(
      { ...entry('service-fire'), severity: 'urgent', underserved: 40 },
      { ...entry('service-police'), severity: 'urgent', underserved: 300 },
      { ...entry('service-education'), severity: 'urgent', underserved: 120 }
    );
    expect(weakestServiceGap(g, 'all')?.id).toBe('service-police');
  });

  it('still prefers a Fix now row over a worse Soon row', () => {
    const g = groupsOf([]);
    g.urgent.push({ ...entry('service-fire'), severity: 'urgent', underserved: 10 });
    g.soon.push({ ...entry('service-police'), underserved: 900 });
    expect(weakestServiceGap(g, 'all')?.id).toBe('service-fire');
  });

  it('carries the underserved count from the advisor into the row', () => {
    const g = groupsOf([rec('service-fire', 'high', { underserved: 75 })]);
    expect([...g.urgent, ...g.soon].find((e) => e.id === 'service-fire')?.underserved).toBe(75);
  });

  it('looks in urgent before soon, and ignores growth and rebuild rows', () => {
    const g = groupsOf([]);
    g.grow.push(entry('service-police'));
    g.rebuild.push(entry('service-police'));
    expect(weakestServiceGap(g, 'police')).toBeUndefined();
    g.soon.push(entry('service-fire'));
    g.urgent.push(entry('health'));
    expect(weakestServiceGap(g, 'all')?.id).toBe('health');
  });

  it('finds a health gap listed as a service row too', () => {
    const g = groupsOf([]);
    g.soon.push(entry('service-health'));
    expect(weakestServiceGap(g, 'health')?.id).toBe('service-health');
    expect(weakestServiceGap(g, 'all')?.id).toBe('service-health');
  });

  it('is undefined for "all" when no row is a service gap', () => {
    const g = groupsOf([rec('commerce', 'opportunity'), rec('roads', 'critical')]);
    expect(weakestServiceGap(g, 'all')).toBeUndefined();
  });
});

describe('stripEmoji', () => {
  it('removes pictographs and joiners and tidies the spacing', () => {
    expect(stripEmoji('🌾 Build Farm')).toBe('Build Farm');
    expect(stripEmoji('🏭 Add Jobs')).toBe('Add Jobs');
    expect(stripEmoji('Fire 🚒 Station')).toBe('Fire Station');
    expect(stripEmoji('👨‍👩‍👧 Families')).toBe('Families');
    expect(stripEmoji('⚠️ Power')).toBe('Power');
    expect(stripEmoji('🇬🇧 Flag 1️⃣ Key')).toBe('Flag 1 Key');
  });

  it('leaves digits, punctuation, # and * alone', () => {
    expect(stripEmoji('Gold 13,302 (+5.1/t)')).toBe('Gold 13,302 (+5.1/t)');
    expect(stripEmoji('#1 * Tight Food (-81.2/t)')).toBe('#1 * Tight Food (-81.2/t)');
  });

  it('gives rows with no emoji in the title or fix label', () => {
    const g = groupsOf([rec('food', 'critical', { headline: '🌾 Tight Food (-81.2/t)', buttonLabel: '🌾 Build Farm' })]);
    expect(g.urgent[0].title).toBe('Tight Food (-81.2/t)');
    expect(g.urgent[0].fixLabel).toBe('Build Farm');
  });
});
