import { isMegaWonder, eraWeight } from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { getActiveSanctionEffects, getColonyCharterDeterrence } from './envoysAndCharters.ts';
import { findEdgeSpawnForInvasion, getActiveInvasion, triggerInvasionEvent } from './warfare.ts';
import {
  EraId,
  InvasionEvent,
  InvasionKind,
  MAP_SIZE,
  ScoutWarningAlert,
  WarfarePacingMode,
  WorldContext,
  WorldTensionReport,
  WorldTensionTier,
} from '../types.ts';

export interface WarfarePacingDef {
  id: WarfarePacingMode;
  label: string;
  shortLabel: string;
  icon: string;
  allowAutoSpawn: boolean;
  baseTensionOffset: number;
  bonusSpoilsFaith: number;
  bonusSpoilsGold: number;
  summary: string;
}

export const WARFARE_PACING_ORDER: readonly WarfarePacingMode[] = [
  'peaceful_builder',
  'dynamic_tension',
  'mythic_trials',
];

export const WARFARE_PACING_DEFS: Record<WarfarePacingMode, WarfarePacingDef> = {
  peaceful_builder: {
    id: 'peaceful_builder',
    label: '🕊️ Peaceful City-Builder',
    shortLabel: 'Peaceful Builder',
    icon: '🕊️',
    allowAutoSpawn: false,
    baseTensionOffset: -15,
    bonusSpoilsFaith: 0,
    bonusSpoilsGold: 0,
    summary:
      'Disables random background raider, warband, and titan auto-invasions so you can focus on transit, architecture, and economics. Manual trials and explicit wars still work.',
  },
  dynamic_tension: {
    id: 'dynamic_tension',
    label: '⚖️ Dynamic World Tension',
    shortLabel: 'Dynamic Tension',
    icon: '⚖️',
    allowAutoSpawn: true,
    baseTensionOffset: 0,
    bonusSpoilsFaith: 0,
    bonusSpoilsGold: 0,
    summary:
      'Invasions scale organically with World Tension (0–100) and give a 2-tick Scout Warning Alert before raiders arrive on the map edge.',
  },
  mythic_trials: {
    id: 'mythic_trials',
    label: '🔥 Mythic Conquest & Trials',
    shortLabel: 'Mythic Trials',
    icon: '🔥',
    allowAutoSpawn: true,
    baseTensionOffset: 25,
    bonusSpoilsFaith: 35,
    bonusSpoilsGold: 60,
    summary:
      '+25 base World Tension, more frequent high-stakes raids in Era 2+, and +35⚡ Faith & +60🪙 War Spoils bonus when defeating invasions and raid leaders!',
  },
};

export const WORLD_TENSION_TIER_DEFS: Record<
  WorldTensionTier,
  { label: string; icon: string; color: string }
