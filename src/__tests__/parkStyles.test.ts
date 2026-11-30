/**
 * Park & plaza styles (plazas-and-parks, 2026-11-30): placement stamps the chosen style, both save formats keep
 * it, each style applies its own smog / land-value trade-off, and every style renders finite geometry with
 * nothing emissive on an unlit lot (the dark-lot rule), at 1x1 and on a merged 2x2 lot.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { PARK_STYLES, PARK_STYLE_DEFS } from '../sim/constants.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import type { ParkStyle } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch } from './helpers/render3dProbe.ts';

/** A flat owned patch with a factory, and a park two tiles east of it; returns the tile between them. */
function smogArena(style: ParkStyle, factory = true): { world: WorldState; probe: { pollution?: number; landValue?: number } } {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.getChosenCiv();
  civ.wood = 500;
  civ.stone = 500;
  civ.gold = 500;
  const fx = 55, fy = 66;
  for (let y = fy - 3; y <= fy + 3; y++) {
    for (let x = fx - 3; x <= fx + 3; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.ownerCivId = civ.id;
    }
  }
  if (factory) {
    const f = world.tiles[fy][fx];
    f.structure = 'factory';
    f.buildProgress = 100;
  }
  world.setParkStyle(style);
  const res = world.applyToolToTiles('civ_park', [{ x: fx + 2, y: fy }]);
  expect(res.appliedCount).toBe(1);
  evaluateCitySystems(world);
  return { world, probe: world.tiles[fy][fx + 1] };
}

describe('park styles: sim', () => {
  it('stamps the chosen style on placement; classic stays unset like parks before styles', () => {
    for (const style of PARK_STYLES) {
      const { world } = smogArena(style);
      const park = world.tiles[66][57];
      expect(park.structure).toBe('park');
      expect(park.parkStyle).toBe(style === 'classic' ? undefined : style);
    }
  });

  it('keeps the style through both save formats', () => {
    const { world } = smogArena('market_square');
    const fromCompact = WorldState.deserialize(world.serialize());
    expect(fromCompact.tiles[66][57].parkStyle).toBe('market_square');
    const fresh = new WorldState('living_pantheon', 2026);
    fresh.restoreFromSnapshot(world.toSnapshot(), true);
    expect(fresh.tiles[66][57].parkStyle).toBe('market_square');
  });

  it('trades smog against land value per style (classic unchanged at -34 / +28)', () => {
    expect(PARK_STYLE_DEFS.classic).toMatchObject({ smog: -34, landValue: 28, radius: 3 });
    const classic = smogArena('classic').probe;
    const garden = smogArena('garden').probe;
    const square = smogArena('town_square').probe;
    // Next to a factory: green styles clean more air than classic, a paved square less
    expect(garden.pollution ?? 0).toBeLessThan(classic.pollution ?? 0);
    expect(square.pollution ?? 0).toBeGreaterThan(classic.pollution ?? 0);
    // Away from smog the paved civic square's prestige shows: more land value than classic, garden less.
    // (Beside the factory the square's weaker smog scrubbing can cancel that: a real trade-off, not a bug.)
    const lv = (s: ParkStyle): number => smogArena(s, false).probe.landValue ?? 0;
    expect(lv('town_square')).toBeGreaterThan(lv('classic'));
    expect(lv('garden')).toBeLessThan(lv('classic'));
  });
});

describe('park styles: render', () => {
  const mesh = getTerrainMeshCache();

  for (const style of PARK_STYLES) {
    for (const size of [1, 2] as const) {
      it(`${style} ${size}x${size}: finite, non-degenerate geometry; dark when unlit`, () => {
        const world = new WorldState('living_pantheon', 2026);
        resetPatch(world);
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const t = world.tiles[OY + dy][OX + dx];
            t.structure = 'park';
            t.parkStyle = style === 'classic' ? undefined : style;
            t.multiTileOrigin = size > 1 ? { x: OX, y: OY } : null;
            t.multiTileSize = size > 1 ? { w: size, h: size } : null;
          }
        }
        const lit = build(world, mesh);
        // No z-fighting (same guard as render3d_tier5_adversarial T5-01 runs on the showcase)
        expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal])).toEqual([]);
        const tris = lit.solid.pos.length / 9;
        expect(tris).toBeGreaterThan(20);
        for (const b of [lit.solid, lit.emissive, lit.glass, lit.metal]) {
          for (const v of b.pos) expect(Number.isFinite(v)).toBe(true);
          expect(countDegenerate(b)).toBe(0);
        }
        // Unpowered: nothing may glow
        for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) world.tiles[OY + dy][OX + dx].powered = false;
        const dark = build(world, mesh);
        expect(maxEmis(dark)).toBe(0);
      });
    }
  }

  it('styles look different from each other (distinct geometry per style)', () => {
    const counts = new Set<number>();
    for (const style of PARK_STYLES) {
      const world = new WorldState('living_pantheon', 2026);
      resetPatch(world);
      const t = world.tiles[OY][OX];
      t.structure = 'park';
      t.parkStyle = style === 'classic' ? undefined : style;
      counts.add(build(world, mesh).solid.pos.length);
    }
    expect(counts.size).toBe(PARK_STYLES.length);
  });
});
