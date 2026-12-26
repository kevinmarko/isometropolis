// A design that reuses one emissive value for every pane must not be able to switch off as one block.
import { describe, expect, it } from 'vitest';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, hash01, localSides, type Lot } from '../render3d/buildings/kit.ts';
import { mottled } from '../render3d/buildings/catalog/mottleWindows.ts';
import { RESIDENTIAL_EXPANSION_VARIANTS } from '../render3d/buildings/residentialExpansion.ts';
import { COMMERCIAL_INDUSTRIAL_VARIANTS } from '../render3d/buildings/commercialIndustrialVariants.ts';
import { CIVIC_STYLE_VARIANTS } from '../render3d/buildings/civicStyleCatalog.ts';
import { RES_HOUSES_CATALOG } from '../render3d/buildings/catalog/resHouses.ts';
import { RES_TOWNHOUSES_CATALOG } from '../render3d/buildings/catalog/resTownhouses.ts';
import { RES_VILLAS_CATALOG } from '../render3d/buildings/catalog/resVillas.ts';
import { RES_APARTMENTS_CATALOG } from '../render3d/buildings/catalog/resApartments.ts';
import { HOMES2_CATALOG } from '../render3d/buildings/catalog/homes2.ts';
import { HOMES3_CATALOG } from '../render3d/buildings/catalog/homes3.ts';
import { COM_SHOPS_FOOD_CATALOG } from '../render3d/buildings/catalog/comShopsFood.ts';
import { COM_RETAIL_BANKS_CATALOG } from '../render3d/buildings/catalog/comRetailBanks.ts';
import { COM_OFFICES_CATALOG } from '../render3d/buildings/catalog/comOffices.ts';
import { IND_HEAVY_CATALOG } from '../render3d/buildings/catalog/indHeavy.ts';
import { IND_LOGISTICS_CATALOG } from '../render3d/buildings/catalog/indLogistics.ts';
import { COM_VENUES2_CATALOG } from '../render3d/buildings/catalog/comVenues2.ts';
import { COM_OFFICES3_CATALOG } from '../render3d/buildings/catalog/comOffices3.ts';
import { IND_WORKS2_CATALOG } from '../render3d/buildings/catalog/indWorks2.ts';
import { IND_DEPOTS2_CATALOG } from '../render3d/buildings/catalog/indDepots2.ts';
import { CIVIC_SERVICES_CATALOG } from '../render3d/buildings/catalog/civicServices.ts';
import { CIVIC_CULTURE_TRANSIT_CATALOG } from '../render3d/buildings/catalog/civicCultureTransit.ts';
import { CIVIC_LEARNING2_CATALOG } from '../render3d/buildings/catalog/civicLearning2.ts';
import { CIVIC_TOWN2_CATALOG } from '../render3d/buildings/catalog/civicTown2.ts';
import { NIGHT_VENUES2_CATALOG } from '../render3d/buildings/catalog/nightVenues2.ts';
import { PRIDE_VENUES_CATALOG } from '../render3d/buildings/catalog/prideVenues.ts';
import type { StructureType, Tile } from '../types.ts';

/** Appends one flat quad (two triangles sharing a diagonal) at x, with one emissive value. */
function pane(b: GeoBatch, x: number, emis: number): void {
  const corners = [
    [x, 0, 0], [x + 0.1, 0, 0], [x + 0.1, 0.1, 0],
    [x, 0, 0], [x + 0.1, 0.1, 0], [x, 0.1, 0],
  ];
  for (const [px, py, pz] of corners) b.pushVertex(px, py, pz, 0, 0, 1, 0.5, 0.5, 0.5, emis);
}

function build(values: readonly number[]): { emis: number[]; before: number } {
  const batches = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  pane(batches.g, -5, 0.18); // written by another building in the same chunk
  const lot = { f: new Frame(batches, 0, 0, 0, 0) } as unknown as Lot;
  const [entry] = mottled([{ fn: (_lot: Lot) => values.forEach((v, i) => pane(batches.g, i, v)) }]);
  entry.fn(lot);
  const all = Array.from(batches.g.emis);
  return { emis: all.slice(6), before: all[0] };
}

const faces = (emis: number[]): number[] => emis.filter((_, i) => i % 6 === 0);

