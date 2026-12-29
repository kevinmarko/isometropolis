/**
 * Post-disaster recovery loop:
 * - Records destroyed structures/roads before hurricanes, earthquakes, fires, tornadoes, or floods clear them.
 * - Stages restorable losses into Master Plan (`draftPlan`) ghosts for 1-click atomic rebuild (+ 1-click Undo).
 * - Manages temporary emergency shelters (`temp_shelter`, +120 beds) and field hospitals (`field_hospital`,
 *   health coverage + plague care + faster HEALTH_DRAIN recovery).
 */
import {
  MAP_SIZE,
  type Coord,
  type DisasterLossCause,
  type DisasterLossRecord,
  type DraftPlanItem,
  type StructureType,
  type TemporaryReliefDeployment,
  type TemporaryReliefKind,
  type Tile,
  type ToolId,
  type WorldContext,
} from '../types.ts';
import {
  STRUCTURE_DEFS,
  getStructureZoneCategory,
  isCollapsedRuin,
  isMultiTilePrimary,
} from './constants.ts';
import { addDraftItem } from './draftPlan.ts';
import { takeHealthDrain } from './emergencyResponse.ts';

export const MAX_DISASTER_LOSS_RECORDS = 200;
export const DISASTER_LOSS_TTL_TICKS = 140;
export const RELIEF_DURATION_TICKS = 36;
export const MAX_RELIEF_DEPLOYMENTS_PER_CIV = 4;

export interface ReliefConfig {
  kind: TemporaryReliefKind;
  label: string;
  deployCostGold: number;
  upkeepPerTick: number;
  beds: number;
  healthCapacity: number;
  radius: number;
  plagueCureRadius: number;
}

export const RELIEF_CONFIG: Record<TemporaryReliefKind, ReliefConfig> = {
  temp_shelter: {
    kind: 'temp_shelter',
    label: 'Temporary Shelter',
    deployCostGold: 35,
    upkeepPerTick: 1.5,
    beds: 120,
    healthCapacity: 0,
    radius: 10,
    plagueCureRadius: 0,
  },
  field_hospital: {
    kind: 'field_hospital',
    label: 'Field Hospital',
    deployCostGold: 50,
    upkeepPerTick: 2.0,
    beds: 0,
    healthCapacity: 900,
    radius: 10,
    plagueCureRadius: 8,
  },
};

const VALID_CAUSES: ReadonlySet<DisasterLossCause> = new Set<DisasterLossCause>([
  'hurricane',
  'earthquake',
  'fire',
  'tornado',
  'flood',
  'disaster',
]);

const UNREBUILDABLE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'none',
  'ruins',
  'town_hall',
  'wonder',
  'solar_colossus',
]);

const EXPLICIT_STRUCTURE_TO_TOOL: Partial<Record<StructureType, ToolId>> = {
  road: 'civ_road',
  bridge: 'civ_road',
  drawbridge: 'civ_drawbridge',
  canal: 'civ_canal',
  rail_track: 'civ_rail',
  rail_bridge: 'civ_rail',
  roundabout: 'civ_roundabout',
  toll_booth: 'civ_toll_booth',
  highway_ramp: 'civ_highway_ramp',
  power_plant: 'civ_power',
  gas_plant: 'civ_gas_plant',
  wind_turbine: 'civ_wind_turbine',
  solar_farm: 'civ_solar_farm',
  substation: 'civ_substation',
  water_tower: 'civ_water_tower',
  water_pump: 'civ_water_pump',
  fire_station: 'civ_fire',
  police_station: 'civ_police',
  hospital: 'civ_hospital',
  neighborhood_clinic: 'civ_neighborhood_clinic',
  school: 'civ_school',
  high_school: 'civ_high_school',
  university: 'civ_university',
  homeless_shelter: 'civ_homeless_shelter',
  park: 'civ_park',
  market: 'civ_market',
  tavern: 'civ_tavern',
  warehouse: 'civ_warehouse',
  freight_depot: 'civ_freight_depot',
  logistics_hub: 'civ_logistics_hub',
  dock: 'civ_ferry_terminal',
  coal_mine: 'civ_coal_mine',
  oil_derrick: 'civ_oil_derrick',
  refinery: 'civ_refinery',
  ski_resort: 'civ_ski_resort',
  thermal_spa: 'civ_thermal_spa',
  beach_resort: 'civ_beach_resort',
  grand_hotel: 'civ_grand_hotel',
  museum: 'civ_museum',
  stadium: 'civ_stadium',
  arena: 'civ_arena',
  opera_house: 'civ_opera',
  metro_station: 'civ_metro',
  train_station: 'civ_train_station',
  emergency_ops_center: 'civ_emergency_ops_center',
  farm: 'civ_farm',
  lumber_camp: 'civ_industry',
  mine: 'civ_industry',
};

