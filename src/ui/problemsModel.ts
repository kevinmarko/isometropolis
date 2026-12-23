/**
 * The Problems tab's data, with no DOM: what to fix now, what is coming, where to grow, and which burned lots still
 * need clearing. `problemsView.ts` turns this into HTML; `problemsPanel.ts` writes it.
 */
import type { BuildRecommendation } from '../sim/civAi.ts';
import { TOOL_DEFS, isCollapsedRuin } from '../sim/constants.ts';
import type { ToolDef } from '../sim/constants.ts';
import { problemTileKeys } from '../sim/problemSpots.ts';
import type { ProblemKind } from '../sim/problemSpots.ts';
import { MAP_SIZE } from '../types.ts';
import type { Coord, Tile, ToolId } from '../types.ts';

export type ProblemSeverity = 'urgent' | 'soon' | 'grow' | 'rebuild';

export interface ProblemEntry {
  id: string;
  severity: ProblemSeverity;
  title: string;
  cause: string;
  fixLabel: string;
  costText: string;
  toolId?: ToolId;
  selectAtFocus?: boolean;
  focus?: Coord;
  problem?: ProblemKind;
  /** Rebuild rows only; equals `focus`. The tile whose Smart Fix tool the row arms. */
  smartFixAt?: Coord;
  /** Service rows only: residents the service does not reach (from the advisor). */
  underserved?: number;
}

export interface ProblemGroups {
  urgent: ProblemEntry[];
  soon: ProblemEntry[];
  grow: ProblemEntry[];
  rebuild: ProblemEntry[];
  /** Fix now plus Soon only: ways to grow and rebuild rows are not alarms. */
  badgeCount: number;
  isEmpty: boolean;
}

export type RuinTile = Pick<Tile, 'x' | 'y' | 'structure' | 'ruinKind' | 'zone' | 'ownerCivId'>;

/** The outline drawn around a row that has a map spot but no problem tiles of its own. */
export const OUTLINE_RING_RADIUS = 6;

/** The recommendation `civAi.ts` adds when nothing else applies; it is never shown or counted. */
const FILLER_ID = 'thriving';

const REBUILD_CAUSE = 'Rubble on land that is not zoned never clears on its own. Clear it, then build again.';

/** `12 wood, 14 stone, 8 gold`, then faith. Empty when the tool is free or Infinite Mana is on. */
export function formatToolCost(def: Pick<ToolDef, 'faithCost' | 'woodCost' | 'stoneCost' | 'goldCost'>, infiniteMana: boolean): string {
  if (infiniteMana) return '';
  const parts: string[] = [];
  if (def.woodCost > 0) parts.push(`${def.woodCost} wood`);
  if (def.stoneCost > 0) parts.push(`${def.stoneCost} stone`);
  if (def.goldCost > 0) parts.push(`${def.goldCost} gold`);
  if (def.faithCost > 0) parts.push(`${def.faithCost} faith`);
  return parts.join(', ');
}

const distSq = (a: Coord, b: Coord): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Nearest first; ties go to the smaller y, then the smaller x, so the order never depends on scan order. */
function byDistanceFrom(from: Coord): (a: Coord, b: Coord) => number {
  return (a, b) => distSq(a, from) - distSq(b, from) || a.y - b.y || a.x - b.x;
}

/**
 * The civ's burned lots: connected (4-neighbour) groups of collapsed ruins on land that is not zoned. Zoned rubble is
 * cleared and rebuilt by `civAi.ts` on its own (its rebuild loop skips `zone === 'none'`), so only unzoned rubble needs
 * the player. Lots are ordered by the distance of their nearest tile to `from`, and each lot's tiles nearest first.
 * One pass over the map: call it through `createRuinLotCache`, not on every refresh.
 */
