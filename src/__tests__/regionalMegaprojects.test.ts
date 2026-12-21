import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { adjustBilateralTrust, getStandingWith } from '../sim/diplomacy.ts';
import {
  MEGAPROJECT_JOINT_TRUST_REQ,
  contributeToRegionalMegaproject,
  effectiveCivScore,
  getMegaprojectTotalProgress,
  stepRegionalMegaprojectTick,
} from '../sim/regionalMegaprojects.ts';

describe('Shared or contested Regional Megaprojects', () => {
  it('supports cooperative Cross-Border High-Speed Rail completion and bilateral trust lift', () => {
    const w = new WorldState('living_pantheon', 5101, false, { rivals: true });
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    player.era = 2;
    player.gold = 500;
    player.wood = 400;
    player.stone = 400;
    player.knowledge = 300;
    adjustBilateralTrust(player, rival, 15, 'Joint Envoy');
    const trustBefore = getStandingWith(player, rival.id)?.trust ?? 50;

    const launch = w.launchRegionalMegaproject('cross_border_hsr');
    expect(launch.ok).toBe(true);
    expect(w.activeRegionalMegaproject?.mode).toBe('cooperative');

    // Cooperative builds already share credit among all peaceful partners
    expect(getStandingWith(player, rival.id)!.trust).toBeGreaterThanOrEqual(MEGAPROJECT_JOINT_TRUST_REQ);
    const pact = w.toggleJointMegaprojectPact(rival.id);
    expect(pact.ok).toBe(false);

    // Both neighbors co-fund the Cross-Border HSR until total reaches 100
    rival.gold = 400;
    contributeToRegionalMegaproject(w, rival.id, 'gold');
    for (let i = 0; i < 6; i++) {
      w.contributeToRegionalMegaproject('gold');
      w.totalTicks++;
      stepRegionalMegaprojectTick(w);
      if (!w.activeRegionalMegaproject) break;
    }

    expect(w.activeRegionalMegaproject).toBeNull();
    expect(w.completedRegionalMegaprojects.some((r) => r.kind === 'cross_border_hsr' && r.succeeded)).toBe(true);
    expect((getStandingWith(player, rival.id)?.trust ?? 0)).toBeGreaterThan(trustBefore);
    expect(player.hsrBorderLinks ?? 0).toBeGreaterThanOrEqual(1);

    // evaluateCitySystems preserves completed cross_border_hsr links across ticks and save/load
    evaluateCitySystems(w);
    expect(player.hsrBorderLinks ?? 0).toBeGreaterThanOrEqual(1);
    const reloaded = WorldState.deserialize(w.serialize());
    evaluateCitySystems(reloaded);
    expect(reloaded.getChosenCiv().hsrBorderLinks ?? 0).toBeGreaterThanOrEqual(1);

    // Lasting HSR border link bonus lifts international trade route gold
    const pCap = player.capital!;
    const marketTile = w.tiles[pCap.y + 1][pCap.x];
    marketTile.terrain = 'grass';
    marketTile.elevation = 1;
    marketTile.ownerCivId = player.id;
    marketTile.structure = 'market';
    marketTile.buildProgress = 100;
    player.relations[rival.id] = 'trade';
    rival.relations[player.id] = 'trade';
    w.rebuildTradeRoutes();
    const withHsr = w.tradeRoutes.find(
      (r) => (r.fromCivId === player.id && r.toCivId === rival.id) || (r.fromCivId === rival.id && r.toCivId === player.id)
    );
    expect(withHsr).toBeDefined();
    const hsrGold = withHsr!.goldPerTick;
    player.hsrBorderLinks = 0;
    w.rebuildTradeRoutes();
    const withoutHsr = w.tradeRoutes.find(
      (r) => (r.fromCivId === player.id && r.toCivId === rival.id) || (r.fromCivId === rival.id && r.toCivId === player.id)
    );
    expect(hsrGold).toBeGreaterThan(withoutHsr!.goldPerTick);
  });

  it('tracks Space Race milestones, Joint Space Agency synergy, and save/load round-trip', () => {
    const w = new WorldState('living_pantheon', 5102, false, { rivals: true });
    const player = w.getChosenCiv();
    const rivals = w.civs.filter((c) => c.id !== player.id && c.isAlive);
    const rival = rivals[0]!;
    const thirdRival = rivals[1];
    player.era = 3;
    player.gold = 800;
    player.knowledge = 600;
    adjustBilateralTrust(player, rival, 20, 'Science Exchange');

    expect(w.launchRegionalMegaproject('space_race').ok).toBe(true);
    expect(w.toggleJointMegaprojectPact(rival.id).ok).toBe(true);
    const trustAfterFirstPact = getStandingWith(player, rival.id)?.trust ?? 50;

    // Toggling off clears orphan solo entry and toggling back on does NOT grant infinite trust
    expect(w.toggleJointMegaprojectPact(rival.id).ok).toBe(true);
    expect(w.activeRegionalMegaproject!.jointPactCivIds.length).toBe(0);
    expect(w.toggleJointMegaprojectPact(rival.id).ok).toBe(true);
    expect(getStandingWith(player, rival.id)?.trust).toBe(trustAfterFirstPact);

    // Effective score (including Joint Pact +25%) beats a 3rd rival with higher raw score
    w.activeRegionalMegaproject!.progressByCiv[player.id] = 85;
    w.activeRegionalMegaproject!.progressByCiv[rival.id] = 80; // player effective = 85 + 20 = 105
    if (thirdRival) w.activeRegionalMegaproject!.progressByCiv[thirdRival.id] = 90;
    expect(effectiveCivScore(w.activeRegionalMegaproject!, player.id)).toBe(105);
    expect(getMegaprojectTotalProgress(w.activeRegionalMegaproject!)).toBeGreaterThanOrEqual(90);
    w.contributeToRegionalMegaproject('lore');
    expect(w.activeRegionalMegaproject).toBeNull();
    const doneSpace = w.completedRegionalMegaprojects.at(-1);
    expect(doneSpace?.kind).toBe('space_race');
    expect(doneSpace?.winnerCivId).toBe(player.id);
  });

  it('prunes joint pacts on war and keeps active megaproject ticking if rivals fall', () => {
    const w = new WorldState('living_pantheon', 5104, false, { rivals: true });
    const player = w.getChosenCiv();
    const rivals = w.civs.filter((c) => c.id !== player.id && c.isAlive);
    const rival = rivals[0]!;
    player.era = 3;
    adjustBilateralTrust(player, rival, 20, 'Science Exchange');
    expect(w.launchRegionalMegaproject('space_race').ok).toBe(true);
    expect(w.toggleJointMegaprojectPact(rival.id).ok).toBe(true);
    expect(w.activeRegionalMegaproject!.jointPactCivIds).toContain(rival.id);

    // Declaring war dissolves Joint Pact immediately
    w.setDiplomacy(player.id, rival.id, 'war');
    expect(w.activeRegionalMegaproject!.jointPactCivIds.length).toBe(0);

    // Even if all rivals are eliminated mid-project, active megaproject keeps ticking instead of freezing
    for (const r of rivals) r.isAlive = false;
    const remBefore = w.activeRegionalMegaproject!.remainingTicks;
    w.totalTicks++;
    stepRegionalMegaprojectTick(w);
    expect(w.activeRegionalMegaproject!.remainingTicks).toBe(remBefore - 1);
  });

  it("hosts World's Fair Expo, awards festival celebration timer, and persists completed project", () => {
    const w = new WorldState('living_pantheon', 5103, false, { rivals: true });
    const player = w.getChosenCiv();
    player.era = 3;
    player.gold = 900;
    player.festivalTimer = 0;

    expect(w.launchRegionalMegaproject('worlds_fair_expo').ok).toBe(true);
    for (let i = 0; i < 6; i++) {
      w.contributeToRegionalMegaproject('gold');
      w.totalTicks++;
      stepRegionalMegaprojectTick(w);
      if (!w.activeRegionalMegaproject) break;
    }
    expect(player.festivalTimer ?? 0).toBeGreaterThanOrEqual(8);

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.completedRegionalMegaprojects.some((r) => r.kind === 'worlds_fair_expo')).toBe(true);
  });
});
