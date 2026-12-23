import type {
  Civilization,
  ColonyCharterAssignment,
  ColonyCharterKind,
  EnvoyMissionKind,
  WorldContext,
} from '../types.ts';
import { ERA_DEFS, isCombatUnitRole, isMultiTilePrimary, eraWeight } from './constants.ts';
import {
  adjustBilateralTrust,
  getStandingWith,
  syncSanctionedTradeRoutes,
  trustToStandingTier,
} from './diplomacy.ts';
import { upsertCharterBuff } from './factions.ts';
import { countCivStructureCached } from './structureCensus.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// ============================================================================
// 1. ENVOY OPERATIONS
// ============================================================================

export const ENVOY_COOLDOWN_TICKS = 10;

export const ENVOY_MISSION_ORDER: readonly EnvoyMissionKind[] = [
  'broker_rival_truce',
  'recruit_master_scholars',
  'counter_tariff_compact',
  'recon_frontier',
];

export interface EnvoyMissionDef {
  id: EnvoyMissionKind;
  label: string;
  shortLabel: string;
  icon: string;
  goldCost: number;
  faithCost: number;
  allowAtWar: boolean;
  summary: string;
}

export const ENVOY_MISSION_DEFS: Record<EnvoyMissionKind, EnvoyMissionDef> = {
  broker_rival_truce: {
    id: 'broker_rival_truce',
    label: 'Broker Rival Truce',
    shortLabel: 'Broker Truce',
    icon: '🕊️',
    goldCost: 25,
    faithCost: 20,
    allowAtWar: true,
    summary:
      'Ends an active third-party AI war involving this realm, boosts Trust +14, grants +1 Envoy Prestige & +5% Summit Gold (10t).',
  },
  recruit_master_scholars: {
    id: 'recruit_master_scholars',
    label: 'Recruit Master Scholars',
    shortLabel: 'Master Scholars',
    icon: '🎓',
    goldCost: 35,
    faithCost: 0,
    allowAtWar: true,
    summary:
      'Grants +45 Lore and Visiting Scholars (+6% Gold, +2 Health for 12t). Gains +4 Trust if Cordial+, or -6 Trust if Wary/Hostile.',
  },
  counter_tariff_compact: {
    id: 'counter_tariff_compact',
    label: 'Counter-Tariff Compact',
    shortLabel: 'Counter-Tariff',
    icon: '⚓',
    goldCost: 30,
    faithCost: 10,
    allowAtWar: false,
    summary:
      'Clears Tariff Embargoes & Trade Sanctions on both sides, boosts Trust +10, raises Seaport Charter & grants +8% Gold (14t).',
  },
  recon_frontier: {
    id: 'recon_frontier',
    label: 'Reconnoiter Frontier',
    shortLabel: 'Recon Frontier',
    icon: '🔭',
    goldCost: 20,
    faithCost: 0,
    allowAtWar: true,
    summary:
      'Reveals full military, treasury, era & fortification intelligence on this realm and grants Frontier Watch (+2 Health, +4% Transit for 12t).',
  },
};

export interface EnvoyMissionResult {
  ok: boolean;
  mission: EnvoyMissionKind;
  message: string;
  reason?: string;
  intelReport?: string;
  endedWarWithCivId?: number | null;
  cooldownTicks?: number;
  trustAfter?: number;
}

function countCivIntel(ctx: WorldContext, civ: Civilization): {
  combatUnits: number;
  fortifications: number;
} {
  let combatUnits = 0;
  for (const u of ctx.units) {
    if (u.hp > 0 && u.civId === civ.id && isCombatUnitRole(u.role)) {
      combatUnits++;
    }
  }

  let fortifications = 0;
  const mapH = ctx.tiles.length;
  for (let y = 0; y < mapH; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civ.id || t.buildProgress < 100) continue;
      if (!isMultiTilePrimary(t)) continue;
      if (
        t.structure === 'watchtower' ||
        t.structure === 'barracks' ||
        t.structure === 'citadel' ||
        t.structure === 'sea_fort' ||
        ((t.structure === 'wall' || t.structure === 'gate') && !t.breached)
      ) {
        fortifications++;
      }
    }
  }

  return { combatUnits, fortifications };
}

