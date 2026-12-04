import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch } from './helpers/render3dProbe.ts';

describe('Component 5: Coastal Beaches & Beach Boardwalks', () => {
  it('terra_beach sculpts coastal land and shallow water into level-1 golden sand beaches', () => {
    const world = new WorldState('living_pantheon', 2026);
    world.infiniteMana = true;
    const tx = 48;
    const ty = 48;
    const landTile = world.tiles[ty][tx];
    landTile.elevation = 2;
    landTile.terrain = 'forest';
    landTile.structure = 'none';
    landTile.resourceNode = 'timber';
    landTile.resourceAmount = 80;

    const waterTile = world.tiles[ty][tx + 1];
    waterTile.elevation = 0;
    waterTile.terrain = 'water';
    waterTile.structure = 'none';

    const res = world.applyToolToTiles('terra_beach', [
      { x: tx, y: ty },
      { x: tx + 1, y: ty },
    ]);
    expect(res.appliedCount).toBe(2);
    expect(landTile.elevation).toBe(1);
    expect(landTile.terrain).toBe('sand');
    expect(landTile.resourceNode).toBe('none');
    expect(waterTile.elevation).toBe(1);
    expect(waterTile.terrain).toBe('sand');
  });

  it('beach_boardwalk boosts coastal Land Value & Tourism and renders a clean pleasure pier on water edges', () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    civ.wood = 500;
    civ.stone = 500;
    civ.gold = 500;
    resetPatch(world);

    // Sculpt a beach with water immediately to the south (+Z / +Y)
    for (let dx = -1; dx <= 2; dx++) {
      const sand = world.tiles[OY][OX + dx];
      sand.elevation = 1;
      sand.terrain = 'sand';
      sand.ownerCivId = civ.id;
      const sea = world.tiles[OY + 1][OX + dx];
      sea.elevation = 0;
      sea.terrain = 'water';
      sea.structure = 'none';
      const inland = world.tiles[OY - 1][OX + dx];
      inland.elevation = 1;
      inland.terrain = 'grass';
      inland.ownerCivId = civ.id;
    }

    world.setParkStyle('beach_boardwalk');
    const placed = world.applyToolToTiles('civ_park', [
      { x: OX, y: OY },
      { x: OX + 1, y: OY },
    ]);
    expect(placed.appliedCount).toBeGreaterThan(0);
    expect(world.tiles[OY][OX].parkStyle).toBe('beach_boardwalk');

    evaluateCitySystems(world);
    expect(civ.tourism?.culturalAppealScore ?? 0).toBeGreaterThanOrEqual(12);
    expect(world.tiles[OY - 1][OX].landValue ?? 0).toBeGreaterThan(55);

    // Coastal 2x1 beach boardwalk + pier renders cleanly with zero overlaps and obeys dark-lot rule
    const mesh = getTerrainMeshCache();
    const lit = build(world, mesh);
    expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal])).toEqual([]);
    for (const b of [lit.solid, lit.emissive, lit.glass, lit.metal]) {
      expect(countDegenerate(b)).toBe(0);
    }
    world.tiles[OY][OX].powered = false;
    world.tiles[OY][OX + 1].powered = false;
    const dark = build(world, mesh);
    expect(maxEmis(dark)).toBe(0);
  });
});
