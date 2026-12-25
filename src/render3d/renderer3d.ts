/**
 * Renderer3D — Three.js WebGL2 renderer for Isometropolis.
 *
 * - Orthographic iso camera locked to the legacy 2:1 projection (isoCamera.ts) so all 2D
 *   picking/overlay math keeps working; the 2D canvas is layered on top for UI overlays.
 * - World split into 16×16-tile chunks; each chunk is rebuilt only when a hash of its tiles
 *   (plus a 1-tile border) changes. Each chunk = a handful of merged, vertex-coloured meshes.
 * - Sun/hemisphere lights + soft shadow map follow the day cycle; GTAO + bloom post-FX.
 */
// [feat-budget-emergency]
import { getParkDrynessBucket } from '../sim/budget.ts';
// [/feat-budget-emergency]
import { effectiveDesignSeed } from './buildings/designSeed.ts';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { SharedDepthGTAOPass, applyGtaoParams, gtaoSizeFor, makeDepthTarget } from './postfx/sharedDepthGtao';
import {
  COMPOSER_MSAA_SAMPLES,
  MSAA_HEALTH_FRAMES,
  MsaaRenderPass,
  SAFE_HDR_GLSL,
  composerAaMode,
  drainGlErrors,
  msaaHealthVerdict,
  probeMsaaHealth,
  type AaMode,
} from './postfx/antialias.ts';
import { CAS_GLSL, aaSharpenAmount } from './postfx/sharpen.ts';
import { EdgeAccentPass, edgeAccentAmount } from './postfx/edgeAccent.ts';
import { MAX_COMPOSER_PIXELS, ResolutionGovernor, forcedResolution, pixelBudgetCap, sharpenAtResolution } from './postfx/adaptiveResolution.ts';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CameraRotation, CameraState, CityDistrict, MAP_SIZE, Season, Tile, type UnitAgent, type WorldClimate } from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import type { LinePose } from './dynamic/types.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { GEO_BLOCKS, GEO_BLOCK_SHIFT, type TerrainMeshCache, type ViewTileCorners } from '../render/terrainMesh.ts';
import { getCameraRotation } from '../render/isoMath.ts';
import { computeDayPhaseWeights, computeLightingRig, type DayPhaseWeights, type LightingPhase } from '../render/lighting.ts';
import { CHUNK, CHUNKS_PER_SIDE, ELEV_UNIT, HIGHWAY_DECK_H, PX_PER_UNIT, ROAD_LIFT, WATER_Y, computeSeaLevelLift, groundHeightAt, isWaterTile, tileBaseY } from './coords3d.ts';
import { computeFloodTileLayout } from './floodWater.ts';
import { StreetGlowLayer } from './streetGlow.ts';
import { syncIsoCamera } from './isoCamera.ts';
import { applyViewYaw, visualTowardCameraDirInto } from './cameraTween.ts';
import { GeoBatch, applyGeoLod } from './geoKit.ts';
import { markUsedRange } from './instanceUpload.ts';
import type { ChunkBatches, ChunkBuildContext, ChunkBuilder } from './chunkTypes.ts';
import {
  bloomBlurCoefficients,
  getEmissiveMaterial,
  getGlassMaterial,
  getMetalMaterial, getBeamMaterial, getFlagMaterial,
  getDimUniform,
  getNightUniform,
  getStdMaterial,
  getTerrainMaterial,
  getTimeUniform,
  getTreeMaterial,
  getWeatherUniforms,
  setMaterialsNightFactor,
  setMaterialsSideShade,
  sideShadeStrength,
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
import {
  SHORE_HALO,
  beachRampCorners,
  isNaturalTile,
  isThinBeachEdge,
  liveTileKey,
  naturalTileSurface,
  terrainSurfaceHeightAt,
  waterBitsHash,
} from './terrainField.ts';
import { buildWaterChunk, getWaterMaterial, setWaterCameraDir, setWaterClimate, setWaterNightReflect, setWaterSeaRise, setWaterWeather } from './water3d.ts';
import { REFLECT_RADIUS, tileReflectSpec } from './water/shoreReflect.ts';
import { buildRoadsChunk } from './roads3d.ts';
import { computeRoadTileTopology, getBridgeSpanInfo, getRoadDeckHeightAt, surfaceRoadYAt } from './roads/splines.ts';
import { OVERPASS_INFLUENCE_RADIUS, isOverpassTile, overpassLift } from './roads/overpassGeometry.ts';
import { EL_RAIL_PROFILE_RADIUS } from './roads/elRailProfile.ts';
import { BUOY_LANE_REACH, PORT_STRUCTURES } from './roads/infraLighting.ts';
import { SUNKEN_HIGHWAY_DEPTH } from './roads/sunkenHighway.ts';
import { buildBuildingsChunk } from './buildings3d.ts';
import { damageBucket, chunkIndexOfTile } from './buildings/damageTint.ts';
import { ChunkShotHold, pendingBuildingHits } from '../sim/war/hitHold.ts';
import { STREET_RUN_REACH } from './buildings/kit.ts';
import { NEIGHBOURHOOD_HALO, neighbourhoodSig } from './buildings/neighbourhoodSig.ts';
import { landfillFillBucket } from './buildings/utilityPlants.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { cemeteryLotCapacity } from '../sim/deathcare.ts';
import { isAbandonedLook } from '../sim/vacancy.ts';
import { buildVegetationChunk } from './vegetation3d.ts';
import { DynamicLayer3D } from './dynamic3d.ts';
import { setDroneViewRight } from './dynamic/eventFxLogic.ts';
import { perfOn } from './perf/perfFlags.ts';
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
// [feat-district-identity]
import { DistrictLabels3D } from './districtLabels3d.ts';
import { AerialLines3D } from './aerialLines3d.ts';
// [/feat-district-identity]

export type Quality3D = 'low' | 'medium' | 'high';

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
}

export const BUILDERS: ChunkBuilder[] = [buildTerrainChunk, buildWaterChunk, buildRoadsChunk, buildBuildingsChunk, buildVegetationChunk];

const STR_SIG_MAP = new Map<string, number>();
let nextStrSigId = 1;
function strSigId(s: string): number {
  let id = STR_SIG_MAP.get(s);
  if (id === undefined) {
    id = nextStrSigId++;
    STR_SIG_MAP.set(s, id);
  }
  return id;
}

