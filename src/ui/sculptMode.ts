/**
 * Year 0 Pre-Game Sculpt Mode:
 * - Pure deterministic terrain & resource-deposit brushes (testable without DOM).
 * - Snapshot & reset of terrain prior to Year 1 founding.
 * - Floating Pre-Game Sculpt Toolbar controller (`#sculpt-mode-bar`).
 */
import { FISH_TILE_FULL, clearFishNode } from '../sim/fishing.ts';
import {
  encodeMapSeedCode,
  extractMapSeedConfig,
  type MapSeedConfig,
} from '../sim/seedCodes.ts';
import {
  MAP_SIZE,
  type Coord,
  type ElevationLevel,
  type MapPreset,
  type ResourceNode,
  type TerrainType,
  type Tile,
  type WorldClimate,
} from '../types.ts';

export type SculptBrushId =
  | 'raise_land'
  | 'lower_water'
  | 'carve_river'
  | 'raise_mountain'
  | 'flatten_plains'
  | 'smooth_terrain'
  | 'paint_forest'
  | 'paint_stone'
  | 'paint_coal'
  | 'paint_oil'
  | 'paint_fish'
  | 'erase_deposit';

export interface SculptBrushDef {
  id: SculptBrushId;
  group: 'terrain' | 'deposit';
  icon: string;
  label: string;
  shortLabel: string;
  hint: string;
}

export const MIN_SCULPT_BRUSH_SIZE = 1;
export const MAX_SCULPT_BRUSH_SIZE = 5;

export const SCULPT_BRUSH_DEFS: Readonly<Record<SculptBrushId, SculptBrushDef>> = {
  raise_land: {
    id: 'raise_land',
    group: 'terrain',
    icon: '🏝️',
    label: 'Raise Land / Coastline',
    shortLabel: 'Raise Land',
    hint: 'Lift sea tiles into sandy coastline or raise land elevation by one step.',
  },
  lower_water: {
    id: 'lower_water',
    group: 'terrain',
    icon: '🌊',
    label: 'Lower to Water / Sea',
    shortLabel: 'Lower Sea',
    hint: 'Step hills and plains down to shallow water, or deepen shallow bays.',
  },
  carve_river: {
    id: 'carve_river',
    group: 'terrain',
    icon: '🏞️',
    label: 'Carve River Channel',
    shortLabel: 'Carve River',
    hint: 'Cut a fresh water channel across land and add waterfalls along cliffs.',
  },
  raise_mountain: {
    id: 'raise_mountain',
    group: 'terrain',
    icon: '⛰️',
    label: 'Raise Mountain Ridge',
    shortLabel: 'Mountain',
    hint: 'Sculpt alpine ridges and snow-capped peaks (elevation 3–4).',
  },
  flatten_plains: {
    id: 'flatten_plains',
    group: 'terrain',
    icon: '🌾',
    label: 'Flatten Plains',
    shortLabel: 'Flatten',
    hint: 'Grade hills, cliffs, or shoals into flat buildable grassland (elevation 1).',
  },
  smooth_terrain: {
    id: 'smooth_terrain',
    group: 'terrain',
    icon: '〰️',
    label: 'Smooth Terrain',
    shortLabel: 'Smooth',
    hint: 'Gently blend elevation steps with neighboring tiles.',
  },
  paint_forest: {
    id: 'paint_forest',
    group: 'deposit',
    icon: '🌲',
    label: 'Paint Forest / Woodland',
    shortLabel: 'Forest',
    hint: 'Plant dense woodland & timber groves on buildable land (elevation 1–2).',
  },
  paint_stone: {
    id: 'paint_stone',
    group: 'deposit',
    icon: '🪨',
    label: 'Paint Stone Deposit',
    shortLabel: 'Stone',
    hint: 'Place mineable stone quarry deposits on dry land.',
  },
  paint_coal: {
    id: 'paint_coal',
    group: 'deposit',
    icon: '⚫',
    label: 'Paint Coal Seam',
    shortLabel: 'Coal',
    hint: 'Paint rich coal seams on land tiles (land-only).',
  },
  paint_oil: {
    id: 'paint_oil',
    group: 'deposit',
    icon: '🛢️',
    label: 'Paint Oil Field',
    shortLabel: 'Oil',
    hint: 'Paint crude oil fields on land tiles (land-only).',
  },
  paint_fish: {
    id: 'paint_fish',
    group: 'deposit',
    icon: '🐟',
    label: 'Paint Fish Shoal',
    shortLabel: 'Fish',
    hint: 'Seed vibrant fishing shoals on coastal water tiles (water-only).',
  },
  erase_deposit: {
    id: 'erase_deposit',
    group: 'deposit',
    icon: '🧹',
    label: 'Erase Deposit',
    shortLabel: 'Erase',
    hint: 'Clear resource deposits and woodland back to bare ground or open water.',
  },
};

