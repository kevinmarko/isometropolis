/**
 * Shared or Contested Regional Megaprojects.
 *
 * Gives diplomacy (`diplomacy.ts`) concrete cooperative and competitive multi-realm projects:
 *   - World's Fair Expo (`worlds_fair_expo`, Age II+, contested host + cooperative pavilions)
 *   - Cross-Border High-Speed Rail (`cross_border_hsr`, Age II+, cooperative joint build)
 *   - Space Race (`space_race`, Age III, multi-stage race with Orbital / Lunar / Station milestones + optional Joint Pact)
 *
 * All timing uses `ctx.totalTicks` and `ctx.paceYear` (never `ctx.year` or `ctx.month`).
 */
import type {
  Civilization,
  CompletedMegaprojectRecord,
  RegionalMegaproject,
  RegionalMegaprojectKind,
  RegionalMegaprojectMode,
  WorldContext,
} from '../types.ts';
import type { CitySystemsReport } from './citySystems.ts';
import { eraWeight } from './constants.ts';
import { adjustBilateralTrust, getStandingWith } from './diplomacy.ts';
import { upsertCharterBuff } from './factions.ts';
import { countCivStructureCached } from './structureCensus.ts';

export const MEGAPROJECT_CONTRIB_GOLD_COST = 45;
export const MEGAPROJECT_CONTRIB_WOOD_COST = 30;
export const MEGAPROJECT_CONTRIB_STONE_COST = 30;
export const MEGAPROJECT_CONTRIB_LORE_COST = 35;
export const MEGAPROJECT_JOINT_TRUST_REQ = 55;
/**
 * How far a finished Clean Energy Grid draws the sea back: 14 ticks (about 1.75 pace months) of the fastest rise. It
 * recurs, so a larger drop would hold the sea flat by itself (sim/seaLevel.ts sets the pace).
 */
export const CLEAN_GRID_SEA_DROP_CM = 0.5;

export interface RegionalMegaprojectDef {
  kind: RegionalMegaprojectKind;
  mode: RegionalMegaprojectMode;
  minEra: number;
  title: string;
  icon: string;
  summary: string;
  totalTicks: number;
  targetProgress: number;
  milestones?: readonly { key: string; label: string; threshold: number; bonusGold: number; bonusLore: number }[];
}

export const REGIONAL_MEGAPROJECT_DEFS: Record<RegionalMegaprojectKind, RegionalMegaprojectDef> = {
  worlds_fair_expo: {
    kind: 'worlds_fair_expo',
    mode: 'contested',
    minEra: 2,
    title: "International World's Fair Expo",
    icon: '🎡',
    summary:
      'Realms race to build grand pavilions and cultural landmarks, or form joint Expo pacts to share continental visitors.',
    totalTicks: 14,
    targetProgress: 100,
  },
  cross_border_hsr: {
    kind: 'cross_border_hsr',
    mode: 'cooperative',
    minEra: 2,
    title: 'Cross-Border High-Speed Rail Corridor',
    icon: '🚅',
    summary:
      'A joint international transit spine funded together by neighboring realms. Completing it lifts trade routes and cross-border trust.',
    totalTicks: 16,
    targetProgress: 100,
  },
  space_race: {
    kind: 'space_race',
    mode: 'contested',
    minEra: 3,
    title: 'Continental Space Race',
    icon: '🚀',
    summary:
      'Race rivals through Orbital Launch (35), Lunar Survey (70), and Orbital Station (100) — or sign a Joint Space Agency pact with an ally.',
    totalTicks: 18,
    targetProgress: 100,
    milestones: [
      { key: 'orbital', label: 'Orbital Launch', threshold: 35, bonusGold: 45, bonusLore: 25 },
      { key: 'lunar', label: 'Lunar Survey', threshold: 70, bonusGold: 70, bonusLore: 40 },
      { key: 'station', label: 'Orbital Station', threshold: 100, bonusGold: 130, bonusLore: 65 },
    ],
  },
  clean_energy_grid: {
    kind: 'clean_energy_grid',
    mode: 'cooperative',
    minEra: 3,
    title: 'Continental Clean Energy Grid',
    icon: '⚛️',
    summary:
      'A joint super-grid connecting Fusion Reactors, Offshore Wind, and Solar Towers across allied borders for steady clean power and lower global carbon.',
    totalTicks: 16,
    targetProgress: 100,
  },
  continental_games: {
    kind: 'continental_games',
    mode: 'contested',
    minEra: 2,
    title: 'Continental Winter & Summer Games',
    icon: '🏅',
    summary:
      'Realms compete on Ski Resorts, Aquatics Centers, Stadiums, Convention Centers & Embassies — or form a Joint Host Pact to share tourism glory.',
    totalTicks: 14,
    targetProgress: 100,
  },
};

