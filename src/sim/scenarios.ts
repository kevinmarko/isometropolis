import {
  ActiveScenarioState,
  MAP_SIZE,
  MapPreset,
  ScenarioId,
  ScenarioObjective,
  WorldContext,
} from '../types.ts';
import { SCENARIO_PACE_YEAR_TICKS, formatTicksAsRealTime, ticksUntilPaceYear } from './calendar.ts';

export interface ScenarioDef {
  id: ScenarioId;
  title: string;
  preset: MapPreset;
  seed: number;
  /**
   * Time limit in pace-clock years (12 macro ticks each, sim/calendar.ts), not calendar years: a 12-year scenario
   * lasts 144 ticks (~3 min 15 s at 1x) whatever the calendar year length. `startYear` / `deadlineYear` on the
   * active scenario are pace-clock years as well.
   */
  durationYears: number;
  summary: string;
  startingGoldBonus: number;
}

export const SCENARIO_DEFS: Record<ScenarioId, ScenarioDef> = {
  gridlock_bay: {
    id: 'gridlock_bay',
    title: 'Gridlock Bay Commute Rescue',
    preset: 'twin_continents',
    seed: 4412,
    durationYears: 12,
    summary: 'Heavy traffic chokes the bayfronts. Reach Pop 65+, achieve ≥25% Mass Transit Share, and keep Avg Commute ≤ 14 min.',
    startingGoldBonus: 260,
  },
  twin_peaks_pass: {
    id: 'twin_peaks_pass',
    title: 'Twin Peaks Tunnel & Viaduct Link',
    preset: 'living_pantheon',
    seed: 7811,
    durationYears: 15,
    summary: 'Carve mountain bores or viaducts to connect rival valleys: Build ≥2 Tunnels/Bridges, link ≥2 Transit Lines, reach Pop 60+.',
    startingGoldBonus: 320,
  },
  archipelago_logistics: {
    id: 'archipelago_logistics',
    title: 'Archipelago Freight & Ferry Web',
    preset: 'archipelago_realms',
    seed: 9103,
    durationYears: 14,
    summary: 'Span island straits with Passenger Ferries & Freight Rail: establish 1+ Ferry Line, reach Freight Share ≥20%, and build a 400🪙 Treasury Reserve.',
    startingGoldBonus: 300,
  },
  caldera_recovery: {
    id: 'caldera_recovery',
    title: 'Caldera Green Renewal',
    preset: 'volcanic_caldera',
    seed: 5509,
    durationYears: 16,
    summary: 'Reclaim volcanic plains with clean power and parks: reach Citizen Health ≥82%, Avg Smog ≤22, and Pop 55+.',
    startingGoldBonus: 340,
  },
};

export const SCENARIO_ORDER: readonly ScenarioId[] = [
  'gridlock_bay',
  'twin_peaks_pass',
  'archipelago_logistics',
  'caldera_recovery',
];

export function initScenarioOnWorld(ctx: WorldContext, scenarioId: ScenarioId): ActiveScenarioState {
  const def = SCENARIO_DEFS[scenarioId];
  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (chosen) {
    chosen.gold += def.startingGoldBonus;
    chosen.era = Math.max(chosen.era, 2) as typeof chosen.era;
  }

  // Scenario terrain sculpting flavor
  if (scenarioId === 'twin_peaks_pass' && chosen?.capital) {
    const ridgeX = Math.min(MAP_SIZE - 13, chosen.capital.x + 8);
    for (let y = Math.max(12, chosen.capital.y - 12); y <= Math.min(MAP_SIZE - 13, chosen.capital.y + 12); y++) {
      for (let x = ridgeX; x <= ridgeX + 2; x++) {
        const t = ctx.tiles[y]?.[x];
        if (t && t.structure === 'none') {
          t.elevation = 3;
          t.terrain = 'mountain';
          t.zone = 'none';
          t.zoneDensity = 1;
          t.lavaAge = 0;
          if (t.resourceNode !== 'stone' && t.resourceNode !== 'gold_ore') {
            t.resourceNode = 'none';
            t.resourceAmount = 0;
          }
        }
      }
    }
  } else if (scenarioId === 'caldera_recovery' && chosen?.capital) {
    const vx = Math.min(MAP_SIZE - 13, chosen.capital.x + 7);
    const vy = chosen.capital.y;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const t = ctx.tiles[vy + dy]?.[vx + dx];
        if (t && t.structure === 'none') {
          const isLava = Math.abs(dx) <= 1 && Math.abs(dy) <= 1;
          t.terrain = isLava ? 'lava' : 'scorched';
          t.elevation = 2;
          t.lavaAge = isLava ? 12 : 0;
          t.zone = 'none';
          t.zoneDensity = 1;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
        }
      }
    }
  }

  const state: ActiveScenarioState = {
    id: scenarioId,
    title: def.title,
    startYear: ctx.paceYear,
    deadlineYear: ctx.paceYear + def.durationYears,
    completed: false,
    failed: false,
    objectives: [],
  };
  ctx.activeScenario = state;
  evaluateScenarioProgress(ctx);
  ctx.addChronicle(
    `Scenario Started: ${def.title} (time limit ${scenarioDurationLabel(def)}).`,
    'info',
    chosen?.capital ?? undefined
  );
  return state;
}

