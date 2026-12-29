import type {
  Civilization,
  DeityAspectId,
  DeityModifiers,
  EraId,
  StructureType,
  ToolId,
  WorldContext,
} from '../types.ts';
import {
  DEITY_ASPECT_DEFS,
  DEITY_ASPECT_ORDER,
  ERA_DEFS,
  MEGA_WONDER_DEFS,
  MEGA_WONDER_ORDER,
  TOOL_DEFS,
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

export interface DeityPerkTierEvaluation {
  tier: 0 | 1 | 2 | 3;
  hasFavoredWonder: boolean;
  tier3FeatTitle: string;
  tier3FeatProgress: string;
  tier3Unlocked: boolean;
}

const SUN_SCHOLAR_STRUCTS: ReadonlySet<StructureType> = new Set([
  'university',
  'library',
  'academy',
  'science_hall',
  'museum',
  'art_museum',
  'natural_history_museum',
  'grand_central',
]);

const OCEAN_MARITIME_STRUCTS: ReadonlySet<StructureType> = new Set([
  'cargo_seaport',
  'cargo_quay',
  'ferry_terminal',
  'ferry_transit_hub',
  'cruise_terminal',
  'cruise_pier',
  'marina_berth',
  'lighthouse',
  'poseidon_harbor',
]);

const FORGE_INDUSTRY_STRUCTS: ReadonlySet<StructureType> = new Set([
  'factory',
  'steel_mill',
  'refinery',
  'auto_plant',
  'electronics_plant',
  'semiconductor_fab',
  'warehouse',
  'freight_depot',
  'citadel',
]);

const VERDANT_ECO_STRUCTS: ReadonlySet<StructureType> = new Set([
  'park',
  'botanical_dome',
  'eco_arcology',
  'reserve_lodge',
  'nature_boardwalk',
  'wildlife_enclosure',
]);

const TIER3_FEAT_TITLES: Readonly<Record<DeityAspectId, string>> = {
  sun_architect: 'Enlightened Metropolis (3+ Scholarly Landmarks & 350+ Lore)',
  ocean_sovereign: 'Thalassocracy (2+ Maritime Hubs & 2+ Trade Routes or 120+ Tourism Gold)',
  forge_titan: 'Arsenal of Industry (3+ Heavy Industry/Forts & 200+ Stockpile or Export Contract)',
  verdant_shepherd: 'Living Sanctuary (6+ Parks/Eco Sites, Avg Smog ≤ 18 & Pop 80+)',
};

/**
 * Evaluates a civilization's Patron Deity Perk Tier (0..3).
 * Tier 2 unlocks at Era II+, population >= 35, or owning the Aspect's favored Mega-Wonder.
 * Tier 3 requires Tier 2 AND either the favored Mega-Wonder OR completing the Aspect's real Feat.
 *
 * Tier III never drops, so a civ already there is answered without walking the map (the world tick asks every tick).
 * Pass `skipScanIfUnlocked: false` to measure the city anyway.
 */
export function evaluateDeityPerkTier(
  ctx: Pick<WorldContext, 'tiles'> & Partial<Pick<WorldContext, 'tradeRoutes'>>,
  civ: Civilization,
  opts: { skipScanIfUnlocked?: boolean } = {}
): DeityPerkTierEvaluation {
  const aspect = civ.deityAspect;
  if (!aspect) {
    return {
      tier: 0,
      hasFavoredWonder: false,
      tier3FeatTitle: 'Consecrate an Aspect',
      tier3FeatProgress: 'None',
      tier3Unlocked: false,
    };
  }

  if ((opts.skipScanIfUnlocked ?? true) && (civ.deityPerkTier ?? 0) >= 3) {
    return {
      tier: 3,
      hasFavoredWonder: false,
      tier3FeatTitle: TIER3_FEAT_TITLES[aspect],
      tier3FeatProgress: 'Completed',
      tier3Unlocked: true,
    };
  }

  const favored = DEITY_ASPECT_DEFS[aspect].favoredWonder;
  let hasFavoredWonder = false;
  let sunStructs = 0;
  let oceanStructs = 0;
  let forgeStructs = 0;
  let ecoStructs = 0;
  let pollSum = 0;
  let landOwned = 0;

  const rows = ctx.tiles ?? [];
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civ.id) continue;
      if (t.elevation > 0) {
        pollSum += t.pollution ?? 0;
        landOwned++;
      }
      if (t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
      if (t.structure === favored) hasFavoredWonder = true;
      if (SUN_SCHOLAR_STRUCTS.has(t.structure)) sunStructs++;
      if (OCEAN_MARITIME_STRUCTS.has(t.structure)) oceanStructs++;
      if (FORGE_INDUSTRY_STRUCTS.has(t.structure)) forgeStructs++;
      if (VERDANT_ECO_STRUCTS.has(t.structure)) ecoStructs++;
    }
  }

  const avgSmog = landOwned > 0 ? Math.round(pollSum / landOwned) : 0;
  let featMet = false;
  const tier3FeatTitle = TIER3_FEAT_TITLES[aspect];
  let tier3FeatProgress = '';

  if (aspect === 'sun_architect') {
    const know = Math.floor(civ.knowledge ?? 0);
    featMet = sunStructs >= 3 && know >= 350;
    tier3FeatProgress = `${sunStructs}/3 landmarks · ${know}/350 Lore`;
  } else if (aspect === 'ocean_sovereign') {
    const activeRoutes = (ctx.tradeRoutes ?? []).filter(
      (r) => r.active && (r.fromCivId === civ.id || r.toCivId === civ.id)
    ).length;
    const tourGold = Math.round(civ.tourism?.totalTourismGold ?? 0);
    featMet = oceanStructs >= 2 && (activeRoutes >= 2 || tourGold >= 120);
    tier3FeatProgress = `${oceanStructs}/2 hubs · ${activeRoutes}/2 routes · ${tourGold}/120 Tourism`;
  } else if (aspect === 'forge_titan') {
    const materials = Math.floor((civ.stone ?? 0) + (civ.wood ?? 0));
    const exportGold = Math.round(civ.supplyProfits?.exportEarnings ?? 0);
    const activeContracts = (civ.exportContracts ?? []).filter(
      (c) => c.status === 'active' || c.status === 'completed'
    ).length;
    featMet = forgeStructs >= 3 && (materials >= 200 || activeContracts >= 1 || exportGold >= 40);
    tier3FeatProgress = `${forgeStructs}/3 works · ${materials}/200 mats · ${activeContracts} contracts`;
  } else {
    const pop = Math.round(civ.population ?? 0);
    featMet = ecoStructs >= 6 && avgSmog <= 18 && pop >= 80;
    tier3FeatProgress = `${ecoStructs}/6 eco sites · smog ${avgSmog}/≤18 · pop ${pop}/80`;
  }

  const tier2 = civ.era >= 2 || (civ.population ?? 0) >= 35 || hasFavoredWonder;
  const alreadyTier3 = (civ.deityPerkTier ?? 0) >= 3;
  const tier3Unlocked = alreadyTier3 || (tier2 && (hasFavoredWonder || featMet));
  const tier: 0 | 1 | 2 | 3 = tier3Unlocked ? 3 : tier2 ? 2 : 1;

  return {
    tier,
    hasFavoredWonder,
    tier3FeatTitle,
    tier3FeatProgress,
    tier3Unlocked,
  };
}

