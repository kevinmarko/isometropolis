import type { WorldState } from '../engine.ts';
import { stepRivalNews } from '../rivalNews.ts';
import { MILESTONES, stepMilestonesTick } from '../milestones.ts';
import { evaluateElectionCampaignDilemma, getMayorMandateModifiers } from '../mayor.ts';
import { stepSeaLevelTick } from '../seaLevel.ts';
import { generateCitizenFeed } from '../citizenFeed.ts';
import { stepPeaceOffer } from '../peaceOffers.ts';
import { stepWarEconomyTick } from '../war/warEconomyTick.ts';
import { stepCivilizationsTickSteps } from '../civAi.ts';
import { tickSkybridges } from '../cleanTech/skybridge.ts';
import { tickEcoArcologies } from '../cleanTech/ecoArcology.ts';
import { tickAdaptiveReuse } from '../cleanTech/adaptiveReuse.ts';
import { getDeityModifiers } from '../pantheon.ts';
import { evaluateMilestoneDilemma, evaluateNeighborContracts } from '../regional.ts';
import { stepInvasionsTick, stepVassalTributeTick } from '../warfare.ts';
import { generateAdvisorPetition } from '../deals.ts';
import { stepDiplomacyAndCompetitionTick } from '../diplomacy.ts';
import { stepJointProjectsTick } from '../diplomacy/jointProjects.ts';
import {
  evaluateCivilizationFactions,
  evaluateReactiveCouncilCrisis,
  getCharterBuffModifiers,
  getFactionYieldModifiers,
  tickActiveCharterBuffs,
} from '../factions.ts';
import { generateCityHeadlines } from '../newsTicker.ts';
import { computeCreditRating, tickBondsForCiv } from '../finance.ts';
import { stepMacroEconomyTick, stepReserveFundTick } from '../macroFinance.ts';
import { evaluateColonyChartersTick } from '../envoysAndCharters.ts';
import { evaluateScenarioProgress } from '../scenarios.ts';
import { evaluateOrdinanceDilemma } from '../councilOrdinances.ts';
import { stepElementsTick } from '../elements.ts';
import { stepIncidentsTick } from '../incidents.ts';
import { stepBudgetTick } from '../budgetSystem.ts';
import { tickSpectacleAfterglows } from '../spectacles.ts';
import { stepEventsTick, triggerCityCelebration } from '../events.ts';
import { stepHappinessTick } from '../happiness.ts';
import { stepFishAndGameTick } from '../foodSources.ts';
import { stepHydroReservoirsTick } from '../hydro.ts';
import { recordHistoryMarker, recordHistorySample } from '../history.ts';
import { stepCityArcsTick } from '../arcs/index.ts';
import type { Civilization, FactionId } from '../../types.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface WorldTickHooks {
  advanceCalendars: () => void;
  computeDeityPerkTier: (civ: Civilization) => number;
  syncChosenPantheonState: () => void;
}

