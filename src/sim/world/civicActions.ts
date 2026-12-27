import type { WorldState } from '../engine.ts';
import { DEITY_ASPECT_DEFS } from '../constants.ts';
import {
  DEITY_SWITCH_COOLDOWN_TICKS,
  DEITY_SWITCH_FAITH_COST,
  STREET_FESTIVAL_COOLDOWN_TICKS,
  STREET_FESTIVAL_DURATION_TICKS,
  STREET_FESTIVAL_FAITH_COST,
  canTriggerStreetFestival,
  computeStreetFestivalBonuses,
} from '../pantheon.ts';
import {
  FACTION_DEFS,
  LOBBY_COOLDOWN_TICKS,
  applyCouncilCrisisResolution,
  applyFactionDeltas,
  createLobbyCharterBuff,
  isDilemmaChoiceAffordable,
  upsertCharterBuff,
} from '../factions.ts';
import { applyCampaignPlankChoice, applyMandatePerkChoice } from '../mayor.ts';
import { PETITION_COOLDOWN_TICKS } from '../mayorPetitions.ts';
import { stepSeaLevelTick } from '../seaLevel.ts';
import { answerClimateOffer, climateOfferBlock } from '../climateDiplomacy.ts';
import { evaluateCitySystems } from '../citySystems.ts';
import { generateCityHeadlines } from '../newsTicker.ts';
import { countNonWildlifeUnits } from '../hunting.ts';
import type { Civilization, DeityAspectId, FactionId, Tile } from '../../types.ts';
import { MAP_SIZE } from '../../types.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface PantheonActionHooks {
  computeDeityPerkTier: (civ: Civilization) => number;
  syncChosenPantheonState: () => void;
}

export function selectDeityAspectInWorld(
  world: WorldState,
  aspect: DeityAspectId,
  hooks: PantheonActionHooks
): boolean {
  const def = DEITY_ASPECT_DEFS[aspect];
  if (!def) return false;
  const chosen = world.getChosenCiv();
  if (!chosen || !chosen.isAlive) return false;
  if (chosen.deityAspect === aspect) return false;

  if (chosen.deityAspect != null) {
    if (!world.infiniteMana && (chosen.deitySwitchCooldown ?? 0) > 0) {
      world.addChronicle(
        `Deity Aspect re-consecration on cooldown (${chosen.deitySwitchCooldown} ticks remaining).`,
        'warn'
      );
      return false;
    }
    if (!world.spendFaith(DEITY_SWITCH_FAITH_COST)) {
      world.addChronicle(
        `Need ${DEITY_SWITCH_FAITH_COST} Faith to re-consecrate Pantheon Aspect to ${def.name}.`,
        'warn'
      );
      return false;
    }
    chosen.deitySwitchCooldown = world.infiniteMana ? 0 : DEITY_SWITCH_COOLDOWN_TICKS;
  }

  chosen.deityAspect = aspect;
  chosen.deityPerkTier = 1;
  chosen.deityPerkTier = Math.max(1, hooks.computeDeityPerkTier(chosen));
  hooks.syncChosenPantheonState();
  if (chosen.capital) {
    world.spawnEffect({
      type: 'banner_pulse',
      x: chosen.capital.x + 0.5,
      y: chosen.capital.y + 0.5,
      timer: 1.2,
      maxTimer: 1.2,
      color: def.color,
      label: `${def.icon} ${def.name}!`,
    });
  }
  world.addChronicle(
    `${chosen.name} consecrated Patron Deity Aspect: ${def.icon} ${def.name} (Tier ${chosen.deityPerkTier})!`,
    'good',
    chosen.capital ?? undefined
  );
  return true;
}

