// Anti-clustering of the 700-design catalog: when a city grows, neighbouring lots must not repeat the same look.
// Measured through the real dispatch (`pickVariant`) on a probe map, for auto-era zones and the new district themes.
import { describe, expect, it } from 'vitest';
import type { DistrictArchTheme, StructureType, Tile } from '../types.ts';
import { hash01, type Lot } from '../render3d/buildings/kit.ts';
import { pickVariant, type M2BuildingStructureType } from '../render3d/buildings/registry.ts';
import { RESIDENTIAL_EXPANSION_VARIANTS } from '../render3d/buildings/residentialExpansion.ts';
import { COMMERCIAL_INDUSTRIAL_VARIANTS } from '../render3d/buildings/commercialIndustrialVariants.ts';
import { CIVIC_STYLE_VARIANTS } from '../render3d/buildings/civicStyleCatalog.ts';
import { REAL_WORLD_DESIGNS } from '../render3d/buildings/realWorld/index.ts';

const N = 44;

function mkGrid(n: number): Tile[][] {
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 2, multiTileOrigin: null }) as unknown as Tile)
  );
}
const tiles = mkGrid(N + 8);

function probeLot(st: StructureType, tx: number, ty: number, era: number, level: number, theme: DistrictArchTheme, size: number): Lot {
  return {
    t: tiles[ty][tx],
    st,
    tx,
    ty,
    w: size,
    h: size,
    era,
    level,
    density: level,
    style: 'glass',
    theme,
    tiles,
    f: { rot: 0 },
    waterSides: [false, false, false, false],
    railSides: [false, false, false, false],
    r: (s: number) => hash01(tx, ty, s),
  } as unknown as Lot;
}

interface Scan {
  designs: number;
  /** Share of lots that match their right or lower neighbour exactly (same builder function). */
  adjacentSame: number;
  /** Same, counting only lots that got a catalog design (not the shared base builder, which has its own variety). */
  adjacentSameNonBase: number;
  /** Share of lots that took the shared base builder. */
  base: number;
  /** Distinct designs seen in the busiest 3x3 block of lots, at least. */
  minDistinct3x3: number;
}

function scan(st: StructureType, era: number, level: number, theme: DistrictArchTheme, size: number): Scan {
  const cells = Math.floor(N / size);
  const grid: Array<Array<unknown>> = [];
  const seen = new Set<unknown>();
  for (let j = 0; j < cells; j++) {
    const row: unknown[] = [];
    for (let i = 0; i < cells; i++) {
      const tx = 2 + i * size;
      const ty = 2 + j * size;
      const v = pickVariant(st as M2BuildingStructureType, probeLot(st, tx, ty, era, level, theme, size), 'mixed');
      row.push(v);
      seen.add(v);
    }
    grid.push(row);
  }
  let pairs = 0;
  let same = 0;
  let pairsNB = 0;
  let sameNB = 0;
  let base = 0;
  let total = 0;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      total++;
      if (grid[j][i] === null) base++;
      for (const [di, dj] of [[1, 0], [0, 1]] as const) {
        const a = grid[j][i];
        const b = grid[j + dj]?.[i + di];
        if (b === undefined) continue;
        pairs++;
        if (a === b) same++;
        if (a !== null && b !== undefined && b !== null) {
          pairsNB++;
          if (a === b) sameNB++;
        }
      }
    }
  }
  let minD = Infinity;
  for (let j = 0; j + 2 < cells; j++) {
    for (let i = 0; i + 2 < cells; i++) {
      const s = new Set<unknown>();
      for (let dj = 0; dj < 3; dj++) for (let di = 0; di < 3; di++) s.add(grid[j + dj][i + di]);
      minD = Math.min(minD, s.size);
    }
  }
  return {
    designs: seen.size,
    adjacentSame: same / Math.max(1, pairs),
    adjacentSameNonBase: sameNB / Math.max(1, pairsNB),
    base: base / total,
    minDistinct3x3: minD === Infinity ? 0 : minD,
  };
}

const NEW_STRUCTURES = new Set<StructureType>();
for (const e of RESIDENTIAL_EXPANSION_VARIANTS) for (const s of e.structures) NEW_STRUCTURES.add(s);
for (const e of COMMERCIAL_INDUSTRIAL_VARIANTS) for (const s of e.structures) NEW_STRUCTURES.add(s);
for (const e of CIVIC_STYLE_VARIANTS) NEW_STRUCTURES.add(e.structure);
for (const e of REAL_WORLD_DESIGNS) NEW_STRUCTURES.add(e.structure);

describe('anti-clustering of the 700-design catalog (auto-era zones)', () => {
  const rows: Array<{ key: string; st: StructureType; era: number; size: number; s: Scan }> = [];
  for (const st of [...NEW_STRUCTURES].sort()) {
    for (const era of [1, 3, 5]) {
      for (const size of [1, 2, 3]) {
        rows.push({ key: `${st} era${era} ${size}x${size}`, st, era, size, s: scan(st, era, 2, 'auto_era', size) });
      }
    }
  }
  // Era 1 only has two or three eligible looks, so the plain base building holds most lots; that is a short menu, not clustering.
  const wide = rows.filter((r) => r.era >= 3 && r.s.designs >= 6);

  it('prints the table (set ANTI_CLUSTER_REPORT=1 to see it)', () => {
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ANTI_CLUSTER_REPORT) {
      console.log(
        rows
          .map(
            (r) =>
              `${r.st.padEnd(18)} era${r.era} ${r.size}x${r.size} designs=${String(r.s.designs).padStart(3)} adjSame=${(r.s.adjacentSame * 100).toFixed(1).padStart(5)}% nonBase=${(r.s.adjacentSameNonBase * 100).toFixed(1).padStart(5)}% base=${(r.s.base * 100).toFixed(0).padStart(3)}% min3x3=${r.s.minDistinct3x3}`
          )
          .join('\n')
      );
    }
    expect(rows.length).toBeGreaterThan(0);
    expect(wide.length).toBeGreaterThan(40);
  });

  it('two touching lots almost never show the same catalog design, at any lot size', () => {
    const bad = wide.filter((r) => r.s.adjacentSameNonBase > 0.1).map((r) => `${r.key}: ${(r.s.adjacentSameNonBase * 100).toFixed(1)}%`);
    expect(bad).toEqual([]);
  });

  it('wide menus do not repeat the plain base building next to itself either', () => {
    // Estate-sized (3x3) house, townhouse and villa lots are rare and keep a big base share; every other wide row stays low.
    const bad = wide
      .filter((r) => !(r.size === 3 && ['house', 'townhouse', 'villa'].includes(r.st)))
      .filter((r) => r.s.adjacentSame > 0.12)
      .map((r) => `${r.key}: ${(r.s.adjacentSame * 100).toFixed(1)}%`);
    expect(bad).toEqual([]);
  });

  it('multi-tile lots cluster no worse than single-tile lots (the lattice is sampled in lot units)', () => {
    const over = (size: number): number => wide.filter((r) => r.size === size && r.s.adjacentSame > 0.05).length / Math.max(1, wide.filter((r) => r.size === size).length);
    expect(over(2)).toBeLessThan(over(1) + 0.08);
    expect(over(3)).toBeLessThan(over(1) + 0.12);
  });

  it('freight depots and granaries rotate through their whole menu', () => {
    for (const r of wide.filter((x) => x.st === 'freight_depot' || x.st === 'granary')) {
      expect(r.s.adjacentSame, r.key).toBeLessThan(0.07);
      expect(r.s.minDistinct3x3, r.key).toBeGreaterThanOrEqual(3);
    }
  });
}, 300000);
