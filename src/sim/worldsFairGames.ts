/**
 * Multi-stage Endgame Civic Spectacles: World's Fair & Continental City Games.
 *
 * Unlike single-tick stadium matches, hosting a World's Fair or City Games unfolds across four
 * deterministic stages:
 *   1. `bid_prep` (3 ticks) — Bid & diplomatic invitations (invest Gold or Faith to lift readiness)
 *   2. `buildout` (4 ticks) — Fairgrounds / venue buildout (scored from Convention Center, Embassy,
 *      Botanical Conservatory, Stadium/Arena, Aquatics Center, Ski Resort, Broadcast Tower & Transit)
 *   3. `main_event` (4 ticks) — Global showcase delivering big visitor surges, Gold & Lore, plus
 *      plain-language readiness issues if transit, health, or security fall short (suppressed in relaxed mode)
 *   4. `legacy` (2 ticks) — Closing awards (Bronze / Silver / Gold), Charter Buff, Mayor Approval,
 *      and `worlds_fair:hosted` completion for the World's Fair Boom scenario.
 *
 * All timing uses `ctx.totalTicks` and `ctx.paceYear` (never `ctx.year` or `ctx.month`).
 */
import type {
  ActiveCivicSpectacle,
  CityEventIssue,
  CivicSpectacleKind,
  CivicSpectacleStage,
  Civilization,
  CompletedCivicSpectacleRecord,
  StructureType,
  WorldContext,
} from '../types.ts';
import type { CitySystemsReport } from './citySystems.ts';
import { getLatestCitySystemsReport } from './citySystems.ts';
import { upsertCharterBuff } from './factions.ts';
import { getCivStructureCounts } from './structureCensus.ts';

export interface CivicSpectacleDef {
  kind: CivicSpectacleKind;
  title: string;
  icon: string;
  minEra: number;
  minPop: number;
  launchGoldCost: number;
  investGoldCost: number;
  investFaithCost: number;
  summary: string;
}

export const CIVIC_SPECTACLE_STAGE_TICKS: Record<CivicSpectacleStage, number> = {
  bid_prep: 36,
  buildout: 52,
  main_event: 84,
  legacy: 28,
};

const FAIR_MAIN_BEATS = [
  'Opening Ceremonies & Grand Procession',
  'Pavilion Innovation Showcase',
  'World Culinary & Arts Gala',
  'Grand Closing Fireworks',
] as const;

const GAMES_MAIN_BEATS = [
  'Torch Relay & Opening Ceremony',
  'Qualifying Heats & Alpine/Aquatics Trials',
  'Championship Finals',
  'Medal Ceremony & Closing Spectacle',
] as const;

export function getCivicSpectacleSubEventLabel(sp: Pick<ActiveCivicSpectacle, 'kind' | 'stage' | 'stageTicksLeft' | 'stageTicksTotal'>): string | null {
  if (sp.stage === 'bid_prep') return sp.stageTicksLeft <= Math.ceil(sp.stageTicksTotal * 0.5) ? 'Diplomatic Envoys Confirmed' : 'Host Bid & Invitations';
  if (sp.stage === 'buildout') return sp.stageTicksLeft <= Math.ceil(sp.stageTicksTotal * 0.5) ? 'Final Venue Inspections' : 'Fairgrounds & Transit Construction';
  if (sp.stage === 'legacy') return sp.stageTicksLeft <= Math.ceil(sp.stageTicksTotal * 0.5) ? 'Trophy & Charter Dedication' : 'Closing Awards & Press';
  const total = Math.max(4, sp.stageTicksTotal || CIVIC_SPECTACLE_STAGE_TICKS.main_event);
  const elapsed = Math.max(0, total - sp.stageTicksLeft);
  const beatIdx = Math.min(3, Math.floor((elapsed * 4) / total));
  return (sp.kind === 'worlds_fair' ? FAIR_MAIN_BEATS : GAMES_MAIN_BEATS)[beatIdx] ?? null;
}

export const CIVIC_SPECTACLE_STAGE_ORDER: readonly CivicSpectacleStage[] = [
  'bid_prep',
  'buildout',
  'main_event',
  'legacy',
];

export const CIVIC_SPECTACLE_STAGE_LABELS: Record<CivicSpectacleStage, string> = {
  bid_prep: 'Bid & Invitations',
  buildout: 'Pavilion & Venue Buildout',
  main_event: 'Main Event Live',
  legacy: 'Closing & Legacy',
};

