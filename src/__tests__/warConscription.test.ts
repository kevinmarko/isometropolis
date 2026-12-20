import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { conscriptDraw, conscriptionOutputMult, conscriptsTaken } from '../sim/war/conscription.ts';
import {
  evaluateCivWorkforceAndDemographics,
  getCivActiveWorkforce,
  getCivEmployedWorkforce,
  type CivWorkforceEvalInput,
} from '../sim/workforce.ts';
import type { Civilization, UnitAgent, UnitRole, WarEconomyState } from '../types.ts';

function u(role: UnitRole, civId: number): UnitAgent {
  return { id: Math.floor(Math.random() * 1e9), role, civId, hp: 10 } as unknown as UnitAgent;
}

function war(outputMult: number): WarEconomyState {
  return { weariness: 0, conscripts: 0, outputMult, armorySupply: 1, lossesThisTick: 0 };
}

describe('conscription', () => {
  it('counts living combat units by weight and ignores monsters and raiders', () => {
    const units = [
      u('soldier', 1),
      u('cavalry', 1),
      u('siege', 1),
      u('dragon', 1),
      u('soldier', 2),
      { ...u('soldier', 1), hp: 0 },
      { ...u('archer', 1), isRaider: true },
    ];
    expect(conscriptDraw(units, 1)).toBe(1 + 1.5 + 2);
    expect(conscriptDraw([], 1)).toBe(0);
  });

  it('clamps output between 0.5 and 1 and survives an empty workforce', () => {
    expect(conscriptionOutputMult(200, 0)).toBe(1);
    expect(conscriptionOutputMult(200, 10)).toBe(1); // within the free garrison (5% of 200)
    expect(conscriptionOutputMult(200, 40)).toBeCloseTo(0.85); // 30 beyond the free 10
    expect(conscriptsTaken(200, 40)).toBe(30);
    expect(conscriptsTaken(200, 4)).toBe(0);
    expect(conscriptsTaken(0, 12)).toBe(12);
    expect(conscriptionOutputMult(200, 400)).toBe(0.5);
    expect(conscriptionOutputMult(0, 0)).toBe(1);
    expect(conscriptionOutputMult(0, 12)).toBe(0.5);
    expect(conscriptionOutputMult(-5, 0)).toBe(1);
    expect(conscriptionOutputMult(NaN, 10)).toBe(0.5);
    expect(Number.isFinite(conscriptionOutputMult(200, Infinity))).toBe(true);
  });

  it('a civ with outputMult 0.6 fills fewer jobs than the same civ at 1', () => {
    // One world, evaluated twice: the only difference between the two readings is outputMult.
    const w = new WorldState('living_pantheon', 4242);
    for (let i = 0; i < 3; i++) w.stepWorldTick();
    const civ = w.getChosenCiv() as Civilization;

    civ.warEconomy = war(1);
    const activePeace = getCivActiveWorkforce(civ);
    const employedPeace = getCivEmployedWorkforce(civ);
    civ.warEconomy = war(0.6);
    expect(getCivActiveWorkforce(civ)).toBe(activePeace);
    expect(getCivEmployedWorkforce(civ)).toBeLessThan(employedPeace);
    expect(employedPeace).toBe(activePeace);

    // The workforce evaluation fills fewer jobs and, with skilled jobs to staff, staffs fewer of them.
    const input: CivWorkforceEvalInput = {
      schools: 2,
      workshops: 2,
      academies: 2,
      universities: 1,
      domes: 0,
      spaceports: 0,
      officeCount: 6,
      mageTowers: 2,
      avgLandValue: 50,
      avgPollution: 0,
      avgCrime: 0,
      transitPct: 0,
      effHealth: 80,
    };
    civ.warEconomy = war(1);
    const evPeace = evaluateCivWorkforceAndDemographics(w, civ, input, []);
    civ.warEconomy = war(0.6);
    const evWar = evaluateCivWorkforceAndDemographics(w, civ, input, []);
    expect(evWar.workforce).toBeLessThan(evPeace.workforce);
    const staffed = (r: typeof evPeace) =>
      r.workforceTiers.staffingBottlenecks.reduce((s, b) => s + b.assignedScholars + b.assignedArtisans, 0);
    expect(staffed(evWar)).toBeLessThan(staffed(evPeace));
    expect(evWar.workforceTiers.highEraStaffingMult).toBeLessThanOrEqual(evPeace.workforceTiers.highEraStaffingMult);
    // Conscription does not change who lives in the city: tiers still add up to the working-age pool.
    const sum = (r: typeof evPeace) =>
      r.workforceTiers.laborers + r.workforceTiers.artisans + r.workforceTiers.scholarsEngineers;
    expect(sum(evWar)).toBe(sum(evPeace));
  });

  it('an old save with no war economy evaluates exactly as before', () => {
    const w = new WorldState('living_pantheon', 7);
    const civ = w.getChosenCiv() as Civilization;
    delete civ.warEconomy;
    expect(getCivEmployedWorkforce(civ)).toBe(getCivActiveWorkforce(civ));
    civ.warEconomy = war(1);
    expect(getCivEmployedWorkforce(civ)).toBe(getCivActiveWorkforce(civ));
  });
});