export function tileSig(t: Tile): number {
  let h = 17;
  h = (Math.imul(h, 31) + strSigId(t.structure)) | 0;
  h = (Math.imul(h, 31) + strSigId(t.terrain)) | 0;
  h = (Math.imul(h, 31) + strSigId(t.zone)) | 0;
  h = (Math.imul(h, 31) + strSigId(t.roadStyle ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.bridgeKind ?? '')) | 0;
  // Visual equivalence classes for missingUtility, damage, potholed condition, and buildProgress
  const mu =
    t.missingUtility === 'power'
      ? 1
      : t.missingUtility === 'road'
        ? 2
        : t.missingUtility === 'job'
          ? 3
          : t.missingUtility === 'water'
            ? 4
            : 0;
  h = (Math.imul(h, 31) + mu) | 0;
  h = (Math.imul(h, 31) + (t.elevation | 0)) | 0;
  h = (Math.imul(h, 31) + (t.level | 0)) | 0;
  h = (Math.imul(h, 31) + (t.variant | 0)) | 0;
  h = (Math.imul(h, 31) + (t.zoneDensity | 0)) | 0;
  h = (Math.imul(h, 31) + (t.structureEra | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.buildProgress / 10) | 0)) | 0;
  h = (Math.imul(h, 31) + (t.buildProgress >= 100 ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + ((t.districtId ?? -1) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.roadDir ?? 9) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.buildingRot ?? 9) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.diagEdges ?? 0) | 0)) | 0;
  if (t.curveGeom) {
    const cg = t.curveGeom;
    h = (Math.imul(h, 31) + (Math.round(cg.inPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.inPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.ctrlPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.ctrlPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.outPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.outPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tIn[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tIn[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tOut[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tOut[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + ((cg.seq ?? 0) | 0)) | 0;
  }
  if (t.railCurveGeom) {
    const cg = t.railCurveGeom;
    h = (Math.imul(h, 31) + (Math.round(cg.inPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.inPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.ctrlPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.ctrlPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.outPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.outPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tIn[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tIn[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tOut[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tOut[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + ((cg.seq ?? 0) | 0)) | 0;
  }
  h = (Math.imul(h, 31) + (t.powered === false ? 0 : t.powered === true ? 2 : 1)) | 0;
  h = (Math.imul(h, 31) + (t.maxHp > 0 && t.hp < t.maxHp * 0.45 ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + damageBucket(t.hp, t.maxHp)) | 0; // battle scorch: three steps, never raw hp (no rebuild per hit)
  h = (Math.imul(h, 31) + (t.onFire > 0 ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.plagueTimer > 0 ? 1 : 0)) | 0;
  // Vacant (boarded-up) look: only the set/unset flag, never the drifting blightLevel (that would rebuild chunks every tick).
  h = (Math.imul(h, 31) + (t.vacantSince !== undefined ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.breached ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.blockaded ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.manualStopKind === 'tour_bus' ? 3 : t.manualStopKind === 'tram' ? 2 : t.manualStopKind === 'bus' ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + ((t.tramRouteMask ?? 0) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.roadCondition ?? 100) < 60 ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.waterPipe ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + strSigId(t.parkStyle ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.plazaStyle ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.canalStyle ?? '')) | 0;
  // [feat-budget-emergency]
  if (t.structure === 'park') h = (Math.imul(h, 31) + getParkDrynessBucket(t.ownerCivId)) | 0; // dry parks redraw
  // [/feat-budget-emergency]
  h = (Math.imul(h, 31) + strSigId(t.casinoTheme ?? '')) | 0;
  h = (Math.imul(h, 31) + effectiveDesignSeed(t)) | 0; // a rerolled lot redraws
  h = (Math.imul(h, 31) + ((t.ordLook ?? 0) | 0)) | 0; // ordinance marks: green roofs, toll gantry, neon, heritage lamps
  // a landfill's mound height follows its fill: rebuild the chunk only when the bucketed step changes (utilityPlants.ts)
  if (t.structure === 'landfill') h = (Math.imul(h, 31) + landfillFillBucket(t.landfillFill) + 1) | 0;
  if (t.multiTileOrigin) {
    h = (Math.imul(h, 31) + (t.multiTileOrigin.x | 0)) | 0;
    h = (Math.imul(h, 31) + (t.multiTileOrigin.y | 0)) | 0;
  }
  if (t.multiTileSize) {
    h = (Math.imul(h, 31) + (t.multiTileSize.w | 0)) | 0;
    h = (Math.imul(h, 31) + (t.multiTileSize.h | 0)) | 0;
  }
  // a skybridge span is part of its owner tower's mesh: linking or unlinking must redraw that chunk
  if (t.skybridgeTo) h = (Math.imul(h, 31) + (t.skybridgeTo.y * MAP_SIZE + t.skybridgeTo.x + 1)) | 0;
  if (t.elevatedDeck) {
    const ed = t.elevatedDeck;
    h = (Math.imul(h, 31) + (100 + (ed.kind === 'highway' ? 1 : ed.kind === 'hsr' ? 3 : 2) * 10 + (ed.roadDir ?? 9) + (ed.isRamp ? 50 : 0))) | 0;
    h = (Math.imul(h, 31) + ((ed.rampConnectDir ?? 9) | 0)) | 0;
    h = (Math.imul(h, 31) + ((ed.partnerOffset?.x ?? 0) | 0)) | 0;
    h = (Math.imul(h, 31) + ((ed.partnerOffset?.y ?? 0) | 0)) | 0;
    h = (Math.imul(h, 31) + ((ed.interchangeId ?? -1) | 0)) | 0;
    h = (Math.imul(h, 31) + (ed.rampLen ?? 0) * 3 + (ed.rampStep ?? 0)) | 0;
    if (ed.atGrade) h = (Math.imul(h, 31) + ed.atGrade.y * MAP_SIZE + ed.atGrade.x + (ed.atGrade.stem ?? 0) * 7) | 0;
    if (ed.interchangeKind) h = (Math.imul(h, 31) + strSigId(ed.interchangeKind)) | 0;
    if (ed.diagEdges) h = (Math.imul(h, 31) + (ed.diagEdges | 0)) | 0;
    if (ed.curveGeom) {
      const cg = ed.curveGeom;
      h =
        (Math.imul(h, 31) +
          Math.round(cg.inPt[0] * 100) +
          Math.round(cg.inPt[1] * 100) * 7 +
          Math.round(cg.ctrlPt[0] * 100) * 13 +
          Math.round(cg.ctrlPt[1] * 100) * 19 +
          Math.round(cg.outPt[0] * 100) * 29 +
          Math.round(cg.outPt[1] * 100) * 37) |
        0;
    }
    if (ed.level && ed.level > 1) h = (Math.imul(h, 31) + (ed.level | 0)) | 0;
  }
  if (t.subwayStationRot !== undefined) {
    h = (Math.imul(h, 31) + 700 + (t.subwayStationRot | 0)) | 0;
  }
  if (t.tunnelTube) {
    const tt = t.tunnelTube;
    h =
      (Math.imul(h, 31) +
        (300 +
          (tt.isPortal ? 1 : 0) +
          (tt.portalDir ?? 9) * 3 +
          (tt.kind === 'rail' ? 100 : 0) +
          (tt.axis === 'EW' ? 200 : 0) +
          (tt.boreKind === 'underwater' ? 400 : 0))) |
      0;
    h = (Math.imul(h, 31) + (tt.groupId | 0)) | 0;
    h = (Math.imul(h, 31) + strSigId(tt.roadStyle ?? '')) | 0;
    h = (Math.imul(h, 31) + ((tt.roadDir ?? 9) | 0)) | 0;
  }
  const flags =
    (t.hasBusStop ? 1 : 0) +
    (t.hasSubwayStation ? 2 : 0) +
    (t.drawbridgeOpen ? 4 : 0) +
    (t.hasRailCrossing ? 8 : 0) +
    (t.historic ? 16 : 0) +
    (t.hasOverpass ? 32 : 0) +
    (t.isTunnel ? 64 : 0) +
    (t.viaductHalt ? 128 : 0) +
    (t.sunkenHighway ? 256 : 0) +
    (t.hasBikeLane ? 512 : 0) +
    (t.hasEncampment ? 1024 : 0) +
    (t.hasTourBusStop ? 2048 : 0) +
    (t.underCanal ? 4096 : 0) +
    (t.hasWaterfall ? 8192 : 0) +
    (t.cemeteryConsecrated ? 16384 : 0) +
    (t.cemeteryTransferring ? 32768 : 0) +
    (t.excavated ? 65536 : 0);
  h = (Math.imul(h, 31) + flags) | 0;
  h = (Math.imul(h, 31) + strSigId(t.parkCapStyle ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.ruinKind ?? '')) | 0;
  if (t.structure === 'cemetery') {
    const cap = cemeteryLotCapacity(t);
    const fillBucket = (t.cemeteryUsed ?? 0) <= 0 ? 0 : Math.min(3, Math.ceil(((t.cemeteryUsed ?? 0) / cap) * 3));
    h = (Math.imul(h, 31) + fillBucket) | 0;
  }
  if (t.structure === 'homeless_shelter' || t.structure === 'crematorium') {
    h = (Math.imul(h, 31) + (t.watered === false ? 0 : 1)) | 0;
  }
  h = (Math.imul(h, 31) + ((t.bridgeGroupId ?? -1) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.ownerCivId ?? -1) | 0)) | 0;
  return h;
}

/**
 * Tiles outside the window [xs, xe) x [ys, ye) that a chunk's expressway overpasses read. An overpass deck depends on
 * its approach tiles (landing, gap before the next overpass) and on how those and the tiles beyond them connect, so a
 * ramp tile at the chunk edge must redraw when a tile up to OVERPASS_INFLUENCE_RADIUS away from an overpass in view
 * changes, even though that tile is more than the 1-tile halo out. Returned in scan order, each once.
 */
export function overpassHaloTiles(tiles: Tile[][], xs: number, xe: number, ys: number, ye: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let seen: Set<number> | null = null;
  const R = OVERPASS_INFLUENCE_RADIUS;
  for (let y = ys; y < ye; y++) {
    const row = tiles[y];
    for (let x = xs; x < xe; x++) {
      if (!row[x].hasOverpass) continue;
      seen ??= new Set<number>();
      for (let yy = Math.max(0, y - R); yy <= Math.min(MAP_SIZE - 1, y + R); yy++) {
        for (let xx = Math.max(0, x - R); xx <= Math.min(MAP_SIZE - 1, x + R); xx++) {
          if (xx >= xs && xx < xe && yy >= ys && yy < ye) continue;
          const k = yy * MAP_SIZE + xx;
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({ x: xx, y: yy });
        }
      }
    }
  }
  return out;
}

/**
 * Tiles outside the window [xs, xe) x [ys, ye) that a chunk's el-rail decks read. A deck's height follows the ground
 * up to EL_RAIL_PROFILE_RADIUS tiles along the viaduct, and a ramp reads the deck up to two tiles further, so the
 * chunk must redraw when any of those change. Returned each once.
 */
export function elRailHaloTiles(tiles: Tile[][], xs: number, xe: number, ys: number, ye: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let seen: Set<number> | null = null;
  const R = EL_RAIL_PROFILE_RADIUS + 2;
  for (let y = ys; y < ye; y++) {
    const row = tiles[y];
    for (let x = xs; x < xe; x++) {
      const elKind = row[x].elevatedDeck?.kind;
      if (elKind !== 'el_rail' && elKind !== 'hsr') continue;
      seen ??= new Set<number>();
      for (let yy = Math.max(0, y - R); yy <= Math.min(MAP_SIZE - 1, y + R); yy++) {
        const reach = R - Math.abs(yy - y);
        for (let xx = Math.max(0, x - reach); xx <= Math.min(MAP_SIZE - 1, x + reach); xx++) {
          if (xx >= xs && xx < xe && yy >= ys && yy < ye) continue;
          const k = yy * MAP_SIZE + xx;
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({ x: xx, y: yy });
        }
      }
    }
  }
  return out;
}

/** The parts of a tile the el-rail profile reads: its height, water, and the viaduct standing on it. */
function elRailProfileSig(t: Tile): number {
  const elKind = t.elevatedDeck?.kind;
  const d = elKind === 'el_rail' || elKind === 'hsr' ? t.elevatedDeck : undefined;
  const deck = d ? 1 + (d.isRamp ? 1 + ((d.rampConnectDir ?? 0) << 2) + ((d.rampStep ?? 0) << 6) + ((d.rampLen ?? 0) << 8) : 0) : 0;
  return (t.elevation & 0xf) | (isWaterTile(t) ? 16 : 0) | (deck << 5);
}

const SIG_NON_PAD_STRUCTURES = new Set<string>([
  'none',
  'road',
  'bridge',
  'rail_track',
  'rail_bridge',
  'canal',
  'canal_footbridge',
  'aqueduct',
  'pedestrian_street',
]);

function isBridgeTile(t: Tile | undefined): boolean {
  return Boolean(t && (t.structure === 'bridge' || t.structure === 'rail_bridge' || t.structure === 'drawbridge'));
}

// [review-fix] L1: the lot builder reads the district's specialty (street props) and architecture theme through
// `tile.districtId`, but neither lives on the tile, so `tileSig` could not see a specialty change and the chunk never
// rebuilt. This maps district id -> a small hash of (specialization, archTheme); computeChunkSignature folds it in for
// the tiles of the chunk, so a change dirties exactly the chunks that contain that district's tiles.
export type DistrictSigMap = ReadonlyMap<number, number>;
const NO_DISTRICT_SIGS: DistrictSigMap = new Map<number, number>();
export function districtSigMap(districts: readonly CityDistrict[] | undefined): DistrictSigMap {
  if (!districts || districts.length === 0) return NO_DISTRICT_SIGS;
  let out: Map<number, number> | null = null;
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    const spec = d.specialization;
    const theme = d.archTheme;
    if ((!spec || spec === 'general') && !theme) continue;
    if (!out) out = new Map<number, number>();
    out.set(d.id, (Math.imul(strSigId(spec ?? 'general'), 31) + strSigId(theme ?? '')) | 0);
  }
  return out ?? NO_DISTRICT_SIGS;
}

/**
 * Chunks that keep their old picture because a shot is in the air at one of their buildings (`ChunkShotHold`): chunk
 * index -> the signature they were built with. While a chunk is listed, `computeChunkSignature` reports that signature
 * instead of reading the tiles, so every "did this chunk change?" check says no and the meshes on screen stay as they
 * are. The sim has already rewritten the tile (damage, a fire, ruins); only the picture waits for the shell.
 *
 * One renderer exists at a time, and it sets this every frame (`stepShotHolds`). Null means nothing is held.
 */
let heldChunkSigs: ReadonlyMap<number, number> | null = null;
export function setHeldChunkSigs(sigs: ReadonlyMap<number, number> | null): void {
  heldChunkSigs = sigs;
}

export function computeChunkSignature(tiles: Tile[][], cx: number, cy: number, districtSigs?: DistrictSigMap): number {
  if (heldChunkSigs !== null && heldChunkSigs.size > 0) {
    const frozen = heldChunkSigs.get(cy * CHUNKS_PER_SIDE + cx);
    if (frozen !== undefined) return frozen;
  }
  let h = 7;
  const x0 = cx * CHUNK;
  const x1 = Math.min(MAP_SIZE, (cx + 1) * CHUNK);
  const y0 = cy * CHUNK;
  const y1 = Math.min(MAP_SIZE, (cy + 1) * CHUNK);
  const xs = Math.max(0, x0 - 1);
  const xe = Math.min(MAP_SIZE, (cx + 1) * CHUNK + 1);
  const ys = Math.max(0, y0 - 1);
  const ye = Math.min(MAP_SIZE, (cy + 1) * CHUNK + 1);
  let wMinX = MAP_SIZE;
  let wMaxX = -1;
  let wMinY = MAP_SIZE;
  let wMaxY = -1;
  let seamHighwayTiles: number[] | null = null;
  let bridgeSeeds: number[] | null = null;
  let interchangeOrigins: number[] | null = null;
  let straddlerOrigins: number[] | null = null;

  for (let y = ys; y < ye; y++) {
    const row = tiles[y];
    const inChunkY = y >= y0 && y < y1;
    for (let x = xs; x < xe; x++) {
      const t = row[x];
      h = (Math.imul(h, 16777619) ^ tileSig(t)) | 0;
      if (t.structure === 'highway_interchange') {
        const ox = t.multiTileOrigin?.x ?? x;
        const oy = t.multiTileOrigin?.y ?? y;
        const ok: number = oy * MAP_SIZE + ox;
        if (!interchangeOrigins) interchangeOrigins = [];
        if (!interchangeOrigins.includes(ok)) interchangeOrigins.push(ok);
      }
      if (inChunkY && x >= x0 && x < x1) {
        if (isWaterTile(t) || ((t.structure === 'canal' || t.structure === 'canal_footbridge') && t.elevation === 0)) {
          if (x < wMinX) wMinX = x;
          if (x > wMaxX) wMaxX = x;
          if (y < wMinY) wMinY = y;
          if (y > wMaxY) wMaxY = y;
        }
        if (isBridgeTile(t)) {
          if (!bridgeSeeds) bridgeSeeds = [];
          bridgeSeeds.push(y * MAP_SIZE + x);
        }
        // A multi-tile lot whose origin lies in a neighbouring chunk but whose footprint reaches into this one.
        const mo = t.multiTileOrigin;
        if (mo && (mo.x < x0 || mo.x >= x1 || mo.y < y0 || mo.y >= y1)) {
          const mk = mo.y * MAP_SIZE + mo.x;
          if (!straddlerOrigins) straddlerOrigins = [];
          if (!straddlerOrigins.includes(mk)) straddlerOrigins.push(mk);
        }
        if (
          t.elevatedDeck?.kind === 'highway' &&
          (x <= x0 + 1 || x >= x1 - 2 || y <= y0 + 1 || y >= y1 - 2)
        ) {
          if (!seamHighwayTiles) seamHighwayTiles = [];
          seamHighwayTiles.push(y * MAP_SIZE + x);
        }
      }
    }
  }
  // [review-fix] L1: district specialty / theme of the tiles this chunk builds (see districtSigMap)
  if (districtSigs && districtSigs.size > 0) {
    for (let y = y0; y < y1; y++) {
      const row = tiles[y];
      for (let x = x0; x < x1; x++) {
        const did = row[x].districtId;
        if (did == null) continue;
        const code = districtSigs.get(did);
        if (code === undefined) continue;
        h = (Math.imul(h, 16777619) ^ (y * MAP_SIZE + x)) | 0;
        h = (Math.imul(h, 16777619) ^ code) | 0;
      }
    }
  }
  // 3-tile terrain elevation/pad/water ring: Gaussian smooth-field (GAUSS_SPAN = 6) reads vertexH[x0-2..x1+2],
  // which depends on tile elevation, pad origin elevation, and water flags up to 3 tiles outside [x0, x1) x [y0, y1).
  const tx0 = Math.max(0, x0 - 3);
  const tx1 = Math.min(MAP_SIZE, (cx + 1) * CHUNK + 3);
  const ty0 = Math.max(0, y0 - 3);
  const ty1 = Math.min(MAP_SIZE, (cy + 1) * CHUNK + 3);
  for (let yy = ty0; yy < ty1; yy++) {
    const row = tiles[yy];
    const inY = yy >= ys && yy < ye;
    for (let xx = tx0; xx < tx1; xx++) {
      if (inY && xx >= xs && xx < xe) {
        xx = xe - 1;
        continue;
      }
      const rt = row[xx];
      const isPad = SIG_NON_PAD_STRUCTURES.has(rt.structure) ? 0 : 1;
      const oTile = isPad && rt.multiTileOrigin ? tiles[rt.multiTileOrigin.y]?.[rt.multiTileOrigin.x] : undefined;
      const effElev = (oTile ? oTile.elevation : rt.elevation) & 0xf;
      const wBit = isWaterTile(rt) ? 1 : 0;
      const v = (effElev << 2) | (isPad << 1) | wBit;
      h = (Math.imul(h, 16777619) ^ ((yy * MAP_SIZE + xx) * 31 + v)) | 0;
    }
  }
  // One-tile beaches (terrainField.ts) read sand and bare ground past the ring above. Fold what they decide along the
  // chunk's border, so only an edit that changes a beach here rebuilds it.
  for (let i = 0; i <= CHUNK; i++) {
    const vx = x0 + i, vy = y0 + i;
    const thin =
      (isThinBeachEdge(tiles, vx, y0) ? 1 : 0) | (isThinBeachEdge(tiles, vx, y1) ? 2 : 0) |
      (isThinBeachEdge(tiles, x0, vy) ? 4 : 0) | (isThinBeachEdge(tiles, x1, vy) ? 8 : 0);
    let ramp = 0;
    if (i < CHUNK) {
      ramp =
        beachRampCorners(tiles, vx, y0) | (beachRampCorners(tiles, vx, y1 - 1) << 4) |
        (beachRampCorners(tiles, x0, vy) << 8) | (beachRampCorners(tiles, x1 - 1, vy) << 12);
    }
    if (thin || ramp) h = (Math.imul(h, 16777619) ^ ((i << 20) | (ramp << 4) | thin)) | 0;
  }
  // A merged lot whose origin is in this chunk can stick out up to 3 tiles past it, and its builder reads its whole
  // footprint and the ring around it (frontage, water and rail sides): fold the tiles of that ring the window missed.
  for (let y = y0; y < y1; y++) {
    const row = tiles[y];
    for (let x = x0; x < x1; x++) {
      const t = row[x];
      if (!t.multiTileOrigin || !isMultiTilePrimary(t)) continue;
      const { w, h: lh } = getMultiTileSize(t);
      if (x + w < xe && y + lh < ye) continue;
      for (let yy = y - 1; yy <= y + lh; yy++) {
        for (let xx = x - 1; xx <= x + w; xx++) {
          if ((xx >= xs && xx < xe && yy >= ys && yy < ye) || xx < 0 || yy < 0 || xx >= MAP_SIZE || yy >= MAP_SIZE) continue;
          h = (Math.imul(h, 16777619) ^ tileSig(tiles[yy][xx])) | 0;
        }
      }
    }
  }
  // Explicit neighbour-elevated term: a multi-tile station/lot straddling the chunk edge (origin in the next chunk) sees
  // an el_rail (or any neighbour change) on its far side, tiles away from this window. Fold the ring around the whole
  // footprint so this chunk re-meshes when a viaduct connects to the part of the lot that is outside it.
  if (straddlerOrigins) {
    for (let i = 0; i < straddlerOrigins.length; i++) {
      const ok: number = straddlerOrigins[i];
      const ox = ok % MAP_SIZE;
      const oy = (ok / MAP_SIZE) | 0;
      const ot = tiles[oy]?.[ox];
      if (!ot) continue;
      const { w: sw, h: sh } = getMultiTileSize(ot);
      for (let yy = Math.max(0, oy - 1); yy <= Math.min(MAP_SIZE - 1, oy + sh); yy++) {
        for (let xx = Math.max(0, ox - 1); xx <= Math.min(MAP_SIZE - 1, ox + sw); xx++) {
          if (xx >= xs && xx < xe && yy >= ys && yy < ye) continue;
          h = (Math.imul(h, 16777619) ^ (yy * MAP_SIZE + xx)) | 0;
          h = (Math.imul(h, 16777619) ^ tileSig(tiles[yy][xx])) | 0;
        }
      }
    }
  }
  // Any highway_interchange touching [xs, xe) x [ys, ye) reads its 2-tile approach perimeter [ox-2..ox+w+1] x [oy-2..oy+h+1]
  // for paired expressway lanes, cross-streets, and perimeter slip ramps (even when straddling a chunk seam).
  if (interchangeOrigins) {
    for (let i = 0; i < interchangeOrigins.length; i++) {
      const ok: number = interchangeOrigins[i];
      const ox = ok % MAP_SIZE;
      const oy = (ok / MAP_SIZE) | 0;
      const ot = tiles[oy]?.[ox];
      const { w, h: ih } = ot ? getMultiTileSize(ot) : { w: 4, h: 4 };
      const ix0 = Math.max(0, ox - 2);
      const ix1 = Math.min(MAP_SIZE - 1, ox + w + 1);
      const iy0 = Math.max(0, oy - 2);
      const iy1 = Math.min(MAP_SIZE - 1, oy + ih + 1);
      for (let yy = iy0; yy <= iy1; yy++) {
        const row = tiles[yy];
        for (let xx = ix0; xx <= ix1; xx++) {
          if (xx >= xs && xx < xe && yy >= ys && yy < ye) continue;
          h = (Math.imul(h, 16777619) ^ (yy * MAP_SIZE + xx)) | 0;
          h = (Math.imul(h, 16777619) ^ tileSig(row[xx])) | 0;
        }
      }
    }
  }
  // Expressway overpasses read tiles further out than the halo (approach tiles and what joins them): fold those
  for (const p of overpassHaloTiles(tiles, xs, xe, ys, ye)) h = (Math.imul(h, 16777619) ^ tileSig(tiles[p.y][p.x])) | 0;
  for (const p of elRailHaloTiles(tiles, xs, xe, ys, ye)) h = (Math.imul(h, 16777619) ^ elRailProfileSig(tiles[p.y][p.x])) | 0;
  // 2x2 elevated highway elbows (find2x2CornerBlock) and paired highway cross-street checks read up to 2 tiles past
  // the chunk edge when an elevated highway approaches a seam.
  if (seamHighwayTiles) {
    const hxMin = Math.max(0, x0 - 2);
    const hxMax = Math.min(MAP_SIZE - 1, (cx + 1) * CHUNK + 1);
    const hyMin = Math.max(0, y0 - 2);
    const hyMax = Math.min(MAP_SIZE - 1, (cy + 1) * CHUNK + 1);
    const seenHwy = new Set<number>();
    for (let i = 0; i < seamHighwayTiles.length; i++) {
      const sp = seamHighwayTiles[i];
      const sx = sp % MAP_SIZE;
      const sy = (sp / MAP_SIZE) | 0;
      const lx0 = Math.max(hxMin, sx - 3);
      const lx1 = Math.min(hxMax, sx + 3);
      const ly0 = Math.max(hyMin, sy - 3);
      const ly1 = Math.min(hyMax, sy + 3);
      for (let yy = ly0; yy <= ly1; yy++) {
        const row = tiles[yy];
        const inY = yy >= ys && yy < ye;
        for (let xx = lx0; xx <= lx1; xx++) {
          if (inY && xx >= xs && xx < xe) continue;
          const pk = yy * MAP_SIZE + xx;
          if (seenHwy.has(pk)) continue;
          seenHwy.add(pk);
          h = (Math.imul(h, 16777619) ^ pk) | 0;
          h = (Math.imul(h, 16777619) ^ tileSig(row[xx])) | 0;
        }
      }
    }
  }
  // Cross-chunk bridges: getBridgeSpanInfo / getBridgeDeckHeightAtFrac depend on the entire connected bridge span and
  // its shore/elevated abutments, which may sit in neighbouring chunks.
  if (bridgeSeeds) {
    const visited = new Set<number>(bridgeSeeds);
    const extra = new Set<number>();
    for (let qi = 0; qi < bridgeSeeds.length; qi++) {
      const cur = bridgeSeeds[qi];
      const bx = cur % MAP_SIZE;
      const by = (cur / MAP_SIZE) | 0;
      const nx0 = Math.max(0, bx - 2);
      const nx1 = Math.min(MAP_SIZE - 1, bx + 2);
      const ny0 = Math.max(0, by - 2);
      const ny1 = Math.min(MAP_SIZE - 1, by + 2);
      for (let ny = ny0; ny <= ny1; ny++) {
        for (let nx = nx0; nx <= nx1; nx++) {
          if (nx < xs || nx >= xe || ny < ys || ny >= ye) {
            extra.add(ny * MAP_SIZE + nx);
          }
        }
      }
      if (bx > 0 && isBridgeTile(tiles[by][bx - 1]) && !visited.has(cur - 1)) {
        visited.add(cur - 1);
        bridgeSeeds.push(cur - 1);
      }
      if (bx + 1 < MAP_SIZE && isBridgeTile(tiles[by][bx + 1]) && !visited.has(cur + 1)) {
        visited.add(cur + 1);
        bridgeSeeds.push(cur + 1);
      }
      if (by > 0 && isBridgeTile(tiles[by - 1][bx]) && !visited.has(cur - MAP_SIZE)) {
        visited.add(cur - MAP_SIZE);
        bridgeSeeds.push(cur - MAP_SIZE);
      }
      if (by + 1 < MAP_SIZE && isBridgeTile(tiles[by + 1][bx]) && !visited.has(cur + MAP_SIZE)) {
        visited.add(cur + MAP_SIZE);
        bridgeSeeds.push(cur + MAP_SIZE);
      }
    }
    if (extra.size > 0) {
      const sorted = Array.from(extra).sort((a, b) => a - b);
      for (let i = 0; i < sorted.length; i++) {
        const p = sorted[i];
        h = (Math.imul(h, 16777619) ^ p) | 0;
        h = (Math.imul(h, 16777619) ^ tileSig(tiles[(p / MAP_SIZE) | 0][p % MAP_SIZE])) | 0;
      }
    }
  }
  // Waterfront reflections (REFLECT_RADIUS = 4): only scan the narrow 2..4-tile border strip adjacent to water in this chunk.
  if (wMinX <= wMaxX) {
    const rx0 = Math.max(0, Math.max(x0, wMinX) - REFLECT_RADIUS);
    const rx1 = Math.min(MAP_SIZE, Math.min(x1, wMaxX + 1) + REFLECT_RADIUS);
    const ry0 = Math.max(0, Math.max(y0, wMinY) - REFLECT_RADIUS);
    const ry1 = Math.min(MAP_SIZE, Math.min(y1, wMaxY + 1) + REFLECT_RADIUS);
    if (rx0 < xs || rx1 > xe || ry0 < ys || ry1 > ye) {
      for (let yy = ry0; yy < ry1; yy++) {
        const row = tiles[yy];
        const inY = yy >= ys && yy < ye;
        for (let xx = rx0; xx < rx1; xx++) {
          if (inY && xx >= xs && xx < xe) {
            xx = xe - 1;
            continue;
          }
          const rt = row[xx];
          const spec = tileReflectSpec(rt);
          if (spec) {
            h = (Math.imul(h, 16777619) ^ (yy * MAP_SIZE + xx)) | 0;
            h = (Math.imul(h, 16777619) ^ strSigId(rt.structure)) | 0;
            h = (Math.imul(h, 16777619) ^ (rt.level | 0)) | 0;
            h = (Math.imul(h, 16777619) ^ (rt.powered === false ? 0 : 1)) | 0;
            h = (Math.imul(h, 16777619) ^ strSigId(rt.bridgeKind ?? '')) | 0;
          }
        }
      }
    }
  }
  // Water depth bands / beaches depend on the shore distance field, which reaches SHORE_HALO tiles:
  // fold in the water mask of that wider halo so coastline edits nearby re-tint this chunk.
  const wh = waterBitsHash(tiles, x0 - SHORE_HALO, (cx + 1) * CHUNK + SHORE_HALO, y0 - SHORE_HALO, (cy + 1) * CHUNK + SHORE_HALO);
  // District, height and marina readings reach NEIGHBOURHOOD_HALO tiles: fold in what this chunk's lots read there
  // (memoised, so a check costs one cheap halo scan; buildings/neighbourhoodSig.ts).
  const nb = neighbourhoodSig(tiles, cx, cy, h);
  return (Math.imul((Math.imul(h, 16777619) ^ wh) | 0, 16777619) ^ nb) | 0;
}

function tagTerrain(m: THREE.Mesh | null): THREE.Mesh | null {
  if (m) m.userData.terrain = true;
  return m;
}

function tagLod(m: THREE.Mesh | null, lod: 'near' | 'far'): THREE.Mesh | null {
  if (m) m.userData.lod = lod;
  return m;
}

/** The chunk's light-beam mesh, if it has any: no shadows either way. */
function beamMesh(batches: ChunkBatches): THREE.Mesh | null {
  return batches.beam?.toMesh(getBeamMaterial(), false, false) ?? null;
}

/** The chunk's wind-animated flag cloth mesh, if it has any (near LOD only). */
function flagMesh(batches: ChunkBatches): THREE.Mesh | null {
  return tagLod(batches.flag?.toMesh(getFlagMaterial(), true, false, true) ?? null, 'near');
}

export function makeBatches(): ChunkBatches {
  return {
    // Building LOD: near-only detail / far-only substitutes packed into the same meshes (see BLDG_LOD_ZOOM).
    solid: new GeoBatch('solid').enableLod(),
    emissive: new GeoBatch('emissive').enableLod(),
    glass: new GeoBatch('glass').enableLod(),
    metal: new GeoBatch('metal').enableLod(),
    beam: new GeoBatch('beam'),
    flag: new GeoBatch('flag'),
    // Terrain far LOD: full terraced grid near, merged coplanar grid far (perf/terrainLod.ts, TERRAIN_LOD_ZOOM).
    ground: new GeoBatch('ground').enableLod(),
    // Water far LOD: open water merged, shelf tiles 2x2 (water3d.ts, `__perfAB.farWater`); switches with terrain.
    water: new GeoBatch('water').enableLod(),
    treeNear: new GeoBatch('treeNear'),
    treeFar: new GeoBatch('treeFar'),
  };
}

export function releaseBatches(batches: ChunkBatches): void {
  batches.ground.release();
  batches.solid.release();
  batches.emissive.release();
  batches.glass.release();
  batches.metal.release();
  batches.beam?.release();
  batches.flag?.release();
  batches.water.release();
  batches.treeNear?.release();
  batches.treeFar?.release();
}

/** Below this camera zoom the far (cheap) vegetation LOD replaces full-detail trees. */
export const TREE_LOD_ZOOM = 0.75;
/**
 * Below this camera zoom buildings switch to their far LOD: near-only detail (roof clutter, props, sills,
 * mullions, per-pane windows) is dropped and far-only substitutes (merged window bands, cheap lot trees) are
 * drawn instead. Both live in the same packed geometry, so the switch is a draw-range change.
 */
export const BLDG_LOD_ZOOM = 0.65;
/** Below this zoom the ground mesh draws its merged far LOD (perf/terrainLod.ts); same switch as the trees. */
export const TERRAIN_LOD_ZOOM = 0.75;

export const MAX_LAMP_POOLS = 16384;
/** Drawn pool width as a fraction of the placement diameter. */
const LAMP_POOL_SPREAD = 0.8;
/** Minimum spacing of lamp-pool rebuilds while chunk rebuilds are still queued (see Renderer3D.render). */
export const LAMP_POOL_REBUILD_MIN_MS = 250;
export const LAMP_WARM: readonly [number, number, number] = [1.0, 0.55, 0.18];
export const LAMP_WARM_SOFT: readonly [number, number, number] = [0.65, 0.36, 0.12];
export const LAMP_COOL: readonly [number, number, number] = [0.62, 0.76, 0.96];
/** Dim, warm amber oil/gas-lantern spill for unpowered historic cobblestone streets, canals & wooden bridges. */
export const LAMP_OIL: readonly [number, number, number] = [0.48, 0.22, 0.06];

export interface LampPoolPlacement {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  diameter: number;
  color: readonly [number, number, number];
  tier: 1 | 2;
}

export interface LampPoolCollectionResult {
  pools: LampPoolPlacement[];
  tier1Total: number;
  tier2Total: number;
  truncated: boolean;
}

type LampPoolSurface = 'ground' | 'bridge' | 'highway' | 'overpass' | 'fixed';

const COMMERCIAL_PLAZA_LAMP_STRUCTS = new Set<string>([
  'emporium',
  'market',
  'tavern',
  'bank',
  // nightlife venues light their forecourts like the tavern does
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'neon_casino',
  'pool_hall',
  'card_room',
  'gay_bar',
]);

const CIVIC_LANDMARK_LAMP_STRUCTS = new Set<string>([
  'courthouse',
  'museum',
  'art_museum',
  'natural_history_museum',
  'cathedral',
  'service_plaza',
  'amphitheater',
  'grand_central',
  'town_hall',
  'opera_house',
  'train_station',
  'ferry_terminal',
  'cargo_seaport',
  'stadium',
  'arena',
  'post_office',
  'hospital',
  'cemetery',
  'crematorium',
  'homeless_shelter',
  'school',
  'high_school',
  'university',
  'library',
  'academy',
  'science_hall',
  'campus_dorm',
  'campus_quad',
  'campus_field',
  'student_union',
  'lecture_hall',
  'campus_chapel',
  'fire_station',
  'police_station',
  'transit_depot',
  'metro_station',
  'mayors_manor',
  'mayors_statue',
  'botanical_dome',
  'stock_exchange',
  'observation_tower',
  'lighthouse',
  'shrine',
  'war_memorial',
  'transit_portal',
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'fire_aviation_base',
  'police_hq',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'vertical_farm',
  'desalination_plant',
  'fusion_reactor',
  'cinema',
  'aquatics_center',
  'public_bathhouse',
  'botanical_conservatory',
]);

export function isLotLit(t: Tile): boolean {
  return (
    (t.buildProgress ?? 100) >= 100 &&
    t.powered !== false &&
    t.missingUtility !== 'power' &&
    !isAbandonedLook(t) &&
    !(t.maxHp > 0 && t.hp < t.maxHp * 0.45)
  );
}

function forEachLampPoolCandidate(
  tiles: Tile[][],
  emit: (
    tier: 1 | 2,
    lx: number,
    lz: number,
    diameter: number,
    surface: LampPoolSurface,
    color: readonly [number, number, number],
    fixedY?: number
  ) => void
): void {
  const mapH = tiles.length;
  const mapW = tiles[0]?.length ?? 0;
  for (let ty = 0; ty < mapH; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = 0; tx < mapW; tx++) {
      const t = row[tx];
      if (!t) continue;
      if (t.isTunnel || (t.tunnelTube && !t.tunnelTube.isPortal)) continue;
      const st = t.structure;
      const powered = t.powered !== false;

      // Elevated highways, ramps & interchanges (electric lighting: off when unpowered)
      if (st === 'highway_interchange') {
        if (powered && isMultiTilePrimary(t)) {
          const { w, h } = getMultiTileSize(t);
          emit(1, tx + w * 0.5, ty + h * 0.5, 2.6, 'fixed', LAMP_COOL, tileBaseY(t) + HIGHWAY_DECK_H + 0.04);
        }
        continue;
      }
      if (st === 'highway_ramp' || (t.elevatedDeck?.isRamp && t.elevatedDeck.kind !== 'el_rail')) {
        if (powered) emit(1, tx + 0.5, ty + 0.5, 1.75, 'highway', LAMP_COOL);
        continue;
      }
      if (t.elevatedDeck?.kind === 'highway') {
        if (powered) {
          const pOff = t.elevatedDeck.partnerOffset;
          if (pOff && (pOff.x !== 0 || pOff.y !== 0)) {
            if (pOff.x >= 0 && pOff.y >= 0 && (tx + ty) % 2 === 0) {
              const isNS = pOff.x !== 0;
              const seamX = isNS ? tx + 1.0 : tx + 0.5;
              const seamZ = isNS ? ty + 0.5 : ty + 1.0;
              emit(1, seamX, seamZ, 2.35, 'highway', LAMP_COOL);
            }
          } else if ((tx + ty) % 2 === 0) {
            emit(1, tx + 0.5, ty + 0.5, 1.95, 'highway', LAMP_COOL);
          }
        }
      }

      if (st === 'none') continue;
      if (st === 'road') {
        if (t.sunkenHighway) {
          if (t.parkCapStyle) {
            if (powered && (tx + ty) % 2 === 0) emit(1, tx + 0.5, ty + 0.5, 1.75, 'ground', LAMP_WARM);
          } else if (powered && (tx + ty) % 2 === 0) {
            emit(1, tx + 0.5, ty + 0.5, 1.85, 'fixed', LAMP_COOL, tileBaseY(t) - SUNKEN_HIGHWAY_DEPTH + 0.036);
          }
          continue;
        }
        const rs = t.roadStyle ?? 'cobble';
        if (rs === 'cobble') {
          if (powered) {
            emit(1, tx + 0.16, ty + 0.16, 1.15, 'ground', LAMP_WARM);
            emit(2, tx + 0.84, ty + 0.84, 1.15, 'ground', LAMP_WARM);
          } else if ((tx + ty) % 2 === 0) {
            // Unpowered historic cobblestone streets run on dim, intimate oil lanterns
            emit(2, tx + 0.16, ty + 0.16, 0.88, 'ground', LAMP_OIL);
          }
        } else if (!powered) {
          // Modern electric streets/avenues/highways go dark without grid power
        } else if (rs === 'street') {
          if ((tx + ty) % 2 === 0) {
            emit(1, tx + 0.18, ty + 0.18, 1.85, 'ground', LAMP_WARM);
          } else {
            emit(2, tx + 0.82, ty + 0.82, 1.45, 'ground', LAMP_WARM_SOFT);
          }
        } else if (rs === 'one_way' && (tx + ty) % 2 === 0) {
          emit(1, tx + 0.82, ty + 0.18, 1.85, 'ground', LAMP_WARM);
        } else if (rs === 'tree_avenue' && (tx + ty) % 2 === 0) {
          emit(1, tx + 0.5, ty + 0.5, 2.05, 'ground', LAMP_WARM);
        } else if (rs === 'bus_tram' && (tx + ty) % 2 === 0) {
          emit(1, tx + 0.5, ty + 0.5, 2.05, 'ground', LAMP_WARM);
        } else if (rs === 'avenue_4lane' && (tx + ty) % 2 === 1) {
          emit(1, tx + 0.5, ty + 0.5, 2.1, 'ground', LAMP_WARM);
        } else if (rs === 'highway' && (tx + ty) % 2 === 0) {
          const isOver = isOverpassTile(t) || overpassLift(tiles, tx + 0.5, ty + 0.5) > 0.01;
          if (isOver) {
            emit(1, tx + 0.5, ty + 0.5, 2.05, 'overpass', LAMP_COOL);
          } else {
            emit(1, tx + 0.5, ty + 0.5, 1.95, 'ground', LAMP_COOL);
          }
        }
      } else if (st === 'pedestrian_street') {
        if (powered) {
          emit(1, tx + 0.78, ty + 0.22, 1.85, 'ground', LAMP_WARM);
        } else if ((tx + ty) % 2 === 0) {
          emit(2, tx + 0.78, ty + 0.22, 0.9, 'ground', LAMP_OIL);
        }
      } else if (st === 'roundabout') {
        if (powered) {
          emit(1, tx + 0.5, ty + 0.5, 2.3, 'ground', LAMP_WARM);
        } else if ((t.roadStyle ?? 'cobble') === 'cobble') {
          emit(2, tx + 0.5, ty + 0.5, 1.05, 'ground', LAMP_OIL);
        }
      } else if (st === 'toll_booth') {
        if (powered) emit(1, tx + 0.5, ty + 0.5, 2.1, 'ground', LAMP_COOL);
      } else if ((st === 'canal' || st === 'canal_footbridge') && (tx + ty) % 2 === 0) {
        const m = computeRoadTileTopology(tiles, tx, ty).canalMask;
        if ((m & 1) === 0 || (m & 8) === 0) {
          emit(powered ? 1 : 2, tx + 0.18, ty + 0.18, powered ? 1.7 : 0.9, 'fixed', powered ? LAMP_WARM : LAMP_OIL, tileBaseY(t) + 0.062);
        }
      } else if (st === 'drawbridge' || (st === 'bridge' && t.bridgeKind === 'drawbridge')) {
        if (powered) {
          const info = getBridgeSpanInfo(tiles, tx, ty);
          const latCount = info.latMax - info.latMin + 1;
          if (latCount < 2 || info.isLatPrimary) {
            const latCenter =
              latCount >= 2 ? (info.latMin + info.latMax + 1) * 0.5 : info.axis === 'EW' ? ty + 0.5 : tx + 0.5;
            const lx = info.axis === 'EW' ? tx + 0.5 : latCenter;
            const lz = info.axis === 'EW' ? latCenter : ty + 0.5;
            const isHwyBridge = t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated';
            const col = isHwyBridge ? LAMP_COOL : LAMP_WARM;
            if (t.drawbridgeOpen) {
              if (info.spanLen >= 3 && (info.indexInSpan === 0 || info.indexInSpan === info.spanLen - 1)) {
                emit(1, lx, lz, 1.75, 'bridge', col);
              }
            } else {
              emit(1, lx, lz, 1.85, 'bridge', col);
            }
          }
        }
      } else if (st === 'bridge') {
        const isHistoricBridge = t.bridgeKind === 'stone_arch' || t.bridgeKind === 'covered_bridge';
        if (powered) {
          const info = getBridgeSpanInfo(tiles, tx, ty);
          const latCount = info.latMax - info.latMin + 1;
          const isHwyBridge = t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated';
          const col = isHwyBridge ? LAMP_COOL : LAMP_WARM;
          if (t.bridgeKind === 'suspension' && latCount >= 2) {
            if (info.isLatPrimary && info.indexInSpan % 2 === 0) {
              const latCenter = (info.latMin + info.latMax + 1) * 0.5;
              const lx = info.axis === 'EW' ? tx + 0.5 : latCenter;
              const lz = info.axis === 'EW' ? latCenter : ty + 0.5;
              emit(1, lx, lz, 2.4, 'bridge', col);
            }
          } else if ((tx + ty) % 2 === 0) {
            emit(1, tx + 0.5, ty + 0.5, 1.85, 'bridge', col);
          }
        } else if (isHistoricBridge && (tx + ty) % 2 === 0) {
          emit(2, tx + 0.5, ty + 0.5, 0.95, 'bridge', LAMP_OIL);
        }
      } else if (st === 'park') {
        if ((tx + ty) % 2 === 0 && isLotLit(t)) {
          emit(1, tx + 0.5, ty + 0.5, 1.75, 'ground', LAMP_WARM);
        }
      } else if (COMMERCIAL_PLAZA_LAMP_STRUCTS.has(st) || CIVIC_LANDMARK_LAMP_STRUCTS.has(st)) {
        if (isMultiTilePrimary(t) && isLotLit(t)) {
          const { w, h } = getMultiTileSize(t);
          const isPlaza = COMMERCIAL_PLAZA_LAMP_STRUCTS.has(st);
          const diameter = isPlaza ? (w > 1 || h > 1 ? 2.2 : 1.75) : w > 1 || h > 1 ? 2.45 : 1.85;
          const col = st === 'service_plaza' ? LAMP_COOL : LAMP_WARM;
          emit(1, tx + w * 0.5, ty + h * 0.5, diameter, 'fixed', col, tileBaseY(t) + 0.046);
        }
      }
    }
  }
}

const LAMP_SURFACES: readonly LampPoolSurface[] = ['ground', 'bridge', 'highway', 'overpass', 'fixed'];
const LAMP_COLORS: readonly (readonly [number, number, number])[] = [LAMP_WARM, LAMP_WARM_SOFT, LAMP_COOL, LAMP_OIL];
const lampColorIndex = (c: readonly [number, number, number]): number =>
  c === LAMP_WARM ? 0 : c === LAMP_WARM_SOFT ? 1 : c === LAMP_COOL ? 2 : 3;

/**
 * Reusable struct-of-arrays candidate buffer: one map walk fills it (tier, x, z, diameter, surface, colour index,
 * fixed y), the Bresenham sampling pass then reads it back, so per-tile topology / bridge-span / overpass queries
 * run once per rebuild instead of once per pass. Grows geometrically and is kept between rebuilds.
 */
class LampCandidateBuffer {
  n = 0;
  tier1 = 0;
  tier2 = 0;
  tier: Uint8Array = new Uint8Array(1024);
  surface: Uint8Array = new Uint8Array(1024);
  color: Uint8Array = new Uint8Array(1024);
  x: Float64Array = new Float64Array(1024);
  z: Float64Array = new Float64Array(1024);
  diameter: Float64Array = new Float64Array(1024);
  fixedY: Float64Array = new Float64Array(1024);

  reset(): void {
    this.n = 0;
    this.tier1 = 0;
    this.tier2 = 0;
  }

  private grow(): void {
    const cap = this.tier.length * 2;
    const g8 = (a: Uint8Array): Uint8Array => {
      const b = new Uint8Array(cap);
      b.set(a);
      return b;
    };
    const g64 = (a: Float64Array): Float64Array => {
      const b = new Float64Array(cap);
      b.set(a);
      return b;
    };
    this.tier = g8(this.tier);
    this.surface = g8(this.surface);
    this.color = g8(this.color);
    this.x = g64(this.x);
    this.z = g64(this.z);
    this.diameter = g64(this.diameter);
    this.fixedY = g64(this.fixedY);
  }

  readonly push = (
    tier: 1 | 2,
    lx: number,
    lz: number,
    diameter: number,
    surface: LampPoolSurface,
    color: readonly [number, number, number],
    fixedY?: number
  ): void => {
    if (this.n >= this.tier.length) this.grow();
    const i = this.n++;
    this.tier[i] = tier;
    this.x[i] = lx;
    this.z[i] = lz;
    this.diameter[i] = diameter;
    // 'fixed' without a y falls back to ground sampling, exactly like the old two-pass collector.
    this.surface[i] = surface === 'fixed' && fixedY === undefined ? 0 : LAMP_SURFACES.indexOf(surface);
    this.color[i] = lampColorIndex(color);
    this.fixedY[i] = fixedY ?? 0;
    if (tier === 1) this.tier1++;
    else this.tier2++;
  };
}

/** Struct-of-arrays output of `collectLampPoolsInto` (reused by the renderer, no per-pool objects). */
export interface LampPoolSoA {
  count: number;
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  nx: Float64Array;
  ny: Float64Array;
  nz: Float64Array;
  diameter: Float64Array;
  color: Uint8Array;
  tier: Uint8Array;
}

function ensureLampSoA(out: LampPoolSoA | null, n: number): LampPoolSoA {
  if (out && out.x.length >= n) return out;
  const cap = Math.max(n, 16);
  return {
    count: 0,
    x: new Float64Array(cap),
    y: new Float64Array(cap),
    z: new Float64Array(cap),
    nx: new Float64Array(cap),
    ny: new Float64Array(cap),
    nz: new Float64Array(cap),
    diameter: new Float64Array(cap),
    color: new Uint8Array(cap),
    tier: new Uint8Array(cap),
  };
}

const _lampCandidates = new LampCandidateBuffer();

/**
 * Single map walk + 2-pass Tier-1 / Tier-2 Bresenham spatial sampling (so dense 256x256 maps never drop southern
 * districts when capped at `maxPools`) into a reusable struct-of-arrays. Heights / slope normals are sampled only
 * for kept pools. Returns the (possibly re-allocated) output buffer.
 */
export function collectLampPoolsInto(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  maxPools: number,
  outBuf: LampPoolSoA | null
): { out: LampPoolSoA; tier1Total: number; tier2Total: number; truncated: boolean } {
  const cap = Number.isFinite(maxPools) ? Math.max(0, Math.floor(maxPools)) : MAX_LAMP_POOLS;
  const cand = _lampCandidates;
  cand.reset();
  forEachLampPoolCandidate(tiles, cand.push);
  const tier1Total = cand.tier1;
  const tier2Total = cand.tier2;
  const total = tier1Total + tier2Total;
  const truncated = total > cap;
  const out = ensureLampSoA(outBuf, Math.min(cap, total));
  out.count = 0;
  if (cap === 0 || total === 0) return { out, tier1Total, tier2Total, truncated };

  const budget1 = tier1Total <= cap ? tier1Total : cap;
  const budget2 = tier1Total <= cap ? Math.min(tier2Total, cap - tier1Total) : 0;
  let acc1 = 0;
  let acc2 = 0;

  const sampleSurfaceY = (surface: number, x: number, z: number): number => {
    if (surface === 1) return getRoadDeckHeightAt(mesh, tiles, x, z, 'bridge') + 0.04;
    if (surface === 2) return getRoadDeckHeightAt(mesh, tiles, x, z, 'highway') + 0.04;
    if (surface === 3) return surfaceRoadYAt(mesh, tiles, x, z) + overpassLift(tiles, x, z) + 0.04;
    return groundHeightAt(mesh, tiles, x, z) + ROAD_LIFT + 0.036;
  };

  let k = 0;
  for (let i = 0; i < cand.n && k < cap; i++) {
    const tier = cand.tier[i];
    if (tier === 1) {
      if (tier1Total > budget1) {
        acc1 += budget1;
        if (acc1 < tier1Total) continue;
        acc1 -= tier1Total;
      }
    } else {
      if (budget2 <= 0) continue;
      if (tier2Total > budget2) {
        acc2 += budget2;
        if (acc2 < tier2Total) continue;
        acc2 -= tier2Total;
      }
    }
    const lx = cand.x[i];
    const lz = cand.z[i];
    const surface = cand.surface[i];
    let y: number;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    if (surface === 4) {
      y = cand.fixedY[i];
    } else {
      y = sampleSurfaceY(surface, lx, lz);
      const hx = sampleSurfaceY(surface, lx + 0.2, lz) - sampleSurfaceY(surface, lx - 0.2, lz);
      const hz = sampleSurfaceY(surface, lx, lz + 0.2) - sampleSurfaceY(surface, lx, lz - 0.2);
      const len = Math.hypot(-hx, 0.4, -hz) || 1;
      nx = -hx / len;
      ny = 0.4 / len;
      nz = -hz / len;
    }
    out.x[k] = lx;
    out.y[k] = y;
    out.z[k] = lz;
    out.nx[k] = nx;
    out.ny[k] = ny;
    out.nz[k] = nz;
    out.diameter[k] = cand.diameter[i];
    out.color[k] = cand.color[i];
    out.tier[k] = tier;
    k++;
  }
  out.count = k;
  return { out, tier1Total, tier2Total, truncated };
}

/**
 * Pure lamp-pool placement collector with 2-pass Tier-1 / Tier-2 Bresenham spatial sampling so dense 256x256
 * maps never drop southern districts when capped at `maxPools`. Object form of `collectLampPoolsInto`.
 */
export function collectLampPoolPlacements(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  maxPools = MAX_LAMP_POOLS
): LampPoolCollectionResult {
  const { out, tier1Total, tier2Total, truncated } = collectLampPoolsInto(tiles, mesh, maxPools, null);
  const pools: LampPoolPlacement[] = new Array(out.count);
  for (let i = 0; i < out.count; i++) {
    pools[i] = {
      x: out.x[i],
      y: out.y[i],
      z: out.z[i],
      nx: out.nx[i],
      ny: out.ny[i],
      nz: out.nz[i],
      diameter: out.diameter[i],
      color: LAMP_COLORS[out.color[i]],
      tier: out.tier[i] as 1 | 2,
    };
  }
  return { pools, tier1Total, tier2Total, truncated };
}

/**
 * Reference two-walk implementation (the pre-single-pass collector), kept only so tests can assert the
 * single-pass buffer produces identical pools. Not used at runtime.
 */
export function collectLampPoolPlacementsReference(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  maxPools = MAX_LAMP_POOLS
): LampPoolCollectionResult {
  const cap = Number.isFinite(maxPools) ? Math.max(0, Math.floor(maxPools)) : MAX_LAMP_POOLS;
  let tier1Total = 0;
  let tier2Total = 0;
  forEachLampPoolCandidate(tiles, (tier) => {
    if (tier === 1) tier1Total++;
    else tier2Total++;
  });
  const pools: LampPoolPlacement[] = [];
  if (cap === 0 || (tier1Total === 0 && tier2Total === 0)) {
    return { pools, tier1Total, tier2Total, truncated: tier1Total + tier2Total > cap };
  }
  const truncated = tier1Total + tier2Total > cap;
  const budget1 = tier1Total <= cap ? tier1Total : cap;
  const budget2 = tier1Total <= cap ? Math.min(tier2Total, cap - tier1Total) : 0;
  let acc1 = 0;
  let acc2 = 0;
  const sampleSurfaceY = (surface: LampPoolSurface, x: number, z: number): number => {
    if (surface === 'bridge') return getRoadDeckHeightAt(mesh, tiles, x, z, 'bridge') + 0.04;
    if (surface === 'highway') return getRoadDeckHeightAt(mesh, tiles, x, z, 'highway') + 0.04;
    if (surface === 'overpass') return surfaceRoadYAt(mesh, tiles, x, z) + overpassLift(tiles, x, z) + 0.04;
    return groundHeightAt(mesh, tiles, x, z) + ROAD_LIFT + 0.036;
  };
  forEachLampPoolCandidate(tiles, (tier, lx, lz, diameter, surface, color, fixedY) => {
    if (pools.length >= cap) return;
    if (tier === 1) {
      if (tier1Total > budget1) {
        acc1 += budget1;
        if (acc1 < tier1Total) return;
        acc1 -= tier1Total;
      }
    } else {
      if (budget2 <= 0) return;
      if (tier2Total > budget2) {
        acc2 += budget2;
        if (acc2 < tier2Total) return;
        acc2 -= tier2Total;
      }
    }
    let y: number;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    if (surface === 'fixed' && fixedY !== undefined) {
      y = fixedY;
    } else {
      y = sampleSurfaceY(surface, lx, lz);
      const hx = sampleSurfaceY(surface, lx + 0.2, lz) - sampleSurfaceY(surface, lx - 0.2, lz);
      const hz = sampleSurfaceY(surface, lx, lz + 0.2) - sampleSurfaceY(surface, lx, lz - 0.2);
      const len = Math.hypot(-hx, 0.4, -hz) || 1;
      nx = -hx / len;
      ny = 0.4 / len;
      nz = -hz / len;
    }
    pools.push({ x: lx, y, z: lz, nx, ny, nz, diameter, color, tier });
  });
  return { pools, tier1Total, tier2Total, truncated };
}
export const MAX_MIRACLE_TILES = 2048;
export const MAX_MIRACLE_RINGS = 32;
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

/**
 * Rotation-0 corner heights (elevation levels: h00, h10, h11, h01) of natural tiles, kept between calls of
 * surfaceViewTileCorners. The 2D overlay pass (renderWorld with overlayOnly) calls it for every visible tile every
 * frame, and deriving naturalTileSurface for each was most of the main-thread frame at wide zoom (perf-internals
 * round 2, docs/features/perf-internals.md).
 *
 * An entry is valid under the same rule as TileHeightCache (overlays3d.ts): the tile's 3x3 natural/sand key
 * (liveTileKey) and its block's height stamp (`mesh.blockStamp`) are unchanged. On top of that, an entry already
 * checked while the mesh had its current (builtVersion, geoVersion) is returned without re-deriving the key, so a
 * frame with no sim tick or edit costs one array read per tile. Every tile edit bumps renderDirtyVersion and so
 * builtVersion once the mesh is rebuilt (renderWorld and Renderer3D rebuild it before reading); invalidate() plus a
 * rebuild can return builtVersion to an old value but always bumps geoVersion.
 */
export class SurfaceCornerCache {
  private mesh: TerrainMeshCache | null = null;
  private tiles: Tile[][] | null = null;
  private built = Number.NaN;
  private geo = Number.NaN;
  private epoch = 0;
  private corners: Float64Array | null = null;
  private natural: Uint8Array | null = null;
  private keys: Int32Array | null = null;
  private stamps: Uint32Array | null = null;
  private checked: Uint32Array | null = null;
  public hits = 0;
  public misses = 0;

  /** Offset of tile (tx, ty)'s four corners in `cornerArray`, or -1 when the tile is not natural (linear corners). */
  public lookup(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): number {
    if (!this.corners) {
      this.corners = new Float64Array(MAP_SIZE * MAP_SIZE * 4);
      this.natural = new Uint8Array(MAP_SIZE * MAP_SIZE);
      this.keys = new Int32Array(MAP_SIZE * MAP_SIZE);
      this.stamps = new Uint32Array(MAP_SIZE * MAP_SIZE);
      this.checked = new Uint32Array(MAP_SIZE * MAP_SIZE);
    }
    const keys = this.keys!;
    const checked = this.checked!;
    if (mesh !== this.mesh || tiles !== this.tiles) {
      this.mesh = mesh;
      this.tiles = tiles;
      keys.fill(-1);
      this.built = Number.NaN;
    }
    if (mesh.builtVersion !== this.built || mesh.geoVersion !== this.geo) {
      this.built = mesh.builtVersion;
      this.geo = mesh.geoVersion;
      this.epoch++;
    }
    const idx = ty * MAP_SIZE + tx;
    if (checked[idx] === this.epoch) {
      this.hits++;
      return this.natural![idx] ? idx * 4 : -1;
    }
    checked[idx] = this.epoch;
    const stamp = mesh.blockStamp[(ty >> GEO_BLOCK_SHIFT) * GEO_BLOCKS + (tx >> GEO_BLOCK_SHIFT)];
    const key = liveTileKey(mesh, tiles, tx, ty);
    if (keys[idx] === key && this.stamps![idx] === stamp) {
      this.hits++;
      return this.natural![idx] ? idx * 4 : -1;
    }
    this.misses++;
    keys[idx] = key;
    this.stamps![idx] = stamp;
    const nat = isNaturalTile(mesh, tiles[ty][tx]);
    this.natural![idx] = nat ? 1 : 0;
    if (!nat) return -1;
    const s = naturalTileSurface(mesh, tiles, tx, ty);
    const n = s.sub;
    const c = this.corners;
    const o = idx * 4;
    c[o] = s.sample(0, 0) / ELEV_UNIT;
    c[o + 1] = s.sample(n, 0) / ELEV_UNIT;
    c[o + 2] = s.sample(n, n) / ELEV_UNIT;
    c[o + 3] = s.sample(0, n) / ELEV_UNIT;
    return o;
  }

  public get cornerArray(): Float64Array {
    return this.corners ?? new Float64Array(0);
  }
}

/** Shared by every caller of surfaceViewTileCorners (2D overlay pass, picking). */
export const surfaceCornerCache = new SurfaceCornerCache();

/**
 * View-space tile corner heights (elevation levels) of the *rendered* 3D ground. Natural tiles are
 * terraced and relief-lifted (terrainField liftRelief) in 3D, so linear mesh corners under-report
 * hills/mountains and screen picking lands on the wrong tile. Pass to screenToTileElevated in 3D.
 * Natural tiles' corners come from `surfaceCornerCache`; `cache = null` derives them afresh (tests compare the two).
 */
export function surfaceViewTileCorners(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number,
  rot: CameraRotation,
  cache: SurfaceCornerCache | null = surfaceCornerCache
): ViewTileCorners & { deck?: { hN: number; hE: number; hS: number; hW: number } } {
  const ground = groundViewTileCorners(mesh, tiles, tx, ty, rot, cache);
  const t = tiles[ty]?.[tx];
  if (!t || !carriesRaisedDeck(t)) return ground;
  // Drawn deck-top corners (same sampler the renderer and traffic use), in elevation levels, view-rotated.
  const e = 1e-3;
  const d00 = getRoadDeckHeightAt(mesh, tiles, tx + e, ty + e) / ELEV_UNIT;
  const d10 = getRoadDeckHeightAt(mesh, tiles, tx + 1 - e, ty + e) / ELEV_UNIT;
  const d11 = getRoadDeckHeightAt(mesh, tiles, tx + 1 - e, ty + 1 - e) / ELEV_UNIT;
  const d01 = getRoadDeckHeightAt(mesh, tiles, tx + e, ty + 1 - e) / ELEV_UNIT;
  let deck = { hN: d00, hE: d10, hS: d11, hW: d01 };
  if (rot === 1) deck = { hN: d01, hE: d00, hS: d10, hW: d11 };
  else if (rot === 2) deck = { hN: d11, hE: d01, hS: d00, hW: d10 };
  else if (rot === 3) deck = { hN: d10, hE: d11, hS: d01, hW: d00 };
  return { ...ground, deck };
}

/** Tiles whose road/rail surface is drawn on a raised deck rather than on the ground. */
function carriesRaisedDeck(t: Tile): boolean {
  if (t.tunnelTube || t.isTunnel) return false;
  return (
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'highway_ramp' ||
    t.structure === 'highway_interchange' ||
    t.elevatedDeck !== undefined
  );
}

function groundViewTileCorners(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number,
  rot: CameraRotation,
  cache: SurfaceCornerCache | null
): ViewTileCorners {
  const t = tiles[ty]?.[tx];
  let h00: number, h10: number, h11: number, h01: number;
  if (cache && t && tx >= 0 && ty >= 0 && tx < MAP_SIZE && ty < MAP_SIZE) {
    const o = cache.lookup(mesh, tiles, tx, ty);
    if (o < 0) return mesh.getViewTileCorners(tiles, tx, ty, rot);
    const c = cache.cornerArray;
    h00 = c[o];
    h10 = c[o + 1];
    h11 = c[o + 2];
    h01 = c[o + 3];
  } else {
    if (!t || !isNaturalTile(mesh, t)) return mesh.getViewTileCorners(tiles, tx, ty, rot);
    const s = naturalTileSurface(mesh, tiles, tx, ty);
    const n = s.sub;
    h00 = s.sample(0, 0) / ELEV_UNIT;
    h10 = s.sample(n, 0) / ELEV_UNIT;
    h11 = s.sample(n, n) / ELEV_UNIT;
    h01 = s.sample(0, n) / ELEV_UNIT;
  }
  let hN = h00;
  let hE = h10;
  let hS = h11;
  let hW = h01;
  if (rot === 1) {
    hN = h01; hE = h00; hS = h10; hW = h11;
  } else if (rot === 2) {
    hN = h11; hE = h01; hS = h00; hW = h10;
  } else if (rot === 3) {
    hN = h10; hE = h11; hS = h01; hW = h00;
  }
  const maxH = Math.max(hN, hE, hS, hW);
  const minH = Math.min(hN, hE, hS, hW);
  return { hN, hE, hS, hW, planar: maxH - minH < 1e-6, maxDelta: maxH - minH };
}

export function computeShadowHalfExtent(halfExtent: number): number {
  return Math.min(180, Math.ceil((halfExtent * 1.15 + 4) * 2) / 2);
}

export interface MiracleHighlightInstanceData {
  tileCount: number;
  ringCount: number;
}

const _mhMat = new THREE.Matrix4();
const _mhPos = new THREE.Vector3();
const _mhQuat = new THREE.Quaternion();
const _mhScale = new THREE.Vector3();
const _mhNorm = new THREE.Vector3();
const _mhCol = new THREE.Color();
const _mhEmpCol = new THREE.Color();
const _mhWhite = new THREE.Color(0xffffff);

export function buildMiracleHighlightInstances(
  state: Pick<WorldState, 'tiles' | 'miracleHighlights'> & { seaLevelCm?: number },
  mesh: TerrainMeshCache,
  tileMatrices: Float32Array,
  tileColors: Float32Array,
  tileAlphas: Float32Array,
  ringMatrices: Float32Array,
  ringColors: Float32Array,
  ringAlphas: Float32Array
): MiracleHighlightInstanceData {
  const highlights = state.miracleHighlights;
  if (!highlights || highlights.length === 0) {
    return { tileCount: 0, ringCount: 0 };
  }
  const tiles = state.tiles;
  const waterY = WATER_Y + computeSeaLevelLift(state.seaLevelCm);
  let tileCount = 0;
  let ringCount = 0;

  const sampleGroundOrWater = (wx: number, wz: number): number => {
    const cx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(wx)));
    const cz = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(wz)));
    const t = tiles[cz]?.[cx];
    if (t && isWaterTile(t)) return waterY;
    // Natural hills are relief-lifted in 3D; sample the rendered surface so highlights sit on top of it.
    return Math.max(waterY, terrainSurfaceHeightAt(mesh, tiles, wx, wz));
  };

  for (let i = 0; i < highlights.length; i++) {
    const mh = highlights[i];
    const tNorm = Math.max(0, Math.min(1, mh.timer / Math.max(1e-3, mh.maxDuration)));
    if (tNorm <= 0) continue;
    const fade = tNorm * tNorm * (3 - 2 * tNorm);
    const tileAlpha = 0.50 * fade;
    const ringAlpha = 0.78 * fade;
    _mhCol.set(mh.color || '#fde047');

    const emitTile = (tx: number, ty: number): void => {
      if (tileCount >= MAX_MIRACLE_TILES) return;
      if (tx < 0 || tx >= MAP_SIZE || ty < 0 || ty >= MAP_SIZE) return;
      const lx = tx + 0.5;
      const lz = ty + 0.5;
      const y = sampleGroundOrWater(lx, lz) + 0.045;
      const hx = sampleGroundOrWater(lx + 0.2, lz) - sampleGroundOrWater(lx - 0.2, lz);
      const hz = sampleGroundOrWater(lx, lz + 0.2) - sampleGroundOrWater(lx, lz - 0.2);
      _mhNorm.set(-hx, 0.4, -hz).normalize();
      _mhQuat.setFromUnitVectors(_UP, _mhNorm);
      _mhPos.set(lx, y, lz);
      _mhScale.set(1, 1, 1);
      _mhMat.compose(_mhPos, _mhQuat, _mhScale);
      _mhMat.toArray(tileMatrices, tileCount * 16);
      const cOff = tileCount * 3;
      tileColors[cOff] = _mhCol.r;
      tileColors[cOff + 1] = _mhCol.g;
      tileColors[cOff + 2] = _mhCol.b;
      tileAlphas[tileCount] = tileAlpha;
      tileCount++;
    };

    if (mh.tiles && mh.tiles.length > 0) {
      for (let k = 0; k < mh.tiles.length && tileCount < MAX_MIRACLE_TILES; k++) {
        emitTile(mh.tiles[k].x, mh.tiles[k].y);
      }
    } else {
      const r = Math.max(0.5, mh.radius);
      const x0 = Math.max(0, Math.floor(mh.x - r));
      const x1 = Math.min(MAP_SIZE - 1, Math.ceil(mh.x + r));
      const y0 = Math.max(0, Math.floor(mh.y - r));
      const y1 = Math.min(MAP_SIZE - 1, Math.ceil(mh.y + r));
      for (let ty = y0; ty <= y1 && tileCount < MAX_MIRACLE_TILES; ty++) {
        for (let tx = x0; tx <= x1 && tileCount < MAX_MIRACLE_TILES; tx++) {
          if (Math.hypot(tx + 0.5 - mh.x, ty + 0.5 - mh.y) <= r + 0.25) {
            emitTile(tx, ty);
          }
        }
      }
    }

    if (ringCount < MAX_MIRACLE_RINGS) {
      const ry = sampleGroundOrWater(mh.x, mh.y) + 0.055;
      const rScale = Math.max(0.5, mh.radius) * (0.9 + 0.15 * (1 - tNorm));
      _mhQuat.identity();
      _mhPos.set(mh.x, ry, mh.y);
      _mhScale.set(rScale, 1, rScale);
      _mhMat.compose(_mhPos, _mhQuat, _mhScale);
      _mhMat.toArray(ringMatrices, ringCount * 16);
      const cOff = ringCount * 3;
      ringColors[cOff] = _mhCol.r;
      ringColors[cOff + 1] = _mhCol.g;
      ringColors[cOff + 2] = _mhCol.b;
      ringAlphas[ringCount] = ringAlpha;
      ringCount++;
      if (mh.empowered && ringCount < MAX_MIRACLE_RINGS) {
        const pulseScale = rScale * (1.18 + 0.06 * Math.sin((1 - tNorm) * Math.PI * 3));
        _mhScale.set(pulseScale, 1, pulseScale);
        _mhMat.compose(_mhPos, _mhQuat, _mhScale);
        _mhMat.toArray(ringMatrices, ringCount * 16);
        _mhEmpCol.copy(_mhCol).lerp(_mhWhite, 0.35);
        const eOff = ringCount * 3;
        ringColors[eOff] = _mhEmpCol.r;
        ringColors[eOff + 1] = _mhEmpCol.g;
        ringColors[eOff + 2] = _mhEmpCol.b;
        ringAlphas[ringCount] = ringAlpha * 0.65;
        ringCount++;
      }
    }
  }

  return { tileCount, ringCount };
}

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

export interface DirtyChunkSyncState {
  lastDirtyVersion: number;
  lastFullDirtyVersion: number;
  /** How many entries of `dirtyTileCoords` were read last time. */
  lastDirtyArrLen: number;
  /** `dirtyTileSeqBase` when last read (WorldState.dirtyTileCoords); omitted means "unchanged since". */
  lastDirtySeqBase?: number;
}

export function collectChunksToEnqueueOnDirty(
  sync: DirtyChunkSyncState,
  state: Pick<
    WorldState,
    'tiles' | 'renderDirtyVersion' | 'renderFullDirtyVersion' | 'dirtyTileCoords' | 'dirtyTileOverflow'
  > & { dirtyTileSeqBase?: number; dirtyTileKind?: Uint8Array | null; districts?: CityDistrict[] }, // [review-fix] L1
  chunkSigs: ReadonlyArray<number>
): { chunks: number[]; fullScan: boolean; hasRoadRailDirty?: boolean; roadRailChunks?: Set<number> } {
  if (state.renderDirtyVersion === sync.lastDirtyVersion) {
    return { chunks: [], fullScan: false, hasRoadRailDirty: false };
  }
  const prevLen = sync.lastDirtyArrLen;
  const len = state.dirtyTileCoords.length;
  const base = state.dirtyTileSeqBase ?? 0;
  const prevBase = sync.lastDirtySeqBase ?? base;
  const fullVer = state.renderFullDirtyVersion ?? 0;
  const fullDirtyChanged = fullVer !== sync.lastFullDirtyVersion;
  // First unread entry. The list may have been trimmed since the last read: that is fine when the trim removed
  // exactly the entries already read; otherwise entries were missed (-1) and only a full scan is safe.
  const start = base === prevBase ? (len < prevLen ? -1 : prevLen) : prevBase + prevLen === base ? 0 : -1;
  const overflowed = Boolean(state.dirtyTileOverflow) || len >= 512;

  sync.lastDirtyVersion = state.renderDirtyVersion;
  sync.lastFullDirtyVersion = fullVer;
  sync.lastDirtyArrLen = len;
  sync.lastDirtySeqBase = base;

  const chunks: number[] = [];
  if (fullDirtyChanged || start < 0 || overflowed || len === start) {
    const dSigs = districtSigMap(state.districts); // [review-fix] L1
    for (let i = 0; i < chunkSigs.length; i++) {
      const cx = i % CHUNKS_PER_SIDE;
      const cy = Math.floor(i / CHUNKS_PER_SIDE);
      if (computeChunkSignature(state.tiles, cx, cy, dSigs) !== chunkSigs[i]) {
        chunks.push(i);
      }
    }
    return { chunks, fullScan: true, hasRoadRailDirty: false };
  }

  const seen = new Set<number>();
  const roadRailChunks = new Set<number>();
  let markRoadRail = false;
  const addChunk = (cx: number, cy: number): void => {
    if (cx < 0 || cy < 0 || cx >= CHUNKS_PER_SIDE || cy >= CHUNKS_PER_SIDE) return;
    const idx = cy * CHUNKS_PER_SIDE + cx;
    if (!seen.has(idx)) {
      seen.add(idx);
      chunks.push(idx);
    }
    if (markRoadRail) roadRailChunks.add(idx);
  };
  const addChunksTouchingTileBorder = (bx: number, by: number): void => {
    const x0 = Math.floor(Math.max(0, bx - 1) / CHUNK);
    const x1 = Math.floor(Math.min(MAP_SIZE - 1, bx + 1) / CHUNK);
    const y0 = Math.floor(Math.max(0, by - 1) / CHUNK);
    const y1 = Math.floor(Math.min(MAP_SIZE - 1, by + 1) / CHUNK);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) addChunk(cx, cy);
    }
  };
  const addChunksTouchingFootprintBorder = (ox: number, oy: number, w: number, h: number): void => {
    const x0 = Math.floor(Math.max(0, ox - 1) / CHUNK);
    const x1 = Math.floor(Math.min(MAP_SIZE - 1, ox + w) / CHUNK);
    const y0 = Math.floor(Math.max(0, oy - 1) / CHUNK);
    const y1 = Math.floor(Math.min(MAP_SIZE - 1, oy + h) / CHUNK);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) addChunk(cx, cy);
    }
  };
  const addChunksCoveringMultiTile = (nt: Tile): void => {
    const mo = nt.multiTileOrigin;
    if (!mo) return;
    const ot = state.tiles[mo.y]?.[mo.x] ?? nt;
    const { w, h } = getMultiTileSize(ot);
    const fx0 = Math.floor(Math.max(0, mo.x) / CHUNK);
    const fx1 = Math.floor(Math.min(MAP_SIZE - 1, mo.x + w - 1) / CHUNK);
    const fy0 = Math.floor(Math.max(0, mo.y) / CHUNK);
    const fy1 = Math.floor(Math.min(MAP_SIZE - 1, mo.y + h - 1) / CHUNK);
    for (let fcy = fy0; fcy <= fy1; fcy++) {
      for (let fcx = fx0; fcx <= fx1; fcx++) addChunk(fcx, fcy);
    }
  };
  let hasRoadRailDirty = false;
  const visitedBridges = new Set<number>();
  const dirtyBridgeGroups = new Set<number>();
  const roadRailBridgeGroups = new Set<number>();
  for (let k = start; k < len; k++) {
    const packed = state.dirtyTileCoords[k];
    const tx = packed % MAP_SIZE;
    const ty = Math.floor(packed / MAP_SIZE);
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) continue;
    const dirtyTile = state.tiles[ty]?.[tx];
    const kind = state.dirtyTileKind ? state.dirtyTileKind[packed] : 2;
    markRoadRail = kind === 0 || kind === 1;
    if (dirtyTile?.bridgeGroupId !== undefined) {
      dirtyBridgeGroups.add(dirtyTile.bridgeGroupId);
      if (markRoadRail) roadRailBridgeGroups.add(dirtyTile.bridgeGroupId);
    }
    let r: number;
    if (kind === 3) {
      // Utility/shortage/bus-stop/tram mark (topology = false): only affects 1-tile tileSig + multiTileOrigin + overpass + seam highway,
      // plus neighboring water chunks within REFLECT_RADIUS when toggling power on a reflective structure.
      r = dirtyTile && tileReflectSpec(dirtyTile) ? REFLECT_RADIUS : 1;
      for (let ny = Math.max(0, ty - 1); ny <= Math.min(MAP_SIZE - 1, ty + 1); ny++) {
        const nrow = state.tiles[ny];
        if (!nrow) continue;
        for (let nx = Math.max(0, tx - 1); nx <= Math.min(MAP_SIZE - 1, tx + 1); nx++) {
          const nt = nrow[nx];
          if (nt?.multiTileOrigin) addChunksCoveringMultiTile(nt);
        }
      }
      const ox0 = Math.max(0, tx - OVERPASS_INFLUENCE_RADIUS);
      const ox1 = Math.min(MAP_SIZE - 1, tx + OVERPASS_INFLUENCE_RADIUS);
      const oy0 = Math.max(0, ty - OVERPASS_INFLUENCE_RADIUS);
      const oy1 = Math.min(MAP_SIZE - 1, ty + OVERPASS_INFLUENCE_RADIUS);
      for (let oy = oy0; oy <= oy1; oy++) {
        const orow = state.tiles[oy];
        if (!orow) continue;
        for (let ox = ox0; ox <= ox1; ox++) {
          const ot = orow[ox];
          if (!ot) continue;
          if (ot.hasOverpass) addChunksTouchingTileBorder(ox, oy);
          if (ot.structure === 'highway_interchange') {
            const ix0 = ot.multiTileOrigin?.x ?? ox;
            const iy0 = ot.multiTileOrigin?.y ?? oy;
            const { w, h } = getMultiTileSize(state.tiles[iy0]?.[ix0] ?? ot);
            addChunksTouchingFootprintBorder(ix0, iy0, w, h);
          }
        }
      }
      if (tx % CHUNK < 2 || tx % CHUNK >= CHUNK - 2 || ty % CHUNK < 2 || ty % CHUNK >= CHUNK - 2) {
        const hx0 = Math.max(0, tx - 3);
        const hx1 = Math.min(MAP_SIZE - 1, tx + 3);
        const hy0 = Math.max(0, ty - 3);
        const hy1 = Math.min(MAP_SIZE - 1, ty + 3);
        let foundSeamHwy = false;
        for (let hy = hy0; hy <= hy1 && !foundSeamHwy; hy++) {
          const hrow = state.tiles[hy];
          if (!hrow) continue;
          for (let hx = hx0; hx <= hx1; hx++) {
            if (hrow[hx]?.elevatedDeck?.kind === 'highway') {
              foundSeamHwy = true;
              break;
            }
          }
        }
        if (foundSeamHwy) r = Math.max(r, 2);
      }
    } else if (kind === 0 || kind === 1) {
      hasRoadRailDirty = true;
      r = 2;
      if (dirtyTile?.hasOverpass || dirtyTile?.roadStyle === 'highway') {
        r = Math.max(r, OVERPASS_INFLUENCE_RADIUS);
      }
      if (dirtyTile?.elevatedDeck?.kind === 'el_rail' || dirtyTile?.elevatedDeck?.kind === 'hsr') {
        r = Math.max(r, EL_RAIL_PROFILE_RADIUS + 2);
      }
      for (let ny = Math.max(0, ty - 1); ny <= Math.min(MAP_SIZE - 1, ty + 1); ny++) {
        const nrow = state.tiles[ny];
        if (!nrow) continue;
        for (let nx = Math.max(0, tx - 1); nx <= Math.min(MAP_SIZE - 1, tx + 1); nx++) {
          const nt = nrow[nx];
          if (nt?.multiTileOrigin) addChunksCoveringMultiTile(nt);
        }
      }
      // Nearby expressway overpasses and interchanges read this tile within their approach halo.
      const ox0 = Math.max(0, tx - OVERPASS_INFLUENCE_RADIUS);
      const ox1 = Math.min(MAP_SIZE - 1, tx + OVERPASS_INFLUENCE_RADIUS);
      const oy0 = Math.max(0, ty - OVERPASS_INFLUENCE_RADIUS);
      const oy1 = Math.min(MAP_SIZE - 1, ty + OVERPASS_INFLUENCE_RADIUS);
      for (let oy = oy0; oy <= oy1; oy++) {
        const orow = state.tiles[oy];
        if (!orow) continue;
        for (let ox = ox0; ox <= ox1; ox++) {
          const ot = orow[ox];
          if (!ot) continue;
          if (ot.hasOverpass) addChunksTouchingTileBorder(ox, oy);
          if (ot.structure === 'highway_interchange') {
            const ix0 = ot.multiTileOrigin?.x ?? ox;
            const iy0 = ot.multiTileOrigin?.y ?? oy;
            const { w, h } = getMultiTileSize(state.tiles[iy0]?.[ix0] ?? ot);
            addChunksTouchingFootprintBorder(ix0, iy0, w, h);
          }
        }
      }
      // Emporium streetRun reads tiles 1 tile perpendicular and up to STREET_RUN_REACH tiles past its lot edge.
      for (let dy = -1; dy <= 1; dy++) {
        const ey = ty + dy;
        if (ey < 0 || ey >= MAP_SIZE) continue;
        const erow = state.tiles[ey];
        if (!erow) continue;
        for (let dx = -STREET_RUN_REACH; dx <= STREET_RUN_REACH; dx++) {
          const ex = tx + dx;
          if (ex < 0 || ex >= MAP_SIZE) continue;
          const et = erow[ex];
          if (et?.structure === 'emporium') {
            addChunk((ex / CHUNK) | 0, (ey / CHUNK) | 0);
            if (et.multiTileOrigin) {
              addChunk((et.multiTileOrigin.x / CHUNK) | 0, (et.multiTileOrigin.y / CHUNK) | 0);
            }
          }
        }
      }
      for (let dx = -1; dx <= 1; dx++) {
        const ex = tx + dx;
        if (ex < 0 || ex >= MAP_SIZE) continue;
        for (let dy = -STREET_RUN_REACH; dy <= STREET_RUN_REACH; dy++) {
          if (dy >= -1 && dy <= 1) continue;
          const ey = ty + dy;
          if (ey < 0 || ey >= MAP_SIZE) continue;
          const et = state.tiles[ey]?.[ex];
          if (et?.structure === 'emporium') {
            addChunk((ex / CHUNK) | 0, (ey / CHUNK) | 0);
            if (et.multiTileOrigin) {
              addChunk((et.multiTileOrigin.x / CHUNK) | 0, (et.multiTileOrigin.y / CHUNK) | 0);
            }
          }
        }
      }
      // Quay marinaReach reads water/bridge tiles within 3 tiles.
      if (dirtyTile && isWaterTile(dirtyTile)) {
        const qx0 = Math.max(0, tx - 3);
        const qx1 = Math.min(MAP_SIZE - 1, tx + 3);
        const qy0 = Math.max(0, ty - 3);
        const qy1 = Math.min(MAP_SIZE - 1, ty + 3);
        for (let qy = qy0; qy <= qy1; qy++) {
          const qrow = state.tiles[qy];
          if (!qrow) continue;
          for (let qx = qx0; qx <= qx1; qx++) {
            if (qrow[qx]?.structure === 'quay') addChunk((qx / CHUNK) | 0, (qy / CHUNK) | 0);
          }
        }
      }
    } else {
      // Coastline edits change the shore field up to SHORE_HALO tiles away; waterfront reflections reach REFLECT_RADIUS
      // (4 tiles); 2x2 elevated highway elbows reach 2 tiles; neighbourhood readings reach NEIGHBOURHOOD_HALO (8 tiles).
      const hwyHalo = dirtyTile?.elevatedDeck?.kind === 'highway' ? 2 : 1;
      r = Math.max(NEIGHBOURHOOD_HALO, REFLECT_RADIUS, hwyHalo, SHORE_HALO);
    }
    if (kind === 1 || kind === 2 || dirtyTile?.elevatedDeck?.kind === 'el_rail' || dirtyTile?.elevatedDeck?.kind === 'hsr') {
      const elR = EL_RAIL_PROFILE_RADIUS + 2;
      const ey0 = Math.max(0, ty - elR);
      const ey1 = Math.min(MAP_SIZE - 1, ty + elR);
      for (let ey = ey0; ey <= ey1; ey++) {
        const erow = state.tiles[ey];
        if (!erow) continue;
        const reach = elR - Math.abs(ey - ty);
        const ex0 = Math.max(0, tx - reach);
        const ex1 = Math.min(MAP_SIZE - 1, tx + reach);
        for (let ex = ex0; ex <= ex1; ex++) {
          const dk = erow[ex]?.elevatedDeck?.kind;
          if (dk === 'el_rail' || dk === 'hsr') {
            addChunksTouchingTileBorder(ex, ey);
          }
        }
      }
    }
    // Harbour channel buoys are emitted on PORT_STRUCTURES chunks up to BUOY_LANE_REACH + port rim tiles away.
    if (
      kind !== 3 &&
      dirtyTile &&
      (isWaterTile(dirtyTile) ||
        isBridgeTile(dirtyTile) ||
        Boolean(dirtyTile.underCanal) ||
        dirtyTile.structure === 'landfill' ||
        dirtyTile.structure === 'seawall' ||
        dirtyTile.structure === 'flood_dam' ||
        dirtyTile.structure === 'canal' ||
        PORT_STRUCTURES.has(dirtyTile.structure))
    ) {
      const buoyR = BUOY_LANE_REACH + 4;
      const py0 = Math.max(0, ty - buoyR);
      const py1 = Math.min(MAP_SIZE - 1, ty + buoyR);
      const px0 = Math.max(0, tx - buoyR);
      const px1 = Math.min(MAP_SIZE - 1, tx + buoyR);
      for (let py = py0; py <= py1; py++) {
        const prow = state.tiles[py];
        if (!prow) continue;
        for (let px = px0; px <= px1; px++) {
          if (PORT_STRUCTURES.has(prow[px]?.structure ?? '')) {
            addChunk((px / CHUNK) | 0, (py / CHUNK) | 0);
          }
        }
      }
    }
    const cx0 = Math.max(0, Math.floor((tx - r) / CHUNK));
    const cx1 = Math.min(CHUNKS_PER_SIDE - 1, Math.floor((tx + r) / CHUNK));
    const cy0 = Math.max(0, Math.floor((ty - r) / CHUNK));
    const cy1 = Math.min(CHUNKS_PER_SIDE - 1, Math.floor((ty + r) / CHUNK));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        addChunk(cx, cy);
      }
    }
    // Cross-chunk bridges: when a bridge tile or an abutment/highway within 2 tiles of a bridge changes,
    // enqueue every chunk carrying the connected bridge span or sharing its bridgeGroupId.
    const bx0 = Math.max(0, tx - 2);
    const bx1 = Math.min(MAP_SIZE - 1, tx + 2);
    const by0 = Math.max(0, ty - 2);
    const by1 = Math.min(MAP_SIZE - 1, ty + 2);
    for (let by = by0; by <= by1; by++) {
      const brow = state.tiles[by];
      if (!brow) continue;
      for (let bx = bx0; bx <= bx1; bx++) {
        const bt = brow[bx];
        if (!isBridgeTile(bt)) continue;
        const bPacked = by * MAP_SIZE + bx;
        if (visitedBridges.has(bPacked)) continue;
        visitedBridges.add(bPacked);
        const queue = [bPacked];
        for (let qi = 0; qi < queue.length; qi++) {
          const cur = queue[qi];
          const qx = cur % MAP_SIZE;
          const qy = (cur / MAP_SIZE) | 0;
          const qt = state.tiles[qy]?.[qx];
          if (qt?.bridgeGroupId !== undefined) {
            dirtyBridgeGroups.add(qt.bridgeGroupId);
            if (markRoadRail) roadRailBridgeGroups.add(qt.bridgeGroupId);
          }
          const bcx0 = Math.floor(Math.max(0, qx - 1) / CHUNK);
          const bcx1 = Math.floor(Math.min(MAP_SIZE - 1, qx + 1) / CHUNK);
          const bcy0 = Math.floor(Math.max(0, qy - 1) / CHUNK);
          const bcy1 = Math.floor(Math.min(MAP_SIZE - 1, qy + 1) / CHUNK);
          for (let ccy = bcy0; ccy <= bcy1; ccy++) {
            for (let ccx = bcx0; ccx <= bcx1; ccx++) addChunk(ccx, ccy);
          }
          if (qx > 0 && isBridgeTile(state.tiles[qy]?.[qx - 1]) && !visitedBridges.has(cur - 1)) {
            visitedBridges.add(cur - 1);
            queue.push(cur - 1);
          }
          if (qx + 1 < MAP_SIZE && isBridgeTile(state.tiles[qy]?.[qx + 1]) && !visitedBridges.has(cur + 1)) {
            visitedBridges.add(cur + 1);
            queue.push(cur + 1);
          }
          if (qy > 0 && isBridgeTile(state.tiles[qy - 1]?.[qx]) && !visitedBridges.has(cur - MAP_SIZE)) {
            visitedBridges.add(cur - MAP_SIZE);
            queue.push(cur - MAP_SIZE);
          }
          if (qy + 1 < MAP_SIZE && isBridgeTile(state.tiles[qy + 1]?.[qx]) && !visitedBridges.has(cur + MAP_SIZE)) {
            visitedBridges.add(cur + MAP_SIZE);
            queue.push(cur + MAP_SIZE);
          }
        }
      }
    }
  }
  if (dirtyBridgeGroups.size > 0) {
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = state.tiles[y];
      if (!row) continue;
      const cy = (y / CHUNK) | 0;
      for (let x = 0; x < MAP_SIZE; x++) {
        const gid = row[x]?.bridgeGroupId;
        if (gid !== undefined && dirtyBridgeGroups.has(gid)) {
          markRoadRail = roadRailBridgeGroups.has(gid);
          addChunk((x / CHUNK) | 0, cy);
        }
      }
    }
  }
  return { chunks, fullScan: false, hasRoadRailDirty, roadRailChunks };
}

