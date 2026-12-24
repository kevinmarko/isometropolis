/**
 * The last few tools the player armed, newest first, for the top of an empty Ctrl+K palette.
 * Kept in browser storage, which may be blocked or hold junk: every read and write is allowed to fail.
 */
import { TOOL_DEFS } from '../sim/constants.ts';
import type { ToolId } from '../types.ts';

export const RECENT_TOOLS_KEY = 'isometropolis_recent_tools_v1';
const MAX_RECENT = 6;
/** Looking around and giving orders are not tools anyone needs to find again. */
const IDLE_MODES: ReadonlySet<string> = new Set(['inspect', 'pan', 'command_units']);

function keep(id: unknown): id is ToolId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(TOOL_DEFS, id) && !IDLE_MODES.has(id);
}

export function readRecentTools(store: Pick<Storage, 'getItem'> | null): ToolId[] {
  try {
    const list: unknown = JSON.parse(store?.getItem(RECENT_TOOLS_KEY) ?? '[]');
    return Array.isArray(list) ? [...new Set(list.filter(keep))].slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function pushRecentTool(store: Pick<Storage, 'getItem' | 'setItem'> | null, tool: ToolId): ToolId[] {
  const before = readRecentTools(store);
  if (!keep(tool)) return before;
  const list = [tool, ...before.filter((t) => t !== tool)].slice(0, MAX_RECENT);
  try {
    store?.setItem(RECENT_TOOLS_KEY, JSON.stringify(list));
  } catch {
    // Private mode or a full quota: the list just lasts until the page closes
  }
  return list;
}
