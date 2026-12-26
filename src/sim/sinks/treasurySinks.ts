/**
 * Late-Game Treasury Sinks (Phase 2 B5):
 * 1. Sovereign Monuments (`sovereign_monument` 3x3 landmark prestige/tourism/appeal aura)
 * 2. Foreign Aid & Reconstruction Grants (`relief` | `reconstruction` | `marshall_plan`)
 * 3. Bespoke District Commissions (`grand_boulevard_beautification`, `civic_cultural_endowment`,
 *    `smart_grid_modernization`, `heritage_facade_restoration`)
 *
 * Fully deterministic (`state.totalTicks` only, zero `Math.random()`), self-contained, and
 * backward-compatible with saves created before `treasurySinks` existed.
 */
import type {
  CityDistrict,
  Civilization,
  Coord,
  DistrictCommissionId,
  DistrictCommissionRecord,
  ForeignAidRecord,
  ForeignAidTier,
  RelationState,
  TreasurySinkState,
  WorldContext,
} from '../../types.ts';
import {
  SOVEREIGN_MONUMENT_GOLD_COST,
  SOVEREIGN_MONUMENT_RADIUS,
  SOVEREIGN_MONUMENT_STONE_COST,
  SOVEREIGN_MONUMENT_WOOD_COST,
  isMultiTilePrimary,
} from '../constants.ts';
import {
  ALLIANCE_TRUST_REQ,
  TRADE_PACT_TRUST_REQ,
  adjustBilateralTrust,
  getStandingWith,
} from '../diplomacy.ts';
import { setVacancy } from '../vacancy.ts';

// ---------------------------------------------------------------------------
// Constants & Definitions
// ---------------------------------------------------------------------------

export const MAX_FOREIGN_AID_HISTORY = 32;
export const MAX_AID_PRESTIGE_BONUS = 30;
export const MAX_AID_TRADE_BONUS_PCT = 25;

export const SOVEREIGN_MONUMENT_AURA = {
  goldCost: SOVEREIGN_MONUMENT_GOLD_COST,
  woodCost: SOVEREIGN_MONUMENT_WOOD_COST,
  stoneCost: SOVEREIGN_MONUMENT_STONE_COST,
  radius: SOVEREIGN_MONUMENT_RADIUS,
  minEra: 3 as const,
  landValueBonus: 34,
  tourismAppealBonusPct: 18,
  prestigePerMonument: 8,
  mayorApprovalBonus: 6,
  maxPrestigeFromMonuments: 32,
  maxApprovalFromMonuments: 12,
} as const;

export interface ForeignAidTierDef {
  tier: ForeignAidTier;
  label: string;
  shortLabel: string;
  icon: string;
  goldCost: number;
  recipientGold: number;
  recipientFood: number;
  recipientWood: number;
  recipientStone: number;
  rebuildHpRatio: number;
  rebuildProgressBoost: number;
  extinguishFires: boolean;
  trustDelta: number;
  cooldownTicks: number;
  prestigeGain: number;
  tradeBonusPct: number;
  envoyPrestigeGain: number;
  summary: string;
}

export const FOREIGN_AID_TIER_ORDER: readonly ForeignAidTier[] = [
  'relief',
  'reconstruction',
  'marshall_plan',
];

export const FOREIGN_AID_TIERS: Record<ForeignAidTier, ForeignAidTierDef> = {
  relief: {
    tier: 'relief',
    label: 'Humanitarian Relief Package',
    shortLabel: 'Relief',
    icon: '🕊️',
    goldCost: 2500,
    recipientGold: 700,
    recipientFood: 140,
    recipientWood: 60,
    recipientStone: 60,
    rebuildHpRatio: 0.15,
    rebuildProgressBoost: 12,
    extinguishFires: true,
    trustDelta: 12,
    cooldownTicks: 36,
    prestigeGain: 2,
    tradeBonusPct: 1,
    envoyPrestigeGain: 1,
    summary:
      'Emergency supplies, +12 Trust, fire relief & modest rebuilding aid. Grants +2 Diplomatic Prestige and +1% Export Trade bonus.',
  },
  reconstruction: {
    tier: 'reconstruction',
    label: 'Reconstruction Grant',
    shortLabel: 'Reconstruction',
    icon: '🏗️',
    goldCost: 10000,
    recipientGold: 3000,
    recipientFood: 350,
    recipientWood: 220,
    recipientStone: 260,
    rebuildHpRatio: 0.35,
    rebuildProgressBoost: 28,
    extinguishFires: true,
    trustDelta: 22,
    cooldownTicks: 72,
    prestigeGain: 5,
    tradeBonusPct: 3,
    envoyPrestigeGain: 2,
    summary:
      'Major capital & materials transfer, +22 Trust, restores damaged civic infrastructure. Grants +5 Prestige and +3% Export Trade bonus.',
  },
  marshall_plan: {
    tier: 'marshall_plan',
    label: 'Grand Marshall Plan',
    shortLabel: 'Marshall Plan',
    icon: '🌍',
    goldCost: 35000,
    recipientGold: 11000,
    recipientFood: 900,
    recipientWood: 600,
    recipientStone: 750,
    rebuildHpRatio: 0.7,
    rebuildProgressBoost: 55,
    extinguishFires: true,
    trustDelta: 35,
    cooldownTicks: 144,
    prestigeGain: 12,
    tradeBonusPct: 7,
    envoyPrestigeGain: 4,
    summary:
      'Transformative continental recovery pact, +35 Trust & rapid realm-wide reconstruction. Grants +12 Prestige and +7% Export Trade bonus.',
  },
};