/**
 * Pure planner partitioning dirty chunk indices into urgent in-view (sorted nearest-first to camera target),
 * priority in-view, and off-screen background chunks.
 */
export function planDirtyChunkPriorities(
  chunks: ReadonlyArray<number>,
  isInView: (idx: number) => boolean,
  interactive: boolean,
  hasRoadRailDirty: boolean,
  targetX: number,
  targetZ: number,
  roadRailChunks?: ReadonlySet<number>
): { urgent: number[]; priority: number[]; background: number[] } {
  const urgent: number[] = [];
  const priority: number[] = [];
  const background: number[] = [];
  const filterByRoadRail = hasRoadRailDirty && roadRailChunks !== undefined && roadRailChunks.size > 0;
  for (let i = 0; i < chunks.length; i++) {
    const idx = chunks[i];
    if (isInView(idx)) {
      const wantUrgent = filterByRoadRail ? roadRailChunks!.has(idx) : interactive || hasRoadRailDirty;
      if (wantUrgent) urgent.push(idx);
      else priority.push(idx);
    } else {
      background.push(idx);
    }
  }
  if (urgent.length > 1) {
    urgent.sort((a, b) => {
      const ax = (a % CHUNKS_PER_SIDE + 0.5) * CHUNK - targetX;
      const az = (Math.floor(a / CHUNKS_PER_SIDE) + 0.5) * CHUNK - targetZ;
      const bx = (b % CHUNKS_PER_SIDE + 0.5) * CHUNK - targetX;
      const bz = (Math.floor(b / CHUNKS_PER_SIDE) + 0.5) * CHUNK - targetZ;
      return ax * ax + az * az - (bx * bx + bz * bz);
    });
  }
  return { urgent, priority, background };
}

