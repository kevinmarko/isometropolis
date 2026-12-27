import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createDefaultDistrictPolicies } from '../sim/districts.ts';
import { evaluateNeighborhoodPetition, PETITION_COOLDOWN_TICKS } from '../sim/mayorPetitions.ts';
import { buildAnnualGazetteReport } from '../sim/annualGazette.ts';
import { renderCitizenFeedHtml } from '../ui/citizenFeedView.ts';

function setupDistrictWorld(): { w: WorldState; districtId: number } {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.population = 450;
  civ.gold = 2000;
  civ.mayorApproval = 60;
  w.infiniteMana = false;
  w.totalTicks = 36;
  w.paceYear = 5;
  w.petitionCooldown = 0;

  const districtId = 77;
  w.districts.push({
    id: districtId,
    civId: civ.id,
    name: 'Lantern Row',
    color: '#38bdf8',
    specialization: 'general',
    archTheme: 'auto_era',
    policies: createDefaultDistrictPolicies(),
  });

  // Paint a small busy commercial/residential neighborhood with a wide road beside homes
  for (let y = 40; y <= 44; y++) {
    for (let x = 40; x <= 44; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.districtId = districtId;
      t.buildProgress = 100;
      t.structure = 'none';
      t.trafficLoad = 0;
      t.noiseLevel = 12;
      t.pollution = 10;
    }
  }
  const r = w.tiles[42][42];
  r.structure = 'road';
  r.roadStyle = 'avenue_4lane';
  r.trafficLoad = 68;
  r.noiseLevel = 42;
  r.pollution = 26;

  w.tiles[41][42].structure = 'apartment';
  w.tiles[41][43].structure = 'house';
  w.tiles[43][42].structure = 'bistro';
  w.tiles[43][43].structure = 'market';

  return { w, districtId };
}

describe('Interactive Mayor Petitions & City Council Dilemmas', () => {
  it('raises reactive neighborhood petitions with petitioner story, focusTile, and policy choices', () => {
    const { w, districtId } = setupDistrictWorld();
    const civ = w.getChosenCiv();

    const p1 = evaluateNeighborhoodPetition(w, civ);
    expect(p1).not.toBeNull();
    expect(p1?.kind).toBe('neighborhood_petition');
    expect(p1?.districtId).toBe(districtId);
    expect(p1?.focusTile).toEqual({ x: 42, y: 42 });
    expect(p1?.petitionerName).toBeTruthy();
    expect(p1?.choices.length).toBeGreaterThanOrEqual(2);

    // City Pulse feed surfaces Zoom + Decide banner when active
    const html = renderCitizenFeedHtml([], civ.mayorReport, p1);
    expect(html).toContain('data-focus-x="42"');
    expect(html).toContain('data-open-dilemma=');
  });

  it('enacts district policy, applies budget/approval trade-off, records Annual Gazette entry, and sets cooldown', () => {
    const { w, districtId } = setupDistrictWorld();
    const civ = w.getChosenCiv();
    const pet = evaluateNeighborhoodPetition(w, civ, { force: true });
    expect(pet).not.toBeNull();
    w.pendingDilemmas = [pet!];
    w.activeDilemma = pet!;

    const goldBefore = civ.gold;
    const approvalBefore = civ.mayorApproval ?? 60;
    const policyChoice = pet!.choices.find((c) => c.enactDistrictPolicy);
    expect(policyChoice).toBeDefined();

    const ok = w.resolveCivicDilemma(pet!.id, policyChoice!.id);
    expect(ok).toBe(true);
    const dist = w.districts.find((d) => d.id === districtId)!;
    expect(dist.policies[policyChoice!.enactDistrictPolicy!]).toBe(true);
    expect(civ.gold).toBeLessThan(goldBefore);
    expect(civ.mayorApproval).toBeGreaterThan(approvalBefore);
    expect(w.petitionCooldown).toBe(PETITION_COOLDOWN_TICKS);

    const gazette = buildAnnualGazetteReport(w, civ);
    expect(gazette.councilDecisions.length).toBeGreaterThan(0);
    expect(gazette.highlights.some((h) => h.startsWith('Council:'))).toBe(true);
  });

  it('raises night market petitions for commercial wards without nightlifeZone', () => {
    const { w } = setupDistrictWorld();
    const civ = w.getChosenCiv();
    const dist = w.districts[0];
    dist.policies.pedestrianCore = true;
    dist.policies.cleanAirZone = true;
    dist.policies.ecoDistrict = true;
    w.tiles[42][42].trafficLoad = 8;

    const pet = evaluateNeighborhoodPetition(w, civ, { force: true });
    expect(pet).not.toBeNull();
    expect(pet?.id).toContain('petition_night_market_');
    expect(pet?.choices.some((c) => c.enactDistrictPolicy === 'nightlifeZone')).toBe(true);
  });

  it('persists petitionCooldown and active neighborhood petition across compact & snapshot save/load', () => {
    const { w } = setupDistrictWorld();
    const civ = w.getChosenCiv();
    const pet = evaluateNeighborhoodPetition(w, civ, { force: true })!;
    w.petitionCooldown = 19;
    w.pendingDilemmas = [pet];
    w.activeDilemma = pet;

    const compact = WorldState.deserialize(w.serialize());
    expect(compact.petitionCooldown).toBe(19);
    expect(compact.activeDilemma?.id).toBe(pet.id);
    expect(compact.activeDilemma?.focusTile).toEqual(pet.focusTile);

    const snap = new WorldState();
    snap.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(snap.petitionCooldown).toBe(19);
    expect(snap.activeDilemma?.kind).toBe('neighborhood_petition');
  });
});
