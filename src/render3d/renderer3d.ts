/**
 * Renderer3D — Three.js WebGL2 renderer for Isometropolis.
 *
 * - Orthographic iso camera locked to the legacy 2:1 projection (isoCamera.ts) so all 2D
 *   picking/overlay math keeps working; the 2D canvas is layered on top for UI overlays.
 * - World split into 16×16-tile chunks; each chunk is rebuilt only when a hash of its tiles
 *   (plus a 1-tile border) changes. Each chunk = a handful of merged, vertex-coloured meshes.
 * - Sun/hemisphere lights + soft shadow map follow the day cycle; GTAO + bloom post-FX.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { SharedDepthGTAOPass, applyGtaoParams, gtaoSizeFor, isolateComposerDepthTargets, makeDepthTarget } from './postfx/sharedDepthGtao';
import {
  COMPOSER_MSAA_SAMPLES,
  MSAA_HEALTH_FRAMES,
  MsaaRenderPass,
  composerAaMode,
  drainGlErrors,
  msaaHealthVerdict,
  probeMsaaHealth,
  type AaMode,
} from './postfx/antialias.ts';
import { aaSharpenAmount } from './postfx/sharpen.ts';
import { EdgeAccentPass, edgeAccentAmount } from './postfx/edgeAccent.ts';
import { MAX_COMPOSER_PIXELS, ResolutionGovernor, forcedResolution, pixelBudgetCap, sharpenAtResolution } from './postfx/adaptiveResolution.ts';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CameraState, MAP_SIZE, Season, Tile, type UnitAgent, type WorldClimate } from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import type { LinePose } from './dynamic/types.ts';
import {
  ensurePacksForWorld,
  getLoadedPackIds,
  getPendingCatalogLoadCount,
  onCatalogPackLoaded,
} from './buildings/catalogLoader.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { type TerrainMeshCache } from '../render/terrainMesh.ts';
import { getCameraRotation } from '../render/isoMath.ts';
import { CHUNK, CHUNKS_PER_SIDE, PX_PER_UNIT, ROAD_LIFT, WATER_Y, groundHeightAt, isWaterTile, tileBaseY } from './coords3d.ts';
import { computeFloodTileLayout } from './floodWater.ts';
import { StreetGlowLayer } from './streetGlow.ts';
import { syncIsoCamera } from './isoCamera.ts';
import type { PerspectiveCameraPose } from './coasterCityRide.ts';
import { applyViewYaw, visualTowardCameraDirInto } from './cameraTween.ts';
import { applyGeoLod } from './geoKit.ts';
import { markUsedRange } from './instanceUpload.ts';
import type { ChunkBatches, ChunkBuildContext, ChunkBuilder } from './chunkTypes.ts';
import {
  bloomBlurCoefficients,
  getBeamMaterial,
  getEmissiveMaterial,
  getFlagMaterial,
  getDimUniform,
  getGlassMaterial,
  getMetalMaterial,
  getNightUniform,
  getStdMaterial,
  getTerrainMaterial,
  getTimeUniform,
  getTreeMaterial,
  getWeatherUniforms,
  setMaterialsNightFactor,
  setMaterialsSideShade,
  sideShadeStrength,
  setMaterialsCloudShadow,
  setMaterialsDayTime,
  setMaterialsDim,
  setMaterialsGlassSheen,
  setMaterialsLightning,
  setMaterialsSkyColor,
  setMaterialsMoon,
  setMaterialsHaze,
  setMaterialsSurfaceGrain,
  setMaterialsTime,
  setMaterialsWind,
} from './materials3d.ts';
import { buildTerrainChunk, takeStreamDirtyChunks } from './terrain3d.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import {
  buildWaterChunk,
  getWaterMaterial,
  setWaterCameraDir,
  setWaterClimate,
  setWaterNightReflect,
  setWaterSeaRise,
  setWaterWeather,
  takeMountainStreamDirtyChunks,
} from './water3d.ts';
import { buildRoadsChunk } from './roads3d.ts';
import { getRoadDeckHeightAt, surfaceRoadYAt } from './roads/splines.ts';
import { overpassLift } from './roads/overpassGeometry.ts';
import { SUNKEN_HIGHWAY_DEPTH } from './roads/sunkenHighway.ts';
import { buildBuildingsChunk } from './buildings3d.ts';
import { chunkIndexOfTile } from './buildings/damageTint.ts';
import { ChunkShotHold, pendingBuildingHits } from '../sim/war/hitHold.ts';
import { buildVegetationChunk } from './vegetation3d.ts';
import { DynamicLayer3D } from './dynamic3d.ts';
import { setDroneViewRight } from './dynamic/eventFxLogic.ts';
import { chunkWorkerOn, perfOn, type PerfAB } from './perf/perfFlags.ts';
import { decodeBatchToGeometry } from './worker/codec.ts';
import { ChunkWorkerPool } from './worker/chunkWorkerPool.ts';
import type { EncodedChunkBatches } from './worker/protocol.ts';
import { shadowTargetRefreshDue } from '../sim/tickDeferral.ts';
import { dynShadowMapSize, installDynShadowChunk } from './perf/dynShadow.ts';
import {
  SHADOW_FAR_TEXEL_PX,
  boxLightRect,
  boxSpan,
  chunkReceiverRect,
  emptyRect,
  SHADOW_GROUND_BAND,
  placeShadowWindow,
  planShadowMap,
  rectsOverlap,
  unionRect,
  sunMovedNoticeably,
  shadowBaseRadiusFor,
  sunShadowShift,
  viewReceiverRect,
} from './perf/shadowFit.ts';
import { Weather3D } from './fx/weather3d.ts';
import { SeasonalParticles3D } from './fx/seasonalParticles3d.ts';
import { NightSky3D } from './fx/nightSky3d.ts';
import { Sunbeams3D } from './fx/sunbeams3d.ts';
// [feat-district-identity]
import { DistrictLabels3D } from './districtLabels3d.ts';
import { AerialLines3D } from './aerialLines3d.ts';
import { LineBuilderPreview3D, type LineBuilderPreviewState } from './transitOverlay3d.ts';
// [/feat-district-identity]
import {
  BLDG_LOD_ZOOM,
  TERRAIN_LOD_ZOOM,
  TREE_LOD_ZOOM,
  beamMesh,
  collectChunksToEnqueueOnDirty,
  computeChunkSignature,
  districtSigMap,
  elRailHaloTiles,
  flagMesh,
  makeBatches,
  overpassHaloTiles,
  planDirtyChunkPriorities,
  releaseBatches,
  setHeldChunkSigs,
  tagLod,
  tagTerrain,
  tileSig,
  type DirtyChunkSyncState,
  type DistrictSigMap,
} from './core/chunkSignatures.ts';
import {
  LAMP_COLORS,
  LAMP_COOL,
  LAMP_OIL,
  LAMP_POOL_REBUILD_MIN_MS,
  LAMP_POOL_SPREAD,
  LAMP_WARM,
  LAMP_WARM_SOFT,
  MAX_LAMP_POOLS,
  collectLampPoolPlacements,
  collectLampPoolPlacementsReference,
  collectLampPoolsInto,
  isLotLit,
  type LampPoolCollectionResult,
  type LampPoolPlacement,
  type LampPoolSoA,
} from './core/lampPools.ts';
import {
  MAX_MIRACLE_RINGS,
  MAX_MIRACLE_TILES,
  SurfaceCornerCache,
  buildMiracleHighlightInstances,
  computeShadowHalfExtent,
  surfaceCornerCache,
  surfaceViewTileCorners,
  type MiracleHighlightInstanceData,
} from './core/surfacePicking.ts';
import {
  AO_BLEND_DAY,
  FLOOD_UP_AXIS,
  GTAO_MAX_NIGHT,
  GTAO_MIN_ZOOM,
  MAX_FLOOD_WATER_TILES,
  NIGHT_CONTRAST,
  SKY_TEX_H,
  computeCloudShadowStrength,
  computeEnvironmentLighting,
  computeEnvironmentLightingInto,
  createEnvironmentLightingRaw,
  environmentLightingToState,
  gtaoBlendFor,
  linToSrgb,
  type CloudShadowWeatherState,
  type EnvironmentLightingRaw,
  type EnvironmentLightingState,
  type Quality3D,
} from './core/environmentLighting.ts';
import {
  GradeShader,
  computePostfxSizes,
  computeShadowTierParams,
  computeTierComposerDpr,
  computeTierRendererDpr,
} from './core/postfxConfig.ts';

export { GradeShader } from './core/postfxConfig.ts';

export type {
  CloudShadowWeatherState,
  DistrictSigMap,
  DirtyChunkSyncState,
  EnvironmentLightingRaw,
  EnvironmentLightingState,
  LampPoolCollectionResult,
  LampPoolPlacement,
  LampPoolSoA,
  MiracleHighlightInstanceData,
  Quality3D,
};

export {
  AO_BLEND_DAY,
  BLDG_LOD_ZOOM,
  LAMP_COOL,
  LAMP_OIL,
  LAMP_POOL_REBUILD_MIN_MS,
  LAMP_WARM,
  LAMP_WARM_SOFT,
  MAX_LAMP_POOLS,
  MAX_MIRACLE_RINGS,
  MAX_MIRACLE_TILES,
  NIGHT_CONTRAST,
  SurfaceCornerCache,
  TERRAIN_LOD_ZOOM,
  TREE_LOD_ZOOM,
  buildMiracleHighlightInstances,
  collectChunksToEnqueueOnDirty,
  collectLampPoolPlacements,
  collectLampPoolPlacementsReference,
  collectLampPoolsInto,
  computeChunkSignature,
  computeCloudShadowStrength,
  computeEnvironmentLighting,
  computeEnvironmentLightingInto,
  computeShadowHalfExtent,
  createEnvironmentLightingRaw,
  districtSigMap,
  elRailHaloTiles,
  environmentLightingToState,
  gtaoBlendFor,
  isLotLit,
  makeBatches,
  overpassHaloTiles,
  planDirtyChunkPriorities,
  releaseBatches,
  setHeldChunkSigs,
  surfaceCornerCache,
  surfaceViewTileCorners,
  tileSig,
};

export interface Render3DOptions {
  timeSec: number;
  dayTimeOverride?: number | null;
  seasonOverride?: Season | null;
  hidden?: boolean;
  deferChunkSync?: boolean;
  /** Skip shadow-map refreshes this frame (defaults to `deferChunkSync` when omitted). */
  deferShadowRefresh?: boolean;
  /** Visual-only camera yaw offset (radians) used to animate 90 degree rotations; see cameraTween.ts. */
  viewYaw?: number;
  /** Visual-only look-target shift (world units) that accompanies `viewYaw`; see cameraTween.ts. */
  viewOffset?: { x: number; z: number };
  /** The player is driving the camera (drag/key pan, wheel zoom): target-movement shadow refreshes are throttled. */
  interactiveCamera?: boolean;
  /** Target [0..1] background dim factor while 3D data overlays or Smart Fix focus marks are active. */
  focusDimTarget?: number;
  paused?: boolean;
  /** Live first-person / chase perspective camera (e.g., riding a placed roller coaster in the city). */
  perspectiveCam?: PerspectiveCameraPose | null;
}

export const BUILDERS: ChunkBuilder[] = [buildTerrainChunk, buildWaterChunk, buildRoadsChunk, buildBuildingsChunk, buildVegetationChunk];

const SLICE_BUDGET_MS = 12.0;
const INITIAL_SLICE_BUDGET_MS = 12.0;
const VEG_SLICES = 8;
const BLDG_SLICES = CHUNK * 2;
const ROADS_STAGE_START = 1 + VEG_SLICES;
const BLDG_STAGE_START = ROADS_STAGE_START + CHUNK;
const MESH_STAGE_START = BLDG_STAGE_START + BLDG_SLICES;
/** Object layer of off-screen chunks that only cast shadows into the view. three's shadow pass tests object layers
 *  against the *rendering* camera (WebGLShadowMap.renderObject), so the renderer enables this layer on that camera
 *  only while the shadow map renders (see the shadowMap.render wrapper in the constructor); the main pass skips it. */
const SHADOW_ONLY_LAYER = 1;
const LAYERS_VIEW = (1 << 0) | (1 << SHADOW_ONLY_LAYER);
const LAYERS_SHADOW_ONLY = 1 << SHADOW_ONLY_LAYER;
/** Far zoom refreshes the shadow map for moving casters (traffic, boats) this many frames apart instead of 24. */
const SHADOW_DYN_FRAMES_FAR = 96;
const _UP = new THREE.Vector3(0, 1, 0);
const _lightningCol = new THREE.Color('#cfe4ff');
const _nightHorizonGlow = new THREE.Color('#3d3556');

interface ChunkEntry {
  group: THREE.Group;
  sig: number;
  built: boolean;
  bounds: THREE.Box3;
}

interface PendingChunkJob {
  idx: number;
  sig: number;
  season: Season;
  snowyWinter: boolean;
  batches: ChunkBatches;
  meshes: THREE.Mesh[];
  bounds: THREE.Box3;
  // 0: terrain + water
  // 1..8: vegetation 2-row slices
  // 9..24: roads row 0..15
  // 25..56: buildings half-row slices (16 rows * 2 halves)
  // 57..64: batch toMesh (ground, solid, emissive, glass, metal, water, treeNear, treeFar)
  // 65: complete
  stage: number;
}

