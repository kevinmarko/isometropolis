/**
 * What one click with a tool takes from the treasury, for the price on a palette row.
 *
 * The engine does not always charge what TOOL_DEFS lists (it charges the building it puts down, the chosen road style,
 * the patron's discount), so each case here follows the charging code. toolCost.test.ts places every tool, and drags
 * every one that drags, and compares.
 */
import {
  MEGA_WONDER_DEFS,
  MUSTER_ROLE_DEFS,
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  isMegaWonder,
} from '../sim/constants.ts';
import { reuseFee } from '../sim/cleanTech/adaptiveReuse.ts';
import type { WorldState } from '../sim/engine.ts';
import { miracleFaithCost } from '../sim/pantheon.ts';
import { getRoadStampSpec, isRoadStampTool } from '../sim/roadStamps.ts';
import { getToolStructureType } from '../sim/smartTools.ts';
import type {
  AdaptiveReuseChoice,
  Civilization,
  DeityAspectId,
  MusterRoleChoice,
  RoadStyle,
  StructureType,
  ToolId,
} from '../types.ts';

export interface ToolCost {
  wood: number;
  stone: number;
  gold: number;
  faith: number;
  food: number;
  /** Set when the gold depends on what the tool lands on: `gold` is the least, this the most. */
  goldMax?: number;
}

/** The parts of the game that change a price. All optional: without them you get the plain list price. */
export interface ToolCostContext {
  infiniteMana?: boolean;
  civ?: Pick<Civilization, 'deityAspect' | 'deityPerkTier'>;
  /** The realm's patron, used when the city has none of its own. */
  aspect?: DeityAspectId | null;
  musterRole?: MusterRoleChoice;
  reuseTarget?: AdaptiveReuseChoice;
  /** An avatar is already walking: summoning again only moves it, for free. */
  avatarActive?: boolean;
}

/** Tools that are dragged out, where every tile (or span) costs the price again. */
const PER_TILE: ReadonlySet<ToolId> = new Set<ToolId>([
  'civ_road',
  'civ_rail',
  'civ_el_rail',
  'civ_hsr',
  'civ_subway',
  'civ_highway',
  'civ_sunken_highway',
  'civ_park_cap',
  'civ_bike_lane',
  'civ_aqueduct',
  'civ_canal',
  'civ_road_tunnel',
  'civ_rail_tunnel',
  'civ_gondola_line',
  'civ_cable_car_line',
  'civ_funicular_line',
  'civ_skybridge',
  'paint_beach',
  'civ_coal_mine',
  'civ_oil_derrick',
  'civ_wall',
  'civ_quay',
  'civ_plaza',
  'civ_lighthouse',
  'civ_wind_turbine',
  'civ_water_well',
  'civ_water_pump',
  'civ_water_tower',
  'civ_sewage_outfall',
  'civ_seawall',
  'civ_flood_dam',
  'civ_nature_boardwalk',
  'civ_shore_boardwalk',
]);

/** Badges that need more than the figure and "/tile": the words put before it and after it. */
const BADGE_WORDS: Partial<Record<ToolId, readonly [before: string, after: string]>> = {
  // At a lane end one click builds the twin ramp too
  civ_highway: ['', '/tile (×2 lanes)'],
  civ_sunken_highway: ['', '/tile (×2 lanes)'],
  civ_highway_ramp: ['', '/ramp'],
  civ_avenue_tram_corridor: ['', '/6 tiles'],
  // Over a surface expressway the trench is dug, and charged, as well
  civ_park_cap: ['from ', ''],
  // A new line also pays for the station at each end
  civ_gondola_line: ['', ' + stations'],
  civ_cable_car_line: ['', ' + stations'],
  civ_funicular_line: ['', ' + stations'],
};

/** Clear / Demolish lists a Faith cost but never takes it. */
const NEVER_CHARGED: ReadonlySet<ToolId> = new Set<ToolId>(['smite_clear']);

export function isPricedPerTile(tool: ToolId): boolean {
  return PER_TILE.has(tool);
}

const price = (parts: Partial<ToolCost>): ToolCost => ({ wood: 0, stone: 0, gold: 0, faith: 0, food: 0, ...parts });

/** A building's own price; `scale` for the lots the engine charges more or less than one of. */
function structurePrice(st: StructureType, scale = 1, faith = 0): ToolCost {
  const d = STRUCTURE_DEFS[st];
  return price({
    wood: Math.round(d.woodCost * scale),
    stone: Math.round(d.stoneCost * scale),
    gold: Math.round(d.goldCost * scale),
    faith: Math.round(faith * scale),
  });
}

