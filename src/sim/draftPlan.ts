/**
 * Draft / Master-Plan Blueprints.
 *
 * Lets players lay out whole road, transit, district, zone, and building plans as unpaid
 * ghost blueprints, inspect total wood/stone/gold/faith cost against the treasury, and
 * commit the entire plan in one click (wrapped in `WorldState.runAsOneEdit`, so one Undo
 * reverses the whole build and refunds every cost).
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
  type ToolId,
  type ZoneDensity,
} from '../types.ts';
import type { GhostState, GhostTile } from '../render3d/blueprintGhost3d.ts';
import { BRIDGE_KIND_DEFS, getFixedMultiTileDims, PARK_STYLE_DEFS, ROAD_STYLE_DEFS, TOOL_DEFS } from './constants.ts';
import { CASINO_THEME_DEFS } from './nightlife.ts';
import { TOOL_FOR_STRUCTURE, type Blueprint, type StampCost } from './blueprints.ts';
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
  if (Array.isArray(r.items)) {
    for (const rawItem of r.items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const it = rawItem as Partial<DraftPlanItem>;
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

export type DraftCategory = 'roads' | 'transit' | 'zones' | 'districts' | 'buildings';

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
      return 'draft_building';
  }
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

  let maxSeq = plan.items.length;
  for (const it of plan.items) {
    const m = /^dp-(\d+)/.exec(it.id);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  const nextId = `dp-${maxSeq + 1}-${dedupCoords[0].x}-${dedupCoords[0].y}`;
  const created: DraftPlanItem = {
    ...item,
    id: nextId,
    tiles: dedupCoords,
  };
  plan.items.push(created);
  return created;
}

function shouldRemoveWholeItem(it: DraftPlanItem): boolean {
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
  for (const it of plan.items) {
    const hits = it.tiles.some((c) => c.x === coord.x && c.y === coord.y);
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

/** Stages a saved Blueprint into the unpaid Draft / Master-Plan without charging treasury yet. */
export function stageBlueprintIntoDraft(plan: DraftPlan, bp: Blueprint, origin: Coord): number {
  let staged = 0;
  const zoneGroups = new Map<string, { tool: ToolId; density: ZoneDensity; tiles: Coord[] }>();
  for (const cell of bp.cells) {
    const x = origin.x + cell.dx;
    const y = origin.y + cell.dy;
    if (x < 0 || x >= MAP_SIZE || y < 0 || y >= MAP_SIZE) continue;
    if (cell.road) {
      if (
        addDraftItem(plan, {
          tool: 'civ_road',
          tiles: [{ x, y }],
          label: `Road (${cell.road.style})`,
          roadStyle: cell.road.style,
          bridgeKind: cell.road.bridgeKind,
        })
      ) {
        staged++;
      }
    }
    if (cell.rail) {
      if (addDraftItem(plan, { tool: 'civ_rail', tiles: [{ x, y }], label: 'Railroad Track' })) staged++;
    }
    if (cell.pipe) {
      if (addDraftItem(plan, { tool: 'civ_aqueduct', tiles: [{ x, y }], label: 'Water Pipe' })) staged++;
    }
    if (cell.zone) {
      const zTool: ToolId =
        cell.zone.category === 'residential'
          ? 'zone_res'
          : cell.zone.category === 'commercial'
            ? 'zone_com'
            : 'zone_ind';
      const gk = `${zTool}:${cell.zone.density}`;
      let grp = zoneGroups.get(gk);
      if (!grp) {
        grp = { tool: zTool, density: cell.zone.density, tiles: [] };
        zoneGroups.set(gk, grp);
      }
      grp.tiles.push({ x, y });
    }
    if (cell.building) {
      const tool = TOOL_FOR_STRUCTURE[cell.building.id];
      if (tool && isDraftableTool(tool)) {
        if (x + cell.building.w > MAP_SIZE || y + cell.building.h > MAP_SIZE) continue;
        const tiles: Coord[] = [];
        for (let dy = 0; dy < cell.building.h; dy++) {
          for (let dx = 0; dx < cell.building.w; dx++) {
            tiles.push({ x: x + dx, y: y + dy });
          }
        }
        let rot = cell.building.rot;
        const fixed = getFixedMultiTileDims(cell.building.id);
        if (fixed && fixed.w !== fixed.h) {
          const wantOdd = !(cell.building.w === fixed.w && cell.building.h === fixed.h);
          if (rot === undefined || (rot & 1) !== (wantOdd ? 1 : 0)) rot = wantOdd ? 1 : 0;
        }
        if (
          addDraftItem(plan, {
            tool,
            tiles,
            label: TOOL_DEFS[tool].label,
            buildingRot: rot,
            parkStyle: cell.building.parkStyle,
            casinoTheme: cell.building.casinoTheme,
          })
        ) {
          staged++;
        }
      }
    }
  }
  for (const grp of zoneGroups.values()) {
    if (
      addDraftItem(plan, {
        tool: grp.tool,
        tiles: grp.tiles,
        label: TOOL_DEFS[grp.tool].label,
        zoneDensity: grp.density,
      })
    ) {
      staged++;
    }
  }
  return staged;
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

export interface DraftPlanEvaluation {
  itemCount: number;
  tileCount: number;
  totalCost: StampCost;
  affordable: boolean;
  shortfall: StampCost;
  shortfallText?: string;
  categoryCounts: Record<DraftCategory, number>;
  ghostTiles: GhostTile[];
}

const ROAD_STOP_TOOLS: ReadonlySet<ToolId> = new Set([
  'civ_bus_stop',
  'civ_tram_stop',
  'civ_tour_bus_stop',
  'civ_toll_booth',
  'civ_bike_share',
]);

/**
 * Evaluates all staged ghost items in `plan` without modifying the world.
 */
export function evaluateDraftPlan(world: WorldState, plan: DraftPlan): DraftPlanEvaluation {
  const totalCost: StampCost = { wood: 0, stone: 0, gold: 0, faith: 0 };
  const categoryCounts: Record<DraftCategory, number> = {
    roads: 0,
    transit: 0,
    zones: 0,
    districts: 0,
    buildings: 0,
  };
  const tileMap = new Map<string, GhostTile>();
  const uniqueTiles = new Set<string>();
  const stagedRoadTiles = new Set<string>();
  const stagedSunkenTiles = new Set<string>();
  let validItemCount = 0;

  // Evaluate in COMMIT_ORDER so roads register before dependent stops/caps.
  const ordered = [...plan.items].sort(
    (a, b) => COMMIT_ORDER[categorizeDraftTool(a.tool)] - COMMIT_ORDER[categorizeDraftTool(b.tool)]
  );

  for (const item of ordered) {
    const cat = categorizeDraftTool(item.tool);
    categoryCounts[cat]++;

    let itemValid = false;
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
            if (!world.infiniteMana) {
              const def = TOOL_DEFS.civ_park_cap;
              totalCost.wood += Math.max(0, def.woodCost) * hits.length;
              totalCost.stone += Math.max(0, def.stoneCost) * hits.length;
              totalCost.gold += Math.max(0, def.goldCost) * hits.length;
            }
          }
        }
      } else if (item.tool === 'civ_road') {
        // Every tile overlaps another drafted road; no extra cost needed
        itemValid = true;
      }
    }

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

const COMMIT_ORDER: Record<DraftCategory, number> = {
  districts: 0,
  roads: 1,
  transit: 2,
  buildings: 3,
  zones: 4,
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

  const evalRes = evaluateDraftPlan(world, plan);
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

  const ordered = [...plan.items].sort(
    (a, b) => COMMIT_ORDER[categorizeDraftTool(a.tool)] - COMMIT_ORDER[categorizeDraftTool(b.tool)]
  );
  const failedItems: DraftPlanItem[] = [];
  const committedRoadTiles = new Set<string>();

  const { result, kept } = world.runAsOneEdit(
    `Master Plan (${plan.items.length} pieces)`,
    () => {
      let applied = 0;
      for (const item of ordered) {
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
      message: 'Nothing in the Master Plan could be placed on those tiles.',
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

  if (failedItems.length > 0 && failedItems.length < plan.items.length) {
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