export const REGIONAL_MEGAPROJECT_ORDER: readonly RegionalMegaprojectKind[] = [
  'worlds_fair_expo',
  'cross_border_hsr',
  'space_race',
  'clean_energy_grid',
  'continental_games',
];

const VALID_KINDS = new Set<RegionalMegaprojectKind>(REGIONAL_MEGAPROJECT_ORDER);

export function cloneRegionalMegaproject(
  mp: RegionalMegaproject | null | undefined
): RegionalMegaproject | null {
  if (!mp) return null;
  return {
    ...mp,
    progressByCiv: { ...mp.progressByCiv },
    contributionsByCiv: { ...mp.contributionsByCiv },
    jointPactCivIds: [...mp.jointPactCivIds],
    pactTrustAwardedPairs: mp.pactTrustAwardedPairs ? [...mp.pactTrustAwardedPairs] : undefined,
    milestonesClaimedBy: { ...mp.milestonesClaimedBy },
  };
}

export function sanitizeRegionalMegaproject(raw: unknown): RegionalMegaproject | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<RegionalMegaproject>;
  if (!r.kind || !VALID_KINDS.has(r.kind)) return null;
  const def = REGIONAL_MEGAPROJECT_DEFS[r.kind];
  const copyRec = (src: unknown): Record<number, number> => {
    const out: Record<number, number> = {};
    if (src && typeof src === 'object') {
      for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
        const id = Number(k);
        if (Number.isInteger(id) && typeof v === 'number' && Number.isFinite(v)) {
          out[id] = Math.max(0, v);
        }
      }
    }
    return out;
  };
  const milestones: Record<string, number> = {};
  if (r.milestonesClaimedBy && typeof r.milestonesClaimedBy === 'object') {
    for (const [k, v] of Object.entries(r.milestonesClaimedBy)) {
      if (typeof v === 'number' && Number.isFinite(v)) milestones[k] = v;
    }
  }
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `rmp-${r.kind}-0`,
    kind: r.kind,
    mode: r.mode === 'cooperative' || r.mode === 'contested' ? r.mode : def.mode,
    title: typeof r.title === 'string' && r.title ? r.title : def.title,
    summary: typeof r.summary === 'string' && r.summary ? r.summary : def.summary,
    startedTick: Math.max(0, Math.round(Number(r.startedTick ?? 0))),
    startedYear: Math.max(1, Math.round(Number(r.startedYear ?? 1))),
    remainingTicks: Math.max(0, Math.round(Number(r.remainingTicks ?? def.totalTicks))),
    totalTicks: Math.max(1, Math.round(Number(r.totalTicks ?? def.totalTicks))),
    targetProgress: Math.max(10, Number(r.targetProgress ?? def.targetProgress) || def.targetProgress),
    progressByCiv: copyRec(r.progressByCiv),
    contributionsByCiv: copyRec(r.contributionsByCiv),
    jointPactCivIds: Array.isArray(r.jointPactCivIds)
      ? r.jointPactCivIds.filter((n): n is number => typeof n === 'number' && Number.isInteger(n))
      : [],
    pactTrustAwardedPairs: Array.isArray(r.pactTrustAwardedPairs)
      ? r.pactTrustAwardedPairs.filter((s): s is string => typeof s === 'string')
      : [],
    milestonesClaimedBy: milestones,
    leaderCivId: typeof r.leaderCivId === 'number' && Number.isFinite(r.leaderCivId) ? r.leaderCivId : null,
  };
}