export function triggerStreetFestivalInWorld(
  world: WorldState,
  syncChosenPantheonState: () => void
): boolean {
  const chosen = world.getChosenCiv();
  if (!chosen || !chosen.isAlive) return false;
  const check = canTriggerStreetFestival(world, chosen);
  if (!check.ok) {
    world.addChronicle(check.reason, 'warn');
    return false;
  }
  if (!world.spendFaith(STREET_FESTIVAL_FAITH_COST)) {
    return false;
  }
  chosen.festivalTimer = STREET_FESTIVAL_DURATION_TICKS;
  chosen.festivalCooldown = STREET_FESTIVAL_COOLDOWN_TICKS;
  syncChosenPantheonState();

  const bonuses = computeStreetFestivalBonuses(chosen.deityAspect, chosen.population);
  const roadCandidates: Tile[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (
        t.ownerCivId === chosen.id &&
        t.buildProgress >= 100 &&
        (t.structure === 'road' ||
          t.structure === 'drawbridge' ||
          t.structure === 'pedestrian_street' ||
          t.structure === 'town_hall')
      ) {
        roadCandidates.push(t);
      }
    }
  }
  // Floats of a hosted parade (lineId 'parade:<id>', see spectacles.ts) belong to that event, not to the street festival.
  const existingFloats = world.units.filter(
    (u) => u.hp > 0 && u.civId === chosen.id && u.role === 'parade_float' && !u.lineId?.startsWith('parade:')
  ).length;
  const toSpawn = Math.max(0, bonuses.paradeFloatCount - existingFloats);
  for (let i = 0; i < toSpawn && countNonWildlifeUnits(world) < 260; i++) {
    const spot =
      roadCandidates[Math.floor((i * roadCandidates.length) / Math.max(1, toSpawn))] ??
      (chosen.capital ? world.tiles[chosen.capital.y]?.[chosen.capital.x] : undefined);
    if (!spot) break;
    world.spawnUnit({
      role: 'parade_float',
      civId: chosen.id,
      x: spot.x + 0.5,
      y: spot.y + 0.5,
      tx: spot.x + 0.5,
      ty: spot.y + 0.5,
      state: 'idle',
      homeX: spot.x,
      homeY: spot.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 95,
      maxHp: 95,
      attack: 0,
      cooldown: 0,
      era: chosen.era,
      animPhase: world.rng() * 6,
      stateTimer: 0.1,
    });
  }
  if (chosen.capital) {
    world.spawnEffect({
      type: 'fireworks',
      x: chosen.capital.x + 0.5,
      y: chosen.capital.y + 0.5,
      timer: 2.2,
      maxTimer: 2.2,
      color: '#fde047',
      label: 'FESTIVAL!',
    });
  }
  world.addChronicle(
    `${chosen.name} launched a Grand Street Festival & Parade (${bonuses.paradeFloatCount} floats)!`,
    'good',
    chosen.capital ?? undefined
  );
  return true;
}

export function lobbyFactionInWorld(
  world: WorldState,
  factionId: FactionId
): { ok: boolean; message: string } {
  const def = FACTION_DEFS[factionId];
  if (!def) {
    return { ok: false, message: 'Unknown civic faction.' };
  }
  const chosen = world.getChosenCiv();
  if (!chosen || !chosen.isAlive) {
    return { ok: false, message: 'No living Chosen Civilization to convene Council.' };
  }

  const cd = chosen.lobbyCooldowns?.[factionId] ?? 0;
  if (cd > 0) {
    return {
      ok: false,
      message: `${def.icon} ${def.name} will not take another audience for ${cd} more tick${cd === 1 ? '' : 's'}.`,
    };
  }

  if (def.lobbyCostGold > 0) {
    if (!world.infiniteMana && chosen.gold < def.lobbyCostGold) {
      return {
        ok: false,
        message: `${chosen.name} needs ${def.lobbyCostGold}🪙 Gold to lobby ${def.name}.`,
      };
    }
    if (!world.infiniteMana) {
      chosen.gold = Math.max(0, chosen.gold - def.lobbyCostGold);
    }
  } else if (def.lobbyCostFaith > 0) {
    if (!world.spendFaith(def.lobbyCostFaith)) {
      return {
        ok: false,
        message: `Need ${def.lobbyCostFaith}⚡ Faith to appease ${def.name}.`,
      };
    }
  }

  chosen.lobbyCooldowns = { ...(chosen.lobbyCooldowns ?? {}), [factionId]: LOBBY_COOLDOWN_TICKS };
  applyFactionDeltas(chosen, { [factionId]: 15 }, 1, 'Council lobbying');
  const buff = createLobbyCharterBuff(factionId);
  upsertCharterBuff(chosen, buff);

  if (chosen.capital) {
    world.spawnEffect({
      type: 'spark',
      x: chosen.capital.x + 0.5,
      y: chosen.capital.y + 0.5,
      timer: 0.9,
      maxTimer: 0.9,
      color: def.color,
      label: `${def.icon} +15`,
    });
  }
  const standing = chosen.factions![factionId];
  const msg = `Lobbied ${def.icon} ${def.name}: approval now ${standing.approval}/100 (${buff.label}, ${buff.remainingTicks}t).`;
  world.addChronicle(msg, 'good', chosen.capital ?? undefined);
  world.newsFeed = generateCityHeadlines(world);
  return { ok: true, message: msg };
}