export function* runWorldTickSteps(
  world: WorldState,
  hooks: WorldTickHooks
): Generator<string, { eraAdvanced: boolean }, void> {
  world.pendingCitySystemsSync = false;
  world.totalTicks++;
  hooks.advanceCalendars();
  world.syncMaxFaith();

  const chosenPre = world.getChosenCiv();
  const chosenDeityMods = getDeityModifiers(
    chosenPre.deityAspect,
    chosenPre.deityPerkTier ?? 1,
    (chosenPre.festivalTimer ?? 0) > 0
  );
  const chosenCouncilFaithMult =
    getFactionYieldModifiers(chosenPre).faithMult *
    getCharterBuffModifiers(chosenPre).faithMult *
    getMayorMandateModifiers(chosenPre).faithMult;
  if (!world.infiniteMana) {
    world.addFaith(2.5 * chosenDeityMods.faithRateMult * chosenCouncilFaithMult);
  }

  world.macroCycle = stepMacroEconomyTick(world);
  stepElementsTick(world);
  stepFishAndGameTick(world); // [feat-resource-deposits-fish-game] shoals regrow; the fishing / hunting rates fold
  const { eraAdvanced, systemsByCiv } = yield* stepCivilizationsTickSteps(world);
  stepHydroReservoirsTick(world);
  world.syncMaxFaith();
  stepIncidentsTick(world);
  // [clean-tech-megaprojects] cheap per-tick upkeep; each scans only its own structures
  tickSkybridges(world);
  tickEcoArcologies(world);
  tickAdaptiveReuse(world);
  // [feat-budget-emergency]
  stepBudgetTick(world);
  // [/feat-budget-emergency]
  stepEventsTick(world);
  // [feat-war-economy] before happiness, so this tick's mood sees this tick's weariness
  stepWarEconomyTick(world);
  stepHappinessTick(world);
  stepVassalTributeTick(world);
  stepInvasionsTick(world, true);

  for (const civ of world.civs) {
    if (!civ.isAlive) continue;
    tickSpectacleAfterglows(civ);
    if ((civ.confidenceVoteCooldown ?? 0) > 0) {
      civ.confidenceVoteCooldown = Math.max(0, (civ.confidenceVoteCooldown ?? 0) - 1);
    }
    if (civ.concessionTaxCap && civ.concessionTaxCap.remainingTicks > 0) {
      const rem = civ.concessionTaxCap.remainingTicks - 1;
      civ.concessionTaxCap = rem > 0 ? { ...civ.concessionTaxCap, remainingTicks: rem } : null;
    }
    if ((civ.concessionCleanAirLockTicks ?? 0) > 0) {
      civ.concessionCleanAirLockTicks = Math.max(0, (civ.concessionCleanAirLockTicks ?? 0) - 1);
    }
    if (civ.deityAspect) {
      const tier = hooks.computeDeityPerkTier(civ);
      civ.deityPerkTier = Math.max(civ.deityPerkTier ?? 1, tier);
    }
    civ.deitySwitchCooldown = Math.max(0, (civ.deitySwitchCooldown ?? 0) - 1);
    if ((civ.festivalTimer ?? 0) > 0) {
      civ.health = clamp(civ.health + 1, 0, 100);
      civ.festivalTimer = Math.max(0, (civ.festivalTimer ?? 0) - 1);
      if (civ.festivalTimer === 0) {
        // the festival ends its own floats, and any float whose parade is already over; the floats of a parade that is
        // still under way ('parade:<id>') end with that parade
        for (const u of world.units) {
          if (u.civId !== civ.id || u.role !== 'parade_float') continue;
          const hosted = u.lineId?.startsWith('parade:') ?? false;
          if (
            !hosted ||
            !world.events.some((e) => e.kind === 'parade' && e.phase !== 'done' && 'parade:' + e.id === u.lineId)
          ) {
            u.hp = 0;
          }
        }
        world.units = world.units.filter((u) => !(u.civId === civ.id && u.role === 'parade_float' && u.hp <= 0));
      } else if (civ.festivalTimer % 3 === 0 && civ.capital) {
        world.spawnEffect({
          type: 'fireworks',
          x: civ.capital.x + 0.5,
          y: civ.capital.y + 0.5,
          timer: 1.4,
          maxTimer: 1.4,
          color: '#fde047',
        });
      }
    } else {
      civ.festivalCooldown = Math.max(0, (civ.festivalCooldown ?? 0) - 1);
    }
  }
  hooks.syncChosenPantheonState();

  for (const civ of world.civs) {
    if (!civ.isAlive) continue;
    if (civ.tributeCooldowns) {
      for (const k of Object.keys(civ.tributeCooldowns)) {
        const numK = Number(k);
        const nextCd = Math.max(0, (civ.tributeCooldowns[numK] ?? 0) - 1);
        if (nextCd > 0) civ.tributeCooldowns[numK] = nextCd;
        else delete civ.tributeCooldowns[numK];
      }
    }
    const sys = systemsByCiv.get(civ.id);
    stepReserveFundTick(civ);
    evaluateColonyChartersTick(world, civ);
    tickBondsForCiv(civ, sys);
    civ.creditRating = computeCreditRating(civ, sys);
    tickActiveCharterBuffs(civ);
    civ.crisisCooldown = Math.max(0, (civ.crisisCooldown ?? 0) - 1);
    if (civ.lobbyCooldowns) {
      for (const fid of Object.keys(civ.lobbyCooldowns) as FactionId[]) {
        const left = (civ.lobbyCooldowns[fid] ?? 0) - 1;
        if (left > 0) civ.lobbyCooldowns[fid] = left;
        else delete civ.lobbyCooldowns[fid];
      }
    }
    civ.factions = evaluateCivilizationFactions(world, civ, sys);
    civ.neighborContracts = evaluateNeighborContracts(
      world.borderConnections,
      civ,
      sys
        ? {
            goodsProduced: sys.goodsProduced,
            goodsDemanded: sys.goodsDemanded,
            poweredPct: sys.poweredPct,
          }
        : undefined
    );
  }

  stepSeaLevelTick(world, true);
  world.citizenFeed = generateCitizenFeed(world);

  const chosenNow = world.getChosenCiv();
  if (!world.pendingPetition && chosenNow.isAlive && world.totalTicks % 10 === 0) {
    world.pendingPetition = generateAdvisorPetition(world);
  }
  if (!world.activeDilemma && chosenNow.isAlive) {
    const nextDilemma = evaluateMilestoneDilemma(
      world,
      chosenNow,
      world.borderConnections,
      world.resolvedDilemmaIds
    );
    if (nextDilemma) {
      world.pendingDilemmas.push(nextDilemma);
      world.activeDilemma = world.pendingDilemmas[0] ?? null;
      world.addChronicle(
        `📜 CIVIC DILEMMA: ${nextDilemma.title} awaits your decision!`,
        'info',
        chosenNow.capital ?? undefined
      );
    } else if (
      world.totalTicks >= 8 &&
      (chosenNow.crisisCooldown ?? 0) <= 0 &&
      world.pendingDilemmas.length === 0
    ) {
      const crisis = evaluateReactiveCouncilCrisis(world, chosenNow, systemsByCiv.get(chosenNow.id));
      if (crisis) {
        world.pendingDilemmas.push(crisis);
        world.activeDilemma = world.pendingDilemmas[0] ?? null;
        world.addChronicle(
          `🏛️ COUNCIL CRISIS: ${crisis.title} demands immediate action!`,
          crisis.severity === 'urgent' ? 'urgent' : 'warn',
          chosenNow.capital ?? undefined
        );
      }
    }
  }

  if (!world.activeDilemma && chosenNow.isAlive) {
    const ordinanceQuestion = evaluateOrdinanceDilemma(world, chosenNow, systemsByCiv.get(chosenNow.id));
    if (ordinanceQuestion) {
      world.pendingDilemmas.push(ordinanceQuestion);
      world.activeDilemma = world.pendingDilemmas[0] ?? null;
      world.addChronicle(
        `🏛️ MAYOR'S COUNCIL: ${ordinanceQuestion.title} awaits your vote!`,
        'info',
        chosenNow.capital ?? undefined
      );
    } else {
      const plankDilemma = evaluateElectionCampaignDilemma(world, chosenNow);
      if (plankDilemma) {
        world.pendingDilemmas.push(plankDilemma);
        world.activeDilemma = world.pendingDilemmas[0] ?? null;
        world.addChronicle(
          `🗳️ ELECTION YEAR: ${plankDilemma.title} awaits your campaign pledge!`,
          'info',
          chosenNow.capital ?? undefined
        );
      }
    }
  }

  stepDiplomacyAndCompetitionTick(world, systemsByCiv);
  stepJointProjectsTick(world);
  // World tension is evaluated once per tick, in stepInvasionsTick; diplomacy shifts show next tick.
  evaluateScenarioProgress(world);
  stepCityArcsTick(world, world.cityArcs);
  stepPeaceOffer(world);
  stepRivalNews(world);
  const tickEndCensus = world.rebuildTradeRoutes(true);
  world.evaluateVictories(true, tickEndCensus);
  world.newsFeed = generateCityHeadlines(world);
  const playerCiv = world.getChosenCiv();
  if (playerCiv.isAlive) {
    const notice = stepMilestonesTick(world, playerCiv);
    if (notice) {
      world.milestoneNotices.push(notice);
      if (
        !notice.backfill &&
        notice.ids.length > 0 &&
        !world.events.some((e) => e.kind === 'harbor_fireworks' && e.phase !== 'done')
      ) {
        const title = MILESTONES.find((m) => m.id === notice.ids[0])?.title ?? 'City Milestone';
        recordHistoryMarker(world.cityHistory, {
          tick: world.totalTicks,
          paceYear: world.paceYear,
          label: `Milestone: ${title}`,
          category: 'milestone',
        });
        triggerCityCelebration(world, `${title} Milestone`, {
          parade: false,
          fireworks: true,
          spectacleOnly: true,
        });
      }
    }
  }
  if (eraAdvanced) {
    recordHistoryMarker(world.cityHistory, {
      tick: world.totalTicks,
      paceYear: world.paceYear,
      label: `Age ${world.getChosenCiv().era} Reached`,
      category: 'era',
    });
  }
  recordHistorySample(world.cityHistory, world, { sysOpt: systemsByCiv.get(world.chosenCivId) });

  return { eraAdvanced };
}
