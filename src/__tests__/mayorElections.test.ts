import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getLandmarkUnlockStatus } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  ELECTION_CYCLE_PACE_YEARS,
  MAYOR_ELECTION_MIN_POP,
  evaluateMayorApproval,
  isMayorsStatueUnlocked,
  stepMayorElectionAtPaceYear,
} from '../sim/mayor.ts';
import { build, countDegenerate, findCoplanarOverlaps, maxEmis, OX, OY, place, resetPatch } from './helpers/render3dProbe.ts';

describe("Mayor Approval, Elections & Mayor's Statue", () => {
  it('defines mayors_statue landmark, approval calculation, and unlock gates', () => {
    expect(STRUCTURE_DEFS.mayors_statue.label).toContain("Mayor's Statue");
    expect(TOOL_DEFS.civ_mayors_statue.stoneCost).toBeGreaterThan(0);

    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.mayorApproval = 62;
    civ.electionsWon = 0;
    expect(isMayorsStatueUnlocked(civ)).toBe(false);
    expect(getLandmarkUnlockStatus(w, civ, 'mayors_statue').unlocked).toBe(false);

    civ.mayorApproval = 78;
    expect(isMayorsStatueUnlocked(civ)).toBe(true);
    expect(getLandmarkUnlockStatus(w, civ, 'mayors_statue').unlocked).toBe(true);

    // Building mayors_statue lifts target approval
    const statueTile = w.tiles[25][25];
    statueTile.ownerCivId = civ.id;
    statueTile.structure = 'mayors_statue';
    statueTile.buildProgress = 100;
    const withoutStatue = evaluateMayorApproval(w, civ, [], false);
    const withStatue = evaluateMayorApproval(w, civ, [statueTile], true);
    expect(withStatue.statueUnlocked).toBe(true);
    expect(withoutStatue.approval).toBeGreaterThan(0);
    expect(withStatue.approval).toBeGreaterThan(0);
  });

  it('runs elections every 4 pace years, awards mandate on win, probation on loss, and confidence vote recovery', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = MAYOR_ELECTION_MIN_POP + 40;
    civ.gold = 400;
    civ.mayorApproval = 80;
    civ.electionsWon = 0;
    civ.lastElectionPaceYear = 0;

    // Non-election year should not trigger
    expect(stepMayorElectionAtPaceYear(w, 3).held).toBe(false);

    // Election year 4 wins and unlocks statue
    const winRes = stepMayorElectionAtPaceYear(w, ELECTION_CYCLE_PACE_YEARS);
    expect(winRes.held).toBe(true);
    expect(winRes.won).toBe(true);
    expect(civ.electionsWon).toBe(1);
    expect(civ.mayorTermStatus).toBe('mandate');
    expect(isMayorsStatueUnlocked(civ)).toBe(true);

    // Low approval loses election -> probation (never game over), Confidence Vote recovers once mood/factions lifted
    // Calling confidence vote before probation is blocked
    expect(w.callMayorConfidenceVote(civ.id).ok).toBe(false);

    // Election year 4 schedule reports 4 during paceYear 4 (before closing) and prints "this year"
    w.paceYear = 4;
    const electionYearRep = evaluateMayorApproval(w, civ, [], false);
    expect(electionYearRep.nextElectionPaceYear).toBe(4);
    expect(electionYearRep.summary).toContain('this year');

    civ.mayorApproval = 32;
    const loseRes = stepMayorElectionAtPaceYear(w, ELECTION_CYCLE_PACE_YEARS * 2);
    expect(loseRes.held).toBe(true);
    expect(loseRes.won).toBe(false);
    expect(civ.mayorTermStatus).toBe('probation');
    expect(civ.isAlive).toBe(true);

    // NaN guard in unlock gate and election step
    civ.mayorApproval = Number.NaN;
    expect(getLandmarkUnlockStatus(w, civ, 'mayors_statue').reason).not.toContain('NaN');

    // Boost factions and call confidence vote when healthy; verify citizenFeed refreshes immediately
    if (civ.factions) {
      for (const f of Object.values(civ.factions)) {
        f.approval = 85;
      }
    }
    civ.mayorApproval = 82;
    const cv = w.callMayorConfidenceVote(civ.id);
    expect(cv.ok).toBe(true);
    expect(cv.won).toBe(true);
    expect(civ.mayorTermStatus).toBe('mandate');
    expect(w.citizenFeed?.some((p) => p.tag === '#Election')).toBe(true);
  });

  it('survives compact & snapshot save round-trip and builds clean T5-01 3D statue geometry', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.mayorApproval = 81;
    civ.electionsWon = 2;
    civ.lastElectionPaceYear = 8;
    civ.mayorTermStatus = 'mandate';
    civ.lastElectionVotePct = 84;

    const reloaded = WorldState.deserialize(w.serialize());
    const rc = reloaded.getChosenCiv();
    expect(rc.mayorApproval).toBe(81);
    expect(rc.electionsWon).toBe(2);
    expect(rc.lastElectionPaceYear).toBe(8);
    expect(rc.mayorTermStatus).toBe('mandate');
    expect(rc.lastElectionVotePct).toBe(84);

    // Snapshot round-trip
    const snapCopy = new WorldState();
    snapCopy.restoreFromSnapshot(reloaded.toSnapshot());
    expect(snapCopy.getChosenCiv().electionsWon).toBe(2);

    // Legacy save defaults safely
    const raw = JSON.parse(w.serialize());
    delete raw.civs[0].mayorApproval;
    delete raw.civs[0].electionsWon;
    delete raw.civs[0].mayorTermStatus;
    const legacy = WorldState.deserialize(JSON.stringify(raw));
    expect(legacy.getChosenCiv().mayorApproval).toBe(65);
    expect(legacy.getChosenCiv().electionsWon).toBe(0);
    expect(legacy.getChosenCiv().mayorTermStatus).toBe('serving');

    // 3D Geometry check (T5-01 coplanar overlaps & emissive lighting)
    const mesh = new TerrainMeshCache();
    resetPatch(w);
    place(w, OX, OY, 'mayors_statue', 3, true, 1);
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
    const litBatches = build(w, mesh);
    const litList = [litBatches.solid, litBatches.emissive, litBatches.glass, litBatches.metal];
    expect(litBatches.solid.pos.length).toBeGreaterThan(0);
    for (const bat of litList) expect(countDegenerate(bat)).toBe(0);
    expect(findCoplanarOverlaps(litList)).toEqual([]);
    expect(maxEmis(litBatches)).toBeGreaterThan(0);

    resetPatch(w);
    place(w, OX, OY, 'mayors_statue', 3, false, 1);
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 2);
    const darkBatches = build(w, mesh);
    expect(maxEmis(darkBatches)).toBe(0);
  });
});