export const SCULPT_BRUSH_ORDER: readonly SculptBrushId[] = [
  'raise_land',
  'lower_water',
  'carve_river',
  'raise_mountain',
  'flatten_plains',
  'smooth_terrain',
  'paint_forest',
  'paint_stone',
  'paint_coal',
  'paint_oil',
  'paint_fish',
  'erase_deposit',
];

export interface SculptTargetWorld {
  tiles: Tile[][];
  markTileDirty?: (x: number, y: number, topology?: boolean) => void;
  markAllRenderDirty?: () => void;
}

export interface SculptBrushResult {
  brush: SculptBrushId;
  changedTiles: number;
  skippedOccupied: number;
  skippedIncompatible: number;
  touchedCoords: Coord[];
}

export interface TerrainTileSnapshot {
  terrain: TerrainType;
  elevation: ElevationLevel;
  moisture: number;
  fertility: number;
  resourceNode: ResourceNode;
  resourceAmount: number;
  hasWaterfall: boolean | undefined;
}

export function clampSculptBrushSize(size: number): number {
  if (!Number.isFinite(size)) return MIN_SCULPT_BRUSH_SIZE;
  return Math.max(MIN_SCULPT_BRUSH_SIZE, Math.min(MAX_SCULPT_BRUSH_SIZE, Math.round(size)));
}

/**
 * Returns the circular tile footprint for a Pre-Game Sculpt brush centered at `center`.
 * Size 1 = single tile; sizes 2..5 = organic circular brushes with radii 1..4.
 */
export function getSculptFootprint(center: Coord, brushSize = 1, mapSize = MAP_SIZE): Coord[] {
  const size = clampSculptBrushSize(brushSize);
  const cx = Math.floor(center.x);
  const cy = Math.floor(center.y);
  const out: Coord[] = [];

  if (size === 1) {
    if (cx >= 0 && cy >= 0 && cx < mapSize && cy < mapSize) {
      out.push({ x: cx, y: cy });
    }
    return out;
  }

  const radius = size - 1;
  const maxDistSq = radius * radius + 0.5;
  for (let dy = -radius; dy <= radius; dy++) {
    const ty = cy + dy;
    if (ty < 0 || ty >= mapSize) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = cx + dx;
      if (tx < 0 || tx >= mapSize) continue;
      if (dx * dx + dy * dy <= maxDistSq) {
        out.push({ x: tx, y: ty });
      }
    }
  }
  return out;
}

function isWaterTile(t: Tile): boolean {
  return t.elevation === 0 || t.terrain === 'water' || t.terrain === 'deep_water';
}

function isDryLandTile(t: Tile): boolean {
  return t.elevation >= 1 && t.terrain !== 'water' && t.terrain !== 'deep_water' && t.terrain !== 'lava';
}

const CARDINAL_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Clears orphaned `hasWaterfall = true` flags on neighbors of tiles that were lifted from water
 * back to land when those neighbors no longer border any cardinal water tile (`elevation === 0`).
 */
