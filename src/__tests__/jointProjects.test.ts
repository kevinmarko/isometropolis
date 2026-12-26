import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  JOINT_PROJECT_DEFS,
  JOINT_PROJECT_ORDER,
  SABOTAGE_INTEGRITY_DAMAGE,
  computeJointProjectLeverage,
  computePartnerTargetShare,
  deserializeJointProjects,
  getSharedTidalBarrierMitigationPct,
  serializeJointProjects,
  stepJointProjectsTick,
} from '../sim/diplomacy/jointProjects.ts';
import { getStandingWith } from '../sim/diplomacy.ts';
import {
  buildJointProjectsViewModel,
  escHtml,
  renderJointProjectsHtml,
} from '../ui/jointProjectsPanel.ts';

function makeJointWorld(seed = 2027): { world: WorldState; playerCivId: number; partnerCivId: number } {
  const world = new WorldState('living_pantheon', seed, false, { rivals: true });
  world.infiniteMana = false;
  for (const c of world.civs) {
    c.autoBuild = false;
  }
  const player = world.getChosenCiv();
  const partner = world.civs.find((c) => c.id !== player.id && c.isAlive);
  if (!partner) {
    throw new Error('Expected at least one living rival civilization');
  }
  player.era = 2;
  partner.era = 2;
  player.gold = 20_000;
  partner.gold = 10_000;
  return { world, playerCivId: player.id, partnerCivId: partner.id };
}

function plantCoastalLowland(world: WorldState, ownerCivId: number, x: number, y: number): void {
  world.tiles[y][x].terrain = 'grass';
  world.tiles[y][x].elevation = 1;
  world.tiles[y][x].ownerCivId = ownerCivId;
  world.tiles[y][x].structure = 'none';
  world.tiles[y][x].floodTimer = 0;

  world.tiles[y][x + 1].terrain = 'water';
  world.tiles[y][x + 1].elevation = 0;
  world.tiles[y][x + 1].structure = 'none';
}

