import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  LANDFILL_DECAY_PCT_PER_TICK,
  LANDFILL_ZERO_WASTE_DECAY_PCT_PER_TICK,
  disposalCapacityPerTick,
  landfillCapacityTons,
  plasmaGasifierMw,
  wasteCollectionRadius,
} from '../sim/utilities/waste.ts';
import { LANDFILL_MAX_LOT_DIM, STRUCTURE_DEFS } from '../sim/constants.ts';
import type { Coord, StructureType } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

function flatArena(era: 1 | 2 | 3 = 3): WorldState {
  const w = new WorldState('archipelago_realms', 77);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.autoBuild = false;
  civ.gold = 50_000;
  civ.wood = 50_000;
  civ.stone = 50_000;
  civ.food = 50_000;
  civ.population = 1200;
  for (let y = 18; y < 78; y++) {
    for (let x = 18; x < 78; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.landfillFill = undefined;
      t.wasteLoad = 0;
      t.watered = true;
      t.powered = true;
      t.roadConnected = true;
    }
  }
  w.tiles[40][40].structure = 'town_hall';
  w.tiles[40][40].buildProgress = 100;
  w.tiles[40][40].hp = w.tiles[40][40].maxHp = STRUCTURE_DEFS.town_hall.maxHp;
  civ.capital = { x: 40, y: 40 };
  return w;
}

function rectCoords(ox: number, oy: number, w: number, h: number): Coord[] {
  const out: Coord[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) out.push({ x: ox + dx, y: oy + dy });
  }
  return out;
}

function finishAll(w: WorldState, st: StructureType): void {
  for (let y = 18; y < 78; y++) {
    for (let x = 18; x < 78; x++) {
      const t = w.tiles[y][x];
      if (t.structure === st) t.buildProgress = 100;
    }
  }
  evaluateCitySystems(w);
}

