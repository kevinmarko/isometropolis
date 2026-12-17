/**
 * Inspector card for modular airport pieces (airfield, control tower, terminal, hangar, jet bridge).
 * Plain language: what tier the airport is, what it is missing, and what it does for the city.
 */
import {
  AIRPORT_TIER_LABELS,
  airportTechDemandMult,
  findComplexForTile,
  isAviationPiece,
  airportProblems,
} from '../sim/aviation.ts';
import type { Tile } from '../types.ts';

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const PIECE_NAMES: Record<string, string> = {
  airfield: '🛬 Airfield',
  control_tower: '🗼 Control Tower',
  air_terminal: '🛄 Airport Terminal',
  hangar: '🏗️ Aircraft Hangar',
  jet_bridge: '🌉 Jet Bridge',
};

/** HTML for the inspector, or '' when the tile is not a modular airport piece. */
export function aviationInspectorHtml(tiles: Tile[][], tile: Tile): string {
  if (!isAviationPiece(tile.structure)) return '';
  const name = PIECE_NAMES[tile.structure] ?? 'Airport';
  const c = findComplexForTile(tiles, tile);
  if (!c) {
    const hint =
      tile.structure === 'airfield'
        ? 'Waiting for its first survey.'
        : 'Not part of an airport yet. Build an Airfield next to it (touching or one tile away), or build this again beside your Airfield.';
    return `<div class="insp-upgrade"><div class="insp-k"><strong>${name}</strong> — ${escHtml(hint)}</div></div>`;
  }
  const label = AIRPORT_TIER_LABELS[c.tier];
  const { broken, advice } = airportProblems(c);
  const status = c.tier > 0 ? `part of: <strong>${escHtml(label)}</strong> (tier ${c.tier} of 3)` : 'part of an airport that is not open yet (tier 0 of 3)';
  const techPct = Math.round((airportTechDemandMult(c.tier) - 1) * 100);
  const counts = `Working: Tower ${c.towers} · Terminals ${c.terminals} · Hangars ${c.hangars} · Jet bridges ${c.jetBridges}`;
  const effect =
    c.tier > 0
      ? `Brings visitors by air and lifts office and tech growth by ${techPct}%. Homes within 3 tiles of the runway are a little less happy (noise).`
      : 'Not operating, so no planes, visitors or business boost yet.';
  return `<div class="insp-upgrade">
    <div class="insp-k"><strong>${name}</strong> — ${status}</div>
    <div class="insp-k">${escHtml(counts)}</div>
    <div class="insp-k">${escHtml(effect)}</div>
    ${broken.map((b) => `<div class="insp-k">⚠️ ${escHtml(b)}</div>`).join('')}
    ${advice ? `<div class="insp-k">Next: ${escHtml(advice)}</div>` : ''}
  </div>`;
}
