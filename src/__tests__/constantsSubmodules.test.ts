import { describe, expect, it } from 'vitest';
import {
  STRUCTURE_DEFS,
  TOOL_DEFS,
  coalSale,
  coalSaleForPolicy,
  isCollapsedRuin,
  oilPriceGold,
  oilSale,
  oilSaleForPolicy,
  ruinsLabel,
} from '../sim/constants.ts';
import {
  COAL_PRICE_GOLD,
  COAL_SALE_CLEARANCE_TONS,
  COAL_SALE_FRACTION,
  OIL_PRICE_GOLD,
  OIL_REFINED_PRICE_GOLD,
  OIL_SALE_CLEARANCE_TONS,
  OIL_SALE_FRACTION,
  RESOURCE_RESERVE_FLOOR_TONS,
  coalSale as subCoalSale,
  coalSaleForPolicy as subCoalSaleForPolicy,
  oilPriceGold as subOilPriceGold,
  oilSale as subOilSale,
  oilSaleForPolicy as subOilSaleForPolicy,
} from '../sim/constants/resourceEconomics.ts';
import {
  STRUCTURE_DEFS as SUB_STRUCTURE_DEFS,
  isCollapsedRuin as subIsCollapsedRuin,
  ruinsLabel as subRuinsLabel,
} from '../sim/constants/structures.ts';
import { TOOL_DEFS as SUB_TOOL_DEFS } from '../sim/constants/tools.ts';

describe('constants submodules split', () => {
  it('re-exports identical object and function references from constants.ts', () => {
    expect(STRUCTURE_DEFS).toBe(SUB_STRUCTURE_DEFS);
    expect(TOOL_DEFS).toBe(SUB_TOOL_DEFS);
    expect(coalSale).toBe(subCoalSale);
    expect(coalSaleForPolicy).toBe(subCoalSaleForPolicy);
    expect(oilSale).toBe(subOilSale);
    expect(oilSaleForPolicy).toBe(subOilSaleForPolicy);
    expect(oilPriceGold).toBe(subOilPriceGold);
    expect(ruinsLabel).toBe(subRuinsLabel);
    expect(isCollapsedRuin).toBe(subIsCollapsedRuin);
  });

  it('preserves full STRUCTURE_DEFS and TOOL_DEFS catalogs', () => {
    expect(Object.keys(STRUCTURE_DEFS).length).toBeGreaterThan(150);
    expect(Object.keys(TOOL_DEFS).length).toBeGreaterThan(100);
  });

  it('matches coalSaleForPolicy behavior on export, balanced, and reserve', () => {
    expect(coalSaleForPolicy(0, 'export')).toEqual({ tons: 0, gold: 0 });
    expect(coalSaleForPolicy(-5, 'export')).toEqual({ tons: 0, gold: 0 });
    expect(coalSaleForPolicy(Number.NaN, 'export')).toEqual({ tons: 0, gold: 0 });

    const clearance = COAL_SALE_CLEARANCE_TONS / 2;
    expect(coalSaleForPolicy(clearance, 'export')).toEqual({
      tons: clearance,
      gold: clearance * COAL_PRICE_GOLD,
    });
    expect(coalSaleForPolicy(100, 'export')).toEqual({
      tons: 100 * COAL_SALE_FRACTION,
      gold: 100 * COAL_SALE_FRACTION * COAL_PRICE_GOLD,
    });
    expect(coalSale(100)).toEqual(coalSaleForPolicy(100, 'export'));

    expect(coalSaleForPolicy(RESOURCE_RESERVE_FLOOR_TONS, 'balanced')).toEqual({ tons: 0, gold: 0 });
    const coalBalancedClear = coalSaleForPolicy(RESOURCE_RESERVE_FLOOR_TONS + clearance, 'balanced');
    expect(coalBalancedClear.tons).toBeCloseTo(clearance, 10);
    expect(coalBalancedClear.gold).toBeCloseTo(clearance * COAL_PRICE_GOLD, 10);
    expect(coalSaleForPolicy(RESOURCE_RESERVE_FLOOR_TONS + 20, 'balanced')).toEqual({
      tons: 20 * 0.15,
      gold: 20 * 0.15 * COAL_PRICE_GOLD,
    });

    expect(coalSaleForPolicy(100, 'reserve')).toEqual({ tons: 0, gold: 0 });
  });

  it('matches oilSaleForPolicy behavior on export, balanced, and reserve', () => {
    expect(oilPriceGold(false)).toBe(OIL_PRICE_GOLD);
    expect(oilPriceGold(true)).toBe(OIL_REFINED_PRICE_GOLD);

    expect(oilSaleForPolicy(0, false, 'export')).toEqual({ tons: 0, gold: 0 });
    expect(oilSaleForPolicy(Number.NaN, true, 'export')).toEqual({ tons: 0, gold: 0 });

    const clearance = OIL_SALE_CLEARANCE_TONS / 2;
    expect(oilSaleForPolicy(clearance, true, 'export')).toEqual({
      tons: clearance,
      gold: clearance * OIL_REFINED_PRICE_GOLD,
    });
    expect(oilSaleForPolicy(100, false, 'export')).toEqual({
      tons: 100 * OIL_SALE_FRACTION,
      gold: 100 * OIL_SALE_FRACTION * OIL_PRICE_GOLD,
    });
    expect(oilSale(100, true)).toEqual(oilSaleForPolicy(100, true, 'export'));

    expect(oilSaleForPolicy(RESOURCE_RESERVE_FLOOR_TONS, true, 'balanced')).toEqual({ tons: 0, gold: 0 });
    const oilBalancedClear = oilSaleForPolicy(RESOURCE_RESERVE_FLOOR_TONS + clearance, false, 'balanced');
    expect(oilBalancedClear.tons).toBeCloseTo(clearance, 10);
    expect(oilBalancedClear.gold).toBeCloseTo(clearance * OIL_PRICE_GOLD, 10);
    expect(oilSaleForPolicy(RESOURCE_RESERVE_FLOOR_TONS + 20, true, 'balanced')).toEqual({
      tons: 20 * 0.15,
      gold: 20 * 0.15 * OIL_REFINED_PRICE_GOLD,
    });

    expect(oilSaleForPolicy(100, true, 'reserve')).toEqual({ tons: 0, gold: 0 });
  });

  it('keeps zero imports back to ../constants in all three submodules', async () => {
    const fs = (await import('node:fs' as string)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const submodules = ['resourceEconomics.ts', 'structures.ts', 'tools.ts'];
    for (const file of submodules) {
      const source = fs.readFileSync(new URL(`../sim/constants/${file}`, import.meta.url), 'utf8');
      expect(source, `${file} must not import ../constants`).not.toMatch(
        /(?:from|import\s*\()\s*['"]\.\.\/constants(?:\.ts)?['"]/
      );
    }
  });
});