export function findRuinLots(tiles: ReadonlyArray<ReadonlyArray<RuinTile>>, civId: number, from: Coord): Coord[][] {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const qualifies = (x: number, y: number): boolean => {
    const t = tiles[y]?.[x];
    return t !== undefined && isCollapsedRuin(t) && t.zone === 'none' && t.ownerCivId === civId;
  };
  const seen = new Uint8Array(w * h);
  const lots: Coord[][] = [];
  const stack: number[] = [];
  const visit = (x: number, y: number): void => {
    const i = y * w + x;
    if (seen[i] || !qualifies(x, y)) return;
    seen[i] = 1;
    stack.push(i);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (seen[start] || !qualifies(x, y)) continue;
      const lot: Coord[] = [];
      seen[start] = 1;
      stack.push(start);
      while (stack.length > 0) {
        const at = stack.pop() as number;
        const cx = at % w;
        const cy = (at - cx) / w;
        lot.push({ x: cx, y: cy });
        if (cx > 0) visit(cx - 1, cy);
        if (cx < w - 1) visit(cx + 1, cy);
        if (cy > 0) visit(cx, cy - 1);
        if (cy < h - 1) visit(cx, cy + 1);
      }
      lot.sort(byDistanceFrom(from));
      lots.push(lot);
    }
  }
  const byLot = byDistanceFrom(from);
  lots.sort((a, b) => byLot(a[0], b[0]));
  return lots;
}

/**
 * Keeps the last ruin scan for `refreshEveryTicks` macro ticks so a list refresh does not walk the whole map. A new
 * scan runs when the window ends, the civ changes, the map object is replaced (a loaded save), or the tick count goes
 * backwards. `from` only matters when a scan runs; inside the window the order is the one the scan produced.
 */
export function createRuinLotCache(refreshEveryTicks = 10): {
  get(tiles: ReadonlyArray<ReadonlyArray<RuinTile>>, civId: number, from: Coord, tick: number): Coord[][];
} {
  let lots: Coord[][] | null = null;
  let cachedTiles: ReadonlyArray<ReadonlyArray<RuinTile>> | null = null;
  let cachedCiv = 0;
  let cachedTick = 0;
  return {
    get(tiles, civId, from, tick) {
      const fresh =
        lots !== null &&
        cachedTiles === tiles &&
        cachedCiv === civId &&
        tick >= cachedTick &&
        tick - cachedTick < refreshEveryTicks;
      if (fresh && lots) {
        // Re-check the cached tiles every call: a lot the player cleared must leave the list now, not at the next scan.
        let changed = false;
        const kept: Coord[][] = [];
        for (const lot of lots) {
          const live = lot.filter((c) => {
            const t = tiles[c.y]?.[c.x];
            return !!t && isCollapsedRuin(t) && t.zone === 'none' && t.ownerCivId === civId;
          });
          if (live.length !== lot.length) changed = true;
          if (live.length > 0) kept.push(live);
        }
        if (changed) lots = kept;
        return lots;
      }
      lots = findRuinLots(tiles, civId, from);
      cachedTiles = tiles;
      cachedCiv = civId;
      cachedTick = tick;
      return lots;
    },
  };
}

/** Drop emoji (and their joiners, variation selectors, flags and keycap marks) from advisor text; the UI uses SVG icons. */
export function stripEmoji(s: string): string {
  return s
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200D\uFE0F\u20E3]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function severityOf(priority: BuildRecommendation['priority']): ProblemSeverity {
  return priority === 'critical' ? 'urgent' : priority === 'high' ? 'soon' : 'grow';
}

