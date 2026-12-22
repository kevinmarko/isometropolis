import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createDefaultDemographics } from '../sim/workforce.ts';
import {
  CEMETERY_CAPACITY_PER_LOT,
  CREMATORIUM_TRANSFER_PER_TICK,
  DEATHCARE_MIN_POP,
  hasDeathcareRoadAccess,
  stepDeathcareTick,
} from '../sim/deathcare.ts';
import { stepUnitsRealtime } from '../sim/units.ts';

describe('Wave 3 Pillar 2: Real Deathcare Dispatch & Cemetery Lifecycle', () => {
  it('gates cemetery and crematorium operations on adjacent road access', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = DEATHCARE_MIN_POP + 240;
    civ.pendingDeceased = 12;

    const cem = w.tiles[20][20];
    cem.ownerCivId = civ.id;
    cem.structure = 'cemetery';
    cem.buildProgress = 100;
    cem.level = 1;
    cem.roadConnected = false;

    const crem = w.tiles[20][24];
    crem.ownerCivId = civ.id;
    crem.structure = 'crematorium';
    crem.buildProgress = 100;
    crem.powered = true;
    crem.watered = true;
    crem.roadConnected = false;

    expect(hasDeathcareRoadAccess(w.tiles, cem)).toBe(false);
    const disconnectedReport = stepDeathcareTick(w, civ, [cem, crem], true);
    expect(disconnectedReport.disconnectedFacilities).toBe(2);
    expect(disconnectedReport.cemeteryCapacity).toBe(0);
    expect(disconnectedReport.crematoriumCapacityPerYear).toBe(0);

    // Connect an adjacent road -> both facilities come online
    const rd = w.tiles[20][21];
    rd.ownerCivId = civ.id;
    rd.structure = 'road';
    rd.buildProgress = 100;
    crem.roadConnected = true;

    const connectedReport = stepDeathcareTick(w, civ, [cem, crem, rd], true);
    expect(connectedReport.disconnectedFacilities).toBe(0);
    expect(connectedReport.cemeteryCapacity).toBe(CEMETERY_CAPACITY_PER_LOT);
    expect(connectedReport.crematoriumCapacityPerYear).toBeGreaterThan(0);
  });

  it('dispatches hearses to plagued houses first and aging districtCohorts second', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    for (let x = 20; x <= 26; x++) {
      for (let y = 20; y <= 26; y++) {
        w.tiles[y][x].terrain = 'grass';
        w.tiles[y][x].elevation = 1;
        w.tiles[y][x].ownerCivId = civ.id;
      }
    }
    w.tiles[20][20].structure = 'cemetery';
    w.tiles[20][20].buildProgress = 100;
    w.tiles[20][20].roadConnected = true;
    w.tiles[20][21].structure = 'road';
    w.tiles[20][21].buildProgress = 100;

    // Aging district home
    const agingHome = w.tiles[22][24];
    agingHome.structure = 'house';
    agingHome.buildProgress = 100;
    agingHome.districtId = 7;
    civ.demographics = {
      ...(civ.demographics ?? createDefaultDemographics(civ.population, civ.era)),
      districtCohorts: [
        {
          districtId: 7,
          districtName: 'Old Quarter',
          population: 90,
          avgCohortAgeYears: 58,
          seniorSharePct: 30,
          cohorts: { youth: 20, workingAge: 43, seniors: 27 },
          seniorCareDemandFactor: 1.35,
          schoolDemandFactor: 0.7,
          hospitalAccessPct: 70,
          parkAccessPct: 70,
          transitAccessPct: 70,
        },
      ],
    };

    const hearse = w.spawnUnit({
      role: 'hearse',
      civId: civ.id,
      x: 20.5,
      y: 20.5,
      tx: 20.5,
      ty: 20.5,
      homeX: 20,
      homeY: 20,
      hp: 80,
      maxHp: 80,
      attack: 0,
      state: 'idle',
      carryType: 'none',
      carryAmount: 0,
      cooldown: 0,
      era: 1,
      animPhase: 0,
      stateTimer: 0,
    });

    // No plague yet -> dispatches to aging district cohort
    w.totalTicks = 30;
    stepUnitsRealtime(w, 0.25);
    expect(hearse.hearseTask).toBe('aging');
    expect(hearse.hearseDestX).toBe(24);
    expect(hearse.hearseDestY).toBe(22);

    // Reset hearse idle & add plague house -> plague takes priority
    hearse.state = 'idle';
    hearse.stateTimer = 0;
    w.totalTicks += 30;
    const plagueHouse = w.tiles[21][22];
    plagueHouse.structure = 'house';
    plagueHouse.buildProgress = 100;
    plagueHouse.plagueTimer = 10;

    stepUnitsRealtime(w, 0.25);
    expect(hearse.hearseTask).toBe('plague');
    expect(hearse.hearseDestX).toBe(22);
    expect(hearse.hearseDestY).toBe(21);
  });

  it('supports Transfer to Crematorium and Consecrate Historic Memorial Park with persistence', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.gold = 500;
    const cem = w.tiles[20][20];
    cem.ownerCivId = civ.id;
    cem.structure = 'cemetery';
    cem.buildProgress = 100;
    cem.roadConnected = true;
    cem.cemeteryUsed = CEMETERY_CAPACITY_PER_LOT;

    const rd = w.tiles[20][21];
    rd.ownerCivId = civ.id;
    rd.structure = 'road';
    rd.buildProgress = 100;

    const crem = w.tiles[20][22];
    crem.ownerCivId = civ.id;
    crem.structure = 'crematorium';
    crem.buildProgress = 100;
    crem.powered = true;
    crem.watered = true;
    crem.roadConnected = true;

    const tr = w.toggleCemeteryTransfer(20, 20);
    expect(tr.ok).toBe(true);
    expect(tr.transferring).toBe(true);

    // Ensure crematorium utility flags stay online for isolated stepDeathcareTick test
    crem.powered = true;
    crem.watered = true;
    crem.roadConnected = true;
    const beforeUsed = cem.cemeteryUsed ?? 0;
    stepDeathcareTick(w, civ, [cem, rd, crem], true);
    expect(cem.cemeteryUsed).toBeCloseTo(beforeUsed - CREMATORIUM_TRANSFER_PER_TICK, 1);

    // Stop transfer and consecrate full cemetery as Historic Memorial Park
    w.toggleCemeteryTransfer(20, 20);
    cem.cemeteryUsed = CEMETERY_CAPACITY_PER_LOT;
    const con = w.consecrateCemeteryMemorial(20, 20);
    expect(con.ok).toBe(true);
    expect(cem.cemeteryConsecrated).toBe(true);
    expect(cem.historic).toBe(true);

    // Compact save/load preserves transfer & consecrated flags
    cem.cemeteryTransferring = true;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[20][20].cemeteryConsecrated).toBe(true);
    expect(loaded.tiles[20][20].cemeteryTransferring).toBe(true);
    expect(loaded.tiles[20][20].historic).toBe(true);
  });
});
