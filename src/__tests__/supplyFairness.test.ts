/**
 * S4: a supplier's (and a warehouse's) limited capacity goes to the nearest buyers first. Buyers used to be served in
 * map order, so two shops at the far north edge of a farm's range were stocked while shops next door went without.
 */
import { describe, expect, it } from 'vitest';
import type { Civilization, StructureType, Tile } from '../types.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';

const CIV = { id: 1, era: 3, population: 400 } as unknown as Civilization;

function land(w: number, h: number): Tile[][] {
  return Array.from({ length: h }, (_, y) =>
    Array.from(
      { length: w },
      (_, x) =>
        ({
          x,
          y,
          elevation: 1,
          terrain: 'grass',
          structure: 'none',
          zone: 'none',
          level: 1,
          buildProgress: 100,
          ownerCivId: CIV.id,
          resourceNode: 'none',
          districtId: null,
          multiTileOrigin: null,
          multiTileSize: null,
        }) as unknown as Tile
    )
  );
}

function put(m: Tile[][], x: number, y: number, st: StructureType): Tile {
  m[y][x].structure = st;
  return m[y][x];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const stocked = (notes: Map<Tile, { note: string }>, t: Tile): boolean => notes.get(t)!.note.startsWith('Stocked');

describe('the nearest buyers are served first', () => {
  it('shops beside the farm are stocked before shops at the edge of its range', () => {
    const m = land(48, 48);
    put(m, 30, 40, 'farm'); // supplies 4 buyers
    for (let x = 26; x <= 34; x++) put(m, x, 41, 'road');
    for (let y = 19; y <= 40; y++) put(m, 34, y, 'road');
    for (let x = 30; x <= 33; x++) put(m, x, 20, 'road');
    // 21 and 22 tiles north: first in map order
    const far = [put(m, 30, 19, 'grocer'), put(m, 31, 19, 'grocer')];
    const near = [27, 28, 29, 31, 32, 33].map((x) => put(m, x, 40, 'grocer'));

    const r = evaluateBusinessEcosystem(m, CIV);

    expect(near.map((t) => stocked(r.tileBonuses, t))).toEqual([false, true, true, true, true, false]);
    expect(far.map((t) => stocked(r.tileBonuses, t))).toEqual([false, false]);
    expect(r.report.capacityShortfallCount).toBe(4);
  });

  it('does not depend on the order the owned tiles arrive in', () => {
    const rand = mulberry32(11);
    const m = land(48, 48);
    const shops: StructureType[] = ['grocer', 'bistro', 'market', 'tavern', 'emporium'];
    const mix: StructureType[] = ['farm', 'lumber_camp', 'food_plant', 'furniture_mill', 'warehouse', 'logistics_hub', 'dock', ...shops, ...shops, ...shops];
    const owned: Tile[] = [];
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        if (x % 3 === 0 || y % 5 === 0) put(m, x, y, 'road');
        else if (rand() < 0.3) put(m, x, y, mix[Math.floor(rand() * mix.length)]);
        owned.push(m[y][x]);
      }
    }
    const civ = { ...CIV, coal: 50, coalTradePolicy: 'reserve' } as Civilization;
    const inOrder = evaluateBusinessEcosystem(m, civ, owned).report;
    expect(inOrder.capacityShortfallCount).toBeGreaterThan(0); // there is something to fight over
    expect(inOrder.hubRelayedCount).toBeGreaterThan(0);

    const shuffled = [...owned];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    for (const order of [[...owned].reverse(), shuffled]) {
      expect(evaluateBusinessEcosystem(m, civ, order).report).toEqual(inOrder);
    }
  });

  it('never hands out more than a supplier or a warehouse can carry', () => {
    const m = land(80, 12);
    put(m, 4, 5, 'farm'); // 4 buyers
    for (let x = 4; x <= 40; x++) put(m, x, 6, 'road');
    for (let x = 6; x <= 17; x++) put(m, x, 7, 'grocer'); // 12 shops in direct range
    const direct = evaluateBusinessEcosystem(m, CIV).report;
    expect(direct.commodityFlows.find((f) => f.commodity === 'grain_food')!.linkedBuyers).toBe(4);
    expect(direct.capacityShortfallCount).toBe(8);

    const relay = land(80, 12);
    put(relay, 4, 5, 'farm').level = 4; // 16 buyers
    for (let x = 4; x <= 45; x++) put(relay, x, 6, 'road');
    put(relay, 20, 7, 'warehouse'); // 18 tiles from the farm: passes on 8
    for (let x = 29; x <= 38; x++) put(relay, x, 7, 'grocer'); // 27 to 36 tiles from the farm
    const r = evaluateBusinessEcosystem(relay, CIV).report;
    expect(r.hubRelayedCount).toBe(8);
    expect(r.commodityFlows.find((f) => f.commodity === 'grain_food')!.linkedBuyers).toBe(8);
  });

  it('a factory is still supplied before the shops that are nearer to the farm', () => {
    const m = land(40, 8);
    put(m, 4, 3, 'farm');
    for (let x = 4; x <= 24; x++) put(m, x, 4, 'road');
    const shops = [5, 6, 7, 8, 9].map((x) => put(m, x, 3, 'grocer'));
    const plant = put(m, 20, 3, 'food_plant');
    const r = evaluateBusinessEcosystem(m, CIV);
    expect(r.tileBonuses.get(plant)!.note).toMatch(/^B2B Linked: receives Grain/);
    // the plant's bread stocks the grocers too, so count the farm's grain alone
    expect(r.report.commodityFlows.find((f) => f.commodity === 'grain_food')!.linkedBuyers).toBe(4);
    expect(shops.every((t) => stocked(r.tileBonuses, t))).toBe(true);
  });

  it('draws at least as many links on the showcase city as serving buyers in map order did', () => {
    const w = createShowcaseMetropolis();
    const civ = w.getChosenCiv();
    const r = evaluateBusinessEcosystem(w.tiles, civ).report;
    const links = r.commodityFlows.reduce((sum, f) => sum + f.linkedBuyers, 0);
    // 29 is what the map-order allocation made on this city (measured 2026-12-24, before the change)
    expect(links).toBeGreaterThanOrEqual(29);
  });
});