export function sanitizeCompletedMegaprojects(raw: unknown): CompletedMegaprojectRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: CompletedMegaprojectRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<CompletedMegaprojectRecord>;
    if (!r.kind || !VALID_KINDS.has(r.kind)) continue;
    out.push({
      id: typeof r.id === 'string' ? r.id : `rmp-${r.kind}-${out.length}`,
      kind: r.kind,
      title: typeof r.title === 'string' ? r.title : REGIONAL_MEGAPROJECT_DEFS[r.kind].title,
      completedYear: Math.max(1, Math.round(Number(r.completedYear ?? 1))),
      winnerCivId: typeof r.winnerCivId === 'number' && Number.isFinite(r.winnerCivId) ? r.winnerCivId : null,
      participantCivIds: Array.isArray(r.participantCivIds)
        ? r.participantCivIds.filter((n): n is number => typeof n === 'number' && Number.isInteger(n))
        : [],
      succeeded: Boolean(r.succeeded),
    });
  }
  return out;
}

export function getMegaprojectTotalProgress(mp: RegionalMegaproject): number {
  if (mp.mode === 'cooperative') {
    let sum = 0;
    for (const v of Object.values(mp.progressByCiv)) sum += v;
    return Math.round(sum * 10) / 10;
  }
  if (mp.leaderCivId !== null) {
    return Math.round(effectiveCivScore(mp, mp.leaderCivId) * 10) / 10;
  }
  let best = 0;
  for (const cidStr of Object.keys(mp.progressByCiv)) {
    best = Math.max(best, effectiveCivScore(mp, Number(cidStr)));
  }
  return Math.round(best * 10) / 10;
}

/** Removes dead or warring civilizations from active joint pacts so war dissolves shared boosts cleanly. */
export function pruneInvalidJointPacts(ctx: WorldContext, mp: RegionalMegaproject): void {
  if (!mp.jointPactCivIds || mp.jointPactCivIds.length === 0) return;
  const kept: number[] = [];
  for (const cid of mp.jointPactCivIds) {
    const c = ctx.getCiv(cid);
    if (!c || !c.isAlive || kept.includes(cid)) continue;
    kept.push(cid);
  }
  // If any remaining pair is at war, drop non-chosen war partners (or the later entry if neither is chosen)
  const filtered: number[] = [];
  for (const cid of kept) {
    const c = ctx.getCiv(cid)!;
    const atWarWithChosen =
      cid !== ctx.chosenCivId &&
      kept.includes(ctx.chosenCivId) &&
      (c.relations[ctx.chosenCivId] === 'war' || ctx.getCiv(ctx.chosenCivId)?.relations[cid] === 'war');
    if (atWarWithChosen) continue;
    const conflicts = filtered.some(
      (prevId) => c.relations[prevId] === 'war' || ctx.getCiv(prevId)?.relations[cid] === 'war'
    );
    if (!conflicts) filtered.push(cid);
  }
  mp.jointPactCivIds = filtered.length >= 2 ? filtered : [];
}

function recomputeLeader(ctx: WorldContext, mp: RegionalMegaproject): void {
  let leaderId: number | null = null;
  let best = -1;
  for (const cidStr of Object.keys(mp.progressByCiv)) {
    const cid = Number(cidStr);
    const civ = ctx.getCiv(cid);
    if (!civ || !civ.isAlive) continue;
    const score = effectiveCivScore(mp, cid);
    if (score > best) {
      best = score;
      leaderId = cid;
    }
  }
  mp.leaderCivId = leaderId;
}

function checkSpaceRaceMilestones(ctx: WorldContext, mp: RegionalMegaproject, civ: Civilization): void {
  const def = REGIONAL_MEGAPROJECT_DEFS[mp.kind];
  if (!def.milestones) return;
  const score = effectiveCivScore(mp, civ.id);
  for (const m of def.milestones) {
    if (mp.milestonesClaimedBy[m.key] !== undefined) continue;
    if (score < m.threshold) continue;
    mp.milestonesClaimedBy[m.key] = civ.id;
    civ.gold += m.bonusGold;
    civ.knowledge += m.bonusLore;
    if (civ.id === ctx.chosenCivId || mp.jointPactCivIds.includes(ctx.chosenCivId)) {
      ctx.addChronicle(
        `${def.icon} SPACE MILESTONE: ${civ.name} reached "${m.label}" (+${m.bonusGold}🪙, +${m.bonusLore} Lore)!`,
        civ.id === ctx.chosenCivId ? 'good' : 'info',
        civ.capital ?? undefined
      );
    }
  }
}

