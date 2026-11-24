import { NewsHeadline, WorldContext } from '../types.ts';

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

  if (ctx.activeScenario && !ctx.activeScenario.completed) {
    const metCount = ctx.activeScenario.objectives.filter((o) => o.met).length;
    headlines.push({
      id: `scen-${ctx.activeScenario.id}`,
      text: `🏆 Scenario "${ctx.activeScenario.title}": ${metCount}/${ctx.activeScenario.objectives.length} objectives met (Year ${ctx.year}/${ctx.activeScenario.deadlineYear})`,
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
      id: `fest-${ctx.year}`,
      text: `🎉 Grand Street Festival underway in ${chosen.name}! Retail & civic joy surging.`,
      severity: 'good',
      focusTile: cap,
    });
  }

  if ((chosen.bonds?.length ?? 0) > 0) {
    const debt = chosen.bonds!.reduce((s, b) => s + b.principal, 0);
    headlines.push({
      id: `bonds-${debt}`,
      text: `🏦 Municipal Bonds (${chosen.creditRating ?? 'AA'} rating): ${Math.round(debt)}🪙 principal active.`,
      severity: 'info',
      actionKind: 'city_hall',
    });
  }

  for (const entry of ctx.chronicle.slice(0, 3)) {
    headlines.push({
      id: `chron-${entry.id}`,
      text: entry.text,
      severity: entry.severity,
      focusTile: entry.focusTile,
    });
  }

  if (headlines.length < 3) {
    headlines.push({
      id: `tip-roads-${chosen.id}`,
      text: `🏛️ Civic Gazette: ${chosen.name} thrives at Pop ${chosen.population} · Press \\ for Underground X-Ray or Shift+F for Follow-Cam.`,
      severity: 'info',
      focusTile: cap,
    });
  }

  return headlines.slice(0, 10);
}
