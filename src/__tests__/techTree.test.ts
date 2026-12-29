import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import {
  TECH_BRANCH_ORDER,
  TECH_NODES,
  canUnlockTechNode,
  computeDevPointsBreakdown,
  getToolUnlockStatus,
  isStructureUnlockedForCiv,
  unlockTechNodeInWorld,
} from '../sim/techTree.ts';
import { canPlaceDecreeAtInWorld, type PlacementValidationHost } from '../sim/world/placementValidation.ts';
import { getNewWorldSetup, setNewWorldSetup, toWorldOptions } from '../ui/newWorldSetup.ts';

function makeFreshAge1City(): WorldState {
  const w = new WorldState('living_pantheon', 42, false, { techTreeEnabled: true });
  const civ = w.getChosenCiv();
  civ.era = 1;
  civ.population = 100;
  civ.gold = 5000;
  civ.wood = 5000;
  civ.stone = 5000;
  return w;
}

describe('Civic Tech Tree & Development Points', () => {
  it('references valid StructureType and ToolId entries across 5 branches × 3 tiers', () => {
    expect(TECH_BRANCH_ORDER).toHaveLength(5);
    expect(TECH_NODES).toHaveLength(15);
    for (const node of TECH_NODES) {
      for (const st of node.structures) {
        expect(STRUCTURE_DEFS[st], `missing structure ${st} on ${node.id}`).toBeDefined();
      }
      for (const tid of node.extraTools ?? []) {
        expect(TOOL_DEFS[tid], `missing tool ${tid} on ${node.id}`).toBeDefined();
      }
    }
  });

  it('computes DP monotonically from base, milestones, Ages, and population thresholds', () => {
    const w = makeFreshAge1City();
    const civ = w.getChosenCiv();
    const p0 = computeDevPointsBreakdown(civ);
    expect(p0.base).toBe(1);
    expect(p0.milestones).toBe(0);
    expect(p0.eraBonus).toBe(0);
    expect(p0.popBonus).toBe(0);
    expect(p0.available).toBe(1);

    civ.milestones = { hamlet: 1, town: 2 };
    civ.era = 2;
    civ.population = 950; // crosses 150, 400, 900 (+3)
    const p1 = computeDevPointsBreakdown(civ);
    expect(p1.milestones).toBe(2);
    expect(p1.eraBonus).toBe(2);
    expect(p1.popBonus).toBe(3);
    expect(p1.earned).toBe(1 + 2 + 2 + 3);
    expect(p1.available).toBe(8);
  });

  it('enforces prerequisites and enables Age I/II early rush unlocks through placement validation', () => {
    const w = makeFreshAge1City();
    const civ = w.getChosenCiv();
    civ.milestones = { a: 1, b: 2, c: 3 }; // +3 DP -> 4 total DP in Age I

    // Cannot jump straight to Tier 2 without Tier 1
    expect(canUnlockTechNode(w, civ, 'metro_networks').ok).toBe(false);
    // Metro is normally Age II+
    expect(isStructureUnlockedForCiv(w, civ, 'metro_station')).toBe(false);

    // Unlock T1 then T2 in Transit branch
    expect(unlockTechNodeInWorld(w, 'rapid_bus_lanes', civ.id).ok).toBe(true);
    expect(unlockTechNodeInWorld(w, 'metro_networks', civ.id).ok).toBe(true);
    expect(isStructureUnlockedForCiv(w, civ, 'metro_station')).toBe(true);
    expect(getToolUnlockStatus(w, civ, 'civ_subway').unlocked).toBe(true);
    expect(getToolUnlockStatus(w, civ, 'civ_subway').viaTech?.id).toBe('metro_networks');

    // Tier 3 (Bullet Rail / Fusion) requires Age II+
    civ.milestones = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 };
    expect(canUnlockTechNode(w, civ, 'bullet_rail').ok).toBe(false);
    civ.era = 2;
    expect(unlockTechNodeInWorld(w, 'bullet_rail', civ.id).ok).toBe(true);
    expect(getToolUnlockStatus(w, civ, 'civ_hsr').unlocked).toBe(true);

    // Placement validation honors early-unlocked structures
    const host = w as unknown as PlacementValidationHost;
    expect(host.eraAllows('metro_station')).toBe(true);

    // Early rush Fusion in Age II (normally Age III)
    civ.milestones = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8, i: 9 };
    expect(isStructureUnlockedForCiv(w, civ, 'fusion_reactor')).toBe(false);
    expect(unlockTechNodeInWorld(w, 'solar_wind_grid', civ.id).ok).toBe(true);
    expect(unlockTechNodeInWorld(w, 'hydro_offshore', civ.id).ok).toBe(true);
    expect(unlockTechNodeInWorld(w, 'fusion_arcology', civ.id).ok).toBe(true);
    expect(isStructureUnlockedForCiv(w, civ, 'fusion_reactor')).toBe(true);
    expect(canPlaceDecreeAtInWorld(host, w.tiles[civ.capital!.y][civ.capital!.x], 'fusion_reactor')).toBeTypeOf('boolean');
  });

  it('stays neutral on legacy worlds/sandbox and round-trips cleanly through save/load', () => {
    const legacy = new WorldState('living_pantheon', 11);
    expect(legacy.getChosenCiv().techTreeEnabled).toBeUndefined();
    expect(isStructureUnlockedForCiv(legacy, legacy.getChosenCiv(), 'fusion_reactor')).toBe(false);

    const w = makeFreshAge1City();
    expect(unlockTechNodeInWorld(w, 'early_alert_net').ok).toBe(true);
    const raw = w.serialize();
    const loaded = WorldState.deserialize(raw);
    expect(loaded.getChosenCiv().techTreeEnabled).toBe(true);
    expect(loaded.getChosenCiv().unlockedTechIds).toEqual(['early_alert_net']);
    expect(loaded.getChosenCiv().devPointsSpent).toBe(1);

    const prev = getNewWorldSetup();
    try {
      const next = setNewWorldSetup({ techTree: true });
      expect(toWorldOptions(next).techTreeEnabled).toBe(true);
    } finally {
      setNewWorldSetup(prev);
    }
  });
});