export function evaluateScenarioProgress(ctx: WorldContext): ActiveScenarioState | null {
  const sc = ctx.activeScenario;
  if (!sc || sc.completed || sc.failed) return sc ?? null;
  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (!chosen) return sc;

  const stats = chosen.commuteStats ?? ctx.commuteStatsByCiv?.get(chosen.id);
  const civLines = ctx.transitLines.filter((l) => l.civId === chosen.id);
  const ms = stats?.modeSplitPct;
  const transitShare = ms
    ? (ms.bus ?? 0) + (ms.tram ?? 0) + (ms.subway ?? 0) + (ms.rail ?? 0) + (ms.ferry ?? 0) + (ms.park_and_ride ?? 0)
    : 0;

  let tunnelOrBridgeCount = 0;
  const seenLinkGroups = new Set<string>();
  const visitedUnGrouped = new Set<number>();
  const h = ctx.tiles.length;
  const w = ctx.tiles[0]?.length ?? 0;
  const isSpanTile = (t: typeof ctx.tiles[0][0] | undefined): boolean =>
    Boolean(
      t &&
        t.ownerCivId === chosen.id &&
        (t.tunnelTube || t.structure === 'bridge' || t.elevatedDeck?.kind === 'highway')
    );

  let smogSum = 0;
  let landCnt = 0;
  for (let y = 0; y < h; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (t.ownerCivId === chosen.id) {
        if (isSpanTile(t)) {
          if (t.tunnelTube) {
            const key = `tun:${t.tunnelTube.groupId}`;
            if (!seenLinkGroups.has(key)) {
              seenLinkGroups.add(key);
              tunnelOrBridgeCount++;
            }
          } else if (t.bridgeGroupId !== undefined) {
            const key = `brg:${t.bridgeGroupId}`;
            if (!seenLinkGroups.has(key)) {
              seenLinkGroups.add(key);
              tunnelOrBridgeCount++;
            }
          } else {
            const idx = y * w + x;
            if (!visitedUnGrouped.has(idx)) {
              tunnelOrBridgeCount++;
              const q = [idx];
              visitedUnGrouped.add(idx);
              while (q.length > 0) {
                const cur = q.pop()!;
                const cx = cur % w;
                const cy = (cur / w) | 0;
                for (const [dx, dy] of [
                  [1, 0],
                  [-1, 0],
                  [0, 1],
                  [0, -1],
                ]) {
                  const nx = cx + dx;
                  const ny = cy + dy;
                  if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                  const nIdx = ny * w + nx;
                  if (visitedUnGrouped.has(nIdx)) continue;
                  const nt = ctx.tiles[ny][nx];
                  if (isSpanTile(nt) && !nt.tunnelTube && nt.bridgeGroupId === undefined) {
                    visitedUnGrouped.add(nIdx);
                    q.push(nIdx);
                  }
                }
              }
            }
          }
        }
        if (t.elevation > 0) {
          landCnt++;
          smogSum += t.pollution ?? 0;
        }
      }
    }
  }
  const avgSmog = landCnt > 0 ? Math.round(smogSum / landCnt) : 0;

  let objs: ScenarioObjective[] = [];
  if (sc.id === 'gridlock_bay') {
    const avgMin = stats?.avgCommuteMin ?? 16;
    objs = [
      {
        id: 'pop',
        label: 'Population',
        currentText: `${chosen.population}`,
        targetText: '65',
        met: chosen.population >= 65,
        progressPct: Math.min(100, Math.round((chosen.population / 65) * 100)),
      },
      {
        id: 'transit',
        label: 'Mass Transit Share',
        currentText: `${transitShare}%`,
        targetText: '25%',
        met: transitShare >= 25,
        progressPct: Math.min(100, Math.round((transitShare / 25) * 100)),
      },
      {
        id: 'commute',
        label: 'Avg Commute ≤ 14m',
        currentText: `${avgMin}m`,
        targetText: '≤14m',
        met: avgMin <= 14,
        progressPct: avgMin <= 14 ? 100 : Math.max(15, Math.round((14 / Math.max(14, avgMin)) * 100)),
      },
    ];
  } else if (sc.id === 'twin_peaks_pass') {
    objs = [
      {
        id: 'links',
        label: 'Tunnels / Bridges',
        currentText: `${tunnelOrBridgeCount}`,
        targetText: '2',
        met: tunnelOrBridgeCount >= 2,
        progressPct: Math.min(100, Math.round((tunnelOrBridgeCount / 2) * 100)),
      },
      {
        id: 'lines',
        label: 'Active Transit Lines',
        currentText: `${civLines.length}`,
        targetText: '2',
        met: civLines.length >= 2,
        progressPct: Math.min(100, Math.round((civLines.length / 2) * 100)),
      },
      {
        id: 'pop',
        label: 'Population',
        currentText: `${chosen.population}`,
        targetText: '60',
        met: chosen.population >= 60,
        progressPct: Math.min(100, Math.round((chosen.population / 60) * 100)),
      },
    ];
  } else if (sc.id === 'archipelago_logistics') {
    const ferryCnt = civLines.filter((l) => l.mode === 'ferry').length;
    const fShare = stats?.freightRailSharePct ?? 0;
    objs = [
      {
        id: 'ferry',
        label: 'Ferry Lines',
        currentText: `${ferryCnt}`,
        targetText: '1',
        met: ferryCnt >= 1,
        progressPct: ferryCnt >= 1 ? 100 : 0,
      },
      {
        id: 'freight',
        label: 'Freight Rail Share',
        currentText: `${fShare}%`,
        targetText: '20%',
        met: fShare >= 20,
        progressPct: Math.min(100, Math.round((fShare / 20) * 100)),
      },
      {
        id: 'treasury',
        label: 'Treasury Reserve',
        currentText: `${Math.round(chosen.gold)}🪙`,
        targetText: '400🪙',
        met: chosen.gold >= 400,
        progressPct: Math.min(100, Math.round((chosen.gold / 400) * 100)),
      },
    ];
  } else {
    objs = [
      {
        id: 'health',
        label: 'Citizen Health',
        currentText: `${chosen.health}%`,
        targetText: '82%',
        met: chosen.health >= 82,
        progressPct: Math.min(100, Math.round((chosen.health / 82) * 100)),
      },
      {
        id: 'smog',
        label: 'Avg Smog ≤ 22',
        currentText: `${avgSmog}`,
        targetText: '≤22',
        met: avgSmog <= 22,
        progressPct: avgSmog <= 22 ? 100 : Math.max(10, Math.round((22 / Math.max(22, avgSmog)) * 100)),
      },
      {
        id: 'pop',
        label: 'Population',
        currentText: `${chosen.population}`,
        targetText: '55',
        met: chosen.population >= 55,
        progressPct: Math.min(100, Math.round((chosen.population / 55) * 100)),
      },
    ];
  }

  sc.objectives = objs;
  if (objs.every((o) => o.met)) {
    sc.completed = true;
    const yearsLeft = sc.deadlineYear - ctx.paceYear;
    sc.medal = yearsLeft >= 5 ? 'gold' : yearsLeft >= 2 ? 'silver' : 'bronze';
    ctx.addChronicle(
      `🏆 Scenario Victory! "${sc.title}" completed with ${sc.medal.toUpperCase()} Medal!`,
      'good',
      chosen.capital ?? undefined
    );
  } else if (ctx.paceYear > sc.deadlineYear) {
    sc.failed = true;
    ctx.addChronicle(`⏱️ Scenario Deadline reached on "${sc.title}".`, 'warn', chosen.capital ?? undefined);
  }
  return sc;
}