function clearOrphanedNeighborWaterfalls(world: SculptTargetWorld, filledWaterCoords: ReadonlyArray<Coord>): void {
  const checked = new Set<number>();
  const cols = world.tiles[0]?.length ?? 0;
  for (const fc of filledWaterCoords) {
    for (const [dx, dy] of CARDINAL_OFFSETS) {
      const nx = fc.x + dx;
      const ny = fc.y + dy;
      const nt = world.tiles[ny]?.[nx];
      if (!nt || !nt.hasWaterfall) continue;
      const key = ny * cols + nx;
      if (checked.has(key)) continue;
      checked.add(key);

      let stillBordersWater = false;
      for (const [wdx, wdy] of CARDINAL_OFFSETS) {
        const wt = world.tiles[ny + wdy]?.[nx + wdx];
        if (wt && wt.elevation === 0) {
          stillBordersWater = true;
          break;
        }
      }
      if (!stillBordersWater) {
        nt.hasWaterfall = undefined;
        world.markTileDirty?.(nx, ny, true);
      }
    }
  }
}

/**
 * Applies a Year 0 Pre-Game Sculpt brush cleanly and deterministically with zero resource/Faith cost.
 * Safe for headless unit tests (no DOM access).
 */
export function applySculptBrush(
  world: SculptTargetWorld,
  brush: SculptBrushId,
  center: Coord,
  brushSize = 1
): SculptBrushResult {
  const rows = world.tiles.length;
  const cols = rows > 0 ? world.tiles[0].length : 0;
  const footprint = getSculptFootprint(center, brushSize, Math.min(rows, cols));

  let changedTiles = 0;
  let skippedOccupied = 0;
  let skippedIncompatible = 0;
  const touchedCoords: Coord[] = [];

  // Snapshot elevations prior to smoothing so neighbor averages are symmetric & deterministic.
  let smoothSnap: Map<number, ElevationLevel> | null = null;
  if (brush === 'smooth_terrain') {
    smoothSnap = new Map<number, ElevationLevel>();
    for (const c of footprint) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = c.x + dx;
          const ny = c.y + dy;
          if (ny >= 0 && ny < rows && nx >= 0 && nx < cols) {
            smoothSnap.set(ny * cols + nx, world.tiles[ny][nx].elevation);
          }
        }
      }
    }
  }

  const carvedRivers: Coord[] = [];
  const filledWaterCoords: Coord[] = [];

  for (const c of footprint) {
    const t = world.tiles[c.y]?.[c.x];
    if (!t) continue;

    if (t.structure !== 'none') {
      skippedOccupied++;
      continue;
    }

    const prevElevation = t.elevation;
    let tileChanged = false;

    switch (brush) {
      case 'raise_land': {
        if (t.elevation === 0) {
          t.elevation = 1;
          t.terrain = 'sand';
          t.moisture = 55;
          t.fertility = 45;
          t.hasWaterfall = undefined;
          clearFishNode(t);
          tileChanged = true;
        } else if (t.elevation < 4) {
          t.elevation = (t.elevation + 1) as ElevationLevel;
          t.hasWaterfall = undefined;
          if (t.elevation === 2) {
            t.terrain = 'hill';
          } else {
            t.terrain = 'mountain';
            if (t.resourceNode === 'timber' || t.resourceNode === 'berries' || t.resourceNode === 'oil') {
              t.resourceNode = 'none';
              t.resourceAmount = 0;
            }
          }
          clearFishNode(t);
          tileChanged = true;
        }
        break;
      }

      case 'lower_water': {
        if (t.elevation > 0) {
          t.elevation = (t.elevation - 1) as ElevationLevel;
          if (t.elevation === 0) {
            t.terrain = 'water';
            t.moisture = 100;
            t.fertility = 0;
            t.lavaAge = 0;
            t.onFire = 0;
            t.plagueTimer = 0;
            t.hasWaterfall = undefined;
            t.resourceNode = 'none';
            t.resourceAmount = 0;
          } else if (t.elevation === 1) {
            t.terrain = 'grass';
            t.hasWaterfall = undefined;
          } else if (t.elevation === 2) {
            t.terrain = 'hill';
          } else {
            t.terrain = 'mountain';
          }
          tileChanged = true;
        } else if (t.terrain === 'water') {
          t.terrain = 'deep_water';
          clearFishNode(t);
          tileChanged = true;
        }
        break;
      }

      case 'carve_river': {
        if (t.elevation > 0 || t.terrain !== 'water') {
          t.elevation = 0;
          t.terrain = 'water';
          t.moisture = 100;
          t.fertility = 0;
          t.lavaAge = 0;
          t.onFire = 0;
          t.plagueTimer = 0;
          t.hasWaterfall = undefined;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          carvedRivers.push(c);
          tileChanged = true;
        }
        break;
      }

      case 'raise_mountain': {
        const targetElev: ElevationLevel = t.elevation < 3 ? 3 : 4;
        if (t.elevation !== targetElev || t.terrain !== 'mountain') {
          t.elevation = targetElev;
          t.terrain = 'mountain';
          t.hasWaterfall = undefined;
          t.lavaAge = 0;
          t.onFire = 0;
          if (
            t.resourceNode === 'fish' ||
            t.resourceNode === 'timber' ||
            t.resourceNode === 'berries' ||
            t.resourceNode === 'oil'
          ) {
            t.resourceNode = 'none';
            t.resourceAmount = 0;
          }
          tileChanged = true;
        }
        break;
      }

      case 'flatten_plains': {
        if (
          t.elevation !== 1 ||
          t.terrain !== 'grass' ||
          t.hasWaterfall !== undefined ||
          t.resourceNode === 'fish' ||
          t.resourceNode === 'timber'
        ) {
          t.elevation = 1;
          t.terrain = 'grass';
          t.moisture = Math.max(55, t.moisture);
          t.fertility = Math.max(60, t.fertility);
          t.lavaAge = 0;
          t.onFire = 0;
          t.hasWaterfall = undefined;
          clearFishNode(t);
          if (t.resourceNode === 'timber') {
            t.resourceNode = 'none';
            t.resourceAmount = 0;
          }
          tileChanged = true;
        }
        break;
      }

      case 'smooth_terrain': {
        if (t.terrain === 'lava') {
          skippedIncompatible++;
          break;
        }
        const baseElev = smoothSnap?.get(c.y * cols + c.x) ?? t.elevation;
        let sum = baseElev;
        let cnt = 1;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = c.x + dx;
          const ny = c.y + dy;
          if (ny < 0 || ny >= rows || nx < 0 || nx >= cols) continue;
          sum += smoothSnap?.get(ny * cols + nx) ?? world.tiles[ny][nx].elevation;
          cnt++;
        }
        const avg = Math.max(0, Math.min(4, Math.round(sum / cnt))) as ElevationLevel;
        if (avg !== t.elevation) {
          t.elevation = avg;
          if (avg === 0) {
            t.terrain = 'water';
            t.moisture = 100;
            t.fertility = 0;
            t.onFire = 0;
            t.plagueTimer = 0;
            t.hasWaterfall = undefined;
            t.resourceNode = 'none';
            t.resourceAmount = 0;
          } else {
            clearFishNode(t);
            if (avg === 1) {
              if (
                t.terrain === 'water' ||
                t.terrain === 'deep_water' ||
                t.terrain === 'hill' ||
                t.terrain === 'mountain'
              ) {
                t.terrain = 'grass';
              }
              t.hasWaterfall = undefined;
            } else if (avg === 2) {
              t.terrain = 'hill';
            } else {
              t.terrain = 'mountain';
              if (t.resourceNode === 'timber' || t.resourceNode === 'berries' || t.resourceNode === 'oil') {
                t.resourceNode = 'none';
                t.resourceAmount = 0;
              }
            }
          }
          tileChanged = true;
        }
        break;
      }

      case 'paint_forest': {
        if (!isDryLandTile(t) || t.elevation > 2) {
          skippedIncompatible++;
          break;
        }
        if (t.terrain !== 'forest' || t.resourceNode !== 'timber' || t.resourceAmount < 95) {
          t.terrain = 'forest';
          t.resourceNode = 'timber';
          t.resourceAmount = 95;
          t.fertility = Math.max(t.fertility, 72);
          t.moisture = Math.max(t.moisture, 68);
          t.onFire = 0;
          tileChanged = true;
        }
        break;
      }

      case 'paint_stone': {
        if (!isDryLandTile(t)) {
          skippedIncompatible++;
          break;
        }
        if (t.resourceNode !== 'stone' || t.resourceAmount < 140) {
          if (t.terrain === 'forest') t.terrain = t.elevation >= 2 ? 'hill' : 'grass';
          t.resourceNode = 'stone';
          t.resourceAmount = 140;
          tileChanged = true;
        }
        break;
      }

      case 'paint_coal': {
        if (!isDryLandTile(t)) {
          skippedIncompatible++;
          break;
        }
        if (t.resourceNode !== 'coal' || t.resourceAmount < 180) {
          if (t.terrain === 'forest') t.terrain = t.elevation >= 2 ? 'hill' : 'grass';
          t.resourceNode = 'coal';
          t.resourceAmount = 180;
          tileChanged = true;
        }
        break;
      }

      case 'paint_oil': {
        if (!isDryLandTile(t)) {
          skippedIncompatible++;
          break;
        }
        if (t.resourceNode !== 'oil' || t.resourceAmount < 220) {
          if (t.terrain === 'forest') t.terrain = 'grass';
          t.resourceNode = 'oil';
          t.resourceAmount = 220;
          tileChanged = true;
        }
        break;
      }

      case 'paint_fish': {
        if (!isWaterTile(t)) {
          skippedIncompatible++;
          break;
        }
        // `isFishShoal` requires shallow water at elevation 0; shallowing deep water keeps painted shoals live & save-safe.
        if (t.terrain !== 'water' || t.resourceNode !== 'fish' || t.resourceAmount < FISH_TILE_FULL) {
          t.elevation = 0;
          t.terrain = 'water';
          t.moisture = 100;
          t.resourceNode = 'fish';
          t.resourceAmount = FISH_TILE_FULL;
          tileChanged = true;
        }
        break;
      }

      case 'erase_deposit': {
        if (t.resourceNode !== 'none' || t.resourceAmount !== 0 || t.terrain === 'forest') {
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          if (t.terrain === 'forest') {
            t.terrain = t.elevation >= 2 ? 'hill' : 'grass';
          }
          tileChanged = true;
        }
        break;
      }
    }

    if (tileChanged) {
      if (prevElevation === 0 && t.elevation >= 1) {
        filledWaterCoords.push(c);
      }
      changedTiles++;
      touchedCoords.push({ x: c.x, y: c.y });
      world.markTileDirty?.(c.x, c.y, true);
    }
  }

  // Add waterfall markers on adjacent highland cliffs beside newly carved river tiles.
  if (carvedRivers.length > 0) {
    for (const rc of carvedRivers) {
      for (const [dx, dy] of CARDINAL_OFFSETS) {
        const nx = rc.x + dx;
        const ny = rc.y + dy;
        const nt = world.tiles[ny]?.[nx];
        if (nt && nt.elevation >= 2 && !nt.hasWaterfall) {
          nt.hasWaterfall = true;
          world.markTileDirty?.(nx, ny, true);
        }
      }
    }
  }

  // Clear orphaned waterfall flags when previously carved water tiles are raised/filled back to land.
  if (filledWaterCoords.length > 0) {
    clearOrphanedNeighborWaterfalls(world, filledWaterCoords);
  }

  return {
    brush,
    changedTiles,
    skippedOccupied,
    skippedIncompatible,
    touchedCoords,
  };
}

