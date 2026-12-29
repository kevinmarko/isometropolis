import {
  type CardinalDir8,
  type Civilization,
  type Coord,
  type EraId,
  type InterchangeKind,
  MAP_SIZE,
  type RoadStyle,
  type Tile,
  type ToolId,
  type ToolPreviewDetails,
  type TransitLine,
  type TransitMode,
} from '../types.ts';
import type { ToolApplyOutcome } from './engine.ts';
import {
  ERA_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  eraWeight,
  isMegaWonder,
} from './constants.ts';
import { evaluateCitySystems } from './citySystems.ts';
import { cemeteryKeepReason } from './deathcare.ts';
import { TRAM_E, TRAM_N, TRAM_S, TRAM_W } from '../render3d/roads/railGeom.ts';

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function isExactStampBlock(coords: readonly Coord[], spec: { w: number; h: number }): boolean {
  if (coords.length <= 1) return true;
  if (coords.length !== spec.w * spec.h) return false;
  const ox = coords[0].x;
  const oy = coords[0].y;
  let i = 0;
  for (let dy = 0; dy < spec.h; dy++) {
    for (let dx = 0; dx < spec.w; dx++) {
      const c = coords[i++];
      if (!c || c.x !== ox + dx || c.y !== oy + dy) return false;
    }
  }
  return true;
}

export type RoadStampToolId =
  | 'civ_roundabout_grand'
  | 'civ_interchange_diamond'
  | 'civ_interchange_trumpet'
  | 'civ_interchange_stack'
  | 'civ_interchange_ddi'
  | 'civ_avenue_tram_corridor';

const STAMP_SET: ReadonlySet<ToolId> = new Set<ToolId>([
  'civ_roundabout_grand',
  'civ_interchange_diamond',
  'civ_interchange_trumpet',
  'civ_interchange_stack',
  'civ_interchange_ddi',
  'civ_avenue_tram_corridor',
]);

export function isRoadStampTool(tool: ToolId): tool is RoadStampToolId {
  return STAMP_SET.has(tool);
}

export interface RoadStampHost {
  tiles: Tile[][];
  infiniteMana: boolean;
  chosenCivId: number;
  activeDecreeRotation: 0 | 1 | 2 | 3;
  paceYear?: number;
  getChosenCiv(): Civilization;
  nextId(): number;
  spendFaith(amount: number): boolean;
  clearCellForStamp(x: number, y: number): void;
  markTileDirty(x: number, y: number, topology?: boolean, kind?: 'road' | 'rail' | 'full'): void;
  createTransitLine(opts: {
    civId?: number;
    mode: TransitMode;
    from: Coord;
    to: Coord;
    stops?: Coord[];
    name?: string;
  }): TransitLine | null;
  recalculatePopAndCap(): void;
  runAsOneEdit<T>(
    label: string,
    body: () => T,
    keep?: (result: T) => boolean
  ): { result: T; kept: boolean };
  finishWorldTick(): void;
}

export interface RoadStampSpec {
  label: string;
  w: number;
  h: number;
  minEra: EraId;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  faithCost: number;
}

export function getRoadStampDims(tool: RoadStampToolId, rot: 0 | 1 | 2 | 3): { w: number; h: number } {
  switch (tool) {
    case 'civ_roundabout_grand':
      return { w: 3, h: 3 };
    case 'civ_interchange_diamond':
      return { w: 3, h: 3 };
    case 'civ_interchange_trumpet':
      return rot % 2 === 1 ? { w: 3, h: 4 } : { w: 4, h: 3 };
    case 'civ_interchange_stack':
      return { w: 5, h: 5 };
    case 'civ_interchange_ddi':
      return rot % 2 === 1 ? { w: 3, h: 5 } : { w: 5, h: 3 };
    case 'civ_avenue_tram_corridor':
      return rot % 2 === 1 ? { w: 1, h: 6 } : { w: 6, h: 1 };
  }
}

export function getRoadStampSpec(tool: RoadStampToolId, rot: 0 | 1 | 2 | 3): RoadStampSpec {
  const { w, h } = getRoadStampDims(tool, rot);
  const def = TOOL_DEFS[tool];
  switch (tool) {
    case 'civ_roundabout_grand':
      return { label: '3×3 Grand Roundabout', w, h, minEra: 2, woodCost: 8, stoneCost: 24, goldCost: 28, faithCost: def.faithCost };
    case 'civ_interchange_diamond':
      return { label: '3×3 Diamond Interchange', w, h, minEra: 2, woodCost: 12, stoneCost: 34, goldCost: 42, faithCost: def.faithCost };
    case 'civ_interchange_trumpet':
      return { label: `${w}×${h} Trumpet Interchange`, w, h, minEra: 2, woodCost: 14, stoneCost: 38, goldCost: 48, faithCost: def.faithCost };
    case 'civ_interchange_stack':
      return { label: '5×5 4-Level Stack', w, h, minEra: 3, woodCost: 22, stoneCost: 60, goldCost: 75, faithCost: def.faithCost };
    case 'civ_interchange_ddi':
      return { label: `${w}×${h} Diverging Diamond`, w, h, minEra: 3, woodCost: 18, stoneCost: 48, goldCost: 58, faithCost: def.faithCost };
    case 'civ_avenue_tram_corridor':
      return { label: `${w}×${h} Tram Avenue`, w, h, minEra: 2, woodCost: 10, stoneCost: 26, goldCost: 34, faithCost: def.faithCost };
  }
}

