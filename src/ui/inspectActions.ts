/**
 * The action strip on top of the Inspect tab: Fix, Upgrade and Demolish for the selected tile. Pure: it builds the
 * buttons and their HTML; `HudView` writes it and reads the clicks (`smartToolClick.ts`).
 */
import type { RoadStyle, ToolId } from '../types.ts';
import { stripEmoji } from './problemsModel.ts';
import { esc } from './problemsView.ts';

export type InspectActionKind = 'fix' | 'upgrade' | 'demolish';
export interface InspectAction {
  kind: InspectActionKind;
  label: string;
  attrs: Record<string, string>;
}

export interface InspectActionsInput {
  tile: { x: number; y: number };
  smartTool: ToolId;
  smartLabel: string;
  smartRoadStyle?: RoadStyle;
  /** An inspector `data-inspector-action` value such as `upgrade-service`; Upgrade is offered only with it. */
  upgradeAction?: string;
  /** The inspector's own upgrade button text; emoji are stripped. */
  upgradeLabel?: string;
  /** Whether the tile has a building. When false, Demolish is left out; when undefined it is shown. */
  hasStructure?: boolean;
}

const DEMOLISH_TITLE = 'Pick the Clear tool to remove this building';

/** The inspector's upgrade button text as plain words: coin and stone icons become units, other emoji go. */
export function upgradeLabelText(raw: string): string {
  return stripEmoji(raw.replace(/🪙/g, ' gold').replace(/🪨/g, ' stone').replace(/\s+/g, ' '));
}

export function inspectActionsFor(i: InspectActionsInput): InspectAction[] {
  const fixAttrs: Record<string, string> = {
    'data-smart-tool': i.smartTool,
    'data-tile-x': String(i.tile.x),
    'data-tile-y': String(i.tile.y),
  };
  if (i.smartRoadStyle) fixAttrs['data-smart-road-style'] = i.smartRoadStyle;
  const actions: InspectAction[] = [];
  // Nothing to fix when the recommendation is just to look at the tile.
  if (i.smartTool !== 'inspect') actions.push({ kind: 'fix', label: stripEmoji(i.smartLabel) || 'Fix', attrs: fixAttrs });
  if (i.upgradeAction) {
    actions.push({
      kind: 'upgrade',
      label: upgradeLabelText(i.upgradeLabel ?? '') || 'Upgrade',
      attrs: { 'data-forward-action': i.upgradeAction },
    });
  }
  if (i.hasStructure !== false) {
    actions.push({ kind: 'demolish', label: 'Demolish', attrs: { 'data-smart-tool': 'smite_clear' } });
  }
  return actions;
}

export function renderInspectActionsHtml(a: readonly InspectAction[]): string {
  if (a.length === 0) return '';
  const buttons = a
    .map((act) => {
      const attrs = Object.entries(act.attrs)
        .map(([k, v]) => ` ${k}="${esc(v)}"`)
        .join('');
      const title = act.kind === 'demolish' ? ` title="${esc(DEMOLISH_TITLE)}"` : '';
      return `<button type="button" class="mini-btn inspect-action inspect-action--${act.kind}"${attrs}${title}>${esc(act.label)}</button>`;
    })
    .join('');
  return `<div role="group" aria-label="Actions for this tile">${buttons}</div>`;
}