/** Captures a flat terrain/deposit snapshot of all tiles for Reset Terrain in Year 0 Sculpt Mode. */
export function captureTerrainSnapshot(tiles: Tile[][]): TerrainTileSnapshot[] {
  const out: TerrainTileSnapshot[] = [];
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      out.push({
        terrain: t.terrain,
        elevation: t.elevation,
        moisture: t.moisture,
        fertility: t.fertility,
        resourceNode: t.resourceNode,
        resourceAmount: t.resourceAmount,
        hasWaterfall: t.hasWaterfall,
      });
    }
  }
  return out;
}

/** Restores a terrain/deposit snapshot and marks the world dirty for full 3D mesh refresh. */
export function restoreTerrainSnapshot(
  world: SculptTargetWorld,
  snapshot: ReadonlyArray<TerrainTileSnapshot>
): number {
  let restored = 0;
  let idx = 0;
  for (let y = 0; y < world.tiles.length; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < row.length; x++) {
      const snap = snapshot[idx++];
      if (!snap) continue;
      const t = row[x];
      if (
        t.terrain !== snap.terrain ||
        t.elevation !== snap.elevation ||
        t.moisture !== snap.moisture ||
        t.fertility !== snap.fertility ||
        t.resourceNode !== snap.resourceNode ||
        t.resourceAmount !== snap.resourceAmount ||
        t.hasWaterfall !== snap.hasWaterfall
      ) {
        t.terrain = snap.terrain;
        t.elevation = snap.elevation;
        t.moisture = snap.moisture;
        t.fertility = snap.fertility;
        t.resourceNode = snap.resourceNode;
        t.resourceAmount = snap.resourceAmount;
        t.hasWaterfall = snap.hasWaterfall;
        restored++;
      }
    }
  }
  if (restored > 0) {
    world.markAllRenderDirty?.();
  }
  return restored;
}