function mkGrid(n = 16): Tile[][] {
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => ({
      x,
      y,
      terrain: 'grass',
      elevation: 1,
      structure: 'none',
      zone: 'none',
      level: 2,
      variant: 0,
      multiTileOrigin: null,
    }) as unknown as Tile)
  );
}

function buildCatalogEmis(fn: (lot: Lot) => void, st: StructureType, era: number, lit: number): number[] {
  const w = st === 'nightclub' ? 2 : 1;
  const h = 1;
  const tx = 6;
  const ty = 6;
  const tiles = mkGrid(16);
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  for (const bat of Object.values(b)) bat.enableLod();
  const f = new Frame(b, tx + w * 0.5, ty + h * 0.5, 0, 0);
  const none = [false, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx],
    st,
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: w * 0.5,
    hv: h * 0.5,
    style: 'glass',
    theme: 'auto_era',
    level: 2,
    density: 2,
    era,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, 0),
    waterWorld: none,
    railSides: localSides(none, 0),
    railWorld: none,
    lit,
    abandoned: false,
    damaged: false,
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
    district: 'mixed',
  };
  fn(lot);
  const all: number[] = [];
  for (const bat of [b.s, b.e, b.g, b.m, b.s.lodNear!, b.e.lodNear!, b.g.lodNear!, b.m.lodNear!, b.s.lodFar!, b.e.lodFar!, b.g.lodFar!, b.m.lodFar!]) {
    for (let i = 0; i < bat.emis.length; i++) all.push(bat.emis[i]);
  }
  return all;
}

const sourceOf = (fn: (lot: Lot) => void): unknown => (fn as { source?: unknown }).source;