export const CIVIC_SPECTACLE_DEFS: Record<CivicSpectacleKind, CivicSpectacleDef> = {
  worlds_fair: {
    kind: 'worlds_fair',
    title: "International World's Fair",
    icon: '🎡',
    minEra: 2,
    minPop: 45,
    launchGoldCost: 80,
    investGoldCost: 40,
    investFaithCost: 18,
    summary:
      '4-stage global expo (Bid Prep → Buildout → Main Event → Legacy). Convention Centers, Embassies, Conservatories, Museums & Transit lift your Fair to Gold!',
  },
  city_games: {
    kind: 'city_games',
    title: 'Continental City Games',
    icon: '🏅',
    minEra: 2,
    minPop: 55,
    launchGoldCost: 90,
    investGoldCost: 45,
    investFaithCost: 20,
    summary:
      '4-stage athletic spectacle (Bid Prep → Buildout → Main Event → Legacy). Stadiums, Arenas, Aquatics Centers, Ski Resorts & Broadcast Towers elevate Games prestige!',
  },
};

export const CIVIC_SPECTACLE_ORDER: readonly CivicSpectacleKind[] = ['worlds_fair', 'city_games'];

const VALID_KINDS = new Set<CivicSpectacleKind>(CIVIC_SPECTACLE_ORDER);
const VALID_STAGES = new Set<CivicSpectacleStage>(CIVIC_SPECTACLE_STAGE_ORDER);

export function cloneCivicSpectacle(
  sp: ActiveCivicSpectacle | null | undefined
): ActiveCivicSpectacle | null {
  if (!sp) return null;
  return {
    ...sp,
    issues: Array.isArray(sp.issues) ? sp.issues.map((iss) => ({ ...iss })) : [],
  };
}

export function sanitizeCivicSpectacle(raw: unknown): ActiveCivicSpectacle | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ActiveCivicSpectacle>;
  if (!r.kind || !VALID_KINDS.has(r.kind)) return null;
  const def = CIVIC_SPECTACLE_DEFS[r.kind];
  const stage: CivicSpectacleStage =
    r.stage && VALID_STAGES.has(r.stage) ? r.stage : 'bid_prep';
  const total = CIVIC_SPECTACLE_STAGE_TICKS[stage];
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `csp-${r.kind}-0`,
    kind: r.kind,
    title: typeof r.title === 'string' && r.title ? r.title : def.title,
    stage,
    stageTicksLeft: Math.max(
      0,
      Math.min(total, Math.round(Number(r.stageTicksLeft ?? total)))
    ),
    stageTicksTotal: Math.max(1, Math.round(Number(r.stageTicksTotal ?? total))),
    startedTick: Math.max(0, Math.round(Number(r.startedTick ?? 0))),
    startedPaceYear: Math.max(1, Math.round(Number(r.startedPaceYear ?? 1))),
    readinessScore: Math.max(0, Math.min(100, Math.round(Number(r.readinessScore ?? 20)))),
    investCount: Math.max(0, Math.round(Number(r.investCount ?? 0))),
    visitorsGenerated: Math.max(0, Math.round(Number(r.visitorsGenerated ?? 0))),
    issues: Array.isArray(r.issues)
      ? r.issues
          .filter((it): it is CityEventIssue => Boolean(it && typeof it.title === 'string' && typeof it.fix === 'string'))
          .map((it) => ({ ...it }))
      : [],
  };
}

export function sanitizeCompletedCivicSpectacles(
  raw: unknown
): CompletedCivicSpectacleRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: CompletedCivicSpectacleRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<CompletedCivicSpectacleRecord>;
    if (!r.kind || !VALID_KINDS.has(r.kind)) continue;
    const tier = r.tier === 'gold' || r.tier === 'silver' || r.tier === 'bronze' ? r.tier : 'bronze';
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : `csp-${r.kind}-${out.length}`,
      kind: r.kind,
      title: typeof r.title === 'string' && r.title ? r.title : CIVIC_SPECTACLE_DEFS[r.kind].title,
      completedPaceYear: Math.max(1, Math.round(Number(r.completedPaceYear ?? 1))),
      tier,
      readinessScore: Math.max(0, Math.min(100, Math.round(Number(r.readinessScore ?? 50)))),
      visitorsTotal: Math.max(0, Math.round(Number(r.visitorsTotal ?? 0))),
    });
  }
  return out.slice(-24);
}

interface SpectacleCityReadiness {
  score: number;
  issues: CityEventIssue[];
}