/** Copies text to clipboard with an execCommand textarea fallback for non-secure or headless contexts. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }
  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export interface SculptWorldLike extends SculptTargetWorld {
  infiniteMana: boolean;
  mapPreset: MapPreset;
  worldSeed: number;
  climate: WorldClimate;
  civs: ReadonlyArray<unknown>;
}

export interface SculptModeControllerDeps {
  getState: () => SculptWorldLike;
  getSimSpeed: () => 0 | 1 | 2 | 4;
  setSimSpeed: (speed: 0 | 1 | 2 | 4) => void;
  syncInfiniteManaSwitch: (infiniteMana: boolean) => void;
  onEnterUiCleanup?: () => void;
  onTerrainMutated?: (result: SculptBrushResult) => void;
  onTerrainReset?: (restoredCount: number) => void;
  onModeChanged?: (active: boolean, startedYear1: boolean) => void;
  onAnnounce?: (msg: string, important?: boolean) => void;
  onSound?: (kind: 'click' | 'place' | 'blessing' | 'alert') => void;
}

/**
 * Interactive floating toolbar controller for Year 0 Pre-Game Sculpt Mode (`#sculpt-mode-bar`).
 */
export class SculptModeController {
  private bar: HTMLElement | null;
  private active = false;
  private brush: SculptBrushId = 'raise_land';
  private brushSize = 2;
  private prevInfiniteMana = false;
  private prevSimSpeed: 0 | 1 | 2 | 4 = 1;
  private snapshot: TerrainTileSnapshot[] | null = null;
  private seedConfig: MapSeedConfig | null = null;
  private copyFlashTimer: ReturnType<typeof setTimeout> | null = null;
  private strokeDragging = false;
  private lastStrokeTileKey = '';