describe('mottled window faces', () => {
  it('gives every pane its own value while keeping both halves of a pane equal', () => {
    const { emis } = build(new Array(40).fill(0.18));
    expect(new Set(faces(emis)).size).toBe(40);
    for (let i = 0; i < emis.length; i += 6) expect(new Set(emis.slice(i, i + 6)).size).toBe(1);
  });

  it('moves a value by at most 0.003 and never out of its window band', () => {
    const values = [0.12, 0.121, 0.198, 0.228, 0.23, 0.231, 0.55, 0.87];
    const out = faces(build(values).emis);
    out.forEach((e, i) => {
      expect(Math.abs(e - values[i])).toBeLessThanOrEqual(0.003);
      expect(e >= 0.23).toBe(values[i] >= 0.23);
      expect(e).toBeGreaterThanOrEqual(0.12);
    });
  });

  it('leaves unlit surfaces, lamps, signs and earlier buildings alone', () => {
    const values = [0, 0.95, 1.4, 2.85];
    const result = build(values);
    expect(faces(result.emis)).toEqual(values);
    expect(result.before).toBe(0.18);
  });

  it('keeps a handle on the original build for the design-sheet tool', () => {
    const original = (_lot: Lot): void => {};
    const [entry] = mottled([{ id: 'x', fn: original }]);
    expect(entry.id).toBe('x');
    expect((entry.fn as { source?: unknown }).source).toBe(original);
  });

  it('wraps every 700-catalog and wave-400 catalog array and preserves fn.source on every entry', () => {
    interface EntryRef {
      key: string;
      fn: (lot: Lot) => void;
      st: StructureType;
      minEra: number;
    }
    const resMap = new Map(RESIDENTIAL_EXPANSION_VARIANTS.map((e) => [e.id, e.fn]));
    const comMap = new Map(COMMERCIAL_INDUSTRIAL_VARIANTS.map((e) => [e.name, e.fn]));
    const civicMap = new Map(CIVIC_STYLE_VARIANTS.map((e) => [e.id, e.fn]));
    const resGroup = (label: string, entries: ReadonlyArray<{ id: string; fn: (lot: Lot) => void; structures: readonly StructureType[]; minEra: number }>) => ({
      label,
      raw: entries.map((e): EntryRef => ({ key: e.id, fn: e.fn, st: e.structures[0], minEra: e.minEra })),
      exported: resMap,
    });
    const comGroup = (label: string, entries: ReadonlyArray<{ name: string; fn: (lot: Lot) => void; structures: readonly StructureType[]; minEra: number }>) => ({
      label,
      raw: entries.map((e): EntryRef => ({ key: e.name, fn: e.fn, st: e.structures[0], minEra: e.minEra })),
      exported: comMap,
    });
    const civicGroup = (label: string, entries: ReadonlyArray<{ id: string; fn: (lot: Lot) => void; structure: StructureType; minEra: number }>) => ({
      label,
      raw: entries.map((e): EntryRef => ({ key: e.id, fn: e.fn, st: e.structure, minEra: e.minEra })),
      exported: civicMap,
    });

    const groups = [
      resGroup('RES_HOUSES_CATALOG', RES_HOUSES_CATALOG),
      resGroup('RES_TOWNHOUSES_CATALOG', RES_TOWNHOUSES_CATALOG),
      resGroup('RES_VILLAS_CATALOG', RES_VILLAS_CATALOG),
      resGroup('RES_APARTMENTS_CATALOG', RES_APARTMENTS_CATALOG),
      resGroup('HOMES2_CATALOG', HOMES2_CATALOG),
      resGroup('HOMES3_CATALOG', HOMES3_CATALOG),
      comGroup('COM_SHOPS_FOOD_CATALOG', COM_SHOPS_FOOD_CATALOG),
      comGroup('COM_RETAIL_BANKS_CATALOG', COM_RETAIL_BANKS_CATALOG),
      comGroup('COM_OFFICES_CATALOG', COM_OFFICES_CATALOG),
      comGroup('IND_HEAVY_CATALOG', IND_HEAVY_CATALOG),
      comGroup('IND_LOGISTICS_CATALOG', IND_LOGISTICS_CATALOG),
      comGroup('COM_VENUES2_CATALOG', COM_VENUES2_CATALOG),
      comGroup('COM_OFFICES3_CATALOG', COM_OFFICES3_CATALOG),
      comGroup('IND_WORKS2_CATALOG', IND_WORKS2_CATALOG),
      comGroup('IND_DEPOTS2_CATALOG', IND_DEPOTS2_CATALOG),
      civicGroup('CIVIC_SERVICES_CATALOG', CIVIC_SERVICES_CATALOG),
      civicGroup('CIVIC_CULTURE_TRANSIT_CATALOG', CIVIC_CULTURE_TRANSIT_CATALOG),
      civicGroup('CIVIC_LEARNING2_CATALOG', CIVIC_LEARNING2_CATALOG),
      civicGroup('CIVIC_TOWN2_CATALOG', CIVIC_TOWN2_CATALOG),
      civicGroup('NIGHT_VENUES2_CATALOG', NIGHT_VENUES2_CATALOG),
      civicGroup('PRIDE_VENUES_CATALOG', PRIDE_VENUES_CATALOG),
    ];

    for (const g of groups) {
      let mottledCount = 0;
      for (const r of g.raw) {
        const wrappedFn = g.exported.get(r.key);
        expect(wrappedFn, `${g.label}:${r.key} exported`).toBeDefined();
        expect(wrappedFn, `${g.label}:${r.key} wrapped`).not.toBe(r.fn);
        expect(sourceOf(wrappedFn!), `${g.label}:${r.key} source`).toBe(r.fn);
      }
      // Verify real emissive mottling on entries from each catalog (without disturbing non-window or dark faces)
      for (const r of g.raw.slice(0, 6)) {
        const wrappedFn = g.exported.get(r.key)!;
        const era = Math.max(r.minEra, 4);
        const origEmis = buildCatalogEmis(r.fn, r.st, era, 0.75);
        const wrapEmis = buildCatalogEmis(wrappedFn, r.st, era, 0.75);
        expect(wrapEmis.length, `${g.label}:${r.key} vertex count`).toBe(origEmis.length);
        let changed = 0;
        for (let i = 0; i < origEmis.length; i++) {
          const oe = origEmis[i];
          const we = wrapEmis[i];
          if (oe >= 0.12 && oe < 0.9) {
            expect(Math.abs(we - oe)).toBeLessThanOrEqual(0.003 + 1e-6);
            expect(we >= 0.23).toBe(oe >= 0.23);
            expect(we).toBeGreaterThanOrEqual(0.12);
            expect(we).toBeLessThan(0.9);
            if (we !== oe) changed++;
          } else {
            expect(we).toBe(oe);
          }
        }
        if (changed > 0) mottledCount++;
        const darkEmis = buildCatalogEmis(wrappedFn, r.st, era, 0);
        expect(darkEmis.every((e) => e === 0), `${g.label}:${r.key} dark`).toBe(true);
      }
      expect(mottledCount, `${g.label} mottled at least one building`).toBeGreaterThan(0);
    }
  });
});