export function executeEnvoyMission(
  ctx: WorldContext,
  targetCivId: number,
  mission: EnvoyMissionKind,
  actorCivId = ctx.chosenCivId
): EnvoyMissionResult {
  const def = ENVOY_MISSION_DEFS[mission];
  if (!def) {
    const reason = 'Unknown envoy mission.';
    return { ok: false, mission, message: reason, reason };
  }

  const actorCiv = ctx.getCiv(actorCivId);
  const targetCiv = ctx.getCiv(targetCivId);
  if (!actorCiv || !actorCiv.isAlive || !targetCiv || !targetCiv.isAlive || targetCiv.id === actorCiv.id) {
    const reason = 'Select a living foreign realm for this Envoy Operation.';
    return { ok: false, mission, message: reason, reason };
  }

  const standing = getStandingWith(actorCiv, targetCiv.id);
  const activeCooldown = standing.envoyCooldown ?? 0;
  if (activeCooldown > 0) {
    const reason = `Envoy mission to ${targetCiv.name} is on cooldown (${activeCooldown} tick${activeCooldown === 1 ? '' : 's'} remaining).`;
    return { ok: false, mission, message: reason, reason };
  }

  const currentRelation = actorCiv.relations[targetCiv.id] ?? 'neutral';
  if (!def.allowAtWar && (currentRelation === 'war' || targetCiv.relations[actorCiv.id] === 'war')) {
    const reason = `Cannot sign ${def.label} while at war with ${targetCiv.name}.`;
    return { ok: false, mission, message: reason, reason };
  }

  if (!ctx.infiniteMana) {
    if (actorCiv.gold < def.goldCost) {
      const reason = `Need ${def.goldCost}🪙 Gold to dispatch ${def.label} (have ${Math.floor(actorCiv.gold)}🪙).`;
      return { ok: false, mission, message: reason, reason };
    }
    if (def.faithCost > 0 && actorCiv.id === ctx.chosenCivId && ctx.faith < def.faithCost) {
      const reason = `Need ${def.faithCost}⚡ Faith to dispatch ${def.label} (have ${Math.floor(ctx.faith)}⚡).`;
      return { ok: false, mission, message: reason, reason };
    }
    if (def.goldCost > 0) {
      actorCiv.gold = Math.max(0, actorCiv.gold - def.goldCost);
    }
    if (def.faithCost > 0 && actorCiv.id === ctx.chosenCivId) {
      ctx.spendFaith(def.faithCost);
    }
  }

  if (!actorCiv.diplomacyStandings) actorCiv.diplomacyStandings = {};
  if (!targetCiv.diplomacyStandings) targetCiv.diplomacyStandings = {};

  const actorHasEmbassy = countCivStructureCached(ctx, actorCiv.id, 'embassy', 100) > 0;
  const effectiveCooldown = actorHasEmbassy
    ? Math.max(3, Math.round(ENVOY_COOLDOWN_TICKS * 0.65))
    : ENVOY_COOLDOWN_TICKS;

  if (mission === 'broker_rival_truce') {
    let endedThird: Civilization | null = null;
    for (const third of ctx.civs) {
      if (!third.isAlive || third.id === actorCiv.id || third.id === targetCiv.id) continue;
      if (targetCiv.relations[third.id] === 'war' || third.relations[targetCiv.id] === 'war') {
        targetCiv.relations[third.id] = 'neutral';
        third.relations[targetCiv.id] = 'neutral';
        if (targetCiv.aiRivalry) {
          delete targetCiv.aiRivalry.wars[third.id];
          targetCiv.aiRivalry.tension[third.id] = Math.min(20, targetCiv.aiRivalry.tension[third.id] ?? 20);
          targetCiv.aiRivalry.truceUntil[third.id] = ctx.totalTicks + 60;
        }
        if (third.aiRivalry) {
          delete third.aiRivalry.wars[targetCiv.id];
          third.aiRivalry.tension[targetCiv.id] = Math.min(20, third.aiRivalry.tension[targetCiv.id] ?? 20);
          third.aiRivalry.truceUntil[targetCiv.id] = ctx.totalTicks + 60;
        }
        adjustBilateralTrust(targetCiv, third, 12, `+Truce brokered by ${actorCiv.name}`);
        endedThird = third;
        break;
      }
    }

    const updated = adjustBilateralTrust(
      actorCiv,
      targetCiv,
      endedThird ? 14 : 8,
      endedThird ? '+Brokered Rival Truce' : '+De-escalation Envoy'
    );
    if (endedThird !== null) {
      actorCiv.envoyPrestigeCount = (actorCiv.envoyPrestigeCount ?? 0) + 1;
      upsertCharterBuff(actorCiv, {
        id: 'diplomatic_summit',
        label: '🕊️ Diplomatic Summit Prestige',
        remainingTicks: 10,
        goldMult: 1.05,
      });
    }

    const nextStanding = {
      ...getStandingWith(actorCiv, targetCiv.id),
      envoyCooldown: effectiveCooldown,
    };
    actorCiv.diplomacyStandings[targetCiv.id] = nextStanding;

    const message = endedThird
      ? `🕊️ Envoys of ${actorCiv.name} brokered a truce ending the war between ${targetCiv.name} & ${endedThird.name} (+14 Trust, Prestige #${actorCiv.envoyPrestigeCount})!`
      : `🕊️ Envoys of ${actorCiv.name} de-escalated border friction with ${targetCiv.name} (+8 Trust; no active third-party war to broker for Summit Prestige).`;
    ctx.addChronicle(message, endedThird ? 'good' : 'info', targetCiv.capital ?? actorCiv.capital ?? undefined);

    return {
      ok: true,
      mission,
      message,
      endedWarWithCivId: endedThird ? endedThird.id : null,
      cooldownTicks: effectiveCooldown,
      trustAfter: updated.trust,
    };
  }

  if (mission === 'recruit_master_scholars') {
    const rawSt = actorCiv.diplomacyStandings[targetCiv.id];
    const computedTier = trustToStandingTier(standing.trust, currentRelation);
    const effectiveTier =
      rawSt && rawSt.tier !== 'cordial' && standing.trust === 55 ? rawSt.tier : computedTier;
    const trustDelta = effectiveTier === 'wary' || effectiveTier === 'hostile' ? -6 : 4;
    const reasonLabel =
      trustDelta < 0 ? '-Scholar Poaching Resentment' : '+Academic Exchange';

    actorCiv.knowledge += 45;
    upsertCharterBuff(actorCiv, {
      id: 'visiting_scholars',
      label: '🎓 Visiting Master Scholars',
      remainingTicks: 12,
      goldMult: 1.06,
      healthBonus: 2,
    });

    const updated = adjustBilateralTrust(actorCiv, targetCiv, trustDelta, reasonLabel);
    const nextStanding = {
      ...getStandingWith(actorCiv, targetCiv.id),
      envoyCooldown: effectiveCooldown,
    };
    actorCiv.diplomacyStandings[targetCiv.id] = nextStanding;

    const message =
      trustDelta < 0
        ? `🎓 Recruited Master Scholars from ${targetCiv.name} (+45 Lore, +6% Gold & +2 Health for 12t; ${trustDelta} Trust poaching resentment).`
        : `🎓 Convened Academic Exchange with ${targetCiv.name} (+45 Lore, +6% Gold & +2 Health for 12t, +${trustDelta} Trust)!`;
    ctx.addChronicle(
      message,
      trustDelta < 0 ? 'info' : 'good',
      actorCiv.capital ?? targetCiv.capital ?? undefined
    );

    return {
      ok: true,
      mission,
      message,
      cooldownTicks: effectiveCooldown,
      trustAfter: updated.trust,
    };
  }

  if (mission === 'counter_tariff_compact') {
    const updated = adjustBilateralTrust(actorCiv, targetCiv, 10, '+Counter-Tariff Compact');
    const nextAB = {
      ...getStandingWith(actorCiv, targetCiv.id),
      embargoActive: false,
      playerEmbargoActive: false,
      sanctionActive: false,
      envoyCooldown: effectiveCooldown,
    };
    const nextBA = {
      ...getStandingWith(targetCiv, actorCiv.id),
      embargoActive: false,
      playerEmbargoActive: false,
      sanctionActive: false,
    };
    actorCiv.diplomacyStandings[targetCiv.id] = nextAB;
    targetCiv.diplomacyStandings[actorCiv.id] = nextBA;

    actorCiv.seaportCharterMult = Number(
      Math.min(1.4, Math.max(1.12, (actorCiv.seaportCharterMult ?? 1) + 0.08)).toFixed(2)
    );
    upsertCharterBuff(actorCiv, {
      id: 'free_trade_corridor',
      label: '⚓ Free-Trade Corridor',
      remainingTicks: 14,
      goldMult: 1.08,
    });

    syncSanctionedTradeRoutes(ctx);

    const message = `⚓ Counter-Tariff Compact sealed with ${targetCiv.name}: cleared all Embargoes & Sanctions, +10 Trust, and opened a Free-Trade Corridor (+8% Gold, 14t)!`;
    ctx.addChronicle(message, 'good', targetCiv.capital ?? actorCiv.capital ?? undefined);

    return {
      ok: true,
      mission,
      message,
      cooldownTicks: effectiveCooldown,
      trustAfter: updated.trust,
    };
  }

  // recon_frontier
  const { combatUnits, fortifications } = countCivIntel(ctx, targetCiv);
  const eraDef = ERA_DEFS[targetCiv.era];
  const intelReport = `${targetCiv.name} Intel — Era ${targetCiv.era} (${eraDef.shortName}), Military: ${combatUnits} unit(s), Treasury: ${Math.floor(targetCiv.gold)}🪙, Fortifications: ${fortifications}`;

  upsertCharterBuff(actorCiv, {
    id: 'frontier_watch',
    label: '🔭 Frontier Recon Watch',
    remainingTicks: 12,
    healthBonus: 2,
    transitBoost: 4,
  });

  actorCiv.diplomacyStandings[targetCiv.id] = {
    ...standing,
    envoyCooldown: effectiveCooldown,
  };

  const message = `🔭 ${intelReport}.`;
  ctx.addChronicle(message, 'info', targetCiv.capital ?? undefined);

  return {
    ok: true,
    mission,
    message,
    intelReport,
    cooldownTicks: effectiveCooldown,
    trustAfter: standing.trust,
  };
}

