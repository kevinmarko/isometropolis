import type { Civilization } from '../types.ts';

/**
 * Rivalry news: tells the player how they stand against the AI civs.
 * Emits a few well-spaced chronicle lines (milestone races, overtakes,
 * new towns, yearly standings). All bookkeeping lives in RivalNewsState,
 * which is plain JSON so it can ride along in save snapshots.
 */

export type RivalSide = 'ai' | 'player' | 'none';

export interface RivalNewsState {
  /** Highest era already accounted for, per AI civ id. */
  eraSeen: Record<number, number>;
  /** Wonder completions already accounted for (civ ids). */
  wonderSeen: number[];
  /** Town counts last observed, per AI civ id. */
  townsSeen: Record<number, number>;
  /** Who currently leads, keyed `${civId}:${metric}`. */
  lead: Record<string, RivalSide>;
  /** Tick of the last lead flip announced, same keys. */
  leadTick: Record<string, number>;
  lastStandingsTick: number;
}

export interface RivalNewsWorld {
  civs: Civilization[];
  chosenCivId: number;
  totalTicks: number;
  rivalNews?: RivalNewsState;
  addChronicle(
    text: string,
    severity?: 'info' | 'good' | 'warn' | 'urgent',
    focusTile?: { x: number; y: number }
  ): void;
}

export interface RivalStanding {
  civId: number;
  name: string;
  score: number;
  isPlayer: boolean;
}

/** Ticks between standings lines (~54 s at normal speed). At 12 they were a third of the chronicle and buried war news. */
export const STANDINGS_INTERVAL = 40;
export const OVERTAKE_MARGIN = 0.05;
export const OVERTAKE_COOLDOWN = 8;
export const MAX_ITEMS_PER_TICK = 2;
const MIN_POP_GAP = 25;

/** Simple comparable score: people, era, knowledge, towns, wonder. */
export function rivalScore(civ: Civilization): number {
  const era = Math.max(1, civ.era);
  return Math.round(
    Math.max(0, civ.population) +
      400 * (era - 1) +
      Math.max(0, civ.knowledge) * 0.25 +
      120 * (civ.cities?.length ?? 0) +
      (civ.wonderBuilt ? 500 : 0)
  );
}

export function getRivalStandings(world: Pick<RivalNewsWorld, 'civs' | 'chosenCivId'>): RivalStanding[] {
  const list: RivalStanding[] = [];
  for (const c of world.civs) {
    if (!c.isAlive) continue;
    const isPlayer = c.id === world.chosenCivId;
    list.push({ civId: c.id, name: isPlayer ? 'You' : c.name, score: rivalScore(c), isPlayer });
  }
  list.sort((a, b) => b.score - a.score || Number(b.isPlayer) - Number(a.isPlayer) || a.civId - b.civId);
  return list;
}

export function formatStandingsLine(standings: RivalStanding[]): string {
  return (
    'Standings: ' +
    standings.map((s, i) => `${i + 1}. ${s.name} ${s.score.toLocaleString('en-US')}`).join(' · ')
  );
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const ageName = (era: number): string => `Age ${ROMAN[era] ?? era}`;

export function createRivalNewsState(): RivalNewsState {
  return { eraSeen: {}, wonderSeen: [], townsSeen: {}, lead: {}, leadTick: {}, lastStandingsTick: 0 };
}

/** Returns null when inside the hysteresis band (keep previous side). */
function sideFor(ai: number, player: number, minGap: number): RivalSide | null {
  if (ai > player * (1 + OVERTAKE_MARGIN) && ai - player >= minGap) return 'ai';
  if (player > ai * (1 + OVERTAKE_MARGIN) && player - ai >= minGap) return 'player';
  return null;
}

interface Candidate {
  text: string;
  severity: 'info' | 'good' | 'warn' | 'urgent';
  focus?: { x: number; y: number };
  commit: () => void;
}

/** Call once per world tick after civs are stepped. */
export function stepRivalNews(world: RivalNewsWorld): void {
  const player = world.civs.find((c) => c.id === world.chosenCivId);
  const rivals = world.civs.filter((c) => c.isAlive && c.id !== world.chosenCivId);
  if (!player || !player.isAlive || rivals.length === 0) return;

  const seeding = !world.rivalNews;
  const st = (world.rivalNews ??= createRivalNewsState());
  const tick = world.totalTicks;
  const cands: Candidate[] = [];

  for (const ai of rivals) {
    // Era races
    const seenEra = st.eraSeen[ai.id];
    if (seenEra === undefined || ai.era > seenEra) {
      const era = ai.era;
      const commit = () => {
        st.eraSeen[ai.id] = era;
      };
      if (!seeding && seenEra !== undefined && player.era < era) {
        cands.push({
          text: `${ai.name} reached ${ageName(era)} before you.`,
          severity: 'warn',
          focus: ai.capital ?? undefined,
          commit,
        });
      } else commit();
    }

    // Wonder race
    if (ai.wonderBuilt && !st.wonderSeen.includes(ai.id)) {
      const commit = () => {
        st.wonderSeen.push(ai.id);
      };
      if (!seeding && !player.wonderBuilt) {
        cands.push({
          text: `${ai.name} completed its Pantheon Wonder first. The glory is theirs, but you can still raise your own.`,
          severity: 'warn',
          focus: ai.capital ?? undefined,
          commit,
        });
      } else commit();
    }

    // Overtakes: population and territory (towns)
    const metrics: Array<[string, number, number, number, string]> = [
      ['pop', ai.population, player.population, MIN_POP_GAP, 'population'],
      ['towns', ai.cities.length, player.cities.length, 1, 'territory'],
    ];
    for (const [metric, a, p, gap, label] of metrics) {
      const key = `${ai.id}:${metric}`;
      const prev = st.lead[key];
      const next = sideFor(a, p, gap);
      if (prev === undefined) {
        st.lead[key] = next ?? 'none';
        continue;
      }
      if (next === null || next === prev) continue;
      const last = st.leadTick[key];
      if (last !== undefined && tick - last < OVERTAKE_COOLDOWN) continue;
      cands.push({
        text:
          next === 'ai'
            ? `${ai.name} has overtaken you in ${label}.`
            : `You have overtaken ${ai.name} in ${label}.`,
        severity: next === 'ai' ? 'warn' : 'good',
        focus: (next === 'ai' ? ai.capital : player.capital) ?? undefined,
        commit: () => {
          st.lead[key] = next;
          st.leadTick[key] = tick;
        },
      });
    }

    // New towns
    const towns = ai.cities.length;
    const seenTowns = st.townsSeen[ai.id];
    if (seenTowns === undefined || towns !== seenTowns) {
      const commit = () => {
        st.townsSeen[ai.id] = towns;
      };
      if (!seeding && seenTowns !== undefined && towns > seenTowns) {
        cands.push({
          text: `${ai.name} founded a new town (${towns} in all).`,
          severity: 'info',
          focus: ai.cities[ai.cities.length - 1],
          commit,
        });
      } else commit();
    }
  }

  if (seeding) {
    st.lastStandingsTick = tick;
    return;
  }

  let emitted = 0;
  for (const c of cands) {
    if (emitted >= MAX_ITEMS_PER_TICK) break;
    c.commit();
    world.addChronicle(c.text, c.severity, c.focus);
    emitted++;
  }

  if (emitted < MAX_ITEMS_PER_TICK && tick - st.lastStandingsTick >= STANDINGS_INTERVAL) {
    st.lastStandingsTick = tick;
    world.addChronicle(formatStandingsLine(getRivalStandings(world)), 'info');
  }
}
