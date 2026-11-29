import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { computeServiceCapacity, getServiceCoverage, type ServiceStation } from '../sim/serviceCapacity.ts';
import { MAP_SIZE } from '../types.ts';
import type { MunicipalBond, UtilityPeakReport } from '../types.ts';

/** Game state the player needs to see reaches the ticker and the dock. */
describe('UI visibility of game systems', () => {
  it('the newest chronicle events keep their ticker slots even when standing headlines fill the cap', () => {
    const world = new WorldState();
    const chosen = world.getChosenCiv();
    // Plenty of standing headlines: a crisis-level grid, low water, and bonds in arrears...
    chosen.utilityPeakReport = {
      civId: chosen.id,
      gridStatus: 'rolling_brownouts',
      waterStatus: 'low_pressure',
      priorityMode: 'balanced',
      effectivePowerCap: 100,
      powerLoadPct: 131,
      substationCount: 0,
      substationBufferBonusPct: 0,
      brownoutBuildingCount: 14,
      lowPressureBuildingCount: 9,
      peakingFuelCostGold: 0,
      industrialOutputMult: 1,
      residentialHealthDelta: 0,
    } as UtilityPeakReport;
    const bond: MunicipalBond = {
      id: 'b1',
      tier: 'civic',
      label: 'Civic Bond',
      principal: 400,
      remainingTicks: 50,
      totalTicks: 100,
      paymentPerTick: 6,
      interestRatePct: 5,
      arrears: 37,
      missedPayments: 2,
    };
    chosen.bonds = [bond];
    // ...and a dozen filler events of which only the newest 3 should be in the ticker.
    for (let i = 0; i < 12; i++) world.chronicle.unshift({ id: 1000 + i, text: `Event ${i}`, severity: 'info' });
    const heads = generateCityHeadlines(world);
    expect(heads.length).toBeLessThanOrEqual(10);
    const ids = heads.map((h) => h.id);
    for (const id of [1011, 1010, 1009]) expect(ids).toContain(`chron-${id}`);
    const text = heads.map((h) => h.text).join('\n');
    expect(text).toContain('Rolling Brownouts: 14 buildings');
    expect(text).toContain('Low Water Pressure: 9 buildings');
    expect(text).toContain('Bond Arrears: 37🪙 overdue (2 missed payments');
    // Warnings come before plain info.
    const rank = { urgent: 0, warn: 1, deal: 2, info: 3, good: 3 } as const;
    const standing = heads.filter((h) => !h.id.startsWith('chron-'));
    for (let i = 1; i < standing.length; i++) {
      expect(rank[standing[i].severity]).toBeGreaterThanOrEqual(rank[standing[i - 1].severity]);
    }
  });

  it('a rival fleet sailing at the player is an urgent headline pointing at the landing', () => {
    const world = new WorldState();
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    rival.aiRivalry = {
      tension: {},
      wars: {},
      truceUntil: {},
      naval: {
        enemyId: chosen.id,
        phase: 'sailing',
        startTick: 0,
        phaseTick: 0,
        port: { x: 10, y: 10 },
        homeWater: { x: 11, y: 10 },
        landing: { x: 60, y: 61 },
        landingWater: { x: 59, y: 61 },
        target: { x: 70, y: 70 },
        seaTiles: 40,
        shipIds: [],
        troopIds: [],
        boardedCount: 0,
        warned: true,
      },
    } as never;
    const head = generateCityHeadlines(world).find((h) => h.id.startsWith(`naval-${rival.id}`));
    expect(head?.severity).toBe('urgent');
    expect(head?.focusTile).toEqual({ x: 60, y: 61 });
  });

  it('service coverage is the residents-weighted strength (far homes count at their far strength)', () => {
    const world = new WorldState();
    const civId = world.chosenCivId;
    const idx = (x: number, y: number): number => y * MAP_SIZE + x;
    const housing = [];
    for (let i = 0; i < 4; i++) {
      world.tiles[60][40 + i].ownerCivId = civId; // 4 x 100 near the school
      world.tiles[150][150 + i].ownerCivId = civId; // 4 x 100 far away
      housing.push({ idx: idx(40 + i, 60), cap: 100 }, { idx: idx(150 + i, 150), cap: 100 });
    }
    world.getChosenCiv().residents = 800;
    const school = world.tiles[61][41];
    school.ownerCivId = civId;
    const st: ServiceStation = { tile: school, civId, kind: 'education', radius: 10, capacity: 5000 };
    computeServiceCapacity(world, [st], new Map([[civId, housing]]));
    // Half live near the school (100%), half far past it (the 10% far floor).
    expect(getServiceCoverage(world, civId, 'education')).toBeCloseTo(0.55);
    expect(getServiceCoverage(world, civId, 'police')).toBeCloseTo(0);
  });
});
