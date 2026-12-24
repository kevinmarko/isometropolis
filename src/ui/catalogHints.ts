/**
 * Build hints for the Architecture Catalog: what to build, and where, to see a design the city does not show yet.
 * Pure: the catalog passes in the player's age, the tool for each building and anything holding a building back.
 */
import { lotNeededFor, type DesignEntry } from '../render3d/buildings/designCatalog.ts';
import { REUSE_TARGETS } from '../sim/cleanTech/adaptiveReuse.ts';
import { ERA_DEFS, STRUCTURE_DEFS, TOOL_DEFS, getFixedMultiTileDims, isMultiTile2x2, isSizableDecreeTool } from '../sim/constants.ts';
import { DISTRICT_THEME_DEFS } from '../sim/districts.ts';
import { getToolMinEra, getToolStructureType } from '../sim/smartTools.ts';
import type { EraId, StructureType, ToolId } from '../types.ts';

export interface BuildHint {
  text: string;
  /** The tool Arm Tool picks; null when there is nothing to arm now. */
  tool: ToolId | null;
  lockedUntilAge?: 2 | 3;
}

export interface BuildHintContext {
  /** The player's age, 1..3. */
  age: number;
  toolFor(st: StructureType): ToolId | null;
  /** Why this building cannot be placed right now (a landmark's condition, or one already stands), else null. */
  blockedFor?(st: StructureType, entry: DesignEntry): string | null;
  /** Sandbox play: a building of a later age can be placed now. */
  freeBuild?: boolean;
}

/** The first age that draws `styleEra` (render/styleEra.ts: Age I draws look 1, Age II looks 2-3, Age III looks 4-5). */
export function ageForStyleEra(styleEra: number): 1 | 2 | 3 {
  if (styleEra <= 1) return 1;
  return styleEra <= 3 ? 2 : 3;
}

const LOOKS_BY_AGE: readonly (readonly number[])[] = [[1], [2, 3], [4, 5]];
const REUSED: ReadonlySet<StructureType> = new Set(REUSE_TARGETS);
const TOOL_IDS = Object.keys(TOOL_DEFS) as ToolId[];

/** The tool that puts `st` up (old buildings are adapted into lofts, galleries and craft markets). */
export function toolForStructure(st: StructureType): ToolId | null {
  if (REUSED.has(st)) return 'civ_adapt_reuse';
  const own = `civ_${st}` as ToolId;
  if (getToolStructureType(own) === st) return own;
  return TOOL_IDS.find((id) => getToolStructureType(id) === st) ?? null;
}

/**
 * The age a building put up now is stamped with, and so drawn in: the city's own, however late that building normally
 * comes (sim/engine.ts). An adapted old building takes at least the new building's age (cleanTech/adaptiveReuse.ts).
 */
const stampedAge = (st: StructureType, age: number): number => (REUSED.has(st) ? Math.max(age, STRUCTURE_DEFS[st].minEra) : age);

/** Where the buildings that need water can stand (engine.ts `canPlaceDecreeAt`). */
const BY_WATER: Partial<Record<StructureType, string>> = {
  desalination_plant: 'It needs a flat 2×2 site right beside water or a canal.',
  ferry_terminal: 'It must stand on low ground right beside water or a canal.',
  fishery_cannery: 'It must stand on low ground right beside water or a canal.',
  lighthouse: 'It must stand on the shore, right beside water or a canal.',
  tidal_surge_barrier: 'It goes in shallow water or on low ground right beside water, a canal or a seawall.',
};

/** The first age the player can put `st` up. */
function buildAge(st: StructureType, tool: ToolId | null): number {
  return Math.max(STRUCTURE_DEFS[st].minEra, tool ? getToolMinEra(tool) : 1);
}

/** The first age a design can be seen: its look is drawn and at least one building that wears it can be built. */
export function firstAgeOf(entry: DesignEntry): 1 | 2 | 3 {
  const building = Math.min(...entry.structures.map((st) => buildAge(st, toolForStructure(st))));
  return Math.max(ageForStyleEra(entry.minEra), building) as 1 | 2 | 3;
}

const ageName = (age: number): string => ERA_DEFS[age as EraId].name.split(':')[0];

