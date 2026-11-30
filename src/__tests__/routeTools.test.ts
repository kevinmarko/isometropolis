import { describe, expect, it, vi } from 'vitest';
import {
  applyStopEdit,
  candidateStopsForLine,
  renderRouteViewHtml,
  renderStopEditorHtml,
  selectionFlows,
} from '../render/routeQuery.ts';
import type { Tile } from '../types.ts';

function grid(n = 40): Tile[][] {
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => ({ x, y, structure: 'none', level: 1 }) as unknown as Tile)
  );
}

function flow(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  trips: number,
  mode = 'car',
  path: Array<{ x: number; y: number }> = []
) {
  return {
    origin: { x: ox, y: oy },
    dest: { x: dx, y: dy },
    category: 'commute',
    primaryMode: mode,
    trips,
    travelMin: 9,
    path,
  };
}

function index(flows: ReturnType<typeof flow>[]) {
  const m = new Map<string, ReturnType<typeof flow>[]>();
  for (const f of flows) {
    for (const c of [f.origin, f.dest]) {
      const k = `${c.x},${c.y}`;
      m.set(k, [...(m.get(k) ?? []), f]);
    }
  }
  return m;
}

describe('selectionFlows', () => {
  it('building selection keeps flows within footprint+2, top trips first', () => {
    const tiles = grid();
    tiles[10][10].structure = 'house';
    const near = flow(11, 11, 30, 30, 5);
    const big = flow(25, 25, 12, 10, 50, 'bus');
    const far = flow(20, 20, 30, 30, 99);
    const rows = selectionFlows({ tiles, odFlowIndex: index([near, big, far]) } as never, tiles[10][10]);
    expect(rows.map((r) => r.trips)).toEqual([50, 5]);
    expect(rows[0].direction).toBe('in');
    expect(rows[1].direction).toBe('out');
  });

  it('road selection keeps only flows whose path crosses the tile', () => {
    const tiles = grid();
    tiles[5][8].structure = 'road';
    const through = flow(1, 5, 20, 5, 7, 'car', [
      { x: 7, y: 5 },
      { x: 8, y: 5 },
      { x: 9, y: 5 },
    ]);
    const miss = flow(1, 6, 20, 6, 30, 'car', [{ x: 8, y: 6 }]);
    const rows = selectionFlows({ tiles, odFlowIndex: index([through, miss]) } as never, tiles[5][8]);
    expect(rows).toHaveLength(1);
    expect(rows[0].direction).toBe('through');
    expect(rows[0].trips).toBe(7);
  });

  it('road html shows load, capacity and bottleneck delay', () => {
    const tiles = grid();
    const t = tiles[5][8];
    t.structure = 'road';
    t.trafficLoad = 64;
    t.bottleneckDelaySec = 12;
    const html = renderRouteViewHtml({ tiles, odFlowIndex: new Map() } as never, t);
    expect(html).toContain('64%');
    expect(html).toContain('12s');
    expect(html).toMatch(/Capacity <strong>\d+<\/strong>/);
  });
});

describe('stop editing', () => {
  const line = {
    id: 'L1',
    from: { x: 0, y: 5 },
    to: { x: 30, y: 5 },
    path: Array.from({ length: 31 }, (_, x) => ({ x, y: 5 })),
    stops: [
      { x: 10, y: 5 },
      { x: 20, y: 5 },
    ],
  };

  it('add inserts in path order, remove and reorder', () => {
    expect(applyStopEdit(line, { kind: 'add', stop: { x: 15, y: 6 } })).toEqual([
      { x: 10, y: 5 },
      { x: 15, y: 6 },
      { x: 20, y: 5 },
    ]);
    expect(applyStopEdit(line, { kind: 'remove', index: 0 })).toEqual([{ x: 20, y: 5 }]);
    expect(applyStopEdit(line, { kind: 'move', index: 0, delta: 1 })).toEqual([
      { x: 20, y: 5 },
      { x: 10, y: 5 },
    ]);
    expect(applyStopEdit(line, { kind: 'move', index: 0, delta: -1 })).toBeNull();
    expect(applyStopEdit(line, { kind: 'add', stop: { x: 10, y: 5 } })).toBeNull();
  });

  it('candidates are stops within 2 tiles of the path, excluding existing anchors', () => {
    const tiles = grid();
    tiles[7][15].hasBusStop = true; // 2 below path
    tiles[9][15].hasBusStop = true; // 4 below: too far
    tiles[5][10].hasBusStop = true; // existing stop
    tiles[4][25].structure = 'metro_station';
    const c = candidateStopsForLine(line, tiles);
    expect(c).toContainEqual({ x: 15, y: 7 });
    expect(c).toContainEqual({ x: 25, y: 4 });
    expect(c).not.toContainEqual({ x: 15, y: 9 });
    expect(c).not.toContainEqual({ x: 10, y: 5 });
  });

  it('applied edits go to updateTransitLine as the new stops', () => {
    const update = vi.fn().mockReturnValue(true);
    const next = applyStopEdit(line, { kind: 'remove', index: 1 });
    update(line.id, { stops: next });
    expect(update).toHaveBeenCalledWith('L1', { stops: [{ x: 10, y: 5 }] });
  });

  it('renders boardings and tripRiders only when present', () => {
    const tiles = grid();
    const without = renderStopEditorHtml(line, tiles);
    expect(without).not.toContain('data-stop-boardings');
    expect(without).not.toContain('data-trip-riders');
    expect(without).toContain('type="button"');
    expect(without).toContain('aria-label="Remove stop 1');
    const withData = renderStopEditorHtml(
      { ...line, tripRiders: 42, stopBoardings: [{ x: 10, y: 5, boardings: 17 }] },
      tiles
    );
    expect(withData).toContain('17 boardings/day');
    expect(withData).toContain('42 trip riders/day');
    expect((withData.match(/data-stop-boardings/g) ?? []).length).toBe(1);
  });
});