/** A scenario's time limit as real time at 1x speed, e.g. "3 min 14 s" (scenario worlds run 12-tick pace years). */
export function scenarioDurationLabel(def: Pick<ScenarioDef, 'durationYears'>): string {
  return formatTicksAsRealTime(def.durationYears * SCENARIO_PACE_YEAR_TICKS);
}

/**
 * Ticks left before the scenario deadline passes. The deadline fails once the pace clock is past `deadlineYear`,
 * i.e. at the start of pace year `deadlineYear + 1`.
 */
export function scenarioTicksLeft(
  ctx: Pick<WorldContext, 'paceYear' | 'paceMonth' | 'paceMonthTick' | 'paceYearTicks'>,
  sc: Pick<ActiveScenarioState, 'deadlineYear'>
): number {
  return ticksUntilPaceYear(ctx, sc.deadlineYear + 1);
}

/** HUD / news wording for the time left: "2 min 40 s left". */
export function scenarioTimeLeftLabel(
  ctx: Pick<WorldContext, 'paceYear' | 'paceMonth' | 'paceMonthTick' | 'paceYearTicks'>,
  sc: Pick<ActiveScenarioState, 'deadlineYear'>
): string {
  return `${formatTicksAsRealTime(scenarioTicksLeft(ctx, sc))} left`;
}
