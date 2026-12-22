import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { computeHappiness } from '../sim/happiness.ts';
import { evaluateMayorApproval } from '../sim/mayor.ts';
import { evaluateDeityPerkTier, getAspectMiracleBonus } from '../sim/pantheon.ts';
import { getActiveSpectacleEffects, grantSpectacleAfterglow, tickSpectacleAfterglows } from '../sim/spectacles.ts';

describe('Wave 3 Pillar 5: Pantheon Aspect-Empowered Miracles & Meaningful Spectacles', () => {
  it('replaces trivial pop >= 65 Tier-3 unlock with real Aspect feats and empowers miracles', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.deityAspect = 'sun_architect';
    civ.era = 3;
    civ.population = 120; // Would have unlocked Tier 3 under old pop >= 65 rule
    civ.knowledge = 100; // Not enough for Sun Architect feat (requires 3 landmarks & 350 Lore)

    const lowFeat = evaluateDeityPerkTier(w, civ);
    expect(lowFeat.tier).toBe(2);
    expect(lowFeat.tier3Unlocked).toBe(false);

    // Build 3 scholarly landmarks and reach 350 Lore -> Tier 3 feat unlocks
    civ.knowledge = 420;
    const structs = ['university', 'academy', 'library'] as const;
    for (let i = 0; i < structs.length; i++) {
      const t = w.tiles[20][20 + i];
      t.ownerCivId = civ.id;
      t.structure = structs[i];
      t.buildProgress = 100;
    }
    const unlocked = evaluateDeityPerkTier(w, civ);
    expect(unlocked.tier).toBe(3);
    expect(unlocked.tier3Unlocked).toBe(true);

    // Sun Architect empowers Sun Inspire (-20% Faith, Lore boost, clears smog)
    const bonus = getAspectMiracleBonus('sun_architect', 3, 'sun_inspire');
    expect(bonus.empowered).toBe(true);
    expect(bonus.faithCostMult).toBeLessThan(1);
    expect(bonus.loreBonus).toBeGreaterThan(0);

    w.faith = 200;
    const house = w.tiles[22][22];
    house.ownerCivId = civ.id;
    house.structure = 'house';
    house.buildProgress = 60;
    house.pollution = 30;
    const loreBefore = civ.knowledge;
    const cast = w.applyToolToTiles('sun_inspire', [{ x: 22, y: 22 }]);
    expect(cast.appliedCount).toBe(1);
    expect(civ.knowledge).toBeGreaterThan(loreBefore);
    expect(house.pollution).toBeLessThan(30);
  });

  it('grants Tourism, Happiness, and pre-election Mayor Approval payoffs across all 4 spectacles', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 100;
    w.paceYear = 3; // Pre-election year (election at paceYear 4 -> yearsUntilElection = 1 -> 1.5x boost)

    const owned: typeof w.tiles[0] = [];
    for (let x = 20; x < 24; x++) {
      const h = w.tiles[20][x];
      h.ownerCivId = civ.id;
      h.structure = 'house';
      h.buildProgress = 100;
      owned.push(h);
    }

    const baseHap = computeHappiness(w, civ).score;
    const baseMayor = evaluateMayorApproval(w, civ, owned, false).approval;

    // Grant Parade + Regatta + Fireworks + Drone Show afterglows
    grantSpectacleAfterglow(w, civ, 'parade', true);
    grantSpectacleAfterglow(w, civ, 'regatta', false);
    grantSpectacleAfterglow(w, civ, 'harbor_fireworks', true);
    grantSpectacleAfterglow(w, civ, 'drone_show', false);

    const eff = getActiveSpectacleEffects(w, civ);
    expect(eff.tourismBoostPct).toBeGreaterThan(15);
    expect(eff.happinessBonus).toBeGreaterThan(3);
    expect(eff.mayorApprovalBonus).toBeGreaterThan(4);

    const boostedHap = computeHappiness(w, civ);
    expect(boostedHap.score).toBeGreaterThan(baseHap);
    const boostedMayor = evaluateMayorApproval(w, civ, owned, false);
    expect(boostedMayor.approval).toBeGreaterThan(baseMayor);

    // Compact save/load preserves active afterglows, and tickSpectacleAfterglows decays them cleanly
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.getChosenCiv().spectacleAfterglows?.length).toBe(4);
    tickSpectacleAfterglows(loaded.getChosenCiv());
    expect(loaded.getChosenCiv().spectacleAfterglows?.[0]?.remainingTicks ?? 99).toBeLessThan(
      civ.spectacleAfterglows![0].remainingTicks
    );
  });
});
