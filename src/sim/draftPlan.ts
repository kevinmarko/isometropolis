/**
 * Draft / Master-Plan Blueprints.
 *
 * Lets players lay out whole road, transit, district, zone, and building plans as unpaid
 * ghost blueprints, inspect total wood/stone/gold/faith cost against the treasury, and
 * commit the entire plan in one click (wrapped in `WorldState.runAsOneEdit`, so one Undo
 * reverses the whole build and refunds every cost).
 *
 * A saved blueprint can be staged too. It stays one piece (`DraftPlanItem.stamp`) and is checked, priced and built by
 * the same code as Stamp (`sim/blueprints.ts`), so it builds exactly what was captured.
 */
import {
  MAP_SIZE,
  type BridgeKind,
  type CardinalDir8,
  type CasinoTheme,
  type Coord,
  type CorridorDragPlan,
  type CurveTileGeom,
  type DraftCorridorSpec,
  type DraftPlan,
  type DraftPlanItem,
  type ParkStyle,
  type RoadStyle,
  type StructureType,
  type ToolId,
  type ZoneDensity,
} from '../types.ts';
import type { GhostState, GhostTile } from '../render3d/blueprintGhost3d.ts';
import {
  BRIDGE_KIND_DEFS,
  getFixedMultiTileDims,
  isMultiTile2x2,
  isSizableDecreeTool,
  PARK_STYLE_DEFS,
  ROAD_STYLE_DEFS,
  TOOL_DEFS,
} from './constants.ts';
import { CASINO_THEME_DEFS } from './nightlife.ts';
import {
  applyStamp,
  BLUEPRINT_VERSION,
  blueprintToJson,
  cloneBlueprint,
  isCopyableStructure,
  MAX_BLUEPRINT_SIDE,
  MAX_NAME_LENGTH,
  parseBlueprint,
  planStamp,
  TOOL_FOR_STRUCTURE,
  validateStamp,
  type Blueprint,
  type BlueprintBuilding,
  type BlueprintCell,
  type BlueprintRoad,
  type BlueprintZone,
  type StampCost,
  type StampValidation,
  type ZoneKind,
} from './blueprints.ts';
import { stepToCardinalDir8 } from './roadPlanner.ts';
import { isRoadStampTool } from './roadStamps.ts';
import type { WorldState } from './engine.ts';

export function toDraftCorridorSpec(plan: CorridorDragPlan): DraftCorridorSpec {
  return {
    mode: plan.mode,
    coords: plan.coords.map((c) => ({ x: c.x, y: c.y })),
    diagEdges: [...plan.diagEdgesByKey.entries()],
    dirs: [...plan.dirByKey.entries()],
    ...(plan.curve
      ? {
          curve: {
            start: { ...plan.curve.start },
            control: { ...plan.curve.control },
            end: { ...plan.curve.end },
          },
        }
      : {}),
    ...(plan.curveGeomByKey ? { curveGeom: [...plan.curveGeomByKey.entries()] } : {}),
    bridgeSpans: plan.bridgeSpans.map((b) => ({
      coords: b.coords.map((c) => ({ x: c.x, y: c.y })),
      waterDepth: b.waterDepth,
      spanLen: b.spanLen,
    })),
    tunnelBores: plan.tunnelBores.map((tb) => ({
      entry: { ...tb.entry },
      exit: { ...tb.exit },
      interior: tb.interior.map((c) => ({ x: c.x, y: c.y })),
      axis: tb.axis,
    })),
    slopeTiles: plan.slopeTiles.map((c) => ({ x: c.x, y: c.y })),
    ...(plan.snapTarget ? { snapTarget: { ...plan.snapTarget } } : {}),
    cost: { ...plan.cost },
    valid: plan.valid,
  };
}

export function fromDraftCorridorSpec(spec: DraftCorridorSpec): CorridorDragPlan {
  return {
    mode: spec.mode,
    coords: spec.coords.map((c) => ({ x: c.x, y: c.y })),
    diagEdgesByKey: new Map<string, number>(spec.diagEdges ?? []),
    dirByKey: new Map<string, CardinalDir8>(spec.dirs ?? []),
    ...(spec.curve ? { curve: { ...spec.curve } } : {}),
    ...(spec.curveGeom ? { curveGeomByKey: new Map<string, CurveTileGeom>(spec.curveGeom) } : {}),
    bridgeSpans: (spec.bridgeSpans ?? []).map((b) => ({
      coords: b.coords.map((c) => ({ x: c.x, y: c.y })),
      waterDepth: b.waterDepth,
      spanLen: b.spanLen,
    })),
    tunnelBores: (spec.tunnelBores ?? []).map((tb) => ({
      entry: { ...tb.entry },
      exit: { ...tb.exit },
      interior: tb.interior.map((c) => ({ x: c.x, y: c.y })),
      axis: tb.axis,
    })),
    slopeTiles: (spec.slopeTiles ?? []).map((c) => ({ x: c.x, y: c.y })),
    ...(spec.snapTarget ? { snapTarget: { ...spec.snapTarget } } : {}),
    cost: { ...spec.cost },
    valid: spec.valid,
  };
}

function cloneCorridorSpec(spec: DraftCorridorSpec | undefined): DraftCorridorSpec | undefined {
  if (!spec) return undefined;
  return {
    ...spec,
    coords: spec.coords.map((c) => ({ x: c.x, y: c.y })),
    diagEdges: (spec.diagEdges ?? []).map(([k, v]) => [k, v]),
    dirs: (spec.dirs ?? []).map(([k, v]) => [k, v]),
    ...(spec.curve
      ? { curve: { start: { ...spec.curve.start }, control: { ...spec.curve.control }, end: { ...spec.curve.end } } }
      : {}),
    ...(spec.curveGeom ? { curveGeom: spec.curveGeom.map(([k, v]) => [k, { ...v }]) } : {}),
    bridgeSpans: (spec.bridgeSpans ?? []).map((b) => ({
      ...b,
      coords: b.coords.map((c) => ({ x: c.x, y: c.y })),
    })),
    tunnelBores: (spec.tunnelBores ?? []).map((tb) => ({
      ...tb,
      entry: { ...tb.entry },
      exit: { ...tb.exit },
      interior: tb.interior.map((c) => ({ x: c.x, y: c.y })),
    })),
    slopeTiles: (spec.slopeTiles ?? []).map((c) => ({ x: c.x, y: c.y })),
    ...(spec.snapTarget ? { snapTarget: { ...spec.snapTarget } } : {}),
    cost: { ...spec.cost },
  };
}

export function createEmptyDraftPlan(): DraftPlan {
  return { active: false, items: [] };
}

export function cloneDraftPlan(plan: DraftPlan | undefined | null): DraftPlan {
  if (!plan) return createEmptyDraftPlan();
  return {
    active: Boolean(plan.active),
    items: (plan.items ?? []).map((it) => ({
      ...it,
      tiles: it.tiles.map((c) => ({ x: c.x, y: c.y })),
      ...(it.corridorPlan ? { corridorPlan: cloneCorridorSpec(it.corridorPlan) } : {}),
      ...(it.stamp
        ? { stamp: { blueprint: cloneBlueprint(it.stamp.blueprint), origin: { ...it.stamp.origin } } }
        : {}),
    })),
  };
}

const NON_DRAFTABLE_TOOLS: ReadonlySet<ToolId> = new Set([
  'inspect',
  'pan',
  'command_units',
  'smite_clear',
  'rally_banner',
  'zone_dezone',
  'erase_district',
  'raise_land',
  'lower_land',
  'plant_forest',
  'terra_beach',
  'bless_fertility',
  'spawn_ore',
  'rain_cloud',
  'sun_inspire',
  'heal_shield',
  'spark_settlers',
  'summon_avatar',
  'lightning_bolt',
  'meteor_strike',
  'tornado',
  'volcano',
  'spawn_dragon',
  'spawn_behemoth',
  'spawn_kraken',
  'level_terrain',
  'smooth_slope',
  'carve_river',
  'sculpt_river',
  'sculpt_cliff',
  'sculpt_beach',
  'sculpt_smooth',
  'paint_beach',
  'civ_adapt_reuse',
  'civ_skybridge',
  'civ_gondola_line',
  'civ_cable_car_line',
  'civ_funicular_line',
  'civ_muster',
]);

