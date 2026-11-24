import type {
  Civilization,
  DeityAspectId,
  DeityModifiers,
  EraId,
  StructureType,
  WorldContext,
} from '../types.ts';
import {
  DEITY_ASPECT_DEFS,
  DEITY_ASPECT_ORDER,
  ERA_DEFS,
  MEGA_WONDER_DEFS,
  MEGA_WONDER_ORDER,
  isMegaWonder,
  isMultiTilePrimary,
  type DeityAspectDef,
  type MegaWonderId,
} from './constants.ts';

export {
  DEITY_ASPECT_DEFS,
  DEITY_ASPECT_ORDER,
  MEGA_WONDER_DEFS,
  MEGA_WONDER_ORDER,
  isMegaWonder,
  type DeityAspectDef,
  type MegaWonderId,
};

export const STREET_FESTIVAL_DURATION_TICKS = 18;
export const STREET_FESTIVAL_COOLDOWN_TICKS = 36;
export const STREET_FESTIVAL_FAITH_COST = 24;
export const DEITY_SWITCH_FAITH_COST = 15;
export const DEITY_SWITCH_COOLDOWN_TICKS = 24;

export function getDeityModifiers(
  aspect: DeityAspectId | null | undefined,
  perkTier = 1,
  festivalActive = false
): DeityModifiers {
  if (!aspect) {
    return {
      aspect: null,
      perkTier: 0,
      festivalActive: Boolean(festivalActive),
      faithRateMult: 1,
      knowledgeMult: 1,
      buildSpeedMult: 1,
      harvestMult: 1,
      goodsOutputMult: 1,
      seaportGoldMult: 1,
      ferrySpeedMult: 1,
      healthBonus: 0,
      smogScrubMult: 1,
      popGrowthMult: 1,
      fortHpMult: 1,
      combatAtkMult: 1,
    };
  }

  const safeTier = Number.isFinite(perkTier) ? perkTier : 1;
  const tier = Math.max(1, Math.min(3, Math.floor(safeTier)));
  const festScale = festivalActive ? 1.35 : 1.0;

  const mods: DeityModifiers = {
    aspect,
    perkTier: tier,
    festivalActive: Boolean(festivalActive),
    faithRateMult: 1,
    knowledgeMult: 1,
    buildSpeedMult: 1,
    harvestMult: 1,
    goodsOutputMult: 1,
    seaportGoldMult: 1,
    ferrySpeedMult: 1,
    healthBonus: 0,
    smogScrubMult: 1,
    popGrowthMult: 1,
    fortHpMult: 1,
    combatAtkMult: 1,
  };

  if (aspect === 'sun_architect') {
    mods.faithRateMult = Number((1 + (0.15 + 0.08 * (tier - 1)) * festScale).toFixed(3));
    mods.knowledgeMult = Number((1 + (0.12 + 0.06 * (tier - 1)) * festScale).toFixed(3));
    mods.buildSpeedMult = Number((1 + (0.15 + 0.05 * (tier - 1)) * festScale).toFixed(3));
  } else if (aspect === 'ocean_sovereign') {
    mods.seaportGoldMult = Number((1 + (0.22 + 0.1 * (tier - 1)) * festScale).toFixed(3));
    mods.ferrySpeedMult = Number((1 + (0.25 + 0.1 * (tier - 1)) * festScale).toFixed(3));
    mods.healthBonus = Math.round((2 + tier) * (festivalActive ? 1.5 : 1));
  } else if (aspect === 'forge_titan') {
    mods.goodsOutputMult = Number((1 + (0.16 + 0.08 * (tier - 1)) * festScale).toFixed(3));
    mods.fortHpMult = Number((1 + (0.15 + 0.08 * (tier - 1)) * festScale).toFixed(3));
    mods.combatAtkMult = Number((1 + (0.12 + 0.06 * (tier - 1)) * festScale).toFixed(3));
  } else if (aspect === 'verdant_shepherd') {
    mods.harvestMult = Number((1 + (0.18 + 0.08 * (tier - 1)) * festScale).toFixed(3));
    mods.smogScrubMult = Number((1 + (0.25 + 0.1 * (tier - 1)) * festScale).toFixed(3));
    mods.popGrowthMult = Number((1 + (0.14 + 0.06 * (tier - 1)) * festScale).toFixed(3));
    mods.healthBonus = Math.round((4 + tier * 2) * (festivalActive ? 1.5 : 1));
  }

  return mods;
}