function tickSingleCivEnvoyCooldowns(civ: Civilization): void {
  if (!civ.diplomacyStandings) return;
  for (const st of Object.values(civ.diplomacyStandings)) {
    if (!st) continue;
    if (typeof st.envoyCooldown === 'number' && st.envoyCooldown > 0) {
      st.envoyCooldown = Math.max(0, Math.floor(st.envoyCooldown) - 1);
    }
  }
}

export function tickEnvoyCooldowns(target: Civilization | Pick<WorldContext, 'civs'>): void {
  if ('civs' in target) {
    for (const civ of target.civs) {
      tickSingleCivEnvoyCooldowns(civ);
    }
    return;
  }
  tickSingleCivEnvoyCooldowns(target);
}

// ============================================================================
// 2. TRADE SANCTIONS
// ============================================================================

export interface ActiveSanctionEffects {
  activeSanctionCount: number;
  leveragedSanctionCount: number;
  domesticIndustryMult: number;
  exportDragMult: number;
  diplomaticFrictionBonus: number;
}

export function toggleTradeSanction(
  ctx: WorldContext,
  targetCivId: number,
  actorCivId = ctx.chosenCivId
): { ok: boolean; sanctionActive: boolean; reason?: string } {
  const actorCiv = ctx.getCiv(actorCivId);
  const targetCiv = ctx.getCiv(targetCivId);
  // A sanction on a realm that has since fallen can still be lifted; only imposing one needs a living target.
  const liftingFromDead =
    Boolean(targetCiv && !targetCiv.isAlive) &&
    Boolean(actorCiv?.diplomacyStandings?.[targetCivId]?.sanctionActive);
  if (
    !actorCiv ||
    !actorCiv.isAlive ||
    !targetCiv ||
    (!targetCiv.isAlive && !liftingFromDead) ||
    targetCiv.id === actorCiv.id
  ) {
    return {
      ok: false,
      sanctionActive: false,
      reason: 'Select a living foreign realm to toggle Trade Sanctions.',
    };
  }

  if (!actorCiv.diplomacyStandings) actorCiv.diplomacyStandings = {};
  if (!targetCiv.diplomacyStandings) targetCiv.diplomacyStandings = {};

  const curAB = getStandingWith(actorCiv, targetCiv.id);
  const nextActive = !Boolean(curAB.sanctionActive);

  if (
    nextActive &&
    (actorCiv.relations[targetCiv.id] === 'war' || targetCiv.relations[actorCiv.id] === 'war')
  ) {
    return {
      ok: false,
      sanctionActive: false,
      reason: `Trade with ${targetCiv.name} is already severed by open war.`,
    };
  }

  if (nextActive) {
    adjustBilateralTrust(actorCiv, targetCiv, -10, '-Trade Sanctions Imposed');
  }

  // `sanctionActive` is one-sided: it marks the realm that IMPOSES the sanction (so only the imposer gets the
  // domestic-industry boost and export drag). Trade and trust effects read either side. Lifting clears both
  // sides, which also repairs older saves that mirrored the flag onto the target.
  const updatedAB = getStandingWith(actorCiv, targetCiv.id);
  const updatedBA = getStandingWith(targetCiv, actorCiv.id);
  actorCiv.diplomacyStandings[targetCiv.id] = {
    ...updatedAB,
    sanctionActive: nextActive,
    driverSummary: nextActive ? '-Trade Sanctions Imposed' : 'Trade Sanctions Lifted',
  };
  targetCiv.diplomacyStandings[actorCiv.id] = {
    ...updatedBA,
    sanctionActive: nextActive ? Boolean(updatedBA.sanctionActive) : false,
    driverSummary: nextActive ? `-Sanctioned by ${actorCiv.name}` : 'Trade Sanctions Lifted',
  };

  syncSanctionedTradeRoutes(ctx);

  ctx.addChronicle(
    nextActive
      ? `⚖️ ${actorCiv.name} imposed Trade Sanctions on ${targetCiv.name} (-10 Trust, +6% domestic industry, -65% bilateral route gold).`
      : `⚖️ ${actorCiv.name} lifted Trade Sanctions on ${targetCiv.name}.`,
    nextActive ? 'warn' : 'info',
    targetCiv.capital ?? actorCiv.capital ?? undefined
  );

  return { ok: true, sanctionActive: nextActive };
}

