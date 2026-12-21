import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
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
  });

  it('tracks Space Race milestones, Joint Space Agency synergy, and save/load round-trip', () => {
    const w = new WorldState('living_pantheon', 5102, false, { rivals: true });
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    player.era = 3;
    player.gold = 800;
    player.knowledge = 600;
    adjustBilateralTrust(player, rival, 20, 'Science Exchange');

    expect(w.launchRegionalMegaproject('space_race').ok).toBe(true);
    expect(w.toggleJointMegaprojectPact(rival.id).ok).toBe(true);

    // Push progress past first milestone (35) and verify joint score boosts player effective score
    w.activeRegionalMegaproject!.progressByCiv[rival.id] = 40;
    expect(effectiveCivScore(w.activeRegionalMegaproject!, player.id)).toBeGreaterThan(0);

    w.contributeToRegionalMegaproject('lore');
    w.contributeToRegionalMegaproject('gold');
    expect(getMegaprojectTotalProgress(w.activeRegionalMegaproject!)).toBeGreaterThan(0);
    stepRegionalMegaprojectTick(w);
    expect(w.activeRegionalMegaproject?.milestonesClaimedBy['orbital']).toBeDefined();

    // Save/load preserves active and completed megaprojects
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.activeRegionalMegaproject?.kind).toBe('space_race');
    expect(loaded.activeRegionalMegaproject?.jointPactCivIds).toContain(rival.id);
  });
});