/** Recommendations and ruin lots to the four groups. `smartToolFor` is the tool Smart Fix would arm on that tile. */
export function buildProblemGroups(i: {
  recommendations: readonly BuildRecommendation[];
  ruinLots: readonly Coord[][];
  infiniteMana: boolean;
  smartToolFor: (c: Coord) => ToolId;
}): ProblemGroups {
  const groups: ProblemGroups = { urgent: [], soon: [], grow: [], rebuild: [], badgeCount: 0, isEmpty: true };
  for (const rec of i.recommendations) {
    if (rec.id === FILLER_ID) continue;
    const severity = severityOf(rec.priority);
    const entry: ProblemEntry = {
      id: rec.id,
      severity,
      title: stripEmoji(rec.headline),
      cause: rec.detail,
      fixLabel: stripEmoji(rec.buttonLabel),
      costText:
        rec.selectAtFocus && rec.upgradeCostGold !== undefined
          ? `${rec.upgradeCostGold} gold`
          : formatToolCost(TOOL_DEFS[rec.toolId], i.infiniteMana),
      toolId: rec.toolId,
    };
    if (rec.focus) entry.focus = { x: rec.focus.x, y: rec.focus.y };
    if (rec.problem) entry.problem = rec.problem;
    if (rec.selectAtFocus) entry.selectAtFocus = true;
    if (rec.underserved !== undefined) entry.underserved = rec.underserved;
    groups[severity].push(entry);
  }
  for (const lot of i.ruinLots) {
    const nearest = lot[0];
    if (!nearest) continue;
    const toolId = i.smartToolFor(nearest);
    groups.rebuild.push({
      id: `rebuild-${nearest.x}-${nearest.y}`,
      severity: 'rebuild',
      title: `Ruined lot near (${nearest.x}, ${nearest.y})`,
      cause: REBUILD_CAUSE,
      fixLabel: 'Clear ruins',
      costText: formatToolCost(TOOL_DEFS[toolId], i.infiniteMana),
      toolId,
      focus: { x: nearest.x, y: nearest.y },
      smartFixAt: { x: nearest.x, y: nearest.y },
    });
  }
  groups.badgeCount = groups.urgent.length + groups.soon.length;
  groups.isEmpty = groups.urgent.length + groups.soon.length + groups.grow.length + groups.rebuild.length === 0;
  return groups;
}

/** "x,y" keys of every tile within `radius` of `focus` (a round disc), clipped to the map. */
export function ringTileKeys(focus: Coord, radius: number): Set<string> {
  const keys = new Set<string>();
  const reach = Math.ceil(radius);
  const limit = radius * radius;
  for (let y = Math.max(0, focus.y - reach); y <= Math.min(MAP_SIZE - 1, focus.y + reach); y++) {
    for (let x = Math.max(0, focus.x - reach); x <= Math.min(MAP_SIZE - 1, focus.x + reach); x++) {
      if ((x - focus.x) ** 2 + (y - focus.y) ** 2 <= limit) keys.add(`${x},${y}`);
    }
  }
  return keys;
}

/** What to outline after Show or Fix: the row's problem tiles, or a ring round its spot when it names no problem. */
export function outlineKeys(i: {
  problem?: ProblemKind;
  focus: Coord;
  tiles: ReadonlyArray<ReadonlyArray<Tile>>;
  civId: number;
}): Set<string> {
  // problemTileKeys only reads the grid; its parameter type is just not marked read-only.
  return i.problem
    ? problemTileKeys(i.tiles as Tile[][], i.civId, i.problem, i.focus)
    : ringTileKeys(i.focus, OUTLINE_RING_RADIUS);
}

function isServiceRow(id: string, kind: 'police' | 'fire' | 'education' | 'health' | 'all'): boolean {
  if (kind === 'all') return id === 'health' || id.startsWith('service-');
  if (kind === 'health') return id === 'health' || id === 'service-health';
  return id === `service-${kind}`;
}

/**
 * The row the Services layer's fix button should act on: a Fix now row before a Soon row, and within those the row
 * with the most underserved residents (ties keep list order). A plague or low-health row (`health`) counts as the
 * health service.
 */
export function weakestServiceGap(g: ProblemGroups, kind: 'police' | 'fire' | 'education' | 'health' | 'all'): ProblemEntry | undefined {
  return worstOf(g.urgent, kind) ?? worstOf(g.soon, kind);
}

function worstOf(rows: readonly ProblemEntry[], kind: 'police' | 'fire' | 'education' | 'health' | 'all'): ProblemEntry | undefined {
  let worst: ProblemEntry | undefined;
  for (const e of rows) {
    if (!isServiceRow(e.id, kind)) continue;
    if (!worst || (e.underserved ?? 0) > (worst.underserved ?? 0)) worst = e;
  }
  return worst;
}
