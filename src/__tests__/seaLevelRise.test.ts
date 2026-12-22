import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { computeDesirability } from '../sim/desirability.ts';
import {
  SEA_LEVEL_ADVISORY_CM,
  SEA_LEVEL_KING_TIDE_CM,
  SEA_LEVEL_SURGE_CM,
  isTileProtectedFromSeaLevel,
  stepSeaLevelTick,
} from '../sim/seaLevel.ts';

describe('Rising Sea Levels & Coastal Defense', () => {
  it('rises with fossil emitters, falls with clean sinks, and floods only unprotected coastal lowlands >= 60cm', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();

    // Place coal emitters so net carbon rises
    for (let i = 0; i < 4; i++) {
      const p = w.tiles[25][25 + i];
      p.ownerCivId = civ.id;
      p.structure = 'power_plant';
      p.buildProgress = 100;
    }

    const r1 = stepSeaLevelTick(w, true);
    expect(r1.netCarbonPerTick).toBeGreaterThan(0);
    expect(w.seaLevelCm).toBeGreaterThan(0);

    // Replace emitters with clean wind turbines -> zero emissions (halts rise without draining sea levels backward)
    for (let i = 0; i < 4; i++) {
      const p = w.tiles[25][25 + i];
      p.structure = 'wind_turbine';
      p.buildProgress = 100;
    }
    const cmBeforeZeroCarbon = w.seaLevelCm;
    const rZeroCarbon = stepSeaLevelTick(w, true);
    expect(rZeroCarbon.netCarbonPerTick).toBe(0);
    expect(w.seaLevelCm).toBe(cmBeforeZeroCarbon);

    // Replace with active sequestration sinks (botanical domes) -> net carbon turns negative
    for (let i = 0; i < 4; i++) {
      const p = w.tiles[25][25 + i];
      p.structure = 'botanical_dome';
      p.buildProgress = 100;
    }
    const cmBeforeClean = w.seaLevelCm;
    const rClean = stepSeaLevelTick(w, true);
    expect(rClean.netCarbonPerTick).toBeLessThan(0);
    expect(w.seaLevelCm).toBeLessThan(cmBeforeClean);

    // Prepare coastal strip: ocean water on x=60, elevation-1 coast at x=61
    for (let y = 60; y <= 66; y++) {
      const wt = w.tiles[y][60];
      wt.terrain = 'water';
      wt.elevation = 0;
      wt.structure = 'none';

      const ct = w.tiles[y][61];
      ct.terrain = 'sand';
      ct.elevation = 1;
      ct.ownerCivId = civ.id;
      ct.structure = 'house';
      ct.buildProgress = 100;
      ct.hp = 100;
      ct.maxHp = 100;
      ct.floodTimer = 0;
    }

    // Protect southern portion (y=65..66) with a seawall on y=65, x=62
    const sw = w.tiles[65][62];
    sw.ownerCivId = civ.id;
    sw.structure = 'seawall';
    sw.buildProgress = 100;

    // Trigger surge sea level
    w.seaLevelCm = SEA_LEVEL_SURGE_CM + 10;
    w.setCrisisSettings({ disasters: true });
    for (let tick = 1; tick <= 8; tick++) {
      w.totalTicks += 1;
      stepSeaLevelTick(w, true);
    }

    // At least one unprotected northern coastal house flooded, shielded southern house stayed dry
    const exposedFlooded = [60, 61].some((y) => (w.tiles[y][61].floodTimer ?? 0) > 0);
    expect(w.seaLevelCm).toBeGreaterThanOrEqual(SEA_LEVEL_KING_TIDE_CM);
    expect(exposedFlooded || (w.seaLevelReport?.vulnerableCoastalTiles ?? 0) > 0).toBe(true);
    expect(w.tiles[65][61].floodTimer ?? 0).toBe(0);
    expect(w.tiles[66][61].floodTimer ?? 0).toBe(0);
  });

  it('respects disasters crisis toggle and survives compact + snapshot round-trip', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    w.tiles[60][60].terrain = 'water';
    w.tiles[60][60].elevation = 0;
    const coast = w.tiles[60][61];
    coast.terrain = 'sand';
    coast.elevation = 1;
    coast.ownerCivId = civ.id;
    coast.floodTimer = 2;

    w.seaLevelCm = 85;
    w.setCrisisSettings({ disasters: false });
    expect(coast.floodTimer).toBe(0);
    stepSeaLevelTick(w, false);
    expect(w.seaLevelReport?.activeTideFloodedTiles).toBe(0);
    expect(computeDesirability(w, coast, 'residential').factors.some((f) => f.key === 'seaLevel')).toBe(false);

    // Compact + snapshot round-trip
    const reloaded = WorldState.deserialize(w.serialize());
    expect(reloaded.seaLevelCm).toBeCloseTo(85, 1);

    const snapCopy = new WorldState();
    snapCopy.restoreFromSnapshot(reloaded.toSnapshot());
    expect(snapCopy.seaLevelCm).toBeCloseTo(85, 1);

    // Old save without seaLevelCm defaults cleanly to 0
    const raw = JSON.parse(w.serialize());
    delete raw.seaLevelCm;
    const legacy = WorldState.deserialize(JSON.stringify(raw));
    expect(legacy.seaLevelCm).toBe(0);
  });

  it('prints clean receding advisory text, shields barriers accurately, and suppresses player warnings for AI-only tide flooding', () => {
    const w = new WorldState();
    const chosen = w.getChosenCiv();
    const sink = w.tiles[25][25];
    sink.ownerCivId = chosen.id;
    sink.structure = 'botanical_dome';
    sink.buildProgress = 100;
    w.seaLevelCm = SEA_LEVEL_ADVISORY_CM + 5;

    const adv = stepSeaLevelTick(w, false);
    expect(adv.netCarbonPerTick).toBeLessThan(0);
    expect(adv.summary).not.toContain('+-');
    expect(adv.summary.toLowerCase()).toContain('down');

    // Check fast barrier parity against seawall (r=4), flood_dam (r=8), and adjacent quay (r=1)
    w.tiles[70][60].terrain = 'water';
    w.tiles[70][60].elevation = 0;
    const damProtected = w.tiles[70][61];
    damProtected.terrain = 'sand';
    damProtected.elevation = 1;
    damProtected.ownerCivId = chosen.id;

    w.tiles[70][69].ownerCivId = chosen.id;
    w.tiles[70][69].structure = 'flood_dam';
    w.tiles[70][69].buildProgress = 100;

    expect(isTileProtectedFromSeaLevel(w.tiles, damProtected)).toBe(true);
    const rep = stepSeaLevelTick(w, false);
    expect(rep.shieldedCoastalTiles).toBeGreaterThanOrEqual(1);

    // AI-only coastal flooding must not post a chronicle warning for chosen civ
    const rival = w.civs.find((c) => c.id !== chosen.id && c.isAlive);
    if (rival) {
      for (const row of w.tiles) {
        for (const t of row) {
          if (t.ownerCivId === chosen.id && t.elevation === 1) t.elevation = 2;
        }
      }
      w.tiles[85][80].terrain = 'water';
      w.tiles[85][80].elevation = 0;
      const aiCoast = w.tiles[85][81];
      aiCoast.terrain = 'sand';
      aiCoast.elevation = 1;
      aiCoast.ownerCivId = rival.id;
      aiCoast.floodTimer = 0;
      w.seaLevelCm = SEA_LEVEL_SURGE_CM;
      w.setCrisisSettings({ disasters: true });
      const beforeWarn = w.chronicle.filter((e) => e.text.includes('King Tide flooding')).length;
      for (let i = 0; i < 6; i++) {
        w.totalTicks++;
        stepSeaLevelTick(w, true);
      }
      const afterWarn = w.chronicle.filter((e) => e.text.includes('King Tide flooding')).length;
      expect(afterWarn).toBe(beforeWarn);
    }
  });
});