/** GTAO is skipped below this camera zoom and when the night factor reaches GTAO_MAX_NIGHT. */
const GTAO_MIN_ZOOM = 0.4;
const GTAO_MAX_NIGHT = 2;

/**
 * Final colour grade (runs after OutputPass, on display-referred sRGB values):
 * midtone saturation, gentle contrast, cool shadows / warm highlights split-tone, vignette. When the scene was
 * multisampled it first runs a light contrast-adaptive sharpen (postfx/sharpen.ts; uSharp 0 = skipped).
 */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSat: { value: 0.1 },
    uContrast: { value: 0.08 },
    uShadowTint: { value: new THREE.Color('#2c3e66') },
    uShadowAmt: { value: 0.06 },
    uHighTint: { value: new THREE.Color('#fff1d6') },
    uHighAmt: { value: 0.04 },
    uVignette: { value: 0.16 },
    uLift: { value: 0.0 },
    uNight: { value: 0.0 },
    uGold: { value: 0.0 },
    uDawn: { value: 0.0 },
    uAtmoGlow: { value: 1.0 },
    uMoonlit: { value: 0.0 }, // [gfxLight] night: land keeps a slate-teal cast, the sea and voids a deep navy
    uDusk: { value: 0.0 }, // [gfxLight] golden hour: open the shadows, keep the water blue
    uSunDir2D: { value: new THREE.Vector2(0.7, 0.7) },
    uAutumn: { value: 0.0 }, // weather-sky: seasonal grade (fx/weather3d.ts)
    uWinterG: { value: 0.0 },
    uWetG: { value: 0.0 },
    uHeatwave: { value: 0.0 },
    uGradeTime: { value: 0.0 },
    uSharp: { value: 0.0 }, // postfx/sharpen.ts, set by updateAaSharpen()
    uTexel: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `
uniform sampler2D tDiffuse;
uniform float uSat;
uniform float uContrast;
uniform vec3 uShadowTint;
uniform float uShadowAmt;
uniform vec3 uHighTint;
uniform float uHighAmt;
uniform float uVignette;
uniform float uLift;
uniform float uNight;
uniform float uGold;
uniform float uDawn;
uniform float uAtmoGlow;
uniform float uMoonlit;
uniform float uDusk;
uniform vec2 uSunDir2D;
uniform float uAutumn;
uniform float uWinterG;
uniform float uWetG;
uniform float uHeatwave;
uniform float uGradeTime;
uniform float uSharp;
uniform vec2 uTexel;
varying vec2 vUv;
${CAS_GLSL}
${SAFE_HDR_GLSL}
const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
void main() {
  vec2 gUv = vUv;
  if (uHeatwave > 0.001) {
    float edgeMask = smoothstep(0.0, 0.04, vUv.x) * smoothstep(0.0, 0.04, 1.0 - vUv.x)
      * smoothstep(0.0, 0.04, vUv.y) * smoothstep(0.0, 0.04, 1.0 - vUv.y);
    float distMask = smoothstep(0.15, 0.85, vUv.y);
    float plume = 0.65 + 0.35 * sin(vUv.x * 9.0 + vUv.y * 5.0 - uGradeTime * 1.8);
    float w1 = sin(vUv.y * 85.0 - uGradeTime * 5.8 + vUv.x * 15.0 + plume);
    float w2 = cos(vUv.y * 165.0 - uGradeTime * 9.1 - vUv.x * 27.0);
    gUv.x += (w1 * 0.65 + w2 * 0.35) * 0.00085 * edgeMask * distMask * plume * uHeatwave;
    gUv.y += (w2 * 0.55 - w1 * 0.35) * 0.00045 * edgeMask * distMask * plume * uHeatwave;
    gUv = clamp(gUv, 0.001, 0.999);
  }
  vec4 src = texture2D(tDiffuse, gUv);
  vec3 col = safeHdr(src.rgb);
  float sharpEff = uSharp * (1.0 - uHeatwave * 0.65);
  if (sharpEff > 0.0) col = safeHdr(casSharpen(tDiffuse, gUv, uTexel, sharpEff));
  float l = dot(col, LW);
  float mid = 1.0 - abs(l * 2.0 - 1.0);
  col = mix(vec3(l), col, 1.0 + uSat * (0.35 + 0.65 * mid));
  col = (col - 0.5) * (1.0 + uContrast) + 0.5;
  col = max(col, vec3(0.0));
  col += uLift * (1.0 - col) * (1.0 - smoothstep(0.0, 0.35, l));
  // Night (Purkinje-style): dim, unlit surfaces drift to blue-teal while lamps/windows keep their warmth.
  float dim = (1.0 - smoothstep(0.08, 0.55, l)) * uNight;
  // Lamp-lit asphalt is dim, so warmth is judged by hue from a low luminance: street light stays amber.
  float warm = clamp((col.r - col.b) * 5.0, 0.0, 1.0) * smoothstep(0.08, 0.3, l);
  vec3 nightTone = vec3(0.36, 0.64, 1.08);
  // [gfxLight] vegetation (green over blue) stays slate-teal, so coastline and forest edge read against the navy sea.
  if (uMoonlit > 0.0) nightTone = mix(nightTone, vec3(0.38, 0.74, 0.95), uMoonlit * smoothstep(-0.015, 0.04, col.g - col.b));
  col = mix(col, nightTone * (l * 1.02 + 0.008), dim * 0.8 * (1.0 - warm));
  // [gfxLight] deep navy floor instead of black voids (blue only, so it never turns lavender).
  if (uMoonlit > 0.0) col += vec3(0.0, 0.006, 0.022) * uMoonlit * (1.0 - smoothstep(0.0, 0.2, l));
  // Golden hour: warm amber wash weighted toward midtones/highlights; keep Winter snow shadows crisp ice-blue rather than peachy-tan.
  float goldMask = mix(0.28, 1.0, smoothstep(0.18, 0.78, l));
  float winterGoldSoften = 1.0 - 0.55 * uWinterG;
  vec3 goldTone = vec3(1.10, 0.92, mix(0.72, 0.90, uWinterG));
  // [gfxLight] blue water keeps its own light under the amber wash, and shadows are not pushed down as far.
  if (uDusk > 0.0) goldTone = mix(goldTone, vec3(1.03, 0.97, 0.9), uDusk * smoothstep(0.04, 0.25, col.b - col.r));
  col *= mix(vec3(1.0), goldTone, uGold * goldMask);
  col *= 1.0 - (0.12 * winterGoldSoften) * uGold * (1.0 - 0.8 * uDusk) * (1.0 - smoothstep(0.0, 0.5, l));
  if (uDusk > 0.0) col += vec3(0.012, 0.018, 0.034) * uDusk * (1.0 - smoothstep(0.0, 0.45, l));
  // Dawn rose-gold freshness + directional atmospheric airlight scatter along the solar edge
  col *= mix(vec3(1.0), vec3(1.07, 0.975, 0.935), uDawn * 0.75 * uAtmoGlow); // [ad-light] was (1.04, 0.97, 0.96) * 0.65
  float atmoW = (uGold * 0.068 + uDawn * 0.042) * uAtmoGlow * (1.0 - uWetG * 0.8);
  if (atmoW > 0.0005) {
    vec2 sOff = vUv - 0.5;
    float sLen = length(sOff);
    float sunAlign = smoothstep(-0.25, 1.0, dot(sLen > 1e-4 ? sOff / sLen : vec2(0.0), uSunDir2D));
    float edgeLift = smoothstep(0.12, 0.85, sLen * 1.4142);
    vec3 scatterCol = mix(vec3(1.0, 0.80, 0.66), vec3(1.0, 0.74, 0.44), clamp(uGold / max(uGold + uDawn, 1e-3), 0.0, 1.0));
    col += scatterCol * (atmoW * sunAlign * (0.35 + 0.65 * edgeLift));
  }
  // Seasons: autumn amber, winter cool/desaturated; rain overcast greys and dims the scene.
  col *= mix(vec3(1.0), vec3(1.07, 0.97, 0.83), uAutumn);
  float aFol = clamp((col.g - col.r) * 3.0, 0.0, 1.0) * (1.0 - smoothstep(0.85, 1.05, col.b / max(col.g, 1e-3))) * uAutumn;
  col = mix(col, vec3(mix(col.r, col.g, 0.8) * 1.05, col.g * 0.8, col.b * 0.7), aFol * 0.6);
  col = mix(col, vec3(l), uWinterG * 0.14) * mix(vec3(1.0), vec3(0.93, 0.98, 1.07), uWinterG);
  col = mix(col, vec3(l) * vec3(0.93, 0.98, 1.05), uWetG * 0.4) * (1.0 - 0.09 * uWetG);
  if (uHeatwave > 0.001) {
    float hwTone = smoothstep(0.22, 0.92, l) * (1.0 - uGold * 0.5);
    col *= mix(vec3(1.0), vec3(1.10, 0.96, 0.78), uHeatwave * hwTone * 0.72);
    col += vec3(0.045, 0.025, 0.004) * uHeatwave * smoothstep(0.38, 0.95, l) * (1.0 - uGold * 0.4);
  }
  float sw = 1.0 - smoothstep(0.0, 0.45, l);
  float hw = smoothstep(0.55, 1.0, l);
  vec3 sT = uShadowTint / max(dot(uShadowTint, LW), 1e-3);
  vec3 hT = uHighTint / max(dot(uHighTint, LW), 1e-3);
  col = mix(col, col * sT, sw * uShadowAmt * 2.0 * (1.0 - warm * uNight));
  col = mix(col, col * hT, hw * uHighAmt * 2.0);
  vec2 d = (vUv - 0.5) * vec2(1.15, 1.0);
  float v = smoothstep(0.25, 0.85, length(d) * 1.4142);
  col *= 1.0 - uVignette * v;
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += n / 255.0;
  gl_FragColor = vec4(clamp(safeHdr(col), 0.0, 1.0), src.a);
}`,
};

