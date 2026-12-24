import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { PACE_YEAR_TICKS } from '../sim/calendar.ts';
import {
  SEA_LEVEL_KING_TIDE_CM,
  SEA_LEVEL_OLD_SAVE_CAP_CM,
  SEA_LEVEL_SURGE_CM,
  SEA_RISE_MAX_CM_PER_TICK,
  climateCauseLines,
  seaLevelDeltaPerTick,
  stepSeaLevelTick,
} from '../sim/seaLevel.ts';
import type { StructureType } from '../types.ts';

/** A world with nothing that emits or removes carbon, then `count` of each listed building for the player. */
function worldWith(buildings: ReadonlyArray<[StructureType, number]>): WorldState {
  const w = new WorldState('living_pantheon', 5201);
  for (const row of w.tiles) {
    for (const t of row) {
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      if (t.terrain === 'forest') t.terrain = 'grass';
    }
  }
  let x = 10;
  for (const [structure, count] of buildings) {
    for (let i = 0; i < count; i++, x += 2) {
      const t = w.tiles[20][x];
      t.ownerCivId = w.chosenCivId;
      t.structure = structure;
      t.level = 1;
      t.buildProgress = 100;
    }
  }
  return w;
}

describe('The sea rises over decades, not minutes', () => {
  it('net carbon of 10 reaches 60 cm no earlier than pace year 15', () => {
    // five coal plants and two manufactories: 10.1 net
    const w = worldWith([
      ['power_plant', 5],
      ['factory', 2],
    ]);
    expect(stepSeaLevelTick(w, false).netCarbonPerTick).toBeCloseTo(10.1, 1);
    // nothing changes from tick to tick here, so a short run gives the rate
    const sample = 100;
    for (let i = 0; i < sample; i++) stepSeaLevelTick(w, true);
    const ticks = SEA_LEVEL_KING_TIDE_CM / (w.seaLevelCm / sample);
    expect(ticks).toBeGreaterThanOrEqual(15 * PACE_YEAR_TICKS);
    expect(ticks).toBeLessThanOrEqual(30 * PACE_YEAR_TICKS);
  });

  it('a very dirty world meets king tides near year 20 and building damage near year 35', () => {
    const fastest = seaLevelDeltaPerTick(10_000);
    expect(fastest).toBe(SEA_RISE_MAX_CM_PER_TICK);
    const yearOf = (cm: number): number => cm / fastest / PACE_YEAR_TICKS;
    expect(yearOf(SEA_LEVEL_KING_TIDE_CM)).toBeGreaterThanOrEqual(15);
    expect(yearOf(SEA_LEVEL_KING_TIDE_CM)).toBeLessThanOrEqual(22);
    expect(yearOf(SEA_LEVEL_SURGE_CM)).toBeGreaterThanOrEqual(28);
    expect(yearOf(SEA_LEVEL_SURGE_CM)).toBeLessThanOrEqual(38);
  });

  it('small net carbon still moves the sea (not rounded away)', () => {
    const w = worldWith([['factory', 1]]);
    w.seaLevelCm = 40;
    for (let i = 0; i < 200; i++) stepSeaLevelTick(w, true);
    expect(w.seaLevelCm - 40).toBeCloseTo(200 * seaLevelDeltaPerTick(0.55), 3);
    expect(w.seaLevelCm).toBeGreaterThan(40.05);
  });

  it('falls when net is negative', () => {
    const w = worldWith([['botanical_conservatory', 4]]);
    w.seaLevelCm = 40;
    const rep = stepSeaLevelTick(w, true);
    expect(rep.netCarbonPerTick).toBeLessThan(0);
    expect(w.seaLevelCm).toBeLessThan(40);
    expect(rep.cmPerPaceYear).toBeLessThan(0);
    expect(rep.yearsToNextStage).toBeUndefined();
    expect(climateCauseLines(rep, w.chosenCivId).join(' ')).toContain('going back down');
  });

  it('says how many years remain until the next warning line', () => {
    const w = worldWith([['power_plant', 20]]);
    w.setPaceYearTicks(PACE_YEAR_TICKS);
    w.seaLevelCm = 40;
    const rep = stepSeaLevelTick(w, false);
    expect(rep.cmPerPaceYear).toBeCloseTo(seaLevelDeltaPerTick(rep.netCarbonPerTick) * PACE_YEAR_TICKS, 2);
    expect(rep.yearsToNextStage).toBe(Math.ceil(20 / (seaLevelDeltaPerTick(rep.netCarbonPerTick) * PACE_YEAR_TICKS)));
    expect(climateCauseLines(rep, w.chosenCivId).join(' ')).toContain(`about ${rep.yearsToNextStage} years until king tides`);
  });

  it('an old save at 150 cm loads at 30, once only', () => {
    const w = worldWith([]);
    w.seaLevelCm = 150;
    const old = JSON.parse(w.serialize());
    delete old.climatePace;
    const loaded = WorldState.deserialize(JSON.stringify(old));
    expect(loaded.seaLevelCm).toBe(SEA_LEVEL_OLD_SAVE_CAP_CM);
    expect(SEA_LEVEL_OLD_SAVE_CAP_CM).toBe(30);

    // the reloaded game is a new-pace game: what it reaches from here is kept
    loaded.seaLevelCm = 45;
    expect(WorldState.deserialize(loaded.serialize()).seaLevelCm).toBe(45);

    // an old save already below the cap keeps its level
    old.seaLevelCm = 12.5;
    expect(WorldState.deserialize(JSON.stringify(old)).seaLevelCm).toBe(12.5);

    // the snapshot path follows the same rule
    const snap = w.toSnapshot();
    delete snap.climatePace;
    const restored = new WorldState();
    restored.restoreFromSnapshot(snap);
    expect(restored.seaLevelCm).toBe(SEA_LEVEL_OLD_SAVE_CAP_CM);
  });

  it('saving and loading a new-pace world keeps the level and then moves like the live one', () => {
    const w = worldWith([['power_plant', 6]]);
    w.seaLevelCm = 120.12345;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.seaLevelCm).toBe(120.12345);
    const snapped = new WorldState();
    snapped.restoreFromSnapshot(w.toSnapshot());
    expect(snapped.seaLevelCm).toBe(120.12345);
    for (let i = 0; i < 20; i++) {
      stepSeaLevelTick(w, true);
      stepSeaLevelTick(loaded, true);
    }
    expect(loaded.seaLevelCm).toBe(w.seaLevelCm);
  });
});