export function computeRoadStampCoords(tool: RoadStampToolId, origin: Coord, rot: 0 | 1 | 2 | 3): Coord[] {
  const { w, h } = getRoadStampDims(tool, rot);
  const out: Coord[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const x = origin.x + dx;
      const y = origin.y + dy;
      if (inBounds(x, y)) out.push({ x, y });
    }
  }
  return out;
}

function canOverwriteForStamp(t: Tile | undefined, civId: number): boolean {
  if (!t) return false;
  if (t.terrain === 'water' || t.terrain === 'lava' || t.elevation <= 0 || t.elevation >= 3) return false;
  if (t.ownerCivId !== null && t.ownerCivId !== civId && t.structure !== 'none') return false;
  if (t.historic || t.structure === 'town_hall' || t.structure === 'wonder' || isMegaWonder(t.structure)) return false;
  if (t.elevatedDeck) return false;
  if (t.tunnelTube || t.isTunnel || t.sunkenHighway) return false;
  return true;
}

export interface RoadStampPreview {
  coords: Coord[];
  validCoords: Coord[];
  blockedCoords: Coord[];
  valid: boolean;
  details: ToolPreviewDetails;
  reason?: string;
}

export function previewRoadStamp(
  host: RoadStampHost,
  tool: RoadStampToolId,
  coords: Coord[],
  rot: 0 | 1 | 2 | 3 = host.activeDecreeRotation,
  isDrag?: boolean
): RoadStampPreview {
  const chosen = host.getChosenCiv();
  const spec = getRoadStampSpec(tool, rot);
  const isTramCorridorDrag =
    tool === 'civ_avenue_tram_corridor' &&
    coords.length > 1 &&
    (isDrag === true || (isDrag === undefined && !isExactStampBlock(coords, spec)));
  const effCoords =
    coords.length === 0
      ? []
      : isTramCorridorDrag
        ? coords
        : coords.length === spec.w * spec.h
          ? coords
          : computeRoadStampCoords(tool, coords[0], rot);

  const validCoords: Coord[] = [];
  const blockedCoords: Coord[] = [];
  const firstTile = effCoords.length > 0 ? host.tiles[effCoords[0].y]?.[effCoords[0].x] : undefined;
  const targetElev = firstTile?.elevation ?? 1;

  for (const c of effCoords) {
    const t = host.tiles[c.y]?.[c.x];
    const okElev = isTramCorridorDrag ? Boolean(t && t.elevation >= 1 && t.elevation < 3) : t?.elevation === targetElev;
    if (okElev && canOverwriteForStamp(t, chosen.id) && !cemeteryKeepReason(host.tiles, t)) {
      validCoords.push(c);
    } else {
      blockedCoords.push(c);
    }
  }

  const eraBlocked = !host.infiniteMana && chosen.era < spec.minEra;
  const fullFit = isTramCorridorDrag
    ? validCoords.length > 0
    : effCoords.length === spec.w * spec.h && blockedCoords.length === 0;
  const valid = !eraBlocked && fullFit;

  const mult = isTramCorridorDrag ? Math.max(1, validCoords.length / 6) : 1;
  const woodCost = host.infiniteMana ? 0 : Math.round(spec.woodCost * mult);
  const stoneCost = host.infiniteMana ? 0 : Math.round(spec.stoneCost * mult);
  const goldCost = host.infiniteMana ? 0 : Math.round(spec.goldCost * mult);
  const totalFaith = host.infiniteMana ? 0 : spec.faithCost;

  let reason: string | undefined;
  let label = isTramCorridorDrag ? `${validCoords.length} Tram Avenue` : spec.label;
  if (eraBlocked) {
    reason = `Requires ${ERA_DEFS[spec.minEra].name} (or Infinite Mana).`;
    label = reason;
  } else if (!valid) {
    reason = `Need flat ${spec.w}×${spec.h} buildable land (${effCoords[0]?.x ?? 0}, ${effCoords[0]?.y ?? 0}).`;
    label = `Blocked (${blockedCoords.length})`;
  }

  return {
    coords: effCoords,
    validCoords,
    blockedCoords,
    valid,
    reason,
    details: {
      totalFaith,
      woodCost,
      stoneCost,
      goldCost,
      housingDelta: 0,
      jobsDelta: 0,
      validTiles: valid ? validCoords.length : 0,
      label,
    },
  };
}