const C_SUN_DAY = new THREE.Color('#fff0d0');
const C_SUN_DAWN = new THREE.Color('#ffc298'); // [ad-light] was #ffcfb0: a rosier, lower sun so dawn reads as sunrise, not a pale day
const C_SUN_GOLD = new THREE.Color('#ffb070');
const C_SUN_TWILIGHT = new THREE.Color('#d48ab8');
const C_MOON = new THREE.Color('#8fb0ff');
const C_HEMI_SKY_DAY = new THREE.Color('#bcd8f5');
const C_HEMI_SKY_DAWN = new THREE.Color('#a8c8ea');
const C_HEMI_SKY_GOLD = new THREE.Color('#e9c4aa');
const C_HEMI_SKY_TWILIGHT = new THREE.Color('#6f5d9c');
const C_HEMI_SKY_NIGHT = new THREE.Color('#3a5aa8');
const C_HEMI_GND_DAY = new THREE.Color('#6a7466');
const C_HEMI_GND_DAWN = new THREE.Color('#6e6a64');
const C_GOLD_GND = new THREE.Color('#7d5f4c');
const C_HEMI_GND_TWILIGHT = new THREE.Color('#3a3254');
const C_HEMI_GND_NIGHT = new THREE.Color('#19294a');
const C_SKY_TOP_DAY = new THREE.Color('#5fa3d6');
const C_SKY_HOR_DAY = new THREE.Color('#a7d2ec');
const C_SKY_TOP_DAWN = new THREE.Color('#6b9ed2');
const C_SKY_HOR_DAWN = new THREE.Color('#f0c4a8');
const C_SKY_TOP_GOLD = new THREE.Color('#6f86c0');
const C_SKY_HOR_GOLD = new THREE.Color('#f6a96a');
const C_SKY_TOP_TWILIGHT = new THREE.Color('#2b336b');
const C_SKY_HOR_TWILIGHT = new THREE.Color('#c8789e');
const C_SKY_TOP_NIGHT = new THREE.Color('#0b1430');
const C_SKY_HOR_NIGHT = new THREE.Color('#2a4682'); // [ad-light] was #1a2a58: at the world's edge the dark sea no longer melts into the sky
const C_FOG_DAY = new THREE.Color('#c3dff2');
/** [gfxLight] wide-zoom day haze: a bluer, less white veil, so distance reads as colour rather than washout. */
const C_FOG_DAY_WIDE = new THREE.Color('#a6c9ee');
/** [gfxLight] The haze fades in between these zooms. A caller that gives no zoom gets one from a 780 px tall view. */
const HAZE_REF_HALF_PX = 390;
const HAZE_ZOOM_FULL = HAZE_REF_HALF_PX / (22 * PX_PER_UNIT);
const HAZE_ZOOM_NONE = HAZE_REF_HALF_PX / (15 * PX_PER_UNIT);
/** [gfxLight] cool skylight that fills the shadows against the amber golden-hour sun. */
const C_HEMI_SKY_GOLD_FILL = new THREE.Color('#bcc6e8');
const C_FOG_DAWN = new THREE.Color('#e2cbbd');
const C_FOG_GOLD = new THREE.Color('#eab98e');
const C_FOG_TWILIGHT = new THREE.Color('#6d557e');
const C_FOG_NIGHT = new THREE.Color('#101c3e');
const C_REFL_DAY = new THREE.Color('#7fb4dc');
const C_REFL_DAWN = new THREE.Color('#9bc0e0');
const C_REFL_GOLD = new THREE.Color('#eab88e');
const C_REFL_TWILIGHT = new THREE.Color('#6c5988');
const C_REFL_NIGHT = new THREE.Color('#0d1730');
const C_GRADE_SH_DAY = new THREE.Color('#2c3e66');
const C_GRADE_SH_DAWN = new THREE.Color('#364b78');
const C_GRADE_SH_GOLD = new THREE.Color('#4a4a78');
const C_GRADE_SH_TWILIGHT = new THREE.Color('#352e60');
const C_GRADE_SH_NIGHT = new THREE.Color('#1a2c50');
const C_GRADE_HI_DAY = new THREE.Color('#fff1d6');
const C_GRADE_HI_DAWN = new THREE.Color('#ffddc6');
const C_GRADE_HI_GOLD = new THREE.Color('#ffd8a6');
const C_GRADE_HI_TWILIGHT = new THREE.Color('#f2b2cc');
const C_GRADE_HI_NIGHT = new THREE.Color('#ffd9a0');
const C_AMBIENT_NIGHT_HEX = '#2c4a80';
/** [ad-light] Grade contrast at full night (cleanGrade on); by day it stays 0.12. */
export const NIGHT_CONTRAST = 0.085;
/**
 * [ad-light] How strongly GTAO's occlusion is blended into the frame (was 1.0 all day). Contact shadows under eaves, at
 * building feet and tree bases deepen by day; the blend returns to 1.0 as night falls so lit windows stay clean.
 */
