/**
 * [review-fix] One-line "what needs attention here" notes for a tile: the airport tier an airport piece belongs to
 * (with the next step) and a live incident on the building (power cut, flood, medical call, fire, crime).
 * Shown as a compact line on the floating Inspect card and as an alert at the top of the dock's Living Inspector,
 * and the incident text also feeds the dock's Status row so it no longer says "Calm" during a power cut.
 * Plain words only: no coordinates, no tick counts.
 */
import type { WorldState } from '../sim/engine.ts';
import type { CityIncident, Tile } from '../types.ts';
import { AIRPORT_TIER_LABELS, airportProblems, findComplexForTile, isAirportStructure, isAviationPiece } from '../sim/aviation.ts';

export interface InspectNote {
  kind: 'incident' | 'airport';
  /** One short sentence, no HTML. */
  text: string;
  /** Very short form for a narrow table cell (the dock's Status row): "⚡ Power cut". Incidents only. */
  label?: string;
  /** Stable id of the thing the note is about (incident id, airport anchor), to tell a new one from the same one. */
  key: string;
}

/** The first live (not resolved) incident whose footprint covers the tile. */
export function liveIncidentAt(state: Pick<WorldState, 'incidents'>, x: number, y: number): CityIncident | undefined {
  return (state.incidents ?? []).find(
    (i) => i.phase !== 'resolved' && x >= i.x && x < i.x + i.w && y >= i.y && y < i.y + i.h
  );
}

/** Plain sentence for an incident: what it is and who is coming. */
export function incidentText(inc: Pick<CityIncident, 'kind' | 'phase' | 'covered'>): string {
  const onScene = inc.phase === 'on_scene';
  switch (inc.kind) {
    case 'blackout':
      return onScene
        ? '⚡ Power cut - a repair crew is working on it'
        : inc.covered
          ? '⚡ Power cut - a repair crew is on its way'
          : '⚡ Power cut - no repair depot is in reach';
    case 'flood':
      return onScene
        ? '🌊 Flooded - the water is being pumped out'
        : inc.covered
          ? '🌊 Flooded - a repair crew is coming with pumps'
          : '🌊 Flooded - no repair depot is in reach';
    case 'medical':
      return onScene
        ? '🚑 Medical call - an ambulance is here'
        : inc.covered
          ? '🚑 Medical call - an ambulance is on its way'
          : '🚑 Medical call - no hospital is in reach';
    case 'fire':
      return onScene
        ? '🔥 Fire - an engine is putting it out'
        : inc.covered
          ? '🔥 Fire - an engine is on its way'
          : '🔥 Fire - no fire station covers it';
    default:
      return onScene
        ? '🚨 Crime - police are on scene'
        : inc.covered
          ? '🚨 Crime - police are on their way'
          : '🚨 Crime - no police station covers it';
  }
}

/** Two or three words for a narrow cell: "⚡ Power cut", "🌊 Flooded (being handled)". */
export function incidentLabel(inc: Pick<CityIncident, 'kind' | 'phase'>): string {
  const base =
    inc.kind === 'blackout'
      ? '⚡ Power cut'
      : inc.kind === 'flood'
        ? '🌊 Flooded'
        : inc.kind === 'medical'
          ? '🚑 Medical call'
          : inc.kind === 'fire'
            ? '🔥 Fire'
            : '🚨 Crime';
  return inc.phase === 'on_scene' ? `${base} (being handled)` : base;
}

/** "add a Control Tower and a Terminal": the sim's advice, shortened for a small card. */
function shortAdvice(advice: string): string {
  let s = advice
    .replace(/ to make it an? [a-z ]+\.$/, '')
    .replace(/ beside the airfield/, '')
    .replace(/\.$/, '');
  if (s.length > 0) s = s[0].toLowerCase() + s.slice(1);
  return s;
}

/** "Regional airport - tier 2 of 3. Next: add a terminal" for an airport piece, or null for any other tile. */
export function airportNote(tiles: Tile[][], tile: Tile): InspectNote | null {
  if (!isAirportStructure(tile.structure)) return null;
  const c = findComplexForTile(tiles, tile);
  if (!c) {
    if (isAviationPiece(tile.structure) && tile.structure !== 'airfield') {
      return {
        kind: 'airport',
        text: 'Not linked to an airport yet - place it touching an Airfield',
        key: `airport-orphan:${tile.x},${tile.y}`,
      };
    }
    return null;
  }
  const label = AIRPORT_TIER_LABELS[c.tier];
  const p = airportProblems(c);
  const advice = p.broken[0] ?? p.advice;
  const head = c.tier > 0 ? `${label} - tier ${c.tier} of 3` : 'Airport not open yet - tier 0 of 3';
  const text = advice ? `${head}. Next: ${shortAdvice(advice)}` : c.tier >= 3 ? `${head}, fully built` : head;
  return { kind: 'airport', text, key: `airport:${c.anchorX},${c.anchorY}:${c.tier}` };
}

/** Incident first, then airport. Empty when the tile needs no note. */
export function inspectNotes(state: WorldState, tile: Tile): InspectNote[] {
  const out: InspectNote[] = [];
  const inc = liveIncidentAt(state, tile.x, tile.y);
  if (inc) out.push({ kind: 'incident', text: incidentText(inc), label: incidentLabel(inc), key: `incident:${inc.id}` });
  const ap = airportNote(state.tiles, tile);
  if (ap) out.push(ap);
  return out;
}