  constructor(private deps: SculptModeControllerDeps) {
    this.bar = typeof document !== 'undefined' ? document.getElementById('sculpt-mode-bar') : null;
    this.bindDom();
  }

  public isActive(): boolean {
    return this.active;
  }

  public isStrokeDragging(): boolean {
    return this.strokeDragging;
  }

  public getSavedInfiniteMana(): boolean {
    return this.prevInfiniteMana;
  }

  public getBrush(): SculptBrushId {
    return this.brush;
  }

  public getBrushDef(): SculptBrushDef {
    return SCULPT_BRUSH_DEFS[this.brush];
  }

  public getBrushSize(): number {
    return this.brushSize;
  }

  public getShareCode(): string {
    const cfg = this.seedConfig ?? extractMapSeedConfig(this.deps.getState());
    return encodeMapSeedCode(cfg);
  }

  public setSeedConfig(config: MapSeedConfig | null): void {
    this.seedConfig = config ? { ...config } : null;
    this.refreshShareCodeDisplay();
  }

  public setBrush(brush: SculptBrushId): void {
    if (!(brush in SCULPT_BRUSH_DEFS)) return;
    this.brush = brush;
    this.syncToolbarUi();
    this.deps.onSound?.('click');
  }

  public setBrushSize(size: number): void {
    this.brushSize = clampSculptBrushSize(size);
    this.syncToolbarUi();
  }

