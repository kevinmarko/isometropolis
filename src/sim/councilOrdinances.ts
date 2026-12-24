/**
 * Mayor's Council ordinance dilemmas.
 *
 * Now and then the Council puts a civic question to the Mayor: a congested core asks about Congestion Pricing, a smoggy
 * skyline about a Green Roof Mandate, and so on. The question is an ordinary `CivicDilemma` (kind 'ordinance'), so it
 * appears in the same Council modal as the other dilemmas and is resolved through `WorldState.resolveCivicDilemma`.
 * Enacting one turns on the matching ordinance (the same switch as City Hall > Municipal Ordinances), which carries a
 * real running cost and a real side effect (see `ORDINANCE_DEFS` in citySystems.ts).
 *
 * No new saved state: a dilemma that has been answered is already recorded in `resolvedDilemmaIds`, and the id carries
 * the pace year it was asked in, so the spacing between questions is read back from that list.
 */
import type { CitySystemsReport } from './citySystems.ts';
import { ORDINANCE_DEFS } from './citySystems.ts';
import { isCouncilBusy } from './councilQueue.ts';
import type { CityOrdinanceId, CivicDilemma, Civilization, WorldContext } from '../types.ts';

/** The ordinances the Council raises on its own. (The older five stay a City Hall switch only.) */
export type CouncilOrdinanceId = 'congestion_pricing' | 'green_roof_mandate' | 'nightlife_24h' | 'historic_zone';
export const COUNCIL_ORDINANCE_ORDER: readonly CouncilOrdinanceId[] = [
  'congestion_pricing',
  'green_roof_mandate',
  'nightlife_24h',
  'historic_zone',
];

/** Pace years between two ordinance questions. */
export const ORDINANCE_DILEMMA_SPACING_YEARS = 4;
/** The Council raises nothing for a city smaller than this. */
export const ORDINANCE_MIN_POP = 40;
/** Gold the Mayor pays up front to enact one (on top of its upkeep). */
export const ORDINANCE_ENACT_COST = 25;

const ID_PREFIX = 'ordinance:';

export function ordinanceDilemmaId(id: CityOrdinanceId, paceYear: number): string {
  return `${ID_PREFIX}${id}:${paceYear}`;
}

/** The year the last ordinance question was asked, from the answered-dilemma list (-Infinity if none). */
export function lastOrdinanceDilemmaYear(resolved: readonly string[] | undefined): number {
  let last = Number.NEGATIVE_INFINITY;
  for (const rid of resolved ?? []) {
    if (!rid.startsWith(ID_PREFIX)) continue;
    const year = Number(rid.slice(rid.lastIndexOf(':') + 1));
    if (Number.isFinite(year) && year > last) last = year;
  }
  return last;
}

interface OrdinanceOffer {
  id: CouncilOrdinanceId;
  title: string;
  blurb: (year: number) => string;
  /** Why it is on the table right now. Null when the city has no reason to ask. */
  reason: (civ: Civilization, sys: CitySystemsReport | undefined) => string | null;
  tradeoff: string;
}

const OFFERS: Record<CouncilOrdinanceId, OrdinanceOffer> = {
  congestion_pricing: {
    id: 'congestion_pricing',
    title: 'Congestion Pricing Proposal',
    blurb: (y) => `In Year ${y}, the downtown commute has become a daily crawl. Traffic engineers propose charging vehicles to enter the core at peak hours.`,
    reason: (_civ, sys) => (sys && sys.avgTraffic >= 45 ? `average traffic is ${sys.avgTraffic}` : null),
    tradeoff: 'Less street load and toll income, but Commuters will resent the charge.',
  },
  green_roof_mandate: {
    id: 'green_roof_mandate',
    title: 'Green Roof Mandate',
    blurb: (y) => `In Year ${y}, the skyline sits under a haze. Ecologists ask that every new building carry a planted roof.`,
    reason: (_civ, sys) => (sys && sys.avgPollution >= 22 ? `average smog is ${sys.avgPollution}` : null),
    tradeoff: 'Cleaner air and higher Land Value, at a steep running cost that Merchants dislike.',
  },
  nightlife_24h: {
    id: 'nightlife_24h',
    title: '24-Hour Nightlife District',
    blurb: (y) => `In Year ${y}, club owners and street vendors petition to keep the entertainment quarter open all night.`,
    reason: (civ) => (civ.era >= 2 && civ.population >= 60 ? 'the city is big enough for a night economy' : null),
    tradeoff: 'More retail and livelier nights, but crime rises and neighbours lose sleep.',
  },
  historic_zone: {
    id: 'historic_zone',
    title: 'Historic Preservation Zone',
    blurb: (y) => `In Year ${y}, residents ask the Council to landmark the older streets before the cranes arrive.`,
    reason: (civ) => (civ.population >= 50 && civ.era >= 2 ? 'old streets are worth saving' : null),
    tradeoff: 'Old buildings are protected and heritage tourism grows, but redevelopment slows.',
  },
};

