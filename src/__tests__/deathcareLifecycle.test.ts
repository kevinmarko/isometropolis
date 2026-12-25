import { describe, expect, it } from 'vitest';
import { accumulateStructureCount, chooseAiBuild, createEmptyCounts } from '../sim/civAi.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { createDefaultDemographics } from '../sim/workforce.ts';
import {
  CEMETERY_CAPACITY_PER_LOT,
  CREMATORIUM_TRANSFER_PER_TICK,
  DEATHCARE_MIN_POP,
  hasDeathcareRoadAccess,
  isHearseHome,
  stepDeathcareTick,
} from '../sim/deathcare.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import type { StructureType, Tile, UnitAgent } from '../types.ts';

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

/** A finished 2x2 cemetery with its main tile at (ox, oy) and a road along its north side. Returns cells main-first. */
function placeBigCemetery(w: WorldState, ox: number, oy: number): { cells: Tile[]; road: Tile } {
  const civ = w.getChosenCiv();
  for (let y = oy - 3; y <= oy + 5; y++) {
    for (let x = ox - 3; x <= ox + 5; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  const cells: Tile[] = [];
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const t = w.tiles[oy + dy][ox + dx];
      t.structure = 'cemetery';
      t.buildProgress = 100;
      t.level = 1;
      t.roadConnected = true;
      t.multiTileOrigin = { x: ox, y: oy };
      t.multiTileSize = { w: 2, h: 2 };
      cells.push(t);
    }
  }
  const road = w.tiles[oy - 1][ox];
  road.structure = 'road';
  road.buildProgress = 100;
  return { cells, road };
}

function spawnHearse(w: WorldState, x: number, y: number, extra: Partial<UnitAgent> = {}): UnitAgent {
  return w.spawnUnit({
    role: 'hearse',
    civId: w.getChosenCiv().id,
    x: x + 0.5,
    y: y + 0.5,
    tx: x + 0.5,
    ty: y + 0.5,
    homeX: x,
    homeY: y,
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
    ...extra,
  });
}

describe('One rule for where a hearse can be based', () => {
  it('full 2x2 cemetery takes no burials in its other cells', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 400;
    civ.pendingDeceased = 40;
    const { cells } = placeBigCemetery(w, 20, 20);
    cells[0].cemeteryUsed = CEMETERY_CAPACITY_PER_LOT;
    spawnHearse(w, 20, 20, { state: 'return', carryAmount: 10 });

    for (let i = 0; i < 80; i++) stepUnitsRealtime(w, 0.25);

    expect(cells.slice(1).map((c) => c.cemeteryUsed ?? 0)).toEqual([0, 0, 0]);
    expect(cells[0].cemeteryUsed).toBe(CEMETERY_CAPACITY_PER_LOT);
  });

  it('hearse re-homes only to a main tile', () => {
    const w = new WorldState();
    w.getChosenCiv().population = 400;
    placeBigCemetery(w, 24, 20);
    // Parked beside the far corner, homed on a lot that no longer holds anything.
    const hearse = spawnHearse(w, 26, 21, { homeX: 30, homeY: 30 });

    stepUnitsRealtime(w, 0.25);

    expect(hearse.hp).toBeGreaterThan(0);
    expect([hearse.homeX, hearse.homeY]).toEqual([24, 20]);
  });

  it('town whose only cemetery is full spawns no hearse', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    const { cells } = placeBigCemetery(w, 20, 20);
    cells[0].cemeteryUsed = CEMETERY_CAPACITY_PER_LOT;
    let hearseSpawns = 0;
    const spawn = w.spawnUnit.bind(w);
    w.spawnUnit = (u) => {
      if (u.role === 'hearse') hearseSpawns++;
      return spawn(u);
    };

    for (let tick = 0; tick < 6; tick++) {
      civ.population = 400;
      w.stepWorldTick();
      for (let f = 0; f < 5; f++) w.stepRealtime(0.1);
    }

    expect(cells[0].cemeteryUsed).toBe(CEMETERY_CAPACITY_PER_LOT);
    expect(hearseSpawns).toBe(0);
  });

  it('old hidden burials are cleared on the first tick', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 400;
    const { cells, road } = placeBigCemetery(w, 20, 20);
    cells[0].cemeteryUsed = CEMETERY_CAPACITY_PER_LOT;
    cells[1].cemeteryUsed = 34;
    cells[3].cemeteryUsed = 7;
    const dirty: string[] = [];
    w.markTileDirty = (x: number, y: number) => void dirty.push(`${x},${y}`);

    const report = stepDeathcareTick(w, civ, [...cells, road], true);

    expect(cells.slice(1).map((c) => c.cemeteryUsed)).toEqual([undefined, undefined, undefined]);
    expect(cells[0].cemeteryUsed).toBe(CEMETERY_CAPACITY_PER_LOT);
    expect(report.cemeteryUsed).toBe(CEMETERY_CAPACITY_PER_LOT);
    expect(dirty).toContain('21,20');
  });

  it('accepts only a finished main tile with room (or a working crematorium)', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    const { cells } = placeBigCemetery(w, 20, 20);
    const [main, side] = cells;
    const home = (t: Tile): boolean => isHearseHome(t, civ.id);

    expect(home(main)).toBe(true);
    expect(home(side)).toBe(false);
    expect(isHearseHome(main, civ.id + 1)).toBe(false);
    main.cemeteryUsed = CEMETERY_CAPACITY_PER_LOT;
    expect(home(main)).toBe(false);
    main.cemeteryTransferring = true;
    expect(home(main)).toBe(true);
    main.cemeteryConsecrated = true;
    expect(home(main)).toBe(false);

    const crem = w.tiles[20][30];
    crem.ownerCivId = civ.id;
    crem.structure = 'crematorium';
    crem.buildProgress = 100;
    crem.powered = true;
    crem.watered = true;
    crem.roadConnected = true;
    expect(home(crem)).toBe(true);
    crem.watered = false;
    expect(home(crem)).toBe(false);
  });

  // Control for the two "spawns no hearse" cases: the same town with room and a road does get one.
  it('a cemetery with room and a road gets a hearse', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    placeBigCemetery(w, 20, 20);
    w.units = [];
    let hearseSpawns = 0;
    const spawn = w.spawnUnit.bind(w);
    w.spawnUnit = (u) => {
      if (u.role === 'hearse') hearseSpawns++;
      return spawn(u);
    };

    for (let tick = 0; tick < 6; tick++) {
      civ.population = 400;
      w.stepWorldTick();
      for (let f = 0; f < 5; f++) w.stepRealtime(0.1);
    }

    expect(hearseSpawns).toBe(1);
  });

  // Spawning may be stricter than staying: a town needs a road to get a hearse, but losing the road does not remove it.
  it('a cemetery with no road gets no hearse, and one already based there is not removed and respawned', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    const { cells, road } = placeBigCemetery(w, 20, 20);
    road.structure = 'none';
    for (const c of cells) c.roadConnected = false;
    let hearseSpawns = 0;
    const spawn = w.spawnUnit.bind(w);
    w.spawnUnit = (u) => {
      if (u.role === 'hearse') hearseSpawns++;
      return spawn(u);
    };
    const tick = () => {
      civ.population = 400;
      w.stepWorldTick();
      for (let f = 0; f < 5; f++) w.stepRealtime(0.1);
    };

    for (let i = 0; i < 4; i++) tick();
    expect(hearseSpawns).toBe(0);

    const hearse = spawnHearse(w, 20, 20);
    hearseSpawns = 0;
    for (let i = 0; i < 4; i++) tick();
    expect(hearse.hp).toBeGreaterThan(0);
    expect(hearseSpawns).toBe(0);
  });
});