export function evaluateSpectacleReadiness(
  ctx: Pick<WorldContext, 'tiles' | 'crisisSettings'>,
  civ: Civilization,
  kind: CivicSpectacleKind,
  investCount: number,
  sysOpt?: CitySystemsReport
): SpectacleCityReadiness {
  const counts = getCivStructureCounts(ctx, civ.id, 80);
  const has = (st: StructureType): number => counts.get(st) ?? 0;

  const sys = sysOpt ?? getLatestCitySystemsReport(ctx as WorldContext, civ.id);
  const transitPct = sys?.transitPct ?? 0;
  const avgSmog = sys?.avgPollution ?? 15;
  const health = civ.health ?? 75;
  const safety = (has('police_station') + has('police_hq') * 2) > 0;
  const healthcare = (has('hospital') + has('neighborhood_clinic') + has('medical_research_center') * 2) > 0;

  let score = 18 + Math.min(24, investCount * 8);
  score += Math.min(18, Math.round(transitPct * 0.28));
  score += Math.max(0, Math.min(12, Math.round((35 - avgSmog) * 0.4)));
  score += Math.min(8, has('broadcast_tower') * 5);
  score += Math.min(8, has('grand_hotel') * 4);

  if (kind === 'worlds_fair') {
    score += Math.min(16, has('convention_center') * 12);
    score += Math.min(10, has('embassy') * 6);
    score += Math.min(10, has('botanical_conservatory') * 6 + has('botanical_dome') * 6);
    score += Math.min(10, (has('museum') + has('art_museum') + has('natural_history_museum')) * 5);
  } else {
    score += Math.min(14, (has('stadium') + has('arena')) * 8);
    score += Math.min(12, has('aquatics_center') * 9);
    score += Math.min(10, has('ski_resort') * 7 + has('thermal_spa') * 4);
    score += Math.min(8, has('police_hq') * 6);
  }

  const clampedScore = Math.max(10, Math.min(100, Math.round(score)));
  const issues: CityEventIssue[] = [];
  if (ctx.crisisSettings?.enabled !== false) {
    if (transitPct < 35) {
      issues.push({
        kind: 'transit',
        severity: 65,
        title: `Visitor corridors are strained (${transitPct}% transit coverage).`,
        fix: 'Add Metro, Train, or Bus service to move Fair and Games crowds.',
      });
    }
    if (!safety) {
      issues.push({
        kind: 'crime',
        severity: 55,
        title: 'Spectacle crowds lack municipal security coverage.',
        fix: 'Build a Police HQ or Precinct Watch near the venues.',
      });
    }
    if (!healthcare || health < 65) {
      issues.push({
        kind: 'medical',
        severity: 50,
        title: 'Medical readiness is thin for international visitors.',
        fix: 'Build a Neighborhood Clinic, Hospital, or Medical Research Center.',
      });
    }
    if (kind === 'worlds_fair' && has('convention_center') === 0 && civ.era >= 3) {
      issues.push({
        kind: 'traffic',
        severity: 40,
        title: "No Convention & Expo Center anchoring the World's Fair pavilions.",
        fix: 'Build a Convention & Expo Center to unlock maximum Expo prestige.',
      });
    }
    if (kind === 'city_games' && has('aquatics_center') === 0 && has('stadium') === 0) {
      issues.push({
        kind: 'traffic',
        severity: 45,
        title: 'City Games lack flagship athletic venues.',
        fix: 'Build an Aquatics & Rec Center or Grand Stadium.',
      });
    }
  }
  return { score: clampedScore, issues };
}

export function spectacleTierForScore(score: number): 'bronze' | 'silver' | 'gold' {
  if (score >= 75) return 'gold';
  if (score >= 50) return 'silver';
  return 'bronze';
}

