/**
 * The action strip on top of the Inspect tab: Fix, Upgrade and Demolish for the selected tile. Pure: it builds the
 * buttons and their HTML; `HudView` writes it and reads the clicks (`smartToolClick.ts`). The 3D building card offers
 * the same actions (`cardActionsFor`) and presses the Inspector's own buttons for them (`pressInspectorAction`).
 */
import type { Coord, EraId, RoadStyle, Tile, ToolId } from '../types.ts';
import { recommendSmartToolForTile } from '../sim/smartTools.ts';
import { stripEmoji } from './problemsModel.ts';
import { esc } from './problemsView.ts';

export type InspectActionKind = 'fix' | 'upgrade' | 'relocate' | 'demolish';
export interface InspectAction {
  kind: InspectActionKind;
  label: string;
  attrs: Record<string, string>;
  title?: string;
  disabled?: boolean;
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
  /** Optional Relocate button config; omitted when the building cannot be relocated. */
  relocate?: { x: number; y: number; label: string; title?: string; disabled?: boolean };
  /** Whether the tile has a building. When false, Demolish is left out; when undefined it is shown. */
  hasStructure?: boolean;
}

export const DEMOLISH_TITLE = 'Pick the Clear tool to remove this building';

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
  if (i.relocate) {
    actions.push({
      kind: 'relocate',
      label: i.relocate.label,
      attrs: {
        'data-relocate-x': String(i.relocate.x),
        'data-relocate-y': String(i.relocate.y),
      },
      ...(i.relocate.title ? { title: i.relocate.title } : {}),
      ...(i.relocate.disabled ? { disabled: true } : {}),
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
      const titleText = act.title ?? (act.kind === 'demolish' ? DEMOLISH_TITLE : undefined);
      const title = titleText ? ` title="${esc(titleText)}"` : '';
      const disabled = act.disabled ? ' disabled' : '';
      return `<button type="button" class="mini-btn inspect-action inspect-action--${act.kind}"${attrs}${title}${disabled}>${esc(act.label)}</button>`;
    })
    .join('');
  return `<div role="group" aria-label="Actions for this tile">${buttons}</div>`;
}

export interface CardActionsInput {
  /** The tile the Inspector describes for this building: the clicked part of its lot, or its corner. */
  tile: Tile;
  era: EraId;
  playerCivId: number;
  /** The upgrade button the Inspector is showing for this building, if any (`shownUpgrade`). */
  upgrade?: { action: string; label: string };
  /** Optional Relocate button config mirroring the Inspector strip. */
  relocate?: { x: number; y: number; label: string; title?: string; disabled?: boolean };
}

/** The building card's quick actions: what the Inspector's strip offers. A rival's building gets none. */
export function cardActionsFor(i: CardActionsInput): InspectAction[] {
  if (i.tile.ownerCivId !== null && i.tile.ownerCivId !== i.playerCivId) return [];
  const rec = recommendSmartToolForTile(i.tile, i.era);
  return inspectActionsFor({
    tile: { x: i.tile.x, y: i.tile.y },
    smartTool: rec.tool,
    smartLabel: rec.label,
    smartRoadStyle: rec.roadStyle,
    hasStructure: i.tile.structure !== 'none',
    upgradeAction: i.upgrade?.action,
    upgradeLabel: i.upgrade?.label,
    relocate: i.relocate,
  });
}

/**
 * The tile the Inspector must be on before a card action presses its buttons: the selected one when it is part of the
 * card's building, otherwise that building's corner (`card`), so the action cannot land on another building.
 */
export function cardActionTile(tiles: Tile[][], selected: Coord | null, card: Coord): Coord {
  const t = selected ? tiles[selected.y]?.[selected.x] : undefined;
  const onCard = t !== undefined && (t.multiTileOrigin?.x ?? t.x) === card.x && (t.multiTileOrigin?.y ?? t.y) === card.y;
  return onCard ? selected! : card;
}

interface QueryRoot {
  querySelector(selector: string): unknown;
}

/** The upgrade button the Inspector is showing right now. */
export function shownUpgrade(root: QueryRoot): { action: string; label: string } | undefined {
  const btn = root.querySelector('#tile-inspector [data-inspector-action^="upgrade-"]') as
    | { dataset?: { inspectorAction?: string }; textContent?: string | null }
    | null;
  const action = btn?.dataset?.inspectorAction;
  return action ? { action, label: btn?.textContent ?? '' } : undefined;
}

export const CARD_ACTION_GONE_MESSAGE = 'That is not available right now. Click the building again to see what you can do.';

/** Press the Inspector's own button for a building card action, so the two always do the same thing. */
export function pressInspectorAction(
  action: InspectActionKind | 'route-query' | 'ride-coaster' | 'watch-pin',
  root: QueryRoot,
  announce: (message: string) => void
): boolean {
  const selector =
    action === 'route-query'
      ? '#tile-inspector [data-inspector-action="route-query"]'
      : action === 'ride-coaster'
        ? '#tile-inspector [data-inspector-action="ride-coaster"]'
        : action === 'watch-pin'
          ? '#tile-inspector [data-inspector-action="watch-pin"]'
          : `#inspect-actions .inspect-action--${action}`;
  const btn = root.querySelector(selector) as { disabled?: boolean; click(): void } | null;
  if (!btn || btn.disabled) {
    announce(CARD_ACTION_GONE_MESSAGE);
    return false;
  }
  btn.click();
  return true;
}