export function effectiveCivScore(mp: RegionalMegaproject, civId: number): number {
  const own = mp.progressByCiv[civId] ?? 0;
  if (mp.mode === 'cooperative' || !mp.jointPactCivIds.includes(civId)) return own;
  let partnerBoost = 0;
  for (const pid of mp.jointPactCivIds) {
    if (pid !== civId) partnerBoost += (mp.progressByCiv[pid] ?? 0) * 0.25;
  }
  return own + partnerBoost;
}

function countCivStructure(ctx: WorldContext, civId: number, st: string): number {
  return countCivStructureCached(ctx, civId, st as never, 80);
}

function passiveProgressForCiv(
  ctx: WorldContext,
  civ: Civilization,
  kind: RegionalMegaprojectKind,
  sys?: CitySystemsReport
): number {
  const embassyMult = countCivStructure(ctx, civ.id, 'embassy') > 0 ? 1.25 : 1.0;
  if (kind === 'worlds_fair_expo') {
    const visitors = sys?.tourism?.visitorsTotal ?? civ.tourism?.visitorsTotal ?? 0;
    const appeal = sys?.tourism?.culturalAppealScore ?? civ.tourism?.culturalAppealScore ?? 20;
    const conv = countCivStructure(ctx, civ.id, 'convention_center');
    return Number(((2.2 + Math.min(4.5, visitors * 0.04) + Math.min(3.5, appeal * 0.04) + conv * 1.4 + eraWeight(civ.era) * 0.6) * embassyMult).toFixed(2));
  }
  if (kind === 'cross_border_hsr') {
    const transit = sys?.transitPct ?? 0;
    const routes = ctx.tradeRoutes.filter((r) => r.active && (r.fromCivId === civ.id || r.toCivId === civ.id)).length;
    const hsrLinks = civ.hsrBorderLinks ?? 0;
    return Number(((1.8 + transit * 0.04 + routes * 0.8 + hsrLinks * 1.4) * embassyMult).toFixed(2));
  }
  if (kind === 'clean_energy_grid') {
    const fusion = countCivStructure(ctx, civ.id, 'fusion_reactor');
    const clean = (ctx.seaLevelReport?.byCiv?.[civ.id]?.zeroCarbonGenerators ?? 0) + fusion * 2;
    return Number(((2.0 + Math.min(5.0, clean * 0.85) + eraWeight(civ.era) * 0.5) * embassyMult).toFixed(2));
  }
  if (kind === 'continental_games') {
    const venues =
      countCivStructure(ctx, civ.id, 'ski_resort') +
      countCivStructure(ctx, civ.id, 'aquatics_center') +
      countCivStructure(ctx, civ.id, 'stadium') +
      countCivStructure(ctx, civ.id, 'arena');
    const visitors = sys?.tourism?.visitorsTotal ?? civ.tourism?.visitorsTotal ?? 0;
    return Number(((2.0 + Math.min(4.5, venues * 1.1) + Math.min(3.5, visitors * 0.03) + eraWeight(civ.era) * 0.5) * embassyMult).toFixed(2));
  }
  const edu = sys?.educationLevel ?? civ.educationLevel ?? 25;
  const tech = sys?.officeCount ?? 0;
  return Number(((1.6 + edu * 0.04 + Math.min(4.5, tech * 0.6) + Math.min(3, civ.knowledge * 0.015)) * embassyMult).toFixed(2));
}

