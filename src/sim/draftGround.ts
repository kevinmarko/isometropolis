/**
 * The ground as the pieces of a Master Plan would leave it, one after another, so that a piece lying on an earlier
 * one is checked and priced against what will really be there when Commit reaches it. A stand-in world shares
 * everything with the real one except the tiles the plan changes, which are copies: the game's own previews answer
 * for it, and the real city is never touched.
 */
import {
  MAP_SIZE,
  type CardinalDir8,
  type Coord,
  type RoadStyle,
  type StructureType,
  type Tile,
  type ZoneDensity,
  type ZoneCategory,
} from '../types.ts';
import { getEffectiveRoadStyle, isWaterPipeEra, MAX_UPGRADE_LEVEL, ROAD_STYLE_DEFS } from './constants.ts';
import type { WorldState } from './engine.ts';

export const tileIndex = (c: Coord): number => c.y * MAP_SIZE + c.x;

export class PlannedGround {
  private readonly world: WorldState;
  private view: WorldState | null = null;
  private readonly changed = new Set<number>();
  private readonly copiedRows = new Set<number>();

  constructor(world: WorldState) {
    this.world = world;
  }

  /** The world to check a piece on: the real one unless an earlier piece changes one of these tiles. */
  worldFor(tiles: Iterable<number>): WorldState {
    if (!this.view) return this.world;
    for (const k of tiles) if (this.changed.has(k)) return this.view;
    return this.world;
  }

  /** The tile to write what a piece leaves on `c`: a copy of the real one. */
  private tile(c: Coord): Tile | undefined {
    if (!this.world.tiles[c.y]?.[c.x]) return undefined;
    if (!this.view) {
      this.view = Object.create(this.world) as WorldState;
      this.view.tiles = this.world.tiles.slice();
    }
    const rows = this.view.tiles;
    if (!this.copiedRows.has(c.y)) {
      rows[c.y] = rows[c.y].slice();
      this.copiedRows.add(c.y);
    }
    const k = tileIndex(c);
    if (!this.changed.has(k)) {
      rows[c.y][c.x] = { ...rows[c.y][c.x] };
      this.changed.add(k);
    }
    return rows[c.y][c.x];
  }

  /**
   * A road of `style`. Without a `level` it is a drawn one: a new road, or one step wider than the same road there.
   * `dir` is the way it runs, which junctions are told by.
   */
  road(c: Coord, style: RoadStyle, level?: number, dir?: CardinalDir8): void {
    const t = this.tile(c);
    if (!t) return;
    if (dir !== undefined) t.roadDir = dir;
    const start = ROAD_STYLE_DEFS[style].defaultLevel;
    if (roadStyleAt(t) === style) {
      const widest = style === 'highway' ? Math.min(3, start) : MAX_UPGRADE_LEVEL;
      t.level = (level !== undefined ? Math.max(t.level, level) : Math.min(t.level + 1, widest)) as Tile['level'];
      return;
    }
    t.structure = t.elevation <= 0 ? 'bridge' : 'road';
    t.roadStyle = style;
    t.level = (level ?? start) as Tile['level'];
    this.claim(t);
    t.zone = 'none';
    t.zoneDensity = 1;
  }

  rail(c: Coord): void {
    const t = this.tile(c);
    if (!t) return;
    if (t.structure === 'road') {
      t.hasRailCrossing = true;
      return;
    }
    t.structure = t.elevation <= 0 ? 'rail_bridge' : 'rail_track';
    this.claim(t);
    t.zone = 'none';
    t.zoneDensity = 1;
  }

  building(st: StructureType, origin: Coord, w: number, h: number): void {
    for (let y = origin.y; y < origin.y + h; y++) {
      for (let x = origin.x; x < origin.x + w; x++) {
        const t = this.tile({ x, y });
        if (!t) continue;
        t.structure = st;
        t.level = 1;
        this.claim(t);
        if (w * h > 1) {
          t.multiTileOrigin = { x: origin.x, y: origin.y };
          t.multiTileSize = { w, h };
        }
      }
    }
  }

  pipe(c: Coord): void {
    const t = this.tile(c);
    if (!t) return;
    t.waterPipe = true;
    if (t.elevation > 0 && (t.structure === 'none' || t.structure === 'ruins')) {
      t.structure = 'aqueduct';
      this.claim(t);
      t.zone = 'none';
      t.zoneDensity = 1;
    }
  }

  zone(c: Coord, category: ZoneCategory, density: ZoneDensity): void {
    const t = this.tile(c);
    if (!t) return;
    if (t.structure === 'aqueduct' && isWaterPipeEra(this.world.getChosenCiv().era)) {
      t.structure = 'none';
      t.waterPipe = true;
    }
    t.zone = category;
    t.zoneDensity = density;
  }

  private claim(t: Tile): void {
    t.ownerCivId = this.world.chosenCivId;
    t.multiTileOrigin = null;
    t.multiTileSize = null;
    if (t.terrain === 'forest') t.terrain = 'grass';
  }
}

/** The road on a tile, by style, or null when there is none. */
export function roadStyleAt(t: Tile | undefined): RoadStyle | null {
  return t && (t.structure === 'road' || t.structure === 'bridge') ? getEffectiveRoadStyle(t) : null;
}

export function hasRail(t: Tile | undefined): boolean {
  return Boolean(t && (t.structure === 'rail_track' || t.structure === 'rail_bridge' || t.hasRailCrossing));
}

/**
 * Whether an expressway dragged over `tiles[c]` goes over what is there, which costs 3 stone and 2 gold more. The
 * dragged-stroke case of `corridorMakesOverpass` in engine.ts, for pricing a drawn stretch.
 */
export function expresswayGoesOver(tiles: Tile[][], c: Coord, prev?: Coord, next?: Coord): boolean {
  const t = tiles[c.y]?.[c.x];
  // Water (elevation 0) is bridged or tunnelled by its own rule, which charges no overpass, even beside a rail bridge.
  if (!t || t.elevation >= 3 || t.elevation === 0 || t.tunnelTube || (!prev && !next)) return false;
  if (hasRail(t)) return true;
  if (t.structure !== 'road' || getEffectiveRoadStyle(t) === 'highway') return false;
  if (prev && next && (c.x - prev.x) * (next.x - c.x) + (c.y - prev.y) * (next.y - c.y) <= 0) return false;
  const dx = next ? Math.sign(next.x - c.x) : Math.sign(c.x - prev!.x);
  const dy = next ? Math.sign(next.y - c.y) : Math.sign(c.y - prev!.y);
  const street = (x: number, y: number): boolean => {
    const n = tiles[y]?.[x];
    if (n?.structure === 'drawbridge') return true;
    const style = roadStyleAt(n);
    return style !== null && style !== 'highway';
  };
  if (dx !== 0 && dy !== 0) {
    return street(c.x, c.y - 1) || street(c.x, c.y + 1) || street(c.x - 1, c.y) || street(c.x + 1, c.y);
  }
  return (dx !== 0 || dy !== 0) && street(c.x + dy, c.y + dx) && street(c.x - dy, c.y - dx);
}
