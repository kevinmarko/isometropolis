/** The stamp ghost's geometry is pure data (no WebGL), so it is checked directly. */
import { describe, expect, it } from 'vitest';
import { FILL_SUB } from '../render3d/smartFixMark3d.ts';
import {
  GHOST_COLORS,
  buildBlueprintGhostGeometry,
  type GhostInput,
  type GhostState,
} from '../render3d/blueprintGhost3d.ts';

const flat = (): number => 2;
const VERTS_PER_TILE = (FILL_SUB + 1) * (FILL_SUB + 1);

function tiles(states: GhostState[]): GhostInput {
  return { tiles: states.map((state, i) => ({ x: 10 + i, y: 5, state })), outline: null };
}

describe('blueprint ghost geometry', () => {
  it('gives empty buffers for no input, no tiles, and an empty list', () => {
    for (const input of [null, { tiles: [], outline: null }] as Array<GhostInput | null>) {
      const g = buildBlueprintGhostGeometry(input, flat);
      expect(g.fillPositions).toHaveLength(0);
      expect(g.linePositions).toHaveLength(0);
      expect(g.tileCount).toBe(0);
      expect(g.edgeCount).toBe(0);
    }
  });

  it('builds one patch per tile and counts ok and blocked tiles', () => {
    const g = buildBlueprintGhostGeometry(tiles(['ok', 'ok', 'blocked', 'noop']), flat);
    expect(g.tileCount).toBe(4);
    expect(g.okCount).toBe(2);
    expect(g.blockedCount).toBe(1);
    expect(g.fillPositions.length).toBe(4 * VERTS_PER_TILE * 3);
    expect(g.fillColors.length).toBe(g.fillPositions.length);
    expect(g.fillIndices.length).toBe(4 * FILL_SUB * FILL_SUB * 6);
    expect(Math.max(...g.fillIndices)).toBeLessThan(g.fillPositions.length / 3);
  });

  it('paints each state its own colour, with blocked tiles red', () => {
    const g = buildBlueprintGhostGeometry(tiles(['ok', 'blocked']), flat);
    const ok = g.fillColors.slice(0, 3);
    const blocked = g.fillColors.slice(VERTS_PER_TILE * 3, VERTS_PER_TILE * 3 + 3);
    expect(ok).toEqual([...GHOST_COLORS.ok]);
    expect(blocked).toEqual([...GHOST_COLORS.blocked]);
    expect(blocked[0]).toBeGreaterThan(blocked[1]);
    expect(blocked[0]).toBeGreaterThan(blocked[2]);
  });

  it('takes heights from the sampler, so the ghost follows hills', () => {
    const slope = (x: number): number => x * 0.5;
    const g = buildBlueprintGhostGeometry(tiles(['ok']), slope);
    for (let v = 0; v < g.fillPositions.length; v += 3) {
      expect(g.fillPositions[v + 1]).toBeCloseTo(g.fillPositions[v] * 0.5, 6);
    }
  });

  it('draws one outline around the whole rectangle, even where tiles are missing', () => {
    const g = buildBlueprintGhostGeometry(
      { tiles: [{ x: 10, y: 5, state: 'ok' }], outline: { x: 10, y: 5, w: 3, h: 2 } },
      flat
    );
    expect(g.edgeCount).toBe(2 * (3 + 2)); // the perimeter of a 3x2 box
    expect(g.lineIndices.length).toBe(g.edgeCount * FILL_SUB * 6);
  });

  it('without an outline, outlines the painted tiles, and a tile listed twice is drawn once', () => {
    const g = buildBlueprintGhostGeometry(
      {
        tiles: [
          { x: 1, y: 1, state: 'ok' },
          { x: 1, y: 1, state: 'blocked' },
          { x: 2, y: 1, state: 'ok' },
        ],
        outline: null,
      },
      flat
    );
    expect(g.tileCount).toBe(2);
    expect(g.edgeCount).toBe(6); // a 2x1 strip
  });
});
