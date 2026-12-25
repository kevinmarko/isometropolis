import type { WorldState } from '../engine.ts';
import { evaluateCitySystems } from '../citySystems.ts';
import { eraWeight, isMultiTile, isMultiTilePrimary } from '../constants.ts';
import {
  annexVassal,
  evaluateNavalBlockades,
  getActiveRelicModifiers,
  subjugateVassal,
} from '../warfare.ts';
import { getFreshStructureCensus, type StructureCensus } from '../structureCensus.ts';
import {
  ALLIANCE_TRUST_REQ,
  COMPACT_TRUST_REQ,
  CULTURAL_ENVOY_FAITH_COST,
  SANCTION_TRADE_ROUTE_MULT,
  SISTER_CITY_COMPACT_GOLD_COST,
  adjustBilateralTrust,
  getBilateralTradeMultiplier,
  getStandingWith,
  isSanctionActiveBetween,
} from '../diplomacy.ts';
import { aiAcceptsPeaceOffer } from '../aiRivalry.ts';
import { hasRefinedFuelSupply } from '../businessEcosystem.ts';
import type {
  Civilization,
  Coord,
  RelationState,
  Tile,
  TradeRoute,
  VictoryProgress,
} from '../../types.ts';
import { MAP_SIZE } from '../../types.ts';

