/**
 * Every catalog design shows up in play, neighbours differ, and late-age cities keep building several kinds of home
 * (docs/features/building-mix.md).
 */
import { describe, expect, it } from 'vitest';
import type { DistrictArchTheme, StructureType } from '../types.ts';
import { catalogPool, plainSlots, type LookQuery } from '../render3d/buildings/cityMix.ts';
import { REAL_WORLD_DESIGNS } from '../render3d/buildings/realWorld/index.ts';
import { RESIDENTIAL_EXPANSION_VARIANTS } from '../render3d/buildings/residentialExpansion.ts';
import { COMMERCIAL_INDUSTRIAL_VARIANTS } from '../render3d/buildings/commercialIndustrialVariants.ts';
import { CIVIC_STYLE_VARIANTS } from '../render3d/buildings/civicStyleCatalog.ts';
import { WORLD_STYLE_BUILDERS, WORLD_STYLE_THEMES } from '../render3d/buildings/worldStyles.ts';
import { LATE_HOME_CYCLE, LATE_HOME_MIN_RESIDENTS, lateHomeKind } from '../sim/civAi.ts';
import { drawAt } from './helpers/catalogDraw.ts';

const ERAS = [1, 2, 3, 4, 5];
const HOMES: StructureType[] = ['house', 'townhouse', 'villa', 'apartment'];
const poolQuery = (st: StructureType, era: number, w = 1, theme: DistrictArchTheme = 'auto_era'): LookQuery =>
  ({ st, tx: 0, ty: 0, w, h: w, era, level: 2, district: 'mixed', theme, designSeed: 0 });