export function isDraftableTool(tool: ToolId): boolean {
  if (NON_DRAFTABLE_TOOLS.has(tool)) return false;
  if (tool === 'paint_district' || tool === 'zone_res' || tool === 'zone_com' || tool === 'zone_ind') {
    return true;
  }
  return tool.startsWith('civ_');
}

/** True when `key` names an entry of `defs` (a style or design this version of the game has). */
function known(defs: object, key: unknown): boolean {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(defs, key);
}

export function sanitizeDraftPlan(raw: unknown): DraftPlan {
  if (!raw || typeof raw !== 'object') return createEmptyDraftPlan();
  const r = raw as Partial<DraftPlan>;
  const items: DraftPlanItem[] = [];
  let blocks = 0;
  if (Array.isArray(r.items)) {
    for (const rawItem of r.items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const it = rawItem as Partial<DraftPlanItem>;
      if (it.stamp !== undefined) {
        const block = blocks < MAX_LOADED_BLOCKS ? loadedBlock(it, items.length) : null;
        if (block) {
          items.push(block);
          blocks++;
        }
        continue;
      }
      if (typeof it.tool !== 'string' || !(it.tool in TOOL_DEFS)) continue;
      const tool = it.tool as ToolId;
      if (!isDraftableTool(tool) || !Array.isArray(it.tiles)) continue;
      const tiles: Coord[] = [];
      for (const c of it.tiles) {
        if (
          c &&
          typeof c.x === 'number' &&
          typeof c.y === 'number' &&
          Number.isInteger(c.x) &&
          Number.isInteger(c.y) &&
          c.x >= 0 &&
          c.x < MAP_SIZE &&
          c.y >= 0 &&
          c.y < MAP_SIZE
        ) {
          tiles.push({ x: c.x, y: c.y });
        }
      }
      if (tiles.length === 0) continue;
      // A newer or hand-edited save can name a road style or bridge design this game does not have; pricing or building
      // it would crash. Every piece carries whatever the toolbar was set to, so only drop the piece when it is built out
      // of the unknown thing (a road in that style, a drawn bridge in that design). Otherwise just forget the setting.
      const roadStyle = known(ROAD_STYLE_DEFS, it.roadStyle) ? (it.roadStyle as RoadStyle) : undefined;
      if (tool === 'civ_road' && typeof it.roadStyle === 'string' && !roadStyle) continue;
      const bridgeKind = known(BRIDGE_KIND_DEFS, it.bridgeKind) ? (it.bridgeKind as BridgeKind) : undefined;
      if (typeof it.bridgeKind === 'string' && !bridgeKind && it.corridorPlan?.bridgeSpans?.length) continue;
      items.push({
        id: typeof it.id === 'string' && it.id ? it.id : `dp-${items.length}`,
        tool,
        tiles,
        label: typeof it.label === 'string' && it.label ? it.label : TOOL_DEFS[tool].label,
        ...(roadStyle ? { roadStyle } : {}),
        ...(bridgeKind ? { bridgeKind } : {}),
        ...(it.zoneDensity === 1 || it.zoneDensity === 2 || it.zoneDensity === 3
          ? { zoneDensity: it.zoneDensity as ZoneDensity }
          : {}),
        ...(typeof it.districtId === 'number' && Number.isInteger(it.districtId)
          ? { districtId: it.districtId }
          : {}),
        ...(it.buildingRot === 0 || it.buildingRot === 1 || it.buildingRot === 2 || it.buildingRot === 3
          ? { buildingRot: it.buildingRot }
          : {}),
        ...(typeof it.parkStyle === 'string'
          ? { parkStyle: known(PARK_STYLE_DEFS, it.parkStyle) ? (it.parkStyle as ParkStyle) : 'classic' }
          : {}),
        ...(known(CASINO_THEME_DEFS, it.casinoTheme) ? { casinoTheme: it.casinoTheme as CasinoTheme } : {}),
        ...(typeof it.brushSize === 'number' && Number.isInteger(it.brushSize)
          ? { brushSize: it.brushSize }
          : {}),
        ...(it.corridorPlan && typeof it.corridorPlan === 'object'
          ? { corridorPlan: cloneCorridorSpec(it.corridorPlan) }
          : {}),
      });
    }
  }
  return {
    active: Boolean(r.active),
    items,
  };
}

/** A staged blueprint from a save: the blueprint is checked like any imported one, and its tiles worked out again. */
function loadedBlock(it: Partial<DraftPlanItem>, index: number): DraftPlanItem | null {
  const stamp = it.stamp as Partial<NonNullable<DraftPlanItem['stamp']>> | null;
  const at = stamp?.origin;
  if (!at || !Number.isInteger(at.x) || !Number.isInteger(at.y)) return null;
  const { blueprint } = parseBlueprint(stamp.blueprint);
  if (!blueprint) return null;
  const origin = { x: at.x, y: at.y };
  const tiles = stampMapTiles(blueprint, origin);
  if (tiles.length === 0) return null;
  return {
    id: typeof it.id === 'string' && it.id ? it.id : `dp-${index}`,
    tool: 'inspect',
    tiles,
    label: typeof it.label === 'string' && it.label ? it.label : blockLabel(blueprint),
    stamp: { blueprint, origin },
  };
}

export type DraftCategory = 'roads' | 'transit' | 'zones' | 'districts' | 'buildings' | 'blocks';

const ROAD_TOOLS: ReadonlySet<ToolId> = new Set([
  'civ_road',
  'civ_highway',
  'civ_highway_ramp',
  'civ_interchange_t',
  'civ_interchange_clover',
  'civ_interchange_diamond',
  'civ_interchange_trumpet',
  'civ_interchange_stack',
  'civ_roundabout',
  'civ_roundabout_grand',
  'civ_toll_booth',
  'civ_plaza',
  'civ_bike_lane',
  'civ_avenue_tram_corridor',
  'civ_sunken_highway',
  'civ_road_tunnel',
]);

const TRANSIT_TOOLS: ReadonlySet<ToolId> = new Set([
  'civ_rail',
  'civ_el_rail',
  'civ_hsr',
  'civ_subway',
  'civ_rail_tunnel',
  'civ_bus_stop',
  'civ_tram_stop',
  'civ_tour_bus_stop',
  'civ_train_station',
  'civ_viaduct_station',
  'civ_grand_central',
  'civ_grand_central_3x3',
  'civ_grand_central_4x4',
  'civ_metro',
  'civ_transit',
  'civ_transit_portal',
  'civ_ferry_terminal',
  'civ_freight_depot',
  'civ_bike_share',
  'civ_water_taxi_stop',
  'civ_gondola_station',
  'civ_funicular_station',
]);

export function categorizeDraftTool(tool: ToolId): DraftCategory {
  if (tool === 'paint_district') return 'districts';
  if (tool === 'zone_res' || tool === 'zone_com' || tool === 'zone_ind') return 'zones';
  if (ROAD_TOOLS.has(tool)) return 'roads';
  if (TRANSIT_TOOLS.has(tool)) return 'transit';
  return 'buildings';
}

function draftCategory(item: DraftPlanItem): DraftCategory {
  return item.stamp ? 'blocks' : categorizeDraftTool(item.tool);
}

function ghostStateForCategory(cat: DraftCategory): GhostState {
  switch (cat) {
    case 'roads':
      return 'draft_road';
    case 'transit':
      return 'draft_transit';
    case 'zones':
      return 'draft_zone';
    case 'districts':
      return 'draft_district';
    case 'buildings':
    case 'blocks':
      return 'draft_building';
  }
}