describe('Joint International Infrastructure (Phase 3 B2)', () => {
  it('validates proposals: rejects war/neutral/hostile/duplicate/insufficient gold and accepts trade & alliance', () => {
    const { world, playerCivId, partnerCivId } = makeJointWorld(3101);
    const player = world.getCiv(playerCivId)!;
    const partner = world.getCiv(partnerCivId)!;

    // 1. Neutral rejected
    world.setDiplomacy(playerCivId, partnerCivId, 'neutral');
    const neutralRes = world.proposeJointProject(partnerCivId, 'cross_border_hsr');
    expect(neutralRes.ok).toBe(false);
    expect(neutralRes.reason).toMatch(/Trade Pact or Alliance/i);

    // 2. War rejected
    world.setDiplomacy(playerCivId, partnerCivId, 'war');
    const warRes = world.proposeJointProject(partnerCivId, 'international_crossing');
    expect(warRes.ok).toBe(false);
    expect(warRes.reason).toMatch(/war/i);

    // 3. Insufficient gold rejected even with trade pact
    world.setDiplomacy(playerCivId, partnerCivId, 'trade');
    player.gold = 50;
    const poorRes = world.proposeJointProject(partnerCivId, 'cross_border_hsr');
    expect(poorRes.ok).toBe(false);
    expect(poorRes.reason).toMatch(/Need/i);

    // 4. Trade pact accepted when funded
    player.gold = 15_000;
    const hsrRes = world.proposeJointProject(partnerCivId, 'cross_border_hsr');
    expect(hsrRes.ok).toBe(true);
    expect(hsrRes.project?.type).toBe('cross_border_hsr');
    expect(hsrRes.project?.status).toBe('proposed');
    expect(hsrRes.goldSpent).toBe(JOINT_PROJECT_DEFS.cross_border_hsr.proposeDownPaymentGold);
    expect(player.gold).toBe(15_000 - JOINT_PROJECT_DEFS.cross_border_hsr.proposeDownPaymentGold);

    // 5. Duplicate type with same partner rejected
    const dupRes = world.proposeJointProject(partnerCivId, 'cross_border_hsr');
    expect(dupRes.ok).toBe(false);
    expect(dupRes.reason).toMatch(/already/i);

    // 6. Different type with same partner under alliance accepted
    world.setDiplomacy(playerCivId, partnerCivId, 'alliance');
    const bridgeRes = world.proposeJointProject(partnerCivId, 'international_crossing');
    expect(bridgeRes.ok).toBe(true);
    expect(bridgeRes.project?.type).toBe('international_crossing');
    expect(world.jointProjects).toHaveLength(2);

    // 7. Partner share deterministically scales with partner era/treasury & trust
    const shareEra1 = computePartnerTargetShare(
      JOINT_PROJECT_DEFS.shared_tidal_barrier,
      player,
      { ...partner, era: 1, gold: 100 }
    );
    const shareEra3 = computePartnerTargetShare(
      JOINT_PROJECT_DEFS.shared_tidal_barrier,
      player,
      { ...partner, era: 3, gold: 10_000 }
    );
    expect(shareEra3.partnerTargetGold).toBeGreaterThan(shareEra1.partnerTargetGold);
  });

  it('progresses via co-funding to operational, pays recurring customs, raises trust/leverage, and logs cityHistory', () => {
    const { world, playerCivId, partnerCivId } = makeJointWorld(3102);
    const player = world.getCiv(playerCivId)!;
    const partner = world.getCiv(partnerCivId)!;
    world.setDiplomacy(playerCivId, partnerCivId, 'alliance');

    const trustBefore = getStandingWith(player, partnerCivId).trust;
    const proposed = world.proposeJointProject(partnerCivId, 'cross_border_hsr');
    expect(proposed.ok).toBe(true);
    const projectId = proposed.project!.id;

    // Partner co-funds automatically on macro ticks
    const partnerBefore = proposed.project!.partnerContributedGold;
    world.totalTicks += 1;
    stepJointProjectsTick(world);
    expect(proposed.project!.partnerContributedGold).toBeGreaterThan(partnerBefore);
    expect(proposed.project!.status).toBe('building');

    // Player contributes remaining funds to reach 100% -> 'operational'
    const contribRes = world.contributeJointProject(projectId, 5_000);
    expect(contribRes.ok).toBe(true);
    expect(proposed.project!.progress).toBe(100);
    expect(proposed.project!.status).toBe('operational');
    expect(proposed.project!.completedTick).toBe(world.totalTicks);
    expect(proposed.project!.completedPaceYear).toBe(world.paceYear);

    // cityHistory recorded completion marker
    expect(
      world.cityHistory.markers.some(
        (m) => m.category === 'project' && m.label.includes('Cross-Border High-Speed Rail')
      )
    ).toBe(true);

    // Bilateral trust increased
    expect(getStandingWith(player, partnerCivId).trust).toBeGreaterThan(trustBefore);

    // Operational ticks pay recurring customs to both player & partner
    const playerGoldBefore = player.gold;
    const partnerGoldBefore = partner.gold;
    const customsBefore = proposed.project!.totalCustomsEarned;
    for (let i = 0; i < 3; i++) {
      world.totalTicks += 1;
      stepJointProjectsTick(world);
    }
    expect(proposed.project!.lastCustomsPerTick).toBeGreaterThan(0);
    expect(proposed.project!.totalCustomsEarned).toBeGreaterThan(customsBefore);
    expect(player.gold).toBeGreaterThan(playerGoldBefore);
    expect(partner.gold).toBeGreaterThan(partnerGoldBefore);

    // Diplomatic leverage & war deterrence reflect operational link
    const lev = computeJointProjectLeverage(world, partnerCivId);
    expect(lev.operationalCount).toBe(1);
    expect(lev.leverageScore).toBeGreaterThan(15);
    expect(lev.customsAtStakePerTick).toBeGreaterThan(0);
    expect(lev.tradeBonusPct).toBe(JOINT_PROJECT_DEFS.cross_border_hsr.tradeBoostPct);
    expect(lev.tourismBonusPct).toBe(JOINT_PROJECT_DEFS.cross_border_hsr.tourismBoostPct);
    expect(lev.warDeterrenceScore).toBeGreaterThan(0);
  });

  it('severs customs on war, allows wartime sabotage with tidal barrier coastal exposure, and restores via post-war repair', () => {
    const { world, playerCivId, partnerCivId } = makeJointWorld(3103);
    const player = world.getCiv(playerCivId)!;
    const partner = world.getCiv(partnerCivId)!;
    world.setDiplomacy(playerCivId, partnerCivId, 'trade');

    // Plant coastal lowland tiles for both partners to test Shared Tidal Storm Barrier protection & breach exposure
    plantCoastalLowland(world, partnerCivId, 10, 10);
    plantCoastalLowland(world, playerCivId, 14, 14);

    const prop = world.proposeJointProject(partnerCivId, 'shared_tidal_barrier');
    expect(prop.ok).toBe(true);
    const project = prop.project!;
    const finish = world.contributeJointProject(project.id, 10_000);
    expect(finish.ok).toBe(true);
    expect(project.status).toBe('operational');
    expect(getSharedTidalBarrierMitigationPct(world, playerCivId)).toBe(40);
    expect(getSharedTidalBarrierMitigationPct(world, partnerCivId)).toBe(40);

    // Operational tidal barrier actively reduces coastal floodTimer on protected tiles
    world.tiles[14][14].floodTimer = 3;
    world.totalTicks += 1;
    stepJointProjectsTick(world);
    expect(world.tiles[14][14].floodTimer).toBe(2);

    // Sabotage rejected while at peace
    const peaceSab = world.sabotageJointProject(project.id);
    expect(peaceSab.ok).toBe(false);

    // Relations sour to war -> immediately contested & customs severed
    world.setDiplomacy(playerCivId, partnerCivId, 'war');
    expect(project.status).toBe('contested');
    expect(project.lastCustomsPerTick).toBe(0);

    const customsAtWarStart = project.totalCustomsEarned;
    world.totalTicks += 1;
    stepJointProjectsTick(world);
    expect(project.totalCustomsEarned).toBe(customsAtWarStart);
    expect(project.lastCustomsPerTick).toBe(0);
    expect(getSharedTidalBarrierMitigationPct(world, playerCivId)).toBe(0);

    // Repair rejected during war
    const warRepair = world.repairJointProject(project.id);
    expect(warRepair.ok).toBe(false);

    // Sabotage strike #1 reduces integrity by SABOTAGE_INTEGRITY_DAMAGE -> 'damaged', economic shock + coastal exposure
    const partnerGoldBefore = partner.gold;
    const trustBeforeSab = getStandingWith(player, partnerCivId).trust;
    const sab1 = world.sabotageJointProject(project.id, playerCivId);
    expect(sab1.ok).toBe(true);
    expect(project.integrity).toBe(100 - SABOTAGE_INTEGRITY_DAMAGE);
    expect(project.status).toBe('damaged');
    expect(project.sabotageCount).toBe(1);
    expect(partner.gold).toBeLessThan(partnerGoldBefore);
    expect(getStandingWith(player, partnerCivId).trust).toBeLessThan(trustBeforeSab);
    expect((sab1.coastalExposedTiles ?? 0)).toBeGreaterThan(0);
    expect(world.tiles[10][10].floodTimer).toBeGreaterThanOrEqual(4);
    expect(
      world.cityHistory.markers.some(
        (m) => m.category === 'disaster' && m.label.includes('Sabotaged')
      )
    ).toBe(true);

    // Sabotage strike #2 drives integrity to 0
    const sab2 = world.sabotageJointProject(project.id, partnerCivId);
    expect(sab2.ok).toBe(true);
    expect(project.integrity).toBe(0);
    expect(project.status).toBe('damaged');

    // Further sabotage at 0% integrity is rejected
    const sab3 = world.sabotageJointProject(project.id, playerCivId);
    expect(sab3.ok).toBe(false);

    // Restore trade pact -> still damaged until repaired
    world.setDiplomacy(playerCivId, partnerCivId, 'trade');
    expect(project.status).toBe('damaged');

    // Post-war repair restores integrity=100 & status='operational'
    const goldBeforeRepair = player.gold;
    const rep = world.repairJointProject(project.id);
    expect(rep.ok).toBe(true);
    expect(project.integrity).toBe(100);
    expect(project.status).toBe('operational');
    expect(player.gold).toBeLessThan(goldBeforeRepair);
    expect(project.lastCustomsPerTick).toBeGreaterThan(0);
    expect(getSharedTidalBarrierMitigationPct(world, playerCivId)).toBe(40);

    // Customs resume on next tick
    world.totalTicks += 1;
    stepJointProjectsTick(world);
    expect(project.totalCustomsEarned).toBeGreaterThan(customsAtWarStart);

    // Hostile standing (trust < 25) even under trade pact suspends the corridor & severs customs
    player.diplomacyStandings = {
      ...(player.diplomacyStandings ?? {}),
      [partnerCivId]: { ...getStandingWith(player, partnerCivId), trust: 18, tier: 'hostile' },
    };
    const customsBeforeHostile = project.totalCustomsEarned;
    world.totalTicks += 1;
    stepJointProjectsTick(world);
    expect(project.status).toBe('suspended');
    expect(project.lastCustomsPerTick).toBe(0);
    expect(project.totalCustomsEarned).toBe(customsBeforeHostile);
  });

  it('round-trips through WorldState.serialize()/deserialize() and defaults safely on legacy saves', () => {
    const { world, playerCivId, partnerCivId } = makeJointWorld(3104);
    world.setDiplomacy(playerCivId, partnerCivId, 'trade');

    const p1 = world.proposeJointProject(partnerCivId, 'international_crossing');
    expect(p1.ok).toBe(true);
    world.contributeJointProject(p1.project!.id, 5_000);
    world.stepWorldTick();

    const p2 = world.proposeJointProject(partnerCivId, 'cross_border_hsr');
    expect(p2.ok).toBe(true);

    // Full JSON save/load round-trip
    const savedJson = world.serialize();
    const parsed = JSON.parse(savedJson) as Record<string, unknown>;
    expect(Array.isArray(parsed.jointProjects)).toBe(true);

    const loaded = WorldState.deserialize(savedJson);
    expect(loaded.jointProjects).toHaveLength(2);
    expect(loaded.jointProjects[0]).toEqual(serializeJointProjects(world.jointProjects)[0]);
    expect(loaded.jointProjects[1]).toEqual(serializeJointProjects(world.jointProjects)[1]);

    // Legacy save without `jointProjects` field loads cleanly with []
    delete parsed.jointProjects;
    const legacyLoaded = WorldState.deserialize(JSON.stringify(parsed));
    expect(legacyLoaded.jointProjects).toEqual([]);

    // Malformed payloads sanitize safely
    expect(deserializeJointProjects(undefined)).toEqual([]);
    expect(deserializeJointProjects(null)).toEqual([]);
    expect(
      deserializeJointProjects([
        { id: '', type: 'cross_border_hsr', status: 'operational' },
        { id: 'bad', type: 'invalid_type', status: 'operational', proposerCivId: 1, partnerCivId: 2 },
      ])
    ).toEqual([]);
  });

  it('escapes dynamic HTML safely in the Joint Projects UI panel and renders controls & progress meters', () => {
    const { world, playerCivId, partnerCivId } = makeJointWorld(3105);
    const partner = world.getCiv(partnerCivId)!;
    partner.name = '<img src=x onerror="alert(1)"> & Allies';
    world.setDiplomacy(playerCivId, partnerCivId, 'alliance');

    const prop = world.proposeJointProject(partnerCivId, 'cross_border_hsr');
    expect(prop.ok).toBe(true);

    const vm = buildJointProjectsViewModel(world);
    expect(vm).not.toBeNull();
    expect(vm!.projects).toHaveLength(1);
    expect(JOINT_PROJECT_ORDER).toHaveLength(3);

    const html = renderJointProjectsHtml(world);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain(escHtml(partner.name));
    expect(html).toContain('<progress');
    expect(html).toContain('data-jp-action="contribute"');
    expect(html).toContain('data-jp-action="propose"');

    // Switch to war -> renders Sabotage control and Contested status
    world.setDiplomacy(playerCivId, partnerCivId, 'war');
    const warHtml = renderJointProjectsHtml(world);
    expect(warHtml).toContain('Contested (War)');
    expect(warHtml).toContain('data-jp-action="sabotage"');
  });
});