function interchangeKindForStamp(tool: RoadStampToolId): InterchangeKind | undefined {
  if (tool === 'civ_interchange_diamond') return 'diamond';
  if (tool === 'civ_interchange_trumpet') return 'trumpet';
  if (tool === 'civ_interchange_stack') return 'stack';
  if (tool === 'civ_interchange_ddi') return 'ddi';
  return undefined;
}

// Base 5×3 Diverging Diamond Interchange directions (col lx=2 is center highway overpass deck running N-S;
// flanking rows braid opposing one-way crossover ramps left across the bridge and back).
const DDI_BASE_DIRS: readonly (readonly CardinalDir8[])[] = [
  [6, 7, 0, 5, 6],
  [2, 1, 0, 5, 6],
  [2, 1, 0, 3, 2],
];

function ddiTileRoadDir(lx: number, ly: number, rot: 0 | 1 | 2 | 3): CardinalDir8 {
  let ux = lx;
  let uy = ly;
  if (rot === 1) {
    ux = ly;
    uy = 2 - lx;
  } else if (rot === 2) {
    ux = 4 - lx;
    uy = 2 - ly;
  } else if (rot === 3) {
    ux = 4 - ly;
    uy = lx;
  }
  const baseDir = DDI_BASE_DIRS[uy]?.[ux] ?? 0;
  return (((baseDir + rot * 2) % 8) as CardinalDir8);
}