/**
 * Maps a destroyed structure to the ToolId that rebuilds it in Master Plan ghosts.
 * Zoned residential/commercial/industrial buildings map back to their zone tool so they regrow cleanly.
 */
export function structureToRecoveryTool(structure: StructureType, zone?: Tile['zone']): ToolId | null {
  if (UNREBUILDABLE_STRUCTURES.has(structure)) return null;
  const direct = EXPLICIT_STRUCTURE_TO_TOOL[structure];
  if (direct) return direct;
  const fallback = `civ_${structure}` as ToolId;
  // Common ploppables use civ_<structure>, check via zone category first for grown RCI lots.
  const zCat = zone && zone !== 'none' ? zone : getStructureZoneCategory(structure);
  if (
    structure === 'house' ||
    structure === 'townhouse' ||
    structure === 'villa' ||
    structure === 'apartment' ||
    structure === 'loft_apartments'
  ) {
    return 'zone_res';
  }
  if (structure === 'shophouse' || structure === 'mixed_block' || structure === 'mixed_tower') {
    return 'zone_mixed';
  }
  if (structure === 'office_tower') {
    return 'zone_com';
  }
  if (structure === 'factory' || structure === 'workshop' || structure === 'forge') {
    return zCat === 'industrial' ? 'zone_ind' : fallback;
  }
  if (zone && zone !== 'none') {
    return zone === 'residential'
      ? 'zone_res'
      : zone === 'commercial'
        ? 'zone_com'
        : zone === 'mixed'
          ? 'zone_mixed'
          : 'zone_ind';
  }
  return fallback;
}

/** Records a primary owned structure/road before a disaster overwrites it with ruins or empty land. */
export function recordDisasterLoss(
  ctx: WorldContext,
  tile: Tile,
  cause: DisasterLossCause = 'disaster'
): DisasterLossRecord | null {
  if (!tile || tile.ownerCivId === null || tile.ownerCivId === undefined) return null;
  if (!isMultiTilePrimary(tile)) return null;
  if (tile.structure === 'none' || tile.structure === 'ruins') return null;
  const tool = structureToRecoveryTool(tile.structure, tile.zone);
  if (!tool) return null;

  const def = STRUCTURE_DEFS[tile.structure];
  const rec: DisasterLossRecord = {
    x: tile.x,
    y: tile.y,
    civId: tile.ownerCivId,
    structure: tile.structure,
    tool,
    label: def?.label ?? tile.structure.replace(/_/g, ' '),
    ...(tile.roadStyle ? { roadStyle: tile.roadStyle } : {}),
    ...(tile.bridgeKind ? { bridgeKind: tile.bridgeKind } : {}),
    ...(tile.buildingRot !== undefined ? { buildingRot: tile.buildingRot } : {}),
    ...(tile.parkStyle ? { parkStyle: tile.parkStyle } : {}),
    ...(tile.casinoTheme ? { casinoTheme: tile.casinoTheme } : {}),
    ...(tile.zone && tile.zone !== 'none' ? { zone: tile.zone } : {}),
    ...(tile.zoneDensity ? { zoneDensity: tile.zoneDensity } : {}),
    cause: VALID_CAUSES.has(cause) ? cause : 'disaster',
    lostAtTick: ctx.totalTicks ?? 0,
  };

  if (!ctx.disasterLosses) ctx.disasterLosses = [];
  const existingIdx = ctx.disasterLosses.findIndex((r) => r.x === rec.x && r.y === rec.y);
  if (existingIdx >= 0) ctx.disasterLosses.splice(existingIdx, 1);
  ctx.disasterLosses.push(rec);
  if (ctx.disasterLosses.length > MAX_DISASTER_LOSS_RECORDS) {
    ctx.disasterLosses.splice(0, ctx.disasterLosses.length - MAX_DISASTER_LOSS_RECORDS);
  }
  return rec;
}