/**
 * Returns the next ordinance question for the Mayor, or null. Cheap gates first: it runs on every macro tick but does
 * its real work on at most one tick in 12, and never while another dilemma is open.
 */
export function evaluateOrdinanceDilemma(
  ctx: WorldContext,
  civ: Civilization,
  sys: CitySystemsReport | undefined
): CivicDilemma | null {
  if (!civ.isAlive || isCouncilBusy(ctx.activeDilemma) || ctx.totalTicks % 12 !== 0) return null;
  if (civ.population < ORDINANCE_MIN_POP) return null;
  // A scenario's opening year is for getting going, not for ballot questions.
  const sc = ctx.activeScenario;
  if (sc && ctx.paceYear <= sc.startYear) return null;
  if (ctx.paceYear - lastOrdinanceDilemmaYear(ctx.resolvedDilemmaIds) < ORDINANCE_DILEMMA_SPACING_YEARS) return null;

  const ordinances = civ.ordinances;
  // Rotate the starting point with the year so the same question is not always asked first.
  const start = ctx.paceYear % COUNCIL_ORDINANCE_ORDER.length;
  for (let k = 0; k < COUNCIL_ORDINANCE_ORDER.length; k++) {
    const id = COUNCIL_ORDINANCE_ORDER[(start + k) % COUNCIL_ORDINANCE_ORDER.length];
    if (ordinances?.[id]) continue;
    const offer = OFFERS[id];
    const why = offer.reason(civ, sys);
    if (!why) continue;
    const def = ORDINANCE_DEFS[id];
    return {
      id: ordinanceDilemmaId(id, ctx.paceYear),
      kind: 'ordinance',
      title: offer.title,
      description: `${offer.blurb(ctx.paceYear)} (Why now: ${why}.) ${offer.tradeoff}`,
      choices: [
        {
          id: `enact_${id}`,
          label: `Enact ${def.label}`,
          goldCost: ORDINANCE_ENACT_COST,
          summary: `Spend ${ORDINANCE_ENACT_COST}🪙 now, plus upkeep. ${def.summary}`,
          ordinanceId: id,
          factionDeltas: ORDINANCE_ENACT_FACTIONS[id] ?? {},
        },
        {
          id: `decline_${id}`,
          label: 'Table the Proposal',
          summary: 'Do nothing. The Council will not ask again for a few years.',
        },
      ],
    };
  }
  return null;
}

/** Immediate goodwill shifts for voting it in, on top of the lasting ones from the ordinance itself. */
const ORDINANCE_FACTIONS: Partial<Record<CityOrdinanceId, Partial<Record<'merchants' | 'commuters' | 'ecologists' | 'clergy', number>>>> = {
  congestion_pricing: { commuters: -4, ecologists: 4 },
  green_roof_mandate: { ecologists: 5, merchants: -2 },
  nightlife_24h: { merchants: 4, clergy: -4 },
  historic_zone: { clergy: 3, merchants: -2 },
  seismic_code: { commuters: 2, ecologists: 1, merchants: -1 },
};
const ORDINANCE_ENACT_FACTIONS = ORDINANCE_FACTIONS;
