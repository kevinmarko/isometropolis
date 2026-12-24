/**
 * Keyboard shortcuts: what each map key does (main.ts asks `mapKeyAction`) and the list the `?` sheet draws.
 *
 * The camera keys go by where they sit (`KeyboardEvent.code`), so they stay together on every layout. Everything else
 * goes by the letter printed on the key.
 */
import { OVERLAY_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import type { OverlayMode, ToolId } from '../types.ts';
import { PALETTE_ACTIONS } from './paletteActions.ts';
import { shortcutKeyName, type ShortcutKeyEvent } from './toolSelection.ts';

/** Physical key to the letter a QWERTY keyboard has there: W A S D pan, Q E turn. */
const CAMERA_CODES: Readonly<Record<string, string>> = {
  KeyW: 'W',
  KeyA: 'A',
  KeyS: 'S',
  KeyD: 'D',
  KeyQ: 'Q',
  KeyE: 'E',
};

export function isCameraKey(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(CAMERA_CODES, code);
}

/** The letter a press counts as: by position for the camera keys, as printed for the rest. */
export function keyLetter(e: Pick<ShortcutKeyEvent, 'key' | 'code'>): string {
  return isCameraKey(e.code) ? CAMERA_CODES[e.code] : e.key.toUpperCase();
}

/** `/` keeps Route Query; `?` opens the shortcuts sheet. */
export function slashKeyAction(key: string): 'route' | 'sheet' | null {
  if (key === '/') return 'route';
  return key === '?' ? 'sheet' : null;
}

export type MapKeyAction =
  | { kind: 'camera'; turn: -1 | 0 | 1 }
  | { kind: 'grid' }
  | { kind: 'tool'; tool: ToolId }
  | { kind: 'route' }
  | { kind: 'sheet' }
  | { kind: 'overlay'; overlay: OverlayMode };

/**
 * The tool letter a press stands for. French AZERTY has its Z on the camera's W key, so there the key QWERTY calls Z
 * (which types W) picks House instead.
 */
function toolKeyName(e: ShortcutKeyEvent): string | null {
  const name = shortcutKeyName(e);
  return name === 'W' && e.code === 'KeyZ' ? 'Z' : name;
}

/**
 * What a press on the map does, once dialogs, held commands (Escape, Shift+F, ...) and Ctrl/⌘ shortcuts have had it.
 * A camera key never also picks a tool.
 */
export function mapKeyAction(e: ShortcutKeyEvent): MapKeyAction | null {
  if (isCameraKey(e.code)) {
    const letter = CAMERA_CODES[e.code];
    return { kind: 'camera', turn: letter === 'Q' ? -1 : letter === 'E' ? 1 : 0 };
  }
  if (e.key.toUpperCase() === 'G') return { kind: 'grid' };
  // Tools before Route Query: on some layouts Shift+digit (the wrath miracles) types '/' (German Shift+7).
  const name = toolKeyName(e);
  if (name) {
    const def = Object.values(TOOL_DEFS).find((d) => d.shortcut && d.shortcut === name);
    if (def) return { kind: 'tool', tool: def.id };
  }
  const slash = slashKeyAction(e.key);
  if (slash) return { kind: slash };
  const ov = OVERLAY_DEFS.find((o) => o.shortcut === e.key);
  return ov ? { kind: 'overlay', overlay: ov.id } : null;
}

export type ShortcutGroup = 'Tools' | 'Overlays' | 'Camera' | 'Edit' | 'View' | 'Blueprint' | 'Mouse';

export interface ShortcutRow {
  keys: string[];
  label: string;
  group: ShortcutGroup;
  /** Set when the keys do this only in some situation. */
  when?: string;
}

const row = (group: ShortcutGroup, keys: string[], label: string, when?: string): ShortcutRow => ({
  group,
  keys,
  label,
  ...(when ? { when } : {}),
});

export function shortcutRows(): ShortcutRow[] {
  const tools = Object.values(TOOL_DEFS)
    .filter((d) => d.shortcut)
    .map((d) => row('Tools', [d.shortcut], d.shortLabel));
  const overlays = OVERLAY_DEFS.filter((o) => o.shortcut).map((o) => {
    const name = PALETTE_ACTIONS.find((a) => a.id === `overlay:${o.id}`)?.label ?? o.label;
    return row('Overlays', [o.shortcut], o.id === 'services' ? `${name} (press again for the next service)` : name);
  });
  return [
    ...tools,
    ...overlays,
    row('Camera', ['W', 'A', 'S', 'D', '↑', '←', '↓', '→'], 'Move the view'),
    row('Camera', ['Q', 'E'], 'Turn the view'),
    row('Camera', ['+', '='], 'Zoom in'),
    row('Camera', ['-', '_'], 'Zoom out'),
    row('Edit', ['Ctrl/⌘+Z'], 'Undo'),
    row('Edit', ['Ctrl/⌘+Shift+Z', 'Ctrl+Y'], 'Redo'),
    row('Edit', ['Ctrl/⌘+S'], 'Quick save'),
    row('Edit', ['[', ']'], 'Previous or next road type'),
    row('Edit', ['R'], 'Turn the building before placing it', 'while placing a building that turns'),
    row('Edit', ['Tab', 'R'], 'Bend the corner the other way', 'while dragging a road or rail'),
    row('View', ['Ctrl/⌘+K'], 'Find a tool, map layer or window'),
    row('View', ['?'], 'This list of shortcuts'),
    row('View', ['/'], 'Show or hide Route Query'),
    row('View', ['G'], 'Survey grid: around the cursor, everywhere, off'),
    row('View', ['\\'], 'Underground X-Ray'),
    row('View', ['Shift+F'], 'Follow-Cam'),
    row('View', ['Shift+C'], 'Photo Mode'),
    row('View', ['H'], 'Hide or show the photo controls', 'in Photo Mode'),
    row('View', ['Shift+P'], 'Master Plan'),
    row('View', ['Space'], 'Pause or resume'),
    row('View', ['Esc'], 'Cancel, close, or put the tool down'),
    row('Blueprint', ['Q', 'E'], 'Turn the stamp'),
    row('Blueprint', ['X', 'Y'], 'Mirror the stamp'),
    row('Blueprint', ['M'], 'Change the symmetry'),
    row('Blueprint', ['Esc'], 'Put the stamp down'),
    row('Mouse', ['Shift+drag'], 'Draw in one straight line', 'with a road or rail tool'),
    row('Mouse', ['Shift+drag'], 'Select troops in a box', 'with any other tool'),
    row('Mouse', ['Alt+drag'], 'A whole block grid of roads', 'with the road tool'),
    row('Mouse', ['Right click'], 'Cancel a drag or put a stamp down'),
    row('Mouse', ['Middle drag', 'Right drag', 'Space+drag'], 'Move the view'),
  ];
}
