import { describe, expect, it } from 'vitest';
import { DEITY_ASPECT_DEFS, DEITY_ASPECT_ORDER, MEGA_WONDER_DEFS, type MegaWonderId } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateDeityPerkTier, getDeityModifiers } from '../sim/pantheon.ts';
import type { DeityModifiers, Tile } from '../types.ts';

const pct = (mult: number) => Math.round((mult - 1) * 100);

/** What the Patron really does at this tier, in the words the perk list uses. */
function trueClaims(m: DeityModifiers, tier: number, wonder: MegaWonderId): string[] {
  const claims: string[] = [];
  const add = (mult: number, label: string) => {
    if (mult !== 1) claims.push(`+${pct(mult)}% ${label}`);
  };
  add(m.faithRateMult, 'Faith');
  add(m.knowledgeMult, 'Knowledge');
  add(m.buildSpeedMult, 'Build Speed');
  add(m.seaportGoldMult, 'Seaport Export Gold');
  add(m.ferrySpeedMult, 'Ferry Speed');
  add(m.goodsOutputMult, 'Goods Output');
  add(m.fortHpMult, 'Fort HP');
  add(m.combatAtkMult, 'Combat Attack');
  add(m.harvestMult, 'Harvest');
  add(m.popGrowthMult, 'Pop Growth');
  if (m.healthBonus > 0) claims.push(`+${m.healthBonus} Civic Health`);
  if (m.smogScrubMult > 1) claims.push(`smog harms health ${Math.round((1 - 1 / m.smogScrubMult) * 100)}% less`);
  // The landmark discount comes with the Patron, so the first tier announces it
  if (tier === 1) {
    const def = MEGA_WONDER_DEFS[wonder];
    claims.push(`-${Math.round(def.affinityDiscount * 100)}% ${def.name} cost`);
  }
  return claims;
}

describe('Patron perk text', () => {
  it('perk percentages match getDeityModifiers', () => {
    for (const aspect of DEITY_ASPECT_ORDER) {
      const def = DEITY_ASPECT_DEFS[aspect];
      for (const tier of [1, 2, 3]) {
        const text = def.perks[tier - 1];
        let rest = text.replace(/^Tier (I|II|III): /, '');
        for (const claim of trueClaims(getDeityModifiers(aspect, tier), tier, def.favoredWonder as MegaWonderId)) {
          expect(text, `${aspect} tier ${tier}`).toContain(claim);
          rest = rest.replace(claim, '');
        }
        // Nothing else is promised
        expect(rest.replace(/[,&\s]/g, ''), `${aspect} tier ${tier} leftover`).toBe('');
      }
    }
  });
});

/** A Sun Architect city that has met the Tier III feat but has not been told yet. */
function featCity(): WorldState {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.deityAspect = 'sun_architect';
  civ.deityPerkTier = 2;
  civ.era = 3;
  civ.population = 120;
  civ.knowledge = 2000;
  (['university', 'academy', 'library'] as const).forEach((structure, i) => {
    const t = w.tiles[20][20 + i];
    t.ownerCivId = civ.id;
    t.structure = structure;
    t.buildProgress = 100;
    t.elevation = 1;
  });
  return w;
}

describe('Patron tier-up', () => {
  it('reaching Tier III announces it once', () => {
    const w = featCity();
    const civ = w.getChosenCiv();
    const lines = () => w.chronicle.filter((e) => e.text.includes('Tier III'));
    const seen = new Set<number>();
    let pulses = 0;
    const spawn = w.spawnEffect.bind(w);
    w.spawnEffect = (effect) => {
      if (effect.type === 'banner_pulse' && effect.label?.includes('Tier III')) pulses++;
      spawn(effect);
    };

    for (let i = 0; i < 4; i++) {
      w.stepWorldTick();
      for (const e of lines()) seen.add(e.id);
    }

    expect(civ.deityPerkTier).toBe(3);
    expect(w.deityPerkTier).toBe(3);
    expect(seen.size).toBe(1);
    expect(lines()[0]?.text).toContain('Sun Architect');
    expect(pulses).toBe(1);
  });

  it('a Tier III city is not rescanned each tick', () => {
    const w = featCity();
    const civ = w.getChosenCiv();
    civ.deityPerkTier = 3;
    let reads = 0;
    const counted = {
      get tiles(): Tile[][] {
        reads++;
        return w.tiles;
      },
    };

    const result = evaluateDeityPerkTier(counted, civ);
    expect(reads).toBe(0);
    expect(result.tier).toBe(3);
    expect(result.tier3Unlocked).toBe(true);
    expect(result.tier3FeatTitle).toContain('Enlightened Metropolis');

    evaluateDeityPerkTier(counted, civ, { skipScanIfUnlocked: false });
    expect(reads).toBeGreaterThan(0);
  });
});