function finalizeRegionalMegaproject(
  ctx: WorldContext,
  mp: RegionalMegaproject,
  succeededEarly: boolean
): void {
  const def = REGIONAL_MEGAPROJECT_DEFS[mp.kind];
  const aliveCivs = ctx.civs.filter((c) => c.isAlive);
  const participants = Object.entries(mp.contributionsByCiv)
    .filter(([, amt]) => amt > 0)
    .map(([id]) => Number(id));
  const totalCoop = getMegaprojectTotalProgress(mp);
  const succeeded = mp.mode === 'cooperative' ? succeededEarly || totalCoop >= mp.targetProgress : true;

  if (mp.mode === 'cooperative') {
    if (succeeded) {
      const isCleanGrid = mp.kind === 'clean_energy_grid';
      const goldAward = isCleanGrid ? 120 : 85;
      const loreAward = isCleanGrid ? 45 : 30;
      const trustAward = isCleanGrid ? 12 : 10;
      const contributors = participants.length > 0 ? participants : aliveCivs.map((c) => c.id);
      for (const cid of contributors) {
        const civ = ctx.getCiv(cid);
        if (!civ || !civ.isAlive) continue;
        civ.gold += goldAward;
        civ.knowledge += loreAward;
        civ.regionalTrophies = (civ.regionalTrophies ?? 0) + 1;
        if (mp.kind === 'cross_border_hsr') {
          civ.hsrBorderLinks = (civ.hsrBorderLinks ?? 0) + 1;
        }
        upsertCharterBuff(civ, {
          id: 'regional_megaproject',
          label: `${def.icon} ${def.title}`,
          remainingTicks: 20,
          goldMult: 1.14,
          transitBoost: isCleanGrid ? 6 : 12,
          ...(isCleanGrid ? { healthBonus: 4 } : {}),
        });
      }
      if (isCleanGrid && typeof ctx.seaLevelCm === 'number' && ctx.seaLevelCm > 0) {
        ctx.seaLevelCm = Number(Math.max(0, ctx.seaLevelCm - CLEAN_GRID_SEA_DROP_CM).toFixed(6));
      }
      // Boost bilateral trust among co-funders
      for (let i = 0; i < contributors.length; i++) {
        for (let j = i + 1; j < contributors.length; j++) {
          const a = ctx.getCiv(contributors[i]);
          const b = ctx.getCiv(contributors[j]);
          if (a && b && (a.relations[b.id] ?? 'neutral') !== 'war') {
            adjustBilateralTrust(a, b, trustAward, `Co-funded ${def.title}`);
          }
        }
      }
      ctx.addChronicle(
        isCleanGrid
          ? `${def.icon} JOINT MEGAPROJECT COMPLETE: "${mp.title}" succeeded! Partners gained +${goldAward}🪙, +${loreAward} Lore, +${trustAward} Trust, and +14% Green Grid Charter (-sea carbon)!`
          : `${def.icon} JOINT MEGAPROJECT COMPLETE: "${mp.title}" succeeded! Partners gained +${goldAward}🪙, +${loreAward} Lore, +${trustAward} Trust, and +14% Corridor Trade!`,
        'good',
        ctx.getCiv(ctx.chosenCivId)?.capital ?? undefined
      );
    } else {
      ctx.addChronicle(
        `${def.icon} "${mp.title}" stalled short of funding (${Math.round(totalCoop)}/${mp.targetProgress}).`,
        'warn',
        ctx.getCiv(ctx.chosenCivId)?.capital ?? undefined
      );
    }
  } else {
    recomputeLeader(ctx, mp);
    const winner = mp.leaderCivId !== null ? ctx.getCiv(mp.leaderCivId) : undefined;
    if (winner && winner.isAlive) {
      const isGames = mp.kind === 'continental_games';
      const primaryGold = isGames ? 160 : 140;
      const primaryLore = isGames ? 45 : 55;
      const primaryGoldMult = isGames ? 1.18 : 1.16;
      const winnerPact = mp.jointPactCivIds.includes(winner.id)
        ? mp.jointPactCivIds
        : [winner.id];
      for (const cid of winnerPact) {
        const partner = ctx.getCiv(cid);
        if (!partner || !partner.isAlive) continue;
        const isPrimary = partner.id === winner.id;
        partner.gold += isPrimary ? primaryGold : 80;
        partner.knowledge += isPrimary ? primaryLore : 30;
        partner.regionalTrophies = (partner.regionalTrophies ?? 0) + 1;
        upsertCharterBuff(partner, {
          id: 'regional_megaproject',
          label: `${def.icon} ${def.title} Champion`,
          remainingTicks: 22,
          goldMult: isPrimary ? primaryGoldMult : 1.1,
          transitBoost: isGames ? 12 : 10,
          healthBonus: 3,
        });
        if (mp.kind === 'worlds_fair_expo' || isGames) {
          partner.festivalTimer = Math.max(partner.festivalTimer ?? 0, isGames ? 10 : 8);
        }
        if (partner.id === ctx.chosenCivId) ctx.addFaith(25);
      }
      ctx.addChronicle(
        `${def.icon} MEGAPROJECT FINALE: ${winner.name} led "${mp.title}" (${Math.round(effectiveCivScore(mp, winner.id))} pts) and earned Prestige & Charter Bonuses!`,
        winnerPact.includes(ctx.chosenCivId) ? 'good' : 'info',
        winner.capital ?? undefined
      );
    }
  }

  if (!ctx.completedRegionalMegaprojects) ctx.completedRegionalMegaprojects = [];
  ctx.completedRegionalMegaprojects.push({
    id: mp.id,
    kind: mp.kind,
    title: mp.title,
    completedYear: ctx.paceYear,
    winnerCivId: mp.mode === 'cooperative' ? null : mp.leaderCivId,
    participantCivIds: participants,
    succeeded,
  });
  if (ctx.completedRegionalMegaprojects.length > 16) {
    ctx.completedRegionalMegaprojects = ctx.completedRegionalMegaprojects.slice(-16);
  }
  ctx.activeRegionalMegaproject = null;
}

