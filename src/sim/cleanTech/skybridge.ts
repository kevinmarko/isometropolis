/**
 * Skybridges between high-rises (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A3.
 * The link lives on `Tile.skybridgeTo` of the lower-index endpoint's primary tile (saved, key 'sb').
 * Wave 0 stub: nothing can be linked.
 */
import type { Civilization, WorldContext } from '../../types.ts';

export interface SkybridgeLink {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  axis: 'NS' | 'EW';
  span: number;
}

export type SkybridgeCheck = { ok: true; span: number; cost: number } | { ok: false; reason: string };

export function canLinkSkybridge(
  _ctx: WorldContext,
  _civId: number,
  _a: { x: number; y: number },
  _b: { x: number; y: number }
): SkybridgeCheck {
  return { ok: false, reason: 'Skybridges are not available yet.' };
}

export function linkSkybridge(
  _ctx: WorldContext,
  _civ: Civilization,
  _a: { x: number; y: number },
  _b: { x: number; y: number }
): boolean {
  return false;
}

/** Drops every skybridge that starts or ends at (x, y). Called when a building is demolished. */
export function removeSkybridgesAt(_ctx: WorldContext, _x: number, _y: number): void {}

export function skybridgeLinks(_ctx: WorldContext): SkybridgeLink[] {
  return [];
}

/** Macro-tick upkeep: drops dangling links and applies the land-value and foot-traffic bonus. */
export function tickSkybridges(_ctx: WorldContext): void {}
