/**
 * Tool selection rules shared by the toolbar click handler and the Escape key in main.ts.
 *
 * Kept free of DOM so the deselect paths can be tested in node: main.ts owns the state and calls these to decide.
 */
import type { ToolId } from '../types.ts';
import { tourEscapeAction } from './tour.ts';

/** The idle mode every deselect returns to. */
export const DEFAULT_TOOL: ToolId = 'inspect';

/** A toolbar button click: clicking the tool that is already active turns it off (back to Inspect). */
export function toolAfterButtonClick(activeTool: ToolId, clickedTool: ToolId): ToolId {
  return clickedTool === activeTool ? DEFAULT_TOOL : clickedTool;
}

export type EscapeAction =
  | 'exit-photo'
  | 'release-follow'
  | 'skip-tour'
  | 'cancel-drag'
  | 'close-card'
  | 'stop-follow'
  | 'deselect-tool'
  | 'clear-selection'
  | 'none';

export interface EscapeContext {
  photoMode: boolean;
  tourActive: boolean;
  following: boolean;
  /** A build drag or a squad box-select is in progress. */
  dragging: boolean;
  cardVisible: boolean;
  activeTool: ToolId;
  hasSelection: boolean;
}

/** What one Escape press undoes, innermost first: each press peels off one layer until the game is idle. */
export function escapeAction(ctx: EscapeContext): EscapeAction {
  if (ctx.photoMode) return 'exit-photo';
  const tourEsc = tourEscapeAction(ctx.tourActive, ctx.following);
  if (tourEsc !== 'none') return tourEsc;
  if (ctx.dragging) return 'cancel-drag';
  if (ctx.cardVisible) return 'close-card';
  if (ctx.following) return 'stop-follow';
  if (ctx.activeTool !== DEFAULT_TOOL) return 'deselect-tool';
  if (ctx.hasSelection) return 'clear-selection';
  return 'none';
}

/**
 * Keys whose auto-repeat the game acts on while held: camera pan / rotate / zoom and road-style cycling. Every other
 * key is a toggle or a one-shot (pause, Escape, overlays, tool shortcuts, bend flip), where a repeat would flip the
 * mode back and forth. Undo / redo (Ctrl/⌘) is handled before this check and keeps repeating.
 */
const REPEATABLE_KEYS = new Set([
  'w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
  'q', 'e', '+', '=', '-', '_', '[', ']',
]);

export function keyRepeatAllowed(key: string): boolean {
  return REPEATABLE_KEYS.has(key.toLowerCase());
}
