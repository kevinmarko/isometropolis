import { describe, expect, it } from 'vitest';
import type { StructureType, Tile } from '../types.ts';
import { armoryAttackMult, computeArmorySupply } from '../sim/war/armorySupply.ts';

function makeTile(x: number, y: number): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    moisture: 0.5,
    fertility: 0.5,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId: null,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 0,
    maxHp: 0,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: 0,
  };
}

interface Placement {
  structure: StructureType;
  x: number;
  y: number;
  owner: number | null;
  extra?: Partial<Tile>;
}

function b(structure: StructureType, x: number, y: number, owner: number | null, extra?: Partial<Tile>): Placement {
  return { structure, x, y, owner, extra };
}

const SIZE = 48;

/** tiles[y][x], SIZE x SIZE grass grid with the given buildings placed. */
function grid(placements: Placement[]): Tile[][] {
  const tiles: Tile[][] = [];
  for (let y = 0; y < SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < SIZE; x++) row.push(makeTile(x, y));
    tiles.push(row);
  }
  for (const p of placements) {
    const t = tiles[p.y][p.x];
    t.structure = p.structure;
    t.ownerCivId = p.owner;
    if (p.extra) Object.assign(t, p.extra);
  }
  return tiles;
}

describe('computeArmorySupply', () => {
  it('is 1 when the civ has no military buildings', () => {
    expect(computeArmorySupply(grid([]), 1)).toBe(1);
    expect(computeArmorySupply(grid([b('factory', 5, 5, 1)]), 1)).toBe(1);
  });

  it('counts barracks with a working processor within 12 tiles (a forge supplies itself)', () => {
    // barracks@2,2 is 4 from the forge@6,6 (a forge is a processor) -> supplied
    // barracks@40,40 has nothing within 12 -> not supplied
    // forge@6,6 is itself a working processor -> supplied
    const g = grid([b('barracks', 2, 2, 1), b('barracks', 40, 40, 1), b('forge', 6, 6, 1)]);
    expect(computeArmorySupply(g, 1)).toBeCloseTo(2 / 3);
  });

  it('an own factory or an unowned warehouse counts as a supplier', () => {
    const g = grid([b('barracks', 10, 10, 1), b('citadel', 30, 30, 1), b('factory', 14, 10, 1), b('warehouse', 33, 27, null)]);
    expect(computeArmorySupply(g, 1)).toBe(1);
  });

  it("an enemy civ's factory across the front does not arm your barracks", () => {
    const g = grid([b('barracks', 10, 10, 1), b('factory', 14, 10, 2)]);
    expect(computeArmorySupply(g, 1)).toBe(0);
  });

  it('a processor in stockout does not count', () => {
    const g = grid([b('barracks', 2, 2, 1), b('barracks', 40, 40, 1), b('factory', 6, 6, 1, { stockout: true })]);
    expect(computeArmorySupply(g, 1)).toBe(0);
  });

  it('a processor under blockade does not count', () => {
    const g = grid([b('barracks', 2, 2, 1), b('barracks', 20, 20, 1), b('factory', 6, 6, 1, { blockaded: true }), b('warehouse', 22, 22, 1)]);
    expect(computeArmorySupply(g, 1)).toBeCloseTo(1 / 2);
  });

  it('a forge in stockout does not supply itself', () => {
    const g = grid([b('forge', 6, 6, 1, { stockout: true })]);
    expect(computeArmorySupply(g, 1)).toBe(0);
  });

  it('a supplier at exactly 12 tiles counts and at 13 does not (Chebyshev)', () => {
    const at12 = grid([b('barracks', 10, 10, 1), b('factory', 22, 15, 1)]);
    expect(computeArmorySupply(at12, 1)).toBe(1);
    const diag12 = grid([b('barracks', 20, 20, 1), b('factory', 8, 8, 1)]);
    expect(computeArmorySupply(diag12, 1)).toBe(1);
    const at13 = grid([b('barracks', 10, 10, 1), b('factory', 23, 10, 1)]);
    expect(computeArmorySupply(at13, 1)).toBe(0);
  });

  it('ignores other civs\u2019 military buildings', () => {
    const g = grid([b('barracks', 2, 2, 1), b('factory', 4, 4, 1), b('barracks', 40, 40, 2), b('citadel', 30, 5, 3)]);
    expect(computeArmorySupply(g, 1)).toBe(1);
    // civ 2 has one unsupplied barracks
    expect(computeArmorySupply(g, 2)).toBe(0);
  });

  it('counts a multi-tile building once, by its primary tile', () => {
    const origin = { x: 40, y: 40 };
    const size = { w: 2, h: 2 };
    const g = grid([
      b('barracks', 2, 2, 1),
      b('factory', 4, 4, 1),
      b('citadel', 40, 40, 1, { multiTileOrigin: origin, multiTileSize: size }),
      b('citadel', 41, 40, 1, { multiTileOrigin: origin, multiTileSize: size }),
      b('citadel', 40, 41, 1, { multiTileOrigin: origin, multiTileSize: size }),
      b('citadel', 41, 41, 1, { multiTileOrigin: origin, multiTileSize: size }),
    ]);
    expect(computeArmorySupply(g, 1)).toBeCloseTo(1 / 2);
  });

  it('handles windows clipped by the map edge', () => {
    const g = grid([b('barracks', 0, 0, 1), b('barracks', SIZE - 1, SIZE - 1, 1), b('warehouse', SIZE - 1, SIZE - 13, 1)]);
    expect(computeArmorySupply(g, 1)).toBeCloseTo(1 / 2);
  });
});

describe('armoryAttackMult', () => {
  it('maps supply to an attack multiplier', () => {
    expect(armoryAttackMult(0)).toBeCloseTo(0.7);
    expect(armoryAttackMult(0.5)).toBeCloseTo(0.85);
    expect(armoryAttackMult(1)).toBe(1);
  });

  it('clamps supply outside 0..1', () => {
    expect(armoryAttackMult(-1)).toBeCloseTo(0.7);
    expect(armoryAttackMult(2)).toBe(1);
    expect(armoryAttackMult(Number.NaN)).toBeCloseTo(0.7);
  });
});
