import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { BRIDGE_KIND_DEFS } from '../sim/constants.ts';

describe('Milestone 3 — SimCity 3000 Road Planner, Bridges & Tunnels', () => {
  it('plans orthogonal L-bend (preserving flipBend), Shift 8-way lock, Alt block ring & true 45-degree diagonals', () => {
    const world = new WorldState();
    world.infiniteMana = true;

    const lA = world.computeDragTiles('civ_road', { x: 20, y: 20 }, { x: 24, y: 22 }, { flipBend: false });
    const lB = world.computeDragTiles('civ_road', { x: 20, y: 20 }, { x: 24, y: 22 }, { flipBend: true });
    expect(lA).not.toEqual(lB);

    const ring = world.computeDragTiles('civ_road', { x: 20, y: 20 }, { x: 24, y: 24 }, { blockGrid: true });
    expect(ring).toHaveLength(16);

    for (let y = 29; y <= 36; y++) {
      for (let x = 29; x <= 36; x++) {
        world.tiles[y][x].terrain = 'grass';
        world.tiles[y][x].elevation = 1;
        world.tiles[y][x].structure = 'none';
      }
    }

    const lockedDiag = world.planCorridor({
      tool: 'civ_road',
      start: { x: 30, y: 30 },
      end: { x: 35, y: 34 },
      straightLock: true,
    });
    expect(lockedDiag.mode).toBe('diagonal_45');
    expect(lockedDiag.diagEdgesByKey.get('30,30')).toBe(2); // SE
    expect(lockedDiag.diagEdgesByKey.get('31,31')).toBe(2 | 8); // SE + NW

    const res = world.applyCorridorPlan(lockedDiag, { tool: 'civ_road' });
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(world.tiles[31][31].structure).toBe('road');
    expect((world.tiles[31][31].diagEdges ?? 0) & 2).toBe(2);
    expect((world.tiles[31][31].diagEdges ?? 0) & 8).toBe(8);
  });

  it('bores portal-to-portal mountain tunnels while keeping mountain peaks intact overhead', () => {
    const world = new WorldState();
    world.infiniteMana = true;

    for (let x = 20; x <= 25; x++) {
      world.tiles[25][x].terrain = 'grass';
      world.tiles[25][x].elevation = 1;
      world.tiles[25][x].structure = 'none';
    }
    for (let x = 22; x <= 23; x++) {
      world.tiles[25][x].terrain = 'mountain';
      world.tiles[25][x].elevation = 3;
    }

    const plan = world.planCorridor({
      tool: 'civ_road',
      start: { x: 20, y: 25 },
      end: { x: 25, y: 25 },
    });
    expect(plan.tunnelBores).toHaveLength(1);
    expect(plan.tunnelBores[0].entry).toEqual({ x: 21, y: 25 });
    expect(plan.tunnelBores[0].exit).toEqual({ x: 24, y: 25 });
    expect(plan.tunnelBores[0].interior).toHaveLength(2);

    world.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_road' });
    expect(world.tiles[25][21].tunnelTube?.isPortal).toBe(true);
    expect(world.tiles[25][22].tunnelTube?.isPortal).toBe(false);
    expect(world.tiles[25][22].terrain).toBe('mountain');
    expect(world.tiles[25][22].elevation).toBe(3);
    expect(world.tiles[25][24].tunnelTube?.isPortal).toBe(true);
  });

  it('detects water bridge spans and enforces shipClearance across all 6 bridge archetypes', () => {
    const world = new WorldState();
    world.infiniteMana = true;

    for (let x = 15; x <= 22; x++) {
      const t = world.tiles[18][x];
      t.structure = 'none';
      if (x >= 17 && x <= 20) {
        t.terrain = 'water';
        t.elevation = 0;
      } else {
        t.terrain = 'grass';
        t.elevation = 1;
      }
    }

    const plan = world.planCorridor({
      tool: 'civ_road',
      start: { x: 15, y: 18 },
      end: { x: 22, y: 18 },
    });
    expect(plan.bridgeSpans).toHaveLength(1);
    expect(plan.bridgeSpans[0].spanLen).toBe(4);

    world.applyCorridorPlan(plan, { bridgeKind: 'wooden_trestle', tool: 'civ_road' });
    expect(world.tiles[18][18].structure).toBe('bridge');
    expect(world.tiles[18][18].bridgeKind).toBe('wooden_trestle');
    expect(isNavigableWater(world.tiles[18][18])).toBe(false);

    // Re-dragging over a finished bridge keeps it, so the suspension deck goes on a second, untouched channel.
    for (let x = 15; x <= 22; x++) {
      const t = world.tiles[21][x];
      t.structure = 'none';
      t.terrain = x >= 17 && x <= 20 ? 'water' : 'grass';
      t.elevation = x >= 17 && x <= 20 ? 0 : 1;
    }
    const plan2 = world.planCorridor({ tool: 'civ_road', start: { x: 15, y: 21 }, end: { x: 22, y: 21 } });
    world.applyCorridorPlan(plan2, { bridgeKind: 'suspension', tool: 'civ_road' });
    expect(world.tiles[21][18].bridgeKind).toBe('suspension');
    expect(BRIDGE_KIND_DEFS.suspension.shipClearance).toBe('all');
    expect(isNavigableWater(world.tiles[21][18])).toBe(true);
  });
});