/** Drops expired losses and losses on tiles that have already been rebuilt. */
export function pruneDisasterLosses(ctx: WorldContext, civId?: number): number {
  const list = ctx.disasterLosses;
  if (!list || list.length === 0) return 0;
  const now = ctx.totalTicks ?? 0;
  let removed = 0;
  ctx.disasterLosses = list.filter((rec) => {
    if (civId !== undefined && rec.civId !== civId) return true;
    if (now - rec.lostAtTick > DISASTER_LOSS_TTL_TICKS) {
      removed++;
      return false;
    }
    const t = ctx.tiles[rec.y]?.[rec.x];
    if (!t) {
      removed++;
      return false;
    }
    const rebuilt = t.structure !== 'none' && !isCollapsedRuin(t);
    if (rebuilt) {
      removed++;
      return false;
    }
    return true;
  });
  return removed;
}

export function getRestorableDisasterLosses(ctx: WorldContext, civId: number): DisasterLossRecord[] {
  pruneDisasterLosses(ctx, civId);
  return (ctx.disasterLosses ?? []).filter((r) => r.civId === civId);
}

/**
 * Stages every restorable disaster loss for `civId` into `world.draftPlan` as Master Plan ghosts.
 * Returns counts and the centroid tile so the camera can pan straight to the recovery zone.
 */
export function stageDisasterRebuildIntoDraftPlan(
  ctx: WorldContext & { draftPlan?: import('../types.ts').DraftPlan },
  civId = ctx.chosenCivId
): { stagedCount: number; skippedCount: number; center: Coord | null } {
  const losses = getRestorableDisasterLosses(ctx, civId);
  if (!ctx.draftPlan) {
    ctx.draftPlan = { active: false, items: [] };
  }
  let stagedCount = 0;
  let skippedCount = 0;
  let sx = 0;
  let sy = 0;
  for (const loss of losses) {
    const t = ctx.tiles[loss.y]?.[loss.x];
    if (!t || (t.structure !== 'none' && !isCollapsedRuin(t))) {
      skippedCount++;
      continue;
    }
    const item: Omit<DraftPlanItem, 'id'> = {
      tool: loss.tool,
      tiles: [{ x: loss.x, y: loss.y }],
      label: `Rebuild ${loss.label}`,
      ...(loss.roadStyle ? { roadStyle: loss.roadStyle } : {}),
      ...(loss.bridgeKind ? { bridgeKind: loss.bridgeKind } : {}),
      ...(loss.buildingRot !== undefined ? { buildingRot: loss.buildingRot } : {}),
      ...(loss.parkStyle ? { parkStyle: loss.parkStyle } : {}),
      ...(loss.casinoTheme ? { casinoTheme: loss.casinoTheme } : {}),
      ...(loss.zoneDensity ? { zoneDensity: loss.zoneDensity } : {}),
    };
    const added = addDraftItem(ctx.draftPlan, item);
    if (added) {
      stagedCount++;
      sx += loss.x;
      sy += loss.y;
    } else {
      skippedCount++;
    }
  }
  if (stagedCount > 0) {
    ctx.draftPlan.active = true;
    ctx.addChronicle(
      `🏗️ Staged ${stagedCount} destroyed tile${stagedCount === 1 ? '' : 's'} into the Master Plan for one-click rebuild.`,
      'good',
      { x: Math.round(sx / stagedCount), y: Math.round(sy / stagedCount) }
    );
  }
  return {
    stagedCount,
    skippedCount,
    center: stagedCount > 0 ? { x: Math.round(sx / stagedCount), y: Math.round(sy / stagedCount) } : null,
  };
}

