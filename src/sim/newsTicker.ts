import { FACTION_DEFS, FACTION_ORDER } from './factions.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { EVENT_KIND_INFO, EVENT_PHASE_LABEL } from './events.ts';
import { NewsHeadline, SupplyProblemCause, WorldContext } from '../types.ts';
import { scenarioTimeLeftLabel } from './scenarios.ts';

const SUPPLY_CAUSE_LABEL: Record<SupplyProblemCause, string> = {
  no_suppliers: 'Nothing Makes Goods Yet',
  no_road_link: 'Shop Not On A Road',
  jammed_road: 'Freight Arterial Jam',
  blockaded_port: 'Blockaded Port',
  cut_off: 'Severed Supply Route',
  raw_cut_off: 'Factories Short Of Raw Materials',
};

/** First clause of a fix ("Build a Road ... (details)" -> "Build a Road ..."), short enough for a ticker line. */
function briefFix(fix: string): string {
  return fix.split(/ \(|:/)[0];
}

export function generateCityHeadlines(ctx: WorldContext): NewsHeadline[] {
  const headlines: NewsHeadline[] = [];
  const chosen = ctx.getCiv(ctx.chosenCivId) ?? ctx.civs.find((c) => c.isAlive);
  if (!chosen) return headlines;

  const stats = chosen.commuteStats ?? ctx.commuteStatsByCiv?.get(chosen.id);
  const cap = chosen.capital ?? undefined;

  if (ctx.pendingPetition) {
    headlines.push({
      id: `petition-${ctx.pendingPetition.id}`,
      text: `📋 Advisor Petition: ${ctx.pendingPetition.title} — Click to review proposal!`,
      severity: 'deal',
      actionKind: 'petition',
    });
  }

  const peace = ctx.pendingPeaceOffer;
  if (peace) {
    const from = ctx.getCiv(peace.fromCivId);
    headlines.push({
      id: `peace-${peace.id}`,
      text: `🕊️ ${from?.name ?? 'An enemy'} asks for peace — Click to accept or refuse!`,
      severity: 'urgent',
      focusTile: from?.capital ?? undefined,
      actionKind: 'peace',
    });
  }

  if (ctx.activeScenario && !ctx.activeScenario.completed) {
    const metCount = ctx.activeScenario.objectives.filter((o) => o.met).length;
    headlines.push({
      id: `scen-${ctx.activeScenario.id}`,
      text: `🏆 Scenario "${ctx.activeScenario.title}": ${metCount}/${ctx.activeScenario.objectives.length} objectives met (${ctx.activeScenario.failed ? 'deadline passed' : scenarioTimeLeftLabel(ctx, ctx.activeScenario)})`,
      severity: 'info',
      focusTile: cap,
    });
  }

  const activeInv = ctx.invasions?.find((inv) => inv.active && inv.targetCivId === chosen.id);
  if (activeInv) {
    headlines.push({
      id: `inv-${activeInv.id}`,
      text: `🚨 URGENT: ${activeInv.title} approaching from the ${activeInv.direction}!`,
      severity: 'urgent',
      focusTile: { x: activeInv.spawnX, y: activeInv.spawnY },
    });
  }

  // A rival fleet sailing at the player: urgent for the whole voyage, not just the one chronicle warning.
  for (const civ of ctx.civs) {
    const v = civ.aiRivalry?.naval;
    if (!civ.isAlive || !v || v.enemyId !== chosen.id || v.phase === 'returning') continue;
    const what =
      v.phase === 'muster' ? 'is gathering an invasion fleet' : v.phase === 'sailing' ? 'fleet is sailing at you' : 'troops are ashore';
    headlines.push({
      id: `naval-${civ.id}-${v.phase}`,
      text: `⚓ URGENT: ${civ.name} ${what} — landing near (${v.landing.x}, ${v.landing.y}). Garrison it!`,
      severity: v.phase === 'muster' ? 'warn' : 'urgent',
      focusTile: v.landing,
    });
  }

  if (ctx.activeDilemma) {
    if (ctx.activeDilemma.isCrisis) {
      headlines.push({
        id: `crisis-${ctx.activeDilemma.id}`,
        text: `🏛️ COUNCIL CRISIS: ${ctx.activeDilemma.title} — Convene City Council to respond!`,
        severity: ctx.activeDilemma.severity ?? 'urgent',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    } else {
      headlines.push({
        id: `dilemma-${ctx.activeDilemma.id}`,
        text: `⚖️ Civic Dilemma: ${ctx.activeDilemma.title} awaits your decree.`,
        severity: 'deal',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    }
  }

  if (ctx.activeRegionalBid) {
    const bid = ctx.activeRegionalBid;
    const leader = bid.leaderCivId !== null ? ctx.getCiv(bid.leaderCivId) : undefined;
    const leaderScore = bid.leaderCivId !== null ? (bid.scoresByCiv[bid.leaderCivId] ?? 0) : 0;
    headlines.push({
      id: `rbid-${bid.id}-${bid.remainingTicks}`,
      text: `🏆 Regional Bid (${bid.remainingTicks}t left): "${bid.title}" — ${leader?.name ?? 'Solaris'} leads (${leaderScore} pts)!`,
      severity: leader?.id === chosen.id ? 'good' : 'deal',
      focusTile: cap,
    });
  }

  if (chosen.diplomacyStandings) {
    for (const st of Object.values(chosen.diplomacyStandings)) {
      if (!st) continue;
      const other = ctx.getCiv(st.otherCivId);
      if (!other || !other.isAlive) continue;
      if (st.embargoActive && (chosen.relations[other.id] ?? 'neutral') !== 'war') {
        headlines.push({
          id: `embargo-${other.id}`,
          text: `🚫 Tariff Embargo: ${other.name} sanctions ${chosen.name} (Trust ${st.trust}/100${st.borderSmogSpillover > 0 ? ` · Smog ${st.borderSmogSpillover}` : ''})!`,
          severity: 'warn',
          focusTile: other.capital ?? cap,
        });
      }
    }
  }

  if (chosen.regionalCompetition) {
    const rc = chosen.regionalCompetition;
    if (rc.poachedWorkersDelta <= -3) {
      headlines.push({
        id: `poach-loss-${rc.poachedWorkersDelta}`,
        text: `📉 Regional Competition: Rivals poaching ${Math.abs(rc.poachedWorkersDelta)} skilled commuters (${rc.competitionGoldPerTick.toFixed(1)}🪙/t) — trim taxes or boost transit!`,
        severity: 'warn',
        actionKind: 'city_hall',
      });
    } else if (rc.rank === 1 && rc.poachedWorkersDelta >= 3) {
      headlines.push({
        id: `poach-win-${rc.tourismSharePct}`,
        text: `🌟 Regional #1 Magnet: ${chosen.name} captures ${rc.tourismSharePct}% continental visitors (+${rc.competitionGoldPerTick.toFixed(1)}🪙/t)!`,
        severity: 'good',
        actionKind: 'city_hall',
      });
    }
  }

  const spReport = chosen.supplyChainReport;
  if (spReport) {
    // Stockout headlines are suppressed while supply-chain crises are switched off (a stale report may linger).
    const stockoutsOn = isCrisisEnabled(ctx, 'supplyChain');
    const stockoutDist = stockoutsOn ? spReport.districtStatuses.find((d) => d.stockout) : undefined;
    // The worst problem spot names the cause and where to go; older reports without `problems` keep the generic text.
    const worstProblem = stockoutsOn
      ? spReport.problems?.find((p) => p.cause !== 'raw_cut_off') ?? spReport.problems?.[0]
      : undefined;
    const problemFocus = worstProblem ? { x: worstProblem.x, y: worstProblem.y } : cap;
    if (stockoutDist) {
      const cause = SUPPLY_CAUSE_LABEL[stockoutDist.cause ?? worstProblem?.cause ?? 'cut_off'] ??
        (stockoutDist.bottleneckBlocked ? 'Freight Arterial Jam' : 'Severed/Blockaded Supply');
      const fixText = (stockoutDist.fix ? briefFix(stockoutDist.fix) : undefined) ?? 'Build Freight Rail, Warehouse, or Canal bypass';
      headlines.push({
        id: `supply-dist-stockout-${stockoutDist.districtId}-${spReport.stockoutBuildingCount}`,
        text: `📦 District Stockout in ${stockoutDist.districtName} (${cause} · ${stockoutDist.supplyAccessPct}% access) — ${fixText}!`,
        severity: spReport.stockoutBuildingCount >= 3 ? 'urgent' : 'warn',
        focusTile: problemFocus,
        actionKind: 'city_hall',
      });
    } else if (stockoutsOn && spReport.stockoutBuildingCount > 0) {
      const jamDetail =
        spReport.jammedFreightCorridors > 0
          ? `${spReport.jammedFreightCorridors} jammed freight corridor(s)`
          : 'disconnected or blockaded suppliers';
      headlines.push({
        id: `supply-stockout-${spReport.stockoutBuildingCount}`,
        text: worstProblem
          ? `📦 Supply Stockout: ${spReport.stockoutBuildingCount} commercial building(s) out of goods (${SUPPLY_CAUSE_LABEL[worstProblem.cause]}) — ${briefFix(worstProblem.fixes[0])}!`
          : `📦 Supply Stockout: ${spReport.stockoutBuildingCount} commercial building(s) out of goods (${jamDetail}) — Add Warehouses or Freight Rail!`,
        severity: spReport.stockoutBuildingCount >= 3 ? 'urgent' : 'warn',
        focusTile: problemFocus,
        actionKind: 'city_hall',
      });
    }
    if (spReport.logisticsHubBonusPct >= 12) {
      headlines.push({
        id: `supply-hub-${spReport.logisticsHubBonusPct}`,
        text: `📦 Logistics Hub Network (+${spReport.logisticsHubBonusPct}% bonus, ×${spReport.spatialSupplyMult.toFixed(2)} retail): Warehouses, Freight Depots & Seaports humming!`,
        severity: 'good',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    }
  }

  if (stats && stats.topBottlenecks.length > 0) {
    const top = stats.topBottlenecks[0];
    headlines.push({
      id: `jam-${top.x}-${top.y}`,
      text: `⚠️ Commuter Delay (+${top.delaySec}s) at (${top.x}, ${top.y}) — Roundabouts or Transit can clear it.`,
      severity: 'warn',
      focusTile: { x: top.x, y: top.y },
      actionKind: 'route_query',
    });
  }

  if (stats && stats.potholedRoadCount > 0) {
    headlines.push({
      id: `potholes-${stats.potholedRoadCount}`,
      text: `🛣️ "${chosen.name} Commuters Dodging Potholes" — ${stats.potholedRoadCount} road segment(s) underfunded!`,
      severity: 'warn',
      actionKind: 'city_hall',
    });
  }

  if (chosen.factions) {
    for (const fid of FACTION_ORDER) {
      const st = chosen.factions[fid];
      if (!st) continue;
      const def = FACTION_DEFS[fid];
      if (st.status === 'revolt') {
        headlines.push({
          id: `fac-revolt-${fid}`,
          text: `${def.icon} ${def.name} IN REVOLT (${st.approval}/100): ${st.driverSummary} — ${def.revoltPenaltySummary}!`,
          severity: 'urgent',
          focusTile: cap,
          actionKind: 'city_hall',
        });
      } else if (st.status === 'angry') {
        headlines.push({
          id: `fac-angry-${fid}`,
          text: `${def.icon} ${def.name} Unrest (${st.approval}/100): ${st.driverSummary}.`,
          severity: 'warn',
          focusTile: cap,
          actionKind: 'city_hall',
        });
      } else if (st.status === 'exalted') {
        headlines.push({
          id: `fac-exalted-${fid}`,
          text: `${def.icon} ${def.name} EXALTED (${st.approval}/100): ${def.exaltedPerkSummary}!`,
          severity: 'good',
          focusTile: cap,
          actionKind: 'city_hall',
        });
      }
    }
  }

  if (stats && stats.avgNoise >= 55) {
    headlines.push({
      id: `noise-${stats.avgNoise}`,
      text: `🔊 Rising Corridor Noise (${stats.avgNoise} dB avg) — Plant parks or tree boulevards to shield neighborhoods.`,
      severity: 'info',
      focusTile: cap,
    });
  }

  if (stats && stats.transitRidership > 0) {
    const sharePct = Math.max(
      0,
      Math.min(
        100,
        (stats.modeSplitPct.bus ?? 0) +
          (stats.modeSplitPct.tram ?? 0) +
          (stats.modeSplitPct.subway ?? 0) +
          (stats.modeSplitPct.rail ?? 0) +
          (stats.modeSplitPct.ferry ?? 0)
      )
    );
    headlines.push({
      id: `transit-share-${ctx.totalTicks}`,
      text: `🚆 Mass Transit Carrying ${sharePct}% of ${chosen.name} Trips (${stats.transitRidership} daily riders, ${stats.fareboxRecoveryPct}% farebox)!`,
      severity: sharePct >= 25 ? 'good' : 'info',
      actionKind: 'city_hall',
    });
  }

  if (stats && stats.freightRailSharePct > 0) {
    headlines.push({
      id: `freight-${stats.freightRailSharePct}`,
      text: `📦 Freight Rail Depots shifting ${stats.freightRailSharePct}% of heavy cargo off city streets.`,
      severity: 'good',
      actionKind: 'city_hall',
    });
  }

  if ((chosen.festivalTimer ?? 0) > 0) {
    headlines.push({
      id: `fest-${ctx.paceYear}`,
      text: `🎉 Grand Street Festival underway in ${chosen.name}! Retail & civic joy surging.`,
      severity: 'good',
      focusTile: cap,
    });
  }

  if (ctx.macroCycle && ctx.macroCycle.current !== 'balanced_growth') {
    headlines.push({
      id: `macro-${ctx.macroCycle.current}-${ctx.macroCycle.remainingTicks}`,
      text: `${ctx.macroCycle.headline} (${ctx.macroCycle.remainingTicks}t remaining)`,
      severity:
        ctx.macroCycle.current === 'credit_crunch' || ctx.macroCycle.current === 'materials_shortage'
          ? 'warn'
          : 'good',
      actionKind: 'city_hall',
    });
  }

  const haz = chosen.hazardReport;
  if (haz && isCrisisEnabled(ctx, 'disasters')) {
    if (haz.activeFloodedTiles > 0) {
      headlines.push({
        id: `flood-${haz.activeFloodedTiles}`,
        text: `🌊 Storm Surge Flooding: ${haz.activeFloodedTiles} lowland tile(s) inundated (${haz.floodResiliencePct}% seawall resilience) — Build Quays, Canals, or mobilize Flood Crews!`,
        severity: haz.activeFloodedTiles >= 3 ? 'urgent' : 'warn',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    } else if (haz.epidemicRiskPct >= 65 && haz.activePlagueTiles > 0) {
      headlines.push({
        id: `epidemic-${haz.epidemicRiskPct}`,
        text: `☣️ Transit Contagion Risk (${haz.epidemicRiskPct}%): Crowded lines risk spreading blight — Fund Hospitals or enact Quarantine Protocol!`,
        severity: 'warn',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    }
  }

  const neigh = chosen.neighborhoodReport;
  if (neigh) {
    const blightedDist = isCrisisEnabled(ctx, 'disasters')
      ? neigh.districtReports.find((d) => d.status === 'blighted')
      : undefined;
    const heritageDist = neigh.districtReports.find((d) => d.status === 'heritage_quarter');
    if (blightedDist) {
      headlines.push({
        id: `blight-${blightedDist.districtId}`,
        text: `🏚️ Urban Blight in ${blightedDist.districtName} (${blightedDist.blightPct}% blighted) — Expand sanitation/police or award a District Renewal Grant!`,
        severity: 'warn',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    } else if (heritageDist) {
      headlines.push({
        id: `heritage-${heritageDist.districtId}`,
        text: `🏛️ Heritage Quarter "${heritageDist.districtName}" (${heritageDist.heritageScore} pts): Historic landmarks boosting tourism ×${heritageDist.tourismHeritageMult.toFixed(2)}!`,
        severity: 'good',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    }
  }

  const arch = chosen.archaeology;
  if (arch) {
    const unslottedCount = arch.artifacts.filter((a) => !a.slottedAt).length;
    const openSlot = arch.slots.find((s) => s.slottedArtifactIds.length < s.capacity);
    if (unslottedCount > 0 && openSlot) {
      headlines.push({
        id: `relic-vault-${unslottedCount}-${openSlot.x}-${openSlot.y}`,
        text: `🏺 ${unslottedCount} Uncurated Relic(s) in Vault — Exhibit in your ${openSlot.structure === 'cathedral' ? 'Cathedral' : 'Museum'} (${openSlot.x}, ${openSlot.y}) for Tourism, Lore & Land Value!`,
        severity: 'deal',
        focusTile: { x: openSlot.x, y: openSlot.y },
        actionKind: 'city_hall',
      });
    } else if (arch.activeSetCount > 0) {
      headlines.push({
        id: `relic-set-${arch.activeSetCount}`,
        text: `✨ Curated Relic Exhibition (${arch.activeSetCount} Active Set${arch.activeSetCount > 1 ? 's' : ''}): +${arch.totalTourismBonus} Tourism · +${arch.totalLoreBonus} Lore · +${arch.totalFaithBonus} Faith!`,
        severity: 'good',
        focusTile: arch.slots[0] ? { x: arch.slots[0].x, y: arch.slots[0].y } : cap,
        actionKind: 'city_hall',
      });
    }
  }

  const tour = chosen.tourism;
  if (tour) {
    const surgeVenue = tour.activeEventSurges.find((v) => v.phase === 'post_event_surge');
    if (surgeVenue) {
      headlines.push({
        id: `event-surge-${surgeVenue.x}-${surgeVenue.y}`,
        text: `🏟️ Post-Event Crowd Egress at ${surgeVenue.structure === 'stadium' ? 'Grand Stadium' : 'Opera House'} (${surgeVenue.x}, ${surgeVenue.y}): +${surgeVenue.roadSurgeLoad}% street traffic & +${surgeVenue.transitRidershipBoost} transit riders!`,
        severity: 'info',
        focusTile: { x: surgeVenue.x, y: surgeVenue.y },
      });
    }
  }

  const wf = chosen.workforce;
  const mig = chosen.migration;
  if (ctx.crisisSettings?.enabled !== false) {
    if (wf && wf.highEraStaffingMult < 0.75) {
      headlines.push({
        id: `staffing-shortage-${Math.round(wf.highEraStaffingMult * 100)}`,
        text: `🎓 Skilled Staffing Shortage (${Math.round(wf.highEraStaffingMult * 100)}% high-era yield) — Build Schools, Workshops & Universities!`,
        severity: 'warn',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    } else if (mig && mig.brainDrainOut >= 2) {
      headlines.push({
        id: `brain-drain-${mig.brainDrainOut}`,
        text: `🧭 Brain Drain Alert: ${mig.brainDrainOut} skilled citizens emigrated — trim high taxes, scrub smog, or build a University!`,
        severity: 'warn',
        focusTile: cap,
        actionKind: 'city_hall',
      });
    }
  }

  const peak = chosen.utilityPeakReport;
  if (peak && (peak.gridStatus === 'rolling_brownouts' || peak.gridStatus === 'grid_blackout')) {
    headlines.push({
      id: `grid-${peak.gridStatus}-${peak.brownoutBuildingCount}`,
      text:
        peak.gridStatus === 'grid_blackout'
          ? `⚡ BLACKOUT: ${peak.brownoutBuildingCount} buildings dark (load ${Math.round(peak.powerLoadPct)}%) — add Power Works or Substations!`
          : `⚡ Rolling Brownouts: ${peak.brownoutBuildingCount} buildings losing power (load ${Math.round(peak.powerLoadPct)}%) — add Power Works or set grid priority in City Hall.`,
      severity: peak.gridStatus === 'grid_blackout' ? 'urgent' : 'warn',
      focusTile: cap,
      actionKind: 'city_hall',
    });
  }
  if (peak && peak.waterStatus === 'low_pressure') {
    headlines.push({
      id: `water-low-${peak.lowPressureBuildingCount}`,
      text: `🚰 Low Water Pressure: ${peak.lowPressureBuildingCount} buildings short of water — extend Aqueducts / Water Mains.`,
      severity: 'warn',
      focusTile: cap,
      actionKind: 'city_hall',
    });
  }

  if ((chosen.bonds?.length ?? 0) > 0) {
    const debt = chosen.bonds!.reduce((s, b) => s + b.principal, 0);
    const arrears = chosen.bonds!.reduce((s, b) => s + (b.arrears ?? 0), 0);
    const missed = chosen.bonds!.reduce((s, b) => s + (b.missedPayments ?? 0), 0);
    headlines.push(
      arrears > 0
        ? {
            id: `bonds-arrears-${Math.round(arrears)}`,
            text: `🏦 Bond Arrears: ${Math.round(arrears)}🪙 overdue (${missed} missed payment${missed === 1 ? '' : 's'}, 5% late penalty) — raise gold or your credit rating falls.`,
            severity: 'warn',
            actionKind: 'city_hall',
          }
        : {
            id: `bonds-${debt}`,
            text: `🏦 Municipal Bonds (${chosen.creditRating ?? 'AA'} rating): ${Math.round(debt)}🪙 principal active.`,
            severity: 'info',
            actionKind: 'city_hall',
          }
    );
  }

  // City events (sim/events.ts): what is on now, and the worst problem it is causing.
  for (const ev of (ctx.events ?? []).filter((e) => e.civId === chosen.id && e.phase !== 'done').slice(0, 2)) {
    const info = EVENT_KIND_INFO[ev.kind];
    const worst = ev.issues[0];
    headlines.push({
      id: `event-${ev.id}-${ev.phase}-${worst ? worst.kind : 'ok'}`,
      text: worst
        ? `${info.icon} ${ev.title}: ${worst.title} - ${briefFix(worst.fix)}!`
        : ev.phase === 'announced'
          ? `${info.icon} ${ev.title} is coming up: ${ev.attendance.toLocaleString('en-US')} expected.`
          : `${info.icon} ${ev.title}: ${EVENT_PHASE_LABEL[ev.phase].toLowerCase()}.`,
      severity: worst && worst.severity >= 70 ? 'warn' : 'info',
      focusTile: { x: ev.x, y: ev.y },
    });
  }

  // The newest chronicle events (discoveries, rival news, warnings) are what just happened: they always get their
  // slots, so a city with many standing headlines does not push them out at the 10-headline cap below.
  const chronicleHeadlines: NewsHeadline[] = ctx.chronicle.slice(0, 3).map((entry) => ({
    id: `chron-${entry.id}`,
    text: entry.text,
    severity: entry.severity,
    focusTile: entry.focusTile,
  }));

  if (headlines.length + chronicleHeadlines.length < 3) {
    headlines.push({
      id: `tip-roads-${chosen.id}`,
      text: `🏛️ Civic Gazette: ${chosen.name} thrives at Pop ${chosen.population} · Press \\ for Underground X-Ray or Shift+F for Follow-Cam.`,
      severity: 'info',
      focusTile: cap,
    });
  }

  // Most severe first (stable within a severity) so warnings are not the ones the cap drops.
  const rank = (sev: NewsHeadline['severity']): number =>
    sev === 'urgent' ? 0 : sev === 'warn' ? 1 : sev === 'deal' ? 2 : 3;
  const standing = headlines
    .map((h, i) => ({ h, i }))
    .sort((a, b) => rank(a.h.severity) - rank(b.h.severity) || a.i - b.i)
    .map((e) => e.h);
  return [...standing.slice(0, 10 - chronicleHeadlines.length), ...chronicleHeadlines];
}