export function launchCivicSpectacle(
  ctx: WorldContext,
  kind: CivicSpectacleKind
): { ok: boolean; message: string; spectacle?: ActiveCivicSpectacle } {
  const def = CIVIC_SPECTACLE_DEFS[kind];
  if (!def) return { ok: false, message: 'Unknown civic spectacle.' };
  if (ctx.activeCivicSpectacle) {
    return {
      ok: false,
      message: `"${ctx.activeCivicSpectacle.title}" is already underway (${CIVIC_SPECTACLE_STAGE_LABELS[ctx.activeCivicSpectacle.stage]}).`,
    };
  }
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive) return { ok: false, message: 'City is inactive.' };
  if (!ctx.infiniteMana) {
    if (civ.era < def.minEra) {
      return { ok: false, message: `${def.title} requires Age ${def.minEra}+.` };
    }
    if (civ.population < def.minPop) {
      return { ok: false, message: `${def.title} requires Population ${def.minPop}+ (now ${civ.population}).` };
    }
    if (civ.gold < def.launchGoldCost) {
      return { ok: false, message: `Need ${def.launchGoldCost}🪙 Gold to open the bid for ${def.title}.` };
    }
    civ.gold -= def.launchGoldCost;
  }

  const readiness = evaluateSpectacleReadiness(ctx, civ, kind, 0);
  const ticks = CIVIC_SPECTACLE_STAGE_TICKS.bid_prep;
  const sp: ActiveCivicSpectacle = {
    id: `csp-${kind}-${ctx.paceYear}-${ctx.totalTicks}`,
    kind,
    title: def.title,
    stage: 'bid_prep',
    stageTicksLeft: ticks,
    stageTicksTotal: ticks,
    startedTick: ctx.totalTicks,
    startedPaceYear: ctx.paceYear,
    readinessScore: readiness.score,
    investCount: 0,
    visitorsGenerated: 0,
    issues: readiness.issues,
  };
  ctx.activeCivicSpectacle = sp;
  ctx.addChronicle(
    `${def.icon} BID LAUNCHED: ${civ.name} opened preparations for "${def.title}" (Readiness ${readiness.score}/100)!`,
    'good',
    civ.capital ?? undefined
  );
  return { ok: true, message: `Opened bid for ${def.title}!`, spectacle: sp };
}

export function investCivicSpectacle(
  ctx: WorldContext,
  mode: 'gold' | 'faith' = 'gold'
): { ok: boolean; message: string } {
  const sp = ctx.activeCivicSpectacle;
  if (!sp) return { ok: false, message: 'No World’s Fair or City Games is active.' };
  if (sp.stage !== 'bid_prep' && sp.stage !== 'buildout') {
    return {
      ok: false,
      message: `Investments can only be made during ${CIVIC_SPECTACLE_STAGE_LABELS.bid_prep} or ${CIVIC_SPECTACLE_STAGE_LABELS.buildout}.`,
    };
  }
  const def = CIVIC_SPECTACLE_DEFS[sp.kind];
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive) return { ok: false, message: 'City is inactive.' };
  if (!ctx.infiniteMana && sp.investCount >= 3) {
    return { ok: false, message: `Maximum 3 preparation surges already invested in "${sp.title}".` };
  }
  if (mode === 'gold') {
    if (!ctx.infiniteMana && civ.gold < def.investGoldCost) {
      return { ok: false, message: `Need ${def.investGoldCost}🪙 Gold to sponsor ${sp.title}.` };
    }
    if (!ctx.infiniteMana) civ.gold -= def.investGoldCost;
  } else {
    if (!ctx.infiniteMana && !ctx.spendFaith(def.investFaithCost)) {
      return { ok: false, message: `Need ${def.investFaithCost}⚡ Faith to bless ${sp.title}.` };
    }
  }
  sp.investCount += 1;
  const readiness = evaluateSpectacleReadiness(ctx, civ, sp.kind, sp.investCount);
  sp.readinessScore = readiness.score;
  sp.issues = readiness.issues;
  ctx.addChronicle(
    `${def.icon} ${civ.name} sponsored "${sp.title}" preparations (Readiness ${sp.readinessScore}/100).`,
    'good',
    civ.capital ?? undefined
  );
  return { ok: true, message: `Boosted "${sp.title}" readiness to ${sp.readinessScore}/100!` };
}