function findAutoReliefSite(ctx: WorldContext, civId: number): Coord | null {
  const losses = getRestorableDisasterLosses(ctx, civId);
  const civ = ctx.getCiv(civId);
  let cx = civ?.capital?.x ?? Math.floor(MAP_SIZE / 2);
  let cy = civ?.capital?.y ?? Math.floor(MAP_SIZE / 2);
  if (losses.length > 0) {
    cx = Math.round(losses.reduce((s, r) => s + r.x, 0) / losses.length);
    cy = Math.round(losses.reduce((s, r) => s + r.y, 0) / losses.length);
  } else if (ctx.activeDisaster?.center) {
    cx = ctx.activeDisaster.center.x;
    cy = ctx.activeDisaster.center.y;
  }
  const existing = new Set((ctx.reliefDeployments ?? []).map((r) => `${r.x},${r.y}`));
  for (let r = 0; r <= 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx;
        const y = cy + dy;
        const t = ctx.tiles[y]?.[x];
        if (!t || t.elevation <= 0 || t.terrain === 'water') continue;
        if (t.ownerCivId !== civId) continue;
        if (existing.has(`${x},${y}`)) continue;
        if (t.structure === 'none' || t.structure === 'park' || isCollapsedRuin(t)) {
          return { x, y };
        }
      }
    }
  }
  return null;
}

export function deployTemporaryRelief(
  ctx: WorldContext,
  kind: TemporaryReliefKind,
  coord?: Coord,
  civId = ctx.chosenCivId
): { ok: boolean; deployment?: TemporaryReliefDeployment; reason?: string } {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) return { ok: false, reason: 'No active civilization found.' };
  if (!ctx.reliefDeployments) ctx.reliefDeployments = [];
  const civActive = ctx.reliefDeployments.filter((r) => r.civId === civId);
  if (civActive.length >= MAX_RELIEF_DEPLOYMENTS_PER_CIV) {
    return { ok: false, reason: `Maximum of ${MAX_RELIEF_DEPLOYMENTS_PER_CIV} active emergency relief sites reached.` };
  }
  const cfg = RELIEF_CONFIG[kind];
  if (!ctx.infiniteMana && civ.gold < cfg.deployCostGold) {
    return { ok: false, reason: `Need ${cfg.deployCostGold}🪙 to deploy ${cfg.label}.` };
  }
  const target = coord ?? findAutoReliefSite(ctx, civId);
  if (!target) {
    return { ok: false, reason: 'No open owned land tile found near the disaster zone.' };
  }
  const t = ctx.tiles[target.y]?.[target.x];
  if (!t || t.elevation <= 0 || t.terrain === 'water') {
    return { ok: false, reason: 'Relief sites must be placed on dry land.' };
  }
  if (!ctx.infiniteMana) {
    civ.gold = Number((civ.gold - cfg.deployCostGold).toFixed(2));
  }
  const deployment: TemporaryReliefDeployment = {
    id: ctx.nextId(),
    civId,
    kind,
    x: target.x,
    y: target.y,
    deployedAtTick: ctx.totalTicks ?? 0,
    ticksRemaining: RELIEF_DURATION_TICKS,
    upkeepPerTick: cfg.upkeepPerTick,
  };
  ctx.reliefDeployments.push(deployment);
  ctx.addChronicle(
    kind === 'temp_shelter'
      ? `⛺ Deployed Temporary Shelter near (${target.x}, ${target.y}) — ${cfg.beds} emergency beds for ${RELIEF_DURATION_TICKS} ticks.`
      : `🏥 Deployed Field Hospital near (${target.x}, ${target.y}) — emergency triage & plague care for ${RELIEF_DURATION_TICKS} ticks.`,
    'good',
    { x: target.x, y: target.y }
  );
  return { ok: true, deployment };
}

