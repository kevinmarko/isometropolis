import type { ToolId } from '../types.ts';

export type SubwayCurveViewAction = 'enter' | 'leave' | null;

/**
 * Drawing a curved subway happens underground, so selecting the subway tool in curve mode flips the view to the
 * underground X-ray cutaway, and leaving that combination flips it back, but only if this auto-switch did the
 * flip (a player who opened the underground view themselves stays there).
 */
export function subwayCurveViewAction(
  tool: ToolId,
  curveMode: boolean,
  view: 'surface' | 'underground',
  autoApplied: boolean
): SubwayCurveViewAction {
  const wantsUnderground = tool === 'civ_subway' && curveMode;
  if (wantsUnderground && view === 'surface') return 'enter';
  if (!wantsUnderground && autoApplied && view === 'underground') return 'leave';
  return null;
}