export function executeDiplomacyActionInWorld(
  world: WorldState,
  targetCivId: number,
  action: 'alliance' | 'gift' | 'tribute' | 'vassalize' | 'annex_vassal' | 'envoy' | 'compact'
): { ok: boolean; message: string } {
  const chosen = world.getChosenCiv();
  const target = world.getCiv(targetCivId);
  if (!target || !target.isAlive || target.id === chosen.id) {
    return { ok: false, message: 'Select a living rival realm first.' };
  }

  if (action === 'annex_vassal') {
    if (target.vassalOf !== chosen.id) {
      return { ok: false, message: 'Target realm is not your vassal.' };
    }
    if (!world.spendFaith(40)) {
      return { ok: false, message: 'Need 40⚡ Faith to peacefully annex a vassal realm.' };
    }
    const res = annexVassal(world, chosen.id, target.id);
    if (res.ok) {
      evaluateCitySystems(world);
      world.rebuildTradeRoutes();
      world.evaluateVictories(true);
    }
    return res;
  }

  if (action === 'vassalize') {
    if (target.vassalOf === chosen.id) {
      return { ok: false, message: `${target.name} is already your Tribute-Paying Vassal.` };
    }
    const weakened =
      world.infiniteMana ||
      (chosen.relations[target.id] === 'war' &&
        target.cities.length <= 1 &&
        (target.population <= chosen.population * 0.85 || target.health < 65));
    if (!weakened) {
      return {
        ok: false,
        message: `Weaken ${target.name} in war (down to 1 city & lower strength) or besiege their Capitol to demand Vassalage.`,
      };
    }
    const res = subjugateVassal(world, chosen.id, target.id);
    if (res.ok) {
      world.rebuildTradeRoutes();
      world.evaluateVictories(true);
    }
    return res;
  }

  const cur = chosen.relations[target.id] ?? 'neutral';
  const standing = getStandingWith(chosen, target.id);

  if (action === 'envoy') {
    if (!world.infiniteMana && !world.spendFaith(CULTURAL_ENVOY_FAITH_COST)) {
      return {
        ok: false,
        message: `Need ${CULTURAL_ENVOY_FAITH_COST}⚡ Faith to dispatch a Cultural & Eco Envoy.`,
      };
    }
    const nextSt = adjustBilateralTrust(chosen, target, 16, '+Cultural & Eco Envoy');
    if (cur === 'war') {
      if (aiAcceptsPeaceOffer(world, target, chosen, 0)) world.setDiplomacy(chosen.id, target.id, 'neutral');
    } else {
      world.rebuildTradeRoutes();
    }
    world.addChronicle(
      `🕊️ Cultural Envoy warmed relations with ${target.name} (Trust ${nextSt.trust}/100${!nextSt.embargoActive && standing.embargoActive ? ' · Embargo Lifted!' : ''}).`,
      'good',
      target.capital ?? undefined
    );
    return {
      ok: true,
      message: `Cultural Envoy raised Trust with ${target.name} to ${nextSt.trust}/100!`,
    };
  }

  if (action === 'compact') {
    if (cur === 'war') {
      return { ok: false, message: `End war with ${target.name} before signing a Sister-City Compact.` };
    }
    if (!world.infiniteMana && standing.trust < COMPACT_TRUST_REQ) {
      return {
        ok: false,
        message: `Need ${COMPACT_TRUST_REQ}+ Trust with ${target.name} (currently ${standing.trust}/100) for a Sister-City Compact.`,
      };
    }
    if (standing.sisterCityCompact) {
      return { ok: false, message: `Sister-City Compact already active with ${target.name}.` };
    }
    if (!world.infiniteMana && chosen.gold < SISTER_CITY_COMPACT_GOLD_COST) {
      return {
        ok: false,
        message: `Need ${SISTER_CITY_COMPACT_GOLD_COST}🪙 Gold to endow a Sister-City & Transit Compact.`,
      };
    }
    if (!world.infiniteMana) chosen.gold -= SISTER_CITY_COMPACT_GOLD_COST;
    const nextSt = adjustBilateralTrust(chosen, target, 10, '+Sister-City Compact');
    nextSt.sisterCityCompact = true;
    nextSt.embargoActive = false;
    nextSt.playerEmbargoActive = false;
    if (target.diplomacyStandings?.[chosen.id]) {
      target.diplomacyStandings[chosen.id].sisterCityCompact = true;
      target.diplomacyStandings[chosen.id].embargoActive = false;
      target.diplomacyStandings[chosen.id].playerEmbargoActive = false;
    }
    if (cur === 'neutral') {
      world.setDiplomacy(chosen.id, target.id, 'trade');
    } else {
      evaluateCitySystems(world, { reuseBorders: true });
      world.rebuildTradeRoutes();
    }
    world.addChronicle(
      `📜 Sister-City & Transit Compact signed between ${chosen.name} & ${target.name} (+25% bilateral trade & commuter tax)!`,
      'good',
      target.capital ?? undefined
    );
    return {
      ok: true,
      message: `Signed Sister-City Compact with ${target.name} (+25% bilateral trade & commuters)!`,
    };
  }

  if (action === 'gift') {
    if (!world.infiniteMana && chosen.gold < 30) {
      return { ok: false, message: `${chosen.name} needs 30🪙 Gold to send a diplomatic gift.` };
    }
    if (!world.infiniteMana) chosen.gold -= 30;
    target.gold += 30;
    const nextSt = adjustBilateralTrust(chosen, target, 18, '+Diplomatic Gift');
    const warRefused = cur === 'war' && !aiAcceptsPeaceOffer(world, target, chosen, 30);
    const nextRel: RelationState =
      cur === 'war'
        ? warRefused
          ? 'war'
          : 'neutral'
        : cur === 'neutral'
          ? 'trade'
          : nextSt.trust >= ALLIANCE_TRUST_REQ
            ? 'alliance'
            : 'trade';
    world.setDiplomacy(chosen.id, target.id, nextRel);
    return {
      ok: true,
      message: `${chosen.name} sent 30🪙 to ${target.name}${warRefused ? ', who refuse peace while winning' : ''} (${nextRel.toUpperCase()} · Trust ${nextSt.trust}/100).`,
    };
  }

  if (action === 'alliance') {
    if (cur === 'war' && !world.infiniteMana) {
      return { ok: false, message: `Make peace with ${target.name} via Neutral or Gift before forging an Alliance.` };
    }
    if (!world.infiniteMana && standing.trust < ALLIANCE_TRUST_REQ) {
      return {
        ok: false,
        message: `Need ${ALLIANCE_TRUST_REQ}+ Trust with ${target.name} (have ${standing.trust}/100) — send a Gift, Envoy, or Trade first.`,
      };
    }
    if (!world.infiniteMana && !world.spendFaith(25)) {
      return { ok: false, message: 'Need 25⚡ Faith to bless a Sacred Alliance.' };
    }
    adjustBilateralTrust(chosen, target, 12, '+Sacred Alliance');
    world.setDiplomacy(chosen.id, target.id, 'alliance');
    return { ok: true, message: `${chosen.name} & ${target.name} sealed a Sacred Alliance!` };
  }

  // Demand Tribute
  if (cur === 'war') {
    return {
      ok: false,
      message: `${target.name} rejects tribute demands while at war!`,
    };
  }
  const cd = chosen.tributeCooldowns?.[target.id] ?? 0;
  if (!world.infiniteMana && cd > 0) {
    return {
      ok: false,
      message: `${target.name} refused further tribute (${cd} tick cooldown).`,
    };
  }
  const paid = Math.min(25, Math.floor(target.gold * 0.45));
  if (paid < 1) {
    return {
      ok: false,
      message: `${target.name}'s treasury is depleted (${Math.floor(target.gold)}🪙) — no tribute available.`,
    };
  }
  target.gold = Math.max(0, target.gold - paid);
  chosen.gold += paid;
  chosen.tributeCooldowns = { ...(chosen.tributeCooldowns ?? {}), [target.id]: 6 };
  adjustBilateralTrust(chosen, target, -18, '-Demanded Tribute');
  if (cur === 'alliance') {
    world.setDiplomacy(chosen.id, target.id, 'trade');
  } else if (cur === 'trade') {
    world.setDiplomacy(chosen.id, target.id, 'neutral');
  } else if (cur === 'neutral' && target.doctrine === 'conquest') {
    world.setDiplomacy(chosen.id, target.id, 'war');
  } else {
    world.addChronicle(`${target.name} paid ${paid}🪙 tribute to ${chosen.name}.`, 'warn');
  }
  world.rebuildTradeRoutes();
  return { ok: true, message: `${target.name} yielded ${paid}🪙 tribute.` };
}

