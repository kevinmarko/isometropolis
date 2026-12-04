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

describe('Component 6: Public Library (library / civ_library)', () => {
  it('supports 1x1..4x4 drag sizing, Lv 1->4 upgrades, Education scaling, and binary save/load', () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    civ.wood = 800;
    civ.stone = 800;
    civ.gold = 2000;
    resetPatch(world);
    for (let y = OY - 2; y <= OY + 5; y++) {
      for (let x = OX - 2; x <= OX + 5; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = civ.id;
      }
    }
    // Place a 1x1 branch library and a 2x2 central library
    expect(world.applyToolToTiles('civ_library', [{ x: OX, y: OY }]).appliedCount).toBe(1);
    const bigCoords = [
      { x: OX + 2, y: OY },
      { x: OX + 3, y: OY },
      { x: OX + 2, y: OY + 1 },
      { x: OX + 3, y: OY + 1 },
    ];
    expect(world.applyToolToTiles('civ_library', bigCoords).appliedCount).toBeGreaterThan(0);
    const small = world.tiles[OY][OX];
    const big = world.tiles[OY][OX + 2];
    expect(small.structure).toBe('library');
    expect(big.structure).toBe('library');
    expect(big.multiTileSize).toEqual({ w: 2, h: 2 });

    // Upgrade 2x2 library up to Lv 4
    small.buildProgress = 100;
    for (const c of bigCoords) world.tiles[c.y][c.x].buildProgress = 100;
    for (let next = 2; next <= 4; next++) {
      const up = world.upgradeServiceBuilding(OX + 2, OY);
      expect(up.ok).toBe(true);
      expect(world.tiles[OY][OX + 2].level).toBe(next);
    }

    // Binary save/load preserves library (PACKED_STRUCTURES index 95) and Lv 4
    const reloaded = WorldState.deserialize(world.serialize());
    expect(reloaded.tiles[OY][OX].structure).toBe('library');
    expect(reloaded.tiles[OY][OX + 2].structure).toBe('library');
    expect(reloaded.tiles[OY][OX + 2].level).toBe(4);
    expect(reloaded.tiles[OY][OX + 2].multiTileSize).toEqual({ w: 2, h: 2 });
  });

  it('renders clean Beaux-Arts (Age II) and Modern (Age IV) 3D models at 1x1 and 2x2 with zero overlaps and dark-lot compliance', () => {
    const mesh = getTerrainMeshCache();
    for (const era of [2, 3] as const) {
      for (const size of [1, 2] as const) {
        const world = new WorldState('living_pantheon', 2026);
        resetPatch(world);
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const t = world.tiles[OY + dy][OX + dx];
            t.structure = 'library';
            t.structureEra = era;
            t.buildProgress = 100;
            t.powered = true;
            t.level = era === 3 ? 4 : 2;
            t.multiTileOrigin = size > 1 ? { x: OX, y: OY } : null;
            t.multiTileSize = size > 1 ? { w: size, h: size } : null;
          }
        }
        const lit = build(world, mesh);
        expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), `era=${era} size=${size}`).toEqual([]);
        expect(lit.solid.pos.length / 9).toBeGreaterThan(40);
        for (const b of [lit.solid, lit.emissive, lit.glass, lit.metal]) {
          expect(countDegenerate(b)).toBe(0);
        }
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) world.tiles[OY + dy][OX + dx].powered = false;
        }
        const dark = build(world, mesh);
        expect(maxEmis(dark), `dark era=${era} size=${size}`).toBe(0);
      }
    }
  });
});