  public enter(opts?: { seedConfig?: MapSeedConfig }): { active: boolean; shareCode: string } {
    const state = this.deps.getState();
    if (opts?.seedConfig) {
      this.seedConfig = { ...opts.seedConfig };
    } else if (!this.seedConfig) {
      this.seedConfig = extractMapSeedConfig(state);
    }

    if (!this.active) {
      this.prevInfiniteMana = state.infiniteMana;
      this.prevSimSpeed = this.deps.getSimSpeed();
      this.snapshot = captureTerrainSnapshot(state.tiles);
      this.active = true;
      state.infiniteMana = true;
      this.deps.syncInfiniteManaSwitch(true);
      this.deps.onEnterUiCleanup?.();
    }

    // Keep simulation paused during Year 0 sculpting
    this.deps.setSimSpeed(0);

    if (typeof document !== 'undefined') {
      document.body.classList.add('sculpt-mode-active');
    }
    if (this.bar) this.bar.hidden = false;
    this.syncToolbarUi();
    this.refreshShareCodeDisplay();
    this.deps.onModeChanged?.(true, false);
    this.deps.onAnnounce?.(
      'Year 0 Pre-Game Sculpt Mode active — shape coastlines, mountains & deposits for free, then Found City & Start Year 1.',
      true
    );
    this.deps.onSound?.('blessing');
    return { active: this.active, shareCode: this.getShareCode() };
  }

  public exit(opts?: { startYear1?: boolean; silent?: boolean }): { active: boolean; simSpeed: 0 | 1 | 2 | 4 } {
    const startYear1 = opts?.startYear1 !== false;
    if (!this.active) {
      return { active: false, simSpeed: this.deps.getSimSpeed() };
    }
    const state = this.deps.getState();
    this.endStroke();
    this.active = false;
    state.infiniteMana = this.prevInfiniteMana;
    this.deps.syncInfiniteManaSwitch(this.prevInfiniteMana);
    this.snapshot = null;

    if (typeof document !== 'undefined') {
      document.body.classList.remove('sculpt-mode-active');
    }
    if (this.bar) this.bar.hidden = true;

    state.markAllRenderDirty?.();

    if (startYear1) {
      this.deps.setSimSpeed(1);
    } else {
      this.deps.setSimSpeed(this.prevSimSpeed);
    }

    this.deps.onModeChanged?.(false, startYear1);
    if (!opts?.silent) {
      this.deps.onAnnounce?.(
        startYear1
          ? 'City founded! Year 1 begins on your custom-sculpted map.'
          : 'Exited Pre-Game Sculpt Mode.',
        true
      );
      this.deps.onSound?.(startYear1 ? 'blessing' : 'click');
    }
    return { active: false, simSpeed: this.deps.getSimSpeed() };
  }

  /**
   * Called BEFORE flushing/swapping out the active WorldState (load save, showcase, new map, pagehide).
   * Restores the outgoing world's original `infiniteMana` and simulation speed so temporary Year 0
   * free-sculpt state never leaks into saved slots or subsequent worlds.
   */
  public forceAbortForWorldSwap(): void {
    const wasActive = this.active;
    this.endStroke();
    this.active = false;
    this.snapshot = null;
    this.seedConfig = null;
    if (wasActive) {
      const state = this.deps.getState();
      state.infiniteMana = this.prevInfiniteMana;
      this.deps.syncInfiniteManaSwitch(this.prevInfiniteMana);
      this.deps.setSimSpeed(this.prevSimSpeed);
    }
    if (typeof document !== 'undefined') {
      document.body.classList.remove('sculpt-mode-active');
    }
    if (this.bar) this.bar.hidden = true;
  }

  public beginStroke(coord: Coord): SculptBrushResult | null {
    if (!this.active) return null;
    this.strokeDragging = true;
    this.lastStrokeTileKey = `${coord.x},${coord.y}`;
    return this.applyAt(coord);
  }

  public continueStroke(coord: Coord): SculptBrushResult | null {
    if (!this.active || !this.strokeDragging) return null;
    const key = `${coord.x},${coord.y}`;
    if (key === this.lastStrokeTileKey) return null;
    this.lastStrokeTileKey = key;
    return this.applyAt(coord);
  }

  public endStroke(): void {
    this.strokeDragging = false;
    this.lastStrokeTileKey = '';
  }