export interface DistrictCommissionDef {
  id: DistrictCommissionId;
  label: string;
  shortLabel: string;
  icon: string;
  goldCost: number;
  permanent: boolean;
  durationTicks: number | null;
  landValueBonus: number;
  tourismBonusPct: number;
  appealBonus: number;
  loreBonusPct: number;
  happinessBonus: number;
  cultureBonus: number;
  utilityDemandReductionPct: number;
  emissionsReductionPct: number;
  blightReductionPct: number;
  historicPrestige: number;
  summary: string;
}

export const DISTRICT_COMMISSION_ORDER: readonly DistrictCommissionId[] = [
  'grand_boulevard_beautification',
  'civic_cultural_endowment',
  'smart_grid_modernization',
  'heritage_facade_restoration',
];

export const DISTRICT_COMMISSION_DEFS: Record<DistrictCommissionId, DistrictCommissionDef> = {
  grand_boulevard_beautification: {
    id: 'grand_boulevard_beautification',
    label: 'Grand Boulevard Beautification',
    shortLabel: 'Grand Boulevard',
    icon: '🌳',
    goldCost: 8500,
    permanent: true,
    durationTicks: null,
    landValueBonus: 16,
    tourismBonusPct: 25,
    appealBonus: 12,
    loreBonusPct: 0,
    happinessBonus: 3,
    cultureBonus: 4,
    utilityDemandReductionPct: 0,
    emissionsReductionPct: 0,
    blightReductionPct: 10,
    historicPrestige: 3,
    summary:
      'Permanent landscaped promenades & ornamental lighting: +16 Land Value, +25% Tourism Appeal & +12 District Appeal.',
  },
  civic_cultural_endowment: {
    id: 'civic_cultural_endowment',
    label: 'Civic Cultural Endowment',
    shortLabel: 'Cultural Endowment',
    icon: '🎭',
    goldCost: 12000,
    permanent: true,
    durationTicks: null,
    landValueBonus: 8,
    tourismBonusPct: 12,
    appealBonus: 8,
    loreBonusPct: 18,
    happinessBonus: 8,
    cultureBonus: 15,
    utilityDemandReductionPct: 0,
    emissionsReductionPct: 0,
    blightReductionPct: 0,
    historicPrestige: 6,
    summary:
      'Permanent arts & scholarship trust: +18% District Lore, +8 Happiness, +15 Culture & +40 immediate Knowledge.',
  },
  smart_grid_modernization: {
    id: 'smart_grid_modernization',
    label: 'Smart Grid Modernization',
    shortLabel: 'Smart Grid',
    icon: '⚡',
    goldCost: 16000,
    permanent: true,
    durationTicks: null,
    landValueBonus: 6,
    tourismBonusPct: 0,
    appealBonus: 4,
    loreBonusPct: 6,
    happinessBonus: 2,
    cultureBonus: 0,
    utilityDemandReductionPct: 25,
    emissionsReductionPct: 30,
    blightReductionPct: 0,
    historicPrestige: 2,
    summary:
      'Permanent automated microgrid & smart metering: -25% Power/Water demand, -30% Emissions & immediate local pollution scrub.',
  },
  heritage_facade_restoration: {
    id: 'heritage_facade_restoration',
    label: 'Heritage Facade Restoration',
    shortLabel: 'Heritage Restoration',
    icon: '🏛️',
    goldCost: 6500,
    permanent: false,
    durationTicks: 192,
    landValueBonus: 12,
    tourismBonusPct: 15,
    appealBonus: 10,
    loreBonusPct: 4,
    happinessBonus: 4,
    cultureBonus: 8,
    utilityDemandReductionPct: 0,
    emissionsReductionPct: 0,
    blightReductionPct: 50,
    historicPrestige: 10,
    summary:
      '192-tick masonry & historic renewal charter: -50% Blight risk, +12 Land Value, +10 Historic Prestige & repairs district structures.',
  },
};