export interface AspectMiracleBonus {
  empowered: boolean;
  faithCostMult: number;
  radiusBonus: number;
  durationBonus: number;
  damageMult: number;
  hpMult: number;
  atkMult: number;
  extraUnits: number;
  extraTargets: number;
  fertilityBonus: number;
  loreBonus: number;
  buildBonus: number;
  clearsSmog: boolean;
  drainsFlood: boolean;
  sparesFriendlyFire: boolean;
  calmStorms: boolean;
  oreChanceBonus: number;
  summary: string;
}

export const ASPECT_MIRACLE_NOTES: Readonly<Record<DeityAspectId, string>> = {
  sun_architect:
    'Empowers Solar Inspiration (-20%⚡, +30 build, +20 Lore, scrubs smog), Chain Lightning (+2 chains, +35% dmg, spares allies), & Meteor Strike (85% Gold Ore).',
  ocean_sovereign:
    'Empowers Rain Cloud (+1.5 radius, calms storms at T2+, scrubs smog), Kraken (-20%⚡, +40% HP, +25% atk), Tornado (+radius/dur), & Sacred Ward (drains floods).',
  forge_titan:
    'Empowers Divine Avatar (-20%⚡, +35% HP, +35–55% atk), Meteor Strike (+35% dmg, guaranteed ore), Volcano (rim gold/coal ore), & Sacred Ward (+15 build).',
  verdant_shepherd:
    'Empowers Rain Cloud (+20/+35 fertility, greens scorched ground & inland sand at T2+, beaches stay sand), Sacred Ward (+1.5 radius, +14s ward & +18 fertility), Spark Settlers (-20%⚡, +2 settlers), & Solar Inspiration (+25 fertility).',
};