export function getActiveSanctionEffects(
  civ: Pick<Civilization, 'diplomacyStandings'> & Partial<Pick<Civilization, 'relations'>>
): ActiveSanctionEffects {
  let activeSanctionCount = 0;
  let leveragedSanctionCount = 0;
  let industrySanctionCount = 0;
  for (const [k, st] of Object.entries(civ.diplomacyStandings ?? {})) {
    if (st?.sanctionActive) {
      activeSanctionCount++;
      if (st.resourceLeverage) leveragedSanctionCount++;
      const otherId = Number(k);
      const rel = civ.relations?.[otherId] ?? 'neutral';
      if (rel !== 'war') {
        industrySanctionCount++;
      }
    }
  }

  const domesticIndustryMult = Number(clamp(1 + industrySanctionCount * 0.06, 1.0, 1.18).toFixed(3));
  const exportDragMult =
    activeSanctionCount === 0
      ? 1
      : Number(Math.max(0.78, Math.pow(0.93, activeSanctionCount)).toFixed(3));
  const diplomaticFrictionBonus = activeSanctionCount * 5;

  return {
    activeSanctionCount,
    leveragedSanctionCount,
    domesticIndustryMult,
    exportDragMult,
    diplomaticFrictionBonus,
  };
}

/**
 * Extra export-route drag suffered by a civilization targeted by another realm's
 * Trade Sanctions backed by strategic resource leverage (Coal / Oil / Refined Fuel / Fish & Game).
 */
