/**
 * Pure HTML builder for City Hall's Transit Manager panel (no DOM globals).
 */
import { renderStopEditorHtml } from '../render/routeQuery.ts';
import { TRANSIT_MODE_ICON, planLineRoute, transitLineColor } from '../render3d/dynamic/transitService.ts';
import { AERIAL_MODE_SPECS } from '../sim/aerialTransit.ts';
import type { WorldState } from '../sim/engine.ts';
import { countLineStops, formatAvgCommute } from '../sim/trafficThresholds.ts';
import {
  computeTransitFleetBalancePlan,
  formatLineFleetBadgeHtml,
  renderTransitBalanceBannerHtml,
} from '../sim/transitAutoBalance.ts';
import {
  MAX_TRANSIT_CAPACITY_LEVEL,
  MAX_TRANSIT_FLEET,
  TRANSIT_SCHEDULE_DEFS,
  getTransitCapacityLevelMult,
  transitLineUpgradeCost,
} from '../sim/transitEconomics.ts';
import type { Civilization, Tile, TransitLine } from '../types.ts';

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** planLineRoute result per line object, valid while the line keeps the same path array (lines are rebuilt as new objects). */
const lineRoutedCache = new WeakMap<TransitLine, { path: TransitLine['path']; routed: boolean }>();
export function isLineRoutedCached(l: TransitLine, tiles: Tile[][]): boolean {
  const hit = lineRoutedCache.get(l);
  if (hit && hit.path === l.path) return hit.routed;
  const routed = planLineRoute(l, tiles) !== null;
  lineRoutedCache.set(l, { path: l.path, routed });
  return routed;
}

export interface CityTransitManagerViewParams {
  state: WorldState;
  chosen: Civilization;
  transitRenamingId: string | null;
  aerialRenamingId: string | null;
  aerialDeletingId?: string | null;
}