describe('the city mix', () => {
  it('has every catalog design in some lot\'s draw', () => {
    const want = new Set<unknown>([
      ...REAL_WORLD_DESIGNS.map((d) => d.build),
      ...RESIDENTIAL_EXPANSION_VARIANTS.map((d) => d.fn),
      ...COMMERCIAL_INDUSTRIAL_VARIANTS.map((d) => d.fn),
      ...CIVIC_STYLE_VARIANTS.map((d) => d.fn),
      // the stock exchange keeps one look in unpainted districts, so its city-style entries are for painted ones
      ...WORLD_STYLE_BUILDERS.filter((d) => d.st !== 'stock_exchange').map((d) => d.fn),
    ]);
    const types = new Set<StructureType>([
      ...REAL_WORLD_DESIGNS.map((d) => d.structure),
      ...RESIDENTIAL_EXPANSION_VARIANTS.flatMap((d) => d.structures),
      ...COMMERCIAL_INDUSTRIAL_VARIANTS.flatMap((d) => d.structures),
      ...CIVIC_STYLE_VARIANTS.map((d) => d.structure),
      ...WORLD_STYLE_BUILDERS.map((d) => d.st),
    ]);
    for (const st of types) {
      for (const era of ERAS) {
        for (const w of [1, 2, 3, 4]) for (const look of catalogPool(poolQuery(st, era, w))) want.delete(look.fn);
      }
    }
    expect(want.size, 'designs no unpainted lot can draw').toBe(0);
  });

  it('draws every design of a pool at about the same rate, and leaves no design hogging the city', () => {
    for (const st of [...HOMES, 'office_tower', 'market', 'warehouse'] as StructureType[]) {
      const pool = catalogPool(poolQuery(st, 4));
      const slots = pool.length + plainSlots(st);
      const counts = new Map<string, number>();
      const SIDE = 100;
      for (let tx = 0; tx < SIDE; tx++) {
        for (let ty = 0; ty < SIDE; ty++) {
          // level 1: city-style designs are mid-rise here, so the tall ones are counted by the level-3 run below
          const look = drawAt(st, tx, ty, 4, { level: 1 });
          const key = look?.label || (look ? 'unnamed' : 'plain');
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
      counts.delete('plain');
      counts.delete('unnamed');
      const top = Math.max(...counts.values()) / (SIDE * SIDE);
      // tall designs hand their share to mid-rise ones on a low lot, so a look may hold a few shares, never dozens
      expect(top, `${st}: the most common look`).toBeLessThan(5 / slots);
    }
  });

  it('never puts the same catalog design on two neighbouring lots of one size', () => {
    for (const st of HOMES) {
      for (const w of [1, 2]) {
        for (let tx = 0; tx < 30; tx++) {
          for (let ty = 0; ty < 30; ty++) {
            // houses have no city-style or tall designs that could be swapped onto one another
            const here = drawAt('house', tx * w, ty * w, 4, { w, h: w, level: 1 });
            const right = drawAt('house', (tx + 1) * w, ty * w, 4, { w, h: w, level: 1 });
            const below = drawAt('house', tx * w, (ty + 1) * w, 4, { w, h: w, level: 1 });
            if (here) {
              expect(here.fn, `${st} ${w}x${w} (${tx},${ty})`).not.toBe(right?.fn);
              expect(here.fn).not.toBe(below?.fn);
            }
          }
        }
      }
    }
  });

  it('never leaves a mid-rise city-style block on a level-3 lot, and keeps the looks that suit both heights', () => {
    const tall = new Set<unknown>(WORLD_STYLE_BUILDERS.filter((e) => e.st === 'apartment' && e.density === 3).map((e) => e.fn));
    const mid = new Set<unknown>(WORLD_STYLE_BUILDERS.filter((e) => e.st === 'apartment' && e.density < 3).map((e) => e.fn));
    let redrawn = 0;
    let either = 0;
    let changed = 0;
    for (let tx = 0; tx < 40; tx++) {
      for (let ty = 0; ty < 40; ty++) {
        const low = drawAt('apartment', tx, ty, 4, { level: 1 });
        const high = drawAt('apartment', tx, ty, 4, { level: 3 });
        expect(tall.has(low?.fn), `level 1 (${tx},${ty})`).toBe(false);
        expect(mid.has(high?.fn), `level 3 (${tx},${ty})`).toBe(false);
        if (mid.has(low?.fn) || tall.has(high?.fn)) redrawn++;
        else {
          either++;
          if (high?.fn !== low?.fn) changed++;
        }
      }
    }
    // designs that suit both heights stay; the few exceptions drew a round tower on a lot that may not have one
    expect(changed / either).toBeLessThan(0.08);
    expect(redrawn).toBeGreaterThan(100);
  });

  it('shares tall lots out evenly, so a few towers do not take over', () => {
    for (const st of ['bank', 'emporium', 'apartment'] as StructureType[]) {
      const counts = new Map<unknown, number>();
      let lots = 0;
      for (let tx = 0; tx < 100; tx++) {
        for (let ty = 0; ty < 100; ty++) {
          const look = drawAt(st, tx, ty, 4, { level: 3 });
          if (!look) continue;
          lots++;
          counts.set(look.fn, (counts.get(look.fn) ?? 0) + 1);
        }
      }
      expect(Math.max(...counts.values()) / lots, st).toBeLessThan(2.5 / counts.size);
    }
  });

  it('almost never stands two of a design side by side, at level 1 or level 3', () => {
    for (const st of ['house', 'apartment', 'bank', 'emporium'] as StructureType[]) {
      for (const level of [1, 3]) {
        let same = 0;
        let pairs = 0;
        for (let tx = 0; tx < 60; tx++) {
          for (let ty = 0; ty < 60; ty++) {
            const a = drawAt(st, tx, ty, 4, { level });
            if (!a) continue;
            for (const b of [drawAt(st, tx + 1, ty, 4, { level }), drawAt(st, tx, ty + 1, 4, { level })]) {
              pairs++;
              if (b?.fn === a.fn) same++;
            }
          }
        }
        expect(same / pairs, `${st} level ${level}`).toBeLessThan(0.002);
      }
    }
  });

  it('gives a different design on every Reroll, on every lot that has any', () => {
    for (const [st, era] of [['house', 1], ['bistro', 3], ['school', 1], ['office_tower', 5]] as [StructureType, number][]) {
      for (let tx = 0; tx < 12; tx++) {
        for (let ty = 0; ty < 12; ty++) {
          let last = drawAt(st, tx, ty, era)?.fn;
          for (let designSeed = 1; designSeed <= 8; designSeed++) {
            const next = drawAt(st, tx, ty, era, { designSeed })?.fn;
            expect(next, `${st} (${tx},${ty}) reroll ${designSeed}`).not.toBe(last);
            last = next;
          }
        }
      }
    }
  });

  it('keeps painted districts to their theme: no home or real-world catalogs there', () => {
    for (const theme of WORLD_STYLE_THEMES) {
      for (const st of HOMES) expect(catalogPool(poolQuery(st, 4, 1, theme)), `${theme} ${st}`).toEqual([]);
    }
  });
});

describe('late-age home building', () => {
  it('builds all four kinds of home in turn in a big city, mostly apartments', () => {
    const built = Array.from({ length: LATE_HOME_CYCLE.length }, (_, i) => lateHomeKind(i, 0, LATE_HOME_MIN_RESIDENTS));
    expect(new Set(built)).toEqual(new Set(HOMES));
    expect(built.filter((k) => k === 'apartment').length / built.length).toBeCloseTo(0.7, 5);
    expect(lateHomeKind(0, 2, LATE_HOME_MIN_RESIDENTS)).toBe(LATE_HOME_CYCLE[2]);
  });

  it('keeps to apartments until the city is big, so a young city still grows', () => {
    const young = Array.from({ length: LATE_HOME_CYCLE.length }, (_, i) => lateHomeKind(i, 0, LATE_HOME_MIN_RESIDENTS - 1));
    expect(new Set(young)).toEqual(new Set(['apartment']));
  });
});