export function getIncomingLeveragedSanctionDrag(
  ctx: Pick<WorldContext, 'civs'>,
  targetCiv: Pick<Civilization, 'id'>
): number {
  let count = 0;
  for (const other of ctx.civs) {
    if (!other.isAlive || other.id === targetCiv.id) continue;
    const st = other.diplomacyStandings?.[targetCiv.id];
    if (st?.sanctionActive && st.resourceLeverage) {
      count++;
    }
  }
  return count === 0 ? 1 : Number(Math.max(0.64, 1 - count * 0.12).toFixed(3));
}

// ============================================================================
// 3. VASSAL & SECONDARY-CITY CHARTERS
// ============================================================================

export const COLONY_CHARTER_ORDER: readonly ColonyCharterKind[] = [
  'balanced_ward',
  'breadbasket',
  'mining_colony',
  'free_port',
  'frontier_garrison',
  'scholarly_abbey',
];

export interface ColonyCharterDef {
  id: ColonyCharterKind;
  label: string;
  shortLabel: string;
  icon: string;
  summary: string;
  baseYields: {
    food: number;
    wood: number;
    stone: number;
    gold: number;
    knowledge: number;
    faith: number;
    deterrence: number;
    unitHealHp: number;
  };
}

export const COLONY_CHARTER_DEFS: Record<ColonyCharterKind, ColonyCharterDef> = {
  balanced_ward: {
    id: 'balanced_ward',
    label: 'Balanced Provincial Ward',
    shortLabel: 'Balanced Ward',
    icon: '🏛️',
    summary: 'Steady all-around provincial tribute in Food, Wood, Stone, Gold, Lore & Garrison watch.',
    baseYields: {
      food: 1.5,
      wood: 1.5,
      stone: 1.0,
      gold: 1.5,
      knowledge: 1.0,
      faith: 0,
      deterrence: 2,
      unitHealHp: 0,
    },
  },
  breadbasket: {
    id: 'breadbasket',
    label: 'Breadbasket Granary Charter',
    shortLabel: 'Breadbasket',
    icon: '🌾',
    summary: 'Focuses fertile hinterlands on surplus grain shipments (+Food/t).',
    baseYields: {
      food: 5.5,
      wood: 0.5,
      stone: 0,
      gold: 0.5,
      knowledge: 0,
      faith: 0,
      deterrence: 0,
      unitHealHp: 0,
    },
  },
  mining_colony: {
    id: 'mining_colony',
    label: 'Timber & Quarry Charter',
    shortLabel: 'Mining Colony',
    icon: '⛏️',
    summary: 'Extracts heavy construction shipments (+Wood & +Stone/t) for metropolitan expansion.',
    baseYields: {
      food: 0,
      wood: 4.0,
      stone: 4.0,
      gold: 0.5,
      knowledge: 0,
      faith: 0,
      deterrence: 0,
      unitHealHp: 0,
    },
  },
  free_port: {
    id: 'free_port',
    label: 'Free-Port Merchant Charter',
    shortLabel: 'Free Port',
    icon: '🪙',
    summary: 'Grants customs autonomy to maximize mercantile customs revenue (+Gold/t).',
    baseYields: {
      food: 0.5,
      wood: 0,
      stone: 0,
      gold: 5.5,
      knowledge: 0.5,
      faith: 0,
      deterrence: 0,
      unitHealHp: 0,
    },
  },
  frontier_garrison: {
    id: 'frontier_garrison',
    label: 'Frontier March Garrison',
    shortLabel: 'Frontier Garrison',
    icon: '🛡️',
    summary: 'Fortifies border marches (+Garrison Deterrence & heals friendly troops each tick).',
    baseYields: {
      food: 0.5,
      wood: 0,
      stone: 1.0,
      gold: 0,
      knowledge: 0,
      faith: 0,
      deterrence: 8,
      unitHealHp: 6,
    },
  },
  scholarly_abbey: {
    id: 'scholarly_abbey',
    label: 'Scholarly Abbey Charter',
    shortLabel: 'Scholarly Abbey',
    icon: '📜',
    summary: 'Endows monastic scriptoria & observatories (+Knowledge & +Faith/t for Chosen Civ).',
    baseYields: {
      food: 0,
      wood: 0,
      stone: 0,
      gold: 0,
      knowledge: 4.5,
      faith: 3.0,
      deterrence: 0,
      unitHealHp: 0,
    },
  },
};