export function resolveCivicDilemmaInWorld(
  world: WorldState,
  dilemmaId: string,
  choiceId: string,
  syncChosenPantheonState: () => void
): boolean {
  const idx = world.pendingDilemmas.findIndex((d) => d.id === dilemmaId);
  const dilemma =
    idx >= 0
      ? world.pendingDilemmas[idx]
      : world.activeDilemma && world.activeDilemma.id === dilemmaId
        ? world.activeDilemma
        : null;
  if (!dilemma) return false;
  const choice = dilemma.choices.find((c) => c.id === choiceId);
  if (!choice) return false;

  const chosen = world.getChosenCiv();
  // A rival's climate offer can be overtaken while it waits (war, an embargo): take it back and record no answer.
  const overtaken = climateOfferBlock(world, dilemma, choice.id);
  if (overtaken) {
    if (idx >= 0) world.pendingDilemmas.splice(idx, 1);
    world.activeDilemma = world.pendingDilemmas[0] ?? null;
    world.addChronicle(`🌿 ${overtaken}`, 'warn', chosen.capital ?? undefined);
    return false;
  }
  const ordAlreadyOn = Boolean(choice.ordinanceId && chosen.ordinances?.[choice.ordinanceId]);
  // Costs are all-or-nothing: an unaffordable option is rejected with no state change (no partial funding).
  // If the player already enabled the ordinance in City Hall while the modal was open, don't double-charge.
  if (!ordAlreadyOn && !isDilemmaChoiceAffordable(choice, chosen.gold, world.faith, world.infiniteMana)) return false;
  const gCost = ordAlreadyOn ? 0 : (choice.goldCost ?? 0);
  const fCost = ordAlreadyOn ? 0 : (choice.faithCost ?? 0);
  if (!world.infiniteMana) {
    if (gCost > 0) chosen.gold = Math.max(0, chosen.gold - gCost);
    if (fCost > 0) world.faith = Math.max(0, world.faith - fCost);
  }

  if (dilemma.isCrisis) {
    applyCouncilCrisisResolution(world, chosen, dilemma, choice, 1);
  } else if (dilemma.kind === 'neighborhood_petition') {
    if (choice.districtId != null && (choice.enactDistrictPolicy || choice.repealDistrictPolicy)) {
      const dist = world.districts.find((d) => d.id === choice.districtId && d.civId === chosen.id);
      if (dist) {
        if (choice.enactDistrictPolicy) dist.policies[choice.enactDistrictPolicy] = true;
        if (choice.repealDistrictPolicy) dist.policies[choice.repealDistrictPolicy] = false;
        world.markAllRenderDirty();
      }
    }
    if (typeof choice.goldReward === 'number' && choice.goldReward > 0) {
      chosen.gold += choice.goldReward;
    }
    if (typeof choice.approvalDelta === 'number' && choice.approvalDelta !== 0) {
      const cur = typeof chosen.mayorApproval === 'number' && Number.isFinite(chosen.mayorApproval) ? chosen.mayorApproval : 65;
      chosen.mayorApproval = clamp(Math.round(cur + choice.approvalDelta), 0, 100);
    }
    if (choice.factionDeltas) {
      applyFactionDeltas(chosen, choice.factionDeltas, 1, dilemma.title);
    }
    world.petitionCooldown = PETITION_COOLDOWN_TICKS;
  } else if (dilemma.kind === 'campaign_plank') {
    applyCampaignPlankChoice(world, chosen, choice.id, choice.pledgeTarget);
    if (choice.factionDeltas) {
      applyFactionDeltas(chosen, choice.factionDeltas, 1, dilemma.title);
    }
  } else if (dilemma.kind === 'mandate_perk') {
    applyMandatePerkChoice(chosen, choice.id, world.paceYear);
    if (choice.factionDeltas) {
      applyFactionDeltas(chosen, choice.factionDeltas, 1, dilemma.title);
    }
  } else if (dilemma.kind === 'climate_offer') {
    if (answerClimateOffer(world, dilemma, choice.id)) {
      stepSeaLevelTick(world, false);
      world.rebuildTradeRoutes(false);
    }
  } else {
    if (choice.ordinanceId) {
      // Mayor's Council ordinance question: voting it in switches the ordinance on (skip redundant eval; we evaluate below).
      if (!ordAlreadyOn) world.toggleOrdinance(chosen.id, choice.ordinanceId, true);
    } else if (choice.id === 'host_grand_pavilion') {
      chosen.knowledge += 45;
      world.addFaith(25);
      chosen.residents += 4;
      if (!world.resolvedDilemmaIds.includes('worlds_fair:hosted')) {
        world.resolvedDilemmaIds.push('worlds_fair:hosted');
      }
    } else if (choice.id === 'trade_expo') {
      chosen.gold += 60;
      chosen.tariffExportMult = Math.max(chosen.tariffExportMult ?? 1, 1.25);
    } else if (choice.id === 'civic_scholarship') {
      chosen.knowledge += 30;
      chosen.educationLevel = clamp((chosen.educationLevel ?? 25) + 8, 10, 100);
    } else if (choice.id === 'lavish_parade') {
      world.addFaith(30);
      chosen.health = clamp(chosen.health + 8, 0, 100);
      chosen.festivalTimer = Math.max(chosen.festivalTimer ?? 0, STREET_FESTIVAL_DURATION_TICKS);
      chosen.festivalCooldown = Math.max(chosen.festivalCooldown ?? 0, STREET_FESTIVAL_COOLDOWN_TICKS);
      syncChosenPantheonState();
      if (
        chosen.capital &&
        !world.units.some(
          (u) => u.hp > 0 && u.civId === chosen.id && u.role === 'parade_float' && !u.lineId?.startsWith('parade:')
        )
      ) {
        world.spawnUnit({
          role: 'parade_float',
          civId: chosen.id,
          x: chosen.capital.x + 0.5,
          y: chosen.capital.y + 0.5,
          tx: chosen.capital.x + 0.5,
          ty: chosen.capital.y + 0.5,
          state: 'idle',
          homeX: chosen.capital.x,
          homeY: chosen.capital.y,
          carryType: 'none',
          carryAmount: 0,
          hp: 95,
          maxHp: 95,
          attack: 0,
          cooldown: 0,
          era: chosen.era,
          animPhase: world.rng() * 6,
          stateTimer: 0.1,
        });
      }
    } else if (choice.id === 'guild_bazaar') {
      chosen.gold += 35;
      chosen.food += 18;
    } else if (choice.id === 'charter_fleet') {
      chosen.stone += 40;
      chosen.wood += 40;
      chosen.seaportCharterMult = Math.max(chosen.seaportCharterMult ?? 1, 1.2);
    } else if (choice.id === 'free_port_tariff') {
      chosen.gold += 45;
      chosen.knowledge += 15;
    }
    if (choice.factionDeltas) {
      applyFactionDeltas(chosen, choice.factionDeltas, 1, dilemma.title);
    }
  }

  if (!world.resolvedDilemmaIds.includes(dilemma.id)) {
    world.resolvedDilemmaIds.push(dilemma.id);
  }
  if (idx >= 0) {
    world.pendingDilemmas.splice(idx, 1);
  }
  world.activeDilemma = world.pendingDilemmas[0] ?? null;
  evaluateCitySystems(world);
  world.recalculatePopAndCap();
  if (!choice.ordinanceId) {
    const outcome = choice.gazetteOutcome ?? `${dilemma.title}: ${choice.label}`;
    world.noteYearEvent('council', outcome);
  }
  world.addChronicle(
    `${chosen.name} resolved "${dilemma.title}": ${choice.label} (${choice.summary})`,
    'good',
    dilemma.focusTile ?? chosen.capital ?? undefined
  );
  world.newsFeed = generateCityHeadlines(world);
  return true;
}