export function rebuildTradeRoutesInWorld(world: WorldState, cacheCensus = false): StructureCensus {
  const census = getFreshStructureCensus(world, cacheCensus);
  const { fullyBlockadedCivs } = evaluateNavalBlockades(world, census);
  const chosenSeaMult = getActiveRelicModifiers(world, world.chosenCivId).seaTradeMult;
  const hasAirdock = new Set<number>();
  const hasIntlAirport = new Set<number>();
  const hasDock = new Set<number>();
  const hasMarket = new Set<number>();
  const cityLists = new Map<number, Coord[]>();

  for (const c of world.civs) cityLists.set(c.id, []);

  // Town halls, air docks, docks and cargo seaports are census candidates; airports and market buildings are the
  // census's trade sites. Both lists are row-major, so each civ's town halls keep the order the map walk gave them.
  const noteTradeTile = (t: Tile): void => {
    if (t.ownerCivId === null || t.buildProgress < 100) return;
    if (t.structure === 'town_hall') cityLists.get(t.ownerCivId)?.push({ x: t.x, y: t.y });
    else if (
      t.structure === 'airdock' ||
      t.structure === 'regional_airport' ||
      t.structure === 'international_airport'
    ) {
      hasAirdock.add(t.ownerCivId);
      if (t.structure === 'international_airport') hasIntlAirport.add(t.ownerCivId);
    } else if (t.structure === 'dock' || (t.structure === 'cargo_seaport' && isMultiTilePrimary(t))) {
      hasDock.add(t.ownerCivId);
    } else if (t.structure === 'market' || t.structure === 'bank' || t.structure === 'emporium') {
      hasMarket.add(t.ownerCivId);
    }
  };
  for (const t of census.candidates) noteTradeTile(t);
  for (const t of census.tradeSites) noteTradeTile(t);

  const routes: TradeRoute[] = [];
  for (const c of world.civs) {
    if (!c.isAlive) continue;
    const halls = cityLists.get(c.id) ?? [];
    if (!c.capital && halls[0]) {
      c.capital = { ...halls[0] };
    }
    const capInHalls = Boolean(
      c.capital && halls.some((h) => h.x === c.capital!.x && h.y === c.capital!.y)
    );
    if (capInHalls && c.capital) {
      const otherHalls = halls
        .filter((h) => h.x !== c.capital!.x || h.y !== c.capital!.y)
        .map((h) => ({ ...h }));
      c.cities = [{ ...c.capital }, ...otherHalls];
    } else {
      c.cities = halls.map((h) => ({ ...h }));
    }
    for (let i = 1; i < c.cities.length; i++) {
      const mode = hasAirdock.has(c.id) ? 'air' : 'land';
      const intlAirMult = mode === 'air' && hasIntlAirport.has(c.id) ? 1.35 : 1.0;
      const fuelAirMult = mode === 'air' && hasRefinedFuelSupply(c) ? 1.12 : 1.0;
      routes.push({
        id: `dom-${c.id}-${i}`,
        fromCivId: c.id,
        toCivId: c.id,
        fromCity: { ...c.cities[0] },
        toCity: { ...c.cities[i] },
        mode,
        goldPerTick: Number(
          (mode === 'air'
            ? (4 + eraWeight(c.era) * 0.7) * intlAirMult * fuelAirMult
            : 2.5 + eraWeight(c.era) * 0.5
          ).toFixed(1)
        ),
        active: true,
      });
    }
  }

  for (let i = 0; i < world.civs.length; i++) {
    for (let j = i + 1; j < world.civs.length; j++) {
      const a = world.civs[i];
      const b = world.civs[j];
      if (!a.isAlive || !b.isAlive || !a.capital || !b.capital) continue;
      const rel = a.relations[b.id];
      if (rel !== 'trade' && rel !== 'alliance') continue;
      const bothAir = hasAirdock.has(a.id) && hasAirdock.has(b.id);
      const bothSea = hasDock.has(a.id) && hasDock.has(b.id);
      const anyMarketOrPort =
        bothAir ||
        bothSea ||
        hasMarket.has(a.id) ||
        hasMarket.has(b.id) ||
        hasDock.has(a.id) ||
        hasDock.has(b.id);
      if (!anyMarketOrPort) continue;
      const mode = bothAir ? 'air' : bothSea ? 'sea' : 'land';
      const intlAirMult = mode === 'air' && (hasIntlAirport.has(a.id) || hasIntlAirport.has(b.id)) ? 1.35 : 1.0;
      const fuelAirMult =
        mode === 'air' && (hasRefinedFuelSupply(a) || hasRefinedFuelSupply(b)) ? 1.12 : 1.0;
      const hasResource = (
        civ: Civilization,
        kind: 'coal_fuel' | 'crude_oil' | 'refined_fuel' | 'fresh_seafood_game'
      ): boolean =>
        Boolean(civ.businessEcosystem?.commodityFlows.some((f) => f.commodity === kind && f.supplierCount > 0));
      const complementaryResource = (['coal_fuel', 'crude_oil', 'refined_fuel', 'fresh_seafood_game'] as const).some(
        (k) => hasResource(a, k) !== hasResource(b, k)
      );
      const resourceTradeMult = complementaryResource ? 1.15 : 1.0;
      const base =
        mode === 'air'
          ? (6 + (eraWeight(a.era) + eraWeight(b.era)) * 0.8) * intlAirMult * fuelAirMult
          : mode === 'sea'
            ? 4.5 + (eraWeight(a.era) + eraWeight(b.era)) * 0.6
            : 3.5 + (eraWeight(a.era) + eraWeight(b.era)) * 0.5;
      const allianceMult = rel === 'alliance' ? 1.25 : 1.0;
      const hsrBonus = 1 + Math.min(0.25, ((a.hsrBorderLinks ?? 0) + (b.hsrBorderLinks ?? 0)) * 0.05);
      const diploTradeMult = getBilateralTradeMultiplier(a, b, world) * resourceTradeMult * hsrBonus;
      const sanctionBaked = isSanctionActiveBetween(a, b);
      const relicMult =
        mode === 'sea' && (a.id === world.chosenCivId || b.id === world.chosenCivId)
          ? chosenSeaMult
          : 1.0;
      const seaBlocked =
        mode === 'sea' && (fullyBlockadedCivs.has(a.id) || fullyBlockadedCivs.has(b.id));
      routes.push({
        id: `ext-${a.id}-${b.id}`,
        fromCivId: a.id,
        toCivId: b.id,
        fromCity: { ...a.capital },
        toCity: { ...b.capital },
        mode,
        goldPerTick: Number((base * allianceMult * relicMult * diploTradeMult).toFixed(1)),
        active: !seaBlocked,
        ...(sanctionBaked
          ? {
              unsanctionedGoldPerTick: Number(
                ((base * allianceMult * relicMult * diploTradeMult) / SANCTION_TRADE_ROUTE_MULT).toFixed(1)
              ),
            }
          : {}),
      });
    }
  }

  world.tradeRoutes = routes;
  return census;
}