> = {
  serene: { label: 'Serene', icon: '🕊️', color: '#34d399' },
  border_friction: { label: 'Border Friction', icon: '⚠️', color: '#fbbf24' },
  armed_standoff: { label: 'Armed Standoff', icon: '⚔️', color: '#f97316' },
  flashpoint: { label: 'Flashpoint', icon: '🔥', color: '#ef4444' },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function scoreToWorldTensionTier(score: number): WorldTensionTier {
  if (score < 25) return 'serene';
  if (score < 50) return 'border_friction';
  if (score < 75) return 'armed_standoff';
  return 'flashpoint';
}

export function evaluateWorldTension(ctx: WorldContext): WorldTensionReport {
  const pacingMode: WarfarePacingMode = ctx.warfarePacingMode ?? 'dynamic_tension';
  const chosen = ctx.getCiv(ctx.chosenCivId) ?? ctx.civs.find((c) => c.isAlive) ?? ctx.civs[0];
  if (!chosen) {
    return {
      score: 0,
      tier: 'serene',
      pacingMode,
      unprotectedWealthFactor: 0,
      diplomaticFrictionFactor: 0,
      garrisonDeterrence: 0,
      driverSummary: 'No active realm',
    };
  }

  let watchtowers = 0;
  let barracks = 0;
  let citadels = 0;
  let seaForts = 0;
  let walls = 0;
  let wonders = 0;
  let megaWonders = 0;
  let ports = 0;
  let treasuryHubs = 0;

  const mapH = ctx.tiles.length;
  for (let y = 0; y < mapH; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    const mapW = row.length;
    for (let x = 0; x < mapW; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== chosen.id || t.buildProgress < 100) continue;
      const isPrimary =
        !t.multiTileOrigin || (t.multiTileOrigin.x === x && t.multiTileOrigin.y === y);

      switch (t.structure) {
        case 'watchtower':
          watchtowers++;
          break;
        case 'barracks':
          barracks++;
          break;
        case 'citadel':
          citadels++;
          break;
        case 'sea_fort':
          seaForts++;
          break;
        case 'wall':
        case 'gate':
          if (!t.breached) walls++;
          break;
        case 'wonder':
          if (isPrimary) wonders++;
          break;
        case 'dock':
        case 'cargo_seaport':
        case 'ferry_terminal':
        case 'ferry_transit_hub':
          if (isPrimary) ports++;
          break;
        case 'bank':
        case 'emporium':
        case 'stock_exchange':
          if (isPrimary) treasuryHubs++;
          break;
        default:
          if (isPrimary && isMegaWonder(t.structure)) {
            megaWonders++;
          }
          break;
      }
    }
  }

  let unitDeterrenceRaw = 0;
  let combatUnitCount = 0;
  let warshipCount = 0;
  for (const u of ctx.units) {
    if (u.hp <= 0 || u.civId !== chosen.id) continue;
    switch (u.role) {
      case 'avatar':
        unitDeterrenceRaw += 10;
        combatUnitCount++;
        break;
      case 'paladin':
      case 'siege':
      case 'mage':
        unitDeterrenceRaw += 5;
        combatUnitCount++;
        break;
      case 'warship':
        unitDeterrenceRaw += 5;
        combatUnitCount++;
        warshipCount++;
        break;
      case 'soldier':
      case 'archer':
      case 'ranger':
      case 'cavalry':
        unitDeterrenceRaw += 3.5;
        combatUnitCount++;
        break;
      case 'sapper':
      case 'airship':
        unitDeterrenceRaw += 2;
        combatUnitCount++;
        break;
      default:
        break;
    }
  }

  const structureDeterrence =
    citadels * 10 +
    seaForts * 8 +
    watchtowers * 6 +
    barracks * 5 +
    Math.min(14, Math.round(walls * 0.75)) +
    getColonyCharterDeterrence(ctx, chosen); // Frontier Garrison / Balanced Ward charters
  const garrisonDeterrence = clamp(
    Math.round(structureDeterrence + unitDeterrenceRaw),
    0,
    50
  );

  // Unprotected wealth factor (0..45)
  const goldExposure =
    chosen.gold >= 250 ? Math.min(24, 10 + Math.floor((chosen.gold - 250) / 45)) : 0;
  const hasWonder = Boolean(chosen.wonderBuilt) || wonders > 0;
  const wonderExposure = (hasWonder ? 14 : 0) + Math.min(14, megaWonders * 8);
  const eraProsperityExposure =
    chosen.era >= 2 ? (eraWeight(chosen.era) - 2) * 6 + Math.min(6, treasuryHubs * 2) : 0;
  const unguardedCoastExposure =
    (chosen.era >= 2 || chosen.gold >= 250 || hasWonder) &&
    ports > 0 &&
    seaForts === 0 &&
    warshipCount === 0
      ? Math.min(8, ports * 4)
      : 0;
  const grossWealth =
    goldExposure + wonderExposure + eraProsperityExposure + unguardedCoastExposure;
  const shieldedWealth =
    garrisonDeterrence > 6 ? Math.floor((garrisonDeterrence - 6) * 0.45) : 0;
  const unprotectedWealthFactor = clamp(grossWealth - shieldedWealth, 0, 45);

  // Diplomatic friction factor (0..40)
  let warCount = 0;
  let embargoCount = 0;
  let lowTrustCount = 0;
  let lowTrustPenalty = 0;
  for (const other of ctx.civs) {
    if (!other.isAlive || other.id === chosen.id) continue;
    if (
      chosen.relations?.[other.id] === 'war' ||
      other.relations?.[chosen.id] === 'war'
    ) {
      warCount++;
    }
    const st = chosen.diplomacyStandings?.[other.id];
    if (st?.embargoActive) {
      embargoCount++;
    }
    if (st && st.trust < 35) {
      lowTrustCount++;
      lowTrustPenalty += 6 + Math.floor((35 - st.trust) / 7);
    }
  }
  const conquestPenalty = chosen.doctrine === 'conquest' ? 10 : 0;
  const sanctionPenalty = getActiveSanctionEffects(chosen).diplomaticFrictionBonus;
  const diplomaticFrictionFactor = clamp(
    warCount * 18 + embargoCount * 8 + lowTrustPenalty + conquestPenalty + sanctionPenalty,
    0,
    40
  );

  const baseByEra = 4 + eraWeight(chosen.era) * 4;
  const modeOffset = WARFARE_PACING_DEFS[pacingMode].baseTensionOffset;
  let score = clamp(
    Math.round(
      baseByEra +
        unprotectedWealthFactor +
        diplomaticFrictionFactor -
        garrisonDeterrence +
        modeOffset
    ),
    0,
    100
  );

  if (pacingMode === 'peaceful_builder' && warCount === 0) {
    score = Math.min(score, 20);
  }

  const tier = scoreToWorldTensionTier(score);

  // Build concise, transparent driver summary
  const upwardParts: string[] = [];
  if (unprotectedWealthFactor > 0) {
    const wealthTags: string[] = [];
    if (goldExposure > 0) wealthTags.push('high treasury');
    if (hasWonder || megaWonders > 0) wealthTags.push('Wonders');
    if (unguardedCoastExposure > 0) wealthTags.push('unguarded coast');
    else if (eraProsperityExposure > 0) wealthTags.push(`Age ${chosen.era} prosperity`);
    const label =
      wealthTags.length > 0
        ? wealthTags[0].charAt(0).toUpperCase() +
          wealthTags[0].slice(1) +
          (wealthTags.length > 1 ? ` & ${wealthTags.slice(1).join(', ')}` : '')
        : 'Unprotected wealth';
    upwardParts.push(`${label} (+${unprotectedWealthFactor})`);
  }
  if (diplomaticFrictionFactor > 0) {
    const diploTags: string[] = [];
    if (warCount > 0) diploTags.push(`${warCount} war(s)`);
    if (embargoCount > 0) diploTags.push('embargo');
    if (conquestPenalty > 0) diploTags.push('Conquest doctrine');
    if (lowTrustCount > 0) diploTags.push('low rival trust');
    upwardParts.push(`${diploTags.join(' & ') || 'Border friction'} (+${diplomaticFrictionFactor})`);
  }
  if (pacingMode === 'mythic_trials') {
    upwardParts.push('Mythic Trials (+25)');
  }

  const defenseTags: string[] = [];
  if (citadels > 0) defenseTags.push(`${citadels} Citadel${citadels > 1 ? 's' : ''}`);
  if (watchtowers > 0) defenseTags.push(`${watchtowers} Watchtower${watchtowers > 1 ? 's' : ''}`);
  if (seaForts > 0) defenseTags.push(`${seaForts} Sea Fort${seaForts > 1 ? 's' : ''}`);
  if (barracks > 0 && defenseTags.length < 2) defenseTags.push(`${barracks} Barracks`);
  if (combatUnitCount > 0) defenseTags.push(`${combatUnitCount} garrison unit${combatUnitCount > 1 ? 's' : ''}`);
  if (walls > 0 && defenseTags.length < 2) defenseTags.push(`${walls} wall tile${walls > 1 ? 's' : ''}`);

  let driverSummary: string;
  if (pacingMode === 'peaceful_builder' && warCount === 0) {
    driverSummary =
      garrisonDeterrence > 0
        ? `Peaceful Builder cap (≤20) · ${defenseTags.slice(0, 2).join(' & ')} (-${garrisonDeterrence})`
        : 'Peaceful Builder mode active — random auto-raids suppressed (≤20)';
  } else if (upwardParts.length > 0 && garrisonDeterrence > 0) {
    driverSummary = `${upwardParts.join(', ')} vs ${defenseTags.slice(0, 2).join(' & ') || 'garrison'} (-${garrisonDeterrence})`;
  } else if (upwardParts.length > 0) {
    driverSummary = `${upwardParts.join(', ')} — no garrison deterrence (0)`;
  } else if (garrisonDeterrence > 0) {
    driverSummary = `Calm borders (Age base +${baseByEra}) vs ${defenseTags.slice(0, 2).join(' & ') || 'garrison'} (-${garrisonDeterrence})`;
  } else {
    driverSummary = `Serene frontiers (Age base +${baseByEra})`;
  }

  return {
    score,
    tier,
    pacingMode,
    unprotectedWealthFactor,
    diplomaticFrictionFactor,
    garrisonDeterrence,
    driverSummary,
  };
}