export function applyRoadStamp(
  host: RoadStampHost,
  tool: RoadStampToolId,
  coords: Coord[],
  rot: 0 | 1 | 2 | 3 = host.activeDecreeRotation,
  isDrag?: boolean
): ToolApplyOutcome {
  host.finishWorldTick();
  const prev = previewRoadStamp(host, tool, coords, rot, isDrag);
  if (!prev.valid) {
    return {
      appliedCount: 0,
      faithSpent: 0,
      sound: 'click',
      reason: prev.reason ?? 'Cannot place road stamp here.',
    };
  }

  const chosen = host.getChosenCiv();
  if (!host.infiniteMana) {
    if (
      chosen.wood < prev.details.woodCost ||
      chosen.stone < prev.details.stoneCost ||
      chosen.gold < prev.details.goldCost
    ) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: `${chosen.name} needs ${prev.details.woodCost}🪵 ${prev.details.stoneCost}🪨 ${prev.details.goldCost}🪙 for ${prev.details.label}.`,
      };
    }
    if (prev.details.totalFaith > 0 && !host.spendFaith(prev.details.totalFaith)) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: `Need ${prev.details.totalFaith}⚡ Faith.`,
      };
    }
  }

  const { result } = host.runAsOneEdit(
    prev.details.label,
    (): ToolApplyOutcome => {
      if (!host.infiniteMana) {
        chosen.wood -= prev.details.woodCost;
        chosen.stone -= prev.details.stoneCost;
        chosen.gold -= prev.details.goldCost;
      }

      const era = chosen.era;
      const builtYear = typeof host.paceYear === 'number' && Number.isFinite(host.paceYear) ? host.paceYear : 1;

      if (tool === 'civ_roundabout_grand') {
        let ox = MAP_SIZE;
        let oy = MAP_SIZE;
        for (const c of prev.validCoords) {
          if (c.x < ox) ox = c.x;
          if (c.y < oy) oy = c.y;
        }
        for (const c of prev.validCoords) {
          host.clearCellForStamp(c.x, c.y);
          const t = host.tiles[c.y][c.x];
          const isCenter = c.x === ox + 1 && c.y === oy + 1;
          t.ownerCivId = chosen.id;
          t.structure = isCenter ? 'pedestrian_street' : 'roundabout';
          if (isCenter) t.plazaStyle = 'cobble_plaza';
          t.roadStyle = isCenter ? undefined : ('avenue_4lane' satisfies RoadStyle);
          t.zone = 'none';
          t.zoneDensity = 1;
          t.structureEra = era;
          t.level = isCenter ? 1 : 2;
          t.maxHp = STRUCTURE_DEFS[t.structure].maxHp * t.level;
          t.hp = t.maxHp;
          t.buildProgress = 100;
          t.builtYear = builtYear;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          host.markTileDirty(c.x, c.y, true, 'road');
        }
      } else if (tool === 'civ_avenue_tram_corridor') {
        const stopCoords: Coord[] = [];
        const list = prev.validCoords;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          host.clearCellForStamp(c.x, c.y);
          const t = host.tiles[c.y][c.x];
          t.ownerCivId = chosen.id;
          t.structure = 'road';
          t.roadStyle = 'avenue_4lane';
          t.level = 3;
          t.zone = 'none';
          t.zoneDensity = 1;
          t.structureEra = era;
          t.maxHp = STRUCTURE_DEFS.road.maxHp * 3;
          t.hp = t.maxHp;
          t.buildProgress = 100;
          t.builtYear = builtYear;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          t.multiTileOrigin = null;
          t.multiTileSize = null;

          // Center-island tram stops (endpoints on 6x1 stamp; ends + every 5th tile on longer drag corridors)
          const isStop =
            list.length >= 2 &&
            (i === 0 || i === list.length - 1 || (list.length > 6 && i % 5 === 0));
          if (isStop) {
            t.manualStopKind = 'tram';
            t.hasBusStop = true;
            stopCoords.push({ x: c.x, y: c.y });
          }

          // Compute initial cardinal tram mask from adjacent tiles in this corridor
          const prevC = list[i - 1];
          const nextC = list[i + 1];
          let mask = 0;
          for (const nb of [prevC, nextC]) {
            if (!nb) continue;
            if (nb.x === c.x + 1 && nb.y === c.y) mask |= TRAM_E;
            else if (nb.x === c.x - 1 && nb.y === c.y) mask |= TRAM_W;
            else if (nb.y === c.y + 1 && nb.x === c.x) mask |= TRAM_S;
            else if (nb.y === c.y - 1 && nb.x === c.x) mask |= TRAM_N;
          }
          if (mask === 0) mask = rot % 2 === 1 ? TRAM_N | TRAM_S : TRAM_E | TRAM_W;
          t.tramRouteMask = mask;
          const nsOnly = (mask & (TRAM_N | TRAM_S)) !== 0 && (mask & (TRAM_E | TRAM_W)) === 0;
          t.roadDir = nsOnly ? 0 : 2;
          host.markTileDirty(c.x, c.y, true, 'road');
        }
        if (stopCoords.length >= 2) {
          host.createTransitLine({
            civId: chosen.id,
            mode: 'tram',
            from: stopCoords[0],
            to: stopCoords[stopCoords.length - 1],
            stops: stopCoords.slice(1, -1),
          });
        }
      } else {
        // Highway Interchanges: diamond (3x3), trumpet (4x3 / 3x4), stack (5x5)
        let ox = MAP_SIZE;
        let oy = MAP_SIZE;
        for (const c of prev.validCoords) {
          if (c.x < ox) ox = c.x;
          if (c.y < oy) oy = c.y;
        }
        const spec = getRoadStampSpec(tool, rot);
        const interchangeKind = interchangeKindForStamp(tool);
        const interchangeId = oy * MAP_SIZE + ox;
        const originCoord = { x: ox, y: oy };
        const sizeObj = { w: spec.w, h: spec.h };
        const stDef = STRUCTURE_DEFS.highway_interchange;
        const roadDir = ((rot * 2) % 8) as CardinalDir8;

        for (const c of prev.validCoords) {
          host.clearCellForStamp(c.x, c.y);
          const cell = host.tiles[c.y][c.x];
          if (cell.terrain === 'forest') cell.terrain = 'grass';
          cell.ownerCivId = chosen.id;
          cell.structure = 'highway_interchange';
          cell.breached = false;
          cell.blockaded = false;
          cell.zone = 'none';
          cell.zoneDensity = 1;
          cell.structureEra = era;
          cell.level = 2;
          cell.maxHp = Math.round(stDef.maxHp * (1 + (eraWeight(era) - 1) * 0.35));
          cell.hp = cell.maxHp;
          cell.buildProgress = 100;
          cell.builtYear = builtYear;
          cell.blightLevel = 0;
          const tileDir = interchangeKind === 'ddi' ? ddiTileRoadDir(c.x - ox, c.y - oy, rot) : roadDir;
          cell.roadDir = tileDir;
          cell.elevatedDeck = {
            kind: 'highway',
            interchangeId,
            interchangeKind,
            roadDir: interchangeKind === 'ddi' ? roadDir : tileDir,
          };
          cell.resourceNode = 'none';
          cell.resourceAmount = 0;
          cell.multiTileOrigin = { ...originCoord };
          cell.multiTileSize = { ...sizeObj };
          host.markTileDirty(c.x, c.y, true, 'road');
        }
      }

      evaluateCitySystems(host as unknown as Parameters<typeof evaluateCitySystems>[0]);
      host.recalculatePopAndCap();
      return {
        appliedCount: prev.validCoords.length,
        faithSpent: prev.details.totalFaith,
        sound: 'place',
      };
    },
    (res) => res.appliedCount > 0
  );

  return result;
}