/**
 * Launches a shared or contested regional megaproject.
 */
export function launchRegionalMegaproject(
  ctx: WorldContext,
  kind: RegionalMegaprojectKind,
  initiatorCivId = ctx.chosenCivId
): { ok: boolean; message: string } {
  if (ctx.activeRegionalMegaproject) {
    return {
      ok: false,
      message: `"${ctx.activeRegionalMegaproject.title}" is already underway.`,
    };
  }
  const def = REGIONAL_MEGAPROJECT_DEFS[kind];
  if (!def) return { ok: false, message: 'Unknown megaproject kind.' };
  const aliveCivs = ctx.civs.filter((c) => c.isAlive);
  if (aliveCivs.length < 2) {
    return { ok: false, message: 'Regional Megaprojects require at least 2 active civilizations.' };
  }
  const initiator = ctx.getCiv(initiatorCivId);
  if (!initiator || !initiator.isAlive) {
    return { ok: false, message: 'Initiating civilization is inactive.' };
  }
  if (initiator.era < def.minEra && !ctx.infiniteMana) {
    return { ok: false, message: `${def.title} requires Age ${def.minEra === 3 ? 'III' : 'II'} or later.` };
  }

  const progressByCiv: Record<number, number> = {};
  const contributionsByCiv: Record<number, number> = {};
  for (const c of aliveCivs) {
    progressByCiv[c.id] = c.id === initiator.id ? 8 : 0;
    contributionsByCiv[c.id] = c.id === initiator.id ? 1 : 0;
  }

  const mp: RegionalMegaproject = {
    id: `rmp-${kind}-${ctx.paceYear}-${ctx.totalTicks}`,
    kind,
    mode: def.mode,
    title: def.title,
    summary: def.summary,
    startedTick: ctx.totalTicks,
    startedYear: ctx.paceYear,
    remainingTicks: def.totalTicks,
    totalTicks: def.totalTicks,
    targetProgress: def.targetProgress,
    progressByCiv,
    contributionsByCiv,
    jointPactCivIds: [],
    milestonesClaimedBy: {},
    leaderCivId: initiator.id,
  };
  ctx.activeRegionalMegaproject = mp;
  ctx.addChronicle(
    `${def.icon} REGIONAL MEGAPROJECT LAUNCHED: ${initiator.name} initiated "${def.title}" (${def.totalTicks} ticks)!`,
    'good',
    initiator.capital ?? undefined
  );
  return { ok: true, message: `Launched ${def.title}!` };
}

/**
 * Contributes Gold, Wood+Stone, or Lore toward the active regional megaproject.
 */