function listed(structures: readonly StructureType[]): string {
  const names = structures.map((st) => STRUCTURE_DEFS[st].label);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0];
}

const withArticle = (words: string): string => `${/^(?!uni)[aeiou]/i.test(words) ? 'an' : 'a'} ${words}`;

/** What to do, without the full stop. */
function action(entry: DesignEntry, structures: readonly StructureType[]): string {
  if (structures.every((st) => REUSED.has(st))) return `Use Adapt Old Building on an old warehouse or workshop and choose ${listed(structures)}`;
  if (entry.theme) {
    return `Paint a district, set its Architectural Theme to “${DISTRICT_THEME_DEFS[entry.theme].label}” (City Hall > Civic & Social) and build ${withArticle(listed(structures))} there`;
  }
  return `Build ${withArticle(listed(structures))}`;
}

/** Whether one click already lays down a lot of four tiles or more. */
function placesBig(st: StructureType): boolean {
  const dims = getFixedMultiTileDims(st);
  return isMultiTile2x2(st) || (dims !== null && dims.w * dims.h >= 4);
}

export function buildHintFor(entry: DesignEntry, ctx: BuildHintContext): BuildHint {
  const { age } = ctx;
  const maxLook = entry.maxEra ?? 5;
  const looksAt = (a: number): number[] => LOOKS_BY_AGE[a - 1].filter((l) => l >= entry.minEra && l <= maxLook);
  const need = lotNeededFor(entry);
  let parts = entry.structures.map((st) => {
    const tool = ctx.toolFor(st);
    return { st, tool, from: buildAge(st, tool) };
  });
  // a wide look needs a building that covers four tiles, by one click or by dragging it out
  if (need === 'big') {
    parts = parts.filter((p) => placesBig(p.st) || (p.tool !== null && isSizableDecreeTool(p.tool)));
    if (parts.length === 0) {
      return { text: `Nothing you can place takes this look yet: it needs a lot of at least 2×2 tiles, and ${withArticle(listed(entry.structures))} is always one tile.`, tool: null };
    }
  }
  // what can go up now and still takes this look
  const now = parts.filter((p) => (ctx.freeBuild || p.from <= age) && looksAt(stampedAge(p.st, age)).length > 0);
  const lastAge = ageForStyleEra(maxLook);
  if (now.length === 0 && age > lastAge) {
    return { text: `Buildings put up now no longer take this look: it stopped after ${ageName(lastAge)}.`, tool: null };
  }

  // sandbox play skips a building's own age, so the look's age is all there is to reach
  const first = ctx.freeBuild ? ageForStyleEra(entry.minEra) : firstAgeOf(entry);
  const use = now.length > 0 ? now : parts.filter((p) => ctx.freeBuild || p.from <= first);
  const era = now.length > 0 ? stampedAge(now[0].st, age) : first;
  const open = use.find((p) => !ctx.blockedFor?.(p.st, entry));
  const phrase = action(entry, use.map((p) => p.st));
  let text = now.length > 0 ? `${phrase}.` : `Reach ${ageName(first)}, then ${phrase[0].toLowerCase()}${phrase.slice(1)}.`;

  if (use.every((p) => BY_WATER[p.st])) text += ` ${BY_WATER[use[0].st]}`;
  if (need === 'big') {
    if (use.some((p) => !placesBig(p.st))) text += ' Drag it out to cover at least 2×2 tiles.';
  } else if (need === 'level3') {
    text += ' Only a grown building takes this look: give it a road, water, goods, power and a service nearby until it reaches level 3.';
  }
  if (looksAt(era).length < LOOKS_BY_AGE[era - 1].length) text += ' Only some neighbourhoods get this look, so try more than one spot.';
  if (lastAge < 3) text += ` Do it before ${ageName(lastAge + 1)}: newer buildings don't take this look.`;
  if (!open) text += ` ${ctx.blockedFor!(use[0].st, entry)!.replace(/\.?$/, '.')}`;

  const hint: BuildHint = { text, tool: now.length > 0 && open ? open.tool : null };
  if (now.length === 0 && age < first) hint.lockedUntilAge = first as 2 | 3;
  return hint;
}