/** No tension-triggered scouting before this many world ticks (the old first auto-raid was tick 54). */
export const TENSION_RAID_GRACE_TICKS: Record<WarfarePacingMode, number> = {
  peaceful_builder: 0,
  dynamic_tension: 54,
  mythic_trials: 24,
};

/** Ticks of quiet counted from the moment the previous invasion ended. Higher tension shortens it. */
export function invasionCooldownTicks(mode: WarfarePacingMode, tier: WorldTensionTier): number {
  const base = tier === 'flashpoint' ? 36 : tier === 'armed_standoff' ? 48 : 60;
  return mode === 'mythic_trials' ? Math.round(base * 0.6) : base;
}

function estimateRaidStrength(kind: InvasionKind, era: EraId): number {
  const eraScale = 1 + (eraWeight(era) - 1) * 0.25;
  const base = kind === 'titan_siege' ? 915 : kind === 'raider_fleet' ? 670 : 560;
  return Math.round(base * eraScale);
}

export function stepScoutAndTensionTick(
  ctx: WorldContext,
  justRepelledInvasion = false,
  precomputedTension?: WorldTensionReport
): InvasionEvent | null {
  const tension = precomputedTension ?? evaluateWorldTension(ctx);
  ctx.worldTension = tension;

  const mode: WarfarePacingMode = ctx.warfarePacingMode ?? 'dynamic_tension';
  const chosen = ctx.getCiv(ctx.chosenCivId) ?? ctx.civs.find((c) => c.isAlive);
  if (!chosen || !chosen.isAlive) {
    ctx.pendingScoutAlert = null;
    return null;
  }

  // 1. Handle Peaceful Builder mode (or raids switched off in Crisis settings) immediately
  const raidsOn = isCrisisEnabled(ctx, 'raids');
  if (mode === 'peaceful_builder' || !raidsOn) {
    if (ctx.pendingScoutAlert) {
      ctx.pendingScoutAlert = null;
      ctx.lastScoutResolvedTick = ctx.totalTicks;
      ctx.addChronicle(
        raidsOn
          ? '🕊️ Peaceful City-Builder: the scouted raiders stood down.'
          : '🕊️ Raids are switched off: the scouted raiders stood down.',
        'good',
        chosen.capital ?? undefined
      );
    }
    return null;
  }

  // 2. Step existing Scout Warning countdown
  if (ctx.pendingScoutAlert) {
    const alert = ctx.pendingScoutAlert;
    alert.ticksUntilArrival = Math.max(0, alert.ticksUntilArrival - 1);
    if (alert.ticksUntilArrival <= 0) {
      // Defer arrival if another invasion (e.g. a manual trial) is currently active so two raids never stack.
      if (getActiveInvasion(ctx) !== null) {
        alert.ticksUntilArrival = 1;
        return null;
      }
      ctx.pendingScoutAlert = null;
      ctx.lastScoutResolvedTick = ctx.totalTicks;
      // Tension was evaluated at the top of this tick; reuse it instead of rescanning the map.
      if (tension.score < 25) {
        ctx.addChronicle(
          '🛡️ Deterred by your bolstered defenses, the raiders withdrew!',
          'good',
          chosen.capital ?? undefined
        );
        return null;
      }
      return triggerInvasionEvent(ctx, alert.kind, alert.direction);
    }
    return null;
  }

  // 3. Do not start a new scout warning while an invasion is active or on the exact tick one ended
  if (justRepelledInvasion || getActiveInvasion(ctx) !== null) {
    return null;
  }

  const lastResolved = ctx.lastScoutResolvedTick;
  const cooldownTicks = mode === 'mythic_trials' ? 5 : 8;
  if (lastResolved !== undefined && ctx.totalTicks - lastResolved < cooldownTicks) {
    return null;
  }
  // Post-invasion quiet period, counted from when the last invasion ended.
  const lastEnded = ctx.lastInvasionEndTick;
  if (
    lastEnded !== undefined &&
    ctx.totalTicks - lastEnded < invasionCooldownTicks(mode, tension.tier)
  ) {
    return null;
  }

  const highTensionTrigger =
    (tension.tier === 'armed_standoff' || tension.tier === 'flashpoint') &&
    ctx.totalTicks >= TENSION_RAID_GRACE_TICKS[mode];
  const mythicPeriodicTrigger =
    mode === 'mythic_trials' &&
    chosen.era >= 2 &&
    ctx.totalTicks > 0 &&
    ctx.totalTicks % 18 === 0 &&
    tension.score >= 25;
  // Pace-clock year (12 ticks each), not the slow calendar: periodic raids start after 60 ticks, as always.
  const dynamicPeriodicTrigger =
    ctx.paceYear >= 6 &&
    ctx.totalTicks > 0 &&
    ctx.totalTicks % 54 === 0 &&
    tension.score >= 25;

  if (!highTensionTrigger && !mythicPeriodicTrigger && !dynamicPeriodicTrigger) {
    return null;
  }

  // Pick a fitting invasion kind and verified edge direction
  const target = chosen.capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
  const era = chosen.era as EraId;
  const candidateKinds: InvasionKind[] = ['warband', 'raider_fleet'];
  if (era >= 2 && (mode === 'mythic_trials' || tension.tier === 'flashpoint' || ctx.paceYear >= 8)) {
    candidateKinds.push('titan_siege');
    if (mode === 'mythic_trials') {
      candidateKinds.push('titan_siege');
    }
  }

  let selectedKind: InvasionKind =
    candidateKinds[Math.floor(ctx.rng() * candidateKinds.length)];
  let spawn = findEdgeSpawnForInvasion(ctx, target, selectedKind === 'raider_fleet');
  if (!spawn && selectedKind === 'raider_fleet') {
    selectedKind = mode === 'mythic_trials' && era >= 2 ? 'titan_siege' : 'warband';
    spawn = findEdgeSpawnForInvasion(ctx, target, false);
  } else if (!spawn) {
    selectedKind = 'raider_fleet';
    spawn = findEdgeSpawnForInvasion(ctx, target, true);
  }
  if (!spawn) return null;

  const alert: ScoutWarningAlert = {
    id: `scout_${ctx.totalTicks}_${ctx.nextId()}`,
    kind: selectedKind,
    direction: spawn.direction,
    ticksUntilArrival: 2,
    estimatedStrength: estimateRaidStrength(selectedKind, era),
  };
  ctx.pendingScoutAlert = alert;

  ctx.addChronicle(
    `🔭 SCOUT SIGHTING: ${alert.kind} spotted massing to the ${alert.direction} (arriving in 2 ticks)!`,
    'urgent',
    { x: spawn.x, y: spawn.y }
  );

  return null;
}