export function standDownTemporaryRelief(ctx: WorldContext, deploymentId: number): boolean {
  if (!ctx.reliefDeployments || ctx.reliefDeployments.length === 0) return false;
  const idx = ctx.reliefDeployments.findIndex((r) => r.id === deploymentId);
  if (idx < 0) return false;
  ctx.reliefDeployments.splice(idx, 1);
  return true;
}

export function activeReliefSitesForCiv(
  ctx: Pick<WorldContext, 'reliefDeployments'>,
  civId: number,
  kind?: TemporaryReliefKind
): TemporaryReliefDeployment[] {
  return (ctx.reliefDeployments ?? []).filter(
    (r) => r.civId === civId && r.ticksRemaining > 0 && (!kind || r.kind === kind)
  );
}

/** Per-macro-tick upkeep, plague triage, health-drain recovery, expiry, and loss pruning. */
export function stepTemporaryReliefTick(ctx: WorldContext): void {
  pruneDisasterLosses(ctx);
  const list = ctx.reliefDeployments;
  if (!list || list.length === 0) return;
  const kept: TemporaryReliefDeployment[] = [];
  for (const r of list) {
    const civ = ctx.getCiv(r.civId);
    if (!civ || !civ.isAlive) continue;
    if (!ctx.infiniteMana && civ.gold < r.upkeepPerTick) {
      if (civ.id === ctx.chosenCivId) {
        ctx.addChronicle(
          `${RELIEF_CONFIG[r.kind].label} at (${r.x}, ${r.y}) stood down — treasury could not cover upkeep.`,
          'warn',
          { x: r.x, y: r.y }
        );
      }
      continue;
    }
    if (!ctx.infiniteMana) {
      civ.gold = Math.max(0, Number((civ.gold - r.upkeepPerTick).toFixed(2)));
    }
    if (r.kind === 'field_hospital') {
      const rad = RELIEF_CONFIG.field_hospital.plagueCureRadius;
      const minY = Math.max(0, r.y - rad);
      const maxY = Math.min(MAP_SIZE - 1, r.y + rad);
      const minX = Math.max(0, r.x - rad);
      const maxX = Math.min(MAP_SIZE - 1, r.x + rad);
      for (let ty = minY; ty <= maxY; ty++) {
        const row = ctx.tiles[ty];
        if (!row) continue;
        for (let tx = minX; tx <= maxX; tx++) {
          const ct = row[tx];
          if (ct && ct.plagueTimer > 0 && Math.hypot(tx - r.x, ty - r.y) <= rad) {
            ct.plagueTimer = Math.max(0, ct.plagueTimer - 2);
          }
        }
      }
      // Speed up persistent disaster health-drain recovery while a Field Hospital operates.
      takeHealthDrain(civ);
    }
    r.ticksRemaining = Math.max(0, r.ticksRemaining - 1);
    if (r.ticksRemaining > 0) {
      kept.push(r);
    } else if (civ.id === ctx.chosenCivId) {
      ctx.addChronicle(
        `${RELIEF_CONFIG[r.kind].label} packed up — emergency phase complete.`,
        'info',
        { x: r.x, y: r.y }
      );
    }
  }
  ctx.reliefDeployments = kept;
}

export function cloneDisasterLosses(raw: ReadonlyArray<DisasterLossRecord> | undefined): DisasterLossRecord[] {
  return (raw ?? []).map((r) => ({ ...r }));
}