export const AO_BLEND_DAY = 1.22;
export function gtaoBlendFor(nightVis: number): number {
  const n = Number.isFinite(nightVis) ? Math.min(1, Math.max(0, nightVis)) : 0;
  return AO_BLEND_DAY + (1.0 - AO_BLEND_DAY) * n;
}
const C_SKY_WINTER_TOP = new THREE.Color('#7caad4');
const C_SKY_WINTER_HOR = new THREE.Color('#cde0f0');
const C_FOG_WINTER = new THREE.Color('#d2e2ee');
const C_HEMI_SKY_WINTER = new THREE.Color('#b8d4f0');
const C_HEMI_GND_WINTER = new THREE.Color('#7c93ad');
const C_GRADE_SH_WINTER = new THREE.Color('#2c4472');
const C_SKY_AUTUMN_HOR = new THREE.Color('#cbb8a2');
const C_FOG_AUTUMN = new THREE.Color('#d6c6b2');
const MAX_FLOOD_WATER_TILES = 2048;
const FLOOD_UP_AXIS = new THREE.Vector3(0, 1, 0);
const SKY_TEX_H = 64;

export interface EnvironmentLightingState {
  dayTime: number;
  mod: number;
  phase: LightingPhase;
  nightFactor: number;
  weights: DayPhaseWeights;
  sunDirection: [number, number, number];
  sunElevation: number;
  sunSweep: number;
  sunColor: string;
  sunIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  nightAmbientColor: string;
  nightAmbientIntensity: number;
  skyTopColor: string;
  skyHorizonColor: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  reflectColor: string;
  exposure: number;
  environmentIntensity: number;
  grade: {
    uSat: number;
    uContrast: number;
    uShadowTint: string;
    uShadowAmt: number;
    uHighTint: string;
    uHighAmt: number;
    uVignette: number;
    uLift: number;
    uNight: number;
    uGold: number;
    uDawn: number;
    uMoonlit: number;
    uDusk: number;
  };
  bloom: {
    enabled: boolean;
    strength: number;
    threshold: number;
    radius: number;
  };
  lampPoolVisFade: number;
  /** [gfxLight] 0..1 wide-zoom day haze weight. */
  hazeWide: number;
}