function nextDraftId(plan: DraftPlan, first: Coord): string {
  let maxSeq = plan.items.length;
  for (const it of plan.items) {
    const m = /^dp-(\d+)/.exec(it.id);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  return `dp-${maxSeq + 1}-${first.x}-${first.y}`;
}

export function addDraftItem(plan: DraftPlan, item: Omit<DraftPlanItem, 'id'>): DraftPlanItem | null {
  if (!isDraftableTool(item.tool) || item.tiles.length === 0) return null;
  const dedupCoords: Coord[] = [];
  const seen = new Set<string>();
  for (const c of item.tiles) {
    if (c.x < 0 || c.x >= MAP_SIZE || c.y < 0 || c.y >= MAP_SIZE) continue;
    const k = `${c.x},${c.y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    dedupCoords.push({ x: c.x, y: c.y });
  }
  if (dedupCoords.length === 0) return null;

  // Deduplicate identical single-tile or multi-tile staged pieces
  const tileSig = dedupCoords
    .map((c) => `${c.x},${c.y}`)
    .sort()
    .join(';');
  const dup = plan.items.some(
    (existing) =>
      existing.tool === item.tool &&
      existing.roadStyle === item.roadStyle &&
      existing.zoneDensity === item.zoneDensity &&
      existing.buildingRot === item.buildingRot &&
      existing.tiles.length === dedupCoords.length &&
      existing.tiles
        .map((t) => `${t.x},${t.y}`)
        .sort()
        .join(';') === tileSig
  );
  if (dup) return null;

  const created: DraftPlanItem = {
    ...item,
    id: nextDraftId(plan, dedupCoords[0]),
    tiles: dedupCoords,
  };
  plan.items.push(created);
  return created;
}

function shouldRemoveWholeItem(it: DraftPlanItem): boolean {
  if (it.stamp) return true;
  if (it.tiles.length <= 1) return true;
  if (it.corridorPlan) return true;
  if (isRoadStampTool(it.tool)) return true;
  const cat = categorizeDraftTool(it.tool);
  if (cat === 'buildings') return true;
  return (
    it.tool === 'civ_train_station' ||
    it.tool === 'civ_viaduct_station' ||
    it.tool === 'civ_grand_central' ||
    it.tool === 'civ_grand_central_3x3' ||
    it.tool === 'civ_grand_central_4x4' ||
    it.tool === 'civ_metro' ||
    it.tool === 'civ_ferry_terminal'
  );
}

export function removeDraftAt(plan: DraftPlan, coord: Coord): number {
  let removed = 0;
  const kept: DraftPlanItem[] = [];
  const covers = (it: DraftPlanItem): boolean => it.tiles.some((c) => c.x === coord.x && c.y === coord.y);
  // A staged blueprint is big: a piece drawn on top of it goes first, and the blueprint only when nothing else is there.
  const drawnHere = plan.items.some((it) => !it.stamp && covers(it));
  for (const it of plan.items) {
    const hits = covers(it) && !(it.stamp && drawnHere);
    if (!hits) {
      kept.push(it);
      continue;
    }
    if (shouldRemoveWholeItem(it)) {
      removed += it.tiles.length;
      continue;
    }
    const remaining = it.tiles.filter((c) => c.x !== coord.x || c.y !== coord.y);
    removed += it.tiles.length - remaining.length;
    if (remaining.length > 0) {
      kept.push({ ...it, tiles: remaining });
    }
  }
  plan.items = kept;
  return removed;
}

/** Take one staged piece out of the plan, whole. */
export function removeDraftItem(plan: DraftPlan, id: string): DraftPlanItem | null {
  const at = plan.items.findIndex((item) => item.id === id);
  return at < 0 ? null : plan.items.splice(at, 1)[0];
}

export function undoLastDraftItem(plan: DraftPlan): DraftPlanItem | null {
  return plan.items.pop() ?? null;
}

/** How long the first press of "Clear" stays armed. */
export const DRAFT_CLEAR_CONFIRM_MS = 4000;
/** A second press sooner than this is a double-click, not an answer. */
export const DRAFT_CLEAR_MIN_GAP_MS = 350;

/** What the plan held when "Clear" was first pressed, so the second press only throws away what was asked about. */
export interface DraftClearArm {
  at: number;
  items: readonly DraftPlanItem[];
  count: number;
  lastId: string | undefined;
}

export function isDraftClearArmed(plan: DraftPlan, arm: DraftClearArm | null, nowMs: number): boolean {
  return (
    arm !== null &&
    nowMs - arm.at <= DRAFT_CLEAR_CONFIRM_MS &&
    arm.items === plan.items &&
    arm.count === plan.items.length &&
    arm.lastId === plan.items[plan.items.length - 1]?.id
  );
}

/**
 * One press of "Clear", which cannot be undone: the first arms it, a second one while still armed says to clear.
 * The plan itself is not touched here.
 */
export function pressDraftClear(
  plan: DraftPlan,
  arm: DraftClearArm | null,
  nowMs: number
): { clear: boolean; arm: DraftClearArm | null } {
  if (plan.items.length === 0) return { clear: false, arm: null };
  if (arm && isDraftClearArmed(plan, arm, nowMs)) {
    return nowMs - arm.at < DRAFT_CLEAR_MIN_GAP_MS ? { clear: false, arm } : { clear: true, arm: null };
  }
  const items = plan.items;
  return { clear: false, arm: { at: nowMs, items, count: items.length, lastId: items[items.length - 1]?.id } };
}

/** The most blueprints a plan takes at once: each one is saved whole inside the city. */
export const MAX_STAGED_BLOCKS = 16;
/** Undo can bring committed blueprints back on top of newer ones, so loading allows more than staging does. */
const MAX_LOADED_BLOCKS = MAX_STAGED_BLOCKS * 4;

const blockLabel = (bp: Blueprint): string => `Blueprint: ${bp.name}`;

/** Every map tile a stamp of `bp` with its top-left corner on `origin` places something on. */
function stampMapTiles(bp: Blueprint, origin: Coord): Coord[] {
  const seen = new Set<number>();
  const out: Coord[] = [];
  for (const item of planStamp(bp, origin)) {
    for (const c of item.tiles) {
      if (c.x < 0 || c.y < 0 || c.x >= MAP_SIZE || c.y >= MAP_SIZE || seen.has(c.y * MAP_SIZE + c.x)) continue;
      seen.add(c.y * MAP_SIZE + c.x);
      out.push({ x: c.x, y: c.y });
    }
  }
  return out;
}

/** The refusal for staging a piece a second time on the same spot. The screen words it as "added" right after a click. */
export const STAGED_TWIN_REFUSAL = 'That blueprint is already staged right there.';

/** Why `bp` cannot be staged on `origin`, in plain words, or null when it can. */
export function draftStageRefusal(plan: DraftPlan, bp: Blueprint, origin: Coord): string | null {
  if (bp.width > MAX_BLUEPRINT_SIDE || bp.height > MAX_BLUEPRINT_SIDE) {
    return `That is too big to stage: ${MAX_BLUEPRINT_SIDE} by ${MAX_BLUEPRINT_SIDE} tiles at most. Stage it without its mirror image.`;
  }
  // The same check loading makes, so nothing can be staged that a save would then drop.
  if (!parseBlueprint(bp).ok) return 'This blueprint cannot be staged.';
  if (stampMapTiles(bp, origin).length === 0) return 'That spot is off the map.';
  const blocks = plan.items.filter((it) => it.stamp);
  if (blocks.length >= MAX_STAGED_BLOCKS) {
    return `The Master Plan holds ${MAX_STAGED_BLOCKS} blueprints at most. Commit or remove one first.`;
  }
  const cells = JSON.stringify(bp.cells);
  const twin = blocks.some(
    (it) =>
      it.stamp!.origin.x === origin.x &&
      it.stamp!.origin.y === origin.y &&
      JSON.stringify(it.stamp!.blueprint.cells) === cells
  );
  return twin ? STAGED_TWIN_REFUSAL : null;
}

/**
 * Stages a saved blueprint into the unpaid Master Plan as one piece, top-left corner on `origin`, without charging
 * yet. Returns how many pieces were added: 1, or 0 when `draftStageRefusal` says why not.
 */
export function stageBlueprintIntoDraft(plan: DraftPlan, bp: Blueprint, origin: Coord): number {
  if (draftStageRefusal(plan, bp, origin)) return 0;
  const tiles = stampMapTiles(bp, origin);
  plan.items.push({
    id: nextDraftId(plan, tiles[0]),
    tool: 'inspect',
    tiles,
    label: blockLabel(bp),
    stamp: { blueprint: cloneBlueprint(bp), origin: { x: origin.x, y: origin.y } },
  });
  return 1;
}

// -- undo and redo of a commit ----------------------------------------------------------------------------------

/** What a staged piece is, whatever its id: ids start over once a plan empties. */
function draftItemKey(it: DraftPlanItem): string {
  const block = it.stamp ? `${it.stamp.origin.x},${it.stamp.origin.y}:${blueprintToJson(it.stamp.blueprint)}` : '';
  const tiles = it.tiles.map((c) => `${c.x},${c.y}`).join(';');
  return `${it.tool}|${it.roadStyle ?? ''}|${it.zoneDensity ?? ''}|${it.buildingRot ?? ''}|${tiles}|${block}`;
}

/**
 * The plan after undoing a commit that took it from `before` to `after`. What the commit built comes back; anything
 * staged since stays; anything the player has removed since stays removed.
 */
export function mergeDraftPlanAfterUndo(current: DraftPlan, before: DraftPlan, after: DraftPlan): DraftPlan {
  const keptByCommit = new Set(after.items.map(draftItemKey));
  const staged = new Map(current.items.map((it) => [draftItemKey(it), it]));
  const used = new Set<DraftPlanItem>();
  const items: DraftPlanItem[] = [];
  for (const it of cloneDraftPlan(before).items) {
    const key = draftItemKey(it);
    const now = staged.get(key);
    if (now && !used.has(now)) {
      items.push(now);
      used.add(now);
    } else if (!keptByCommit.has(key)) {
      items.push(it);
    }
  }
  for (const it of current.items) if (!used.has(it)) items.push(it);
  const ids = new Set<string>();
  return {
    active: current.active || before.active,
    items: items.map((it) => {
      let id = it.id;
      for (let n = 2; ids.has(id); n++) id = `${it.id}-${n}`;
      ids.add(id);
      return id === it.id ? it : { ...it, id };
    }),
  };
}

/** The plan after redoing that commit: what it builds again leaves the plan, the rest stays. */
export function mergeDraftPlanAfterRedo(current: DraftPlan, before: DraftPlan, after: DraftPlan): DraftPlan {
  const keptByCommit = new Set(after.items.map(draftItemKey));
  const built = new Set(before.items.map(draftItemKey).filter((key) => !keptByCommit.has(key)));
  const items = current.items.filter((it) => !built.has(draftItemKey(it)));
  return { active: items.length > 0 ? current.active : after.active, items };
}

// -- pricing staged blueprints ----------------------------------------------------------------------------------

/** How long a staged blueprint's check is reused while the ground around it has not changed. */
const BLOCK_RECHECK_TICKS = 40;

interface BlockCheck {
  world: WorldState;
  /** The blueprint's tiles and the ones beside them. */
  watched: Coord[];
  ground: number;
  tick: number;
  validation: StampValidation;
  /** What the plan needs from `validation`, worked out once per check instead of every tick. */
  shares: Array<{ keys: string[]; road: boolean; cost: StampCost | null }>;
  ghost: Map<string, GhostTile>;
}

/** The parts of a check the plan adds up: who builds on which tile for how much, and what the ghost shows. */
function summarizeCheck(v: StampValidation): Pick<BlockCheck, 'shares' | 'ghost'> {
  const shares: BlockCheck['shares'] = [];
  for (const chk of v.items) {
    if (!chk.ok) continue;
    const mark = chk.item.kind === 'pipe' ? 'p' : '';
    shares.push({
      keys: chk.item.tiles.map((c) => `${mark}${c.x},${c.y}`),
      road: chk.item.kind === 'road',
      cost: chk.noop ? null : chk.cost,
    });
  }
  const ghost = new Map<string, GhostTile>();
  for (const t of v.tiles) {
    if (t.x < 0 || t.y < 0 || t.x >= MAP_SIZE || t.y >= MAP_SIZE) continue;
    const k = `${t.x},${t.y}`;
    // A road and the pipe under it share a tile: the road colours it, unless the pipe is the blocked one.
    if (ghost.has(k) && t.ok) continue;
    ghost.set(k, { x: t.x, y: t.y, state: !t.ok ? 'blocked' : t.noop ? 'noop' : ghostStateForKind(t.kind) });
  }
  return { shares, ghost };
}

const blockChecks = new WeakMap<NonNullable<DraftPlanItem['stamp']>, BlockCheck>();

function watchedTiles(tiles: readonly Coord[]): Coord[] {
  const seen = new Set<number>();
  const out: Coord[] = [];
  for (const c of tiles) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = c.x + dx;
      const y = c.y + dy;
      if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE || seen.has(y * MAP_SIZE + x)) continue;
      seen.add(y * MAP_SIZE + x);
      out.push({ x, y });
    }
  }
  return out;
}

/** A hash of everything on and around a blueprint's tiles that decides what can be built there and what it costs. */
function groundHash(world: WorldState, watched: readonly Coord[]): number {
  let h = 2166136261;
  const add = (n: number): void => {
    h = Math.imul(h ^ n, 16777619);
  };
  const word = (s: string | null | undefined): void => {
    add(s ? s.length : 0);
    if (s) for (let i = 0; i < s.length; i++) add(s.charCodeAt(i));
  };
  add(world.getChosenCiv().era);
  add(world.infiniteMana ? 1 : 0);
  add(world.chosenCivId);
  for (const c of watched) {
    const t = world.tiles[c.y][c.x];
    word(t.terrain);
    word(t.structure);
    word(t.roadStyle);
    word(t.zone);
    word(t.resourceNode);
    add(t.elevation);
    add(t.level);
    add(t.zoneDensity);
    add(t.ownerCivId ?? -1);
    add((t.waterPipe ? 1 : 0) | (t.historic ? 2 : 0) | (t.elevatedDeck ? 4 : 0));
    add(t.cemeteryUsed ?? 0);
    add(t.multiTileOrigin ? t.multiTileOrigin.y * MAP_SIZE + t.multiTileOrigin.x : -1);
  }
  return h >>> 0;
}

/**
 * `validateStamp` for a staged blueprint. A big block takes a while to check and the plan is priced every tick, so the
 * answer is reused until its ground changes (`fresh` asks again regardless, as Commit does).
 */
function checkBlock(world: WorldState, item: DraftPlanItem, fresh: boolean): BlockCheck {
  const stamp = item.stamp!;
  const last = blockChecks.get(stamp);
  const watched = last && last.world === world ? last.watched : watchedTiles(item.tiles);
  const ground = groundHash(world, watched);
  const age = last ? world.totalTicks - last.tick : 0;
  if (!fresh && last && last.world === world && last.ground === ground && age >= 0 && age < BLOCK_RECHECK_TICKS) {
    return last;
  }
  const validation = validateStamp(world, stamp.blueprint, stamp.origin, world.chosenCivId);
  const check = { world, watched, ground, tick: world.totalTicks, validation, ...summarizeCheck(validation) };
  blockChecks.set(stamp, check);
  return check;
}

interface SavedToolOpts {
  roadStyle: RoadStyle;
  bridgeKind: BridgeKind;
  zoneDensity: ZoneDensity;
  activeDistrictId: number | null;
  parkStyle: ParkStyle;
  casinoTheme: CasinoTheme | 'random';
  autoGrid: boolean;
  autoZone: WorldState['roadAutoZone'];
  rot: 0 | 1 | 2 | 3;
  rotManual: boolean;
}

function saveToolOpts(w: WorldState): SavedToolOpts {
  return {
    roadStyle: w.activeRoadStyle,
    bridgeKind: w.activeBridgeKind,
    zoneDensity: w.activeZoneDensity,
    activeDistrictId: w.activeDistrictId,
    parkStyle: w.activeParkStyle,
    casinoTheme: w.activeCasinoTheme,
    autoGrid: w.autoZoneGridRoads,
    autoZone: w.roadAutoZone,
    rot: w.activeDecreeRotation,
    rotManual: w.activeDecreeRotationManual,
  };
}

function restoreToolOpts(w: WorldState, s: SavedToolOpts): void {
  w.activeRoadStyle = s.roadStyle;
  w.activeBridgeKind = s.bridgeKind;
  w.activeZoneDensity = s.zoneDensity;
  w.activeDistrictId = s.activeDistrictId;
  w.activeParkStyle = s.parkStyle;
  w.activeCasinoTheme = s.casinoTheme;
  w.autoZoneGridRoads = s.autoGrid;
  w.roadAutoZone = s.autoZone;
  w.resetActiveDecreeRotation();
  if (s.rotManual) w.activeDecreeRotation = s.rot;
}

function withDraftItemOpts<T>(w: WorldState, item: DraftPlanItem, fn: () => T): T {
  const saved = saveToolOpts(w);
  try {
    w.autoZoneGridRoads = false;
    w.roadAutoZone = 'none';
    if (item.roadStyle) w.activeRoadStyle = item.roadStyle;
    if (item.bridgeKind) w.activeBridgeKind = item.bridgeKind;
    if (item.zoneDensity) w.activeZoneDensity = item.zoneDensity;
    if (item.districtId !== undefined) w.activeDistrictId = item.districtId;
    if (item.parkStyle) w.activeParkStyle = item.parkStyle;
    if (item.casinoTheme) w.activeCasinoTheme = item.casinoTheme;
    w.resetActiveDecreeRotation();
    if (item.buildingRot !== undefined) w.activeDecreeRotation = item.buildingRot;
    return fn();
  } finally {
    restoreToolOpts(w, saved);
  }
}

/** What one staged piece would do if the plan were committed now. */
export interface DraftPlanItemReport {
  id: string;
  label: string;
  okTiles: number;
  blockedTiles: number;
  /** Plain words, when something (or everything) in the piece cannot be built. */
  reason?: string;
  cost: StampCost;
}

export interface DraftPlanEvaluation {
  /** One row per staged piece, in the order they were staged. */
  items: DraftPlanItemReport[];
  itemCount: number;
  tileCount: number;
  totalCost: StampCost;
  affordable: boolean;
  shortfall: StampCost;
  shortfallText?: string;
  categoryCounts: Record<DraftCategory, number>;
  ghostTiles: GhostTile[];
}

function ghostStateForKind(kind: StampValidation['tiles'][number]['kind']): GhostState {
  if (kind === 'road') return 'draft_road';
  if (kind === 'rail') return 'draft_transit';
  if (kind === 'zone') return 'draft_zone';
  return 'draft_building';
}

const ROAD_STOP_TOOLS: ReadonlySet<ToolId> = new Set([
  'civ_bus_stop',
  'civ_tram_stop',
  'civ_tour_bus_stop',
  'civ_toll_booth',
  'civ_bike_share',
]);

/**
 * Evaluates all staged ghost items in `plan` without modifying the world. `fresh` checks every staged blueprint again
 * instead of reusing the last answer.
 */
export function evaluateDraftPlan(
  world: WorldState,
  plan: DraftPlan,
  opts: { fresh?: boolean } = {}
): DraftPlanEvaluation {
  const totalCost: StampCost = { wood: 0, stone: 0, gold: 0, faith: 0 };
  const categoryCounts: Record<DraftCategory, number> = {
    roads: 0,
    transit: 0,
    zones: 0,
    districts: 0,
    buildings: 0,
    blocks: 0,
  };
  // Tiles an earlier staged blueprint already builds on ("p" marks a pipe, which shares a tile with other things).
  const claimed = new Set<string>();
  const tileMap = new Map<string, GhostTile>();
  const uniqueTiles = new Set<string>();
  const stagedRoadTiles = new Set<string>();
  const stagedSunkenTiles = new Set<string>();
  let validItemCount = 0;
  const reports = new Map<DraftPlanItem, DraftPlanItemReport>();
  const report = (item: DraftPlanItem, okTiles: number, blockedTiles: number, before: StampCost, reason?: string): void => {
    reports.set(item, {
      id: item.id,
      label: item.label,
      okTiles,
      blockedTiles,
      ...(reason ? { reason } : {}),
      cost: {
        wood: totalCost.wood - before.wood,
        stone: totalCost.stone - before.stone,
        gold: totalCost.gold - before.gold,
        faith: totalCost.faith - before.faith,
      },
    });
  };

  // Evaluate in COMMIT_ORDER so roads register before dependent stops/caps.
  const ordered = [...plan.items].sort((a, b) => COMMIT_ORDER[draftCategory(a)] - COMMIT_ORDER[draftCategory(b)]);

  for (const item of ordered) {
    const cat = draftCategory(item);
    categoryCounts[cat]++;
    const costBefore = { ...totalCost };

    if (item.stamp) {
      const { validation: v, shares, ghost } = checkBlock(world, item, opts.fresh ?? false);
      for (const share of shares) {
        if (share.road) for (const k of share.keys) stagedRoadTiles.add(k);
        if (!share.cost || share.keys.some((k) => claimed.has(k))) continue;
        totalCost.wood += share.cost.wood;
        totalCost.stone += share.cost.stone;
        totalCost.gold += share.cost.gold;
        totalCost.faith += share.cost.faith;
      }
      for (const share of shares) for (const k of share.keys) claimed.add(k);
      if (v.okTiles > 0 || (v.blockedTiles === 0 && v.noopTiles > 0)) validItemCount++;
      for (const [k, tile] of ghost) {
        uniqueTiles.add(k);
        tileMap.set(k, tile);
      }
      const nothingLeft = v.okTiles === 0 && v.blockedTiles === 0;
      report(item, v.okTiles, v.blockedTiles, costBefore, nothingLeft ? 'Already built.' : v.blockedReasons[0]?.reason);
      continue;
    }

    let itemValid = false;
    let okTiles = 0;
    let blockedTiles = 0;
    let reason: string | undefined;
    if (item.corridorPlan) {
      itemValid = item.corridorPlan.valid && item.corridorPlan.cost !== undefined;
      if (itemValid && !world.infiniteMana) {
        totalCost.wood += Math.max(0, item.corridorPlan.cost.wood);
        totalCost.stone += Math.max(0, item.corridorPlan.cost.stone);
        totalCost.gold += Math.max(0, item.corridorPlan.cost.gold);
        totalCost.faith += Math.max(0, item.corridorPlan.cost.faith);
      }
      if (itemValid && (item.tool === 'civ_road' || item.tool === 'civ_highway')) {
        for (const c of item.tiles) stagedRoadTiles.add(`${c.x},${c.y}`);
      }
      if (itemValid) okTiles = item.tiles.length;
      else {
        blockedTiles = item.tiles.length;
        reason = 'This stretch cannot be built as drawn. Remove it and draw it again.';
      }
    } else {
      let evalTiles = item.tiles;
      if (item.tool === 'civ_road') {
        evalTiles = item.tiles.filter((c) => !stagedRoadTiles.has(`${c.x},${c.y}`));
      }
      if (evalTiles.length > 0) {
        const preview = withDraftItemOpts(world, item, () =>
          world.previewToolDetails(item.tool, evalTiles, { ignoreAffordability: true })
        );
        if (preview.validTiles > 0) {
          itemValid = true;
          okTiles = preview.validTiles;
          blockedTiles = Math.max(0, evalTiles.length - preview.validTiles);
          if (blockedTiles > 0) reason = 'Some tiles here are already taken or cannot be built on.';
          totalCost.wood += Math.max(0, preview.woodCost);
          totalCost.stone += Math.max(0, preview.stoneCost);
          totalCost.gold += Math.max(0, preview.goldCost);
          totalCost.faith += Math.max(0, preview.totalFaith);
          if (item.tool === 'civ_road' || item.tool === 'civ_highway') {
            for (const c of evalTiles) stagedRoadTiles.add(`${c.x},${c.y}`);
          } else if (item.tool === 'civ_sunken_highway') {
            for (const c of evalTiles) stagedSunkenTiles.add(`${c.x},${c.y}`);
          }
        } else if (ROAD_STOP_TOOLS.has(item.tool)) {
          const onStagedRoad = item.tiles.some((c) => stagedRoadTiles.has(`${c.x},${c.y}`));
          if (onStagedRoad) {
            itemValid = true;
            okTiles = item.tiles.length;
            if (!world.infiniteMana) {
              const def = TOOL_DEFS[item.tool];
              totalCost.wood += Math.max(0, def.woodCost);
              totalCost.stone += Math.max(0, def.stoneCost);
              totalCost.gold += Math.max(0, def.goldCost);
              totalCost.faith += Math.max(0, def.faithCost);
            }
          }
        } else if (item.tool === 'civ_park_cap') {
          const hits = item.tiles.filter(
            (c) => stagedSunkenTiles.has(`${c.x},${c.y}`) || stagedRoadTiles.has(`${c.x},${c.y}`)
          );
          if (hits.length > 0) {
            itemValid = true;
            okTiles = hits.length;
            blockedTiles = item.tiles.length - hits.length;
            if (!world.infiniteMana) {
              const def = TOOL_DEFS.civ_park_cap;
              totalCost.wood += Math.max(0, def.woodCost) * hits.length;
              totalCost.stone += Math.max(0, def.stoneCost) * hits.length;
              totalCost.gold += Math.max(0, def.goldCost) * hits.length;
            }
          }
        }
        if (!itemValid) {
          blockedTiles = evalTiles.length;
          // The preview's label says what is wrong ("Requires Age 2", "Need flat 2×2 site").
          const why = preview.label;
          reason = why && why !== 'Blocked' ? why : 'This cannot be built here.';
        }
      } else if (item.tool === 'civ_road') {
        // Every tile overlaps another drafted road; no extra cost needed
        itemValid = true;
        reason = 'Another piece in the plan already lays road here.';
      }
    }

    report(item, okTiles, blockedTiles, costBefore, reason);
    if (itemValid) validItemCount++;
    const gState: GhostState = itemValid ? ghostStateForCategory(cat) : 'blocked';
    for (const c of item.tiles) {
      const k = `${c.x},${c.y}`;
      uniqueTiles.add(k);
      tileMap.set(k, { x: c.x, y: c.y, state: gState });
    }
  }

  const civ = world.getChosenCiv();
  const shortfall: StampCost = world.infiniteMana
    ? { wood: 0, stone: 0, gold: 0, faith: 0 }
    : {
        wood: Math.max(0, totalCost.wood - Math.floor(civ.wood)),
        stone: Math.max(0, totalCost.stone - Math.floor(civ.stone)),
        gold: Math.max(0, totalCost.gold - Math.floor(civ.gold)),
        faith: Math.max(0, totalCost.faith - Math.floor(world.faith)),
      };
  const hasAnyValid = plan.items.length === 0 || validItemCount > 0;
  const fundsOk =
    world.infiniteMana ||
    (shortfall.wood === 0 && shortfall.stone === 0 && shortfall.gold === 0 && shortfall.faith === 0);
  const affordable = hasAnyValid && fundsOk;

  const lacks: string[] = [];
  if (shortfall.gold > 0) lacks.push(`${shortfall.gold} gold`);
  if (shortfall.wood > 0) lacks.push(`${shortfall.wood} wood`);
  if (shortfall.stone > 0) lacks.push(`${shortfall.stone} stone`);
  if (shortfall.faith > 0) lacks.push(`${shortfall.faith} faith`);
  const shortfallText = !hasAnyValid
    ? 'No valid placement tiles — remove blocked ghosts'
    : lacks.length > 0
      ? `Need ${lacks.join(', ')} more to commit`
      : undefined;

  return {
    items: plan.items.map((item) => reports.get(item)!),
    itemCount: plan.items.length,
    tileCount: uniqueTiles.size,
    totalCost,
    affordable,
    shortfall,
    ...(shortfallText ? { shortfallText } : {}),
    categoryCounts,
    ghostTiles: [...tileMap.values()],
  };
}

export interface DraftCommitResult {
  ok: boolean;
  message: string;
  appliedCount: number;
  spent: StampCost;
}

/** Staged blueprints go down before drawn pieces, so what was drawn on top of one wins. */
const COMMIT_ORDER: Record<DraftCategory, number> = {
  districts: 0,
  blocks: 1,
  roads: 2,
  transit: 3,
  buildings: 4,
  zones: 5,
};

/**
 * Commits all unpaid items in `plan` in one atomic `WorldState.runAsOneEdit` transaction.
 * Refuses cleanly without mutating the map if treasury/stocks cannot cover the plan.
 */
export function commitDraftPlan(world: WorldState, plan: DraftPlan): DraftCommitResult {
  if (plan.items.length === 0) {
    return {
      ok: false,
      message: 'No draft blueprints staged yet. Toggle Master Plan mode and sketch roads, zones, or buildings.',
      appliedCount: 0,
      spent: { wood: 0, stone: 0, gold: 0, faith: 0 },
    };
  }

  world.finishWorldTick(); // price and build against a whole city, never half a tick
  const evalRes = evaluateDraftPlan(world, plan, { fresh: true });
  if (!evalRes.affordable) {
    return {
      ok: false,
      message: evalRes.shortfallText ?? 'Not enough resources to commit the Master Plan.',
      appliedCount: 0,
      spent: { wood: 0, stone: 0, gold: 0, faith: 0 },
    };
  }

  const beforeCiv = world.getChosenCiv();
  const before = {
    wood: beforeCiv.wood,
    stone: beforeCiv.stone,
    gold: beforeCiv.gold,
    faith: world.faith,
  };
  const draftBefore = cloneDraftPlan(plan);

  const ordered = [...plan.items].sort((a, b) => COMMIT_ORDER[draftCategory(a)] - COMMIT_ORDER[draftCategory(b)]);
  const failedItems: DraftPlanItem[] = [];
  const committedRoadTiles = new Set<string>();

  const { result, kept } = world.runAsOneEdit(
    `Master Plan (${plan.items.length} pieces)`,
    () => {
      let applied = 0;
      for (const item of ordered) {
        if (item.stamp) {
          const { blueprint, origin } = item.stamp;
          applied += applyStamp(world, blueprint, origin, world.chosenCivId, { label: item.label }).placedTiles;
          // Anything still missing keeps the whole piece staged: the next commit builds and charges only that.
          const left = validateStamp(world, blueprint, origin, world.chosenCivId);
          if (left.items.some((c) => !c.ok || !c.noop)) failedItems.push(item);
          for (const c of left.items) {
            if (c.ok && c.item.kind === 'road') for (const t of c.item.tiles) committedRoadTiles.add(`${t.x},${t.y}`);
          }
          continue;
        }
        if (item.corridorPlan) {
          const res = withDraftItemOpts(world, item, () =>
            world.applyCorridorPlan(fromDraftCorridorSpec(item.corridorPlan!), {
              bridgeKind: item.bridgeKind,
              approveTunnel: true,
              tool: item.tool,
              roadStyle: item.roadStyle,
            })
          );
          if (res.appliedCount > 0) {
            applied += res.appliedCount;
            if (item.tool === 'civ_road' || item.tool === 'civ_highway') {
              for (const c of item.tiles) committedRoadTiles.add(`${c.x},${c.y}`);
            }
          } else {
            failedItems.push(item);
          }
          continue;
        }
        let applyTiles = item.tiles;
        if (item.tool === 'civ_road') {
          applyTiles = item.tiles.filter((c) => !committedRoadTiles.has(`${c.x},${c.y}`));
          if (applyTiles.length === 0) continue; // overlap already laid in this commit
        }
        const res = withDraftItemOpts(world, item, () => world.applyToolToTiles(item.tool, applyTiles));
        if (res.appliedCount > 0) {
          applied += res.appliedCount;
          if (item.tool === 'civ_road' || item.tool === 'civ_highway') {
            for (const c of applyTiles) committedRoadTiles.add(`${c.x},${c.y}`);
          }
        } else {
          failedItems.push(item);
        }
      }
      return applied;
    },
    (applied) => applied > 0
  );

  if (!kept || result <= 0) {
    return {
      ok: false,
      message:
        failedItems.length === 0
          ? 'Everything in the Master Plan is already built. Use Clear to empty it.'
          : 'Nothing in the Master Plan could be placed on those tiles.',
      appliedCount: 0,
      spent: { wood: 0, stone: 0, gold: 0, faith: 0 },
    };
  }

  const afterCiv = world.getChosenCiv();
  const spent: StampCost = {
    wood: Math.max(0, before.wood - afterCiv.wood),
    stone: Math.max(0, before.stone - afterCiv.stone),
    gold: Math.max(0, before.gold - afterCiv.gold),
    faith: Math.max(0, before.faith - world.faith),
  };

  if (failedItems.length > 0) {
    plan.items = failedItems;
  } else {
    plan.items = [];
    plan.active = false;
  }
  world.attachLastUndoDraftPlan(draftBefore, cloneDraftPlan(plan));

  const partialSuffix =
    plan.items.length > 0 ? ` (${plan.items.length} blocked item(s) kept staged)` : '';
  return {
    ok: true,
    message: `Committed Master Plan (${result} tile updates)${partialSuffix}. One Undo reverses the entire plan.`,
    appliedCount: result,
    spent,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Save the plan as a blueprint
// ---------------------------------------------------------------------------------------------------------------

export interface DraftToBlueprintResult {
  ok: boolean;
  blueprint?: Blueprint;
  /** Pieces (or parts of pieces) a blueprint cannot hold, by the name the plan shows, with why. */
  skipped: { label: string; reason: string }[];
  /** A sentence or two for the player. */
  message: string;
}

const STRUCTURE_FOR_TOOL: ReadonlyMap<ToolId, StructureType> = new Map(
  (Object.entries(TOOL_FOR_STRUCTURE) as [StructureType, ToolId][]).map(([st, tool]) => [tool, st])
);
const ZONE_CATEGORY: Partial<Record<ToolId, ZoneKind>> = {
  zone_res: 'residential',
  zone_com: 'commercial',
  zone_ind: 'industrial',
};
const OVERLAP_REASON = 'Part of it lies on top of another piece, so that part is left out.';

/** The tiles and buildings of a blueprint being put together, keyed by map position. */
class BlueprintDraft {
  readonly cells = new Map<string, { x: number; y: number } & Omit<BlueprintCell, 'dx' | 'dy' | 'building'>>();
  readonly buildings: { x: number; y: number; building: BlueprintBuilding }[] = [];
  private readonly built = new Map<string, string>();

  private cell(x: number, y: number) {
    const k = `${x},${y}`;
    let c = this.cells.get(k);
    if (!c) {
      c = { x, y };
      this.cells.set(k, c);
    }
    return c;
  }

  /** False when something already there keeps the tile. `replace`: a dragged corridor lays over the road it crosses. */
  road(x: number, y: number, road: BlueprintRoad, replace = false): boolean {
    if (this.built.has(`${x},${y}`)) return false;
    const c = this.cell(x, y);
    if (c.road && !replace) return c.road.style === road.style;
    c.road = road;
    delete c.zone;
    return true;
  }

  rail(x: number, y: number): boolean {
    if (this.built.has(`${x},${y}`)) return false;
    const c = this.cell(x, y);
    c.rail = true;
    delete c.zone;
    return true;
  }

  building(x: number, y: number, building: BlueprintBuilding): boolean {
    const keys: string[] = [];
    for (let yy = y; yy < y + building.h; yy++) for (let xx = x; xx < x + building.w; xx++) keys.push(`${xx},${yy}`);
    const id = `${building.id}@${x},${y}:${building.w}x${building.h}`;
    if (keys.every((k) => this.built.get(k) === id)) return true; // the same building, drawn twice
    const taken = keys.some((k) => {
      const c = this.cells.get(k);
      return this.built.has(k) || Boolean(c && (c.road || c.rail || c.pipe));
    });
    if (taken) return false;
    for (const k of keys) {
      this.built.set(k, id);
      this.cells.delete(k); // only zoning can be left, and the building replaces it
    }
    this.buildings.push({ x, y, building });
    return true;
  }

  /** `keepZone`: a captured blueprint may hold zoning with a pipe under it; a pipe drawn on zoning clears it. */
  pipe(x: number, y: number, keepZone: boolean): boolean {
    if (this.built.has(`${x},${y}`)) return false;
    const c = this.cell(x, y);
    c.pipe = true;
    if (!keepZone && !c.road && !c.rail) delete c.zone;
    return true;
  }

  zone(x: number, y: number, zone: BlueprintZone, drawn: boolean): void {
    if (this.built.has(`${x},${y}`)) return;
    const c = this.cell(x, y);
    // Zoning cannot go on a road or track, and a drawn pipe leaves no open ground either.
    if (c.road || c.rail || (drawn && c.pipe)) return;
    c.zone = zone;
  }
}

/** Road directions along a stroke, as the engine gives them when it lays the same tiles. */
function strokeDirs(tiles: readonly Coord[]): (CardinalDir8 | undefined)[] {
  if (tiles.length < 2) return tiles.map(() => undefined);
  return tiles.map((c, i) => {
    const next = tiles[i + 1];
    const prev = tiles[i - 1];
    return next ? stepToCardinalDir8(next.x - c.x, next.y - c.y) : stepToCardinalDir8(c.x - prev.x, c.y - prev.y);
  });
}

/** Lay one drawn road into `draft`. Returns the reasons for anything left out. */
function draftRoad(world: WorldState, item: DraftPlanItem, draft: BlueprintDraft): string[] {
  const style: RoadStyle = item.roadStyle ?? world.activeRoadStyle;
  if (style === 'highway_elevated') return ['The elevated expressway is not kept in blueprints.'];
  const reasons: string[] = [];
  const corridor = item.corridorPlan;
  const bored = new Set((corridor?.tunnelBores ?? []).flatMap((b) => b.interior.map((c) => `${c.x},${c.y}`)));
  if (bored.size > 0) reasons.push('Tunnels are not kept in blueprints.');
  // Like Commit: a plain stroke leaves the tiles already sketched alone, a dragged corridor lays over them.
  const tiles = item.tiles.filter(
    (c) => !bored.has(`${c.x},${c.y}`) && (corridor || !draft.cells.get(`${c.x},${c.y}`)?.road)
  );
  const dragDirs = new Map(corridor?.dirs ?? []);
  const dirs = strokeDirs(tiles);
  for (let i = 0; i < tiles.length; i++) {
    const c = tiles[i];
    const water = world.tiles[c.y]?.[c.x]?.elevation === 0;
    const road: BlueprintRoad = { style, level: ROAD_STYLE_DEFS[style].defaultLevel as BlueprintRoad['level'] };
    const dir = dragDirs.get(`${c.x},${c.y}`) ?? dirs[i] ?? (water ? undefined : 2);
    if (dir !== undefined) road.dir = dir;
    if (water && item.bridgeKind) road.bridgeKind = item.bridgeKind;
    if (!draft.road(c.x, c.y, road, Boolean(corridor))) reasons.push(OVERLAP_REASON);
  }
  return reasons;
}

/** Place a drawn building tool into `draft`, with the footprint the engine would give it. */
function draftBuilding(world: WorldState, item: DraftPlanItem, draft: BlueprintDraft): string[] {
  const st = STRUCTURE_FOR_TOOL.get(item.tool);
  if (!st || !isCopyableStructure(st)) return ['Blueprints cannot hold this.'];
  const first = item.tiles[0];
  const rot = withDraftItemOpts(world, item, () => world.getEffectiveDecreeRotation(st, first.x, first.y, 1, 1));
  const fixed = getFixedMultiTileDims(st, rot);
  const square = isMultiTile2x2(st);
  const lots: { x: number; y: number; w: number; h: number }[] = [];
  if (fixed !== null || square || (isSizableDecreeTool(item.tool) && item.tiles.length >= 2)) {
    if (item.tiles.length === 1) {
      lots.push({ x: first.x, y: first.y, w: fixed?.w ?? 2, h: fixed?.h ?? 2 });
    } else {
      const xs = item.tiles.map((c) => c.x);
      const ys = item.tiles.map((c) => c.y);
      const lot = { x: Math.min(...xs), y: Math.min(...ys), w: 0, h: 0 };
      lot.w = Math.max(...xs) - lot.x + 1;
      lot.h = Math.max(...ys) - lot.y + 1;
      if (lot.w * lot.h !== item.tiles.length) return ['Its lot is not a full rectangle, so it cannot be built.'];
      lots.push(lot);
    }
  } else {
    for (const c of item.tiles) lots.push({ x: c.x, y: c.y, w: 1, h: 1 });
  }

  const reasons: string[] = [];
  for (const lot of lots) {
    if (st === 'market') {
      const waterside = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(
        ([dx, dy]) => world.tiles[lot.y + dy]?.[lot.x + dx]?.elevation === 0
      );
      if (waterside) {
        reasons.push('A market beside the water becomes a dock, which blueprints do not keep.');
        continue;
      }
    }
    const building: BlueprintBuilding = { id: st, w: lot.w, h: lot.h };
    // An oblong lot records which way it lies; otherwise "no facing" lets the game pick one, as it did here.
    if (item.buildingRot !== undefined || lot.w !== lot.h) building.rot = rot;
    if (st === 'park' && item.parkStyle) building.parkStyle = item.parkStyle;
    if (st === 'neon_casino' && item.casinoTheme) building.casinoTheme = item.casinoTheme;
    if (!draft.building(lot.x, lot.y, building)) {
      reasons.push('Something else in the plan is already on that spot.');
    }
  }
  return reasons;
}

/** Put one drawn piece into `draft`. Returns why it, or parts of it, had to be left out. */
function draftDrawnItem(world: WorldState, item: DraftPlanItem, draft: BlueprintDraft): string[] {
  const { tool } = item;
  const each = (put: (c: Coord) => boolean): string[] => {
    let lost = false;
    for (const c of item.tiles) if (!put(c)) lost = true;
    return lost ? [OVERLAP_REASON] : [];
  };
  if (tool === 'civ_road') return draftRoad(world, item, draft);
  if (tool === 'civ_rail') return each((c) => draft.rail(c.x, c.y));
  if (tool === 'civ_aqueduct') {
    const lost = each((c) => draft.pipe(c.x, c.y, false));
    return lost.length > 0 ? ['Water pipes under buildings are not kept.'] : [];
  }
  const category = ZONE_CATEGORY[tool];
  if (category) {
    const density = item.zoneDensity ?? world.activeZoneDensity;
    for (const c of item.tiles) draft.zone(c.x, c.y, { category, density }, true);
    return [];
  }
  if (tool === 'paint_district') return ['Districts are not kept in blueprints.'];
  if (ROAD_STOP_TOOLS.has(tool) || tool === 'civ_bike_lane') {
    return ['Stops, toll booths and bike lanes are not kept. Add them after stamping.'];
  }
  if (tool === 'civ_highway' || tool === 'civ_sunken_highway') return ['Expressways built this way are not kept in blueprints.'];
  if (isRoadStampTool(tool)) return ['Ready-made roundabouts and interchanges are not kept in blueprints.'];
  return draftBuilding(world, item, draft);
}

/**
 * Turn the Master Plan into one blueprint, staged blueprints included, so that stamping it gives what Commit would
 * build. Nothing is changed. A blueprint holds roads, rail, water pipes, zoning and most buildings; anything else is
 * listed in `skipped`.
 */
export function draftPlanToBlueprint(world: WorldState, plan: DraftPlan, name: string): DraftToBlueprintResult {
  if (plan.items.length === 0) {
    return { ok: false, skipped: [], message: 'The Master Plan is empty. Sketch something first, then save it.' };
  }
  const draft = new BlueprintDraft();
  const left = new Map<DraftPlanItem, Set<string>>();
  let squareSteps = false;
  const ordered = [...plan.items].sort((a, b) => COMMIT_ORDER[draftCategory(a)] - COMMIT_ORDER[draftCategory(b)]);
  for (const item of ordered) {
    let reasons: string[];
    if (item.stamp) {
      reasons = [];
      for (const part of planStamp(item.stamp.blueprint, item.stamp.origin)) {
        const { x, y } = part.tiles[0];
        let kept = true;
        if (part.road) kept = draft.road(x, y, { ...part.road });
        else if (part.kind === 'rail') kept = draft.rail(x, y);
        else if (part.building) kept = draft.building(x, y, { ...part.building });
        else if (part.kind === 'pipe') kept = draft.pipe(x, y, true);
        else if (part.zone) draft.zone(x, y, { ...part.zone }, false);
        if (!kept) reasons.push(OVERLAP_REASON);
      }
    } else {
      reasons = draftDrawnItem(world, item, draft);
      const c = item.corridorPlan;
      if (c && (c.curve || (c.diagEdges?.length ?? 0) > 0)) squareSteps = true;
    }
    if (reasons.length > 0) left.set(item, new Set(reasons));
  }

  const skipped = plan.items.flatMap((item) => [...(left.get(item) ?? [])].map((reason) => ({ label: item.label, reason })));
  const labels = new Map<string, number>();
  for (const item of plan.items) if (left.has(item)) labels.set(item.label, (labels.get(item.label) ?? 0) + 1);
  const leftOut = [...labels].map(([label, n]) => (n > 1 ? `${label} ×${n}` : label)).join(', ');
  const why = [...new Set(skipped.map((s) => s.reason))].join(' ');
  const tail = leftOut ? ` Left out, at least in part: ${leftOut}. ${why}` : '';

  const cells = [...draft.cells.values()].filter((c) => c.road || c.rail || c.pipe || c.zone);
  if (cells.length === 0 && draft.buildings.length === 0) {
    return { ok: false, skipped, message: `Nothing in the Master Plan can be saved as a blueprint.${tail}` };
  }
  const spans = [
    ...cells.map((c) => ({ x0: c.x, y0: c.y, x1: c.x, y1: c.y })),
    ...draft.buildings.map((b) => ({ x0: b.x, y0: b.y, x1: b.x + b.building.w - 1, y1: b.y + b.building.h - 1 })),
  ];
  const minX = Math.min(...spans.map((s) => s.x0));
  const minY = Math.min(...spans.map((s) => s.y0));
  const width = Math.max(...spans.map((s) => s.x1)) - minX + 1;
  const height = Math.max(...spans.map((s) => s.y1)) - minY + 1;
  if (width > MAX_BLUEPRINT_SIDE || height > MAX_BLUEPRINT_SIDE) {
    return {
      ok: false,
      skipped,
      message: `This plan is ${width} by ${height} tiles, and a blueprint can be at most ${MAX_BLUEPRINT_SIDE} by ${MAX_BLUEPRINT_SIDE}. Right-click the far-off pieces to remove them, then save again.`,
    };
  }

  const out: BlueprintCell[] = [
    ...cells.map(({ x, y, ...rest }) => ({ dx: x - minX, dy: y - minY, ...rest })),
    ...draft.buildings.map((b) => ({ dx: b.x - minX, dy: b.y - minY, building: b.building })),
  ].sort((a, b) => a.dy - b.dy || a.dx - b.dx);
  const checked = parseBlueprint({
    version: BLUEPRINT_VERSION,
    id: 'bp-plan',
    name: name.trim().slice(0, MAX_NAME_LENGTH) || 'Master Plan',
    width,
    height,
    cells: out,
  });
  if (!checked.ok || !checked.blueprint) {
    return { ok: false, skipped, message: `The Master Plan could not be saved as a blueprint. ${checked.error ?? ''}`.trim() };
  }
  const curves = squareSteps ? ' Curves and diagonals are saved as square steps.' : '';
  return {
    ok: true,
    blueprint: checked.blueprint,
    skipped,
    message: `Your Master Plan as a blueprint, ${width} by ${height} tiles.${curves}${tail}`,
  };
}