export function contributeToRegionalMegaproject(
  ctx: WorldContext,
  civId: number,
  mode: 'gold' | 'materials' | 'lore' = 'gold'
): { ok: boolean; message: string } {
  const mp = ctx.activeRegionalMegaproject;
  if (!mp || mp.remainingTicks <= 0) {
    return { ok: false, message: 'No active Regional Megaproject right now.' };
  }
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) {
    return { ok: false, message: 'Civilization is not active.' };
  }

  let gain = 18;
  if (mode === 'gold') {
    if (!ctx.infiniteMana && civ.gold < MEGAPROJECT_CONTRIB_GOLD_COST) {
      return { ok: false, message: `Need ${MEGAPROJECT_CONTRIB_GOLD_COST}🪙 Gold to fund this megaproject.` };
    }
    if (!ctx.infiniteMana) civ.gold -= MEGAPROJECT_CONTRIB_GOLD_COST;
    gain = 18;
  } else if (mode === 'materials') {
    if (
      !ctx.infiniteMana &&
      (civ.wood < MEGAPROJECT_CONTRIB_WOOD_COST || civ.stone < MEGAPROJECT_CONTRIB_STONE_COST)
    ) {
      return {
        ok: false,
        message: `Need ${MEGAPROJECT_CONTRIB_WOOD_COST}🪵 Wood and ${MEGAPROJECT_CONTRIB_STONE_COST}🪨 Stone to supply materials.`,
      };
    }
    if (!ctx.infiniteMana) {
      civ.wood -= MEGAPROJECT_CONTRIB_WOOD_COST;
      civ.stone -= MEGAPROJECT_CONTRIB_STONE_COST;
    }
    gain = 22;
  } else {
    if (!ctx.infiniteMana && civ.knowledge < MEGAPROJECT_CONTRIB_LORE_COST) {
      return { ok: false, message: `Need ${MEGAPROJECT_CONTRIB_LORE_COST} Lore to contribute research.` };
    }
    if (!ctx.infiniteMana) civ.knowledge -= MEGAPROJECT_CONTRIB_LORE_COST;
    gain = 20;
  }

  const embassyMult = countCivStructure(ctx, civ.id, 'embassy') > 0 ? 1.25 : 1.0;
  gain = Number((gain * embassyMult).toFixed(1));
  mp.progressByCiv[civ.id] = Number(((mp.progressByCiv[civ.id] ?? 0) + gain).toFixed(1));
  mp.contributionsByCiv[civ.id] = (mp.contributionsByCiv[civ.id] ?? 0) + 1;
  recomputeLeader(ctx, mp);

  if (mp.kind === 'space_race') {
    checkSpaceRaceMilestones(ctx, mp, civ);
  }

  if (mp.mode === 'cooperative') {
    if (getMegaprojectTotalProgress(mp) >= mp.targetProgress) {
      finalizeRegionalMegaproject(ctx, mp, true);
      return { ok: true, message: `${mp.title} completed through joint regional funding!` };
    }
  } else if (effectiveCivScore(mp, civ.id) >= mp.targetProgress) {
    finalizeRegionalMegaproject(ctx, mp, true);
    return { ok: true, message: `${civ.name} reached ${mp.targetProgress} pts and won "${mp.title}"!` };
  }

  return {
    ok: true,
    message: `${civ.name} contributed +${gain} progress to "${mp.title}".`,
  };
}

/**
 * Forms or leaves a joint cooperative pact for a contested megaproject (World's Fair or Space Race).
 */
