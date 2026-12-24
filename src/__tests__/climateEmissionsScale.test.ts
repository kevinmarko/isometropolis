import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateMayorApproval } from '../sim/mayor.ts';
import { climateCauseLines, emissionOf, sequestrationOf, stepSeaLevelTick } from '../sim/seaLevel.ts';
import { lotAreaRatio } from '../sim/constants.ts';
import type { StructureType, Tile } from '../types.ts';

/** Stamps a finished `w x h` building (primary tile at ox, oy) owned by `civId` and returns the primary tile. */
function stamp(world: WorldState, ox: number, oy: number, st: StructureType, civId: number, size = 1, level = 1): Tile {
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.terrain = 'grass';
      t.elevation = 2;
      t.ownerCivId = civId;
      t.structure = st;
      t.level = level as Tile['level'];
      t.buildProgress = 100;
      t.multiTileOrigin = size > 1 ? { x: ox, y: oy } : null;
      t.multiTileSize = size > 1 ? { w: size, h: size } : null;
    }
  }
  return world.tiles[oy][ox];
}

/** A world with nothing on it that emits or removes carbon, so each test counts only what it places. */
function quietWorld(): WorldState {
  const w = new WorldState('living_pantheon', 5101);
  for (const row of w.tiles) {
    for (const t of row) {
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      if (t.terrain === 'forest') t.terrain = 'grass';
    }
  }
  return w;
}

describe('Emissions scale with building size', () => {
  it('a 4x4 factory emits more than a 1x1 and no more than its area ratio', () => {
    const w = quietWorld();
    const civ = w.getChosenCiv();
    const small = stamp(w, 10, 10, 'factory', civ.id, 1, 1);
    const big = stamp(w, 20, 20, 'factory', civ.id, 4, 4);
    const area = lotAreaRatio('factory', 4, 4);
    expect(emissionOf(big)).toBeGreaterThan(emissionOf(small));
    expect(emissionOf(big)).toBeLessThanOrEqual(emissionOf(small) * area + 1e-9);
    // a taller building on the same lot puts out more, still within the lot's ratio
    const bigLow = stamp(w, 30, 30, 'factory', civ.id, 4, 1);
    expect(emissionOf(bigLow)).toBeLessThan(emissionOf(big));
    expect(emissionOf(bigLow)).toBeGreaterThan(emissionOf(small));
  });

  it('a 1x1 building emits exactly what it did before', () => {
    const w = quietWorld();
    const civ = w.getChosenCiv();
    const before: Array<[StructureType, number]> = [
      ['power_plant', 1.8],
      ['factory', 0.55],
      ['coal_mine', 0.8],
      ['oil_derrick', 0.7],
    ];
    before.forEach(([st, carbon], i) => {
      expect(emissionOf(stamp(w, 10 + i * 2, 10, st, civ.id, 1, 1))).toBe(carbon);
    });
    expect(sequestrationOf(stamp(w, 10, 14, 'park', civ.id, 1, 1))).toBe(0.14);
    // a building on its own base footprint is not "bigger" either
    expect(emissionOf(stamp(w, 14, 14, 'steel_mill', civ.id, 2, 1))).toBe(0.9);
    // a house emits nothing
    expect(emissionOf(stamp(w, 18, 14, 'house', civ.id))).toBe(0);
  });

  it('bigger sinks remove more, and the yearly report adds up the scaled numbers', () => {
    const w = quietWorld();
    const civ = w.getChosenCiv();
    const plant = stamp(w, 10, 10, 'factory', civ.id, 2, 2);
    const park = stamp(w, 20, 20, 'park', civ.id, 2, 1);
    expect(sequestrationOf(park)).toBeGreaterThan(0.14);
    const rep = stepSeaLevelTick(w, false).byCiv![civ.id];
    expect(rep.grossCarbon).toBeCloseTo(emissionOf(plant), 2);
    expect(rep.sequestration).toBeCloseTo(sequestrationOf(park), 2);
  });

  it('top emitters are sorted and capped at 4', () => {
    const w = quietWorld();
    const civ = w.getChosenCiv();
    stamp(w, 10, 10, 'power_plant', civ.id);
    stamp(w, 12, 10, 'power_plant', civ.id);
    stamp(w, 14, 10, 'refinery', civ.id);
    stamp(w, 16, 10, 'oil_derrick', civ.id);
    stamp(w, 18, 10, 'factory', civ.id);
    stamp(w, 20, 10, 'coal_mine', civ.id);
    stamp(w, 22, 10, 'incinerator', civ.id, 2);
    const top = stepSeaLevelTick(w, false).byCiv![civ.id].topEmitters;
    expect(top.length).toBe(4);
    expect(top.map((e) => e.structure)).toEqual(['power_plant', 'refinery', 'coal_mine', 'oil_derrick']);
    expect(top[0]).toEqual({ structure: 'power_plant', count: 2, carbon: 3.6 });
    for (let i = 1; i < top.length; i++) expect(top[i - 1].carbon).toBeGreaterThanOrEqual(top[i].carbon);
  });

  it('the climate panel names the causes in plain words', () => {
    const w = quietWorld();
    const civ = w.getChosenCiv();
    stamp(w, 10, 10, 'power_plant', civ.id);
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    rival.isAlive = true;
    stamp(w, 30, 30, 'power_plant', rival.id);
    stamp(w, 32, 30, 'power_plant', rival.id);
    const dirty = climateCauseLines(stepSeaLevelTick(w, false), civ.id).join(' | ');
    expect(dirty).toContain('Your city');
    expect(dirty).toContain('Rivals');
    expect(dirty).toContain('Coal');
    expect(dirty).toMatch(/wind|solar/i);
    expect(dirty).not.toMatch(/power_plant|netCarbon|byCiv/);

    w.tiles[10][10].structure = 'wind_turbine';
    const clean = climateCauseLines(stepSeaLevelTick(w, false), civ.id).join(' | ');
    expect(clean).toContain('no smoke');
  });

  it("a rival's emissions do not remove the player's green bonus", () => {
    const w = quietWorld();
    const civ = w.getChosenCiv();
    civ.era = 3;
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    rival.isAlive = true;

    // Approval eases toward its target one tick at a time, so let it settle before reading it.
    const settled = (): number => {
      stepSeaLevelTick(w, false);
      for (let i = 0; i < 40; i++) evaluateMayorApproval(w, civ, [], true);
      return civ.mayorApproval!;
    };
    const cleanWorld = settled();

    for (let i = 0; i < 6; i++) stamp(w, 30 + i * 2, 30, 'power_plant', rival.id);
    expect(settled()).toBe(cleanWorld);
    expect(w.seaLevelReport!.netCarbonPerTick).toBeGreaterThan(0);

    // ...while the player's own smoke does remove it
    stamp(w, 10, 10, 'power_plant', civ.id);
    expect(settled()).toBe(cleanWorld - 2);
  });
});