export class Renderer3D {
  public readonly canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  public readonly rideCamera = new THREE.PerspectiveCamera(68, 16 / 9, 0.04, 260);
  private scenePass: MsaaRenderPass | RenderPass | null = null;
  // [feat-district-identity] floating district names: one batched quad mesh (+1 draw call), hidden in Photo Mode
  public readonly districtLabels = new DistrictLabels3D(this.scene);
  public readonly aerialLines = new AerialLines3D(this.scene);
  public readonly lineBuilderPreview3d = new LineBuilderPreview3D(this.scene);
  private lineBuilderOverlay: LineBuilderPreviewState | null = null;
  /** Set by main.ts while Photo Mode is on (and around postcard export): the labels are not drawn. */
  public districtLabelsHidden = false;
  /**
   * [review-fix] L1: set true (each frame) while the 2D "district centroid" labels of sprites.ts are drawn (Zones overlay,
   * paint / erase district tools): they already show the name plus the specialty badge, and the two sets used to overlap.
   */
  public districtLabelsLegacyShown = false;
  // [/feat-district-identity]
  private readonly sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  /** Companion of the sun that only carries the moving-caster shadow map (intensity 0; perf/dynShadow.ts). */
  private readonly sunDyn = new THREE.DirectionalLight(0xffffff, 0);
  private dynShadowOk = false;
  private dynRoot: THREE.Object3D | null = null;
  /** Moving casters are in the companion map this frame (near zoom); otherwise they are in the static map. */
  private dynLive = false;
  /** The companion map must be rendered once (to clear it) although it is idle. */
  private dynClearPending = true;
  private readonly _staticShadowLights: THREE.Light[] = [];
  private readonly _dynShadowLights: THREE.Light[] = [this.sunDyn];
  /** Sun light/target placement of the last static shadow fit (snapped); the moving-caster map reuses it. */
  private readonly _shadowLightPos = new THREE.Vector3();
  private readonly _shadowTargetPos = new THREE.Vector3();
  private readonly hemi = new THREE.HemisphereLight(0xcfe6ff, 0x5b6b3c, 0.55);
  private readonly chunks: ChunkEntry[] = [];
  private composer: EffectComposer | null = null;
  private gtao: GTAOPass | null = null;
  /** Debug/measurement override for the GTAO pass (undefined = automatic zoom/night policy). */
  public gtaoForce: 'on' | 'off' | undefined;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass | null = null;
  /** Depth edge accent (postfx/edgeAccent.ts): high + medium. */
  private edgeAccent: EdgeAccentPass | null = null;
  /** Anti-aliasing the composer was last built with (postfx/antialias.ts); read back through getStats().aa. */
  private aaMode: AaMode = 'off';
  /** MSAA samples of the composer's scene target (0 unless aaMode is 'msaa'). */
  private aaSamples = 0;
  /**
   * Sticky for the life of this renderer: the first-frames health check found the multisampled composer broken on this
   * driver (see checkMsaaHealth), so `composerAaMode` never picks 'msaa' again, forced or not. Reload the page to retry.
   */
  private msaaDisabled = false;
  /** Why the guard fell back to SMAA (also in getStats().aa.fallback); undefined while MSAA was never rejected. */
  private aaFallback: string | undefined;
  /**
   * Adaptive resolution on high (postfx/adaptiveResolution.ts, `adaptiveRes` A/B flag). Created lazily (`governor()`)
   * so headless stand-ins built with Object.create get one too. `appliedRes` is the composer dpr the last resize used,
   * so a governor step, `__isoResForce` or a flag flip resizes once; `lastRenderAt` feeds the frame-interval samples.
   * `resolutionHold` freezes the governor (screenshots, shot mode) without pinning a number.
   */
  private resGov: ResolutionGovernor | undefined;
  private appliedRes = 0;
  private appliedRendererW = 0;
  private appliedRendererH = 0;
  private appliedRendererDpr = 0;
  private lastBloomW = 0;
  private lastBloomH = 0;
  private lastRenderAt: number | undefined;
  public resolutionHold = false;
  private currentDim = 0;
  private lastDimAt: number | undefined;
  private contextLost = false;
  /**
   * Armed by setupComposer for a high-tier MSAA composer: the frames still to probe. null once they passed (so the
   * check costs one null test per frame after that), and when MSAA is not in use (low, medium, SMAA, off, forced).
   */
  private msaaGuard: { pass: MsaaRenderPass; framesLeft: number } | null = null;
  private readonly nightAmbient = new THREE.AmbientLight(0x2c4a80, 0);
  private readonly fog = new THREE.Fog(0xb9d8ee, 400, 2000);
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private readonly skyTex: THREE.DataTexture;
  private readonly skyData = new Uint8Array(SKY_TEX_H * 4);
  private lastSkyKey = '';
  private readonly _cC = new THREE.Color();
  private quality: Quality3D = 'high';
  private lastSigCheck = -1;
  private readonly dirtySync: DirtyChunkSyncState = {
    lastDirtyVersion: -1,
    lastFullDirtyVersion: -1,
    lastDirtyArrLen: 0,
  };
  private scanCursor = 0;
  private lastSeason: Season | null = null;
  /** Snowy/mild winter flag the chunks were last built with (it bakes into terrain colour; changes only with a season change). */
  private lastSnowy: boolean | null = null;
  private lastClimate: WorldClimate | null = null;
  private lastStateRef: WorldState | null = null;
  private lastTilesRef: unknown = null;
  private vw = 1;
  private vh = 1;
  private dpr = 1;
  private readonly dynamic: DynamicLayer3D;
  private readonly weather: Weather3D;
  private readonly nightSky: NightSky3D;
  private readonly seasonalParticles: SeasonalParticles3D;
  private readonly sunbeams: Sunbeams3D;
  private readonly lampPoolMesh: THREE.InstancedMesh;
  private readonly lampPoolColorArr = new Float32Array(MAX_LAMP_POOLS * 3);
  private lampPoolColorAttr: THREE.InstancedBufferAttribute | null = null;
  private readonly streetGlow = new StreetGlowLayer(getNightUniform());
  private readonly floodWaterMesh: THREE.InstancedMesh;
  private readonly floodWaterNeighborsArr = new Float32Array(MAX_FLOOD_WATER_TILES * 4);
  private floodWaterNeighborsAttr: THREE.InstancedBufferAttribute | null = null;
  private readonly floodWaterWaterNeighborsArr = new Float32Array(MAX_FLOOD_WATER_TILES * 4);
  private floodWaterWaterNeighborsAttr: THREE.InstancedBufferAttribute | null = null;
  private readonly floodWaterCornersArr = new Float32Array(MAX_FLOOD_WATER_TILES * 4);
  private floodWaterCornersAttr: THREE.InstancedBufferAttribute | null = null;
  private readonly floodWaterRainUniform = { value: 0 };
  private floodWaterTilesRef: unknown = null;
  private floodWaterVersion = -1;
  private lastLampPoolCount = 0;
  private lastLampPoolsTruncated = false;
  /** Last frame's lighting (non-allocating raw form; reused every frame, stringified only in getStats()). */
  private lastLighting: EnvironmentLightingRaw | null = null;
  private envRaw: EnvironmentLightingRaw | null = null;
  private readonly miracleTileMesh: THREE.InstancedMesh;
  private readonly miracleTileColorArr = new Float32Array(MAX_MIRACLE_TILES * 3);
  private readonly miracleTileColorAttr: THREE.InstancedBufferAttribute;
  private readonly miracleTileAlphaArr = new Float32Array(MAX_MIRACLE_TILES);
  private readonly miracleTileAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly miracleRingMesh: THREE.InstancedMesh;
  private readonly miracleRingColorArr = new Float32Array(MAX_MIRACLE_RINGS * 3);
  private readonly miracleRingColorAttr: THREE.InstancedBufferAttribute;
  private readonly miracleRingAlphaArr = new Float32Array(MAX_MIRACLE_RINGS);
  private readonly miracleRingAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly _frustum = new THREE.Frustum();
  private readonly _projScreenMatrix = new THREE.Matrix4();
  private readonly _padBox = new THREE.Box3();
  private readonly _sunFwd = new THREE.Vector3();
  private readonly _sunRight = new THREE.Vector3();
  private readonly _sunUp = new THREE.Vector3();
  private readonly _snappedTarget = new THREE.Vector3();
  private readonly _visualTarget = new THREE.Vector3();
  private readonly _camDir = new THREE.Vector2();
  private readonly _lightningSky = new THREE.Color();
  private readonly _tmpMat = new THREE.Matrix4();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpScale = new THREE.Vector3();
  private readonly _tmpNorm = new THREE.Vector3();
  private lastShadowCamX = NaN;
  private lastShadowCamZ = NaN;
  private lastShadowZoom = NaN;
  private lastShadowRot = -1;
  private lastShadowYaw = 0;
  private lastShadowDay = -1;
  private shadowFrameCounter = 0;
  private lastShadowRefreshFrame = 0;
  private forceShadowNext = true;
  // perf-internals: fitted shadow camera, shadow-caster culling and refresh policy (perf/shadowFit.ts)
  private shadowTierSize = 4096;
  private shadowBaseRadius = 3.2;
  private readonly _recvRect = emptyRect();
  private readonly _boxRect = emptyRect();
  private readonly _tmpRect = emptyRect();
  /** Light-space window the shadow map covers this frame (receivers, cropped to the map); casters are tested against it. */
  private readonly _shadowWin = emptyRect();
  private readonly _groundRect = emptyRect();
  private readonly _lastShadowSunFwd = new THREE.Vector3(0, 1, 0);
  private readonly _inView = new Uint8Array(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE);
  /** Shadow-only caster flags from the last shadow refresh (kept on frames that do not re-render the map). */
  private readonly _caster = new Uint8Array(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE);
  /** Top of the shadow-only casters at the last refresh: off-screen towers count toward the sun-shift test. */
  private casterYMax = -Infinity;
  /** Far shadow texel (coarser map) with zoom hysteresis around TREE_LOD_ZOOM, so zooming across it does not
   *  reallocate the depth target at every crossing. */
  private shadowFarTexel = false;
  /** Smallest p . sunFwd over in-view chunk boxes (the receiver farthest from the sun) at the last refresh. */
  private recvMinW = -Infinity;
  private readonly _rebuiltIdx: number[] = [];
  /** Last frame's culling / shadow-map numbers (perf captures, `__isoDebug.r3d().getCullStats()`). */
  private readonly cullStats = { view: 0, shadowOnly: 0, mapW: 0, mapH: 0, texelPx: 0, shadowRefreshes: 0, dynShadow: 0 };
  private lampPoolsDirty = false;
  /** Reused lamp-pool placement buffer (collectLampPoolsInto). */
  private lampPoolBuf: LampPoolSoA | null = null;
  /** performance.now() of the last lamp-pool rebuild (throttle while chunk jobs are still streaming in). */
  private lastLampPoolRebuildMs = -Infinity;
  private pendingJob: PendingChunkJob | null = null;
  private chunkWorkerPool: ChunkWorkerPool | null = null;
  private readonly dirtyQueue: number[] = [];
  private readonly dirtyQueueSet = new Set<number>();
  private readonly urgentChunks = new Set<number>();
  private interactiveCommitPending = false;
  private readonly chunkSigs: number[] = new Array(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE).fill(0);
  /** Chunks whose buildings have a shot in the air, so their picture waits for it (see `heldChunkSigs`). */
  private readonly shotHold = new ChunkShotHold();
  private readonly shotChunks = new Set<number>();
  public lastFrameMs = 0;
  public lastBuildMs = 0;

  public markInteractiveCommit(): void {
    this.interactiveCommitPending = true;
  }

  public hasPendingWork(): boolean {
    return (
      this.pendingJob !== null ||
      this.dirtyQueue.length > 0 ||
      (this.urgentChunks?.size ?? 0) > 0 ||
      (this.chunkWorkerPool?.hasPendingWork() ?? false)
    );
  }

  public hasUrgentWork(): boolean {
    return (this.urgentChunks?.size ?? 0) > 0;
  }

  public getAudioWeatherSnapshot(): {
    rain: number;
    snow: number;
    wind: number;
    lightning: number;
    overcast: number;
    nightFactor: number;
    quakeShake: number;
  } {
    return {
      rain: this.weather.rain,
      snow: this.weather.snow,
      wind: this.weather.wind,
      lightning: this.weather.lightning,
      overcast: this.weather.overcast,
      nightFactor: this.lastLighting?.nightFactor ?? 0,
      quakeShake: this.weather.quakeShake,
    };
  }

  private readonly onContextLost = (e: Event): void => this.handleContextLost(e);
  private readonly onContextRestored = (): void => this.handleContextRestored();

  private handleContextLost(e: Event): void {
    e.preventDefault();
    this.contextLost = true;
    console.warn('[3D] WebGL context lost; pausing 3D rendering until restored.');
  }