/**
 * Non-allocating form of the environment lighting state: colours are linear THREE.Color values and the sun
 * direction a Vector3, all owned by the struct and overwritten in place by `computeEnvironmentLightingInto`.
 * Renderer3D.updateLighting uses it every frame; the string form (`EnvironmentLightingState`) is derived from it
 * lazily (`environmentLightingToState`) for tests, getStats() and e2e tooling.
 */
export interface EnvironmentLightingRaw {
  dayTime: number;
  mod: number;
  season: Season;
  nightFactor: number;
  weights: DayPhaseWeights;
  sunDirection: THREE.Vector3;
  sunElevation: number;
  sunSweep: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  nightAmbientColor: THREE.Color;
  nightAmbientIntensity: number;
  skyTopColor: THREE.Color;
  skyHorizonColor: THREE.Color;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  reflectColor: THREE.Color;
  exposure: number;
  environmentIntensity: number;
  grade: {
    uSat: number;
    uContrast: number;
    uShadowTint: THREE.Color;
    uShadowAmt: number;
    uHighTint: THREE.Color;
    uHighAmt: number;
    uVignette: number;
    uLift: number;
    uNight: number;
    uGold: number;
    uDawn: number;
    uMoonlit: number;
    uDusk: number;
  };
  bloom: {
    enabled: boolean;
    strength: number;
    threshold: number;
    radius: number;
  };
  lampPoolVisFade: number;
  /** [gfxLight] 0..1 wide-zoom day haze weight. */
  hazeWide: number;
}

const C_AMBIENT_NIGHT = new THREE.Color(C_AMBIENT_NIGHT_HEX);

export function createEnvironmentLightingRaw(): EnvironmentLightingRaw {
  return {
    dayTime: 0.35,
    mod: 0.35,
    season: 'Summer',
    nightFactor: 0,
    weights: computeDayPhaseWeights(0.35),
    sunDirection: new THREE.Vector3(0, 1, 0),
    sunElevation: 0,
    sunSweep: 0,
    sunColor: new THREE.Color(),
    sunIntensity: 0,
    hemiSkyColor: new THREE.Color(),
    hemiGroundColor: new THREE.Color(),
    hemiIntensity: 0,
    nightAmbientColor: new THREE.Color(),
    nightAmbientIntensity: 0,
    skyTopColor: new THREE.Color(),
    skyHorizonColor: new THREE.Color(),
    fogColor: new THREE.Color(),
    fogNear: 0,
    fogFar: 0,
    reflectColor: new THREE.Color(),
    exposure: 1,
    environmentIntensity: 0,
    grade: {
      uSat: 0,
      uContrast: 0,
      uShadowTint: new THREE.Color(),
      uShadowAmt: 0,
      uHighTint: new THREE.Color(),
      uHighAmt: 0,
      uVignette: 0,
      uLift: 0,
      uNight: 0,
      uGold: 0,
      uDawn: 0,
      uMoonlit: 0,
      uDusk: 0,
    },
    bloom: { enabled: false, strength: 0, threshold: 1, radius: 0 },
    lampPoolVisFade: 0,
    hazeWide: 0,
  };
}

const _envCamDir = new THREE.Vector2();

/**
 * Time-of-day environment lighting evaluated into `out` (no per-call strings or nested objects; the only
 * allocation is the small phase-weights record). Continuous across S^1 ([0, 1) including midnight wrap).
 */
export function computeEnvironmentLightingInto(
  out: EnvironmentLightingRaw,
  dayTime: number,
  season: Season = 'Summer',
  quality: Quality3D = 'high',
  rot = 0,
  halfH = 26,
  viewYaw = 0,
  zoom = HAZE_REF_HALF_PX / (halfH * PX_PER_UNIT)
): EnvironmentLightingRaw {
  const safeDayTime = Number.isFinite(dayTime) ? dayTime : 0.35;
  const weights = computeDayPhaseWeights(safeDayTime);
  const { mod, nightFactor: nf, dawn: dawnW, golden: goldenW, twilight: twilightW, nightVis } = weights;

  // Sun/moon direction: rising sweep at dawn, setting sweep at dusk, constant moon direction at full night.
  // Honours `viewYaw` continuously during 90° camera turns so shadows & sunlight never snap on frame 0.
  visualTowardCameraDirInto(rot, viewYaw, _envCamDir);
  const tdx = _envCamDir.x;
  const tdz = _envCamDir.y;
  const rightX = tdz;
  const rightZ = -tdx;
  const dayFrac = THREE.MathUtils.clamp((mod - 0.08) / 0.78, 0, 1);
  const daySweep = (dayFrac - 0.5) * 0.44;
  const peakSunElev =
    season === 'Winter' ? 0.44 : season === 'Autumn' ? 0.54 : season === 'Spring' ? 0.58 : 0.62;
  const dayElev = THREE.MathUtils.lerp(peakSunElev, 0.32, THREE.MathUtils.smoothstep(Math.abs(mod - 0.45), 0.03, 0.26));
  const moonBlend = THREE.MathUtils.smoothstep(nf, 0.45, 0.98);
  const sunSweep = THREE.MathUtils.lerp(daySweep, 0.0, moonBlend);
  const sunElevation = THREE.MathUtils.lerp(dayElev, 0.48, moonBlend);

  let hx = -rightX * 1.0 - tdx * (0.3 + sunSweep);
  let hz = -rightZ * 1.0 - tdz * (0.3 + sunSweep);
  const hl = Math.hypot(hx, hz) || 1;
  hx /= hl;
  hz /= hl;
  const cosE = Math.cos(sunElevation);
  out.sunDirection.set(hx * cosE, Math.sin(sunElevation), hz * cosE).normalize();

  // Sequential smooth phase palette blending: DAY -> DAWN -> GOLD -> TWILIGHT -> NIGHT.
  out.sunColor.copy(C_SUN_DAY).lerp(C_SUN_DAWN, dawnW).lerp(C_SUN_GOLD, goldenW).lerp(C_SUN_TWILIGHT, twilightW).lerp(C_MOON, nightVis);
  out.sunIntensity =
    THREE.MathUtils.lerp(3.0, 0.55, nightVis) * (1 - 0.16 * dawnW + 0.05 * goldenW - 0.35 * twilightW);

  out.hemiSkyColor
    .copy(C_HEMI_SKY_DAY)
    .lerp(C_HEMI_SKY_DAWN, dawnW)
    .lerp(C_HEMI_SKY_GOLD, goldenW)
    .lerp(C_HEMI_SKY_TWILIGHT, twilightW)
    .lerp(C_HEMI_SKY_NIGHT, nightVis);
  out.hemiGroundColor
    .copy(C_HEMI_GND_DAY)
    .lerp(C_HEMI_GND_DAWN, dawnW)
    .lerp(C_GOLD_GND, goldenW)
    .lerp(C_HEMI_GND_TWILIGHT, twilightW)
    .lerp(C_HEMI_GND_NIGHT, nightVis);
  out.hemiIntensity = THREE.MathUtils.lerp(0.46, quality === 'low' ? 0.44 : 0.38, nightVis) - goldenW * 0.05;
  // [gfxLight] read at call time, like cleanGrade: the function stays pure per flag state.
  const gfx = perfOn('gfxLight');
  if (gfx) {
    out.hemiSkyColor.lerp(C_HEMI_SKY_GOLD_FILL, goldenW * 0.65);
    out.hemiIntensity += goldenW * 0.14;
  }
  // Wide zoom only (zoom about 0.77 down to 0.52), by day: gentle aerial perspective. Judged by zoom, not by view
  // height, or a tall window would be hazy at ordinary zoom.
  const hazeWide = gfx && quality !== 'low' ? (1 - THREE.MathUtils.smoothstep(zoom, HAZE_ZOOM_FULL, HAZE_ZOOM_NONE)) * (1 - nightVis) : 0;

  out.nightAmbientColor.copy(C_AMBIENT_NIGHT);
  out.nightAmbientIntensity = (quality === 'low' ? 0.34 : 0.28) * nightVis;
  out.environmentIntensity = THREE.MathUtils.lerp(0.20, 0.05, nightVis);
  out.exposure = THREE.MathUtils.lerp(1.03, quality === 'low' ? 1.06 : 1.02, nightVis) + goldenW * 0.03 + dawnW * 0.02;

  out.skyTopColor
    .copy(C_SKY_TOP_DAY)
    .lerp(C_SKY_TOP_DAWN, dawnW)
    .lerp(C_SKY_TOP_GOLD, goldenW * 0.95)
    .lerp(C_SKY_TOP_TWILIGHT, twilightW)
    .lerp(C_SKY_TOP_NIGHT, nightVis);
  out.skyHorizonColor
    .copy(C_SKY_HOR_DAY)
    .lerp(C_SKY_HOR_DAWN, dawnW)
    .lerp(C_SKY_HOR_GOLD, goldenW * 0.95)
    .lerp(C_SKY_HOR_TWILIGHT, twilightW)
    .lerp(C_SKY_HOR_NIGHT, nightVis);
  out.fogColor
    .copy(C_FOG_DAY)
    .lerp(C_FOG_DAY_WIDE, hazeWide)
    .lerp(C_FOG_DAWN, dawnW)
    .lerp(C_FOG_GOLD, goldenW * 0.95)
    .lerp(C_FOG_TWILIGHT, twilightW)
    .lerp(C_FOG_NIGHT, nightVis);
  out.reflectColor
    .copy(C_REFL_DAY)
    .lerp(C_REFL_DAWN, dawnW)
    .lerp(C_REFL_GOLD, goldenW * 0.85)
    .lerp(C_REFL_TWILIGHT, twilightW)
    .lerp(C_REFL_NIGHT, nightVis);
  if (season === 'Winter') {
    const wDay = Math.max(0, 1 - nightVis) * 0.22;
    const wCool = Math.max(0, 1 - nightVis) * (0.18 + goldenW * 0.34);
    out.hemiSkyColor.lerp(C_HEMI_SKY_WINTER, wCool);
    out.hemiGroundColor.lerp(C_HEMI_GND_WINTER, wCool);
    out.skyTopColor.lerp(C_SKY_WINTER_TOP, wDay);
    out.skyHorizonColor.lerp(C_SKY_WINTER_HOR, wDay);
    out.fogColor.lerp(C_FOG_WINTER, wDay);
    out.reflectColor.lerp(C_FOG_WINTER, wDay * 0.8);
  } else if (season === 'Autumn') {
    const aDay = Math.max(0, 1 - nightVis) * 0.14;
    out.skyHorizonColor.lerp(C_SKY_AUTUMN_HOR, aDay);
    out.fogColor.lerp(C_FOG_AUTUMN, aDay * 0.8);
  }

  const span = 1.732 * Math.max(halfH, 14);
  // `cleanGrade` (PerfAB, high/medium only): haze starts further out, lighter vignette, a touch more contrast, tighter
  // bloom. Off (or low quality) = the previous numbers exactly. Read at call time; the function stays pure per flag state.
  const clean = quality !== 'low' && perfOn('cleanGrade');
  out.fogNear = 400 - span * THREE.MathUtils.lerp(clean ? 0.12 : 0.35, 0.10, nightVis);
  const dayFar = THREE.MathUtils.lerp(clean ? 3.4 : 3.0, 2.7, hazeWide);
  out.fogFar = 400 + span * THREE.MathUtils.lerp(dayFar, 5.0, nightVis);

  const g = out.grade;
  g.uShadowTint
    .copy(C_GRADE_SH_DAY)
    .lerp(C_GRADE_SH_DAWN, dawnW)
    .lerp(C_GRADE_SH_GOLD, goldenW)
    .lerp(C_GRADE_SH_TWILIGHT, twilightW)
    .lerp(C_GRADE_SH_NIGHT, nightVis);
  if (season === 'Winter') {
    g.uShadowTint.lerp(C_GRADE_SH_WINTER, Math.max(0, 1 - nightVis) * (0.15 + goldenW * 0.40));
  }
  g.uHighTint
    .copy(C_GRADE_HI_DAY)
    .lerp(C_GRADE_HI_DAWN, dawnW)
    .lerp(C_GRADE_HI_GOLD, goldenW)
    .lerp(C_GRADE_HI_TWILIGHT, twilightW)
    .lerp(C_GRADE_HI_NIGHT, nightVis);
  g.uSat = THREE.MathUtils.lerp(0.10, 0.05, nightVis);
  // [ad-light] Contrast eases off at night (0.12 -> 0.085): the pivot at 0.5 crushed every dim pixel (forest, meadow, sea) towards black.
  g.uContrast = THREE.MathUtils.lerp(clean ? 0.12 : 0.08, clean ? NIGHT_CONTRAST : NIGHT_CONTRAST - 0.02, nightVis);
  g.uShadowAmt = THREE.MathUtils.lerp(0.09, 0.12, nightVis) + goldenW * 0.02;
  g.uHighAmt = THREE.MathUtils.lerp(0.04, 0.06, nightVis) + goldenW * 0.085 + dawnW * 0.05;
  g.uVignette = THREE.MathUtils.lerp(clean ? 0.09 : 0.16, clean ? 0.17 : 0.20, nightVis);
  g.uLift = 0.025 * nightVis;
  g.uNight = nightVis;
  g.uGold = goldenW;
  g.uDawn = dawnW;
  g.uMoonlit = gfx ? nightVis : 0;
  g.uDusk = gfx ? goldenW : 0;
  out.hazeWide = hazeWide;

  const bloomActive = quality !== 'low';
  const bloomStrength = bloomActive ? 0.55 * THREE.MathUtils.smoothstep(nf, 0.02, 0.95) : 0;
  out.bloom.enabled = bloomActive && bloomStrength > 0.002;
  out.bloom.strength = bloomStrength;
  out.bloom.threshold = THREE.MathUtils.lerp(1.05, 0.84, nf);
  out.bloom.radius = clean ? THREE.MathUtils.lerp(0.25, 0.35, nf) : THREE.MathUtils.lerp(0.38, 0.50, nf);

  out.lampPoolVisFade = nf > 0.05 ? THREE.MathUtils.smoothstep(nf, 0.05, 0.15) : 0;

  out.dayTime = safeDayTime;
  out.mod = mod;
  out.season = season;
  out.nightFactor = nf;
  out.weights = weights;
  out.sunElevation = sunElevation;
  out.sunSweep = sunSweep;
  return out;
}