describe('Sustainable waste lifecycle & drag-zoneable landfills (1x1..6x6)', () => {
  it('supports drag-zoneable landfills from 1x1 up to 6x6 with scaled capacity, intake, and radius', () => {
    const w = flatArena(1);
    expect(LANDFILL_MAX_LOT_DIM).toBe(6);

    // 1x1 click placement
    const smallDrag = w.computeDragTiles('civ_landfill', { x: 25, y: 25 }, { x: 25, y: 25 });
    expect(smallDrag).toHaveLength(1);
    expect(w.applyToolToTiles('civ_landfill', smallDrag).appliedCount).toBe(1);
    finishAll(w, 'landfill');
    const lf1 = w.tiles[25][25];
    expect(lf1.structure).toBe('landfill');
    expect(landfillCapacityTons(lf1)).toBe(270_000);
    expect(disposalCapacityPerTick(lf1)).toBe(100);

    // 2x5 rectangular drag placement
    const rectDrag = w.computeDragTiles('civ_landfill', { x: 30, y: 25 }, { x: 31, y: 29 });
    expect(rectDrag).toHaveLength(10);
    expect(w.applyToolToTiles('civ_landfill', rectDrag).appliedCount).toBe(1);
    finishAll(w, 'landfill');
    const lf10 = w.tiles[25][30];
    expect(lf10.multiTileSize).toEqual({ w: 2, h: 5 });
    expect(landfillCapacityTons(lf10)).toBe(270_000 * 10);
    expect(disposalCapacityPerTick(lf10)).toBe(100 * 10);

    // 6x6 maximum drag placement
    const maxDrag = w.computeDragTiles('civ_landfill', { x: 50, y: 25 }, { x: 60, y: 35 });
    expect(maxDrag).toHaveLength(36);
    expect(w.applyToolToTiles('civ_landfill', maxDrag).appliedCount).toBe(1);
    finishAll(w, 'landfill');
    const lf36 = w.tiles[25][50];
    expect(lf36.multiTileSize).toEqual({ w: 6, h: 6 });
    expect(landfillCapacityTons(lf36)).toBe(270_000 * 36);
    expect(disposalCapacityPerTick(lf36)).toBe(100 * 36);

    expect(wasteCollectionRadius(lf36, 1)).toBeGreaterThan(wasteCollectionRadius(lf10, 1));
    expect(wasteCollectionRadius(lf10, 1)).toBeGreaterThan(wasteCollectionRadius(lf1, 1));
  });

  it('biodegrades stored landfill waste naturally and accelerates 2x under zero_waste ordinance', () => {
    const w1 = flatArena(1);
    expect(w1.applyToolToTiles('civ_landfill', rectCoords(28, 28, 2, 2)).appliedCount).toBe(1);
    finishAll(w1, 'landfill');
    w1.tiles[28][28].landfillFill = 50;
    const before1 = w1.tiles[28][28].landfillFill!;
    for (let i = 0; i < 10; i++) stepCivilizationsTick(w1);
    const drop1 = before1 - (w1.tiles[28][28].landfillFill ?? 0);
    // Plan: 0.08 fill-% points per tick (a wrong unit/rate must fail here)
    expect(LANDFILL_DECAY_PCT_PER_TICK).toBe(0.08);
    expect(LANDFILL_ZERO_WASTE_DECAY_PCT_PER_TICK).toBe(0.16);
    expect(drop1).toBeGreaterThan(0.08 * 10 * 0.95);
    expect(drop1).toBeLessThan(0.08 * 10 * 1.05 + 1e-9);

    const w2 = flatArena(1);
    w2.getChosenCiv().ordinances.zero_waste = true;
    expect(w2.applyToolToTiles('civ_landfill', rectCoords(28, 28, 2, 2)).appliedCount).toBe(1);
    finishAll(w2, 'landfill');
    w2.tiles[28][28].landfillFill = 50;
    const before2 = w2.tiles[28][28].landfillFill!;
    for (let i = 0; i < 10; i++) stepCivilizationsTick(w2);
    const drop2 = before2 - (w2.tiles[28][28].landfillFill ?? 0);
    expect(drop2).toBeGreaterThan(0.16 * 10 * 0.95);
    expect(drop2).toBeLessThan(0.16 * 10 * 1.05 + 1e-9);
    expect(drop2 / drop1).toBeCloseTo(2, 1);
    expect(LANDFILL_ZERO_WASTE_DECAY_PCT_PER_TICK).toBeCloseTo(LANDFILL_DECAY_PCT_PER_TICK * 2, 6);
  }, SIM_TEST_TIMEOUT_MS);

  it('routes trash through clean facilities first and actively reclaims stored landfill waste with incinerator & plasma gasifier', () => {
    const w = flatArena(3);
    // Add 30 houses generating trash
    for (let i = 0; i < 30; i++) {
      const t = w.tiles[35 + Math.floor(i / 10)][35 + (i % 10)];
      t.structure = 'house';
      t.buildProgress = 100;
      t.hp = t.maxHp = 100;
    }
    expect(w.applyToolToTiles('civ_landfill', rectCoords(28, 28, 2, 2)).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_compost', rectCoords(32, 28, 2, 2)).appliedCount).toBe(1);
    finishAll(w, 'landfill');
    finishAll(w, 'compost_yard');

    // Compost handles all 30 houses -> landfill receives zero overflow and naturally decays
    w.tiles[28][28].landfillFill = 40;
    stepCivilizationsTick(w);
    expect(w.tiles[28][28].landfillFill!).toBeLessThan(40);

    // Full 100% landfill is actively mined down once a Plasma Gasifier is built
    w.tiles[28][28].landfillFill = 100;
    expect(w.applyToolToTiles('civ_plasma_waste', rectCoords(45, 28, 2, 2)).appliedCount).toBe(1);
    finishAll(w, 'plasma_gasifier');
    const plasma = w.tiles[28][45];
    expect(plasma.structure).toBe('plasma_gasifier');
    expect(plasmaGasifierMw(plasma)).toBeGreaterThanOrEqual(180);

    for (let i = 0; i < 15; i++) stepCivilizationsTick(w);
    expect(w.tiles[28][28].landfillFill!).toBeLessThan(98);

    // Save/load round-trip preserves compost_yard, plasma_gasifier, and zero_waste ordinance
    w.getChosenCiv().ordinances.zero_waste = true;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[28][32].structure).toBe('compost_yard');
    expect(loaded.tiles[28][45].structure).toBe('plasma_gasifier');
    expect(loaded.getChosenCiv().ordinances.zero_waste).toBe(true);
  });
});