const VALID_AID_TIERS = new Set<string>(FOREIGN_AID_TIER_ORDER);
const VALID_COMMISSION_IDS = new Set<string>(DISTRICT_COMMISSION_ORDER);
const VALID_RELATIONS = new Set<string>(['neutral', 'trade', 'alliance', 'war']);

// ---------------------------------------------------------------------------
// State Lifecycle & Backward-Compatible Serialization
// ---------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
}

function nonNegInt(v: unknown, fallback = 0): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.floor(v));
}

export function createDefaultTreasurySinks(): TreasurySinkState {
  return {
    foreignAidCooldowns: {},
    foreignAidHistory: [],
    totalAidGoldSent: 0,
    aidPrestigeBonus: 0,
    aidTradeBonusPct: 0,
    districtCommissions: [],
    totalCommissionGoldSpent: 0,
  };
}

export function getCivTreasurySinks(civ: Pick<Civilization, 'treasurySinks'>): TreasurySinkState {
  if (!civ.treasurySinks) return createDefaultTreasurySinks();
  return civ.treasurySinks;
}

function ensureCivTreasurySinks(civ: Civilization): TreasurySinkState {
  if (!civ.treasurySinks) {
    civ.treasurySinks = createDefaultTreasurySinks();
  }
  return civ.treasurySinks;
}

export function cloneTreasurySinks(raw: TreasurySinkState | undefined): TreasurySinkState | undefined {
  if (!raw) return undefined;
  return deserializeTreasurySinks(raw);
}

export function serializeTreasurySinks(sinks: TreasurySinkState | undefined): TreasurySinkState {
  return deserializeTreasurySinks(sinks);
}

/**
 * Backward-compatible deserializer: cleanly defaults to empty `TreasurySinkState` when
 * `raw` is `undefined`, `null`, or malformed (legacy saves before Phase 2 B5).
 */