/**
 * The Faith one cast of `tool` costs this civ, after its Patron discount. The cast, the hover price, the toolbar and
 * the miracles dialog all read this, so the price shown is the price charged.
 */
export function miracleFaithCost(
  civ: Pick<Civilization, 'deityAspect' | 'deityPerkTier'>,
  tool: ToolId
): number {
  const base = TOOL_DEFS[tool].faithCost;
  if (base <= 0) return 0;
  const bonus = getAspectMiracleBonus(civ.deityAspect, civ.deityPerkTier ?? 1, tool);
  return Math.max(1, Math.round(base * bonus.faithCostMult));
}

/** World ticks Solar Inspiration needs before it can be cast again. No other miracle has a wait. */
export const SOLAR_INSPIRATION_COOLDOWN_TICKS = 8;

export function miracleCooldownTicks(tool: ToolId): number {
  return tool === 'sun_inspire' ? SOLAR_INSPIRATION_COOLDOWN_TICKS : 0;
}

/**
 * World ticks left before `civ` can cast `tool` again, 0 when it is ready. Never more than one full wait, so a damaged
 * save cannot lock a miracle away. Infinite Mana is the caller's business: it skips the wait altogether.
 */
export function miracleCooldownRemaining(
  civ: Pick<Civilization, 'miracleReadyTick'>,
  tool: ToolId,
  totalTicks: number
): number {
  const ready = civ.miracleReadyTick?.[tool];
  if (typeof ready !== 'number' || !Number.isFinite(ready)) return 0;
  return Math.max(0, Math.min(miracleCooldownTicks(tool), Math.ceil(ready - totalTicks)));
}

/**
 * The wait the player sits out: the longest one any civ is still in. The wait is saved on the civ that cast, but the
 * reward goes to whoever owns the tile, so counting only the guided civ would let "Guide civ" skip it.
 */
export function miracleRechargeRemaining(
  civs: ReadonlyArray<Pick<Civilization, 'miracleReadyTick'>>,
  tool: ToolId,
  totalTicks: number
): number {
  return civs.reduce((longest, civ) => Math.max(longest, miracleCooldownRemaining(civ, tool, totalTicks)), 0);
}

export function miracleCooldownMessage(tool: ToolId, remaining: number): string {
  const name = tool === 'sun_inspire' ? 'Solar Inspiration' : TOOL_DEFS[tool].label;
  return `${name} is still recharging. Ready again in ${remaining} tick${remaining === 1 ? '' : 's'}.`;
}