  private handleContextRestored(): void {
    this.contextLost = false;
    this.lastRenderAt = undefined;
    this.resGov?.reset();
    this.appliedRes = 0;
    this.appliedRendererW = 0;
    this.appliedRendererH = 0;
    this.appliedRendererDpr = 0;
    const oldEnvTarget = this.envRenderTarget;
    const oldEnv = this.scene.environment;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envRenderTarget.texture;
      roomEnv.dispose();
      pmrem.dispose();
      if (oldEnvTarget) oldEnvTarget.dispose();
      else oldEnv?.dispose();
    } catch {
      /* ignore PMREM failures during context restore */
    }
    this.lastSkyKey = '';
    this.skyTex.needsUpdate = true;
    this.sun.shadow.map?.dispose();
    (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    this.sunDyn.shadow.map?.dispose();
    (this.sunDyn.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    this.forceShadowNext = true;
    this.dynClearPending = true;
    this.setupComposer();
    this.resize(this.vw, this.vh, this.dpr);
    this.invalidateAll();
  }

  private unsubscribeCatalogPacks: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.unsubscribeCatalogPacks = onCatalogPackLoaded((packs) => {
      this.chunkWorkerPool?.loadCatalogPacks(packs);
      this.invalidateAll();
    });
    this.canvas = canvas;
    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    // PCF (not PCFSoft) so `shadow.radius` actually widens the penumbra: soft-but-clear like ref1.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    // Shadow-only caster chunks (SHADOW_ONLY_LAYER) must be drawn by the shadow pass but not the main pass.
    // With the moving-caster map on, the sun's (static) map is rendered with the dynamic layer hidden and the
    // companion map with the dynamic layer only (its root passed as the scene). Each light's own
    // `shadow.needsUpdate` decides whether its map is redrawn this frame.
    const shadowMap = this.renderer.shadowMap;
    const renderShadows = shadowMap.render.bind(shadowMap);
    shadowMap.render = (lights, scene, camera) => {
      const mask = camera.layers.mask;
      camera.layers.enable(SHADOW_ONLY_LAYER);
      try {
        const dyn = this.sunDyn.castShadow ? this.dynRoot : null;
        if (!dyn || !lights.includes(this.sunDyn)) {
          renderShadows(lights, scene, camera);
          return;
        }
        const stat = this._staticShadowLights;
        stat.length = 0;
        for (const l of lights) if (l !== this.sunDyn) stat.push(l);
        const vis = dyn.visible;
        if (this.dynLive) dyn.visible = false; // idle (far zoom): moving casters stay in the static map
        try {
          renderShadows(stat, scene, camera);
          // The companion pass clears its map first; with the layer hidden (idle, or a hidden dynamic layer) it
          // stays empty, so no stale moving shadows remain.
          if (this.sunDyn.shadow.needsUpdate) {
            dyn.visible = vis && this.dynLive;
            shadowMap.needsUpdate = true; // the static call above cleared it
            renderShadows(this._dynShadowLights, dyn as THREE.Scene, camera);
          }
        } finally {
          dyn.visible = vis;
        }
      } finally {
        camera.layers.mask = mask;
      }
    };
    this.dynShadowOk = installDynShadowChunk();
    this.renderer.info.autoReset = false;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    roomEnv.dispose();
    this.scene.environmentIntensity = 0.4;
    pmrem.dispose();

    // Vertical sky gradient (horizon at the bottom of the screen, deeper blue at the top).
    this.skyTex = new THREE.DataTexture(this.skyData, 1, SKY_TEX_H, THREE.RGBAFormat);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;
    this.skyTex.magFilter = THREE.LinearFilter;
    this.skyTex.minFilter = THREE.LinearFilter;
    this.scene.background = this.skyTex;
    this.scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.autoUpdate = false; // redrawn only when the render loop sets shadow.needsUpdate
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sunDyn.castShadow = false; // switched on per frame (`__perfAB.dynShadow`)
    this.sunDyn.shadow.autoUpdate = false;
    this.applyShadowTierParams();
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    // After the sun: shadow-casting lights keep scene order, so the sun is shadow 0 and this is shadow 1.
    this.scene.add(this.sunDyn);
    this.scene.add(this.sunDyn.target);
    this.scene.add(this.hemi);
    this.scene.add(this.nightAmbient);

    for (let i = 0; i < CHUNKS_PER_SIDE * CHUNKS_PER_SIDE; i++) {
      const group = new THREE.Group();
      group.matrixAutoUpdate = false;
      this.scene.add(group);
      this.chunks.push({ group, sig: 0x7fffffff, built: false, bounds: new THREE.Box3() });
    }
    this.lampPoolMesh = this.createLampPoolMesh();
    this.scene.add(this.lampPoolMesh);
    this.scene.add(this.streetGlow.mesh);

    const tileGeo = new THREE.PlaneGeometry(0.96, 0.96);
    tileGeo.rotateX(-Math.PI / 2);
    this.miracleTileColorAttr = new THREE.InstancedBufferAttribute(this.miracleTileColorArr, 3);
    this.miracleTileColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.miracleTileAlphaAttr = new THREE.InstancedBufferAttribute(this.miracleTileAlphaArr, 1);
    this.miracleTileAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    tileGeo.setAttribute('aColor', this.miracleTileColorAttr);
    tileGeo.setAttribute('aAlpha', this.miracleTileAlphaAttr);
    this.miracleTileMesh = this.createMiracleMesh(tileGeo, MAX_MIRACLE_TILES, true);
    this.scene.add(this.miracleTileMesh);

    const ringGeo = new THREE.RingGeometry(0.88, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.miracleRingColorAttr = new THREE.InstancedBufferAttribute(this.miracleRingColorArr, 3);
    this.miracleRingColorAttr.setUsage(THREE.DynamicDrawUsage);
    this.miracleRingAlphaAttr = new THREE.InstancedBufferAttribute(this.miracleRingAlphaArr, 1);
    this.miracleRingAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    ringGeo.setAttribute('aColor', this.miracleRingColorAttr);
    ringGeo.setAttribute('aAlpha', this.miracleRingAlphaAttr);
    this.miracleRingMesh = this.createMiracleMesh(ringGeo, MAX_MIRACLE_RINGS, false);
    this.scene.add(this.miracleRingMesh);
    this.floodWaterMesh = this.createFloodWaterMesh();
    this.scene.add(this.floodWaterMesh);

    this.dynamic = new DynamicLayer3D(this.scene);
    this.dynRoot = this.scene.getObjectByName('dynamic-layer-3d') ?? null;
    this.weather = new Weather3D(this.scene);
    this.nightSky = new NightSky3D(this.scene);
    this.seasonalParticles = new SeasonalParticles3D(this.scene);
    this.sunbeams = new Sunbeams3D(this.scene);
    this.setupComposer();
  }

  private createMiracleMesh(geo: THREE.BufferGeometry, cap: number, softTile: boolean): THREE.InstancedMesh {
    const mat = new THREE.ShaderMaterial({
      vertexShader: `
attribute vec3 aColor;
attribute float aAlpha;
varying vec3 vColor;
varying float vAlpha;
varying vec2 vUv;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,
      fragmentShader: softTile
        ? `
varying vec3 vColor;
varying float vAlpha;
varying vec2 vUv;
void main() {
  float d = max(abs(vUv.x - 0.5), abs(vUv.y - 0.5));
  float edge = smoothstep(0.5, 0.34, d);
  float alpha = vAlpha * (0.68 + 0.32 * edge);
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(vColor, alpha);
}`
        : `
varying vec3 vColor;
varying float vAlpha;
void main() {
  if (vAlpha < 0.005) discard;
  gl_FragColor = vec4(vColor, vAlpha);
}`,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: softTile ? THREE.NormalBlending : THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const inst = new THREE.InstancedMesh(geo, mat, cap);
    inst.count = 0;
    inst.frustumCulled = false;
    inst.renderOrder = 2;
    inst.matrixAutoUpdate = false;
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    inst.visible = false;
    return inst;
  }

  private updateMiracleHighlights(state: WorldState): void {
    if (!state.miracleHighlights || state.miracleHighlights.length === 0) {
      this.miracleTileMesh.count = 0;
      this.miracleTileMesh.visible = false;
      this.miracleRingMesh.count = 0;
      this.miracleRingMesh.visible = false;
      return;
    }
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(
      state.tiles,
      state.renderDirtyVersion,
      state.dirtyTileCoords,
      state.dirtyTileOverflow,
      state.renderFullDirtyVersion,
      state.dirtyTileSeqBase
    );
    const res = buildMiracleHighlightInstances(
      state,
      mesh,
      this.miracleTileMesh.instanceMatrix.array as Float32Array,
      this.miracleTileColorArr,
      this.miracleTileAlphaArr,
      this.miracleRingMesh.instanceMatrix.array as Float32Array,
      this.miracleRingColorArr,
      this.miracleRingAlphaArr
    );
    this.miracleTileMesh.count = res.tileCount;
    this.miracleTileMesh.visible = res.tileCount > 0;
    if (res.tileCount > 0) {
      this.miracleTileMesh.instanceMatrix.needsUpdate = true;
      this.miracleTileColorAttr.needsUpdate = true;
      this.miracleTileAlphaAttr.needsUpdate = true;
    }
    this.miracleRingMesh.count = res.ringCount;
    this.miracleRingMesh.visible = res.ringCount > 0;
    if (res.ringCount > 0) {
      this.miracleRingMesh.instanceMatrix.needsUpdate = true;
      this.miracleRingColorAttr.needsUpdate = true;
      this.miracleRingAlphaAttr.needsUpdate = true;
    }
  }

  private createFloodWaterMesh(): THREE.InstancedMesh {
    const geo = new THREE.PlaneGeometry(1.0, 1.0);
    geo.rotateX(-Math.PI / 2);
    this.floodWaterNeighborsAttr = new THREE.InstancedBufferAttribute(this.floodWaterNeighborsArr, 4);
    this.floodWaterNeighborsAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aNeighbors', this.floodWaterNeighborsAttr);
    this.floodWaterWaterNeighborsAttr = new THREE.InstancedBufferAttribute(this.floodWaterWaterNeighborsArr, 4);
    this.floodWaterWaterNeighborsAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aWaterNeighbors', this.floodWaterWaterNeighborsAttr);
    this.floodWaterCornersAttr = new THREE.InstancedBufferAttribute(this.floodWaterCornersArr, 4);
    this.floodWaterCornersAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCorners', this.floodWaterCornersAttr);
    const wx = getWeatherUniforms();
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: getTimeUniform(),
        uNight: getNightUniform(),
        uDim: getDimUniform(),
        uWet: wx.uWet,
        uRain: this.floodWaterRainUniform,
        uLightning: wx.uLightning,
      },
      vertexShader: `
attribute vec4 aNeighbors;
attribute vec4 aWaterNeighbors;
attribute vec4 aCorners;
varying vec3 vWPos;
varying vec2 vUv;
varying vec4 vNeighbors;
varying vec4 vWaterNeighbors;
varying vec4 vCorners;
void main() {
  vUv = uv;
  vNeighbors = aNeighbors;
  vWaterNeighbors = aWaterNeighbors;
  vCorners = aCorners;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: `
uniform float uTime;
uniform float uNight;
uniform float uDim;
uniform float uWet;
uniform float uRain;
uniform float uLightning;
varying vec3 vWPos;
varying vec2 vUv;
varying vec4 vNeighbors;
varying vec4 vWaterNeighbors;
varying vec4 vCorners;
float fwH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fwN(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(fwH(i),fwH(i+vec2(1.0,0.0)),f.x), mix(fwH(i+vec2(0.0,1.0)),fwH(i+vec2(1.0,1.0)),f.x), f.y); }
float rainSplash(vec2 p, float t) {
  vec2 cell = floor(p);
  vec2 jitter = vec2(fwH(cell + 0.17), fwH(cell + 3.91)) - 0.5;
  vec2 f = fract(p) - 0.5 - jitter * 0.55;
  float seed = fwH(cell);
  float phase = fract(t * (0.9 + seed * 0.6) + seed * 6.283);
  float r = phase * 0.42;
  float ring = exp(-abs(length(f) - r) * 28.0) * (1.0 - phase);
  return ring;
}
float shoreEdge(float d, float wobble, float connected, float waterAdj) {
  float fade = smoothstep(0.04, 0.24, d + wobble) * smoothstep(0.0, 0.035, d);
  float seaFeather = mix(1.0, smoothstep(0.0, 0.16, d + wobble * 0.5), waterAdj);
  return mix(fade, seaFeather, connected);
}
void main() {
  float shoreWobble = (fwN(vWPos.xz * 3.4) - 0.5) * 0.07;
  float fW = shoreEdge(vUv.x, shoreWobble, vNeighbors.x, vWaterNeighbors.x);
  float fE = shoreEdge(1.0 - vUv.x, shoreWobble, vNeighbors.y, vWaterNeighbors.y);
  float fN = shoreEdge(1.0 - vUv.y, shoreWobble, vNeighbors.z, vWaterNeighbors.z);
  float fS = shoreEdge(vUv.y, shoreWobble, vNeighbors.w, vWaterNeighbors.w);
  float rim = min(min(fW, fE), min(fN, fS));
  // Smooth concave shoreline rounding on L-shaped corners when both cardinal neighbors exist without the diagonal
  if (vNeighbors.x > 0.5 && vNeighbors.z > 0.5 && vCorners.x < 0.5) {
    float dc = length(vec2(vUv.x, 1.0 - vUv.y));
    rim = min(rim, shoreEdge(dc, shoreWobble, 0.0, 0.0));
  }
  if (vNeighbors.y > 0.5 && vNeighbors.z > 0.5 && vCorners.y < 0.5) {
    float dc = length(vec2(1.0 - vUv.x, 1.0 - vUv.y));
    rim = min(rim, shoreEdge(dc, shoreWobble, 0.0, 0.0));
  }
  if (vNeighbors.x > 0.5 && vNeighbors.w > 0.5 && vCorners.z < 0.5) {
    float dc = length(vec2(vUv.x, vUv.y));
    rim = min(rim, shoreEdge(dc, shoreWobble, 0.0, 0.0));
  }
  if (vNeighbors.y > 0.5 && vNeighbors.w > 0.5 && vCorners.w < 0.5) {
    float dc = length(vec2(1.0 - vUv.x, vUv.y));
    rim = min(rim, shoreEdge(dc, shoreWobble, 0.0, 0.0));
  }
  float rip = fwN(vWPos.xz * 4.2 + vec2(uTime * 0.45, -uTime * 0.35));
  float rainAmt = max(uRain, uWet * 0.45);
  float splash = rainAmt * (rainSplash(vWPos.xz * 2.2, uTime) + 0.65 * rainSplash(vWPos.xz * 3.1 + 7.3, uTime * 1.15));
  vec3 dayCol = mix(vec3(0.035, 0.085, 0.115), vec3(0.085, 0.165, 0.21), rip);
  vec3 nightCol = mix(vec3(0.008, 0.022, 0.048), vec3(0.024, 0.055, 0.105), rip);
  vec3 col = mix(dayCol, nightCol, uNight);
  float meniscus = smoothstep(0.04, 0.18, rim) * (1.0 - smoothstep(0.18, 0.52, rim));
  col += vec3(0.14, 0.36, 0.44) * (meniscus * (0.28 + 0.12 * uWet));
  col += vec3(0.28, 0.44, 0.56) * (splash * 0.34);
  if (uLightning > 0.001) {
    float glint = smoothstep(0.54, 0.90, rip) * 1.05 + splash * 0.9;
    col += vec3(0.76, 0.90, 1.0) * (uLightning * glint * 0.78);
  }
  float a = rim * (0.50 + 0.16 * rip + 0.12 * splash + 0.08 * meniscus);
  if (a < 0.01) discard;
  if (uDim > 0.001) {
    float fdLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(fdLum), uDim * 0.38) * mix(1.0, 0.56, uDim);
  }
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.88));
}`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const inst = new THREE.InstancedMesh(geo, mat, MAX_FLOOD_WATER_TILES);
    inst.name = 'standing-floodwater';
    inst.count = 0;
    inst.frustumCulled = false;
    inst.renderOrder = 1;
    inst.matrixAutoUpdate = false;
    inst.visible = false;
    return inst;
  }

  private updateFloodWater(state: WorldState): void {
    if (this.floodWaterTilesRef === state.tiles && this.floodWaterVersion === state.renderDirtyVersion) return;
    this.floodWaterTilesRef = state.tiles;
    this.floodWaterVersion = state.renderDirtyVersion;
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(
      state.tiles,
      state.renderDirtyVersion,
      state.dirtyTileCoords,
      state.dirtyTileOverflow,
      state.renderFullDirtyVersion,
      state.dirtyTileSeqBase
    );
    let count = 0;
    const tiles = state.tiles;
    const sampleH = (x: number, z: number): number =>
      mesh ? terrainSurfaceHeightAt(mesh, tiles, x, z) : groundHeightAt(mesh, tiles, x, z);
    for (let ty = 0; ty < tiles.length && count < MAX_FLOOD_WATER_TILES; ty++) {
      const row = tiles[ty];
      for (let tx = 0; tx < row.length && count < MAX_FLOOD_WATER_TILES; tx++) {
        const t = row[tx];
        if ((t.floodTimer ?? 0) <= 0 || isWaterTile(t)) continue;
        const layout = computeFloodTileLayout(tiles, tx, ty, sampleH);
        this._tmpPos.set(tx + 0.5, layout.y, ty + 0.5);
        this._tmpNorm.set(layout.nx, layout.ny, layout.nz);
        this._tmpQuat.setFromUnitVectors(FLOOD_UP_AXIS, this._tmpNorm);
        this._tmpScale.set(layout.sx, 1, layout.sz);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.floodWaterMesh.setMatrixAt(count, this._tmpMat);
        const o = count * 4;
        this.floodWaterNeighborsArr[o] = layout.neighbors[0];
        this.floodWaterNeighborsArr[o + 1] = layout.neighbors[1];
        this.floodWaterNeighborsArr[o + 2] = layout.neighbors[2];
        this.floodWaterNeighborsArr[o + 3] = layout.neighbors[3];
        this.floodWaterWaterNeighborsArr[o] = layout.waterNeighbors[0];
        this.floodWaterWaterNeighborsArr[o + 1] = layout.waterNeighbors[1];
        this.floodWaterWaterNeighborsArr[o + 2] = layout.waterNeighbors[2];
        this.floodWaterWaterNeighborsArr[o + 3] = layout.waterNeighbors[3];
        this.floodWaterCornersArr[o] = layout.corners[0];
        this.floodWaterCornersArr[o + 1] = layout.corners[1];
        this.floodWaterCornersArr[o + 2] = layout.corners[2];
        this.floodWaterCornersArr[o + 3] = layout.corners[3];
        count++;
      }
    }
    this.floodWaterMesh.count = count;
    this.floodWaterMesh.visible = count > 0;
    if (count > 0) {
      markUsedRange(this.floodWaterMesh.instanceMatrix, count);
      if (this.floodWaterNeighborsAttr) markUsedRange(this.floodWaterNeighborsAttr, count);
      if (this.floodWaterWaterNeighborsAttr) markUsedRange(this.floodWaterWaterNeighborsAttr, count);
      if (this.floodWaterCornersAttr) markUsedRange(this.floodWaterCornersAttr, count);
    }
  }

  private createLampPoolMesh(): THREE.InstancedMesh {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.lampPoolColorAttr = new THREE.InstancedBufferAttribute(this.lampPoolColorArr, 3);
    this.lampPoolColorAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aColor', this.lampPoolColorAttr);
    const wx = getWeatherUniforms();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNight: getNightUniform(), uDim: getDimUniform(), uWet: wx.uWet },
      vertexShader: `
attribute vec3 aColor;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vWPos;
void main() {
  vUv = uv;
  vColor = aColor;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: `
uniform float uNight;
uniform float uDim;
uniform float uWet;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vWPos;
float lpH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lpN(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(lpH(i),lpH(i+vec2(1.0,0.0)),f.x), mix(lpH(i+vec2(0.0,1.0)),lpH(i+vec2(1.0,1.0)),f.x), f.y); }
void main() {
  float d = length(vUv * 2.0 - 1.0);
  if (d >= 1.0) discard;
  // Bright core plus a soft skirt: the pool still reads at mid zoom, but the skirt stays low enough that
  // neighbouring pools never sum into an amber blanket.
  float r = 1.0 - d;
  float core = r * r * r * r;
  float tail = r * r;
  float wetCore = 0.0;
  if (uWet > 0.001) {
    float pud = smoothstep(0.54, 0.72, lpN(vWPos.xz * 0.55 + 3.7));
    wetCore = uWet * (0.28 + 0.55 * pud) * core;
  }
  float falloff = (core * 0.3 + tail * 0.07 + wetCore) * smoothstep(1.0, 0.7, d);
  float visFade = smoothstep(0.05, 0.15, uNight);
  vec3 col = vColor * (falloff * uNight * visFade * mix(1.0, 0.35, uDim));
  gl_FragColor = vec4(col, 1.0);
}`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const inst = new THREE.InstancedMesh(geo, mat, MAX_LAMP_POOLS);
    inst.count = 0;
    inst.frustumCulled = false;
    inst.renderOrder = 1;
    inst.matrixAutoUpdate = false;
    inst.visible = false;
    return inst;
  }

  private rebuildLampPools(state: WorldState): void {
    const mesh = getTerrainMeshCache();
    const result = collectLampPoolsInto(state.tiles, mesh, MAX_LAMP_POOLS, this.lampPoolBuf);
    const p = (this.lampPoolBuf = result.out);
    const n = p.count;
    for (let i = 0; i < n; i++) {
      this._tmpNorm.set(p.nx[i], p.ny[i], p.nz[i]);
      this._tmpQuat.setFromUnitVectors(_UP, this._tmpNorm);
      this._tmpPos.set(p.x[i], p.y[i], p.z[i]);
      const d = p.diameter[i] * LAMP_POOL_SPREAD;
      this._tmpScale.set(d, 1, d);
      this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
      this.lampPoolMesh.setMatrixAt(i, this._tmpMat);
      const col = LAMP_COLORS[p.color[i]];
      const cOff = i * 3;
      this.lampPoolColorArr[cOff] = col[0];
      this.lampPoolColorArr[cOff + 1] = col[1];
      this.lampPoolColorArr[cOff + 2] = col[2];
    }
    this.lampPoolMesh.count = n;
    this.lampPoolMesh.instanceMatrix.needsUpdate = true;
    if (this.lampPoolColorAttr) this.lampPoolColorAttr.needsUpdate = true;
    this.lastLampPoolCount = n;
    this.lastLampPoolsTruncated = result.truncated;
    // The wash between the pools follows the same roads and power state, so it rebuilds with them.
    this.streetGlow.rebuild(state.tiles, (surface, x, z) => {
      if (surface === 'bridge') return getRoadDeckHeightAt(mesh, state.tiles, x, z, 'bridge') + 0.03;
      if (surface === 'overpass') return surfaceRoadYAt(mesh, state.tiles, x, z) + overpassLift(state.tiles, x, z) + 0.03;
      const gx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x)));
      const gz = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(z)));
      const st = state.tiles[gz]?.[gx];
      if (st?.structure === 'road' && st.sunkenHighway && !st.parkCapStyle) {
        return tileBaseY(st) - SUNKEN_HIGHWAY_DEPTH + 0.028;
      }
      return groundHeightAt(mesh, state.tiles, x, z) + ROAD_LIFT + 0.028;
    });
    this.lastLampPoolRebuildMs = performance.now();
  }

  public static isSupported(): boolean {
    try {
      const c = document.createElement('canvas');
      return !!c.getContext('webgl2');
    } catch {
      return false;
    }
  }

  private getTierRendererDpr(): number {
    return computeTierRendererDpr(this.quality, this.dpr);
  }

  private getTierComposerDpr(): number {
    return computeTierComposerDpr(this.quality, this.dpr, () => this.highResolution());
  }

  private governor(): ResolutionGovernor {
    return (this.resGov ??= new ResolutionGovernor());
  }

  /** High tier's pixel ratio (adaptiveRes): `__isoResForce` if set, else the governor's step, capped by dpr & pixel budget. */
  private highResolution(): number {
    const cap = pixelBudgetCap(this.vw, this.vh, this.dpr);
    const gov = this.governor();
    gov.cap(cap);
    return forcedResolution((globalThis as { __isoResForce?: unknown }).__isoResForce, cap) ?? gov.current();
  }

  /**
   * Once per render(): feeds the frame interval to the governor (high, adaptiveRes on, not forced or held) and
   * resizes once when the resolution to use changed (a governor step, `__isoResForce`, the flag flipped).
   */
  private updateAdaptiveResolution(now: number): void {
    const last = this.lastRenderAt;
    this.lastRenderAt = now;
    const adaptive = this.quality === 'high' && perfOn('adaptiveRes');
    const forced = (globalThis as { __isoResForce?: unknown }).__isoResForce;
    if (adaptive && last !== undefined && !this.resolutionHold && forcedResolution(forced, 2) === null) {
      this.governor().sample(now - last);
    }
    if (this.getTierComposerDpr() !== this.appliedRes) this.resize(this.vw, this.vh, this.dpr);
  }

  /** Bloom size: half the CSS viewport at every resolution step, so the glow keeps its on-screen size. */
  private postfxSizes(): { bloomW: number; bloomH: number } {
    return computePostfxSizes(this.vw, this.vh);
  }

  /** Shadow softness/bias per tier: 4096 PCF r2 on high, 2048 r1.5 on medium (low has no shadows). */
  private applyShadowTierParams(): void {
    const p = computeShadowTierParams(this.quality);
    this.sun.shadow.bias = p.bias;
    this.sun.shadow.normalBias = p.normalBias;
    this.shadowBaseRadius = p.baseRadius;
    this.sun.shadow.radius = this.shadowBaseRadius;
    this.sunDyn.shadow.bias = this.sun.shadow.bias;
    this.sunDyn.shadow.normalBias = this.sun.shadow.normalBias;
  }

  public setQuality(q: Quality3D): void {
    this.quality = q;
    const smSize = q === 'high' ? 4096 : q === 'medium' ? 2048 : 1024;
    this.shadowTierSize = smSize;
    this.sun.shadow.mapSize.set(smSize, smSize);
    this.applyShadowTierParams();
    this.sun.shadow.map?.dispose();
    (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    this.sunDyn.shadow.map?.dispose();
    (this.sunDyn.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    this.dynClearPending = true;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.forceShadowNext = true;
    this.sunbeams?.setQuality(q);
    this.setupComposer();
    this.resize(this.vw, this.vh, this.dpr);
  }

  private setupComposer(): void {
    if (this.composer) {
      const passes = (this.composer as { passes?: Array<{ dispose?: () => void }> }).passes ?? [];
      for (const pass of passes) {
        pass.dispose?.();
      }
      if (this.gtao && !passes.includes(this.gtao)) this.gtao.dispose();
      if (this.bloom && !passes.includes(this.bloom)) this.bloom.dispose();
      this.composer.dispose();
    } else {
      this.gtao?.dispose();
      this.bloom?.dispose();
    }
    this.composer = null;
    this.gtao = null;
    this.bloom = null;
    this.grade = null;
    this.edgeAccent = null;
    this.msaaGuard = null;
    this.lastBloomW = 0;
    this.lastBloomH = 0;
    // Anti-aliasing (postfx/antialias.ts): MSAA scene pass on high, SMAA on medium, canvas MSAA on low. Chosen on
    // every composer rebuild, so `__isoAaForce` set in the console applies with the next setQuality3D(). The low tier
    // has no composer, so the composerAa A/B flag cannot switch the canvas' MSAA off. (`capabilities` is missing on
    // the headless stand-in renderers of the tests.)
    // The scene pass draws into an RGBA16F multisampled renderbuffer, so ask the driver how many samples it really
    // offers for that format (MAX_SAMPLES alone says nothing about half-float): a driver that cannot do it falls back
    // to SMAA instead of drawing a black frame. Stand-in renderers without a GL context keep MAX_SAMPLES.
    let maxSamples = this.renderer.capabilities?.maxSamples ?? 0;
    try {
      const gl = this.renderer.getContext?.() as WebGL2RenderingContext | undefined;
      const fmt = gl && typeof gl.getInternalformatParameter === 'function'
        ? gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
        : null;
      if (fmt) {
        const offered = Array.from(fmt as ArrayLike<number>);
        maxSamples = Math.min(maxSamples, offered.length > 0 ? Math.max(...offered) : 0);
      }
    } catch {
      /* keep MAX_SAMPLES */
    }
    let aaMode: AaMode =
      perfOn('composerAa') || this.quality === 'low'
        ? composerAaMode(this.quality, maxSamples, (globalThis as { __isoAaForce?: unknown }).__isoAaForce, this.msaaDisabled === true)
        : 'off';
    this.aaMode = aaMode;
    this.aaSamples = 0;
    if (this.quality === 'low') return;
    const useGtao = this.quality === 'high';
    const sceneW = Math.max(1, Math.floor(this.vw * this.getTierComposerDpr()));
    const sceneH = Math.max(1, Math.floor(this.vh * this.getTierComposerDpr()));
    // 'msaa': the scene is drawn into the pass' own multisampled target and GTAO reads that target's resolved depth, so
    // the composer's ping-pong targets stay plain (single-sample, no depth texture). Otherwise today's path: RenderPass
    // into the composer targets, which carry the depth texture on high.
    const msaaPass =
      aaMode === 'msaa'
        ? new MsaaRenderPass(
            this.scene,
            this.camera,
            sceneW,
            sceneH,
            Math.min(COMPOSER_MSAA_SAMPLES, maxSamples),
            () => Boolean(this.gtao?.enabled || this.edgeAccent?.enabled),
          )
        : null;
    const composer = !msaaPass
      ? new EffectComposer(this.renderer, makeDepthTarget(sceneW, sceneH))
      : new EffectComposer(this.renderer);
    if (!msaaPass) isolateComposerDepthTargets(composer);
    const scenePass = msaaPass ?? new RenderPass(this.scene, this.camera);
    this.scenePass = scenePass;
    composer.addPass(scenePass);
    const halfW = Math.max(1, Math.floor(this.vw * 0.5));
    const halfH = Math.max(1, Math.floor(this.vh * 0.5));
    const gtaoSz = gtaoSizeFor(this.vw, this.vh, this.getTierComposerDpr(), perfOn('gtaoCrisp'));
    if (useGtao) {
      try {
        const gtao = new SharedDepthGTAOPass(
          this.scene,
          this.camera,
          gtaoSz.w,
          gtaoSz.h,
          msaaPass ? () => msaaPass.target.depthTexture : undefined,
          msaaPass ? () => msaaPass.target.texture : undefined,
          () => this.edgeAccent?.getCompositeParams() ?? null,
        );
        gtao.output = GTAOPass.OUTPUT.Default;
        gtao.blendIntensity = 1.0;
        applyGtaoParams(gtao, perfOn('gtaoCrisp'), gtaoSz.full);
        composer.addPass(gtao);
        this.gtao = gtao;
      } catch {
        this.gtao = null;
      }
    }
    // Depth edge accent after GTAO (on high) or RenderPass (on medium), before bloom; folded into
    // SharedDepthGTAOPass's composite pass when GTAO is enabled, or runs standalone reading the MSAA target
    // (or readBuffer.depthTexture on non-MSAA paths).
    composer.addPass(
      (this.edgeAccent = msaaPass
        ? new EdgeAccentPass(() => msaaPass.target.depthTexture, () => msaaPass.target.texture)
        : new EdgeAccentPass()),
    );
    const bloom = new UnrealBloomPass(new THREE.Vector2(halfW, halfH), 0.35, 0.55, 0.92);
    // [review-fix] Round, soft halos: the stock blur kernels are near-boxes (see bloomBlurCoefficients), which drew a
    // hard square around every tiny bright light at night.
    for (const m of bloom.separableBlurMaterials) {
      const r = (m.defines as Record<string, number>).KERNEL_RADIUS;
      m.uniforms.gaussianCoefficients.value = bloomBlurCoefficients(r);
    }
    composer.addPass(bloom);
    this.bloom = bloom;
    composer.addPass(new OutputPass());
    if (aaMode === 'smaa') {
      // After OutputPass, because SMAA must see the tone-mapped sRGB image, and before the grade, so the grade's
      // dither noise is not smoothed away.
      try {
        composer.addPass(new SMAAPass(sceneW, sceneH));
      } catch {
        // SMAAPass loads its lookup tables through `new Image()`; where that is unavailable (headless) the frame is
        // simply not smoothed, and the stats say so.
        aaMode = 'off';
      }
    }
    const grade = new ShaderPass(GradeShader);
    composer.addPass(grade);
    this.grade = grade;
    this.aaMode = aaMode;
    this.aaSamples = msaaPass ? msaaPass.target.samples : 0;
    // A high-tier MSAA composer is health-checked for its first frames (drawFrame). Medium (only reachable through an
    // explicit `__isoAaForce = 'msaa'`) is not: the guard exists for the tier that ships MSAA.
    this.msaaGuard = msaaPass && this.quality === 'high' ? { pass: msaaPass, framesLeft: MSAA_HEALTH_FRAMES } : null;
    this.composer = composer;
    this.resizeComposer(Math.max(1, this.vw), Math.max(1, this.vh), this.getTierComposerDpr());
  }

  /**
   * Resizes the composer and its passes to exact integer pixels in a single pass, avoiding redundant target
   * reallocations (Bloom keeps half the CSS viewport and does not reallocate when adaptive resolution steps).
   */
  private resizeComposer(vw: number, vh: number, res: number): void {
    if (!this.composer) return;
    const sceneW = Math.max(1, Math.floor(vw * res));
    const sceneH = Math.max(1, Math.floor(vh * res));
    const comp = this.composer as unknown as {
      _width: number;
      _height: number;
      _pixelRatio: number;
      renderTarget1: THREE.WebGLRenderTarget;
      renderTarget2: THREE.WebGLRenderTarget;
      passes: Array<{ setSize?: (w: number, h: number) => void }>;
    };
    comp._width = vw;
    comp._height = vh;
    comp._pixelRatio = res;
    comp.renderTarget1.setSize(sceneW, sceneH);
    comp.renderTarget2.setSize(sceneW, sceneH);
    for (const pass of comp.passes) {
      if (pass === this.gtao || pass === this.bloom) continue;
      pass.setSize?.(sceneW, sceneH);
    }
    this.sizeGtao();
    const ps = this.postfxSizes();
    if (this.bloom && (ps.bloomW !== this.lastBloomW || ps.bloomH !== this.lastBloomH)) {
      this.bloom.setSize(ps.bloomW, ps.bloomH);
      this.lastBloomW = ps.bloomW;
      this.lastBloomH = ps.bloomH;
    }
  }

  /** GTAO targets + denoise follow the composer pixel ratio (full resolution up to 1.25, half above; `gtaoCrisp`). */
  private sizeGtao(): void {
    if (!this.gtao) return;
    const crisp = perfOn('gtaoCrisp');
    const sz = gtaoSizeFor(this.vw, this.vh, this.getTierComposerDpr(), crisp);
    const g = this.gtao as unknown as { width?: number; height?: number };
    if (g.width !== sz.w || g.height !== sz.h) {
      this.gtao.setSize(sz.w, sz.h);
    }
    applyGtaoParams(this.gtao, crisp, sz.full);
  }

  /**
   * Light sharpening in the grade pass after MSAA (postfx/sharpen.ts): strength from the composer's AA mode (or the
   * `__isoAaSharpen` console override), and one texel of the grade's input. Per frame, so the override and the
   * `aaSharpen` A/B flag apply at once.
   */
  public updateAaSharpen(): void {
    if (!this.grade) return;
    const u = this.grade.uniforms;
    // Tuned at 1x: scaled by 1 / resolution on high with adaptiveRes (0.4 at 1x, 0.2 at 2x); an explicit
    // `__isoAaSharpen` is used as given.
    const override = (globalThis as { __isoAaSharpen?: unknown }).__isoAaSharpen;
    const amount = perfOn('aaSharpen') ? aaSharpenAmount(this.aaMode, override) : 0;
    const scaled = typeof override !== 'number' && this.quality === 'high' && perfOn('adaptiveRes');
    u.uSharp.value = scaled ? sharpenAtResolution(amount, this.getTierComposerDpr()) : amount;
    const rb = this.composer?.readBuffer;
    if (rb) (u.uTexel.value as THREE.Vector2).set(1 / Math.max(1, rb.width), 1 / Math.max(1, rb.height));
  }

  /** Per-frame edge accent uniforms (postfx/edgeAccent.ts): zoom and night fades, `edgeAccent` flag, `__isoEdgeAccent`. */
  public updateEdgeAccent(zoom: number, nightVis: number): void {
    if (!this.edgeAccent) return;
    const amount = edgeAccentAmount({
      zoom,
      nightVis,
      override: (globalThis as { __isoEdgeAccent?: unknown }).__isoEdgeAccent,
      enabled: perfOn('edgeAccent'),
    });
    const rb = this.composer?.readBuffer;
    // The band is one screen point wide at every resolution step: neighbours are read `step` render pixels away
    // (2 at Retina 2x), so the accent neither vanishes at 2x nor changes width when the governor steps.
    const step = Math.max(1, Math.round(this.getTierComposerDpr()));
    this.edgeAccent.update(amount, this.camera, (rb?.width ?? 1) / step, (rb?.height ?? 1) / step);
  }

  public resize(vw: number, vh: number, dpr: number): void {
    const nextVw = Math.max(1, vw);
    const nextVh = Math.max(1, vh);
    const nextDpr = Math.max(1, dpr);
    const sizeChanged = nextVw !== this.vw || nextVh !== this.vh;
    this.vw = nextVw;
    this.vh = nextVh;
    this.dpr = nextDpr;
    const rendererDpr = this.getTierRendererDpr();
    // Keep the <canvas> backing store steady across adaptive-resolution steps so setSize never clears the canvas mid-play.
    if (
      this.vw !== this.appliedRendererW ||
      this.vh !== this.appliedRendererH ||
      rendererDpr !== this.appliedRendererDpr
    ) {
      this.renderer.setPixelRatio(rendererDpr);
      this.renderer.setSize(this.vw, this.vh, false);
      this.appliedRendererW = this.vw;
      this.appliedRendererH = this.vh;
      this.appliedRendererDpr = rendererDpr;
    }
    if (sizeChanged || !this.appliedRes) {
      this.forceShadowNext = true; // the fitted shadow window follows the view frustum
    }
    this.appliedRes = this.getTierComposerDpr();
    this.resizeComposer(this.vw, this.vh, this.appliedRes);
  }

  /** Forces every chunk to rebuild on the next frame (e.g. after loading a new world). */
  public invalidateAll(): void {
    this.cancelPendingJob();
    this.chunkWorkerPool?.invalidateAll();
    this.dirtyQueue.length = 0;
    this.dirtyQueueSet.clear();
    this.urgentChunks?.clear();
    this.shotHold.clear();
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i].sig = 0x7fffffff;
      this.chunks[i].built = false;
      this.chunkSigs[i] = 0x7fffffff;
    }
    this.lampPoolsDirty = true;
    this.forceShadowNext = true;
    this.aerialLines?.invalidate();
    this.districtLabels?.invalidate();
  }

  private cancelPendingJob(): void {
    if (!this.pendingJob) return;
    releaseBatches(this.pendingJob.batches);
    for (const m of this.pendingJob.meshes) {
      m.geometry?.dispose();
    }
    this.pendingJob = null;
  }

  /**
   * Keeps a building's picture until the shell that hit it lands. The sim has already rewritten the tile, so without this
   * the chunk would be rebuilt (darker, burning or in ruins) up to 0.4 s before the shell arrives. A chunk that has a shot in
   * the air at one of its buildings reports its old signature (`heldChunkSigs`), so nothing rebuilds it; when the shot
   * lands the chunk goes to the front of the queue. Capped, see `ChunkShotHold`.
   */
  private stepShotHolds(state: WorldState, nowSec: number): void {
    const inAir = pendingBuildingHits(state.effects);
    if (inAir.size === 0 && this.shotHold.size === 0) {
      setHeldChunkSigs(null);
      return;
    }
    const chunks = this.shotChunks;
    chunks.clear();
    for (const key of inAir) chunks.add(chunkIndexOfTile(key % MAP_SIZE, (key / MAP_SIZE) | 0));
    const released = this.shotHold.step(chunks, nowSec, (idx) => {
      const e = this.chunks[idx];
      return e && e.built ? e.sig : undefined;
    });
    setHeldChunkSigs(this.shotHold.sigs);
    for (const idx of released) this.enqueueChunk(idx, true);
  }

  /**
   * Rebuilds a chunk even though its tile signature is unchanged (its content depends on something outside the
   * signature halo, e.g. a scenic stream re-traced from an edit in another chunk). The old meshes stay up until
   * the rebuild lands.
   */
  private forceChunkRebuild(idx: number): void {
    const entry = this.chunks[idx];
    if (!entry) return;
    // A job for this chunk that already emitted its terrain used the old data: make it re-queue on completion.
    const job = this.pendingJob;
    if (job && job.idx === idx && job.stage > 0) job.sig = 0x7fffffff;
    this.chunkWorkerPool?.invalidateChunk(idx);
    if (!entry.built) return; // unbuilt chunks are queued and built from scratch anyway
    this.shotHold.release(idx); // a chunk that must be rebuilt anyway does not also wait for a shell
    entry.sig = 0x7fffffff;
    this.chunkSigs[idx] = 0x7fffffff;
    this.enqueueChunk(idx, true);
  }

  private enqueueChunk(idx: number, priority = false): void {
    if (!this.dirtyQueueSet.has(idx)) {
      this.dirtyQueueSet.add(idx);
      if (priority) {
        this.dirtyQueue.unshift(idx);
      } else {
        this.dirtyQueue.push(idx);
      }
    } else if (priority) {
      const pos = this.dirtyQueue.indexOf(idx);
      if (pos > 0) {
        this.dirtyQueue.splice(pos, 1);
        this.dirtyQueue.unshift(idx);
      }
    }
  }

  private disposeGroup(group: THREE.Group): void {
    for (const child of group.children) {
      const m = child as THREE.Mesh;
      m.geometry?.dispose();
    }
    group.clear();
  }

  /** The height a sim unit is drawn at, in view or not (DynamicLayer3D). */
  public unitDrawnHeight(tiles: Tile[][], u: UnitAgent): number {
    return this.dynamic.unitDrawnHeight(tiles, u);
  }

  /** Ride: where a transit or aerial line's vehicle was in the last frame, drawn or not (DynamicLayer3D). */
  public lineVehiclePose(lineId: string, vehicleIdx: number): LinePose | null {
    return this.dynamic.lineVehiclePose(lineId, vehicleIdx);
  }

  public setLineBuilderOverlay(ov: LineBuilderPreviewState | null): void {
    this.lineBuilderOverlay = ov;
  }

  public dispose(): void {
    // [review-fix] X: optional so a headless mock (Object.create(Renderer3D.prototype) in tests) that skips the constructor can still dispose
    this.canvas?.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas?.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.districtLabels?.dispose(); // [feat-district-identity]
    this.aerialLines?.dispose();
    this.lineBuilderPreview3d?.dispose();
    this.unsubscribeCatalogPacks?.();
    this.unsubscribeCatalogPacks = null;
    this.cancelPendingJob();
    this.chunkWorkerPool?.dispose();
    this.chunkWorkerPool = null;
    this.dirtyQueue.length = 0;
    this.dirtyQueueSet.clear();
    this.urgentChunks?.clear();
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastSeason = null;
    this.lastClimate = null;
    this.lastSnowy = null;
    if (this.composer) {
      const passes = (this.composer as { passes?: Array<{ dispose?: () => void }> }).passes ?? [];
      for (const pass of passes) {
        pass.dispose?.();
      }
      if (this.gtao && !passes.includes(this.gtao)) this.gtao.dispose();
      if (this.bloom && !passes.includes(this.bloom)) this.bloom.dispose();
      this.composer.dispose();
      this.composer = null;
      this.gtao = null;
      this.bloom = null;
      this.grade = null;
      this.edgeAccent = null;
    } else {
      this.gtao?.dispose();
      this.bloom?.dispose();
      this.gtao = null;
      this.bloom = null;
      this.grade = null;
      this.edgeAccent = null;
    }
    this.skyTex.dispose();
    for (const c of this.chunks) {
      this.disposeGroup(c.group);
    }
    this.dynamic.dispose();
    this.weather.dispose();
    this.nightSky?.dispose();
    this.seasonalParticles?.dispose();
    this.sunbeams?.dispose();
    this.streetGlow?.dispose();
    this.lampPoolMesh.geometry.dispose();
    (this.lampPoolMesh.material as THREE.Material).dispose();
    if (this.lampPoolMesh instanceof THREE.InstancedMesh) this.lampPoolMesh.dispose();
    this.miracleTileMesh.geometry.dispose();
    (this.miracleTileMesh.material as THREE.Material).dispose();
    if (this.miracleTileMesh instanceof THREE.InstancedMesh) this.miracleTileMesh.dispose();
    this.miracleRingMesh.geometry.dispose();
    (this.miracleRingMesh.material as THREE.Material).dispose();
    if (this.miracleRingMesh instanceof THREE.InstancedMesh) this.miracleRingMesh.dispose();
    this.floodWaterMesh?.geometry.dispose();
    (this.floodWaterMesh?.material as THREE.Material | undefined)?.dispose();
    if (this.floodWaterMesh instanceof THREE.InstancedMesh) this.floodWaterMesh.dispose();
    this.floodWaterTilesRef = null;
    this.floodWaterNeighborsAttr = null;
    this.floodWaterWaterNeighborsAttr = null;
    this.floodWaterCornersAttr = null;
    this.sun.shadow.map?.dispose();
    (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    this.sunDyn.shadow.map?.dispose();
    (this.sunDyn.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    this.envRenderTarget?.dispose();
    this.envRenderTarget = null;
    this.scene.environment?.dispose();
    this.scene.environment = null;
    this.renderer.dispose();
  }

  private buildChunk(state: WorldState, idx: number, season: Season, snowyWinter: boolean): void {
    const cx = idx % CHUNKS_PER_SIDE;
    const cy = Math.floor(idx / CHUNKS_PER_SIDE);
    const entry = this.chunks[idx];
    this.disposeGroup(entry.group);
    entry.bounds.makeEmpty();
    const batches = makeBatches();
    const ctx: ChunkBuildContext = {
      state,
      tiles: state.tiles,
      mesh: getTerrainMeshCache(),
      x0: cx * CHUNK,
      y0: cy * CHUNK,
      x1: (cx + 1) * CHUNK,
      y1: (cy + 1) * CHUNK,
      season,
      batches,
      snowyWinter,
      dynamicDrawbridgeLeaves: true,
    };
    for (const b of BUILDERS) {
      try {
        b(ctx);
      } catch (err) {
        console.warn('[3D] chunk builder failed', err);
      }
    }
    const add = (m: THREE.Mesh | null): void => {
      if (m) {
        entry.group.add(m);
        if (m.geometry.boundingBox) entry.bounds.union(m.geometry.boundingBox);
      }
    };
    add(tagTerrain(batches.ground.toMesh(getTerrainMaterial(), false, true)));
    add(batches.solid.toMesh(getStdMaterial(), true, true));
    add(batches.emissive.toMesh(getEmissiveMaterial(), true, true, true, true));
    add(batches.glass.toMesh(getGlassMaterial(), true, true, true, true));
    add(batches.metal.toMesh(getMetalMaterial(), true, true));
    add(beamMesh(batches));
    add(flagMesh(batches));
    add(tagTerrain(batches.water.toMesh(getWaterMaterial(), false, true, true)));
    add(tagLod(batches.treeNear?.toMesh(getTreeMaterial(), true, true, true) ?? null, 'near'));
    add(tagLod(batches.treeFar?.toMesh(getStdMaterial(), true, true) ?? null, 'far'));
    releaseBatches(batches);
    entry.built = true;
  }

  private getActiveWorkerPool(): ChunkWorkerPool | null {
    if (!chunkWorkerOn()) {
      if (this.chunkWorkerPool) {
        const pending = this.chunkWorkerPool.getPendingChunkIndices();
        this.chunkWorkerPool.dispose();
        this.chunkWorkerPool = null;
        for (let i = 0; i < pending.length; i++) {
          this.enqueueChunk(pending[i], false);
        }
      }
      return null;
    }
    if (!this.chunkWorkerPool) {
      const pool = new ChunkWorkerPool();
      pool.onJobFailed = (idx: number) => this.enqueueChunk(idx, false);
      this.chunkWorkerPool = pool;
    }
    return this.chunkWorkerPool.isAvailable() ? this.chunkWorkerPool : null;
  }

  private applyEncodedChunk(idx: number, sig: number, encoded: EncodedChunkBatches): void {
    const entry = this.chunks[idx];
    this.disposeGroup(entry.group);
    entry.bounds.makeEmpty();
    const wrap = (
      key: keyof EncodedChunkBatches,
      material: THREE.Material,
      castShadow: boolean,
      receiveShadow: boolean,
      tag?: 'terrain' | 'near' | 'far'
    ): void => {
      const enc = encoded[key];
      if (!enc) return;
      const g = decodeBatchToGeometry(enc);
      const m = new THREE.Mesh(g, material);
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      if (tag === 'terrain') tagTerrain(m);
      else if (tag === 'near' || tag === 'far') tagLod(m, tag);
      entry.group.add(m);
      if (g.boundingBox) entry.bounds.union(g.boundingBox);
    };
    wrap('ground', getTerrainMaterial(), false, true, 'terrain');
    wrap('solid', getStdMaterial(), true, true);
    wrap('emissive', getEmissiveMaterial(), true, true);
    wrap('glass', getGlassMaterial(), true, true);
    wrap('metal', getMetalMaterial(), true, true);
    wrap('beam', getBeamMaterial(), false, false);
    wrap('flag', getFlagMaterial(), true, false, 'near');
    wrap('water', getWaterMaterial(), false, true, 'terrain');
    wrap('treeNear', getTreeMaterial(), true, true, 'near');
    wrap('treeFar', getStdMaterial(), true, true, 'far');
    entry.sig = sig;
    this.chunkSigs[idx] = sig;
    entry.built = true;
  }

  private dispatchWorkerChunks(
    pool: ChunkWorkerPool,
    state: WorldState,
    season: Season,
    snowy: boolean,
    dSigs: DistrictSigMap
  ): void {
    if (!pool.canDispatch() || this.dirtyQueue.length === 0) return;
    const g = globalThis as { __perfAB?: PerfAB; __bldgLod?: boolean };
    const perfAB = g.__perfAB ? { ...g.__perfAB } : undefined;
    const bldgLod = g.__bldgLod;
    while (pool.canDispatch() && this.dirtyQueue.length > 0) {
      const cand = this.dirtyQueue.shift()!;
      this.dirtyQueueSet.delete(cand);
      const cx = cand % CHUNKS_PER_SIDE;
      const cy = Math.floor(cand / CHUNKS_PER_SIDE);
      const sig = computeChunkSignature(state.tiles, cx, cy, dSigs);
      if (this.chunks[cand].built && this.chunks[cand].sig === sig) continue;
      if (
        !pool.dispatch({
          idx: cand,
          sig,
          season,
          snowyWinter: snowy,
          dynamicDrawbridgeLeaves: true,
          perfAB,
          bldgLod,
        })
      ) {
        this.enqueueChunk(cand, true);
        break;
      }
    }
  }

  private stepPendingJob(state: WorldState, mesh: TerrainMeshCache, job: PendingChunkJob): boolean {
    const cx = job.idx % CHUNKS_PER_SIDE;
    const cy = Math.floor(job.idx / CHUNKS_PER_SIDE);
    const x0 = cx * CHUNK;
    const x1 = (cx + 1) * CHUNK;
    const cy0 = cy * CHUNK;
    const cy1 = (cy + 1) * CHUNK;
    const s = job.stage;

    if (s === 0) {
      const ctx: ChunkBuildContext = {
        state,
        tiles: state.tiles,
        mesh,
        x0,
        y0: cy0,
        x1,
        y1: cy1,
        season: job.season,
        batches: job.batches,
        snowyWinter: job.snowyWinter,
      };
      for (const b of [buildTerrainChunk, buildWaterChunk]) {
        try {
          b(ctx);
        } catch (err) {
          console.warn('[3D] chunk builder failed', err);
        }
      }
      job.stage = 1;
      return false;
    }

    if (s >= 1 && s < ROADS_STAGE_START) {
      const slice = s - 1;
      const rowsPerSlice = CHUNK / VEG_SLICES;
      const y0 = cy0 + slice * rowsPerSlice;
      const ctx: ChunkBuildContext = {
        state,
        tiles: state.tiles,
        mesh,
        x0,
        y0,
        x1,
        y1: y0 + rowsPerSlice,
        season: job.season,
        batches: job.batches,
        snowyWinter: job.snowyWinter,
      };
      try {
        buildVegetationChunk(ctx);
      } catch (err) {
        console.warn('[3D] vegetation slice failed', err);
      }
      job.stage = s + 1;
      return false;
    }

    if (s >= ROADS_STAGE_START && s < BLDG_STAGE_START) {
      const row = s - ROADS_STAGE_START;
      const ctx: ChunkBuildContext = {
        state,
        tiles: state.tiles,
        mesh,
        x0,
        y0: cy0 + row,
        x1,
        y1: cy0 + row + 1,
        season: job.season,
        batches: job.batches,
        snowyWinter: job.snowyWinter,
        dynamicDrawbridgeLeaves: true,
      };
      try {
        buildRoadsChunk(ctx);
      } catch (err) {
        console.warn('[3D] roads slice failed', err);
      }
      job.stage = s + 1;
      return false;
    }

    if (s >= BLDG_STAGE_START && s < MESH_STAGE_START) {
      const sliceIdx = s - BLDG_STAGE_START;
      const row = sliceIdx >> 1;
      const half = sliceIdx & 1;
      const midX = x0 + (CHUNK >> 1);
      const ctx: ChunkBuildContext = {
        state,
        tiles: state.tiles,
        mesh,
        x0: half === 0 ? x0 : midX,
        y0: cy0 + row,
        x1: half === 0 ? midX : x1,
        y1: cy0 + row + 1,
        season: job.season,
        batches: job.batches,
        snowyWinter: job.snowyWinter,
      };
      try {
        buildBuildingsChunk(ctx);
      } catch (err) {
        console.warn('[3D] buildings slice failed', err);
      }
      job.stage = s + 1;
      return false;
    }

    const meshStage = s - MESH_STAGE_START;
    let m: THREE.Mesh | null = null;
    if (meshStage === 0) m = tagTerrain(job.batches.ground.toMesh(getTerrainMaterial(), false, true));
    else if (meshStage === 1) m = job.batches.solid.toMesh(getStdMaterial(), true, true);
    else if (meshStage === 2) m = job.batches.emissive.toMesh(getEmissiveMaterial(), true, true, true, true);
    else if (meshStage === 3) m = job.batches.glass.toMesh(getGlassMaterial(), true, true, true, true);
    else if (meshStage === 4) m = job.batches.metal.toMesh(getMetalMaterial(), true, true);
    else if (meshStage === 5) m = tagTerrain(job.batches.water.toMesh(getWaterMaterial(), false, true, true));
    else if (meshStage === 6) m = tagLod(job.batches.treeNear?.toMesh(getTreeMaterial(), true, true, true) ?? null, 'near');
    else if (meshStage === 7) m = tagLod(job.batches.treeFar?.toMesh(getStdMaterial(), true, true) ?? null, 'far');

    if (m) {
      job.meshes.push(m);
      if (m.geometry.boundingBox) job.bounds.union(m.geometry.boundingBox);
    }

    if (meshStage >= 7) {
      // Beams and flags are a handful of triangles per chunk, so they share the last stage.
      const beams = beamMesh(job.batches);
      if (beams) {
        job.meshes.push(beams);
        if (beams.geometry.boundingBox) job.bounds.union(beams.geometry.boundingBox);
      }
      const flags = flagMesh(job.batches);
      if (flags) {
        job.meshes.push(flags);
        if (flags.geometry.boundingBox) job.bounds.union(flags.geometry.boundingBox);
      }
      releaseBatches(job.batches);
      job.stage = MESH_STAGE_START + 8;
      return true;
    }
    job.stage = s + 1;
    return false;
  }

  private syncChunks(state: WorldState, season: Season, now: number, target: THREE.Vector3, forceSnowy = false): number {
    const t0 = performance.now();
    this._rebuiltIdx.length = 0;
    const mesh = getTerrainMeshCache();
    const prevState = this.lastStateRef;
    const stateOrTilesChanged = prevState !== state || this.lastTilesRef !== state.tiles;
    const snowy = forceSnowy || typeof state.getSnowyWinter !== 'function' || state.getSnowyWinter();
    const climate: WorldClimate = state.climate ?? 'temperate';
    const seasonChanged = this.lastSeason !== season || this.lastSnowy !== snowy || this.lastClimate !== climate;
    if (stateOrTilesChanged) {
      mesh.invalidate();
      this.lastStateRef = state;
      this.lastTilesRef = state.tiles;
    }
    mesh.rebuildIfNeeded(
      state.tiles,
      state.renderDirtyVersion,
      state.dirtyTileCoords,
      state.dirtyTileOverflow,
      state.renderFullDirtyVersion,
      state.dirtyTileSeqBase
    );
    if (stateOrTilesChanged || seasonChanged) {
      this.lastSeason = season;
      this.lastSnowy = snowy;
      this.lastClimate = climate;
      if (prevState !== null || seasonChanged) {
        this.invalidateAll();
      }
      this.dirtySync.lastDirtyVersion = -1;
      this.dirtySync.lastFullDirtyVersion = -1;
      this.dirtySync.lastDirtyArrLen = 0;
      this.dirtySync.lastDirtySeqBase = undefined;
      this.scanCursor = 0;
    }
    // Scenic & dynamic mountain streams re-traced during an earlier chunk build: rebuild every other chunk whose share changed.
    // (After invalidateAll every chunk rebuilds anyway; draining still clears the list.)
    for (const idx of takeStreamDirtyChunks()) this.forceChunkRebuild(idx);
    for (const idx of takeMountainStreamDirtyChunks()) this.forceChunkRebuild(idx);
    // Ground rail grading (render/railGrade.ts) moved terrain vertices outside the edited tiles' chunks.
    const gradeDirty = mesh.takeGradeDirtyChunks();
    for (const idx of gradeDirty) this.forceChunkRebuild(idx);
    this.stepShotHolds(state, now);

    const allBuilt = this.chunks.every((c) => c.built);
    const dSigs = districtSigMap(state.districts);
    let maxEra = 1;
    for (let i = 0; i < state.civs.length; i++) {
      if (state.civs[i].era > maxEra) maxEra = state.civs[i].era;
    }
    ensurePacksForWorld(state.districts, maxEra);
    const workerPool = this.getActiveWorkerPool();
    if (workerPool) {
      workerPool.loadCatalogPacks(getLoadedPackIds());
    }
    let workerSyncedThisFrame = false;
    if (workerPool) {
      for (const idx of workerPool.takeStreamDirtyChunks()) this.forceChunkRebuild(idx);
    }
    let rebuilt = 0;

    if (!allBuilt) {
      let queuedNew = false;
      for (let i = 0; i < this.chunks.length; i++) {
        const entry = this.chunks[i];
        if (entry.built) continue;
        const cx = i % CHUNKS_PER_SIDE;
        const cy = Math.floor(i / CHUNKS_PER_SIDE);
        this._padBox.min.set(cx * CHUNK - 4, -2, cy * CHUNK - 4);
        this._padBox.max.set((cx + 1) * CHUNK + 4, 14, (cy + 1) * CHUNK + 4);
        if (this._frustum.intersectsBox(this._padBox)) {
          workerPool?.invalidateChunk(i);
          entry.sig = computeChunkSignature(state.tiles, cx, cy, dSigs) /* [review-fix] L1 */;
          this.chunkSigs[i] = entry.sig;
          this.buildChunk(state, i, season, snowy);
          this._rebuiltIdx.push(i);
          rebuilt++;
        } else if (!this.dirtyQueueSet.has(i) && this.pendingJob?.idx !== i && !workerPool?.isChunkPending(i)) {
          this.enqueueChunk(i);
          queuedNew = true;
        }
      }
      if (queuedNew && this.dirtyQueue.length > 1) {
        this.dirtyQueue.sort((a, b) => {
          const ax = (a % CHUNKS_PER_SIDE + 0.5) * CHUNK - target.x;
          const az = (Math.floor(a / CHUNKS_PER_SIDE) + 0.5) * CHUNK - target.z;
          const bx = (b % CHUNKS_PER_SIDE + 0.5) * CHUNK - target.x;
          const bz = (Math.floor(b / CHUNKS_PER_SIDE) + 0.5) * CHUNK - target.z;
          return ax * ax + az * az - (bx * bx + bz * bz);
        });
      }
      if (this.dirtySync.lastDirtyVersion === -1) {
        if (workerPool) {
          workerPool.syncWorld(state, stateOrTilesChanged);
          workerSyncedThisFrame = true;
        }
        // Every chunk is about to be built from the current tiles, so the pending dirty entries are already covered.
        state.trimRenderDirtyTiles();
        workerPool?.noteDirtyTilesTrimmed(state);
        this.dirtySync.lastDirtyVersion = state.renderDirtyVersion;
        this.dirtySync.lastFullDirtyVersion = state.renderFullDirtyVersion;
        this.dirtySync.lastDirtyArrLen = 0;
        this.dirtySync.lastDirtySeqBase = state.dirtyTileSeqBase;
      }
      if (rebuilt > 0) {
        if (workerPool) {
          if (!workerSyncedThisFrame) {
            workerPool.syncWorld(state);
            workerSyncedThisFrame = true;
          }
          this.dispatchWorkerChunks(workerPool, state, season, snowy, dSigs);
        }
        this.lastBuildMs = performance.now() - t0;
        this.lampPoolsDirty = true;
        return rebuilt;
      }
    }

    const isChunkInView = (idx: number): boolean => {
      const cx = idx % CHUNKS_PER_SIDE;
      const cy = Math.floor(idx / CHUNKS_PER_SIDE);
      this._padBox.min.set(cx * CHUNK - 4, -2, cy * CHUNK - 4);
      this._padBox.max.set((cx + 1) * CHUNK + 4, 14, (cy + 1) * CHUNK + 4);
      return this._frustum.intersectsBox(this._padBox);
    };

    const isInteractive = this.interactiveCommitPending;
    if (state.renderDirtyVersion !== this.dirtySync.lastDirtyVersion) {
      for (let i = 0; i < this.chunks.length; i++) {
        this.chunkSigs[i] = this.chunks[i].sig;
      }
      const { chunks, fullScan, hasRoadRailDirty, roadRailChunks } = collectChunksToEnqueueOnDirty(
        this.dirtySync,
        state,
        this.chunkSigs
      );
      if (workerPool) {
        workerPool.syncWorld(state);
        workerSyncedThisFrame = true;
      }
      // Consumed: empty the list so it never fills up (it used to be cleared only on a season change).
      state.trimRenderDirtyTiles();
      workerPool?.noteDirtyTilesTrimmed(state);
      this.dirtySync.lastDirtyArrLen = 0;
      this.dirtySync.lastDirtySeqBase = state.dirtyTileSeqBase;
      const changedChunks: number[] = [];
      for (let i = 0; i < chunks.length; i++) {
        const idx = chunks[i];
        const entry = this.chunks[idx];
        const cx = idx % CHUNKS_PER_SIDE;
        const cy = Math.floor(idx / CHUNKS_PER_SIDE);
        const sig = computeChunkSignature(state.tiles, cx, cy, dSigs) /* [review-fix] L1 */;
        if (entry.built && this.pendingJob?.idx !== idx && !workerPool?.isChunkPending(idx) && entry.sig === sig) continue;
        changedChunks.push(idx);
      }
      const plan = planDirtyChunkPriorities(
        changedChunks,
        isChunkInView,
        isInteractive,
        Boolean(hasRoadRailDirty),
        target.x,
        target.z,
        roadRailChunks
      );
      for (let i = 0; i < plan.background.length; i++) this.enqueueChunk(plan.background[i], false);
      for (let i = 0; i < plan.priority.length; i++) this.enqueueChunk(plan.priority[i], true);
      for (let i = 0; i < plan.urgent.length; i++) {
        const idx = plan.urgent[i];
        this.urgentChunks.add(idx);
        this.enqueueChunk(idx, true);
      }
      if (isInteractive && gradeDirty.length > 0) {
        for (const idx of gradeDirty) {
          if (isChunkInView(idx)) {
            this.urgentChunks.add(idx);
            this.enqueueChunk(idx, true);
          }
        }
      }
      if (fullScan) {
        this.lastSigCheck = -1;
      }
    }
    this.interactiveCommitPending = false;

    // Incremental round-robin signature scan (queues any drifted chunks without blocking)
    if (allBuilt) {
      const scanCount = this.lastSigCheck < 0 ? 4 : 1;
      this.lastSigCheck = now;
      for (let step = 0; step < scanCount; step++) {
        const i = this.scanCursor;
        this.scanCursor = (this.scanCursor + 1) % this.chunks.length;
        const cx = i % CHUNKS_PER_SIDE;
        const cy = Math.floor(i / CHUNKS_PER_SIDE);
        const sig = computeChunkSignature(state.tiles, cx, cy, dSigs) /* [review-fix] L1 */;
        if (this.chunks[i].sig !== sig) {
          this.enqueueChunk(i);
        }
      }
    }

    // Urgent in-view atomic chunk flush for interactive/road edits (bypasses 1-chunk/frame ceiling).
    const INTERACTIVE_PRECHECK_MS = 36;
    const INTERACTIVE_BUDGET_MS = 55;
    if (this.urgentChunks.size > 0) {
      if (this.pendingJob) {
        const pIdx = this.pendingJob.idx;
        if (this.urgentChunks.has(pIdx)) {
          this.cancelPendingJob();
        } else {
          this.enqueueChunk(pIdx, false);
          this.cancelPendingJob();
        }
      }
      const urgentList = Array.from(this.urgentChunks);
      if (urgentList.length > 1) {
        urgentList.sort((a, b) => {
          const ax = (a % CHUNKS_PER_SIDE + 0.5) * CHUNK - target.x;
          const az = (Math.floor(a / CHUNKS_PER_SIDE) + 0.5) * CHUNK - target.z;
          const bx = (b % CHUNKS_PER_SIDE + 0.5) * CHUNK - target.x;
          const bz = (Math.floor(b / CHUNKS_PER_SIDE) + 0.5) * CHUNK - target.z;
          return ax * ax + az * az - (bx * bx + bz * bz);
        });
      }
      for (let i = 0; i < urgentList.length; i++) {
        if (rebuilt > 0 && performance.now() - t0 >= INTERACTIVE_PRECHECK_MS) break;
        const idx = urgentList[i];
        this.urgentChunks.delete(idx);
        if (this.dirtyQueueSet.delete(idx)) {
          const qPos = this.dirtyQueue.indexOf(idx);
          if (qPos >= 0) this.dirtyQueue.splice(qPos, 1);
        }
        const entry = this.chunks[idx];
        const cx = idx % CHUNKS_PER_SIDE;
        const cy = Math.floor(idx / CHUNKS_PER_SIDE);
        const sig = computeChunkSignature(state.tiles, cx, cy, dSigs) /* [review-fix] L1 */;
        if (entry.built && entry.sig === sig) continue;
        workerPool?.invalidateChunk(idx);
        entry.sig = sig;
        this.chunkSigs[idx] = sig;
        this.buildChunk(state, idx, season, snowy);
        this._rebuiltIdx.push(idx);
        rebuilt++;
        this.lampPoolsDirty = true;
        if (performance.now() - t0 >= INTERACTIVE_BUDGET_MS) break;
      }
    }

    // Time-sliced incremental chunk rebuild within budget (skip if urgent chunks remain so Frame 1 finishes fast and Frame 2 drains urgentChunks)
    const budgetMs = allBuilt
      ? (isInteractive && rebuilt === 0 ? INTERACTIVE_BUDGET_MS : SLICE_BUDGET_MS)
      : INITIAL_SLICE_BUDGET_MS;
    let didWork = false;
    if (workerPool && this.urgentChunks.size === 0) {
      if (this.pendingJob) {
        const pIdx = this.pendingJob.idx;
        this.cancelPendingJob();
        this.enqueueChunk(pIdx, true);
      }
      if (!workerSyncedThisFrame) {
        workerPool.syncWorld(state);
        workerSyncedThisFrame = true;
      }
      while (workerPool.completedCount() > 0 && (performance.now() - t0 < budgetMs || !didWork)) {
        const res = workerPool.shiftCompleted();
        if (!res) break;
        const cx = res.idx % CHUNKS_PER_SIDE;
        const cy = Math.floor(res.idx / CHUNKS_PER_SIDE);
        const curSig = computeChunkSignature(state.tiles, cx, cy, dSigs);
        if (curSig !== res.sig) {
          const entry = this.chunks[res.idx];
          if (!entry.built || entry.sig !== curSig) this.enqueueChunk(res.idx);
          continue;
        }
        didWork = true;
        this.applyEncodedChunk(res.idx, res.sig, res.batches);
        this._rebuiltIdx.push(res.idx);
        rebuilt++;
        this.lampPoolsDirty = true;
      }
      this.dispatchWorkerChunks(workerPool, state, season, snowy, dSigs);
      this.lastBuildMs = didWork || rebuilt > 0 ? performance.now() - t0 : 0;
      return rebuilt;
    }
    while (
      this.urgentChunks.size === 0 &&
      (performance.now() - t0 < budgetMs || (!didWork && rebuilt === 0 && performance.now() - t0 < budgetMs * 1.35))
    ) {
      if (!this.pendingJob) {
        let nextIdx = -1;
        let nextSig = 0;
        while (this.dirtyQueue.length > 0) {
          const cand = this.dirtyQueue.shift()!;
          this.dirtyQueueSet.delete(cand);
          const cx = cand % CHUNKS_PER_SIDE;
          const cy = Math.floor(cand / CHUNKS_PER_SIDE);
          const sig = computeChunkSignature(state.tiles, cx, cy, dSigs) /* [review-fix] L1 */;
          if (!this.chunks[cand].built || this.chunks[cand].sig !== sig) {
            nextIdx = cand;
            nextSig = sig;
            break;
          }
        }
        if (nextIdx < 0) break;
        this.pendingJob = {
          idx: nextIdx,
          sig: nextSig,
          season,
          snowyWinter: snowy,
          batches: makeBatches(),
          meshes: [],
          bounds: new THREE.Box3(),
          stage: 0,
        };
      }

      const job = this.pendingJob;
      // If we are about to run a heavy toMesh('solid'|'emissive') stage after spending > 0.5ms, yield to next frame
      const meshStage = job.stage - MESH_STAGE_START;
      if (
        !isInteractive &&
        performance.now() - t0 > budgetMs * 0.55 &&
        ((meshStage === 1 && job.batches.solid.totalVertexCount > 15000) ||
          (meshStage === 2 && job.batches.emissive.totalVertexCount > 12000) ||
          (meshStage === 6 && (job.batches.treeNear?.vertexCount ?? 0) > 15000))
      ) {
        break;
      }

      didWork = true;
      const done = this.stepPendingJob(state, mesh, job);
      if (done) {
        const entry = this.chunks[job.idx];
        this.disposeGroup(entry.group);
        for (const m of job.meshes) {
          entry.group.add(m);
        }
        entry.bounds.copy(job.bounds);
        entry.sig = job.sig;
        this.chunkSigs[job.idx] = job.sig;
        entry.built = true;
        this.pendingJob = null;
        this._rebuiltIdx.push(job.idx);
        rebuilt++;
        this.lampPoolsDirty = true;
        // Re-check if tiles changed while slicing this chunk
        const cx = job.idx % CHUNKS_PER_SIDE;
        const cy = Math.floor(job.idx / CHUNKS_PER_SIDE);
        if (computeChunkSignature(state.tiles, cx, cy, dSigs) /* [review-fix] L1 */ !== entry.sig) {
          this.enqueueChunk(job.idx);
        }
        if (allBuilt && performance.now() - t0 >= budgetMs) break;
      }
    }

    this.lastBuildMs = didWork || rebuilt > 0 ? performance.now() - t0 : 0;
    return rebuilt;
  }

  /** Rewrites the 1×N sky gradient texture only when the (quantised) colours change. */
  private updateSkyTexture(top: THREE.Color, horizon: THREE.Color, nightVis = 0): void {
    const tr = top.r, tg = top.g, tb = top.b;
    const atmo = perfOn('atmoGlow') ? nightVis : 0;
    const glowBucket = atmo > 0.3 ? Math.round(atmo * 20) : 0;
    const key = `${Math.round(tr * 255)},${Math.round(tg * 255)},${Math.round(tb * 255)}|${Math.round(horizon.r * 255)},${Math.round(horizon.g * 255)},${Math.round(horizon.b * 255)}|${glowBucket}`;
    if (key === this.lastSkyKey) return;
    this.lastSkyKey = key;
    // THREE.Color holds linear values; the texture is tagged sRGB, so encode per texel.
    const c = this._cC;
    for (let i = 0; i < SKY_TEX_H; i++) {
      const f = i / (SKY_TEX_H - 1);
      const t = Math.pow(f, 0.8); // 0 = bottom (horizon) .. 1 = top
      c.setRGB(
        horizon.r + (tr - horizon.r) * t,
        horizon.g + (tg - horizon.g) * t,
        horizon.b + (tb - horizon.b) * t
      );
      if (atmo > 0.3 && f < 0.25) {
        const glow = Math.pow(1 - f, 4) * atmo * 0.14;
        c.lerp(_nightHorizonGlow, glow);
      }
      const o = i * 4;
      this.skyData[o] = Math.round(THREE.MathUtils.clamp(linToSrgb(c.r), 0, 1) * 255);
      this.skyData[o + 1] = Math.round(THREE.MathUtils.clamp(linToSrgb(c.g), 0, 1) * 255);
      this.skyData[o + 2] = Math.round(THREE.MathUtils.clamp(linToSrgb(c.b), 0, 1) * 255);
      this.skyData[o + 3] = 255;
    }
    this.skyTex.needsUpdate = true;
  }

  private updateLighting(
    dayTime: number,
    season: Season,
    target: THREE.Vector3,
    rot: number,
    halfH: number,
    viewYaw: number,
    zoom: number
  ): number {
    const env = computeEnvironmentLightingInto((this.envRaw ??= createEnvironmentLightingRaw()), dayTime, season, this.quality, rot, halfH, viewYaw, zoom);
    const nf = env.nightFactor;
    setMaterialsNightFactor(nf);
    setMaterialsDayTime(env.mod);

    this._sunFwd.copy(env.sunDirection);
    this._sunRight.crossVectors(_UP, this._sunFwd).normalize();
    this._sunUp.crossVectors(this._sunFwd, this._sunRight);

    const dist = 180;
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this._sunFwd, dist);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();

    this.sun.color.copy(env.sunColor);
    this.sun.intensity = env.sunIntensity;
    this.hemi.color.copy(env.hemiSkyColor);
    this.hemi.groundColor.copy(env.hemiGroundColor);
    this.hemi.intensity = env.hemiIntensity;
    this.nightAmbient.color.copy(env.nightAmbientColor);
    this.nightAmbient.intensity = env.nightAmbientIntensity;
    this.scene.environmentIntensity = env.environmentIntensity;
    this.renderer.toneMappingExposure = env.exposure;

    this.updateSkyTexture(env.skyTopColor, env.skyHorizonColor, env.weights.nightVis);
    this.fog.color.copy(env.fogColor);
    this.fog.near = env.fogNear;
    this.fog.far = env.fogFar;
    setMaterialsSkyColor(env.reflectColor);
    setMaterialsMoon(env.sunDirection.x, env.sunDirection.y, env.sunDirection.z, env.grade.uMoonlit);
    setMaterialsHaze(env.hazeWide);

    this.applyPostFxEnv(env);

    this.lastLighting = env;
    return nf;
  }

  private applyPostFxEnv(env: EnvironmentLightingRaw): void {
    if (this.grade) {
      const u = this.grade.uniforms;
      u.uSat.value = env.grade.uSat;
      u.uContrast.value = env.grade.uContrast;
      (u.uShadowTint.value as THREE.Color).copy(env.grade.uShadowTint);
      u.uShadowAmt.value = env.grade.uShadowAmt;
      (u.uHighTint.value as THREE.Color).copy(env.grade.uHighTint);
      u.uHighAmt.value = env.grade.uHighAmt;
      u.uVignette.value = env.grade.uVignette;
      u.uLift.value = env.grade.uLift;
      u.uNight.value = env.grade.uNight;
      u.uGold.value = env.grade.uGold;
      u.uDawn.value = env.grade.uDawn;
      u.uMoonlit.value = env.grade.uMoonlit;
      u.uDusk.value = env.grade.uDusk;
      u.uAtmoGlow.value = perfOn('atmoGlow') ? 1 : 0;
      const cE = this.camera.matrixWorld.elements;
      const sx = this._sunFwd.x * cE[0] + this._sunFwd.y * cE[1] + this._sunFwd.z * cE[2];
      const sy = this._sunFwd.x * cE[4] + this._sunFwd.y * cE[5] + this._sunFwd.z * cE[6];
      const sLen = Math.hypot(sx, sy) || 1;
      (u.uSunDir2D.value as THREE.Vector2).set(sx / sLen, sy / sLen);
      this.updateAaSharpen();
    }

    if (this.gtao) this.gtao.blendIntensity = gtaoBlendFor(env.weights.nightVis);

    if (this.bloom) {
      this.bloom.enabled = env.bloom.enabled;
      this.bloom.strength = env.bloom.strength;
      this.bloom.threshold = env.bloom.threshold;
      this.bloom.radius = env.bloom.radius;
    }
  }

  public render(state: WorldState, cam: CameraState, vw: number, vh: number, opts: Render3DOptions): void {
    if (this.contextLost) return;
    const t0 = performance.now();
    if (Math.abs(vw - this.vw) > 0.5 || Math.abs(vh - this.vh) > 0.5) {
      this.resize(vw, vh, this.dpr || Math.min(window.devicePixelRatio || 1, 2));
    }
    this.updateAdaptiveResolution(t0);
    // Seasonal Living World: thread the live or overridden season into chunk builds (foliage, cafés, beaches, markets, rinks, festive lights).
    const season: Season = opts.seasonOverride ?? state.season;
    const rawDayTime = opts.dayTimeOverride ?? state.dayTime;
    const dayTime = Number.isFinite(rawDayTime) ? ((rawDayTime % 1) + 1) % 1 : 0.35;
    setMaterialsTime(opts.timeSec);

    const perspective = opts.perspectiveCam ?? null;
    const isPerspective = perspective !== null;
    let activeCam: THREE.Camera = this.camera;
    let target: THREE.Vector3;
    let viewYaw = 0;
    let ox = 0;
    let oz = 0;
    if (perspective) {
      this.rideCamera.aspect = Math.max(0.2, vw / Math.max(1, vh));
      this.rideCamera.fov = perspective.fovDeg;
      this.rideCamera.near = perspective.near;
      this.rideCamera.far = perspective.far;
      this.rideCamera.position.set(perspective.pos[0], perspective.pos[1], perspective.pos[2]);
      this.rideCamera.up.set(perspective.up[0], perspective.up[1], perspective.up[2]);
      this.rideCamera.lookAt(perspective.lookAt[0], perspective.lookAt[1], perspective.lookAt[2]);
      this.rideCamera.updateProjectionMatrix();
      this.rideCamera.updateMatrixWorld();
      activeCam = this.rideCamera;
      target = this._visualTarget.set(perspective.pos[0], 0, perspective.pos[2]);
    } else {
      target = syncIsoCamera(this.camera, cam, vw, vh);
      const rawYaw = opts.viewYaw ?? 0;
      viewYaw = Number.isFinite(rawYaw) ? rawYaw : 0;
      const rawOx = opts.viewOffset?.x ?? 0;
      const rawOz = opts.viewOffset?.z ?? 0;
      ox = Number.isFinite(rawOx) ? rawOx : 0;
      oz = Number.isFinite(rawOz) ? rawOz : 0;
      if (viewYaw || ox || oz) applyViewYaw(this.camera, target, viewYaw, opts.viewOffset); // smooth 90 degree rotation tween (ux-tooling)
    }
    if (this.scenePass) this.scenePass.camera = activeCam;
    const visualTarget = isPerspective ? target : this._visualTarget.set(target.x + ox, target.y, target.z + oz);
    this._projScreenMatrix.multiplyMatrices(activeCam.projectionMatrix, activeCam.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._projScreenMatrix);
    // [feat-district-identity] labels read the final camera (after the swing yaw), so they never trail a pan or zoom
    this.districtLabels.setPixelRatio(this.renderer.getPixelRatio()); // [crisp-text] atlas follows the device pixel ratio
    this.districtLabels.update({
      districts: state.districts,
      tiles: state.tiles,
      mesh: getTerrainMeshCache(),
      civId: state.chosenCivId,
      version: state.renderDirtyVersion,
      camera: this.camera,
      zoom: cam.zoom,
      vw,
      vh,
      timeSec: opts.timeSec,
      photoMode: isPerspective || this.districtLabelsHidden || this.districtLabelsLegacyShown, // [review-fix] L1
      swinging: Boolean(viewYaw || ox || oz),
      incidents: state.incidents, // [review-fix] L1
    });
    // [/feat-district-identity]
    const isInteractiveFrame = this.interactiveCommitPending;
    const rebuilt = opts.deferChunkSync ? 0 : this.syncChunks(state, season, opts.timeSec, visualTarget, Boolean(opts.seasonOverride));
    this.aerialLines.update(state.aerialLines, state.tiles, state.aerialLinesVersion ?? 0);
    this.lineBuilderPreview3d?.update(this.lineBuilderOverlay, state, getTerrainMeshCache(), opts.timeSec);

    const rot = getCameraRotation(cam);
    visualTowardCameraDirInto(rot, viewYaw, this._camDir);
    setWaterCameraDir(this._camDir.x, this._camDir.y, visualTarget.x, visualTarget.z);
    setWaterClimate(state.climate, state.mapPreset, state.worldSeed);
    setWaterNightReflect(perfOn('nightWaterReflect'));
    const forcedDimRaw = (globalThis as { __isoDimForce?: unknown }).__isoDimForce;
    const forcedDim = typeof forcedDimRaw === 'number' && Number.isFinite(forcedDimRaw) ? Math.min(1, Math.max(0, forcedDimRaw)) : null;
    const wantDim = forcedDim ?? (perfOn('focusDim') ? Math.min(1, Math.max(0, opts.focusDimTarget ?? 0)) : 0);
    if (this.lastDimAt === undefined || this.resolutionHold || forcedDim !== null) {
      this.currentDim = wantDim;
    } else {
      const dimDt = Math.min(0.1, Math.max(0, (t0 - this.lastDimAt) / 1000));
      this.currentDim += (wantDim - this.currentDim) * (1 - Math.exp(-8 * dimDt));
      if (Math.abs(wantDim - this.currentDim) < 0.002) this.currentDim = wantDim;
    }
    this.lastDimAt = t0;
    setMaterialsDim(this.currentDim);
    const halfW = isPerspective ? 22 : vw / 2 / (cam.zoom * PX_PER_UNIT);
    const halfH = isPerspective ? 22 : vh / 2 / (cam.zoom * PX_PER_UNIT);
    const halfExtent = Math.max(halfW, halfH);
    const nf = this.updateLighting(dayTime, season, visualTarget, rot, halfH, viewYaw, isPerspective ? 2.4 : cam.zoom);
    if (isPerspective) {
      this.fog.near = Math.max(this.fog.near, 28);
      this.fog.far = Math.max(this.fog.far, 180);
    }
    // weather-sky: rain/snow/fog particles, wet+snow+cloud-shadow uniforms, seasonal grade (fx/weather3d.ts).
    const weatherDpr = this.composer ? this.getTierComposerDpr() : this.renderer.getPixelRatio();
    const weatherMapVersion = (state.renderFullDirtyVersion ?? 0) * 1000003 + (state.structureDirtyVersion ?? 0);
    const overcast = this.weather.update(
      {
        camera: this.camera, target: visualTarget, halfW, halfH, zoom: cam.zoom,
        dpr: weatherDpr,
        dayTime,
        nightFactor: nf, timeSec: opts.timeSec, season: opts.seasonOverride ?? state.season, weather: state.weather,
        activeDisaster: state.activeDisaster,
        yearFrac: opts.seasonOverride || typeof state.getYearFraction !== 'function' ? undefined : state.getYearFraction(),
        snowyWinter: opts.seasonOverride || typeof state.getSnowyWinter !== 'function' ? true : state.getSnowyWinter(),
        tiles: state.tiles,
        mapVersion: weatherMapVersion,
        shotMode: this.resolutionHold,
        paused: opts.paused === true,
      },
      this.grade?.uniforms
    );
    const dbgCloud = (globalThis as { __wx?: { cloud?: number } }).__wx?.cloud;
    const cloudShadow =
      typeof dbgCloud === 'number' && Number.isFinite(dbgCloud)
        ? Math.max(0, Math.min(1, dbgCloud))
        : computeCloudShadowStrength(
            dayTime,
            { overcast, rain: this.weather.rain, snow: this.weather.snow },
            this.quality
          );
    setMaterialsCloudShadow(cloudShadow);
    this.sunbeams?.update({
      dayTime,
      timeSec: opts.timeSec,
      rainIntensity: Math.max(this.weather.rain, this.weather.snow * 0.9),
      quality: this.quality,
      sunDirection: this._sunFwd,
      tiles: state.tiles,
      mapVersion: weatherMapVersion,
      target: visualTarget,
      cullRadius: Math.hypot(halfW, 2 * halfH) + CHUNK,
    });
    setWaterWeather(this.weather.rain, overcast, this.weather.swell);
    const seaRiseY = setWaterSeaRise(state.seaLevelCm ?? 0);
    this.floodWaterRainUniform.value = this.weather.rain;
    this.updateFloodWater(state);
    this.seasonalParticles.update(
      state,
      opts.seasonOverride,
      opts.timeSec,
      cam.zoom,
      weatherDpr,
      nf,
      visualTarget.x,
      visualTarget.z
    );
    setMaterialsWind(
      perfOn('treeWind')
        ? Math.min(1, Math.max(0.24 + overcast * 0.55 + this.weather.rain * 0.45, this.weather.wind))
        : 0
    );
    setMaterialsGlassSheen(perfOn('glassSheen'));
    setMaterialsSurfaceGrain(perfOn('surfaceGrain'));
    this.dynamic.setOvercast(overcast, seaRiseY);
    this.sun.intensity *= 1 - 0.5 * overcast;
    this.hemi.intensity *= 1 + 0.25 * overcast;
    const flash = perfOn('stormLightning') ? this.weather.lightning : 0;
    this.nightSky.update(
      opts.timeSec,
      nf,
      overcast,
      getWeatherUniforms().uWinter.value,
      flash,
      vh > 0 ? vw / vh : 1.77,
      Math.atan2(this._camDir.x, this._camDir.y),
      0.6
    );
    setMaterialsLightning(flash);
    if (flash > 0.001) {
      const flashDayNight = 0.45 + 0.55 * nf;
      this.sun.intensity += flash * 1.15 * flashDayNight;
      this.hemi.intensity += flash * 0.78 * flashDayNight;
      this.sun.color.lerp(_lightningCol, flash * 0.6);
      this.hemi.color.lerp(_lightningCol, flash * 0.6);
      if (this.lastLighting) {
        this._lightningSky.copy(this.lastLighting.reflectColor).lerp(_lightningCol, flash * 0.7).multiplyScalar(1 + flash * 0.75 * flashDayNight);
        setMaterialsSkyColor(this._lightningSky);
      }
    }
    // Walls facing away from the sun take less fill light (materials3d.ts); overcast and night fade it out.
    if (this.lastLighting) {
      const sunDir = this.lastLighting.sunDirection;
      setMaterialsSideShade(sunDir.x, sunDir.z, sideShadeStrength(this.lastLighting.weights.nightVis, overcast));
    }
    if (this.lastLighting) {
      // Record the overcast-adjusted intensities in place (the raw state is recomputed every frame).
      this.lastLighting.sunIntensity = this.sun.intensity;
      this.lastLighting.hemiIntensity = this.hemi.intensity;
    }

    const farTrees = !isPerspective && cam.zoom < TREE_LOD_ZOOM;
    // `window.__bldgLod = false` forces full building detail at every zoom (debug A/B for perf captures).
    const farBldg = !isPerspective && cam.zoom < BLDG_LOD_ZOOM && (globalThis as { __bldgLod?: boolean }).__bldgLod !== false;
    const farTerrain = !isPerspective && cam.zoom < TERRAIN_LOD_ZOOM && perfOn('terrainLod');
    const cullR = isPerspective ? Math.max(Math.hypot(halfW, 2 * halfH) + CHUNK * 1.5, 96) : Math.hypot(halfW, 2 * halfH) + CHUNK * 1.5;
    // Chunk culling, pass 1: chunks inside the camera frustum (exact box test; the old test padded every chunk
    // by 3 tiles as a rough shadow-caster margin, see `__perfAB.tightCull`) and the height range they span.
    const tight = perfOn('tightCull');
    const shadowsOn = this.renderer.shadowMap.enabled;
    let yMin = Infinity;
    let yMax = -Infinity;
    let nView = 0;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      let inView = false;
      if (!c.bounds.isEmpty()) {
        this._padBox.copy(c.bounds);
        if (!tight) this._padBox.expandByVector(this._tmpPos.set(3.0, 0.5, 3.0));
        inView = this._frustum.intersectsBox(this._padBox);
      }
      this._inView[i] = inView ? 1 : 0;
      if (inView) {
        nView++;
        if (c.bounds.min.y < yMin) yMin = c.bounds.min.y;
        if (c.bounds.max.y > yMax) yMax = c.bounds.max.y;
      }
    }
    if (yMin > yMax) {
      yMin = WATER_Y - 1;
      yMax = 4;
    }
    const deferShadow = opts.deferShadowRefresh ?? Boolean(opts.deferChunkSync);
    const canShadow = shadowsOn && !deferShadow;
    // A rebuilt chunk refreshes the shadow map if it is in view now, was drawn (in view or as a caster) last
    // frame, so a caster that stops casting (tower demolished off-screen) clears its old shadow, or now casts into
    // the current shadow window (new tower, or a neighbour finishing its first build after load).
    let rebuiltSeen = rebuilt > 0;
    if (rebuiltSeen && tight) {
      rebuiltSeen = false;
      for (const idx of this._rebuiltIdx) {
        const c = this.chunks[idx];
        if (this._inView[idx] === 1 || c.group.visible || (shadowsOn && this.castsIntoShadowWindow(c.bounds))) {
          rebuiltSeen = true;
          break;
        }
      }
    }
    if (cam.zoom < TREE_LOD_ZOOM * 0.92) this.shadowFarTexel = true;
    else if (cam.zoom > TREE_LOD_ZOOM * 1.08) this.shadowFarTexel = false;
    this.lampPoolMesh.visible = nf > 0.05;
    this.streetGlow.mesh.visible = nf > 0.3;
    if (nf > 0.05 && this.lampPoolsDirty) {
      // Coalesce rebuilds while chunk jobs are still pending (initial load / bulk edits rebuild a chunk most
      // frames): at most one per LAMP_POOL_REBUILD_MIN_MS then. Once the queue drains, the next frame rebuilds
      // immediately, so pools are never left stale after the last chunk rebuild.
      const chunksBusy = this.pendingJob !== null || this.dirtyQueue.length > 0;
      if (!chunksBusy || t0 - this.lastLampPoolRebuildMs >= LAMP_POOL_REBUILD_MIN_MS) {
        this.rebuildLampPools(state);
        this.lampPoolsDirty = false;
      }
    }
    // Night drone shows draw in a vertical plane facing the camera: hand them the camera's right vector (world x, z)
    setDroneViewRight(activeCam.matrixWorld.elements[0], activeCam.matrixWorld.elements[2]);
    this.dynamic.update(
      state,
      opts.timeSec,
      nf,
      visualTarget,
      cullR,
      rebuilt > 0 || Boolean(opts.deferChunkSync) || isInteractiveFrame || this.urgentChunks.size > 0,
      farBldg,
      cam.zoom < BLDG_LOD_ZOOM
    );
    this.updateMiracleHighlights(state);

    this.shadowFrameCounter++;
    // Static shadows follow the sun only once a shadow tip of the tallest caster (in view, or off-screen and
    // casting in at the last refresh) would visibly move (`__perfAB.shadowSun`); chunk rebuilds refresh only when
    // the chunk is or was drawn (`__perfAB.tightCull`); the periodic refresh for moving casters (traffic, boats)
    // runs at 1/4 rate at far zoom, where they are ~2 px.
    const sunPolicy = perfOn('shadowSun');
    const dayDelta = Math.abs(dayTime - this.lastShadowDay);
    const sunMoved = sunPolicy
      ? sunMovedNoticeably(sunShadowShift(this._lastShadowSunFwd, this._sunFwd), Math.max(yMax, this.casterYMax) - yMin, cam.zoom * PX_PER_UNIT, dayDelta)
      : dayDelta > 0.002;
    const dynFrames = sunPolicy && farTrees ? SHADOW_DYN_FRAMES_FAR : 24;
    // Moving casters in their own per-frame map (perf/dynShadow.ts) at near zoom: their shadows follow them and the
    // static map needs no timer refresh. At far zoom (same hysteresis as the coarse shadow texel) a car is ~2 px and
    // a person sub-pixel, so the ~110k-triangle per-frame pass is not worth it: the companion map idles (cleared,
    // 512²) and moving casters go back into the static map on its timer. The companion light itself stays on, as
    // switching `castShadow` changes the light setup and recompiles every material.
    const dynOn = shadowsOn && this.dynShadowOk && this.dynRoot !== null && perfOn('dynShadow');
    if (this.sunDyn.castShadow !== dynOn) {
      this.sunDyn.castShadow = dynOn;
      this.forceShadowNext = true;
      this.dynClearPending = true;
    }
    const dynLive = dynOn && !this.shadowFarTexel;
    if (this.dynLive !== dynLive) {
      this.dynLive = dynLive;
      this.forceShadowNext = true; // the static map gains or loses the moving casters
      this.dynClearPending = true;
    }
    const refresh =
      canShadow &&
      (this.forceShadowNext ||
        rebuiltSeen ||
        shadowTargetRefreshDue(
          Math.max(Math.abs(visualTarget.x - this.lastShadowCamX), Math.abs(visualTarget.z - this.lastShadowCamZ)),
          0.01,
          opts.interactiveCamera === true,
          this.shadowFrameCounter - this.lastShadowRefreshFrame,
          halfExtent
        ) ||
        cam.zoom !== this.lastShadowZoom ||
        rot !== this.lastShadowRot ||
        viewYaw !== this.lastShadowYaw ||
        sunMoved ||
        (!dynLive && this.shadowFrameCounter % dynFrames === 0 && this.lastBuildMs < 1.0));
    // The shadow camera and the off-screen casters only matter on frames that re-render the shadow map, so the
    // fit and the light-space caster test run only then; other frames keep the last refresh's caster set.
    if (refresh) {
      this.fitShadowCamera(visualTarget, cam.zoom, halfExtent, yMin, yMax, this.shadowFarTexel);
      let cYMax = -Infinity;
      for (let i = 0; i < this.chunks.length; i++) {
        const c = this.chunks[i];
        let caster = false;
        if (this._inView[i] !== 1 && tight) {
          caster = this.castsIntoShadowWindow(c.bounds);
          if (caster && c.bounds.max.y > cYMax) cYMax = c.bounds.max.y;
        }
        this._caster[i] = caster ? 1 : 0;
      }
      this.casterYMax = cYMax;
    } else if (!shadowsOn || !tight) {
      this._caster.fill(0);
    }
    let nShadowOnly = 0;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      const inView = this._inView[i] === 1;
      const caster = !inView && this._caster[i] === 1 && !c.bounds.isEmpty();
      c.group.visible = inView || caster;
      if (!c.group.visible) continue;
      if (caster) nShadowOnly++;
      const mask = inView ? LAYERS_VIEW : LAYERS_SHADOW_ONLY;
      const kids = c.group.children;
      for (let k = 0; k < kids.length; k++) {
        kids[k].layers.mask = mask;
        const lod = kids[k].userData.lod as string | undefined;
        if (lod) kids[k].visible = (lod === 'far') === farTrees;
        else {
          const geo = (kids[k] as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
          if (geo) applyGeoLod(geo, kids[k].userData.terrain ? farTerrain : farBldg);
        }
      }
    }
    this.cullStats.view = nView;
    this.cullStats.shadowOnly = nShadowOnly;
    if (refresh) {
      this.renderer.shadowMap.needsUpdate = true;
      this.sun.shadow.needsUpdate = true;
      this.forceShadowNext = false;
      this.lastShadowCamX = visualTarget.x;
      this.lastShadowCamZ = visualTarget.z;
      this.lastShadowRefreshFrame = this.shadowFrameCounter;
      this.lastShadowZoom = cam.zoom;
      this.lastShadowRot = rot;
      this.lastShadowYaw = viewYaw;
      this.lastShadowDay = dayTime;
      this._lastShadowSunFwd.copy(this._sunFwd);
      this.cullStats.shadowRefreshes++;
    }
    if (dynOn && canShadow && (dynLive || this.dynClearPending)) {
      this.syncDynShadow(dynLive);
      this.sunDyn.shadow.needsUpdate = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.dynClearPending = false;
    }
    this.cullStats.dynShadow = dynLive ? 1 : 0;

    if (this.gtao) {
      // AO is barely visible zoomed far out, at night, or in perspective coaster ride; skip the pass there.
      const auto = !isPerspective && cam.zoom >= GTAO_MIN_ZOOM && nf < GTAO_MAX_NIGHT;
      this.gtao.enabled = isPerspective ? false : this.gtaoForce === 'on' ? true : this.gtaoForce === 'off' ? false : auto;
    }
    this.updateEdgeAccent(isPerspective ? 0 : cam.zoom, this.lastLighting?.weights.nightVis ?? 0);
    if (isPerspective && this.edgeAccent) this.edgeAccent.enabled = false;
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.weather.quakeShake > 0.01 && !isPerspective && !this.resolutionHold && opts.paused !== true && !reducedMotion) {
      const qt = opts.timeSec;
      const burst = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(qt * 2.1) * Math.cos(qt * 0.85), 2.0);
      const qAmp = (0.055 / Math.sqrt(Math.max(0.45, cam.zoom))) * this.weather.quakeShake * burst;
      const m = this.camera.matrixWorld.elements;
      const sx = Math.sin(qt * 37.0) * qAmp;
      const sy = Math.cos(qt * 49.0) * qAmp * 0.72;
      this.camera.position.x += m[0] * sx + m[4] * sy;
      this.camera.position.y += m[1] * sx + m[5] * sy;
      this.camera.position.z += m[2] * sx + m[6] * sy;
      this.camera.updateMatrixWorld();
    }
    this.drawFrame(t0, activeCam);
  }

  /**
   * Draws the post-processing chain (the plain scene on low) and stamps `lastFrameMs`. For the first frames of a
   * high-tier MSAA composer (`msaaGuard`) it also runs the health check below, after the frame time is taken.
   */
  private drawFrame(t0: number, activeCam: THREE.Camera = this.camera): void {
    const guarded = this.msaaGuard != null;
    if (guarded) this.discardStaleGlErrors();
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, activeCam);
    this.lastFrameMs = performance.now() - t0;
    // The composer just drew into the default framebuffer in this very task, so reading it back is still valid. When
    // the check rebuilt the composer, the frame it judged may be black: draw it again with the new one before the
    // browser presents anything.
    if (guarded && this.checkMsaaHealth()) this.composer?.render();
  }

  /** Drains WebGL errors raised before this frame's composer render, so only errors from the render itself count. */
  private discardStaleGlErrors(): void {
    try {
      const gl = this.renderer.getContext();
      if (typeof gl.isContextLost === 'function' && gl.isContextLost()) return;
      drainGlErrors(gl);
    } catch {
      /* the probe after the render will find out whether anything is wrong */
    }
  }

  /**
   * One frame of the MSAA health check (postfx/antialias.ts: framebuffer status, WebGL errors, read-back pixels).
   * Returns true when it failed and rebuilt the composer with SMAA. After MSAA_HEALTH_FRAMES healthy frames the guard
   * disarms itself. A probe that cannot run (lost context, an exception) is not a verdict: it never forces a fallback.
   */
  private checkMsaaHealth(): boolean {
    const guard = this.msaaGuard;
    if (!guard) return false;
    let verdict;
    try {
      const probe = probeMsaaHealth(this.renderer, guard.pass.target);
      if (probe.contextLost) return false; // not a checked frame: wait for the restored context
      verdict = msaaHealthVerdict(probe);
    } catch {
      this.msaaGuard = null;
      return false;
    }
    if (!verdict.ok) return this.fallBackFromMsaa(verdict.reason);
    if (--guard.framesLeft <= 0) this.msaaGuard = null;
    return false;
  }

  /** Sticky switch to SMAA after the multisampled composer failed its health check; warns once. */
  private fallBackFromMsaa(reason: string): boolean {
    if (this.msaaDisabled) return false;
    this.msaaDisabled = true;
    this.aaFallback = reason;
    console.warn(
      `Multisampled anti-aliasing (MSAA) failed its first-frames check on this GPU: ${reason}. ` +
        `Switched to SMAA for this session (stats3D().aa.fallback keeps the reason). Reload the page to try MSAA again.`,
    );
    this.setupComposer(); // composerAaMode now answers 'smaa' (or the explicit off/smaa force); disposes the MSAA target
    if (this.lastLighting) this.applyPostFxEnv(this.lastLighting);
    return this.composer !== null;
  }

  /**
   * Fits the sun's shadow camera to the visible receivers (perf/shadowFit.ts) and picks the shadow-map size.
   * The texel size is the old square fit's (2 * computeShadowHalfExtent / tier size), so near-zoom shadows keep
   * their sharpness and PCF penumbra; at far zoom (`far`) texels may grow to SHADOW_FAR_TEXEL_PX screen pixels.
   * The PCF radius is rescaled so the penumbra keeps its world size. Only called on frames that re-render the
   * shadow map, so a reallocated depth target is recreated and filled in the same frame. Runs after
   * updateLighting, which sets the sun basis.
   */
  private fitShadowCamera(target: THREE.Vector3, zoom: number, halfExtent: number, yMin: number, yMax: number, far: boolean): void {
    const sm = this.sun.shadow;
    // `crispShadow` is a per-frame A/B flag: re-read it here (this runs on every shadow refresh).
    this.shadowBaseRadius = shadowBaseRadiusFor(this.quality === 'high', perfOn('crispShadow'));
    const ext = computeShadowHalfExtent(halfExtent);
    const tier = this.shadowTierSize;
    // three clamps mapSize to the GPU limit on render; plan within it so the fit does not fight that clamp.
    const maxSize = Math.min(tier, this.renderer.capabilities.maxTextureSize);
    const baseTexel = (2 * ext) / tier;
    const pxPerUnit = zoom * PX_PER_UNIT;
    const texel = far && perfOn('shadowRes') ? Math.max(baseTexel, SHADOW_FAR_TEXEL_PX / pxPerUnit) : baseTexel;
    const r = this._recvRect;
    const fit = perfOn('shadowFit');
    let margin = 0;
    r.u0 = Infinity; r.u1 = -Infinity; r.v0 = Infinity; r.v1 = -Infinity;
    const g = this._groundRect;
    g.u0 = Infinity; g.u1 = -Infinity; g.v0 = Infinity; g.v1 = -Infinity;
    let minW = Infinity;
    for (let i = 0; i < this.chunks.length; i++) {
      if (this._inView[i] !== 1) continue;
      const b = this.chunks[i].bounds;
      const w0 = boxSpan(b, this._sunFwd, -1);
      if (w0 < minW) minW = w0;
      if (!fit) continue;
      // Union of the visible part of every in-view chunk (perf/shadowFit.ts chunkReceiverRect)...
      unionRect(r, chunkReceiverRect(this.camera, b, this._sunRight, this._sunUp, this._boxRect, this._tmpRect));
      // ...and of its visible ground (terrain mesh bounds), the band a cropped window must keep (hills included).
      const kids = this.chunks[i].group.children;
      for (let k = 0; k < kids.length; k++) {
        const gb = kids[k].userData.terrain ? (kids[k] as THREE.Mesh).geometry.boundingBox : null;
        if (gb) unionRect(g, chunkReceiverRect(this.camera, gb, this._sunRight, this._sunUp, this._boxRect, this._tmpRect));
      }
    }
    this.recvMinW = minW;
    if (fit) {
      if (!(r.u1 >= r.u0 && r.v1 >= r.v0)) viewReceiverRect(this.camera, yMin, yMax, this._sunRight, this._sunUp, r);
      margin = texel * (this.shadowBaseRadius + 2) + 0.25; // PCF footprint + normal bias at the view edge
    } else {
      const u = target.dot(this._sunRight), v = target.dot(this._sunUp);
      r.u0 = u - ext; r.u1 = u + ext; r.v0 = v - ext; r.v1 = v + ext;
    }
    r.u0 -= margin; r.u1 += margin; r.v0 -= margin; r.v1 += margin;
    // Visible ground: always kept when the window has to be cropped (tall towers at near zoom). Falls back to a
    // band above the lowest visible point when no in-view chunk has a terrain mesh.
    if (fit) {
      if (!(g.u1 >= g.u0 && g.v1 >= g.v0)) viewReceiverRect(this.camera, yMin, Math.min(yMax, yMin + SHADOW_GROUND_BAND), this._sunRight, this._sunUp, g);
      g.u0 = Math.max(g.u0 - margin, r.u0); g.u1 = Math.min(g.u1 + margin, r.u1);
      g.v0 = Math.max(g.v0 - margin, r.v0); g.v1 = Math.min(g.v1 + margin, r.v1);
    } else {
      g.u0 = r.u0; g.u1 = r.u1; g.v0 = r.v0; g.v1 = r.v1;
    }
    const plan = planShadowMap(r.u1 - r.u0, r.v1 - r.v0, texel, maxSize, sm.mapSize.x, sm.mapSize.y);
    if (plan.w !== sm.mapSize.x || plan.h !== sm.mapSize.y) {
      sm.mapSize.set(plan.w, plan.h);
      sm.map?.dispose();
      (sm as { map: THREE.WebGLRenderTarget | null }).map = null; // three recreates it at the new size
    }
    const win = placeShadowWindow(r, g, plan.coverU, plan.coverV, this._shadowWin);
    // Window centre snapped to the texel grid so panning does not make shadow edges shimmer.
    const uc = Math.round((win.u0 + win.u1) / 2 / texel) * texel;
    const vc = Math.round((win.v0 + win.v1) / 2 / texel) * texel;
    const w = target.dot(this._sunFwd);
    this._snappedTarget.set(0, 0, 0).addScaledVector(this._sunRight, uc).addScaledVector(this._sunUp, vc).addScaledVector(this._sunFwd, w);
    this.sun.target.position.copy(this._snappedTarget);
    this.sun.position.copy(this._snappedTarget).addScaledVector(this._sunFwd, 180);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
    this._shadowTargetPos.copy(this.sun.target.position);
    this._shadowLightPos.copy(this.sun.position);
    const sc = sm.camera;
    sc.left = -plan.coverU / 2;
    sc.right = plan.coverU / 2;
    sc.bottom = -plan.coverV / 2;
    sc.top = plan.coverV / 2;
    sc.near = 1;
    sc.far = 450;
    sc.updateProjectionMatrix();
    sm.radius = (this.shadowBaseRadius * baseTexel) / texel;
    this.cullStats.mapW = plan.w;
    this.cullStats.mapH = plan.h;
    this.cullStats.texelPx = texel * pxPerUnit;
  }

  /**
   * Places the moving-caster shadow camera exactly where the last static fit put the sun's (same light direction,
   * window and texel grid, so car and building shadows line up) at half the map resolution, with the PCF radius
   * halved to keep the penumbra's world size.
   */
  private syncDynShadow(live: boolean): void {
    const s = this.sun.shadow;
    const d = this.sunDyn.shadow;
    this.sunDyn.position.copy(this._shadowLightPos);
    this.sunDyn.target.position.copy(this._shadowTargetPos);
    this.sunDyn.updateMatrixWorld();
    this.sunDyn.target.updateMatrixWorld();
    const sc = s.camera;
    const dc = d.camera;
    if (dc.left !== sc.left || dc.right !== sc.right || dc.top !== sc.top || dc.bottom !== sc.bottom || dc.near !== sc.near || dc.far !== sc.far) {
      dc.left = sc.left;
      dc.right = sc.right;
      dc.top = sc.top;
      dc.bottom = sc.bottom;
      dc.near = sc.near;
      dc.far = sc.far;
      dc.updateProjectionMatrix();
    }
    const w = live ? dynShadowMapSize(s.mapSize.x) : 512;
    const h = live ? dynShadowMapSize(s.mapSize.y) : 512;
    if (d.mapSize.x !== w || d.mapSize.y !== h) {
      d.mapSize.set(w, h);
      d.map?.dispose();
      (d as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
    d.radius = Math.max(1, (s.radius * w) / s.mapSize.x);
    d.intensity = s.intensity;
  }

  /** An off-screen chunk can shade the view: its light rect overlaps the last fitted shadow window and it is not
   *  entirely behind (anti-sun of) the farthest receiver. */
  private castsIntoShadowWindow(bounds: THREE.Box3): boolean {
    if (bounds.isEmpty()) return false;
    return (
      rectsOverlap(boxLightRect(bounds, this._sunRight, this._sunUp, this._boxRect), this._shadowWin, 0.5) &&
      boxSpan(bounds, this._sunFwd, 1) >= this.recvMinW
    );
  }

  /** Last frame's chunk culling and shadow-map numbers (perf captures / tests). */
  public getCullStats(): Readonly<typeof this.cullStats> {
    return this.cullStats;
  }

  public getStats(): {
    calls: number;
    triangles: number;
    frameMs: number;
    buildMs: number;
    /** Chunk rebuilds still queued or in progress (capture tools wait for 0 so shots and counts are settled). */
    pendingChunks: number;
    lighting: EnvironmentLightingState | null;
    lampPools: { count: number; cap: number; visible: boolean; truncated: boolean };
    /**
     * Anti-aliasing of the current composer (postfx/antialias.ts). `samples` is the MSAA sample count of the scene
     * target ('msaa' only, else 0; the canvas' own MSAA is up to the browser); `maxSamples` is the GPU's MAX_SAMPLES.
     * `fallback` is present only when the first-frames health check rejected MSAA on this GPU: the reason, with
     * `mode` then 'smaa' (or whatever the explicit `__isoAaForce` asks for).
     */
    aa: { mode: AaMode; samples: number; maxSamples: number; fallback?: string };
    /**
     * Pixel ratio the composer renders at (`current`; on high with adaptiveRes the governor's step or the pinned
     * `__isoResForce`), whether the governor is in charge (`adaptive`), pinned (`forced`), the average frame
     * interval of its last block (`blockMs`) and how many steps it has taken (`changes`).
     */
    resolution: { current: number; cap: number; maxComposerPixels: number; adaptive: boolean; forced: boolean; blockMs: number; changes: number };
  } {
    const info = this.renderer.info.render;
    return {
      calls: info.calls,
      triangles: info.triangles,
      frameMs: this.lastFrameMs,
      buildMs: this.lastBuildMs,
      pendingChunks:
        this.dirtyQueue.length +
        (this.pendingJob !== null ? 1 : 0) +
        (this.chunkWorkerPool?.inFlightCount() ?? 0) +
        (this.chunkWorkerPool?.completedCount() ?? 0) +
        getPendingCatalogLoadCount(),
      lighting: this.lastLighting ? environmentLightingToState(this.lastLighting) : null,
      lampPools: {
        count: this.lastLampPoolCount ?? 0,
        cap: MAX_LAMP_POOLS,
        visible: this.lampPoolMesh?.visible ?? false,
        truncated: this.lastLampPoolsTruncated ?? false,
      },
      aa: {
        mode: this.aaMode ?? 'off',
        samples: this.aaSamples ?? 0,
        maxSamples: this.renderer.capabilities?.maxSamples ?? 0,
        ...(this.aaFallback ? { fallback: this.aaFallback } : {}),
      },
      resolution: {
        current: this.getTierComposerDpr(),
        cap: pixelBudgetCap(this.vw, this.vh, this.dpr),
        maxComposerPixels: MAX_COMPOSER_PIXELS,
        adaptive: this.quality === 'high' && perfOn('adaptiveRes'),
        forced: forcedResolution((globalThis as { __isoResForce?: unknown }).__isoResForce, 2) !== null,
        blockMs: this.resGov?.lastBlockMs ?? 0,
        changes: this.resGov?.changes ?? 0,
      },
    };
  }
}