function isValidColonyCharterKind(kind: unknown): kind is ColonyCharterKind {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(COLONY_CHARTER_DEFS, kind);
}

export function cloneColonyCharters(
  raw: Record<string, ColonyCharterKind> | undefined
): Record<string, ColonyCharterKind> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, ColonyCharterKind> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k === 'string' && k.length > 0 && isValidColonyCharterKind(v)) {
      out[k] = v;
    }
  }
  return out;
}

export function listManageableColonies(
  ctx: WorldContext,
  civ: Civilization
): ColonyCharterAssignment[] {
  const assignments: ColonyCharterAssignment[] = [];
  const validKeys = new Set<string>();

  const cap = civ.capital ?? civ.cities[0] ?? null;
  const secondaryCities = civ.cities.filter((c) => !cap || c.x !== cap.x || c.y !== cap.y);
  for (let i = 0; i < secondaryCities.length; i++) {
    const city = secondaryCities[i];
    const key = `city:${city.x},${city.y}`;
    if (validKeys.has(key)) continue;
    validKeys.add(key);
    const savedKind = civ.colonyCharters?.[key];
    const kind: ColonyCharterKind = isValidColonyCharterKind(savedKind)
      ? savedKind
      : 'balanced_ward';
    assignments.push({
      key,
      kind,
      label: `${civ.name} Town #${assignments.length + 2} (${city.x}, ${city.y})`,
    });
  }

  // Preserve charters on standing non-capital town halls even if civ.cities ordering/sync shifted
  if (civ.colonyCharters) {
    for (const existingKey of Object.keys(civ.colonyCharters)) {
      if (validKeys.has(existingKey) || !existingKey.startsWith('city:')) continue;
      const savedKind = civ.colonyCharters[existingKey];
      if (!isValidColonyCharterKind(savedKind)) continue;
      const parts = existingKey.slice(5).split(',');
      if (parts.length !== 2) continue;
      const cx = Number(parts[0]);
      const cy = Number(parts[1]);
      if (!Number.isInteger(cx) || !Number.isInteger(cy)) continue;
      if (cap && cx === cap.x && cy === cap.y) continue;
      const tile = ctx.tiles[cy]?.[cx];
      if (tile && tile.ownerCivId === civ.id && tile.structure === 'town_hall' && tile.buildProgress >= 100) {
        validKeys.add(existingKey);
        assignments.push({
          key: existingKey,
          kind: savedKind,
          label: `${civ.name} Town #${assignments.length + 2} (${cx}, ${cy})`,
        });
      }
    }
  }

  for (const other of ctx.civs) {
    if (!other.isAlive || other.id === civ.id || other.vassalOf !== civ.id) continue;
    const key = `vassal:${other.id}`;
    validKeys.add(key);
    const savedKind = civ.colonyCharters?.[key];
    const kind: ColonyCharterKind = isValidColonyCharterKind(savedKind)
      ? savedKind
      : 'balanced_ward';
    assignments.push({
      key,
      kind,
      label: `Vassal ${other.name}`,
    });
  }

  // Prune stale keys for lost secondary towns or liberated/defeated vassals
  if (civ.colonyCharters) {
    for (const existingKey of Object.keys(civ.colonyCharters)) {
      if (!validKeys.has(existingKey) || !isValidColonyCharterKind(civ.colonyCharters[existingKey])) {
        delete civ.colonyCharters[existingKey];
      }
    }
  }

  return assignments;
}

