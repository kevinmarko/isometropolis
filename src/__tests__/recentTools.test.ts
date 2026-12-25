/** Recent Tools in the Ctrl+K palette: kept in browser storage, which may be blocked, full of junk or from a newer build. */
import { describe, expect, it } from 'vitest';
import { RECENT_TOOLS_KEY, pushRecentTool, readRecentTools } from '../ui/recentTools.ts';

function store(initial?: string): { getItem(k: string): string | null; setItem(k: string, v: string): void; raw(): string | null } {
  let value: string | null = initial ?? null;
  return {
    getItem: (k) => (k === RECENT_TOOLS_KEY ? value : null),
    setItem: (k, v) => {
      if (k === RECENT_TOOLS_KEY) value = v;
    },
    raw: () => value,
  };
}

const blocked = {
  getItem(): string | null {
    throw new Error('SecurityError');
  },
  setItem(): void {
    throw new Error('QuotaExceededError');
  },
};

describe('recent tools', () => {
  it('blocked storage gives an empty list', () => {
    expect(readRecentTools(blocked)).toEqual([]);
    expect(readRecentTools(null)).toEqual([]);
    expect(() => pushRecentTool(blocked, 'civ_house')).not.toThrow();
    expect(() => pushRecentTool(null, 'civ_house')).not.toThrow();
  });

  it('unknown ids and bad JSON are dropped', () => {
    expect(readRecentTools(store('{nope'))).toEqual([]);
    expect(readRecentTools(store('{"a":1}'))).toEqual([]);
    expect(readRecentTools(store('["civ_house","civ_from_the_future",7,null,"toString","civ_road"]'))).toEqual([
      'civ_house',
      'civ_road',
    ]);
    expect(readRecentTools(store())).toEqual([]);
  });

  it('newest first, no repeats, at most 6', () => {
    const s = store();
    for (const t of ['civ_house', 'civ_road', 'civ_farm'] as const) pushRecentTool(s, t);
    expect(readRecentTools(s)).toEqual(['civ_farm', 'civ_road', 'civ_house']);
    expect(pushRecentTool(s, 'civ_house')).toEqual(['civ_house', 'civ_farm', 'civ_road']);
    for (const t of ['civ_park', 'civ_rail', 'civ_fire', 'civ_police'] as const) pushRecentTool(s, t);
    expect(readRecentTools(s)).toEqual(['civ_police', 'civ_fire', 'civ_rail', 'civ_park', 'civ_house', 'civ_farm']);
  });

  it('the idle modes are not remembered', () => {
    const s = store();
    for (const t of ['civ_house', 'inspect', 'pan', 'command_units'] as const) pushRecentTool(s, t);
    expect(readRecentTools(s)).toEqual(['civ_house']);
  });
});