export function canTriggerStreetFestival(
  state: { faith: number; infiniteMana: boolean },
  civ: Pick<Civilization, 'festivalTimer' | 'festivalCooldown'>
): { ok: boolean; reason: string } {
  if ((civ.festivalTimer ?? 0) > 0) {
    return {
      ok: false,
      reason: `Street Festival already active (${civ.festivalTimer} ticks remaining)`,
    };
  }
  if ((civ.festivalCooldown ?? 0) > 0) {
    return {
      ok: false,
      reason: `Street Festival on cooldown (${civ.festivalCooldown} ticks remaining)`,
    };
  }
  if (!state.infiniteMana && state.faith < STREET_FESTIVAL_FAITH_COST) {
    return {
      ok: false,
      reason: `Requires ${STREET_FESTIVAL_FAITH_COST} Faith (have ${Math.floor(state.faith)})`,
    };
  }
  return { ok: true, reason: 'Ready to launch Street Festival & Parade' };
}

export function computeStreetFestivalBonuses(
  aspect: DeityAspectId | null | undefined,
  population: number
): { goldBonus: number; faithBonus: number; healthBonus: number; paradeFloatCount: number } {
  const safePop = Math.max(0, Number.isFinite(population) ? population : 0);
  const popScale = Math.max(1, Math.floor(safePop / 12));
  const aspectFaithBoost = aspect === 'sun_architect' ? 4 : 0;
  const aspectHealthBoost = aspect === 'verdant_shepherd' ? 3 : 0;
  return {
    goldBonus: Number((2.5 + popScale * 0.65).toFixed(2)),
    faithBonus: Number((2.0 + popScale * 0.4 + aspectFaithBoost).toFixed(2)),
    healthBonus: 4 + aspectHealthBoost,
    paradeFloatCount: Math.max(1, Math.min(4, Math.floor(safePop / 18) + 1)),
  };
}

export function getMegaWonderUnlockStatus(
  state: Pick<WorldContext, 'tiles' | 'infiniteMana'>,
  civ: Pick<Civilization, 'id' | 'era' | 'deityAspect'>,
  st: StructureType,
  activeAspect?: DeityAspectId | null
): {
  unlocked: boolean;
  reason: string;
  affinityDiscount: number;
  eraRequired: EraId;
  alreadyBuilt: boolean;
} {
  if (!isMegaWonder(st)) {
    return {
      unlocked: true,
      reason: '',
      affinityDiscount: 0,
      eraRequired: 1,
      alreadyBuilt: false,
    };
  }

  const def = MEGA_WONDER_DEFS[st];
  let alreadyBuilt = false;
  for (const row of state.tiles) {
    if (!row) continue;
    for (const t of row) {
      if (!t) continue;
      if (t.ownerCivId === civ.id && t.structure === st && isMultiTilePrimary(t)) {
        alreadyBuilt = true;
        break;
      }
    }
    if (alreadyBuilt) break;
  }

  const aspect = activeAspect !== undefined ? activeAspect : (civ.deityAspect ?? null);
  const affinityDiscount = aspect === def.favoredAspect ? def.affinityDiscount : 0;

  if (alreadyBuilt) {
    return {
      unlocked: false,
      reason: `${def.name} already built in this realm`,
      affinityDiscount,
      eraRequired: def.minEra,
      alreadyBuilt: true,
    };
  }

  if (state.infiniteMana) {
    return {
      unlocked: true,
      reason: 'Unlocked (Infinite Mana Sandbox)',
      affinityDiscount,
      eraRequired: def.minEra,
      alreadyBuilt: false,
    };
  }

  if (civ.era < def.minEra) {
    return {
      unlocked: false,
      reason: `Requires Age ${def.minEra}+ (${ERA_DEFS[def.minEra].shortName})`,
      affinityDiscount,
      eraRequired: def.minEra,
      alreadyBuilt: false,
    };
  }

  return {
    unlocked: true,
    reason:
      affinityDiscount > 0
        ? `Patron Affinity: -${Math.round(affinityDiscount * 100)}% Cost`
        : `Unlocked (Age ${def.minEra}+)`,
    affinityDiscount,
    eraRequired: def.minEra,
    alreadyBuilt: false,
  };
}