export function deserializeTreasurySinks(raw: unknown): TreasurySinkState {
  const out = createDefaultTreasurySinks();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;

  if (obj.foreignAidCooldowns && typeof obj.foreignAidCooldowns === 'object' && !Array.isArray(obj.foreignAidCooldowns)) {
    for (const [k, v] of Object.entries(obj.foreignAidCooldowns as Record<string, unknown>)) {
      const id = Number(k);
      if (Number.isInteger(id) && id >= 0 && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out.foreignAidCooldowns[id] = Math.floor(v);
      }
    }
  }

  if (Array.isArray(obj.foreignAidHistory)) {
    const cleaned: ForeignAidRecord[] = [];
    for (const item of obj.foreignAidHistory) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (
        typeof r.targetCivId !== 'number' ||
        !Number.isInteger(r.targetCivId) ||
        r.targetCivId < 0 ||
        typeof r.tier !== 'string' ||
        !VALID_AID_TIERS.has(r.tier)
      ) {
        continue;
      }
      const relBefore = typeof r.relationBefore === 'string' && VALID_RELATIONS.has(r.relationBefore)
        ? (r.relationBefore as RelationState)
        : 'neutral';
      const relAfter = typeof r.relationAfter === 'string' && VALID_RELATIONS.has(r.relationAfter)
        ? (r.relationAfter as RelationState)
        : relBefore;
      cleaned.push({
        targetCivId: r.targetCivId,
        tier: r.tier as ForeignAidTier,
        goldSpent: nonNegInt(r.goldSpent),
        sentAtTick: nonNegInt(r.sentAtTick),
        cooldownUntilTick: nonNegInt(r.cooldownUntilTick),
        relationBefore: relBefore,
        relationAfter: relAfter,
      });
    }
    out.foreignAidHistory = cleaned.slice(-MAX_FOREIGN_AID_HISTORY);
  }

  out.totalAidGoldSent = nonNegInt(obj.totalAidGoldSent);
  out.aidPrestigeBonus = clamp(nonNegInt(obj.aidPrestigeBonus), 0, MAX_AID_PRESTIGE_BONUS);
  out.aidTradeBonusPct = clamp(nonNegInt(obj.aidTradeBonusPct), 0, MAX_AID_TRADE_BONUS_PCT);

  if (Array.isArray(obj.districtCommissions)) {
    const seen = new Set<string>();
    for (const item of obj.districtCommissions) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (
        typeof r.districtId !== 'number' ||
        !Number.isInteger(r.districtId) ||
        r.districtId < 0 ||
        typeof r.commissionId !== 'string' ||
        !VALID_COMMISSION_IDS.has(r.commissionId)
      ) {
        continue;
      }
      const key = `${r.districtId}:${r.commissionId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const def = DISTRICT_COMMISSION_DEFS[r.commissionId as DistrictCommissionId];
      const permanent = typeof r.permanent === 'boolean' ? r.permanent : def.permanent;
      const expiresAtTick =
        permanent
          ? null
          : typeof r.expiresAtTick === 'number' && Number.isFinite(r.expiresAtTick)
            ? Math.max(0, Math.floor(r.expiresAtTick))
            : nonNegInt(r.commissionedAtTick) + (def.durationTicks ?? 192);
      out.districtCommissions.push({
        districtId: r.districtId,
        commissionId: r.commissionId as DistrictCommissionId,
        goldSpent: nonNegInt(r.goldSpent, def.goldCost),
        commissionedAtTick: nonNegInt(r.commissionedAtTick),
        expiresAtTick,
        permanent,
      });
    }
  }

  out.totalCommissionGoldSpent = nonNegInt(obj.totalCommissionGoldSpent);
  return out;
}

// ---------------------------------------------------------------------------
// 1. Foreign Aid & Reconstruction Grants
// ---------------------------------------------------------------------------

export interface ForeignAidTierOption {
  tier: ForeignAidTier;
  label: string;
  shortLabel: string;
  icon: string;
  goldCost: number;
  trustDelta: number;
  cooldownTicks: number;
  prestigeGain: number;
  tradeBonusPct: number;
  summary: string;
  affordable: boolean;
  canSend: boolean;
  disabledReason: string | null;
}

export interface ForeignAidCivOption {
  targetCivId: number;
  targetName: string;
  targetColor: string;
  relation: RelationState;
  trust: number;
  cooldownRemainingTicks: number;
  cooldownUntilTick: number;
  tiers: ForeignAidTierOption[];
}

export interface ForeignAidResult {
  ok: boolean;
  reason?: string;
  record?: ForeignAidRecord;
  relationBefore?: RelationState;
  relationAfter?: RelationState;
  trustAfter?: number;
  rebuiltTiles?: number;
}

function getChosenPlayerCiv(state: Pick<WorldContext, 'civs' | 'chosenCivId' | 'getCiv'>): Civilization | undefined {
  return state.getCiv ? state.getCiv(state.chosenCivId) : state.civs.find((c) => c.id === state.chosenCivId);
}

/**
 * Lists all living non-player civilizations and their available Foreign Aid grant tiers,
 * affordability, and deterministic cooldown status.
 */
export function listForeignAidOptions(
  state: Pick<WorldContext, 'civs' | 'chosenCivId' | 'totalTicks' | 'infiniteMana' | 'getCiv'>
): ForeignAidCivOption[] {
  const player = getChosenPlayerCiv(state);
  if (!player || !player.isAlive) return [];
  const sinks = getCivTreasurySinks(player);
  const now = nonNegInt(state.totalTicks);
  const out: ForeignAidCivOption[] = [];

  for (const civ of state.civs) {
    if (!civ.isAlive || civ.id === player.id) continue;
    const relation: RelationState = player.relations[civ.id] ?? 'neutral';
    const standing = getStandingWith(player, civ.id);
    const cdUntil = nonNegInt(sinks.foreignAidCooldowns[civ.id]);
    const cdRem = Math.max(0, cdUntil - now);

    const tiers: ForeignAidTierOption[] = FOREIGN_AID_TIER_ORDER.map((tierId) => {
      const def = FOREIGN_AID_TIERS[tierId];
      const affordable = Boolean(state.infiniteMana) || player.gold >= def.goldCost;
      let disabledReason: string | null = null;
      if (relation === 'war') {
        disabledReason = 'Cannot send aid while at war';
      } else if (cdRem > 0) {
        disabledReason = `On cooldown (${cdRem} ticks remaining)`;
      } else if (!affordable) {
        disabledReason = `Need ${def.goldCost.toLocaleString()} gold (have ${Math.floor(player.gold).toLocaleString()})`;
      }
      return {
        tier: tierId,
        label: def.label,
        shortLabel: def.shortLabel,
        icon: def.icon,
        goldCost: def.goldCost,
        trustDelta: def.trustDelta,
        cooldownTicks: def.cooldownTicks,
        prestigeGain: def.prestigeGain,
        tradeBonusPct: def.tradeBonusPct,
        summary: def.summary,
        affordable,
        canSend: disabledReason === null,
        disabledReason,
      };
    });

    out.push({
      targetCivId: civ.id,
      targetName: civ.name,
      targetColor: civ.color,
      relation,
      trust: standing.trust,
      cooldownRemainingTicks: cdRem,
      cooldownUntilTick: cdUntil,
      tiers,
    });
  }

  return out;
}

/**
 * Dispatches a Foreign Aid or Reconstruction Grant from the player's treasury to a living foreign civ.
 * Deterministic via `state.totalTicks`; enforces cooldowns, gold cost, self-target & alive checks.
 */
export function sendForeignAid(
  state: Pick<
    WorldContext,
    'civs' | 'chosenCivId' | 'totalTicks' | 'infiniteMana' | 'tiles' | 'getCiv' | 'addChronicle' | 'markTileDirty'
  >,
  targetCivId: number,
  tier: ForeignAidTier
): ForeignAidResult {
  const def = FOREIGN_AID_TIERS[tier];
  if (!def) {
    return { ok: false, reason: `Unknown foreign aid tier: ${String(tier)}.` };
  }

  const player = getChosenPlayerCiv(state);
  if (!player || !player.isAlive) {
    return { ok: false, reason: 'Player realm is not active.' };
  }
  if (targetCivId === player.id) {
    return { ok: false, reason: 'Cannot send foreign aid to your own realm.' };
  }

  const target = state.getCiv ? state.getCiv(targetCivId) : state.civs.find((c) => c.id === targetCivId);
  if (!target || !target.isAlive) {
    return { ok: false, reason: 'Target civilization is no longer active.' };
  }

  const relationBefore: RelationState = player.relations[target.id] ?? 'neutral';
  if (relationBefore === 'war') {
    return { ok: false, reason: `Cannot send foreign aid to ${target.name} while at war.` };
  }

  const now = nonNegInt(state.totalTicks);
  const sinks = ensureCivTreasurySinks(player);
  const cdUntil = nonNegInt(sinks.foreignAidCooldowns[targetCivId]);
  if (cdUntil > now) {
    const rem = cdUntil - now;
    return {
      ok: false,
      reason: `Foreign aid to ${target.name} is on cooldown (${rem} ticks remaining).`,
    };
  }

  if (!state.infiniteMana && player.gold < def.goldCost) {
    return {
      ok: false,
      reason: `Insufficient treasury gold (need ${def.goldCost.toLocaleString()}, have ${Math.floor(player.gold).toLocaleString()}).`,
    };
  }

  // 1. Deduct player treasury & transfer resources to recipient
  if (!state.infiniteMana) {
    player.gold = Math.max(0, player.gold - def.goldCost);
  }
  target.gold += def.recipientGold;
  target.food += def.recipientFood;
  target.wood += def.recipientWood;
  target.stone += def.recipientStone;

  // 2. Apply deterministic rebuilding boost across recipient tiles
  let rebuiltTiles = 0;
  for (let y = 0; y < state.tiles.length; y++) {
    const row = state.tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.ownerCivId !== target.id || t.structure === 'none' || t.structure === 'ruins') continue;
      let changed = false;
      if (def.extinguishFires && t.onFire > 0) {
        t.onFire = 0;
        changed = true;
      }
      if (t.maxHp > 0 && t.hp < t.maxHp) {
        const heal = Math.max(1, Math.round(t.maxHp * def.rebuildHpRatio));
        t.hp = Math.min(t.maxHp, t.hp + heal);
        changed = true;
      }
      if (t.buildProgress < 100) {
        t.buildProgress = Math.min(100, t.buildProgress + def.rebuildProgressBoost);
        changed = true;
      }
      if (changed) {
        rebuiltTiles++;
        state.markTileDirty?.(x, y, false, 'progress');
      }
    }
  }

  // 3. Boost diplomatic trust & upgrade peaceful relation tier when thresholds are crossed
  const standingAfter = adjustBilateralTrust(
    player,
    target,
    def.trustDelta,
    `${def.label} delivered by ${player.name}`
  );

  let relationAfter: RelationState = relationBefore;
  if (relationBefore === 'neutral' && standingAfter.trust >= TRADE_PACT_TRUST_REQ) {
    relationAfter = 'trade';
  }
  if (
    (relationBefore === 'trade' || (relationBefore === 'neutral' && tier === 'marshall_plan')) &&
    standingAfter.trust >= ALLIANCE_TRUST_REQ
  ) {
    relationAfter = 'alliance';
  }
  if (relationAfter !== relationBefore) {
    player.relations[target.id] = relationAfter;
    target.relations[player.id] = relationAfter;
    // Refresh standing tier after relation upgrade
    adjustBilateralTrust(player, target, 0, `${def.label} forged ${relationAfter}`);
  }

  // 4. Update sink state & soft prestige/trade bonuses
  const nextCooldownUntil = now + def.cooldownTicks;
  sinks.foreignAidCooldowns[target.id] = nextCooldownUntil;
  sinks.totalAidGoldSent += def.goldCost;
  sinks.aidPrestigeBonus = clamp(sinks.aidPrestigeBonus + def.prestigeGain, 0, MAX_AID_PRESTIGE_BONUS);
  sinks.aidTradeBonusPct = clamp(sinks.aidTradeBonusPct + def.tradeBonusPct, 0, MAX_AID_TRADE_BONUS_PCT);
  player.envoyPrestigeCount = nonNegInt(player.envoyPrestigeCount) + def.envoyPrestigeGain;

  const record: ForeignAidRecord = {
    targetCivId: target.id,
    tier,
    goldSpent: def.goldCost,
    sentAtTick: now,
    cooldownUntilTick: nextCooldownUntil,
    relationBefore,
    relationAfter,
  };
  sinks.foreignAidHistory.push(record);
  if (sinks.foreignAidHistory.length > MAX_FOREIGN_AID_HISTORY) {
    sinks.foreignAidHistory.splice(0, sinks.foreignAidHistory.length - MAX_FOREIGN_AID_HISTORY);
  }

  // 5. Log Chronicle entry
  const relNote =
    relationAfter !== relationBefore
      ? ` Relations upgraded to ${relationAfter.toUpperCase()}!`
      : ` Trust is now ${standingAfter.trust}/100.`;
  state.addChronicle(
    `${def.icon} ${player.name} dispatched a ${def.label} (${def.goldCost.toLocaleString()}🪙) to ${target.name}.${relNote}`,
    'good',
    target.capital ?? undefined
  );

  return {
    ok: true,
    record,
    relationBefore,
    relationAfter,
    trustAfter: standingAfter.trust,
    rebuiltTiles,
  };
}

// ---------------------------------------------------------------------------
// 2. Bespoke District Commissions
// ---------------------------------------------------------------------------

export interface DistrictCommissionOption {
  commissionId: DistrictCommissionId;
  label: string;
  shortLabel: string;
  icon: string;
  goldCost: number;
  permanent: boolean;
  durationTicks: number | null;
  status: 'available' | 'active' | 'completed';
  remainingTicks: number;
  affordable: boolean;
  canCommission: boolean;
  disabledReason: string | null;
  summary: string;
}

export interface DistrictCommissionResult {
  ok: boolean;
  reason?: string;
  record?: DistrictCommissionRecord;
  affectedTiles?: number;
}

function findPlayerDistrict(
  state: Pick<WorldContext, 'districts' | 'chosenCivId'>,
  districtId: number
): CityDistrict | undefined {
  return state.districts.find((d) => d.id === districtId && d.civId === state.chosenCivId);
}

function findCommissionRecord(
  sinks: TreasurySinkState,
  districtId: number,
  commissionId: DistrictCommissionId
): DistrictCommissionRecord | undefined {
  return sinks.districtCommissions.find(
    (c) => c.districtId === districtId && c.commissionId === commissionId
  );
}

function isCommissionCurrentlyActive(rec: DistrictCommissionRecord, now: number): boolean {
  return rec.permanent || (rec.expiresAtTick !== null && rec.expiresAtTick > now);
}

/**
 * Lists all 4 bespoke district commissions for a given player-owned district, including
 * active/completed state, remaining duration, and affordability.
 */
export function listDistrictCommissions(
  state: Pick<WorldContext, 'civs' | 'chosenCivId' | 'districts' | 'totalTicks' | 'infiniteMana' | 'getCiv'>,
  districtId: number
): DistrictCommissionOption[] {
  const player = getChosenPlayerCiv(state);
  if (!player || !player.isAlive) return [];
  const district = findPlayerDistrict(state, districtId);
  if (!district) return [];

  const sinks = getCivTreasurySinks(player);
  const now = nonNegInt(state.totalTicks);

  return DISTRICT_COMMISSION_ORDER.map((commissionId) => {
    const def = DISTRICT_COMMISSION_DEFS[commissionId];
    const existing = findCommissionRecord(sinks, district.id, commissionId);
    let status: 'available' | 'active' | 'completed' = 'available';
    let remainingTicks = 0;

    if (existing) {
      if (existing.permanent) {
        status = 'completed';
      } else if (existing.expiresAtTick !== null && existing.expiresAtTick > now) {
        status = 'active';
        remainingTicks = existing.expiresAtTick - now;
      }
    }

    const affordable = Boolean(state.infiniteMana) || player.gold >= def.goldCost;
    let disabledReason: string | null = null;
    if (status === 'completed') {
      disabledReason = 'Already completed in this district';
    } else if (status === 'active') {
      disabledReason = `Active (${remainingTicks} ticks remaining)`;
    } else if (!affordable) {
      disabledReason = `Need ${def.goldCost.toLocaleString()} gold (have ${Math.floor(player.gold).toLocaleString()})`;
    }

    return {
      commissionId,
      label: def.label,
      shortLabel: def.shortLabel,
      icon: def.icon,
      goldCost: def.goldCost,
      permanent: def.permanent,
      durationTicks: def.durationTicks,
      status,
      remainingTicks,
      affordable,
      canCommission: disabledReason === null,
      disabledReason,
      summary: def.summary,
    };
  });
}

/**
 * Commissions a bespoke high-cost architectural/civic upgrade scoped to a player district.
 * Deterministic via `state.totalTicks`; enforces ownership, duplicate/cooldown, and treasury checks.
 */
export function commissionDistrictUpgrade(
  state: Pick<
    WorldContext,
    'civs' | 'chosenCivId' | 'districts' | 'totalTicks' | 'infiniteMana' | 'tiles' | 'getCiv' | 'addChronicle' | 'markTileDirty'
  >,
  districtId: number,
  commissionId: DistrictCommissionId
): DistrictCommissionResult {
  const def = DISTRICT_COMMISSION_DEFS[commissionId];
  if (!def) {
    return { ok: false, reason: `Unknown district commission: ${String(commissionId)}.` };
  }

  const player = getChosenPlayerCiv(state);
  if (!player || !player.isAlive) {
    return { ok: false, reason: 'Player realm is not active.' };
  }

  const district = findPlayerDistrict(state, districtId);
  if (!district) {
    return { ok: false, reason: 'District not found or not owned by your realm.' };
  }

  const now = nonNegInt(state.totalTicks);
  const sinks = ensureCivTreasurySinks(player);
  const existing = findCommissionRecord(sinks, district.id, commissionId);
  if (existing && isCommissionCurrentlyActive(existing, now)) {
    if (existing.permanent) {
      return {
        ok: false,
        reason: `${def.label} is already completed in ${district.name}.`,
      };
    }
    const rem = Math.max(1, (existing.expiresAtTick ?? now) - now);
    return {
      ok: false,
      reason: `${def.label} is already active in ${district.name} (${rem} ticks remaining).`,
    };
  }

  if (!state.infiniteMana && player.gold < def.goldCost) {
    return {
      ok: false,
      reason: `Insufficient treasury gold (need ${def.goldCost.toLocaleString()}, have ${Math.floor(player.gold).toLocaleString()}).`,
    };
  }

  // 1. Deduct treasury gold
  if (!state.infiniteMana) {
    player.gold = Math.max(0, player.gold - def.goldCost);
  }

  // 2. Record commission (replace any expired timed record for the same (districtId, commissionId))
  const record: DistrictCommissionRecord = {
    districtId: district.id,
    commissionId,
    goldSpent: def.goldCost,
    commissionedAtTick: now,
    expiresAtTick: def.permanent ? null : now + (def.durationTicks ?? 192),
    permanent: def.permanent,
  };
  const existingIdx = sinks.districtCommissions.findIndex(
    (c) => c.districtId === district.id && c.commissionId === commissionId
  );
  if (existingIdx >= 0) {
    sinks.districtCommissions[existingIdx] = record;
  } else {
    sinks.districtCommissions.push(record);
  }
  sinks.totalCommissionGoldSpent += def.goldCost;

  // 3. Apply immediate tangible district & tile effects
  if (commissionId === 'civic_cultural_endowment') {
    player.knowledge += 40;
  }
  if (commissionId === 'heritage_facade_restoration' && record.expiresAtTick !== null) {
    district.renewalUntilTick = Math.max(nonNegInt(district.renewalUntilTick), record.expiresAtTick);
  }

  let affectedTiles = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = 0; y < state.tiles.length; y++) {
    const row = state.tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.districtId !== district.id || t.ownerCivId !== player.id) continue;
      affectedTiles++;
      sumX += x;
      sumY += y;

      if (def.landValueBonus > 0) {
        t.landValue = clamp((t.landValue ?? 0) + Math.round(def.landValueBonus * 0.5), 0, 100);
      }
      if (commissionId === 'smart_grid_modernization' && (t.pollution ?? 0) > 0) {
        t.pollution = Math.max(0, Math.round((t.pollution ?? 0) * 0.7));
      }
      if (commissionId === 'heritage_facade_restoration') {
        if (t.maxHp > 0 && t.hp < t.maxHp) {
          t.hp = t.maxHp;
        }
        if ((t.blightLevel ?? 0) > 0) {
          t.blightLevel = 0;
        }
        if (t.vacantSince !== undefined) {
          setVacancy(state as WorldContext, t, undefined);
        }
      }
      state.markTileDirty?.(x, y, false, 'progress');
    }
  }

  const focusTile: Coord | undefined =
    affectedTiles > 0
      ? { x: Math.round(sumX / affectedTiles), y: Math.round(sumY / affectedTiles) }
      : player.capital ?? undefined;

  state.addChronicle(
    `${def.icon} ${district.name} commissioned ${def.label} (${def.goldCost.toLocaleString()}🪙).`,
    'good',
    focusTile
  );

  return {
    ok: true,
    record,
    affectedTiles,
  };
}

// ---------------------------------------------------------------------------
// 3. Aggregate Modifiers & Sovereign Monument Aura Query (for citySystems / UI)
// ---------------------------------------------------------------------------

export interface DistrictCommissionBonuses {
  landValueBonus: number;
  tourismBonusPct: number;
  appealBonus: number;
  loreBonusPct: number;
  happinessBonus: number;
  cultureBonus: number;
  utilityDemandReductionPct: number;
  emissionsReductionPct: number;
  blightReductionPct: number;
  historicPrestige: number;
  activeCommissionIds: DistrictCommissionId[];
}

export interface TreasurySinkBonuses {
  monumentCount: number;
  monumentPrestige: number;
  monumentTourismBonusPct: number;
  monumentApprovalBonus: number;
  aidPrestigeBonus: number;
  aidTradeBonusPct: number;
  totalPrestigeBonus: number;
  totalGoldInvested: number;
  districtBonuses: Map<number, DistrictCommissionBonuses>;
}

/** Counts completed Sovereign Monuments owned by `civId`. */
export function countCompletedSovereignMonuments(
  state: Pick<WorldContext, 'tiles'>,
  civId: number
): number {
  let count = 0;
  for (let y = 0; y < state.tiles.length; y++) {
    const row = state.tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (
        t.ownerCivId === civId &&
        t.structure === 'sovereign_monument' &&
        (t.buildProgress ?? 100) >= 100 &&
        isMultiTilePrimary(t)
      ) {
        count++;
      }
    }
  }
  return count;
}

/**
 * Computes active city-wide and per-district bonuses from Sovereign Monuments, Foreign Aid,
 * and Bespoke District Commissions for `civId`. Pure read; safe for old saves.
 */
export function computeTreasurySinkBonuses(
  state: Pick<WorldContext, 'civs' | 'tiles' | 'totalTicks' | 'getCiv'>,
  civId: number
): TreasurySinkBonuses {
  const civ = state.getCiv ? state.getCiv(civId) : state.civs.find((c) => c.id === civId);
  const now = nonNegInt(state.totalTicks);
  const monumentCount = countCompletedSovereignMonuments(state, civId);
  const monumentPrestige = Math.min(
    SOVEREIGN_MONUMENT_AURA.maxPrestigeFromMonuments,
    monumentCount * SOVEREIGN_MONUMENT_AURA.prestigePerMonument
  );
  const monumentTourismBonusPct = Math.min(
    60,
    monumentCount * SOVEREIGN_MONUMENT_AURA.tourismAppealBonusPct
  );
  const monumentApprovalBonus = Math.min(
    SOVEREIGN_MONUMENT_AURA.maxApprovalFromMonuments,
    monumentCount * SOVEREIGN_MONUMENT_AURA.mayorApprovalBonus
  );

  const sinks = civ ? getCivTreasurySinks(civ) : createDefaultTreasurySinks();
  const districtBonuses = new Map<number, DistrictCommissionBonuses>();

  for (const rec of sinks.districtCommissions) {
    if (!isCommissionCurrentlyActive(rec, now)) continue;
    const def = DISTRICT_COMMISSION_DEFS[rec.commissionId];
    if (!def) continue;
    let entry = districtBonuses.get(rec.districtId);
    if (!entry) {
      entry = {
        landValueBonus: 0,
        tourismBonusPct: 0,
        appealBonus: 0,
        loreBonusPct: 0,
        happinessBonus: 0,
        cultureBonus: 0,
        utilityDemandReductionPct: 0,
        emissionsReductionPct: 0,
        blightReductionPct: 0,
        historicPrestige: 0,
        activeCommissionIds: [],
      };
      districtBonuses.set(rec.districtId, entry);
    }
    entry.landValueBonus += def.landValueBonus;
    entry.tourismBonusPct += def.tourismBonusPct;
    entry.appealBonus += def.appealBonus;
    entry.loreBonusPct += def.loreBonusPct;
    entry.happinessBonus += def.happinessBonus;
    entry.cultureBonus += def.cultureBonus;
    entry.utilityDemandReductionPct = Math.min(50, entry.utilityDemandReductionPct + def.utilityDemandReductionPct);
    entry.emissionsReductionPct = Math.min(60, entry.emissionsReductionPct + def.emissionsReductionPct);
    entry.blightReductionPct = Math.min(80, entry.blightReductionPct + def.blightReductionPct);
    entry.historicPrestige += def.historicPrestige;
    entry.activeCommissionIds.push(rec.commissionId);
  }

  return {
    monumentCount,
    monumentPrestige,
    monumentTourismBonusPct,
    monumentApprovalBonus,
    aidPrestigeBonus: sinks.aidPrestigeBonus,
    aidTradeBonusPct: sinks.aidTradeBonusPct,
    totalPrestigeBonus: monumentPrestige + sinks.aidPrestigeBonus,
    totalGoldInvested:
      sinks.totalAidGoldSent +
      sinks.totalCommissionGoldSpent +
      monumentCount * SOVEREIGN_MONUMENT_GOLD_COST,
    districtBonuses,
  };
}