describe('Yearly deathcare figures use the real pace year', () => {
  function crematoriumReport(paceYearTicks: number) {
    const w = new WorldState();
    w.paceYearTicks = paceYearTicks;
    const civ = w.getChosenCiv();
    civ.population = 450;
    const crem = w.tiles[20][20];
    crem.ownerCivId = civ.id;
    crem.structure = 'crematorium';
    crem.buildProgress = 100;
    crem.level = 1;
    crem.powered = true;
    crem.watered = true;
    crem.roadConnected = true;
    return stepDeathcareTick(w, civ, [crem], false);
  }

  it('level-1 crematorium reports 384 per year on a 96-tick year', () => {
    expect(crematoriumReport(96).crematoriumCapacityPerYear).toBe(4 * 96);
  });

  it('deaths per year scales with the pace year', () => {
    const short = crematoriumReport(12).deathsPerYear;
    const long = crematoriumReport(96).deathsPerYear;
    expect(short).toBeGreaterThan(0);
    // Both are rounded from the same per-tick rate, 8x apart.
    expect(Math.abs(long - short * 8)).toBeLessThanOrEqual(4);
  });
});

describe('rival towns replace full cemeteries', () => {
  const QUIET_SYS = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;

  /** How many cemeteries an era-1 rival town of 300 wishes for while it has one 2x2 cemetery holding `used`. */
  function cemeteriesWanted(used: number, building = 0): number {
    const w = new WorldState();
    for (const c of w.civs) c.autoBuild = false;
    const civ = w.getChosenCiv();
    civ.era = 1;
    civ.population = 300;
    civ.housingCap = 1000;
    civ.wood = civ.stone = civ.gold = 50000;
    const { cells } = placeBigCemetery(w, 20, 20);
    cells[0].cemeteryUsed = used;
    const stat = createEmptyCounts();
    for (const t of cells) accumulateStructureCount(w, stat, t);
    if (building) stat.unfinished.cemetery = building;
    const pending: Partial<Record<StructureType, number>> = {};
    // Walk the wishlist as if every pick were placed this tick.
    for (let i = 0; i < 800; i++) {
      const opts = { computer: true, pending, tick: 1, siteFor: (): Tile => w.tiles[50][50] };
      const d = chooseAiBuild(w, civ, stat, QUIET_SYS, 120, opts);
      if (!d) break;
      pending[d] = (pending[d] ?? 0) + 1;
    }
    return pending.cemetery ?? 0;
  }

  it('AI town with a full cemetery wants another at era 1', () => {
    expect(cemeteriesWanted(CEMETERY_CAPACITY_PER_LOT)).toBe(1);
    // ...but not a second one while the replacement is still going up.
    expect(cemeteriesWanted(CEMETERY_CAPACITY_PER_LOT, 1)).toBe(0);
  });

  it('does not want one while plots remain', () => {
    expect(cemeteriesWanted(CEMETERY_CAPACITY_PER_LOT - 50)).toBe(0);
  });
});