export function getAspectMiracleBonus(
  aspect: DeityAspectId | null | undefined,
  perkTier: number,
  tool: ToolId
): AspectMiracleBonus {
  const tier = Math.max(1, Math.min(3, Math.floor(Number.isFinite(perkTier) ? perkTier : 1)));
  const base: AspectMiracleBonus = {
    empowered: false,
    faithCostMult: 1,
    radiusBonus: 0,
    durationBonus: 0,
    damageMult: 1,
    hpMult: 1,
    atkMult: 1,
    extraUnits: 0,
    extraTargets: 0,
    fertilityBonus: 0,
    loreBonus: 0,
    buildBonus: 0,
    clearsSmog: false,
    drainsFlood: false,
    sparesFriendlyFire: false,
    calmStorms: false,
    oreChanceBonus: 0,
    summary: '',
  };
  if (!aspect) return base;

  if (aspect === 'sun_architect') {
    if (tool === 'sun_inspire') {
      return {
        ...base,
        empowered: true,
        faithCostMult: 0.8,
        radiusBonus: 1.2 + (tier >= 3 ? 0.5 : 0),
        durationBonus: 6,
        loreBonus: 20 + (tier - 1) * 10,
        buildBonus: 30 + (tier - 1) * 10,
        clearsSmog: true,
        summary: 'Sun Architect Empowerment: wider, longer Solar Inspiration (+Lore, +Build, scrubs smog, -20% ⚡)',
      };
    }
    if (tool === 'lightning_bolt') {
      return {
        ...base,
        empowered: true,
        radiusBonus: 1.2,
        damageMult: tier >= 3 ? 1.5 : 1.35,
        extraTargets: 2,
        sparesFriendlyFire: true,
        summary: 'Sun Architect Empowerment: +2 chain targets, higher bolt damage, spares friendly structures & units',
      };
    }
    if (tool === 'meteor_strike') {
      return {
        ...base,
        empowered: true,
        oreChanceBonus: 0.45,
        summary: 'Sun Architect Empowerment: meteor core crystallizes 85% Gold Ore deposits',
      };
    }
  } else if (aspect === 'ocean_sovereign') {
    if (tool === 'rain_cloud') {
      return {
        ...base,
        empowered: true,
        radiusBonus: 1.5,
        durationBonus: 10,
        clearsSmog: true,
        calmStorms: tier >= 2,
        summary: 'Ocean Sovereign Empowerment: wider rain (+10s, scrubs smog, calms nearby storms at Tier 2+)',
      };
    }
    if (tool === 'spawn_kraken') {
      return {
        ...base,
        empowered: true,
        faithCostMult: 0.8,
        hpMult: 1.4,
        atkMult: 1.25 + (tier >= 3 ? 0.15 : 0),
        summary: 'Ocean Sovereign Empowerment: -20% ⚡ cost, +40% Kraken HP, +25% Attack',
      };
    }
    if (tool === 'tornado') {
      return {
        ...base,
        empowered: true,
        radiusBonus: 0.9,
        durationBonus: 8,
        summary: 'Ocean Sovereign Empowerment: wider gale radius and +8s duration',
      };
    }
    if (tool === 'heal_shield') {
      return {
        ...base,
        empowered: true,
        drainsFlood: true,
        summary: 'Ocean Sovereign Empowerment: Sacred Ward drains standing floodwaters',
      };
    }
  } else if (aspect === 'forge_titan') {
    if (tool === 'summon_avatar') {
      return {
        ...base,
        empowered: true,
        faithCostMult: 0.8,
        hpMult: 1.35,
        atkMult: tier >= 3 ? 1.55 : 1.35,
        summary: 'Forge Titan Empowerment: -20% ⚡ cost, +35% Avatar HP, +35-55% Attack',
      };
    }
    if (tool === 'meteor_strike') {
      return {
        ...base,
        empowered: true,
        damageMult: 1.35,
        oreChanceBonus: 0.6,
        summary: 'Forge Titan Empowerment: +35% Meteor impact damage & rich ore veins',
      };
    }
    if (tool === 'volcano') {
      return {
        ...base,
        empowered: true,
        oreChanceBonus: 0.75,
        summary: 'Forge Titan Empowerment: volcanic rim leaves abundant Gold & Coal seams',
      };
    }
    if (tool === 'heal_shield') {
      return {
        ...base,
        empowered: true,
        buildBonus: 15,
        summary: 'Forge Titan Empowerment: Sacred Ward accelerates nearby construction (+15 build)',
      };
    }
  } else if (aspect === 'verdant_shepherd') {
    if (tool === 'rain_cloud') {
      const fertilityBonus = 20 + (tier >= 3 ? 15 : 0);
      return {
        ...base,
        empowered: true,
        radiusBonus: 1.0,
        fertilityBonus,
        summary: `Verdant Shepherd Empowerment: +${fertilityBonus} Fertility & greens scorched ground and inland sand at Tier 2+`,
      };
    }
    if (tool === 'heal_shield') {
      return {
        ...base,
        empowered: true,
        radiusBonus: 1.5,
        durationBonus: 14,
        fertilityBonus: 18,
        summary: 'Verdant Shepherd Empowerment: wider Sacred Ward, +14s blessing & +18 soil fertility',
      };
    }
    if (tool === 'spark_settlers') {
      return {
        ...base,
        empowered: true,
        faithCostMult: 0.8,
        extraUnits: 2,
        summary: 'Verdant Shepherd Empowerment: -20% ⚡ cost & +2 extra settlers (5 total)',
      };
    }
    if (tool === 'sun_inspire') {
      return {
        ...base,
        empowered: true,
        fertilityBonus: 25,
        summary: 'Verdant Shepherd Empowerment: Solar Inspiration enriches soil fertility (+25)',
      };
    }
  }

  return base;
}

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