export function evaluateVictoriesInWorld(
  world: WorldState,
  recordIfWon = false,
  census?: StructureCensus
): VictoryProgress[] {
  const chosen = world.getChosenCiv();
  let holySites = 0;
  const isChosenHolySite = (t: Tile): boolean =>
    t.ownerCivId === chosen.id &&
    t.buildProgress >= 100 &&
    (!isMultiTile(t) || isMultiTilePrimary(t)) &&
    (t.structure === 'shrine' ||
      t.structure === 'amphitheater' ||
      t.structure === 'mage_tower' ||
      t.structure === 'wonder');
  if (census) {
    for (const t of census.holySites) if (isChosenHolySite(t)) holySites++;
  } else {
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (isChosenHolySite(world.tiles[y][x])) holySites++;
      }
    }
  }

  const otherCivs = world.civs.filter((c) => c.id !== chosen.id);
  const aliveOthers = otherCivs.filter((c) => c.isAlive);
  const subjugatedOrDefeatedCount = otherCivs.filter(
    (c) => !c.isAlive || c.vassalOf === chosen.id
  ).length;
  const alliedCount = aliveOthers.filter((c) => chosen.relations[c.id] === 'alliance').length;
  const diploTarget = aliveOthers.length > 0 ? aliveOthers.length : 2;

  const wonderScore = (chosen.wonderBuilt ? 1 : 0) + (chosen.era >= 3 ? 1 : 0);
  const slottedRelics = chosen.archaeology
    ? chosen.archaeology.artifacts.filter((a) => Boolean(a.slottedAt)).length
    : 0;
  const curatedCultureBonus =
    (chosen.archaeology?.activeSetCount ?? 0) * 40 + slottedRelics * 12;
  const cultureScore = Math.floor(chosen.knowledge + holySites * 45 + curatedCultureBonus);

  const tracks: VictoryProgress[] = [
    {
      type: 'wonder',
      label: 'Pantheon Wonder (Age III)',
      current: wonderScore,
      target: 2,
      pct: Math.min(100, Math.round((wonderScore / 2) * 100)),
      achieved: chosen.isAlive && chosen.wonderBuilt && chosen.era >= 3,
    },
    {
      type: 'faith_culture',
      label: 'Sacred Enlightenment',
      current: cultureScore,
      target: 900,
      pct: Math.min(100, Math.round((cultureScore / 900) * 100)),
      achieved: chosen.isAlive && cultureScore >= 900,
    },
    {
      type: 'diplomatic',
      label: 'Grand Alliance',
      current: alliedCount,
      target: diploTarget,
      pct: Math.min(100, Math.round((alliedCount / diploTarget) * 100)),
      achieved: chosen.isAlive && aliveOthers.length > 0 && alliedCount >= diploTarget,
    },
    {
      type: 'conquest',
      label: 'Supreme Dominion',
      current: subjugatedOrDefeatedCount,
      target: Math.max(1, otherCivs.length),
      pct: Math.min(100, Math.round((subjugatedOrDefeatedCount / Math.max(1, otherCivs.length)) * 100)),
      achieved: chosen.isAlive && otherCivs.length > 0 && subjugatedOrDefeatedCount >= otherCivs.length,
    },
  ];

  if (recordIfWon && !world.victory) {
    const won = tracks.find((tr) => tr.achieved);
    if (won) {
      world.victory = {
        type: won.type,
        winnerCivId: chosen.id,
        winnerName: chosen.name,
        year: world.paceYear,
      };
      world.addChronicle(
        `GLORIOUS VICTORY: ${chosen.name} fulfilled "${won.label}" in Year ${world.paceYear}! Endless sandbox continues.`,
        'good',
        chosen.capital ?? undefined
      );
      if (chosen.capital) {
        world.spawnEffect({
          type: 'banner_pulse',
          x: chosen.capital.x + 0.5,
          y: chosen.capital.y + 0.5,
          timer: 1.5,
          maxTimer: 1.5,
          color: '#fde047',
          label: 'VICTORY!',
        });
      }
    }
  }

  return tracks;
}