export function setColonyCharter(
  ctx: WorldContext,
  key: string,
  kind: ColonyCharterKind,
  civId = ctx.chosenCivId
): { ok: boolean; reason?: string } {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) {
    return { ok: false, reason: 'Civilization is not active.' };
  }
  if (!isValidColonyCharterKind(kind)) {
    return { ok: false, reason: 'Invalid colony charter kind.' };
  }

  const manageable = listManageableColonies(ctx, civ);
  const target = manageable.find((m) => m.key === key);
  if (!target) {
    return {
      ok: false,
      reason: `Colony or vassal "${key}" is not under ${civ.name}'s jurisdiction.`,
    };
  }

  if (!civ.colonyCharters) {
    civ.colonyCharters = {};
  }
  civ.colonyCharters[key] = kind;

  if (civ.id === ctx.chosenCivId) {
    const def = COLONY_CHARTER_DEFS[kind];
    ctx.addChronicle(
      `${def.icon} Assigned ${def.label} to ${target.label}.`,
      'info',
      civ.capital ?? undefined
    );
  }

  return { ok: true };
}

/** The manageable colonies that have an explicitly assigned charter (see `setColonyCharter`). */
export function listCharteredColonies(
  ctx: WorldContext,
  civ: Civilization
): ColonyCharterAssignment[] {
  const charters = civ.colonyCharters;
  if (!charters) return [];
  return listManageableColonies(ctx, civ).filter((col) => isValidColonyCharterKind(charters[col.key]));
}