export function sanitizeDisasterLosses(raw: unknown, mapSize = MAP_SIZE): DisasterLossRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: DisasterLossRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<DisasterLossRecord>;
    if (
      typeof r.x !== 'number' ||
      !Number.isInteger(r.x) ||
      r.x < 0 ||
      r.x >= mapSize ||
      typeof r.y !== 'number' ||
      !Number.isInteger(r.y) ||
      r.y < 0 ||
      r.y >= mapSize ||
      typeof r.civId !== 'number' ||
      typeof r.structure !== 'string' ||
      typeof r.tool !== 'string'
    ) {
      continue;
    }
    out.push({
      x: r.x,
      y: r.y,
      civId: r.civId,
      structure: r.structure as StructureType,
      tool: r.tool as ToolId,
      label: typeof r.label === 'string' && r.label.length > 0 ? r.label : r.structure,
      ...(r.roadStyle ? { roadStyle: r.roadStyle } : {}),
      ...(r.bridgeKind ? { bridgeKind: r.bridgeKind } : {}),
      ...(typeof r.buildingRot === 'number' ? { buildingRot: r.buildingRot } : {}),
      ...(r.parkStyle ? { parkStyle: r.parkStyle } : {}),
      ...(r.casinoTheme ? { casinoTheme: r.casinoTheme } : {}),
      ...(r.zone ? { zone: r.zone } : {}),
      ...(typeof r.zoneDensity === 'number' ? { zoneDensity: r.zoneDensity } : {}),
      cause: VALID_CAUSES.has(r.cause as DisasterLossCause) ? (r.cause as DisasterLossCause) : 'disaster',
      lostAtTick: typeof r.lostAtTick === 'number' && Number.isFinite(r.lostAtTick) ? r.lostAtTick : 0,
    });
    if (out.length >= MAX_DISASTER_LOSS_RECORDS) break;
  }
  return out;
}

export function shiftDisasterLosses(
  losses: ReadonlyArray<DisasterLossRecord> | undefined,
  offset: number,
  mapSize = MAP_SIZE
): DisasterLossRecord[] {
  if (!losses || offset === 0) return cloneDisasterLosses(losses);
  return losses
    .map((r) => ({ ...r, x: r.x + offset, y: r.y + offset }))
    .filter((r) => r.x >= 0 && r.x < mapSize && r.y >= 0 && r.y < mapSize);
}

export function cloneReliefDeployments(
  raw: ReadonlyArray<TemporaryReliefDeployment> | undefined
): TemporaryReliefDeployment[] {
  return (raw ?? []).map((r) => ({ ...r }));
}

export function sanitizeReliefDeployments(raw: unknown, mapSize = MAP_SIZE): TemporaryReliefDeployment[] {
  if (!Array.isArray(raw)) return [];
  const out: TemporaryReliefDeployment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<TemporaryReliefDeployment>;
    if (
      typeof r.id !== 'number' ||
      !Number.isFinite(r.id) ||
      typeof r.civId !== 'number' ||
      (r.kind !== 'temp_shelter' && r.kind !== 'field_hospital') ||
      typeof r.x !== 'number' ||
      !Number.isInteger(r.x) ||
      r.x < 0 ||
      r.x >= mapSize ||
      typeof r.y !== 'number' ||
      !Number.isInteger(r.y) ||
      r.y < 0 ||
      r.y >= mapSize
    ) {
      continue;
    }
    const ticksRemaining =
      typeof r.ticksRemaining === 'number' && Number.isFinite(r.ticksRemaining)
        ? Math.max(1, Math.min(RELIEF_DURATION_TICKS * 2, Math.round(r.ticksRemaining)))
        : RELIEF_DURATION_TICKS;
    out.push({
      id: r.id,
      civId: r.civId,
      kind: r.kind,
      x: r.x,
      y: r.y,
      deployedAtTick: typeof r.deployedAtTick === 'number' && Number.isFinite(r.deployedAtTick) ? r.deployedAtTick : 0,
      ticksRemaining,
      upkeepPerTick:
        typeof r.upkeepPerTick === 'number' && Number.isFinite(r.upkeepPerTick)
          ? r.upkeepPerTick
          : RELIEF_CONFIG[r.kind].upkeepPerTick,
    });
  }
  return out;
}

export function shiftReliefDeployments(
  deployments: ReadonlyArray<TemporaryReliefDeployment> | undefined,
  offset: number,
  mapSize = MAP_SIZE
): TemporaryReliefDeployment[] {
  if (!deployments || offset === 0) return cloneReliefDeployments(deployments);
  return deployments
    .map((r) => ({ ...r, x: r.x + offset, y: r.y + offset }))
    .filter((r) => r.x >= 0 && r.x < mapSize && r.y >= 0 && r.y < mapSize);
}
