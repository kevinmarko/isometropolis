/**
 * Waterfront inspector card: beach, boardwalk, arcade pier, marina berths and yacht club (mirrors
 * `src/ui/seaportInspector.ts`). Shown for any waterfront piece; says what the shore earns and what to build next.
 */
import {
  BEACH_FULL,
  WATERFRONT_LINK_GAP,
  WATERFRONT_WELLBEING_CAP,
  findWaterfrontComplexAt,
  type WaterfrontComplex,
} from '../sim/waterfront.ts';
import type { Tile } from '../types.ts';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function row(ok: boolean, label: string, detail: string): string {
  return `<div class="av-row ${ok ? 'av-ok' : 'av-miss'}"><span>${ok ? '✓' : '○'} ${esc(label)}</span><span>${esc(detail)}</span></div>`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** One plain sentence on the most useful thing to do next. */
export function waterfrontNextStep(c: WaterfrontComplex): string {
  if (c.unpoweredPiers > 0) return 'Connect power to the Arcade Pier so its games and rides light up.';
  if (c.unpoweredClubs > 0) return 'Connect power to the Yacht Club so it can open the marina berths.';
  if (c.unlinkedPiers > 0) return 'Put a Shore Boardwalk or a road at the shore end of the Arcade Pier so visitors can walk onto it.';
  if (c.piers === 0 && c.unfinishedPiers > 0) return 'Finish building your Arcade Pier; it earns once it is open and powered.';
  if (c.piers === 0) return 'Build an Arcade Pier out over the water, beside a Shore Boardwalk, to earn leisure income.';
  if (c.boardwalks === 0) return 'Drag a Shore Boardwalk along the beach to bring visitors to the pier.';
  if (c.sandTiles < BEACH_FULL) {
    return `Paint ${BEACH_FULL - c.sandTiles} more beach tiles beside the waterfront for the pier to earn in full.`;
  }
  if (c.clubs === 0) return 'Build a Yacht Club on the shore to open Marina Berths.';
  if (c.idleBerths > 0 && c.berths === 0) {
    return `Move the Marina Berths to within ${WATERFRONT_LINK_GAP} tiles of the Yacht Club (or finish building them) so boats can moor.`;
  }
  if (c.berths === 0) return 'Add a Marina Berth over the water beside the Yacht Club for leisure sailboats and regattas.';
  return 'The waterfront is thriving. More piers, berths and boardwalks raise the leisure score further.';
}

export function waterfrontInspectorHtml(tiles: Tile[][], tile: Tile | null): string {
  const c = findWaterfrontComplexAt(tiles, tile);
  if (!c) return '';
  const wellbeing = Math.min(WATERFRONT_WELLBEING_CAP, c.leisureScore / 10);
  return `<div class="aviation-card" data-waterfront-score="${c.leisureScore}">
    <div class="av-head"><strong>🏖️ Beach Waterfront</strong><span class="av-tier">Leisure score ${c.leisureScore}</span></div>
    <div class="av-rows">
      ${row(c.sandTiles >= BEACH_FULL, 'Beach', `${c.sandTiles} of ${BEACH_FULL} sand tiles for full income`)}
      ${row(c.boardwalks >= 1, 'Shore Boardwalks', plural(c.boardwalks, 'boardwalk', 'boardwalks'))}
      ${row(c.piers >= 1, 'Arcade Piers', `${plural(c.piers, 'pier', 'piers')} earning`)}
      ${row(c.clubs >= 1, 'Yacht Club', c.clubs >= 1 ? 'Open' : 'None yet')}
      ${row(c.berths >= 1, 'Marina Berths', `${plural(c.berths, 'berth', 'berths')} in use`)}
      ${row(c.arcadeIncome > 0, 'Arcade income', `+${c.arcadeIncome.toFixed(2)} gold per tick`)}
      ${row(wellbeing > 0, 'Citizen wellbeing', `+${wellbeing.toFixed(1)} entertainment (up to ${WATERFRONT_WELLBEING_CAP})`)}
    </div>
    <div class="av-hint">Next: ${esc(waterfrontNextStep(c))}</div>
  </div>`;
}
