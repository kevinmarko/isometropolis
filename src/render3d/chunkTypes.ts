/**
 * Contract between the chunk manager (renderer3d.ts) and feature builders
 * (terrain3d, water3d, roads3d, buildings3d, vegetation3d...).
 *
 * A builder receives a chunk rectangle [x0, x1) x [y0, y1) and appends geometry for every
 * tile it "owns" in that rectangle into the provided batches. Multi-tile structures must be
 * emitted only by the chunk containing their primary (origin) tile.
 */
import type {
  CustomCoasterDesign,
  DistrictArchTheme,
  DistrictSpecialization,
  EraId,
  MapPreset,
  Season,
  Tile,
  WorldClimate,
} from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { GeoBatch } from './geoKit.ts';

/** Minimal read-only district fields read by chunk builders (`buildings3d`). */
export interface ChunkDistrictView {
  readonly id: number;
  readonly archTheme?: DistrictArchTheme;
  readonly specialization: DistrictSpecialization;
}

/** Minimal read-only civilization fields read by chunk builders (`buildings3d`, `parksAndAttractions`). */
export interface ChunkCivView {
  readonly id: number;
  readonly color: string;
  readonly era: EraId;
  readonly themeParkMiniGame?: {
    readonly customCoaster?: CustomCoasterDesign;
  };
}

/**
 * Narrow read-only world view passed to chunk builders (`ChunkBuildContext.state`).
 *
 * `WorldState` naturally satisfies this interface on the main thread; the Web Worker
 * chunk builder builds a lightweight mirror implementing the exact same contract.
 */
export interface ChunkWorldView {
  readonly tiles: Tile[][];
  readonly districts: ReadonlyArray<ChunkDistrictView>;
  getCiv(id: number | null): ChunkCivView | undefined;
  readonly climate?: WorldClimate;
  readonly mapPreset?: MapPreset;
  getSnowyWinter?: () => boolean;
}

export interface ChunkBatches {
  /** Matte vertex-coloured, casts + receives shadows. */
  solid: GeoBatch;
  /** Matte + night glow via per-vertex `e` (windows, lamps, signs). */
  emissive: GeoBatch;
  /** Glossy glass, glows at night via `e`. */
  glass: GeoBatch;
  /** Painted steel / metal. */
  metal: GeoBatch;
  /** Optional see-through light beams (searchlights): additive, unlit, invisible by day. Absent = not drawn. */
  beam?: GeoBatch;
  /** Optional vertex-animated fluttering civic/landmark flags (`aEmis` encodes hoist-to-fly 0..1). Absent = fallback to solid. */
  flag?: GeoBatch;
  /** Flat ground decals (road surfaces, paint, sidewalks): receive shadows, do not cast. */
  ground: GeoBatch;
  /** Water surface (water3d only): the `e` channel carries normalized water depth. */
  water: GeoBatch;
  /**
   * Optional vegetation LOD pair (vegetation3d only). When both exist, wild trees are emitted twice: full detail
   * into `treeNear` (shown at normal zoom) and a cheap silhouette into `treeFar` (shown when zoomed far out,
   * where trees are a few pixels wide). When absent (tests, tools) trees go into `solid` at full detail.
   */
  treeNear?: GeoBatch;
  treeFar?: GeoBatch;
}

export interface ChunkBuildContext {
  state: ChunkWorldView;
  tiles: Tile[][];
  mesh: TerrainMeshCache;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  season: Season;
  batches: ChunkBatches;
  /** Optional override (e.g. Photo Mode seasonOverride) so Winter renders snowy even on a mild-winter year. */
  snowyWinter?: boolean;
  /** When true (live 3D renderer), drawbridge bascule leaves are rendered & animated by `KineticInfra3D` instead of static road chunks. */
  dynamicDrawbridgeLeaves?: boolean;
}

export type ChunkBuilder = (ctx: ChunkBuildContext) => void;