function charged(tool: ToolId, roadStyle: RoadStyle, ctx: ToolCostContext): ToolCost {
  const def = TOOL_DEFS[tool];
  if (NEVER_CHARGED.has(tool)) return price({});

  if (def.category === 'blessing' || def.category === 'wrath') {
    if (tool === 'summon_avatar' && ctx.avatarActive) return price({});
    return price({ faith: miracleFaithCost(ctx.civ ?? {}, tool) });
  }
  if (def.category === 'terraform' || tool === 'rally_banner') return price({ faith: def.faithCost });
  if (tool === 'paint_beach') return price({ gold: def.goldCost });

  if (tool === 'civ_road') {
    const style = ROAD_STYLE_DEFS[roadStyle];
    return price({ wood: style.woodCost, stone: style.stoneCost, gold: style.goldCost });
  }
  if (isRoadStampTool(tool)) {
    const stamp = getRoadStampSpec(tool, 0);
    return price({ wood: stamp.woodCost, stone: stamp.stoneCost, gold: stamp.goldCost, faith: stamp.faithCost });
  }
  if (tool === 'civ_muster') {
    const role = MUSTER_ROLE_DEFS[ctx.musterRole ?? 'auto'];
    return price({ food: role.foodCost, gold: role.goldCost });
  }
  if (tool === 'civ_adapt_reuse') {
    const target = ctx.reuseTarget ?? 'auto';
    if (target !== 'auto') return price({ gold: reuseFee(target) });
    const fees = (['loft_apartments', 'gallery_loft', 'craft_market'] as const).map(reuseFee);
    return price({ gold: Math.min(...fees), goldMax: Math.max(...fees) });
  }
  // The interchange and Grand Central lots are priced as their building, half as much again for the 4×4
  if (tool === 'civ_interchange_t') return structurePrice('highway_interchange', 1, def.faithCost);
  if (tool === 'civ_interchange_clover') return structurePrice('highway_interchange', 1.5, def.faithCost);
  if (tool === 'civ_grand_central_3x3') return structurePrice('grand_central_hall', 1, def.faithCost);
  if (tool === 'civ_grand_central_4x4') return structurePrice('grand_central_hall', 1.5, def.faithCost);

  const wonder = tool.replace(/^civ_/, '') as StructureType;
  if (isMegaWonder(wonder)) {
    const aspect = ctx.civ?.deityAspect ?? ctx.aspect ?? null;
    const discount = aspect === MEGA_WONDER_DEFS[wonder].favoredAspect ? MEGA_WONDER_DEFS[wonder].affinityDiscount : 0;
    return structurePrice(wonder, 1 - discount, def.faithCost);
  }

  const st = getToolStructureType(tool);
  if (st && st !== 'road') return structurePrice(st, 1, def.faithCost);
  return price({ wood: def.woodCost, stone: def.stoneCost, gold: def.goldCost, faith: def.faithCost });
}

/** The price of one click (or one tile, see isPricedPerTile), or null when nothing is charged. */
export function toolCost(tool: ToolId, roadStyle: RoadStyle, ctx: ToolCostContext = {}): ToolCost | null {
  if (ctx.infiniteMana) return null;
  const cost = charged(tool, roadStyle, ctx);
  const free = !cost.wood && !cost.stone && !cost.gold && !cost.faith && !cost.food && !cost.goldMax;
  return free ? null : cost;
}

/** The price in the running game: the chosen road style, troop, patron and sandbox setting. */
export function toolCostForState(tool: ToolId, state: WorldState): ToolCost | null {
  const civ = state.getChosenCiv();
  return toolCost(tool, state.activeRoadStyle, {
    infiniteMana: state.infiniteMana,
    civ,
    aspect: state.deityAspect,
    musterRole: state.activeMusterRole,
    reuseTarget: state.activeReuseTarget,
    avatarActive: state.units.some((u) => u.civId === civ.id && u.role === 'avatar' && u.hp > 0),
  });
}

/** "10🪵 2🪨", "25⚡", "1🪵/tile": the same icons as the top bar. */
export function formatToolCost(cost: ToolCost, perTile: boolean): string {
  const parts: string[] = [];
  if (cost.food) parts.push(`${cost.food}🌾`);
  if (cost.wood) parts.push(`${cost.wood}🪵`);
  if (cost.stone) parts.push(`${cost.stone}🪨`);
  if (cost.goldMax && cost.goldMax !== cost.gold) parts.push(`${cost.gold}–${cost.goldMax}🪙`);
  else if (cost.gold) parts.push(`${cost.gold}🪙`);
  if (cost.faith) parts.push(`${cost.faith}⚡`);
  return parts.join(' ') + (perTile ? '/tile' : '');
}

/** The whole badge on a palette row: the price and what it buys. */
export function priceBadge(tool: ToolId, cost: ToolCost): string {
  const [before, after] = BADGE_WORDS[tool] ?? ['', ''];
  return before + formatToolCost(cost, isPricedPerTile(tool)) + after;
}
