import type { ToolId } from '../types.ts';

export type SubwayCurveViewAction = 'enter' | 'leave' | null;

/**
 * Boring a subway tunnel happens underground, so selecting `civ_subway` (in straight, bend, or curve mode) flips the
 * view to the underground X-ray cutaway. While inside an auto-opened underground view, switching to companion
 * underground tools (`civ_metro` stations, `civ_aqueduct` water pipes or `smite_clear` surface-safe underground
 * erase) keeps X-ray open; leaving to any surface tool flips back, and only if this auto-switch opened the view.
 */
export function subwayCurveViewAction(
  tool: ToolId,
  _curveMode: boolean,
  view: 'surface' | 'underground',
  autoApplied: boolean
): SubwayCurveViewAction {
  const wantsUnderground = tool === 'civ_subway';
  const keepsUnderground = tool === 'civ_subway' || tool === 'civ_metro' || tool === 'civ_transit_portal' || tool === 'civ_aqueduct' || tool === 'smite_clear';
  if (wantsUnderground && view === 'surface') return 'enter';
  if (!keepsUnderground && autoApplied && view === 'underground') return 'leave';
  return null;
}