  public applyAt(coord: Coord): SculptBrushResult {
    const state = this.deps.getState();
    const res = applySculptBrush(state, this.brush, coord, this.brushSize);
    if (res.changedTiles > 0) {
      this.deps.onTerrainMutated?.(res);
      this.deps.onSound?.('place');
    } else if (res.skippedIncompatible > 0) {
      const def = SCULPT_BRUSH_DEFS[this.brush];
      const hint =
        this.brush === 'paint_fish'
          ? 'Fish shoals can only be painted on water tiles.'
          : `${def.shortLabel} can only be painted on dry land tiles.`;
      this.deps.onAnnounce?.(hint, false);
    }
    return res;
  }

  public resetTerrain(): number {
    if (!this.active || !this.snapshot) return 0;
    const state = this.deps.getState();
    const restored = restoreTerrainSnapshot(state, this.snapshot);
    this.deps.onTerrainReset?.(restored);
    this.deps.onAnnounce?.(
      restored > 0 ? `Reset ${restored.toLocaleString()} sculpted tiles back to generated map.` : 'Terrain is already unchanged.',
      true
    );
    this.deps.onSound?.('click');
    return restored;
  }

  public refreshShareCodeDisplay(): void {
    if (!this.bar) return;
    const code = this.getShareCode();
    const codeEl = this.bar.querySelector<HTMLElement>('#sculpt-share-code-text');
    if (codeEl) codeEl.textContent = code;
    const btn = this.bar.querySelector<HTMLButtonElement>('#sculpt-share-code-btn');
    if (btn) btn.title = `Copy map share code ${code}`;
  }

  private syncToolbarUi(): void {
    if (!this.bar) return;
    this.bar.querySelectorAll<HTMLButtonElement>('[data-sculpt-brush]').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.sculptBrush === this.brush ? 'true' : 'false');
    });
    const slider = this.bar.querySelector<HTMLInputElement>('#sculpt-brush-size');
    if (slider) slider.value = String(this.brushSize);
    const out = this.bar.querySelector<HTMLOutputElement>('#sculpt-brush-size-out');
    if (out) out.value = `${this.brushSize}`;
    const hintEl = this.bar.querySelector<HTMLElement>('#sculpt-brush-hint');
    if (hintEl) hintEl.textContent = SCULPT_BRUSH_DEFS[this.brush].hint;
  }

  private bindDom(): void {
    if (!this.bar) return;

    this.bar.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const brushBtn = target.closest<HTMLButtonElement>('[data-sculpt-brush]');
      if (brushBtn?.dataset.sculptBrush) {
        this.setBrush(brushBtn.dataset.sculptBrush as SculptBrushId);
        if (e.detail > 0) brushBtn.blur();
        return;
      }

      if (target.closest('#sculpt-share-code-btn')) {
        const btn = this.bar?.querySelector<HTMLButtonElement>('#sculpt-share-code-btn');
        const code = this.getShareCode();
        void copyTextToClipboard(code).then((ok) => {
          const textEl = this.bar?.querySelector<HTMLElement>('#sculpt-share-code-text');
          if (textEl) {
            textEl.textContent = ok ? '✓ Copied!' : code;
            if (this.copyFlashTimer !== null) clearTimeout(this.copyFlashTimer);
            this.copyFlashTimer = setTimeout(() => {
              this.copyFlashTimer = null;
              this.refreshShareCodeDisplay();
            }, 1600);
          }
          this.deps.onAnnounce?.(ok ? `Copied map share code: ${code}` : `Share code: ${code}`);
          this.deps.onSound?.('click');
        });
        if (e.detail > 0) btn?.blur();
        return;
      }

      if (target.closest('#btn-sculpt-reset')) {
        const btn = this.bar?.querySelector<HTMLButtonElement>('#btn-sculpt-reset');
        this.resetTerrain();
        if (e.detail > 0) btn?.blur();
        return;
      }

      if (target.closest('#btn-sculpt-commit')) {
        const btn = this.bar?.querySelector<HTMLButtonElement>('#btn-sculpt-commit');
        this.exit({ startYear1: true });
        if (e.detail > 0) btn?.blur();
      }
    });

    const sizeSlider = this.bar.querySelector<HTMLInputElement>('#sculpt-brush-size');
    sizeSlider?.addEventListener('input', () => {
      this.setBrushSize(Number(sizeSlider.value));
    });
  }
}