/**
 * Garrison Deterrence the civ's chartered colonies add to World Tension (Frontier Garrison +8, Balanced Ward +2,
 * era-scaled like the other charter yields). Read by worldTension.ts.
 */
export function getColonyCharterDeterrence(ctx: WorldContext, civ: Civilization): number {
  if (!civ.isAlive) return 0;
  const eraScale = 1 + eraWeight(civ.era) * 0.35;
  let raw = 0;
  for (const col of listCharteredColonies(ctx, civ)) {
    const roleMult = col.key.startsWith('vassal:') ? 1.5 : 1.0;
    raw += COLONY_CHARTER_DEFS[col.kind].baseYields.deterrence * eraScale * roleMult;
  }
  return Math.round(raw);
}

export interface ColonyCharterTickYields {
  foodDelta: number;
  woodDelta: number;
  stoneDelta: number;
  goldDelta: number;
  knowledgeDelta: number;
  faithDelta: number;
  deterrenceBonus: number;
}

export function evaluateColonyChartersTick(
  ctx: WorldContext,
  civ: Civilization
): ColonyCharterTickYields {
  const zero: ColonyCharterTickYields = {
    foodDelta: 0,
    woodDelta: 0,
    stoneDelta: 0,
    goldDelta: 0,
    knowledgeDelta: 0,
    faithDelta: 0,
    deterrenceBonus: 0,
  };
  if (!civ.isAlive) return zero;

  // Only colonies given an explicit charter pay tribute: an unchartered town or vassal (every AI one, and the
  // player's until they pick a charter) yields nothing, so charters are a choice rather than free income.
  const colonies = listCharteredColonies(ctx, civ);
  if (colonies.length === 0) return zero;

  const eraScale = 1 + eraWeight(civ.era) * 0.35;
  const isChosen = civ.id === ctx.chosenCivId;

  let rawFood = 0;
  let rawWood = 0;
  let rawStone = 0;
  let rawGold = 0;
  let rawKnowledge = 0;
  let rawFaith = 0;
  let rawDeterrence = 0;
  let totalUnitHeal = 0;

  for (const col of colonies) {
    const def = COLONY_CHARTER_DEFS[col.kind];
    const roleMult = col.key.startsWith('vassal:') ? 1.5 : 1.0;
    const mult = eraScale * roleMult;
    rawFood += def.baseYields.food * mult;
    rawWood += def.baseYields.wood * mult;
    rawStone += def.baseYields.stone * mult;
    rawGold += def.baseYields.gold * mult;
    rawKnowledge += def.baseYields.knowledge * mult;
    if (isChosen) {
      rawFaith += def.baseYields.faith * mult;
    }
    rawDeterrence += def.baseYields.deterrence * mult;
    totalUnitHeal += def.baseYields.unitHealHp * mult;
  }

  const foodDelta = Number(rawFood.toFixed(2));
  const woodDelta = Number(rawWood.toFixed(2));
  const stoneDelta = Number(rawStone.toFixed(2));
  const goldDelta = Number(rawGold.toFixed(2));
  const knowledgeDelta = Number(rawKnowledge.toFixed(2));
  const faithDelta = isChosen ? Number(rawFaith.toFixed(2)) : 0;
  const deterrenceBonus = Math.round(rawDeterrence);

  civ.food += foodDelta;
  civ.wood += woodDelta;
  civ.stone += stoneDelta;
  civ.gold += goldDelta;
  civ.knowledge += knowledgeDelta;
  if (faithDelta > 0 && isChosen) {
    ctx.addFaith(faithDelta);
  }

  if (totalUnitHeal > 0) {
    // Garrison field hospitals reach troops on the realm's own soil, not every unit anywhere on the map
    const healAmt = Math.max(1, Math.round(totalUnitHeal));
    for (const u of ctx.units) {
      if (u.hp > 0 && u.hp < u.maxHp && u.civId === civ.id) {
        const tile = ctx.tiles[Math.floor(u.y)]?.[Math.floor(u.x)];
        if (!tile || tile.ownerCivId !== civ.id) continue;
        u.hp = Math.min(u.maxHp, u.hp + healAmt);
      }
    }
  }

  return {
    foodDelta,
    woodDelta,
    stoneDelta,
    goldDelta,
    knowledgeDelta,
    faithDelta,
    deterrenceBonus,
  };
}