export function toggleJointMegaprojectPact(
  ctx: WorldContext,
  civId: number,
  partnerCivId: number
): { ok: boolean; message: string } {
  const mp = ctx.activeRegionalMegaproject;
  if (!mp) return { ok: false, message: 'No active Regional Megaproject right now.' };
  if (mp.mode === 'cooperative') {
    return { ok: false, message: `${mp.title} is already a cooperative build for all partners.` };
  }
  const a = ctx.getCiv(civId);
  const b = ctx.getCiv(partnerCivId);
  if (!a || !b || !a.isAlive || !b.isAlive || a.id === b.id) {
    return { ok: false, message: 'Choose a living neighboring civilization.' };
  }
  if ((a.relations[b.id] ?? 'neutral') === 'war') {
    return { ok: false, message: `Cannot form a joint megaproject pact while at war with ${b.name}.` };
  }
  const standing = getStandingWith(a, b.id);
  if (
    standing.trust < MEGAPROJECT_JOINT_TRUST_REQ &&
    a.relations[b.id] !== 'alliance' &&
    !ctx.infiniteMana
  ) {
    return {
      ok: false,
      message: `Need at least ${MEGAPROJECT_JOINT_TRUST_REQ} diplomatic trust (or an Alliance) with ${b.name}.`,
    };
  }

  const already = mp.jointPactCivIds.includes(a.id) && mp.jointPactCivIds.includes(b.id);
  if (already) {
    const remaining = mp.jointPactCivIds.filter((id) => id !== b.id);
    mp.jointPactCivIds = remaining.length >= 2 ? remaining : [];
    recomputeLeader(ctx, mp);
    return { ok: true, message: `Ended joint megaproject pact with ${b.name}.` };
  }
  if (!mp.jointPactCivIds.includes(a.id)) mp.jointPactCivIds.push(a.id);
  if (!mp.jointPactCivIds.includes(b.id)) mp.jointPactCivIds.push(b.id);
  const pairKey = `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
  if (!mp.pactTrustAwardedPairs) mp.pactTrustAwardedPairs = [];
  if (!mp.pactTrustAwardedPairs.includes(pairKey)) {
    mp.pactTrustAwardedPairs.push(pairKey);
    adjustBilateralTrust(a, b, 6, `Joint ${mp.title} Pact`);
  }
  recomputeLeader(ctx, mp);
  ctx.addChronicle(
    `🤝 ${a.name} & ${b.name} signed a Joint Pact for "${mp.title}" (+25% shared progress & mutual rewards)!`,
    'good',
    a.capital ?? undefined
  );
  return { ok: true, message: `Formed joint pact with ${b.name}!` };
}

/**
 * Advances active regional megaprojects each macro tick and periodically initiates new ones in Age II+.
 */
export function stepRegionalMegaprojectTick(
  ctx: WorldContext,
  systemsByCiv?: Map<number, CitySystemsReport>
): void {
  const aliveCivs = ctx.civs.filter((c) => c.isAlive);

  const mp = ctx.activeRegionalMegaproject;
  if (mp) {
    pruneInvalidJointPacts(ctx, mp);
    for (const civ of aliveCivs) {
      const passive = passiveProgressForCiv(ctx, civ, mp.kind, systemsByCiv?.get(civ.id));
      mp.progressByCiv[civ.id] = Number(((mp.progressByCiv[civ.id] ?? 0) + passive).toFixed(1));

      // AI rival active participation
      if (civ.id !== ctx.chosenCivId && civ.autoBuild) {
        const shouldFundCoop =
          mp.mode === 'cooperative' &&
          civ.gold >= 95 &&
          (mp.contributionsByCiv[civ.id] ?? 0) < 2 &&
          mp.remainingTicks % 4 === civ.id % 4;
        const shouldRaceBoost =
          mp.mode === 'contested' &&
          civ.gold >= 115 &&
          (mp.contributionsByCiv[civ.id] ?? 0) < 2 &&
          mp.remainingTicks <= 10 &&
          mp.leaderCivId !== civ.id;
        if (shouldFundCoop || shouldRaceBoost) {
          civ.gold -= 35;
          mp.progressByCiv[civ.id] = Number(((mp.progressByCiv[civ.id] ?? 0) + 15).toFixed(1));
          mp.contributionsByCiv[civ.id] = (mp.contributionsByCiv[civ.id] ?? 0) + 1;
        }
      }

      if (mp.kind === 'space_race') {
        checkSpaceRaceMilestones(ctx, mp, civ);
      }
    }

    recomputeLeader(ctx, mp);
    mp.remainingTicks = Math.max(0, mp.remainingTicks - 1);

    const coopDone = mp.mode === 'cooperative' && getMegaprojectTotalProgress(mp) >= mp.targetProgress;
    const contestedWinner =
      mp.mode === 'contested' &&
      mp.leaderCivId !== null &&
      effectiveCivScore(mp, mp.leaderCivId) >= mp.targetProgress;
    if (coopDone || contestedWinner || mp.remainingTicks === 0) {
      finalizeRegionalMegaproject(ctx, mp, coopDone || contestedWinner);
    }
    return;
  }

  if (aliveCivs.length < 2) return;

  // Periodically open an international megaproject in Age II+ when idle
  const maxEra = aliveCivs.reduce((m, c) => Math.max(m, c.era), 1);
  if (maxEra >= 2 && ctx.totalTicks >= 24 && ctx.totalTicks % 28 === 0) {
    const eligible = REGIONAL_MEGAPROJECT_ORDER.filter((k) => maxEra >= REGIONAL_MEGAPROJECT_DEFS[k].minEra);
    if (eligible.length > 0) {
      const kind = eligible[Math.floor(ctx.totalTicks / 28) % eligible.length];
      const initiator = ctx.getCiv(ctx.chosenCivId) ?? aliveCivs[0];
      if (initiator && initiator.era >= REGIONAL_MEGAPROJECT_DEFS[kind].minEra) {
        launchRegionalMegaproject(ctx, kind, initiator.id);
      } else {
        const eraHolder = aliveCivs.find((c) => c.era >= REGIONAL_MEGAPROJECT_DEFS[kind].minEra);
        if (eraHolder) launchRegionalMegaproject(ctx, kind, eraHolder.id);
      }
    }
  }
}