export function renderCityTransitManagerHtml(params: CityTransitManagerViewParams): string {
  const { state, chosen, transitRenamingId, aerialRenamingId, aerialDeletingId = null } = params;
  const cStats = chosen.commuteStats ?? state.commuteStatsByCiv.get(chosen.id);
  const civLines = state.transitLines.filter((l) => l.civId === chosen.id);
  const ms = cStats?.modeSplitPct;
  const surgeOn = Boolean(chosen.rushHourSurgeTolls);
  const cordonGold = cStats?.congestionZoneGold ?? 0;
  const expressCount =
    cStats?.expressLineCount ?? civLines.filter((l) => l.schedule === 'rush_express').length;
  const crowdedCount =
    cStats?.overcrowdedLineCount ?? civLines.filter((l) => l.overcrowded).length;
  const surgeBtnHtml = `<button type="button" class="mini-btn" data-transit-op="toggle-surge-tolls" aria-pressed="${surgeOn ? 'true' : 'false'}" title="Scale Toll Booth fees 1.75x in Morning/Evening Rush and 0.85x at Quiet Night">${surgeOn ? '⚡ Surge Tolls: ON (1.75×)' : '🛣️ Surge Tolls: OFF'}</button>`;
  const unreachable = (cStats as { unreachableTrips?: number } | undefined)?.unreachableTrips ?? 0;
  const unreachableHtml =
    unreachable > 0
      ? `<div class="insp-k" style="margin-top:4px;color:#fca5a5;">⚠️ ${unreachable} trip${unreachable === 1 ? '' : 's'} can't reach work</div>`
      : '';
  const bottlenecks = cStats?.topBottlenecks ?? [];
  const bottleneckHtml =
    bottlenecks.length > 0
      ? `<div class="insp-k" style="margin-top:4px;">🚧 Bottlenecks: ${bottlenecks
          .map(
            (b) =>
              `<button type="button" class="mini-btn" data-focus-x="${b.x}" data-focus-y="${b.y}" title="Jump to this junction">(${b.x},${b.y}) +${Math.round(b.delaySec)}s · v/c ${b.vcRatio.toFixed(2)}</button>`
          )
          .join(' ')}</div>`
      : '';
  const splitHtml = cStats && ms
    ? `<div class="regional-card" style="margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>🚦 Mode Split &amp; Network Performance</strong>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${surgeBtnHtml}
                <button type="button" class="mini-btn" data-transit-op="open-builder" data-line-mode="tour_bus" title="Click Tour Bus stops, Airports, Cruise Piers, Hotels &amp; Sightseeing landmarks to build a Tour Bus loop">🚍 + New Tour Bus</button>
                <button type="button" class="mini-btn" data-transit-op="auto-line">+ Connect Custom Line</button>
              </div>
            </div>
            <div class="insp-k" style="margin-top:4px;">
              Avg Commute: <strong>${formatAvgCommute(cStats)}</strong> · Ridership: <strong>${cStats.transitRidership}</strong> · Farebox: <strong>+${cStats.transitFareGold}🪙 / -${cStats.transitUpkeepGold}🪙 (${cStats.fareboxRecoveryPct}%)</strong> · Tolls: <strong>+${cStats.totalTollGold}🪙${cStats.rushSurgeActive ? ' ⚡' : ''}</strong> · Cordon: <strong>+${cordonGold}🪙</strong> · Express: <strong>${expressCount}</strong> · Overcrowded: <strong>${crowdedCount > 0 ? `⚠️ ${crowdedCount} &gt;90% load` : '0 (&le;90% load)'}</strong>
            </div>
            ${unreachableHtml}${bottleneckHtml}
            <div class="insp-k" style="margin-top:4px;">
              Pavement: <strong>${cStats.avgRoadCondition}%</strong> (${cStats.potholedRoadCount} potholes) · Avg Noise: <strong>${cStats.avgNoise} dB</strong>
            </div>
            <div class="insp-k" style="margin-top:4px;">
              🚶 Walk <strong>${ms.walk}%</strong> · 🚗 Car <strong>${ms.car}%</strong> · 🛣️ Hwy <strong>${ms.highway}%</strong> · 🅿️ P&amp;R <strong>${ms.park_and_ride}%</strong> · 🚌 Bus <strong>${ms.bus}%</strong> · 🚋 Tram <strong>${ms.tram}%</strong> · 🚇 Sub <strong>${ms.subway}%</strong> · 🚆 Rail <strong>${ms.rail}%</strong> · ⛴️ Ferry <strong>${ms.ferry}%</strong>
            </div>
          </div>`
    : `<div class="regional-card" style="margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="insp-k">Build Roads, Transit Depots, Tour Bus Hubs, Rail Stations, Tram Stops, or Ferry Terminals to track OD Mode Split.</span>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${surgeBtnHtml}
                <button type="button" class="mini-btn" data-transit-op="open-builder" data-line-mode="metro" title="Click subway stations on the map to build a custom Metro line">🗺️ + New Metro Line</button>
                <button type="button" class="mini-btn" data-transit-op="open-builder" data-line-mode="rail" title="Click train stations on the map to build a custom Rail line">🚆 + New Rail Line</button>
                <button type="button" class="mini-btn" data-transit-op="open-builder" data-line-mode="tour_bus" title="Click Tour Bus stops, Airports, Cruise Piers, Hotels &amp; Sightseeing landmarks to build a Tour Bus loop">🚍 + New Tour Bus</button>
                <button type="button" class="mini-btn" data-transit-op="auto-line" title="Auto-connect the next unlinked corridor">+ Quick Auto-Link</button>
              </div>
            </div>
          </div>`;
  // Map each stop coordinate to all passenger lines serving it so cards show real Transfer Interchanges
  const linesAtStop = new Map<string, TransitLine[]>();
  for (const cl of civLines) {
    if (cl.serviceKind === 'freight' || cl.mode === 'freight_rail') continue;
    const seen = new Set<string>();
    for (const pt of [cl.from, ...(cl.stops ?? []), cl.to]) {
      const k = `${pt.x},${pt.y}`;
      if (seen.has(k)) continue;
      seen.add(k);
      let arr = linesAtStop.get(k);
      if (!arr) {
        arr = [];
        linesAtStop.set(k, arr);
      }
      arr.push(cl);
    }
  }
  const civAerial = (state.aerialLines ?? []).filter((a) => a.ownerCivId === chosen.id);
  const fleetPlan = computeTransitFleetBalancePlan(civLines);
  const fleetActionById = new Map(fleetPlan.actions.map((a) => [a.lineId, a]));
  const seasonalAutoOn = Boolean(chosen.autoBalanceTransitSeasonal);
  const seasonalHint = chosen.tourism?.seasonalWave
    ? `<div class="insp-k" style="margin-bottom:4px;">📅 <strong>${esc(chosen.tourism.seasonalWave.headline)}</strong> · <button type="button" class="${seasonalAutoOn ? 'primary-btn' : 'mini-btn'}" data-transit-op="toggle-seasonal-autobalance" aria-pressed="${seasonalAutoOn}">Auto-Rebalance Each Season: ${seasonalAutoOn ? 'On' : 'Off'}</button></div>`
    : `<div class="insp-k" style="margin-bottom:4px;"><button type="button" class="${seasonalAutoOn ? 'primary-btn' : 'mini-btn'}" data-transit-op="toggle-seasonal-autobalance" aria-pressed="${seasonalAutoOn}">Auto-Rebalance Each Season: ${seasonalAutoOn ? 'On' : 'Off'}</button></div>`;
  const fleetBannerHtml =
    civLines.length > 0 || civAerial.length > 0
      ? `${seasonalHint}${civLines.length > 0 ? renderTransitBalanceBannerHtml(fleetPlan) : ''}`
      : '';
  const linesHtml =
    civLines.length > 0
      ? `<div class="regional-grid" style="max-height:420px;overflow-y:auto;">${civLines
          .map((l) => {
            const fleet = l.fleetSize ?? 1;
            const capLv = Math.max(
              1,
              Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(l.capacityLevel || 1))
            );
            const capCost = transitLineUpgradeCost(l.mode, capLv);
            const capMultPct = Math.round(getTransitCapacityLevelMult(capLv) * 100);
            const capBtnHtml =
              capLv < MAX_TRANSIT_CAPACITY_LEVEL
                ? `<button type="button" class="mini-btn" data-transit-op="cap-upgrade" data-line-id="${esc(l.id)}" ${!state.infiniteMana && chosen.gold < capCost ? 'disabled' : ''} title="Upgrade vehicle/consist capacity (${Math.round(getTransitCapacityLevelMult(capLv + 1) * 100)}% cap${capLv + 1 === 4 ? ', -15% headway' : ''})">⬆ Cap Lv ${capLv}->${capLv + 1} (${capCost}🪙)</button>`
                : `<button type="button" class="mini-btn" disabled title="Maximum automated express capacity reached">✦ Cap Lv ${MAX_TRANSIT_CAPACITY_LEVEL} Max</button>`;
            const fare = l.fareTier ?? 'standard';
            const sched = l.schedule ?? 'all_day';
            const schedLabel = TRANSIT_SCHEDULE_DEFS[sched]?.shortLabel ?? '🕒 All-Day';
            const headway = l.headwayMin ?? 10;
            const hasHubBonus = (l.stationTransferBonus ?? 0) > 0 || Boolean(l.isTransferHub);
            const modeIcon = (l.mode === 'tour_bus' ? '🚍' : TRANSIT_MODE_ICON[l.mode]) ?? '';
            const modeLabel =
              l.mode === 'tour_bus'
                ? 'Tour Bus'
                : l.mode === 'el_rail'
                  ? 'El-Rail'
                  : l.mode === 'freight_rail'
                    ? 'Freight Rail'
                    : l.mode.charAt(0).toUpperCase() + l.mode.slice(1);
            const label = l.name ?? `${modeLabel} (${l.from.x},${l.from.y}→${l.to.x},${l.to.y})`;
            const lineCol = transitLineColor(l);
            const transfers = new Map<string, TransitLine>();
            for (const pt of [l.from, ...(l.stops ?? []), l.to]) {
              for (const other of linesAtStop.get(`${pt.x},${pt.y}`) ?? []) {
                if (other.id !== l.id) transfers.set(other.id, other);
              }
            }
            const transferHtml =
              transfers.size > 0
                ? ` · ⇄ ${[...transfers.values()]
                    .slice(0, 3)
                    .map(
                      (o) =>
                        `<span style="display:inline-flex;align-items:center;gap:3px;"><span class="civ-dot" style="background:${transitLineColor(o)};width:7px;height:7px;"></span>${esc(
                          o.name ??
                            (o.mode === 'tour_bus'
                              ? 'Tour Bus'
                              : o.mode === 'el_rail'
                                ? 'El-Rail'
                                : o.mode === 'freight_rail'
                                  ? 'Freight Rail'
                                  : o.mode.charAt(0).toUpperCase() + o.mode.slice(1))
                        )}</span>`
                    )
                    .join(' ')}`
                : '';
            // Per-line economics from the traffic solver (trafficSolver.ts): fares in, running cost out.
            const lineNet = (l.fareRevenue ?? 0) - (l.operatingCost ?? 0);
            const lineEconHtml =
              l.fareRevenue !== undefined || l.operatingCost !== undefined
                ? ` · <span style="color:${lineNet >= 0 ? '#86efac' : '#fca5a5'}" title="Fares ${(l.fareRevenue ?? 0).toFixed(1)}🪙/t − running cost ${(l.operatingCost ?? 0).toFixed(1)}🪙/t">${lineNet >= 0 ? '+' : ''}${lineNet.toFixed(1)}🪙/t net</span>`
                : '';
            // A failed routing falls back to the two anchors as the path, so test the real route, not the path length
            const routed =
              l.mode === 'ferry' ? Boolean(l.path && l.path.length >= 2) : isLineRoutedCached(l, state.tiles);
            const stopCount = countLineStops(l);
            const routeInfo = routed
              ? `${l.path!.length} tiles · ${stopCount} stops${l.loop ? ' · 🔄 Loop' : ''}`
              : l.mode === 'ferry'
                ? 'open water'
                : '⚠️ not routed: no connected track or road';
            return `<div class="regional-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                    <strong><span class="civ-dot" style="background:${lineCol}"></span>${modeIcon} ${esc(label)}${l.loop ? ' 🔄' : ''}</strong>
                    <span class="insp-k">${esc(routeInfo)} · Every ${headway}m · ${l.riders} riders${(l.eventSurgeRiders ?? 0) > 0 ? ` · 🏟️+${l.eventSurgeRiders} surge` : ''}${(l.seasonalTouristRiders ?? 0) > 0 ? ` · 📅+${l.seasonalTouristRiders} seasonal` : ''} · ${l.peakLoadPct ?? 0}% load${capLv > 1 ? ` · Cap Lv.${capLv} (${capMultPct}%)` : ''}${hasHubBonus ? ' · 🅿️+Hub' : ''}${l.overcrowded ? ' · ⚠️ Crowded' : ''}${lineEconHtml}${transferHtml} ${formatLineFleetBadgeHtml(fleetActionById.get(l.id))}</span>
                  </div>
                  <div style="display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap;">
                    <button type="button" class="mini-btn" data-transit-op="ride" data-line-id="${esc(l.id)}" ${
                      routed || l.mode === 'ferry'
                        ? 'title="Follow a vehicle on this line with the camera"'
                        : 'disabled title="Nothing runs on this line yet: it has no connected track or road"'
                    }>🎥 Ride</button>
                    ${
                      l.mode !== 'metro' && (routed || l.mode === 'ferry')
                        ? `<button type="button" class="mini-btn" data-transit-op="ride-cab" data-line-id="${esc(l.id)}" title="Ride first-person in the cab of this line">🚂 Cab</button>`
                        : ''
                    }
                    <button type="button" class="mini-btn" data-transit-op="edit-on-map" data-line-id="${esc(l.id)}" title="Edit this line's stops, color &amp; loop directly on the map">🗺️ Edit Route</button>
                    <button type="button" class="mini-btn" data-transit-op="color-cycle" data-line-id="${esc(l.id)}" title="Cycle line color">🎨 Color</button>
                    ${
                      transitRenamingId === l.id
                        ? `<input type="text" class="text-input" style="max-width:160px;padding:2px 6px;" data-transit-rename-input="${esc(l.id)}" maxlength="40" value="${esc(l.name ?? '')}" aria-label="New transit line name" />
                           <button type="button" class="mini-btn" data-transit-op="rename-ok" data-line-id="${esc(l.id)}">Save</button>
                           <button type="button" class="mini-btn" data-transit-op="rename-cancel" data-line-id="${esc(l.id)}">Cancel</button>`
                        : `<button type="button" class="mini-btn" data-transit-op="rename" data-line-id="${esc(l.id)}" title="Rename line">✏️</button>`
                    }
                    <button type="button" class="mini-btn" data-transit-op="toggle-loop" data-line-id="${esc(l.id)}" title="Toggle Circle Loop vs End-to-End route">${l.loop ? '🔄 Loop' : '⇄ Line'}</button>
                    <button type="button" class="mini-btn" data-transit-op="fleet-down" data-line-id="${esc(l.id)}" title="Decrease fleet">− Fleet</button>
                    <span class="insp-k"><strong>${fleet}</strong>/${MAX_TRANSIT_FLEET} veh</span>
                    <button type="button" class="mini-btn" data-transit-op="fleet-up" data-line-id="${esc(l.id)}" title="Increase fleet (up to ${MAX_TRANSIT_FLEET})">+ Fleet</button>
                    ${capBtnHtml}
                    <button type="button" class="mini-btn" data-transit-op="schedule-cycle" data-line-id="${esc(l.id)}" title="Cycle line schedule">${esc(schedLabel)}</button>
                    <button type="button" class="mini-btn" data-transit-op="fare-cycle" data-line-id="${esc(l.id)}" title="Cycle fare tier">Fare: ${esc(fare.charAt(0).toUpperCase() + fare.slice(1))}</button>
                    <button type="button" class="mini-btn" data-transit-op="delete" data-line-id="${esc(l.id)}" title="Delete line">✕</button>
                  </div>
                  ${renderStopEditorHtml(l, state.tiles)}
                </div>`;
          })
          .join('')}</div>`
      : civAerial.length > 0
        ? '<p class="city-subhint">No bus, tram, rail or ferry lines yet. Your aerial lines are below.</p>'
        : '<p class="city-subhint">No active transit lines for this realm yet.</p>';
  const aerialHtml =
    civAerial.length > 0
      ? `<div class="regional-card" style="margin-top:8px;">
              <strong>🚡 Aerial Gondolas, Cable Cars &amp; Funiculars (${civAerial.length})</strong>
              <div style="display:grid;gap:6px;margin-top:6px;">
                ${civAerial
                  .map((al) => {
                    const spec = AERIAL_MODE_SPECS[al.kind] ?? AERIAL_MODE_SPECS.gondola;
                    const icon = al.kind === 'funicular' ? '🚞' : al.kind === 'cable_car' ? '🚠' : '🚡';
                    const capLv = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(al.capacityLevel ?? 1)));
                    const capCost = transitLineUpgradeCost('gondola', capLv);
                    const capMultPct = Math.round(getTransitCapacityLevelMult(capLv) * 100);
                    const fare = al.fareTier ?? 'standard';
                    const safeColor = /^#[0-9a-fA-F]{6}$/.test(al.color ?? '') ? al.color! : '#ea580c';
                    const tFrom = state.tiles[al.from.y]?.[al.from.x];
                    const tTo = state.tiles[al.to.y]?.[al.to.x];
                    const isBuilding = (tFrom?.buildProgress ?? 100) < 80 || (tTo?.buildProgress ?? 100) < 80;
                    const isUnpowered = !isBuilding && (tFrom?.powered === false || tTo?.powered === false);
                    const termBadge = isBuilding
                      ? ' · <strong style="color:#fbbf24;">🚧 Building</strong>'
                      : isUnpowered
                        ? ' · <strong style="color:#f87171;">⚠️ Unpowered</strong>'
                        : '';
                    const netGold = (al.fareRevenue ?? 0) - (al.operatingCost ?? 0);
                    const netStr = `${netGold >= 0 ? '+' : ''}${netGold.toFixed(1)}🪙`;
                    const windBadge = al.windHold ? ' · <strong style="color:#d97706;">⚠️ Wind Hold (Storm Pause)</strong>' : '';
                    const destNames =
                      al.destinationNames && al.destinationNames.length > 0
                        ? ` · 🎯 ${esc(al.destinationNames.join(', '))}`
                        : '';
                    const cabinStep = al.kind === 'gondola' ? 2 : 1;
                    const cabinsCur = al.cabins ?? spec.minCabins;
                    const downDis = cabinsCur <= spec.minCabins;
                    const nextAddStep = Math.min(spec.maxCabins, cabinsCur + cabinStep) - cabinsCur;
                    const addCost = state.aerialCabinCost(al, cabinsCur + nextAddStep);
                    const addPrice = addCost > 0 ? `${addCost}🪙` : state.infiniteMana ? 'free' : 'free, already paid for';
                    const upDis = cabinsCur >= spec.maxCabins || (!state.infiniteMana && chosen.gold < addCost);
                    const capDis = !state.infiniteMana && chosen.gold < capCost;
                    const capBtn =
                      capLv < MAX_TRANSIT_CAPACITY_LEVEL
                        ? `<button type="button" class="mini-btn" data-aerial-op="cap-upgrade" data-line-id="${esc(al.id)}" ${capDis ? 'disabled' : ''} title="Upgrade cabin haul capacity (${capCost}🪙)">⬆️ Cap Lv.${capLv + 1} (${capCost}🪙)</button>`
                        : `<span class="insp-k">★ Max Cap</span>`;
                    return `<div class="regional-card aerial-line-card" data-aerial-card="${esc(al.id)}" tabindex="-1" style="padding:6px 8px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                        <strong><span class="civ-dot" style="background:${safeColor}"></span>${icon} ${esc(al.name || spec.label)}</strong>
                        <span class="insp-k">${esc(spec.label)} (${al.from.x},${al.from.y}) → (${al.to.x},${al.to.y}) · Every ${al.headwayMin ?? 0}m · ${al.riders ?? 0} riders · ${al.dailyTourists ?? 0} tourists${al.seasonalDemandMult !== undefined && Math.abs(al.seasonalDemandMult - 1) >= 0.05 ? ` (×${al.seasonalDemandMult.toFixed(2)} season)` : ''} · ${al.peakLoadPct ?? 0}% load · Net ${netStr}${al.overcrowded ? ' · ⚠️ Crowded' : ''}${termBadge}${windBadge}${destNames}</span>
                      </div>
                      <div style="display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap;">
                        <button type="button" class="mini-btn" data-focus-x="${al.from.x}" data-focus-y="${al.from.y}" title="Center camera on aerial terminal">📍</button>
                        <button type="button" class="mini-btn" data-aerial-op="ride" data-line-id="${esc(al.id)}" ${
                          isBuilding
                            ? 'disabled title="You can ride this line once both stations are finished"'
                            : isUnpowered
                              ? 'disabled title="The line has no power: connect both stations to electricity to ride it"'
                              : 'title="Follow a cabin on this line with the camera"'
                        }>🎥 Ride</button>
                        ${
                          !isBuilding && !isUnpowered
                            ? `<button type="button" class="mini-btn" data-aerial-op="ride-cab" data-line-id="${esc(al.id)}" title="Ride first-person inside this cabin">🚡 Cab</button>`
                            : ''
                        }
                        <button type="button" class="mini-btn" data-aerial-op="color-cycle" data-line-id="${esc(al.id)}" title="Cycle cable color">🎨 Color</button>
                        ${
                          aerialRenamingId === al.id
                            ? `<input type="text" class="text-input" style="max-width:150px;padding:2px 6px;" data-aerial-rename-input="${esc(al.id)}" maxlength="40" value="${esc(al.name ?? '')}" aria-label="New aerial line name" />
                               <button type="button" class="mini-btn" data-aerial-op="rename-ok" data-line-id="${esc(al.id)}">Save</button>
                               <button type="button" class="mini-btn" data-aerial-op="rename-cancel" data-line-id="${esc(al.id)}">Cancel</button>`
                            : `<button type="button" class="mini-btn" data-aerial-op="rename" data-line-id="${esc(al.id)}" title="Rename line">✏️</button>`
                        }
                        <button type="button" class="mini-btn" data-aerial-op="cabins-down" data-line-id="${esc(al.id)}" ${downDis ? 'disabled' : ''} title="Decrease cabins">− Cabins</button>
                        <span class="insp-k"><strong>${al.cabins}</strong>/${spec.maxCabins} (${capMultPct}%)</span>
                        <button type="button" class="mini-btn" data-aerial-op="cabins-up" data-line-id="${esc(al.id)}" ${upDis ? 'disabled' : ''} title="Add cabin${nextAddStep > 1 ? 's' : ''} (+${nextAddStep} · ${addPrice})">+ Cabins</button>
                        ${capBtn}
                        <button type="button" class="mini-btn" data-aerial-op="fare-cycle" data-line-id="${esc(al.id)}" title="Cycle fare tier">Fare: ${esc(fare.charAt(0).toUpperCase() + fare.slice(1))}</button>
                        ${
                          aerialDeletingId === al.id
                            ? `<span class="insp-k">Remove this line? No money is refunded.</span>
                               <button type="button" class="mini-btn" data-aerial-op="delete-keep" data-line-id="${esc(al.id)}" title="Take down the cable; both stations stay for a new line">Keep stations</button>
                               <button type="button" class="mini-btn" data-aerial-op="delete-all" data-line-id="${esc(al.id)}" title="Also demolish the stations no other line uses">Remove stations too</button>
                               <button type="button" class="mini-btn" data-aerial-op="delete-cancel" data-line-id="${esc(al.id)}">Cancel</button>`
                            : `<button type="button" class="mini-btn" data-aerial-op="delete" data-line-id="${esc(al.id)}" title="Remove aerial line">✕</button>`
                        }
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>
            </div>`
      : '';
  return `${splitHtml}${fleetBannerHtml}${linesHtml}${aerialHtml}`;
}