const hexOf = (c: THREE.Color): string => `#${c.getHexString()}`;

/** String/plain-object form of a raw lighting state (allocates; tests, getStats() and tooling only). */
export function environmentLightingToState(raw: EnvironmentLightingRaw): EnvironmentLightingState {
  const g = raw.grade;
  return {
    dayTime: raw.dayTime,
    mod: raw.mod,
    phase: computeLightingRig(raw.dayTime, raw.season).phase,
    nightFactor: raw.nightFactor,
    weights: raw.weights,
    sunDirection: [raw.sunDirection.x, raw.sunDirection.y, raw.sunDirection.z],
    sunElevation: raw.sunElevation,
    sunSweep: raw.sunSweep,
    sunColor: hexOf(raw.sunColor),
    sunIntensity: raw.sunIntensity,
    hemiSkyColor: hexOf(raw.hemiSkyColor),
    hemiGroundColor: hexOf(raw.hemiGroundColor),
    hemiIntensity: raw.hemiIntensity,
    nightAmbientColor: C_AMBIENT_NIGHT_HEX,
    nightAmbientIntensity: raw.nightAmbientIntensity,
    skyTopColor: hexOf(raw.skyTopColor),
    skyHorizonColor: hexOf(raw.skyHorizonColor),
    fogColor: hexOf(raw.fogColor),
    fogNear: raw.fogNear,
    fogFar: raw.fogFar,
    reflectColor: hexOf(raw.reflectColor),
    exposure: raw.exposure,
    environmentIntensity: raw.environmentIntensity,
    grade: {
      uSat: g.uSat,
      uContrast: g.uContrast,
      uShadowTint: hexOf(g.uShadowTint),
      uShadowAmt: g.uShadowAmt,
      uHighTint: hexOf(g.uHighTint),
      uHighAmt: g.uHighAmt,
      uVignette: g.uVignette,
      uLift: g.uLift,
      uNight: g.uNight,
      uGold: g.uGold,
      uDawn: g.uDawn,
      uMoonlit: g.uMoonlit,
      uDusk: g.uDusk,
    },
    bloom: { ...raw.bloom },
    lampPoolVisFade: raw.lampPoolVisFade,
    hazeWide: raw.hazeWide,
  };
}

const _envScratch = createEnvironmentLightingRaw();

/**
 * Pure, deterministic time-of-day environment lighting evaluation (single source of truth for
 * Renderer3D.updateLighting and headless unit tests). Continuous across S^1 ([0, 1) including midnight wrap).
 * Returns the string form; the per-frame renderer path uses `computeEnvironmentLightingInto` instead.
 */
export function computeEnvironmentLighting(
  dayTime: number,
  season: Season = 'Summer',
  quality: Quality3D = 'high',
  rot = 0,
  halfH = 26,
  viewYaw = 0,
  zoom?: number
): EnvironmentLightingState {
  return environmentLightingToState(computeEnvironmentLightingInto(_envScratch, dayTime, season, quality, rot, halfH, viewYaw, zoom));
}
function linToSrgb(x: number): number {
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

export class Renderer3D {
  public readonly canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  // [feat-district-identity] floating district names: one batched quad mesh (+1 draw call), hidden in Photo Mode
  public readonly districtLabels = new DistrictLabels3D(this.scene);
  public readonly aerialLines = new AerialLines3D(this.scene);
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
  /** Depth edge accent (postfx/edgeAccent.ts): high + MSAA only. */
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
    return this.pendingJob !== null || this.dirtyQueue.length > 0 || (this.urgentChunks?.size ?? 0) > 0;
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

  constructor(canvas: HTMLCanvasElement) {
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
    if (this.quality === 'high') {
      return perfOn('adaptiveRes') ? Math.min(Math.max(1, this.dpr), 2) : Math.min(this.dpr, 1.25);
    }
    return Math.min(this.dpr, 1.5);
  }

  private getTierComposerDpr(): number {
    if (this.quality === 'high') return perfOn('adaptiveRes') ? this.highResolution() : 1;
    return Math.min(this.dpr, 1.25);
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

  /** Bloom size: half the CSS viewport at every resolution step, so the glow keeps its on-screen size. GTAO is
   *  sized by `sizeGtao()` (postfx/sharedDepthGtao.ts `gtaoSizeFor`). */
  private postfxSizes(): { bloomW: number; bloomH: number } {
    return { bloomW: Math.max(1, Math.floor(this.vw * 0.5)), bloomH: Math.max(1, Math.floor(this.vh * 0.5)) };
  }


  /** Shadow softness/bias per tier: 4096 PCF r2 on high, 2048 r1.5 on medium (low has no shadows). */
  private applyShadowTierParams(): void {
    const hi = this.quality === 'high';
    this.sun.shadow.bias = hi ? -0.0003 : -0.0004;
    this.sun.shadow.normalBias = hi ? 0.015 : 0.022;
    this.shadowBaseRadius = shadowBaseRadiusFor(hi, perfOn('crispShadow'));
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
    const composer =
      useGtao && !msaaPass
        ? new EffectComposer(this.renderer, makeDepthTarget(sceneW, sceneH))
        : new EffectComposer(this.renderer);
    composer.addPass(msaaPass ?? new RenderPass(this.scene, this.camera));
    const halfW = Math.max(1, Math.floor(this.vw * 0.5));
    const halfH = Math.max(1, Math.floor(this.vh * 0.5));
    const gtaoSz = gtaoSizeFor(this.vw, this.vh, this.getTierComposerDpr(), perfOn('gtaoCrisp'));
    if (this.quality === 'high') {
      try {
        const gtao = new SharedDepthGTAOPass(
          this.scene,
          this.camera,
          gtaoSz.w,
          gtaoSz.h,
          msaaPass ? () => msaaPass.target.depthTexture : undefined,
          msaaPass ? () => msaaPass.target.texture : undefined,
          msaaPass ? () => this.edgeAccent?.getCompositeParams() ?? null : undefined,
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
    // Depth edge accent after GTAO, before bloom; folded into SharedDepthGTAOPass's composite pass when GTAO is
    // enabled, or runs standalone reading the MSAA target directly when GTAO is disabled.
    if (this.quality === 'high' && msaaPass) {
      composer.addPass(
        (this.edgeAccent = new EdgeAccentPass(
          () => msaaPass.target.depthTexture,
          () => msaaPass.target.texture,
        )),
      );
    }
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

  public dispose(): void {
    // [review-fix] X: optional so a headless mock (Object.create(Renderer3D.prototype) in tests) that skips the constructor can still dispose
    this.canvas?.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas?.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.districtLabels?.dispose(); // [feat-district-identity]
    this.aerialLines?.dispose();
    this.cancelPendingJob();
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
    } else {
      this.gtao?.dispose();
      this.bloom?.dispose();
      this.gtao = null;
      this.bloom = null;
      this.grade = null;
    }
    this.skyTex.dispose();
    for (const c of this.chunks) {
      this.disposeGroup(c.group);
    }
    this.dynamic.dispose();
    this.weather.dispose();
    this.nightSky?.dispose();
    this.seasonalParticles?.dispose();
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
    // Scenic streams re-traced during an earlier chunk build: rebuild every other chunk whose share changed.
    // (After invalidateAll every chunk rebuilds anyway; draining still clears the list.)
    for (const idx of takeStreamDirtyChunks()) this.forceChunkRebuild(idx);
    // Ground rail grading (render/railGrade.ts) moved terrain vertices outside the edited tiles' chunks.
    const gradeDirty = mesh.takeGradeDirtyChunks();
    for (const idx of gradeDirty) this.forceChunkRebuild(idx);
    this.stepShotHolds(state, now);

    const allBuilt = this.chunks.every((c) => c.built);
    const dSigs = districtSigMap(state.districts);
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
          entry.sig = computeChunkSignature(state.tiles, cx, cy, dSigs) /* [review-fix] L1 */;
          this.chunkSigs[i] = entry.sig;
          this.buildChunk(state, i, season, snowy);
          this._rebuiltIdx.push(i);
          rebuilt++;
        } else if (!this.dirtyQueueSet.has(i) && this.pendingJob?.idx !== i) {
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
        // Every chunk is about to be built from the current tiles, so the pending dirty entries are already covered.
        state.trimRenderDirtyTiles();
        this.dirtySync.lastDirtyVersion = state.renderDirtyVersion;
        this.dirtySync.lastFullDirtyVersion = state.renderFullDirtyVersion;
        this.dirtySync.lastDirtyArrLen = 0;
        this.dirtySync.lastDirtySeqBase = state.dirtyTileSeqBase;
      }
      if (rebuilt > 0) {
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
      // Consumed: empty the list so it never fills up (it used to be cleared only on a season change).
      state.trimRenderDirtyTiles();
      this.dirtySync.lastDirtyArrLen = 0;
      this.dirtySync.lastDirtySeqBase = state.dirtyTileSeqBase;
      const changedChunks: number[] = [];
      for (let i = 0; i < chunks.length; i++) {
        const idx = chunks[i];
        const entry = this.chunks[idx];
        const cx = idx % CHUNKS_PER_SIDE;
        const cy = Math.floor(idx / CHUNKS_PER_SIDE);
        const sig = computeChunkSignature(state.tiles, cx, cy, dSigs) /* [review-fix] L1 */;
        if (entry.built && this.pendingJob?.idx !== idx && entry.sig === sig) continue;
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

    const target = syncIsoCamera(this.camera, cam, vw, vh);
    const rawYaw = opts.viewYaw ?? 0;
    const viewYaw = Number.isFinite(rawYaw) ? rawYaw : 0;
    const rawOx = opts.viewOffset?.x ?? 0;
    const rawOz = opts.viewOffset?.z ?? 0;
    const ox = Number.isFinite(rawOx) ? rawOx : 0;
    const oz = Number.isFinite(rawOz) ? rawOz : 0;
    if (viewYaw || ox || oz) applyViewYaw(this.camera, target, viewYaw, opts.viewOffset); // smooth 90 degree rotation tween (ux-tooling)
    const visualTarget = this._visualTarget.set(target.x + ox, target.y, target.z + oz);
    this._projScreenMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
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
      photoMode: this.districtLabelsHidden || this.districtLabelsLegacyShown, // [review-fix] L1
      swinging: Boolean(viewYaw || ox || oz),
      incidents: state.incidents, // [review-fix] L1
    });
    // [/feat-district-identity]
    const isInteractiveFrame = this.interactiveCommitPending;
    const rebuilt = opts.deferChunkSync ? 0 : this.syncChunks(state, season, opts.timeSec, visualTarget, Boolean(opts.seasonOverride));
    this.aerialLines.update(state.aerialLines, state.tiles, state.aerialLinesVersion ?? 0);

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
    const halfW = vw / 2 / (cam.zoom * PX_PER_UNIT);
    const halfH = vh / 2 / (cam.zoom * PX_PER_UNIT);
    const halfExtent = Math.max(halfW, halfH);
    const nf = this.updateLighting(dayTime, season, visualTarget, rot, halfH, viewYaw, cam.zoom);
    // weather-sky: rain/snow/fog particles, wet+snow+cloud-shadow uniforms, seasonal grade (fx/weather3d.ts).
    const weatherDpr = this.composer ? this.getTierComposerDpr() : this.renderer.getPixelRatio();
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
        mapVersion: (state.renderFullDirtyVersion ?? 0) * 1000003 + (state.structureDirtyVersion ?? 0),
        shotMode: this.resolutionHold,
        paused: opts.paused === true,
      },
      this.grade?.uniforms
    );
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

    const farTrees = cam.zoom < TREE_LOD_ZOOM;
    // `window.__bldgLod = false` forces full building detail at every zoom (debug A/B for perf captures).
    const farBldg = cam.zoom < BLDG_LOD_ZOOM && (globalThis as { __bldgLod?: boolean }).__bldgLod !== false;
    const farTerrain = cam.zoom < TERRAIN_LOD_ZOOM && perfOn('terrainLod');
    const cullR = Math.hypot(halfW, 2 * halfH) + CHUNK * 1.5;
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
    setDroneViewRight(this.camera.matrixWorld.elements[0], this.camera.matrixWorld.elements[2]);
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
      // AO is barely visible zoomed far out or at night; skip the whole pass there (see docs/perf/gtao.md).
      const auto = cam.zoom >= GTAO_MIN_ZOOM && nf < GTAO_MAX_NIGHT;
      this.gtao.enabled = this.gtaoForce === 'on' ? true : this.gtaoForce === 'off' ? false : auto;
    }
    this.updateEdgeAccent(cam.zoom, this.lastLighting?.weights.nightVis ?? 0);
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.weather.quakeShake > 0.01 && !this.resolutionHold && opts.paused !== true && !reducedMotion) {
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
    this.drawFrame(t0);
  }

  /**
   * Draws the post-processing chain (the plain scene on low) and stamps `lastFrameMs`. For the first frames of a
   * high-tier MSAA composer (`msaaGuard`) it also runs the health check below, after the frame time is taken.
   */
  private drawFrame(t0: number): void {
    const guarded = this.msaaGuard != null;
    if (guarded) this.discardStaleGlErrors();
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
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
      pendingChunks: this.dirtyQueue.length + (this.pendingJob !== null ? 1 : 0),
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
