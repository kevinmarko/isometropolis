import { describe, expect, it } from 'vitest';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import indexHtml from '../../index.html?raw';
import { WorldState } from '../sim/engine.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { BRIDGE_KIND_DEFS } from '../sim/constants.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

describe('Milestone 3 — SimCity 3000 Road Planner, Bridges & Tunnels', () => {
  it('plans orthogonal L-bend (preserving flipBend), Shift 8-way lock, Alt block ring & true 45-degree diagonals', () => {
    const world = cachedWorldFromKey('default', () => new WorldState());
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
    const world = cachedWorldFromKey('default', () => new WorldState());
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
    const world = cachedWorldFromKey('default', () => new WorldState());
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

/**
 * Mountain tunnel regressions (2026-11-29). Before these fixes a tunnel could not be built from the UI at all (the
 * confirm dialog light-dismissed itself on the click that opened it), and bores that were built faced their portals
 * the wrong way, lacked road level/hp, could be half-demolished, and plain mountain roads became invisible "tunnels".
 */
describe('Mountain tunnels', () => {
  /** A flat elevation-1 strip along row `y` from x0..x1 with a mountain (elevation 3) over x = m0..m1. */
  function ridgeRow(world: WorldState, y: number, x0: number, x1: number, m0: number, m1: number): void {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.terrain = x >= m0 && x <= m1 ? 'mountain' : 'grass';
      t.elevation = x >= m0 && x <= m1 ? 3 : 1;
      t.structure = 'none';
      t.ownerCivId = null;
      t.tunnelTube = undefined;
      t.isTunnel = false;
    }
  }

  function freshWorld(): WorldState {
    const world = cachedWorldFromKey('default', () => new WorldState());
    world.infiniteMana = true;
    return world;
  }

  it('portals face outward (portalDir = open side) whichever way the player drags', () => {
    for (const reverse of [false, true]) {
      const world = freshWorld();
      ridgeRow(world, 25, 20, 27, 22, 24);
      const a = { x: 20, y: 25 };
      const b = { x: 27, y: 25 };
      const plan = world.planCorridor({ tool: 'civ_road', start: reverse ? b : a, end: reverse ? a : b });
      expect(plan.tunnelBores).toHaveLength(1);
      world.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_road' });
      const west = world.tiles[25][21].tunnelTube;
      const east = world.tiles[25][25].tunnelTube;
      expect(west?.isPortal).toBe(true);
      expect(east?.isPortal).toBe(true);
      expect(west?.portalDir).toBe(6); // opens west, toward the approach road
      expect(east?.portalDir).toBe(2); // opens east
      expect(west?.axis).toBe('EW');
      expect(world.tiles[25][23].tunnelTube?.isPortal).toBe(false);
      expect(world.tiles[25][23].tunnelTube?.groupId).toBe(west?.groupId);
    }
  });

  it('north–south bores get N/S portals', () => {
    const world = freshWorld();
    for (let y = 30; y <= 37; y++) {
      const t = world.tiles[y][40];
      t.terrain = y >= 32 && y <= 34 ? 'mountain' : 'grass';
      t.elevation = y >= 32 && y <= 34 ? 3 : 1;
      t.structure = 'none';
    }
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 30 }, end: { x: 40, y: 37 } });
    world.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_road' });
    expect(world.tiles[31][40].tunnelTube?.portalDir).toBe(0); // north portal opens north
    expect(world.tiles[35][40].tunnelTube?.portalDir).toBe(4); // south portal opens south
    expect(world.tiles[33][40].tunnelTube?.axis).toBe('NS');
  });

  it('tunnel roads are complete roads: level, hp and heading match the surface road they continue', () => {
    const world = freshWorld();
    ridgeRow(world, 25, 20, 27, 22, 24);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 20, y: 25 }, end: { x: 27, y: 25 } });
    const res = world.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_road' });
    expect(res.appliedCount).toBe(8); // every tile counted once, bore tiles included
    const surface = world.tiles[25][20];
    for (const x of [21, 23, 25]) {
      const t = world.tiles[25][x];
      expect(t.structure).toBe('road');
      expect(t.level).toBe(surface.level);
      expect(t.maxHp).toBe(surface.maxHp);
      expect(t.hp).toBe(t.maxHp);
      expect(t.roadDir).toBe(2);
      expect(t.isTunnel).toBe(true);
    }
    // The mountain itself is untouched overhead.
    expect(world.tiles[25][23].terrain).toBe('mountain');
    expect(world.tiles[25][23].elevation).toBe(3);
  });

  it('rail bores lay complete rail track with a rail tube', () => {
    const world = freshWorld();
    ridgeRow(world, 25, 20, 27, 22, 24);
    const plan = world.planCorridor({ tool: 'civ_rail', start: { x: 20, y: 25 }, end: { x: 27, y: 25 } });
    expect(plan.tunnelBores).toHaveLength(1);
    world.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_rail' });
    const t = world.tiles[25][23];
    expect(t.structure).toBe('rail_track');
    expect(t.tunnelTube?.kind).toBe('rail');
    expect(t.maxHp).toBeGreaterThan(0);
  });

  it('the Highway tool is never offered a bore it would not dig', () => {
    const world = freshWorld();
    ridgeRow(world, 25, 20, 27, 22, 24);
    const plan = world.planCorridor({ tool: 'civ_highway', start: { x: 20, y: 25 }, end: { x: 27, y: 25 } });
    expect(plan.tunnelBores).toHaveLength(0);
  });

  it('a road that only climbs onto a mountain (no far portal) is a visible surface mountain road, not a hidden tunnel', () => {
    const world = freshWorld();
    ridgeRow(world, 25, 20, 27, 22, 24);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 20, y: 25 }, end: { x: 23, y: 25 } });
    expect(plan.tunnelBores).toHaveLength(0);
    // Plain corridor drags commit through applyToolToTiles (see main.ts); the corridor path must agree with it.
    world.applyToolToTiles('civ_road', plan.coords);
    expect(world.tiles[25][22].structure).toBe('road');
    expect(world.tiles[25][22].isTunnel).toBeFalsy();
    expect(world.tiles[25][22].tunnelTube).toBeUndefined();

    const world2 = freshWorld();
    ridgeRow(world2, 25, 20, 27, 22, 24);
    const plan2 = world2.planCorridor({ tool: 'civ_road', start: { x: 20, y: 25 }, end: { x: 27, y: 25 } });
    world2.applyCorridorPlan(plan2, { approveTunnel: false, tool: 'civ_road' }); // bore declined
    expect(world2.tiles[25][23].structure).toBe('road');
    expect(world2.tiles[25][23].isTunnel).toBeFalsy();
  });

  it('bulldozing a bore tile leaves no mouthless tube: each surviving piece is mouthed at both ends', () => {
    const world = freshWorld();
    ridgeRow(world, 25, 18, 29, 21, 26); // a 6-tile mountain: portals at 20 and 27, interior 21..26
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 18, y: 25 }, end: { x: 29, y: 25 } });
    world.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_road' });
    world.applyToolToTiles('smite_clear', [{ x: 23, y: 25 }]);
    expect(world.tiles[25][23].tunnelTube).toBeUndefined();
    // Every remaining run of tube tiles starts and ends with a portal, and has none inside.
    const tubeXs = [];
    for (let x = 18; x <= 29; x++) if (world.tiles[25][x].tunnelTube) tubeXs.push(x);
    const runs: number[][] = [];
    for (const x of tubeXs) {
      const last = runs[runs.length - 1];
      if (last && last[last.length - 1] === x - 1) last.push(x);
      else runs.push([x]);
    }
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) {
      run.forEach((x, i) => {
        const isEnd = i === 0 || i === run.length - 1;
        expect(Boolean(world.tiles[25][x].tunnelTube?.isPortal)).toBe(isEnd);
      });
    }
  });

  it('re-laying road over a bore keeps it a tunnel', () => {
    const world = freshWorld();
    ridgeRow(world, 25, 20, 27, 22, 24);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 20, y: 25 }, end: { x: 27, y: 25 } });
    world.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_road' });
    const groupId = world.tiles[25][23].tunnelTube?.groupId;
    world.setRoadStyle('street');
    world.applyToolToTiles('civ_road', [
      { x: 22, y: 25 },
      { x: 23, y: 25 },
      { x: 24, y: 25 },
    ]);
    for (const x of [22, 23, 24]) {
      expect(world.tiles[25][x].tunnelTube?.groupId).toBe(groupId);
      expect(world.tiles[25][x].isTunnel).toBe(true);
    }
  });

  it('an L-shaped bore keeps a per-tile heading and outward portals', () => {
    const world = freshWorld();
    // Mountain block 22..24 x 25..27; the L-drag goes east along y=25 then south along x=24 inside the rock.
    for (let y = 23; y <= 30; y++) {
      for (let x = 19; x <= 27; x++) {
        const t = world.tiles[y][x];
        const m = x >= 22 && x <= 24 && y >= 25 && y <= 27;
        t.terrain = m ? 'mountain' : 'grass';
        t.elevation = m ? 3 : 1;
        t.structure = 'none';
      }
    }
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 20, y: 25 }, end: { x: 24, y: 29 } });
    expect(plan.tunnelBores).toHaveLength(1);
    world.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_road' });
    expect(world.tiles[25][21].tunnelTube?.portalDir).toBe(6); // west portal opens west
    expect(world.tiles[28][24].tunnelTube?.portalDir).toBe(4); // south portal opens south
    expect(world.tiles[25][22].tunnelTube?.axis).toBe('EW');
    expect(world.tiles[26][24].tunnelTube?.axis).toBe('NS');
  });

  it('build-confirmation dialogs do not light-dismiss on the click that opens them', () => {
    // The tunnel and bridge dialogs open from the drag's pointerup. With closedby="any" the browser's trailing click
    // from that same release counted as a click outside and closed them at once (returnValue ''): nothing was built.
    const html = indexHtml as string;
    for (const id of ['tunnel-confirm-dialog', 'bridge-picker-dialog']) {
      const tag = html.match(new RegExp(`<dialog id="${id}"[^>]*>`))?.[0] ?? '';
      expect(tag).toContain('closedby="closerequest"');
    }
  });
});
