/**
 * Modular Seaport Complex Inspector card (mirrors `src/ui/aviationInspector.ts`).
 */
import {
  SEAPORT_TIER_LABELS,
  findSeaportComplexAt,
  isSeaportStructure,
  type SeaportComplex,
} from '../sim/seaport.ts';
import type { Tile } from '../types.ts';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function row(ok: boolean, label: string, detail: string): string {
  return `<div class="av-row ${ok ? 'av-ok' : 'av-miss'}"><span>${ok ? '✓' : '○'} ${esc(label)}</span><span>${esc(detail)}</span></div>`;
}

function nextStepHint(c: SeaportComplex): string {
  if (!c.powered) return 'Connect power to operate this seaport.';
  if (!c.waterConnected) return 'Place Cargo Quays or Cruise Piers directly adjacent to navigable water.';
  if (!c.roadOrRailConnected) return 'Connect a road or freight rail track to this seaport.';
  if (c.kind === 'cruise_pier') {
    return 'Welcomes ocean cruise liners & waterfront visitors. Place a Cargo Quay nearby to expand into a commercial container seaport.';
  }
  if (c.tier === 1) return 'Add a Port Gantry Crane and a Container Yard (or Rail Transfer Yard) to reach Tier 2 Container Terminal.';
  if (c.tier === 2) return 'To reach Tier 3 Intermodal Megaport: 2 Cargo Quays, 2 Gantry Cranes, 1 Rail-to-Ship Yard, and 1 Container Yard.';
  return 'Intermodal Megaport operating at peak export & rail-to-ship throughput.';
}

export function seaportInspectorHtml(tiles: Tile[][], tile: Tile | null): string {
  if (!tile || !isSeaportStructure(tile.structure)) return '';
  const c = findSeaportComplexAt(tiles, tile);
  if (!c) return '';
  const isStandaloneCruise = c.kind === 'cruise_pier';
  const title =
    c.kind === 'cargo_seaport'
      ? 'Classic Cargo Seaport'
      : isStandaloneCruise
        ? 'Cruise Pier Terminal'
        : SEAPORT_TIER_LABELS[c.tier];
  const tierBadge = isStandaloneCruise ? 'Tourism Pier' : c.tier > 0 ? `Tier ${c.tier}` : 'Offline';

  const cargoRows = isStandaloneCruise
    ? ''
    : `
      ${row(c.cargoQuays >= 1, 'Cargo Quays', `${c.cargoQuays} (T3 needs 2)`)}
      ${row(c.gantryCranes >= 1, 'Gantry Cranes', `${c.gantryCranes} (T3 needs 2)`)}
      ${row(c.railTransferYards >= 1, 'Rail-to-Ship Yards', `${c.railTransferYards} (T3 needs 1)`)}
      ${row(c.containerYards >= 1, 'Container Yards', `${c.containerYards} (T3 needs 1)`)}`;

  const summaryPrefix = isStandaloneCruise ? `Tourism +${c.cruiseArrivalWeight}` : `Export capacity +${c.exportCapacity}`;

  return `<div class="aviation-card" data-seaport-tier="${c.tier}">
    <div class="av-head"><strong>⚓ ${esc(title)}</strong><span class="av-tier">${esc(tierBadge)}</span></div>
    <div class="av-rows">
      ${row(c.powered, 'Power', c.powered ? 'Connected' : 'Needs power')}
      ${row(c.waterConnected, 'Deepwater Channel', c.waterConnected ? 'Open berth' : 'Needs water edge')}
      ${row(c.roadOrRailConnected, 'Road / Rail Link', c.roadOrRailConnected ? 'Linked' : 'Needs road or rail')}${cargoRows}
      ${row(c.cruisePiers >= 1, 'Cruise Piers', `${c.cruisePiers} (+${c.cruiseArrivalWeight} tourism)`)}
    </div>
    <div class="av-hint">${esc(summaryPrefix)} · ${esc(nextStepHint(c))}</div>
  </div>`;
}
