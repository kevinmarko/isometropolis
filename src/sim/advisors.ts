import { getAllStationLoads, isResidentialServiceTarget } from './serviceCapacity.ts';
import { evaluateCitySystems, getLatestCitySystemsReport } from './citySystems.ts';
import { computeCityAttractiveness, computeEconomyBreakdown } from './civAi.ts';
import { ERA_DEFS, MAX_ERA } from './constants.ts';
import { getActiveInvasion } from './warfare.ts';
import { computeTreasuryPensionDrag } from './workforce.ts';
import {
  WARFARE_PACING_DEFS,
  WORLD_TENSION_TIER_DEFS,
  evaluateWorldTension,
} from './worldTension.ts';
import { worstBottleneck } from './trafficThresholds.ts';
import { protectionStatus } from './incidents.ts';
import { isMultiTilePrimary } from './constants.ts';
import { DISASTER_DEFS } from './telegraphedDisasters.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { CommuteStats, EraId, MAP_SIZE, OracleReport, WorldContext } from '../types.ts';

export function generateOracleReports(ctx: WorldContext): OracleReport[] {
  const reports: OracleReport[] = [];
  const chosen = ctx.getCiv(ctx.chosenCivId) ?? ctx.civs[0];
  const nextEra = chosen.era < MAX_ERA ? ERA_DEFS[(chosen.era + 1) as EraId] : null;
  // The HUD reads this twice a second: reuse the latest tick's city-systems evaluation instead of paying for a fresh one.
  const sys =
    getLatestCitySystemsReport(ctx, chosen.id) ?? evaluateCitySystems(ctx, { reuseBorders: true }).get(chosen.id);

  let chosenShrines = 0;
  let chosenFarms = 0;
  let residentialCount = 0;
  const residentialDistrictIds = new Set<number>();
  let plagueCount = 0;
  let hospitals = 0;
  let lavaCount = 0;
  let fireCount = 0;
  let blockadedDocks = 0;
  let breachedWalls = 0;
  let firstHazard: { x: number; y: number } | undefined;
  let firstBlockade: { x: number; y: number } | undefined;
  let firstBottleneckedSite: { x: number; y: number } | undefined;
  let firstCulturalSite: { x: number; y: number } | undefined;
  let firstRuinsSite: { x: number; y: number } | undefined;
  let firstRuinsOwned = false;
  let exposedFire = 0;
  let exposedPolice = 0;
  let firstExposedFire: { x: number; y: number } | undefined;
  let firstExposedPolice: { x: number; y: number } | undefined;

  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = ctx.tiles[y][x];
      if (t.ownerCivId === chosen.id && t.buildProgress >= 100 && t.structure !== 'none' && isMultiTilePrimary(t)) {
        const prot = protectionStatus(t);
        if (prot) {
          if (!prot.fireOk) {
            exposedFire++;
            if (!firstExposedFire) firstExposedFire = { x, y };
          }
          if (prot.needsPolice && !prot.policeOk) {
            exposedPolice++;
            if (!firstExposedPolice) firstExposedPolice = { x, y };
          }
        }
      }
      if (t.ownerCivId === chosen.id && t.buildProgress >= 100) {
        if (t.structure === 'shrine' || t.structure === 'wonder') chosenShrines++;
        if (t.structure === 'farm') chosenFarms++;
        if (t.structure === 'hospital') hospitals++;
        if ((t.structure === 'dock' || t.structure === 'cargo_seaport' || t.structure === 'cargo_quay') && t.blockaded) {
          blockadedDocks++;
          if (!firstBlockade) firstBlockade = { x, y };
        }
      }
      if (t.ownerCivId === chosen.id && t.structure !== 'none' && isResidentialServiceTarget(t)) {
        residentialCount++;
        if (t.districtId) residentialDistrictIds.add(t.districtId);
      }
      if (t.ownerCivId === chosen.id && t.buildProgress >= 80) {
        if (
          !firstBottleneckedSite &&
          (t.structure === 'office_tower' ||
            t.structure === 'mage_tower' ||
            t.structure === 'botanical_dome' ||
            t.structure === 'spaceport' ||
            t.structure === 'data_center' ||
            t.structure === 'pharma_lab' ||
            t.structure === 'electronics_plant' ||
            t.structure === 'semiconductor_fab')
        ) {
          firstBottleneckedSite = { x, y };
        }
        if (
          !firstCulturalSite &&
          (t.structure === 'museum' ||
            t.structure === 'cathedral' ||
            t.structure === 'stadium' ||
            t.structure === 'arena' ||
            t.structure === 'art_museum' ||
            t.structure === 'natural_history_museum' ||
            t.structure === 'opera_house')
        ) {
          firstCulturalSite = { x, y };
        }
      }
      if (t.structure === 'ruins' && !t.excavated && (t.ownerCivId === chosen.id || t.ownerCivId === null)) {
        if (!firstRuinsSite || (t.ownerCivId === chosen.id && !firstRuinsOwned)) {
          firstRuinsSite = { x, y };
          firstRuinsOwned = t.ownerCivId === chosen.id;
        }
      }
      if (t.ownerCivId === chosen.id && t.structure === 'ruins' && t.breached) {
        breachedWalls++;
      }
      if (t.plagueTimer > 0 && t.ownerCivId === chosen.id) {
        plagueCount++;
        if (!firstHazard) firstHazard = { x, y };
      }
      if (t.terrain === 'lava') {
        lavaCount++;
        if (!firstHazard) firstHazard = { x, y };
      }
      if (t.onFire > 0) {
        fireCount++;
        if (!firstHazard) firstHazard = { x, y };
      }
    }
  }

  const priests = ctx.units.filter((u) => u.civId === chosen.id && u.role === 'priest').length;
  const scholars = ctx.units.filter((u) => u.civId === chosen.id && u.role === 'scholar').length;
  const boss = ctx.units.find((u) => u.role === 'dragon' || u.role === 'behemoth' || u.role === 'kraken');
  const avatar = ctx.units.find((u) => u.civId === chosen.id && u.role === 'avatar' && u.hp > 0);
  const warRivals = ctx.civs.filter((c) => c.id !== chosen.id && c.isAlive && chosen.relations[c.id] === 'war');

  // 1. High Priestess (Faith & Temples)
  reports.push({
    id: 'faith',
    name: 'High Priestess Solene',
    role: 'Keeper of Faith',
    status: ctx.faith < 45 ? 'warn' : 'good',
    summary:
      chosenShrines === 0
        ? `${chosen.name} has no Sacred Temple yet to channel Faith!`
        : `${priests} priest(s) & ${scholars} scholar(s) serve ${chosenShrines} shrine(s). Mana: ${Math.floor(ctx.faith)}/${ctx.maxFaith}.`,
    details: [
      'Build Temples, Academies, or Arcane Sanctums to generate rising Faith motes & Knowledge.',
      'Cast Solar Inspire to double villager work speed and surge Knowledge.',
    ],
    focusTile: chosen.capital ?? undefined,
  });

  // 2. Grand Architect (Ages, Desirability, Housing, Health & Food)
  const attract = computeCityAttractiveness(
    ctx,
    chosen,
    computeEconomyBreakdown(ctx, chosen, sys),
    undefined,
    undefined,
    { serviceGaps: true }
  );
  const rci = attract.rci;
  const housingTight = attract.vacancy <= 4;
  const growth = chosen.lastPopGrowth ?? attract.projectedGrowthPerTick;
  const topRec = attract.recommendations[0];
  // Service capacity: the chosen civ's most overloaded station, if one runs below half strength.
  let busiest: { x: number; y: number; kind: string; ratio: number; load: number; capacity: number } | null = null;
  for (const [idx, st] of getAllStationLoads(ctx)) {
    if (st.civId !== chosen.id || st.ratio >= 0.5) continue;
    if (!busiest || st.ratio < busiest.ratio) {
      busiest = { x: idx % MAP_SIZE, y: Math.floor(idx / MAP_SIZE), kind: st.kind, ratio: st.ratio, load: st.load, capacity: st.capacity };
    }
  }
  const highPressureDist = chosen.neighborhoodReport?.districtReports?.find(
    (d) => (d.housingPressurePct ?? 0) >= 68
  );
  const SERVICE_NAMES: Record<string, string> = { police: 'Police', fire: 'Fire', education: 'School', health: 'Hospital' };
  reports.push({
    id: 'architect',
    name: 'Grand Architect Galen',
    role: 'Master of Ages & Growth',
    status:
      plagueCount > 0 || chosen.health < 55
        ? 'urgent'
        : housingTight || chosen.food < 30 || busiest || highPressureDist
          ? 'warn'
          : 'good',
    summary: nextEra
      ? `${attract.tierLabel} (Appeal ${attract.score}/100) — Need ${nextEra.knowledgeReq} Lore (have ${Math.floor(chosen.knowledge)}) & ${nextEra.popReq} Pop (have ${chosen.population}) for ${nextEra.shortName}.`
      : `${chosen.name} stands in ${ERA_DEFS[MAX_ERA].name} — ${attract.tierLabel} (Appeal ${attract.score}/100, +${attract.projectedGrowthPerTick.toFixed(1)}/t move-in)!`,
    details: [
      `RCI Demand — Res: ${rci.residential}% (${rci.resReason}) · Com: ${rci.commercial}% (${rci.comReason}) · Ind: ${rci.industrial}% (${rci.indReason}) | Growth: ${growth >= 0 ? `+${growth}` : growth}/t (${chosen.population}/${chosen.housingCap} cap).`,
      topRec
        ? `Next Priority — ${topRec.icon} ${topRec.headline}: ${topRec.detail}`
        : 'City supply lines, zoning districts, and public health are thriving cleanly.',
      ...(highPressureDist
        ? [
            `Rising Housing Pressure (${highPressureDist.housingPressurePct}%) in ${highPressureDist.districtName} — enable Inclusionary Zoning, zone Multi-Family Housing, or improve Transit.`,
          ]
        : []),
      ...(busiest
        ? [
            `Overloaded ${SERVICE_NAMES[busiest.kind] ?? busiest.kind} — serving ${Math.round(busiest.load)} residents with room for ${Math.round(busiest.capacity)} (${Math.round(busiest.ratio * 100)}%). Upgrade it or build another nearby.`,
          ]
        : []),
    ],
    focusTile: busiest ? { x: busiest.x, y: busiest.y } : chosen.capital ?? undefined,
  });

  // 3. Warmaster (Rivals, Invasions, Naval Blockades, Relics, Vassals & World Tension)
  const activeInvasion = getActiveInvasion(ctx);
  const scoutAlert = ctx.pendingScoutAlert ?? null;
  const tension = ctx.worldTension ?? evaluateWorldTension(ctx);
  const pacingDef = WARFARE_PACING_DEFS[ctx.warfarePacingMode ?? 'dynamic_tension'];
  const tierDef = WORLD_TENSION_TIER_DEFS[tension.tier];
  const vassals = ctx.civs.filter((c) => c.isAlive && c.vassalOf === chosen.id);
  const unlockedRelics = (ctx.relics ?? []).filter((r) => r.unlocked).length;
  const equippedRelics = (ctx.relics ?? []).filter((r) => r.unlocked && r.equipped).length;
  let marshalStatus: 'good' | 'warn' | 'urgent' = 'good';
  let marshalSummary = `${chosen.name} borders are ${tierDef.label.toLowerCase()} (Tension ${tension.score}/100, ${vassals.length} Vassal(s), ${equippedRelics}/3 War Relics active).`;
  let marshalFocus = chosen.capital ?? undefined;
  if (activeInvasion) {
    marshalStatus = 'urgent';
    marshalSummary = `INVASION ALERT (${activeInvasion.direction}): ${activeInvasion.title} — ${activeInvasion.unitIds.length} raider(s) remaining!`;
    marshalFocus = { x: activeInvasion.spawnX, y: activeInvasion.spawnY };
  } else if (boss) {
    marshalStatus = 'urgent';
    const bossName =
      boss.role === 'dragon' ? 'Elder Fire Drake' : boss.role === 'kraken' ? 'Abyssal Sea Kraken' : 'Stone Behemoth';
    marshalSummary = `MYTHIC THREAT: ${bossName} stalks the world (${Math.ceil(boss.hp)} HP) — slay it to claim a War Relic!`;
    marshalFocus = { x: Math.floor(boss.x), y: Math.floor(boss.y) };
  } else if (scoutAlert) {
    marshalStatus = 'urgent';
    marshalSummary = `🔭 SCOUT WARNING (${scoutAlert.direction}): Raiders arriving in ${scoutAlert.ticksUntilArrival} tick(s)!`;
  } else if (blockadedDocks > 0) {
    marshalStatus = 'urgent';
    marshalSummary = `NAVAL BLOCKADE: ${blockadedDocks} Harbor Dock(s) blockaded! Decree a Sea Fort or muster Warships.`;
    marshalFocus = firstBlockade ?? marshalFocus;
  } else if (warRivals.length > 0) {
    marshalStatus = 'warn';
    marshalSummary = `Open conflict with ${warRivals.map((c) => c.name).join(', ')}! Box-select squads (🎖️ Command / Shift+Drag) & right-click targets.`;
  } else if (tension.tier === 'armed_standoff' || tension.tier === 'flashpoint') {
    marshalStatus = 'warn';
    marshalSummary = `${tierDef.icon} World Tension ${tension.score}/100 (${tierDef.label}) — bolster Watchtowers, Citadels, or garrisons to deter raids!`;
  }
  reports.push({
    id: 'marshal',
    name: 'Warmaster Korin',
    role: 'Marshal of Realms',
    status: marshalStatus,
    summary: marshalSummary,
    details: [
      `World Tension: ${tension.score}/100 (${tierDef.label}) · Garrison Deterrence: -${tension.garrisonDeterrence} · Pacing: ${pacingDef.label} — ${tension.driverSummary}.`,
      avatar
        ? `Divine Avatar active (${Math.ceil(avatar.hp)}/${avatar.maxHp} HP) · Relics unlocked: ${unlockedRelics}/5 (${equippedRelics} slotted).`
        : `Champion War Relics: ${unlockedRelics}/5 unlocked (${equippedRelics}/3 slotted) · Vassals paying tribute: ${vassals.length}.`,
      breachedWalls > 0
        ? `${breachedWalls} breached wall section(s) detected — muster Sappers 🧨 or rebuild City Walls to seal gaps!`
        : 'Muster Rangers 🎯 on ramparts, Sappers 🧨 to breach/repair forts, Paladins ⚜️ for Valor Aura, and Sea Forts ⚓ to guard harbors.',
    ],
    focusTile: marshalFocus,
  });

  // 4. Elemental Warden (Volcanoes, Weather, Telegraphed Disasters & World Ecology)
  const dis =
    isCrisisEnabled(ctx, 'disasters') && ctx.activeDisaster && ctx.activeDisaster.targetCivId === chosen.id
      ? ctx.activeDisaster
      : null;
  const disDef = dis ? DISASTER_DEFS[dis.kind] : null;
  const disNeedsDecision = Boolean(dis && dis.stage === 'warning' && dis.chosenResponse === 'none');
  reports.push({
    id: 'elements',
    name: 'Warden Lyra',
    role: 'Elemental Watcher',
    status:
      fireCount > 3 || lavaCount > 4 || dis?.stage === 'impact' || disNeedsDecision
        ? 'urgent'
        : fireCount > 0 || dis
          ? 'warn'
          : 'good',
    summary: dis && disDef
      ? `${disDef.icon} ${disDef.title} (${dis.stage.toUpperCase()}, ${dis.ticksRemainingInStage}t)${disNeedsDecision ? ' — pick a pre-impact Emergency Plan now!' : ` · Plan: ${disDef.choices.find((c) => c.id === dis.chosenResponse)?.label ?? 'Prepared'}`}`
      : lavaCount > 0 || fireCount > 0
        ? `Active elemental surge: ${lavaCount} lava tiles and ${fireCount} burning blazes detected.`
        : `Weather balanced: ${ctx.weather.length} active cloud(s) across ${ctx.season} skies.`,
    details: [
      ...(dis && disDef ? [`Forecast: ${dis.summary ?? disDef.warningHeadline}`] : []),
      lavaCount > 0
        ? 'Cast Rain Cloud over flowing lava to quench blazes and crystallize gold-rich basalt!'
        : 'Use Raise/Lower Land to sculpt harbors, peaks, and defensive straits.',
      'Scorched earth recovers faster when watered with Rain Cloud or Bless Soil.',
    ],
    focusTile: dis ? dis.center : firstHazard,
  });

  // 4b. Safety Chief (fires, crime and the shops and factories that no station protects)
  const liveIncidents = (ctx.incidents ?? []).filter((i) => i.phase !== 'resolved' && i.civId === chosen.id);
  const liveFires = liveIncidents.filter((i) => i.kind === 'fire');
  const liveCrimes = liveIncidents.filter((i) => i.kind === 'crime');
  const worstIncident = liveFires[0] ?? liveCrimes[0];
  reports.push({
    id: 'safety',
    name: 'Chief Marlowe',
    role: 'Fire & Police Chief',
    status:
      liveFires.length > 1 || liveIncidents.some((i) => !i.covered)
        ? 'urgent'
        : liveIncidents.length > 0 || exposedFire + exposedPolice > 4
          ? 'warn'
          : 'good',
    summary:
      liveIncidents.length > 0
        ? `${liveFires.length} fire(s) and ${liveCrimes.length} crime(s) in progress.`
        : exposedFire + exposedPolice > 0
          ? `${exposedFire} factory/shop lot(s) have no fire cover and ${exposedPolice} shop(s) have no police cover.`
          : 'Every shop and factory is covered by fire and police. No emergencies.',
    details: [
      exposedFire > 0
        ? 'Build a Fire Station within 12 tiles of factories, workshops and warehouses: uncovered ones can burn down.'
        : 'Fire engines roll out from your Fire Stations the moment a blaze starts.',
      exposedPolice > 0
        ? 'Build a Precinct within 12 tiles of shops, banks and taverns: crime risk climbs without patrols and raids retail stock.'
        : 'Police cars patrol the streets near each Precinct and answer break-ins.',
    ],
    focusTile: worstIncident ? { x: worstIncident.x, y: worstIncident.y } : (firstExposedFire ?? firstExposedPolice),
  });

  const getCommuteStats = (c: WorldContext, civId: number): CommuteStats | undefined => {
    const m = c.commuteStatsByCiv as unknown;
    if (m instanceof Map) return m.get(civId) as CommuteStats | undefined;
    return (m as Record<number, CommuteStats> | undefined)?.[civId];
  };

  // 5. City Steward (Transit, Water Mains, Power Grid, Land Value & Treasury)
  const sysStatus: 'good' | 'warn' | 'urgent' = !sys
    ? 'warn'
    : sys.unroadedBuildings > 0 || sys.connectedRoadPct < 55 || sys.avgPollution >= 45 || sys.supplyChainPct < 60
      ? 'urgent'
      : sys.unwateredBuildings > 2 ||
          sys.unpoweredBuildings > 2 ||
          sys.congestedRoads >= 3 ||
          (chosen.era >= 2 && sys.poweredPct < 35) ||
          sys.employmentPct < 75
        ? 'warn'
        : 'good';
  const commute = chosen.commuteStats ?? getCommuteStats(ctx, chosen.id);
  const worstJam = worstBottleneck(commute?.topBottlenecks);
  const congestionTop = Boolean(
    sys && (sys.congestedRoads >= 3 || (worstJam !== undefined && worstJam.vcRatio >= 1))
  );
  // Congestion outranks the soft items (waste, crime, schooling) once it is severe, but not hard shortages.
  const hardShortage = Boolean(sys && (sys.unroadedBuildings > 0 || sys.unwateredBuildings > 0 || sys.unpoweredBuildings > 0));
  const congestionLeads = congestionTop && !hardShortage;
  const congestionAdvice = worstJam
    ? `Worst bottleneck at (${worstJam.x},${worstJam.y}): +${Math.round(worstJam.delaySec)}s delay, v/c ${worstJam.vcRatio.toFixed(2)} — repaint it as an Avenue, widen it, or add a Transit Depot 🚌 / Metro Station 🚇.`
    : 'Widen congested streets into Lv.2/3 Avenues or add a Transit Depot 🚌 / Metro Station 🚇.';
  reports.push({
    id: 'treasury',
    name: 'Steward Vera',
    role: 'Civic Comptroller',
    status: sysStatus,
    summary: sys
      ? `Tax ${chosen.taxRate ?? 9}% (+${sys.taxGoldPerTick.toFixed(1)}🪙/t), Supply ${sys.supplyChainPct}%, Education ${sys.educationLevel}%, Water ${sys.wateredPct}%, Power ${sys.poweredPct}%.`
      : 'Capital currently offline — rebuild a Town Hall to restore municipal treasury & grid.',
    details: sys
      ? [
          `Shortages: ${sys.unroadedBuildings} road · ${sys.unwateredBuildings} dry · ${sys.unpoweredBuildings} power | Supply ${sys.supplyChainPct}% · Jobs ${sys.employmentPct}% · Smog ${sys.avgPollution} · Crime ${sys.avgCrime}.`,
          sys.unroadedBuildings > 0
            ? 'Connect isolated neighborhoods to the Town Hall street grid with the Road tool.'
            : congestionLeads
              ? congestionAdvice
            : sys.unwateredBuildings > 0
              ? 'Place an Aqueduct along connected streets to pressurize dry Age II+ or dense blocks.'
              : sys.unpoweredBuildings > 0
                ? 'Build a Power Works next to a connected street to energize Age II+ high-rises.'
                : sys.supplyChainPct < 60
                  ? `Commercial goods supply is only ${sys.supplyChainPct}% — zone Industrial blocks near freight links, add Logistics Hubs, or turn on Port Imports at a Cargo Seaport/Quay.`
                  : sys.avgPollution >= 45
                    ? `City smog averages ${sys.avgPollution} — pass Clean Air filters or move smoky plants away from homes.`
                    : sys.employmentPct < 75
                      ? `Employment is ${sys.employmentPct}% — build more homes or transit links so workers can fill open jobs.`
                      : sys.avgWaste >= 55
                        ? 'Waste is accumulating — Decree a Recycling Works ♻️ so Sanitation Trucks scrub blocks and reclaim timber/stone.'
                        : sys.avgCrime >= 55
                          ? 'Build a Precinct Watch 🚓 to suppress neighborhood crime and restore full retail output.'
                          : sys.educationLevel < 58 && chosen.era >= 2
                            ? (chosen.educationReport?.elementaryCount ?? 0) > 0 && (chosen.educationReport?.highSchoolCount ?? 0) === 0
                              ? 'Build a High School 🎒 and Grand University 🎓 to complete the K-16 ladder, lift Education >= 58%, and unlock Office Towers.'
                              : 'Build a Schoolhouse 🏫, High School 🎒, and Grand University 🎓 to push Education >= 58% and unlock clean Office Towers.'
                            : sys.congestedRoads > 0
                              ? congestionAdvice
                              : 'Open City Hall to manage named Districts, local policies, City Budget (Taxes & Service Funding), or Ordinances.',
        ]
      : ['Place an Outpost to re-establish civic administration and street conduction.'],
    focusTile: (congestionLeads && worstJam ? { x: worstJam.x, y: worstJam.y } : undefined) ?? chosen.capital ?? undefined,
  });

  // 6. Dean Corvus (Workforce Pipeline, Brain Drain & Generational Cohorts)
  const wf = chosen.workforce ?? sys?.workforceTiers;
  const demo = chosen.demographics ?? sys?.demographics;
  const mig = chosen.migration ?? sys?.migration;
  const bottleneckLabels: Record<
    'office_tower' | 'mage_tower' | 'botanical_dome' | 'spaceport' | 'data_center' | 'pharma_lab' | 'electronics_plant',
    string
  > = {
    office_tower: 'Office Tower',
    mage_tower: 'Mage Tower',
    botanical_dome: 'Biodome',
    spaceport: 'Spaceport',
    data_center: 'Data Center',
    pharma_lab: 'Pharma Lab',
    electronics_plant: 'Electronics Plant',
  };
  const activeBottlenecks = (wf?.staffingBottlenecks ?? []).filter((b) => b.buildingCount > 0 && b.bottlenecked);
  const minStaffingRatio =
    activeBottlenecks.length > 0
      ? Math.min(...activeBottlenecks.map((b) => b.staffingRatio))
      : (wf?.highEraStaffingMult ?? 1);
  const scholarDeficit = activeBottlenecks.reduce(
    (sum, b) => sum + Math.max(0, b.requiredScholars - b.assignedScholars),
    0
  );
  const artisanDeficit = activeBottlenecks.reduce(
    (sum, b) => sum + Math.max(0, b.requiredArtisans - b.assignedArtisans),
    0
  );
  const brainDrainActive = Boolean(
    mig && (mig.netSkilledDelta < 0 || mig.brainDrainOut > 0 || mig.pushScore > mig.pullScore + 10)
  );
  const severeBrainDrain = Boolean(mig && (mig.netSkilledDelta <= -2 || mig.brainDrainOut >= 2));
  const agingDistrict = (demo?.districtCohorts ?? [])
    .filter((dc) => {
      if (!(dc.population > 0 && dc.seniorCareDemandFactor >= 1.15)) return false;
      const hasRes = residentialDistrictIds.has(dc.districtId);
      return (hasRes && dc.hospitalAccessPct < 60) || dc.parkAccessPct < 60 || dc.transitAccessPct < 50;
    })
    .sort((a, b) => {
      const aHosp = residentialDistrictIds.has(a.districtId) ? a.hospitalAccessPct : 100;
      const bHosp = residentialDistrictIds.has(b.districtId) ? b.hospitalAccessPct : 100;
      return aHosp + a.parkAccessPct + a.transitAccessPct - (bHosp + b.parkAccessPct + b.transitAccessPct);
    })[0];
  const agingCareDeficit = Boolean(
    demo &&
      (agingDistrict ||
        (demo.seniorCareDemandFactor >= 1.25 &&
          ((residentialCount > 0 && demo.hospitalAccessPct < 60) ||
            demo.parkAccessPct < 60 ||
            demo.transitAccessPct < 50)))
  );
  const demoStatus: 'good' | 'warn' | 'urgent' =
    (activeBottlenecks.length > 0 && minStaffingRatio < 0.65) || severeBrainDrain
      ? 'urgent'
      : activeBottlenecks.length > 0 || brainDrainActive || agingCareDeficit
        ? 'warn'
        : 'good';

  const bottleneckActionParts: string[] = [];
  if (scholarDeficit > 0) bottleneckActionParts.push('build Academy/University for Scholars');
  if (artisanDeficit > 0) bottleneckActionParts.push('build School/Workshop for Artisans');
  const bottleneckSummaryNames = activeBottlenecks.map((b) => bottleneckLabels[b.structure]).join(', ');

  const migrationFixParts: string[] = [];
  if (mig?.drivers.includes('high_tax')) migrationFixParts.push('lower Tax Rate');
  if (mig?.drivers.includes('smog')) migrationFixParts.push('enact Clean Air / add Parks');
  if (mig?.drivers.includes('housing_squeeze')) migrationFixParts.push('expand Housing');
  if (migrationFixParts.length === 0) migrationFixParts.push('raise Livability & build a University');

  const careNeeds: string[] = [];
  const careCheck = agingDistrict ?? demo;
  if (careCheck) {
    const careHasRes = agingDistrict ? residentialDistrictIds.has(agingDistrict.districtId) : residentialCount > 0;
    if (careHasRes && careCheck.hospitalAccessPct < 60) careNeeds.push('Hospitals');
    if (careCheck.parkAccessPct < 60) careNeeds.push('Parks/Biodomes');
    if (careCheck.transitAccessPct < 50) careNeeds.push('Transit/Metro');
  }

  const demoSummary =
    activeBottlenecks.length > 0
      ? `Skilled staffing bottleneck at ${bottleneckSummaryNames} (${Math.round(minStaffingRatio * 100)}% output) — ${bottleneckActionParts.join(' & ') || 'expand Schools & Universities'}!`
      : brainDrainActive && mig
        ? `Brain drain risk (${mig.netSkilledDelta >= 0 ? '+' : ''}${mig.netSkilledDelta} skilled, Push ${mig.pushScore} vs Pull ${mig.pullScore}) — ${migrationFixParts.join(', ')}!`
        : agingCareDeficit && demo
          ? `Aging ${agingDistrict ? `${agingDistrict.districtName} ` : ''}cohorts (${demo.seniorSharePct}% seniors, ×${demo.seniorCareDemandFactor.toFixed(2)} care demand) need ${careNeeds.join(', ') || 'care services'}.`
          : `Workforce ${wf ? `${wf.laborers}L / ${wf.artisans}A / ${wf.scholarsEngineers}S` : `${chosen.population}`} · Cohorts ${demo ? `${demo.youthSharePct}%Y/${demo.workingSharePct}%W/${demo.seniorSharePct}%S` : 'balanced'} · Net talent ${mig ? `${mig.netSkilledDelta >= 0 ? '+' : ''}${mig.netSkilledDelta}` : '0'}.`;

  reports.push({
    id: 'demographics',
    name: 'Dean Corvus',
    role: 'Guildmaster of Labor & Cohorts',
    status: demoStatus,
    summary: demoSummary,
    details: [
      activeBottlenecks.length > 0 && wf
        ? `Pipeline (${wf.laborers}L/${wf.artisans}A/${wf.scholarsEngineers}S · ×${wf.highEraStaffingMult.toFixed(2)} yield): ${bottleneckSummaryNames} short ${scholarDeficit} Scholar(s), ${artisanDeficit} Artisan(s) — ${bottleneckActionParts.join(' & ') || 'train more graduates'}.`
        : `Workforce Pipeline: ${wf ? `${wf.laborers} Laborers · ${wf.artisans} Artisans (cap ${wf.artisanCapacity}) · ${wf.scholarsEngineers} Scholars & Engineers (cap ${wf.scholarCapacity})` : 'Evaluating tiers'}.`,
      mig
        ? `Migration: ${mig.talentInflow} in / ${mig.brainDrainOut} out (net ${mig.netSkilledDelta >= 0 ? '+' : ''}${mig.netSkilledDelta}; Push ${mig.pushScore}/Pull ${mig.pullScore}${mig.drivers.length ? ` · ${mig.drivers.map((d) => d.replace(/_/g, ' ')).join(', ')}` : ''})${brainDrainActive ? ` — ${migrationFixParts.join(', ')}` : ''}.`
        : 'Talent migration balanced across regional borders.',
      demo
        ? `Cohorts (Avg ${demo.avgCohortAgeYears}y, School ×${demo.schoolDemandFactor.toFixed(2)}, Care ×${demo.seniorCareDemandFactor.toFixed(2)}): ${residentialCount > 0 ? `Hospital ${demo.hospitalAccessPct}% · ` : ''}Park ${demo.parkAccessPct}% · Transit ${demo.transitAccessPct}% · Treasury Pensions -${computeTreasuryPensionDrag(demo).toFixed(1)}🪙/t (gross -${demo.pensionCostGold.toFixed(1)}🪙/t, payroll net ${demo.netPensionBalanceGold >= 0 ? '+' : ''}${demo.netPensionBalanceGold.toFixed(1)}🪙/t)${agingDistrict ? ` — prioritize ${careNeeds.join(', ') || 'care'} in ${agingDistrict.districtName}` : ''}.`
        : 'Generational cohorts and pensions stable.',
    ],
    focusTile:
      activeBottlenecks.length > 0
        ? (firstBottleneckedSite ?? chosen.capital ?? undefined)
        : (chosen.capital ?? undefined),
  });

  // 7. Curator Aurelia (Tourism, Archaeology, Curations, Nightlife & Event Surges)
  const arch = chosen.archaeology ?? sys?.archaeology;
  const tourism = chosen.tourism ?? sys?.tourism;
  const artifacts = arch?.artifacts ?? [];
  const unslotted = artifacts.filter((a) => !a.slottedAt);
  const archSlots = arch?.slots ?? [];
  const openArchSlot = archSlots.find((s) => s.slottedArtifactIds.length < s.capacity);
  const damping = tourism?.crimeNightlifeDamping ?? 1;
  const dampingLossPct = Math.round((1 - damping) * 100);
  const activeSurges = (tourism?.activeEventSurges ?? []).filter((v) => v.phase !== 'idle');
  const surgeCongestion = tourism?.eventSurgeCongestionTiles ?? 0;

  const tourismStatus: 'good' | 'warn' | 'urgent' =
    damping < 0.65 && Boolean(tourism?.isNightlifeActive)
      ? 'urgent'
      : unslotted.length > 0 || damping < 0.95 || surgeCongestion >= 3
        ? 'warn'
        : 'good';

  const tourismSummary =
    unslotted.length > 0 && openArchSlot
      ? `${unslotted.length} uncurated artifact(s) ready to slot in Museum/Cathedral for themed set bonuses!`
      : unslotted.length > 0
        ? `${unslotted.length} uncurated artifact(s) need a Museum or Cathedral (${archSlots.length} built) to unlock curation bonuses!`
        : damping < 0.95
          ? `Crime/blight is damping Nightlife revenue by ${dampingLossPct}% (×${damping.toFixed(2)}, +${(tourism?.nightlifeGold ?? 0).toFixed(1)}🪙/t) — add Precinct Watch 🚓!`
          : surgeCongestion >= 3
            ? `Post-event egress surge crowding ${surgeCongestion} road(s) around venues — expand Transit/Metro lines!`
            : `${tourism?.visitorsTotal ?? 0} visitors (+${(tourism?.economy?.netTourismGold ?? tourism?.totalTourismGold ?? 0).toFixed(1)}🪙/t net) · ${arch?.activeSetCount ?? 0} curation set(s) · ${tourism?.isNightlifeActive ? 'Nightlife active' : 'Daytime'}.`;

  const gw = tourism?.arrivalsByGateway ?? { airport: 0, cruise: 0, ferry: 0, grandCentral: 0, highway: 0, airdock: 0, nature: 0 };
  reports.push({
    id: 'tourism',
    name: 'Curator Aurelia',
    role: 'Keeper of Heritage & Nightlife',
    status: tourismStatus,
    summary: tourismSummary,
    details: [
      unslotted.length > 0
        ? `Archaeology: ${artifacts.length} discovered (${unslotted.length} unslotted) — ${openArchSlot ? 'open City Hall → Artifact Curation or click Auto-Curate' : 'build a Museum or Cathedral to slot relics for themed set bonuses'}.`
        : `Archaeology: ${artifacts.length} relic(s), ${arch?.activeSetCount ?? 0} active set(s) (+${arch?.totalTourismBonus ?? 0} Tour · +${arch?.totalLoreBonus ?? 0} Lore · +${arch?.totalFaithBonus ?? 0} Faith).${firstRuinsSite ? ' Excavate ancient ruins or bore tunnels for more relics.' : ''}`,
      `Gateways: ✈️${gw.airport ?? 0} Airport · 🚢${gw.cruise ?? 0} Cruise · ⛴️${gw.ferry} Ferry · 🚉${gw.grandCentral} Grand Central · 🛣️${gw.highway} Highway · 🎈${gw.airdock} Airdock${gw.nature ? ` · 🌿${gw.nature} Nature` : ''} | Leisure +${(tourism?.leisureDistrictGold ?? 0).toFixed(1)}🪙/t · Nightlife +${(tourism?.nightlifeGold ?? 0).toFixed(1)}🪙/t.`,
      damping < 0.98
        ? `Nightlife Damping: -${dampingLossPct}% (×${damping.toFixed(2)}) from neighborhood crime/blight — deploy Precinct Watch 🚓, Courthouse ⚖️, or a Renewal Grant.`
        : activeSurges.length > 0
          ? `Event Surges: ${activeSurges.length} active venue(s) boosting transit by +${tourism?.eventTransitRidershipBoost ?? 0} riders across ${surgeCongestion} surge tile(s).`
          : 'Nightlife safety clean and venue transit corridors clear.',
    ],
    focusTile:
      openArchSlot
        ? { x: openArchSlot.x, y: openArchSlot.y }
        : unslotted[0]?.originTile ??
          (activeSurges[0] ? { x: activeSurges[0].x, y: activeSurges[0].y } : undefined) ??
          firstCulturalSite ??
          firstRuinsSite ??
          chosen.capital ??
          undefined,
  });

  return reports;
}
