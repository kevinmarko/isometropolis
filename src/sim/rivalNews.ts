import type { Civilization } from '../types.ts';
import { CALENDAR_DEFAULTS, describeCalendarSpan } from './calendar.ts';
import { eraWeight } from './constants.ts';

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
  /** War headlines (optional so old saves load). Army march bookkeeping per `${marchingCivId}:${enemyId}`. */
  armies?: Record<string, ArmyNewsEntry>;
  /** Tick of the last "war drags on" line per war, keyed by sorted pair `${lowId}:${highId}`. */
  warMark?: Record<string, number>;
  /** Last announced rival festival/parade event id per rival civ id (optional so old saves load). */
  festivalSeen?: Record<number, number>;
}

export interface ArmyNewsEntry {
  marching: boolean;
  /** Tick the current march was first seen. */
  since: number;
  lastMarchTick?: number;
  lastBackTick?: number;
}

/** What the news needs to know about an AI civ's field army (see `getAiCampaignInfo`). */
export interface CampaignView {
  enemyId: number;
  memberIds: number[];
  routeFound: boolean;
}

export interface RivalNewsWorld {
  civs: Civilization[];
  chosenCivId: number;
  totalTicks: number;
  /**
   * Pace (gameplay) year length (WorldState.paceYearTicks), for telling war lengths in the years shown on the HUD.
   * Default: CALENDAR_DEFAULTS.paceYearTicks.
   */
  paceYearTicks?: number;
  rivalNews?: RivalNewsState;
  /** Active city events (used to announce rival festivals/parades). */
  events?: ReadonlyArray<import('../types.ts').CityEvent>;
  /** Field army of an AI civ, when it has one (WorldState.campaignInfo). Omitted in minimal worlds. */
  campaignInfo?(civId: number): CampaignView | null;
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
/** An army only counts as "marching" with at least this many units on a found land route. */
export const ARMY_MIN_UNITS = 3;
/** Min ticks between march headlines (and between "driven back" headlines) for the same army. */
export const ARMY_NEWS_COOLDOWN = 40;
/** A march must have lasted this long before its end counts as "driven back". */
export const ARMY_MIN_MARCH_TICKS = 6;
/** Ticks between "the war drags on" lines for one war (6 pace years; the line names the length in calendar words). */
export const WAR_DRAG_INTERVAL = 72;

/** Simple comparable score: people, era, knowledge, towns, wonder. */
export function rivalScore(civ: Civilization): number {
  const era = eraWeight(Math.max(1, civ.era));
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

const ROMAN = ['', 'I', 'II', 'III'];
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

function warTargetName(c: Civilization, player: Civilization): string {
  return c.id === player.id ? 'you' : c.name;
}

/**
 * Armies on the march, armies driven back and long wars. Declarations, treaties, vassalage and the 25-tile alert for
 * the player's cities are already written by aiRivalry.ts/warfare.ts, so they are not repeated here.
 */
function collectWarNews(
  world: RivalNewsWorld,
  st: RivalNewsState,
  rivals: Civilization[],
  player: Civilization,
  tick: number,
  seeding: boolean,
  cands: Candidate[]
): void {
  const armies = (st.armies ??= {});
  const marks = (st.warMark ??= {});
  const byId = new Map(world.civs.map((c) => [c.id, c]));
  const seenArmyKeys = new Set<string>();
  const seenWars = new Set<string>();

  for (const ai of rivals) {
    // Field armies
    const info = world.campaignInfo?.(ai.id) ?? null;
    const enemy = info ? byId.get(info.enemyId) : undefined;
    const active =
      !!info && !!enemy && enemy.isAlive && info.routeFound && info.memberIds.length >= ARMY_MIN_UNITS &&
      ai.relations[info.enemyId] === 'war';
    const key = active ? `${ai.id}:${info!.enemyId}` : null;
    if (key) seenArmyKeys.add(key);
    // A march that ended (other target, fizzled, wiped out): find its entry.
    for (const k of Object.keys(armies)) {
      if (!k.startsWith(`${ai.id}:`) || k === key || !armies[k].marching) continue;
      const entry = armies[k];
      const foe = byId.get(Number(k.split(':')[1]));
      const stillWar = !!foe && foe.isAlive && ai.relations[foe.id] === 'war';
      const commitBack = () => {
        entry.marching = false;
        entry.lastBackTick = tick;
      };
      const cooled = entry.lastBackTick === undefined || tick - entry.lastBackTick >= ARMY_NEWS_COOLDOWN;
      if (!seeding && stillWar && foe && tick - entry.since >= ARMY_MIN_MARCH_TICKS && cooled) {
        cands.push({
          text: `${ai.name}'s army was driven back from ${foe.id === player.id ? 'your lands' : foe.name}.`,
          severity: foe.id === player.id ? 'good' : 'info',
          focus: foe.capital ?? undefined,
          commit: commitBack,
        });
      } else entry.marching = false;
    }
    if (key && info && enemy) {
      const entry = (armies[key] ??= { marching: false, since: tick });
      if (!entry.marching) {
        const units = info.memberIds.length;
        const cooled = entry.lastMarchTick === undefined || tick - entry.lastMarchTick >= ARMY_NEWS_COOLDOWN;
        const commit = () => {
          entry.marching = true;
          entry.since = tick;
          entry.lastMarchTick = tick;
        };
        if (!seeding && cooled) {
          cands.push({
            text: `${ai.name}'s army (${units} units) is marching on ${enemy.id === player.id ? 'your realm' : enemy.name}.`,
            severity: enemy.id === player.id ? 'warn' : 'info',
            focus: ai.capital ?? undefined,
            commit,
          });
        } else {
          entry.marching = true;
          if (seeding) entry.since = tick;
        }
      }
    }

    // Long wars (one line per war, from whichever side has a record first)
    for (const k of Object.keys(ai.aiRivalry?.wars ?? {})) {
      const otherId = Number(k);
      const rec = ai.aiRivalry!.wars[otherId];
      const other = byId.get(otherId);
      if (!rec || !other || !other.isAlive || ai.relations[otherId] !== 'war') continue;
      const pair = `${Math.min(ai.id, otherId)}:${Math.max(ai.id, otherId)}`;
      if (seenWars.has(pair)) continue;
      seenWars.add(pair);
      const mark = marks[pair];
      if (mark === undefined) {
        marks[pair] = seeding ? tick : rec.startTick;
        continue;
      }
      if (seeding || tick - mark < WAR_DRAG_INTERVAL) continue;
      // In pace (gameplay) years, the year shown on the HUD.
      const span = describeCalendarSpan(tick - rec.startTick, world.paceYearTicks ?? CALENDAR_DEFAULTS.paceYearTicks);
      const involvesPlayer = other.id === player.id;
      cands.push({
        text: involvesPlayer
          ? `Your war with ${ai.name} has dragged on for ${span}.`
          : `The war between ${ai.name} and ${warTargetName(other, player)} has dragged on for ${span}.`,
        severity: involvesPlayer ? 'warn' : 'info',
        focus: ai.capital ?? undefined,
        commit: () => {
          marks[pair] = tick;
        },
      });
    }
  }
  // Forget wars and armies that are over so a later war starts fresh.
  for (const k of Object.keys(marks)) if (!seenWars.has(k)) delete marks[k];
  for (const k of Object.keys(armies)) {
    if (!seenArmyKeys.has(k) && !armies[k].marching && tick - Math.max(armies[k].lastBackTick ?? 0, armies[k].lastMarchTick ?? 0) > ARMY_NEWS_COOLDOWN * 2) {
      delete armies[k];
    }
  }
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

  collectWarNews(world, st, rivals, player, tick, seeding, cands);

  // Rival city festivals & parades (announced once per event id with a jump-to focus tile)
  if (!seeding && world.events && world.events.length > 0) {
    const festSeen = (st.festivalSeen ??= {});
    for (const ai of rivals) {
      const ev = world.events.find(
        (e) => e.civId === ai.id && (e.phase === 'arriving' || e.phase === 'live')
      );
      if (!ev || festSeen[ai.id] === ev.id) continue;
      cands.push({
        text: `🎉 ${ai.name} is celebrating ${ev.title}!`,
        severity: 'good',
        focus: { x: ev.x, y: ev.y },
        commit: () => {
          festSeen[ai.id] = ev.id;
        },
      });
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