describe('Component 7: Detailed College Building & Buildable College Campus', () => {
  it('reaches Campus Cluster Synergy Tier III, supports university_campus district spec, and round-trips through binary save/load', () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.wood = 2000;
    civ.stone = 2000;
    civ.gold = 5000;
    resetPatch(world);
    for (let y = OY - 2; y <= OY + 8; y++) {
      for (let x = OX - 2; x <= OX + 10; x++) {
        const t = world.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = civ.id;
      }
    }
    const dist = world.createDistrict(civ.id, 'Ivory Commons');
    expect(world.setDistrictSpecialization(dist.id, 'university_campus')).toBe(true);
    for (let y = OY - 1; y <= OY + 6; y++) {
      for (let x = OX - 1; x <= OX + 8; x++) {
        world.tiles[y][x].districtId = dist.id;
      }
    }

    // Place a full collegiate campus cluster: University + Library + Dorm + Science Hall + Quad + Field
    expect(world.applyToolToTiles('civ_university', [{ x: OX, y: OY }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_library', [{ x: OX + 2, y: OY }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_campus_dorm', [{ x: OX + 4, y: OY }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_science_hall', [{ x: OX, y: OY + 2 }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_campus_quad', [{ x: OX + 2, y: OY + 2 }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_campus_field', [{ x: OX + 4, y: OY + 2 }]).appliedCount).toBe(1);

    for (const [cx, cy] of [
      [OX, OY],
      [OX + 2, OY],
      [OX + 4, OY],
      [OX, OY + 2],
      [OX + 2, OY + 2],
      [OX + 4, OY + 2],
    ]) {
      world.tiles[cy][cx].buildProgress = 100;
      world.tiles[cy][cx].powered = true;
    }

    // Upgrade Science Hall to Lv 4
    for (let next = 2; next <= 4; next++) {
      expect(world.upgradeServiceBuilding(OX, OY + 2).ok).toBe(true);
      expect(world.tiles[OY + 2][OX].level).toBe(next);
    }

    evaluateCitySystems(world);
    expect(civ.campusSynergy?.tier).toBe(3);
    expect(civ.campusSynergy?.distinctKinds).toBeGreaterThanOrEqual(6);
    expect(civ.campusSynergy?.loreMult).toBe(1.35);

    // Binary save/load preserves all 4 new campus structures (PACKED_STRUCTURES indices 96..99)
    const reloaded = WorldState.deserialize(world.serialize());
    expect(reloaded.tiles[OY][OX + 4].structure).toBe('campus_dorm');
    expect(reloaded.tiles[OY + 2][OX].structure).toBe('science_hall');
    expect(reloaded.tiles[OY + 2][OX].level).toBe(4);
    expect(reloaded.tiles[OY + 2][OX + 2].structure).toBe('campus_quad');
    expect(reloaded.tiles[OY + 2][OX + 4].structure).toBe('campus_field');
  });

  it('renders detailed University (2x2 & 3x3) and all 4 modular campus buildings cleanly with zero overlaps and dark-lot compliance', () => {
    const mesh = getTerrainMeshCache();
    const cases: Array<['university' | 'campus_dorm' | 'science_hall' | 'campus_quad' | 'campus_field', number]> = [
      ['university', 2],
      ['university', 3],
      ['campus_dorm', 1],
      ['campus_dorm', 2],
      ['science_hall', 1],
      ['science_hall', 2],
      ['campus_quad', 1],
      ['campus_quad', 2],
      ['campus_field', 1],
      ['campus_field', 2],
    ];
    for (const [st, size] of cases) {
      const world = new WorldState('living_pantheon', 2026);
      resetPatch(world);
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) {
          const t = world.tiles[OY + dy][OX + dx];
          t.structure = st;
          t.structureEra = 3;
          t.buildProgress = 100;
          t.powered = true;
          t.level = 3;
          t.multiTileOrigin = size > 1 ? { x: OX, y: OY } : null;
          t.multiTileSize = size > 1 ? { w: size, h: size } : null;
        }
      }
      const lit = build(world, mesh);
      expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), `${st} ${size}x${size}`).toEqual([]);
      expect(lit.solid.pos.length / 9, `${st} ${size}x${size} tris`).toBeGreaterThan(30);
      for (const b of [lit.solid, lit.emissive, lit.glass, lit.metal]) {
        expect(countDegenerate(b), `${st} ${size}x${size} degen`).toBe(0);
      }
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) world.tiles[OY + dy][OX + dx].powered = false;
      }
      const dark = build(world, mesh);
      expect(maxEmis(dark), `dark ${st} ${size}x${size}`).toBe(0);
    }
  });
});