export function stepCivicSpectacleTick(
  ctx: WorldContext,
  sys?: CitySystemsReport
): ActiveCivicSpectacle | null {
  const sp = ctx.activeCivicSpectacle;
  if (!sp) return null;
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive) {
    ctx.activeCivicSpectacle = null;
    return null;
  }

  const def = CIVIC_SPECTACLE_DEFS[sp.kind];
  const readiness = evaluateSpectacleReadiness(ctx, civ, sp.kind, sp.investCount, sys);
  sp.readinessScore = readiness.score;
  sp.issues = readiness.issues;

  if (sp.stage === 'main_event') {
    const total = Math.max(4, sp.stageTicksTotal || CIVIC_SPECTACLE_STAGE_TICKS.main_event);
    const elapsed = Math.max(0, total - sp.stageTicksLeft);
    const beatLen = Math.max(1, Math.floor(total / 4));
    const isBeatStart = elapsed === 0 || elapsed === beatLen || elapsed === beatLen * 2 || elapsed === beatLen * 3;
    const waveVisitors = Math.round((8 + sp.readinessScore * 0.35) * (isBeatStart ? 3.5 : 1));
    const waveGold = Number(((2.8 + sp.readinessScore * 0.06) * (isBeatStart ? 2.5 : 1)).toFixed(2));
    const waveLore = Math.round((1 + sp.readinessScore * 0.03) * (isBeatStart ? 3 : 1));
    sp.visitorsGenerated += waveVisitors;
    civ.gold += waveGold;
    civ.knowledge += waveLore;
    if (isBeatStart && elapsed > 0) {
      const beatName = getCivicSpectacleSubEventLabel(sp);
      if (beatName) {
        ctx.addChronicle(
          `${def.icon} ${def.title}: "${beatName}" draws crowds (+${waveVisitors} visitors, +${waveGold.toFixed(0)}🪙)!`,
          'good',
          civ.capital ?? undefined
        );
      }
    }
    if (civ.capital && ctx.totalTicks % 4 === 0) {
      ctx.spawnEffect({
        type: 'fireworks',
        x: civ.capital.x + 0.5,
        y: civ.capital.y + 0.5,
        timer: 1.8,
        maxTimer: 1.8,
        color: sp.kind === 'worlds_fair' ? '#38bdf8' : '#facc15',
      });
    }
  }

  sp.stageTicksLeft = Math.max(0, sp.stageTicksLeft - 1);
  if (sp.stageTicksLeft > 0) return sp;

  const idx = CIVIC_SPECTACLE_STAGE_ORDER.indexOf(sp.stage);
  if (idx >= 0 && idx < CIVIC_SPECTACLE_STAGE_ORDER.length - 1) {
    const nextStage = CIVIC_SPECTACLE_STAGE_ORDER[idx + 1];
    sp.stage = nextStage;
    sp.stageTicksTotal = CIVIC_SPECTACLE_STAGE_TICKS[nextStage];
    sp.stageTicksLeft = CIVIC_SPECTACLE_STAGE_TICKS[nextStage];
    ctx.addChronicle(
      `${def.icon} ${def.title.toUpperCase()} — Stage: ${CIVIC_SPECTACLE_STAGE_LABELS[nextStage]} (Readiness ${sp.readinessScore}/100)!`,
      'info',
      civ.capital ?? undefined
    );
    return sp;
  }

  // Finalize Legacy & Award Trophy
  const tier = spectacleTierForScore(sp.readinessScore);
  const goldAward = tier === 'gold' ? 180 : tier === 'silver' ? 110 : 60;
  const loreAward = tier === 'gold' ? 60 : tier === 'silver' ? 35 : 18;
  const faithAward = tier === 'gold' ? 30 : tier === 'silver' ? 18 : 10;

  civ.gold += goldAward;
  civ.knowledge += loreAward;
  civ.regionalTrophies = (civ.regionalTrophies ?? 0) + 1;
  civ.mayorApproval = Math.min(100, (civ.mayorApproval ?? 65) + (tier === 'gold' ? 8 : tier === 'silver' ? 5 : 3));
  ctx.addFaith(faithAward);

  upsertCharterBuff(civ, {
    id: sp.kind === 'worlds_fair' ? 'worlds_fair_legacy' : 'city_games_legacy',
    label: `${def.icon} ${tier.toUpperCase()} ${def.title} Legacy`,
    remainingTicks: 96,
    goldMult: tier === 'gold' ? 1.15 : 1.08,
    transitBoost: 10,
    healthBonus: sp.kind === 'city_games' ? 4 : 2,
  });

  if (sp.kind === 'worlds_fair') {
    if (!ctx.resolvedDilemmaIds) ctx.resolvedDilemmaIds = [];
    if (!ctx.resolvedDilemmaIds.includes('worlds_fair:hosted')) {
      ctx.resolvedDilemmaIds.push('worlds_fair:hosted');
    }
  }

  if (!ctx.completedCivicSpectacles) ctx.completedCivicSpectacles = [];
  ctx.completedCivicSpectacles.push({
    id: sp.id,
    kind: sp.kind,
    title: sp.title,
    completedPaceYear: ctx.paceYear,
    tier,
    readinessScore: sp.readinessScore,
    visitorsTotal: sp.visitorsGenerated,
  });
  if (ctx.completedCivicSpectacles.length > 24) {
    ctx.completedCivicSpectacles = ctx.completedCivicSpectacles.slice(-24);
  }

  ctx.addChronicle(
    `🏆 ${def.title} Concluded with a ${tier.toUpperCase()} Legacy! Drew ${sp.visitorsGenerated} visitors (+${goldAward}🪙, +${loreAward} Lore, +${faithAward}⚡).`,
    'good',
    civ.capital ?? undefined
  );
  ctx.activeCivicSpectacle = null;
  return null;
}
