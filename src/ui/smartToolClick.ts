/**
 * Reading a click on a Smart Fix button (`button[data-smart-tool]`) into what to do, with no DOM work, so the Inspect
 * tab, the Rebuild rows and anything else that renders such a button share one reading of it.
 */
import type { Coord, RoadStyle, ToolId } from '../types.ts';

export interface SmartToolClick {
  tool: ToolId;
  roadStyle?: RoadStyle;
  /** Where to jump and outline. Absent for a button that only arms its tool (Demolish). */
  tile?: Coord;
}

/**
 * The Smart Fix button a click landed on, as `{tool, roadStyle?, tile?}`; `null` when the click was not on one.
 *
 * Reads `data-smart-tool`, `data-smart-road-style` and `data-tile-x` / `data-tile-y`. A target with no `closest`
 * function (the stub documents some tests use) is read as the button itself.
 */
export function parseSmartToolClick(target: EventTarget | null): SmartToolClick | null {
  const el = target as HTMLElement | null;
  const btn =
    (typeof el?.closest === 'function' ? el.closest<HTMLButtonElement>('button[data-smart-tool]') : null) ??
    (el?.dataset?.smartTool ? (el as HTMLButtonElement) : null);
  const tool = btn?.dataset?.smartTool as ToolId | undefined;
  if (!tool) return null;
  const result: SmartToolClick = { tool };
  const roadStyle = btn?.dataset?.smartRoadStyle as RoadStyle | undefined;
  if (roadStyle) result.roadStyle = roadStyle;
  const x = Number(btn?.dataset?.tileX);
  const y = Number(btn?.dataset?.tileY);
  if (Number.isFinite(x) && Number.isFinite(y) && btn?.dataset?.tileX !== undefined) result.tile = { x, y };
  return result;
}
