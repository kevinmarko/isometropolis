/**
 * Terrain chunk builder: faceted low-poly heightfield, terraced limestone cliffs,
 * dressed seawalls and diorama edge skirts. Water tiles are skipped (water3d draws them).
 */
import { MAP_SIZE, Season, Tile } from '../types.ts';
import { getClimateTerrainPalette, type ClimateTerrainPalette } from './climatePalettes.ts';
import { CAMPUS_STRUCTURES, PARK_STYLE_DEFS } from '../sim/constants.ts';
// [feat-budget-emergency]
import { getParkDrynessBucket } from '../sim/budget.ts';
// [/feat-budget-emergency]
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { CHUNK, CHUNKS_PER_SIDE, ELEV_UNIT, WATER_Y, hash01, isWaterTile, tileBaseY, tileCornerHeights } from './coords3d.ts';
import { GeoBatch, RGB, hypot3, mix, rgb, shade, smoothPolyline, V3 } from './geoKit.ts';
import { smokeTag } from './smoke.ts';
import { CHAMFER_MAX, chamferEdges, collectShoreChamfers, shoreEdgeKey } from './water/shoreLine.ts';
import { beachRampCorners, fbm2, isNaturalTile, isThinBeachEdge, meadowClump, meadowField, naturalTileSurface, shoreSdfAt, terrainSurfaceHeightAt, tileShoreSdf, valueNoise2, RISER_HI, RISER_LO, type TileSurface } from './terrainField.ts';
import { perfOn } from './perf/perfFlags.ts';
import { computeRoadTileTopology, getBridgeDeckHeightWithInfo, getBridgeSpanInfo } from './roads/splines.ts';
import { emitTerraceGrid } from './perf/terrainLod.ts';
import { farStrataGroup, farTerrainMergeOn, mergePlainTiles, quadFoldOk } from './perf/farTerrainMerge.ts';

// Grass family shifted toward olive (AD round 3, item 10: lit grass ~#7a9a48 instead of ~#85b04e)
const C = {
  grassA: rgb('#66983a'),
  grassB: rgb('#538731'),
  grassC: rgb('#7baa46'),
  fertile: rgb('#72a342'),
  forestFloor: rgb('#46792b'),
  hill: rgb('#619138'),
  dryGrass: rgb('#9fb35a'),
  sand: rgb('#f1dc9c'),
  sandWet: rgb('#c9ad72'),
  sandSheen: rgb('#d6d0b6'),
  campusLimestone: rgb('#cdbb9c'),
  campusBrick: rgb('#b98f72'),
  lava: rgb('#d9480f'),
  // [review-fix] lava lake ramp (cooled crust -> molten -> white-hot) and the basalt rim around it
  lavaCrust: rgb('#4a1f12'),
  lavaHot: rgb('#ffa42e'),
  lavaRim: rgb('#352a25'),
  scorched: rgb('#4b4038'),
  // [review-fix] alpine rock: the pale limestone ramp pulled cooler/greyer so high ground does not read as cliff strata
  alpineRockA: rgb('#958d7d'),
  alpineRockB: rgb('#aca594'),
  rock: rgb('#cfc2a6'),
  rockDark: rgb('#b6a684'),
  rockLight: rgb('#ddd2bb'),
  limeA: rgb('#e6dcc4'),
  limeB: rgb('#b9a888'),
  limeLedge: rgb('#8f7f62'),
  ledgeShadow: rgb('#7e705a'),
  cliffLip: rgb('#84b249'),
  rockC: rgb('#76736c'),
  earth: rgb('#755c38'),
  earthDark: rgb('#55402b'),
  paving: rgb('#b0a791'),
  pavingDark: rgb('#9b937e'),
  seawall: rgb('#c4b393'),
  seawallA: shade(rgb('#c4b393'), 1.03),
  seawallB: shade(rgb('#c4b393'), 0.94),
  seawallTop: rgb('#e6dcc4'),
  waterline: rgb('#8a8670'),
  waterlineMoss: mix(rgb('#8a8670'), rgb('#2b3b2c'), 0.35),
  bank: rgb('#bfa576'),
  // Rip-rap / boulders (AD round 3 R3 + T2, AD6)
  riprapA: rgb('#9b958c'),
  riprapB: rgb('#7e786f'),
  riprapC: rgb('#aaa398'),
  boulderA: rgb('#a39a8a'),
  boulderB: rgb('#8f8678'),
  boulderC: rgb('#b8ae9c'),
  fallFoam: rgb('#eaf6f9'),
  fallMist: rgb('#f3fafc'),
  fallSide: rgb('#8ecbe0'),
  fallAqua: rgb('#3da7c9'),
  outcropA: rgb('#9c9180'),
  outcropB: rgb('#7f776a'),
  outcropDark: rgb('#655f55'),
  stream: rgb('#4f93b8'),
  streamHi: rgb('#8cc3d9'),
  snow: rgb('#eef3f7'),
  snowShade: rgb('#c4d2df'), // [review-fix] cooler snow in the lee of a ridge
  frost: rgb('#a9b3ad'), // mild winter: cold, muted, snowless
  autumn: rgb('#b8a548'),
  springTint: rgb('#86cc5a'),
  plaza: rgb('#cec6b1'),
  farm: rgb('#c8b26a'),
};

/** Campus lots whose lawn stays green (the quad and the field); every other campus building sits on collegiate paving. */
function isCampusPaved(st: string): boolean {
  return CAMPUS_STRUCTURES.has(st as never) && st !== 'campus_quad' && st !== 'campus_field';
}

const URBAN_GROUND = new Set<string>([
  'house', 'townhouse', 'villa', 'apartment', 'market', 'tavern', 'bank', 'emporium', 'office_tower', 'shophouse', 'mixed_block', 'mixed_tower',
  'town_hall', 'mayors_manor', 'mayors_statue', 'grand_central', 'grand_central_hall', 'transit_hub', 'ferry_transit_hub', 'gondola_station', 'funicular_station', 'bike_share_dock', 'stock_exchange', 'hospital', 'cemetery', 'crematorium', 'homeless_shelter', 'school', 'high_school', 'university',
  'academy', 'library', 'campus_dorm', 'science_hall', 'student_union', 'lecture_hall', 'campus_chapel', 'fire_station', 'police_station', 'metro_station', 'train_station', 'transit_depot',
  'parking_garage', 'opera_house', 'stadium', 'arena', 'art_museum', 'natural_history_museum', 'pedestrian_street', 'roundabout', 'shrine', 'war_memorial', 'sovereign_monument', 'workshop', 'warehouse',
  'factory', 'forge', 'power_plant', 'recycling_center', 'freight_depot', 'cargo_seaport', 'ferry_terminal',
  'quay', 'dock', 'substation', 'toll_booth', 'granary', 'barracks', 'amphitheater', 'mage_tower',
  'transit_portal', 'airdock', 'spaceport', 'botanical_dome', 'plasma_gasifier',
  // nightlife venues stand on urban paving, like the tavern they grow beside
  'jazz_club', 'izakaya_alley', 'rooftop_bar', 'karaoke_tower', 'nightclub', 'cabaret_theater', 'night_market', 'neon_casino', 'pool_hall', 'card_room', 'gay_bar',
  // diverse businesses & theme park attractions
  'bistro', 'grocer', 'taproom', 'cocktail_bar', 'boutique_arcade', 'department_store',
  'business_park', 'showroom', 'data_center',
  'food_plant', 'brewery', 'furniture_mill', 'textile_plant', 'electronics_plant',
  'logistics_hub', 'pharma_lab', 'auto_plant',
  'theme_park_gate', 'roller_coaster', 'ferris_wheel', 'water_park', 'theme_plaza',
  // tourism gateways & hospitality
  // [review-fix] regional_airport / international_airport removed: their lot stands on the natural grass (the painted turf pad was a lighter patch)
  'cruise_terminal', 'tour_bus_depot', 'grand_hotel',
  // [feat-phase3-buildings]
  'fishing_wharf', 'cannery', 'commemorative_plaza',
  // [feat-modular-industry]
  'sawmill', 'paper_mill', 'ore_extractor', 'grand_bakery', 'printing_press_works', 'mega_gigafactory',
  // [feat-telecom-corrections]
  'cell_tower', 'fiber_hub', 'prison', 'rehab_center',
  // [feat-disaster-prep] (tsunami_buoy floats on water, omitted from URBAN_GROUND)
  'early_warning_radar', 'emergency_shelter',
  // Healthcare, Emergency, Civic Media, Expo, Late-Game & Community Packs
  'neighborhood_clinic', 'medical_research_center', 'emergency_ops_center', 'fire_aviation_base', 'police_hq',
  'broadcast_tower', 'embassy', 'convention_center',
  'fishery_cannery', 'vertical_farm', 'desalination_plant', 'fusion_reactor',
  'cinema', 'aquatics_center', 'public_bathhouse', 'botanical_conservatory',
  // Modular Service Building Extensions
  'hospital_ambulance_bay', 'hospital_research_wing', 'hospital_helipad',
  'school_sports_field', 'school_library_annex',
  'fire_extra_bay', 'fire_hazmat_unit', 'landfill_sorting_plant',
]);

/** Paved surface roads (excluding dirt tracks, green bikeways, and underground/portal tunnel tiles) sit on an urban stone substrate. */
function isPavedRoadGround(t: Tile): boolean {
  if (t.structure !== 'road' || t.isTunnel || t.tunnelTube || t.curveGeom || t.sunkenHighway) return false;
  const rs = t.roadStyle ?? 'cobble';
  return rs !== 'dirt' && rs !== 'bike_green';
}

/** Winter is only white in a snowy winter (sim/seasons.ts); a mild one is a cold, muted, snowless frost. */
function seasonGrass(
  base: RGB,
  season: Season,
  h: number,
  snowy = true,
  pal: ClimateTerrainPalette = DEFAULT_PAL,
  snowVar = 0
): RGB {
  if (season === 'Winter') {
    if (!snowy) return mix(base, C.frost, 0.5);
    const drift = Math.min(1, Math.max(0, h * 0.35 + snowVar * 0.65));
    return mix(base, mix(pal.snow, pal.snowShade, 0.08 + drift * 0.32), 0.76 + drift * 0.07);
  }
  if (season === 'Autumn') return mix(base, C.autumn, 0.45 + h * 0.1);
  if (season === 'Spring') return mix(base, C.springTint, 0.25);
  return base;
}

const DEFAULT_PAL = getClimateTerrainPalette('temperate');

/** Smoothstep ramp 0..1 between e0 and e1. */
function smooth01(e0: number, e1: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Meadow tint (3D polish pass, design section 3a): peak mix weights of the three tint layers at full field strength. */
export const MEADOW_WARM_MAX = 0.36; // sun-bleached hay patches (toward `dryGrass`)
export const MEADOW_LUSH_MAX = 0.55; // deep, damp grass (toward a darker `forestFloor`); was 0.21, which no view ever showed
export const MEADOW_CLUMP_MAX = 0.12; // ~9-tile seed-head patches (toward `dryGrass`)
/** [ad11] Field ranges of the two patch kinds: hay needs a high field, damp needs a low one, a band between stays plain grass. */
export const MEADOW_WARM_LO = 0.5;
export const MEADOW_WARM_HI = 0.72;
export const MEADOW_LUSH_LO = 0.5;
export const MEADOW_LUSH_HI = 0.28;
/** Damp-meadow target: the forest floor, a step darker, so a damp patch is a value change as well as a hue change. */
const MEADOW_LUSH_SHADE = 0.8;

/**
 * High ground: mountain tiles blend from alpine meadow into bare grey rock with height, and an altitude snow line caps
 * the summits in every season (stronger and lower in a snowy Winter). Elevation 3 plateaus get a little scree and the
 * odd snow patch, elevation 4 peaks are mostly rock under snow; ordinary hills (<= 2) are untouched.
 * `hv` is the height in elevation levels, `mf` the share of mountain tiles around the point.
 */
export function applyAlpineRock(c: RGB, vx: number, vy: number, hv: number, mf: number, pal: ClimateTerrainPalette, season: Season, snowy: boolean): RGB {
  if (hv <= 1.8) return c;
  const nR = fbm2(vx * 0.21 + 5, vy * 0.21 + 17, 71);
  const nS = valueNoise2(vx * 0.35 - 12, vy * 0.35 + 4, 72);
  const alt = hv + (nR - 0.5) * 0.5;
  const winterSnow = season === 'Winter' && snowy;
  const rockT = smooth01(2.1, 3.7, alt);
  const rockAmt = mf * (0.12 + 0.62 * rockT) * (winterSnow ? 0.55 : 1);
  if (rockAmt > 0.001) {
    const rockC = shade(mix(pal.alpineRockA, pal.alpineRockB, nR), 0.94 + nS * 0.12);
    c = mix(c, rockC, rockAmt);
  }
  // Nordic/Alpine summits carry a tighter, lower crisp snow line while temperate peaks remain untouched.
  const isNordic = pal === getClimateTerrainPalette('nordic');
  const snowLine = isNordic ? 3.05 : 3.7;
  const nS2 = fbm2(vx * 0.33 + 40, vy * 0.33 - 13, 73);
  const dens = (hv - snowLine) * 0.45 + (nS2 - 0.5) * (isNordic ? 1.15 : 1.5) + (winterSnow ? 0.55 : season === 'Winter' ? 0.18 : 0);
  const snowAmt = mf * smooth01(-0.12, 0.28, dens) * (season === 'Winter' ? 0.96 : 0.9);
  if (snowAmt > 0.001) c = mix(c, mix(pal.snow, pal.snowShade, nS * 0.5), snowAmt);
  return c;
}

/**
 * Low-frequency hue variation for open meadow vertices: hay patches (~36-tile features), damp deep-green patches,
 * smaller seed-head clumps, plus subtle moisture & elevation meadow tinting (zero extra draw calls/triangles).
 * Colour only; position-static, so the near and far terrain agree. Autumn pushes it x1.3, a mild Winter halves it
 * and a snowy Winter gets none (snow covers the grass). The caller skips beach, mountain, forest-dominated and
 * all-water vertices. Applied before crease shading and `seasonGrass`, so the seasons still win.
 */
export function applyMeadowTint(
  c: RGB,
  vx: number,
  vy: number,
  pal: ClimateTerrainPalette,
  season: Season,
  snowy: boolean,
  moisture = 50,
  elevation = 1
): RGB {
  if (!perfOn('meadowTint')) return c;
  // Soften arid desert-to-oasis moisture transitions near water without altering temperate/other climates
  if (pal === getClimateTerrainPalette('arid') && moisture > 58 && !(season === 'Winter' && snowy)) {
    const oasisT = smooth01(58, 86, moisture);
    c = mix(c, pal.fertile, oasisT * 0.42);
  }
  const k = season === 'Winter' ? (snowy ? 0 : 0.5) : season === 'Autumn' ? 1.3 : 1;
  if (k === 0) return c;
  const field = meadowField(vx, vy);
  const warm = smooth01(MEADOW_WARM_LO, MEADOW_WARM_HI, field) * MEADOW_WARM_MAX * k;
  const lush = smooth01(MEADOW_LUSH_LO, MEADOW_LUSH_HI, field) * MEADOW_LUSH_MAX * k;
  const clump = smooth01(0.62, 0.8, meadowClump(vx, vy)) * MEADOW_CLUMP_MAX * k;
  let out = c;
  if (warm > 0) out = mix(out, pal.dryGrass, warm);
  if (lush > 0) out = mix(out, shade(pal.forestFloor, MEADOW_LUSH_SHADE), lush);
  if (clump > 0) out = mix(out, pal.dryGrass, clump);
  // Subtle biome moisture modulation across open plains (damp valleys richer, dry plains paler)
  if (moisture > 55) {
    const damp = smooth01(55, 92, moisture) * 0.28 * k;
    out = mix(out, shade(pal.forestFloor, 0.82), damp);
  } else if (moisture < 45) {
    const arid = smooth01(45, 10, moisture) * 0.22 * k;
    out = mix(out, pal.dryGrass, arid);
  }
  // Subtle upland plain warming between lowland basins (~1) and hillside terraces (~2.3)
  if (elevation > 1.15) {
    const upland = smooth01(1.15, 2.25, elevation) * 0.22 * k;
    out = mix(out, mix(pal.hill, pal.dryGrass, 0.48), upland);
  }
  return out;
}

/** [gfxCliffs] Peak mix weights of the broad hillside patches (features of 15-20 tiles) and of the height tint. */
export const HILL_HEATH_MAX = 0.7; // dark scrub and heath (toward `forestFloor`)
export const HILL_SUN_MAX = 0.55; // sun-bleached grazing (toward `dryGrass`)
export const HILL_HEIGHT_MAX = 0.3; // the higher terraces run drier and paler

/**
 * Big hillsides were one even light green. Broad dark heath and pale grazing patches, plus a drier tone the higher
 * the ground, give them shape at a distance. `height` is the vertex height in elevation levels. Colour only.
 */
export function applyHillTint(c: RGB, vx: number, vy: number, height: number, pal: ClimateTerrainPalette, season: Season, snowy: boolean): RGB {
  if (!perfOn('gfxCliffs') || (season === 'Winter' && snowy)) return c;
  const heath = smooth01(0.47, 0.7, fbm2(vx * 0.045 + 13, vy * 0.045 - 5, 93)) * HILL_HEATH_MAX;
  const sun = smooth01(0.47, 0.72, fbm2(vx * 0.038 - 8, vy * 0.038 + 27, 94)) * HILL_SUN_MAX * (1 - heath / HILL_HEATH_MAX);
  const high = smooth01(1, 4, height) * HILL_HEIGHT_MAX;
  let out = c;
  if (heath > 0) out = mix(out, shade(pal.forestFloor, 0.78), heath);
  if (sun > 0) out = mix(out, pal.dryGrass, sun);
  if (high > 0) out = mix(out, mix(pal.dryGrass, pal.hill, 0.45), high);
  return out;
}

// [feat-budget-emergency]
const PARK_DRY_STRAW: RGB = rgb('#b9a55a');
const PARK_DRY_DIRT: RGB = rgb('#8e6c40');
// [review-fix] bucket 1-2 bleaches the lawn toward this pale, yellowed green before it turns to straw
const PARK_DRY_PALE: RGB = rgb('#c9c46c');
// [review-fix] dust on paved squares
const PARK_DRY_DUST: RGB = rgb('#bba878');
// [/feat-budget-emergency]

/**
 * [review-fix] Underfunded park lawn colour for dryness step 1..4 (sim/budget.ts). Step 2 is a clearly pale, yellowed
 * lawn; step 4 is straw with bare dirt patches. `v` is the tile's own hash so a multi-tile park is patchy, never
 * stripy; all inputs are deterministic (no flicker between rebuilds).
 */
export function dryParkLawn(lawn: RGB, dry: number, v: number, w: number): RGB {
  if (dry <= 0) return lawn;
  const pale = Math.min(1, dry / 2) * 0.66;
  const straw = Math.max(0, (dry - 2) / 2) * 0.8;
  let c = mix(lawn, PARK_DRY_PALE, pale);
  if (straw > 0) c = mix(c, PARK_DRY_STRAW, straw);
  const dirtP = 0.38 * Math.max(0, dry - 1) / 3;
  if (w < dirtP) c = mix(c, PARK_DRY_DIRT, 0.5 + 0.12 * dry);
  return shade(c, 0.93 + v * 0.14);
}

function groundColor(
  t: Tile,
  season: Season,
  steep: number,
  avgH: number,
  snowy = true,
  pal: ClimateTerrainPalette = DEFAULT_PAL
): RGB {
  const v = hash01(t.x, t.y, 7);
  if (t.terrain === 'lava') return C.lava;
  if (t.terrain === 'scorched') return C.scorched;
  // Campus halls sit on warm limestone / brick paving so adjacent lots read as one district (see the apron tint in
  // vertexColor for the tiles around them)
  if (isCampusPaved(t.structure)) return mix(C.campusLimestone, C.campusBrick, v * 0.5);
  if ((t.structure !== 'none' && URBAN_GROUND.has(t.structure)) || isPavedRoadGround(t)) return mix(C.paving, C.pavingDark, v * 0.5);
  if (t.structure === 'farm') return seasonGrass(mix(C.farm, pal.grassA, (t.x + t.y) % 2 === 0 ? 0.15 : 0.45), season, 0, snowy, pal);
  if (t.structure === 'beach_resort') return mix(pal.sand, pal.sandWet, v * 0.22);
  if (t.structure === 'zoo' || t.structure === 'campsite' || t.structure === 'naturist_camp') {
    return seasonGrass(mix(pal.grassC, pal.grassA, v * 0.4), season, 0, snowy, pal);
  }
  if (t.structure === 'park' || t.structure === 'campus_quad' || t.structure === 'campus_field') {
    if (t.structure === 'campus_quad' || t.structure === 'campus_field') {
      return seasonGrass(mix(pal.grassC, pal.grassA, v * 0.35), season, 0, snowy, pal);
    }
    // Beachfront boardwalks sit on sunlit golden sand; paved styles on stone; the rest on lawn
    if (t.parkStyle === 'beach_boardwalk') return mix(pal.sand, pal.sandWet, v * 0.22);
    if (t.parkStyle && PARK_STYLE_DEFS[t.parkStyle].paved) {
      // [review-fix] dust gathers on unswept paved squares (town / market square) as funding drops
      const dryP = getParkDrynessBucket(t.ownerCivId);
      const stone = mix(C.paving, C.pavingDark, v * 0.5);
      return dryP > 0 ? mix(stone, PARK_DRY_DUST, 0.1 + 0.1 * dryP + (hash01(t.x, t.y, 31) < 0.3 ? 0.08 : 0)) : stone;
    }
    // [feat-budget-emergency]
    // Underfunded parks (Parks funding below 50%, sim/budget.ts): the lawn pales, yellows and finally browns to straw
    // with bare dirt patches, by dryness step 1..4 (vertex colour only; renderer3d.ts tileSig redraws on a step change).
    // [review-fix] the old mix (22% per step, weed tufts darker than the lawn) read as "slightly darker green"
    const dry = getParkDrynessBucket(t.ownerCivId);
    const lawn0 = mix(pal.grassC, pal.grassA, v * 0.4);
    if (dry > 0) return seasonGrass(dryParkLawn(lawn0, dry, v, hash01(t.x, t.y, 31)), season, 0, snowy, pal);
    // [/feat-budget-emergency]
    return seasonGrass(lawn0, season, 0, snowy, pal);
  }
  if (steep >= 1.35) {
    const band = Math.floor(avgH / (ELEV_UNIT * 0.5)) % 3;
    const rock = band === 0 ? pal.rock : band === 1 ? pal.rockLight : pal.rockDark;
    return season === 'Winter' && snowy && steep < 2 ? mix(rock, pal.snow, 0.4) : shade(rock, 0.94 + v * 0.1);
  }
  if (t.terrain === 'sand') return mix(pal.sand, pal.sandWet, v * 0.35);
  let base: RGB;
  if (t.terrain === 'forest') base = mix(pal.forestFloor, pal.grassB, v * 0.5);
  else if (t.terrain === 'fertile') base = mix(pal.fertile, pal.grassA, v * 0.5);
  else if (t.terrain === 'hill' || t.terrain === 'mountain') base = mix(pal.hill, pal.grassB, v * 0.6);
  else base = v < 0.33 ? pal.grassA : v < 0.66 ? mix(pal.grassA, pal.grassB, 0.5) : mix(pal.grassA, pal.grassC, 0.6);
  if (steep >= 0.8) base = mix(base, pal.rock, (steep - 0.8) * 0.9);
  // Subtle altitude brightening for terraced highlands
  base = shade(base, 1 + Math.min(0.04, avgH * 0.03));
  return seasonGrass(base, season, avgH, snowy, pal);
}

/** Ground that should read as continuous grass/beach (natural land, dirt/bikeways, rails, empty zones). */
function isGrassyGround(t: Tile): boolean {
  if (t.terrain === 'lava' || (t.terrain === 'scorched' && t.onFire > 0)) return false;
  if (t.structure === 'farm' || t.structure === 'park' || t.structure === 'campus_quad' || t.structure === 'campus_field') return false;
  if (isPavedRoadGround(t)) return false;
  return !(t.structure !== 'none' && URBAN_GROUND.has(t.structure));
}

/**
 * [review-fix] Lava lake heat 0..1 at a lattice VERTEX: cool crust at the shore, molten inside, broken up by noise so the
 * lake is plated and veined instead of one flat orange disc. It is a continuous function of the vertex position (distance
 * to the nearest non-lava tile square plus noise sampled at the vertex), so neighbouring tiles share their edge values and
 * the ramp has no per-tile steps. (It used to be the mean of four tiles' ring-quantised heat, which left plateaus.)
 */
function lavaHeatAt(tiles: Tile[][], vx: number, vy: number): number {
  // distance (tiles) from the vertex to the nearest non-lava tile square (off-map counts as non-lava), capped at 3
  let d = 3;
  for (let dy = -3; dy <= 2; dy++) {
    const ty0 = vy + dy;
    const ddy = ty0 > vy ? ty0 - vy : ty0 + 1 < vy ? vy - (ty0 + 1) : 0;
    const row = tiles[ty0];
    for (let dx = -3; dx <= 2; dx++) {
      if (row && row[vx + dx]?.terrain === 'lava') continue;
      const tx0 = vx + dx;
      const ddx = tx0 > vx ? tx0 - vx : tx0 + 1 < vx ? vx - (tx0 + 1) : 0;
      const dd = Math.hypot(ddx, ddy);
      if (dd < d) d = dd;
    }
  }
  const sm = (e0: number, e1: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const base = 0.1 + 0.62 * sm(0, 3, d);
  const plates = fbm2(vx * 0.31 + 9, vy * 0.31 - 4, 61);
  const veins = valueNoise2(vx * 0.5 + 3, vy * 0.5 + 11, 62);
  const noiseAmt = 0.35 + 0.65 * sm(0, 1.5, d); // the shore stays cold crust, the middle gets the full plating
  // capped at 0.8 so the hottest plates stay orange (lavaHot is a yellow-orange, never near white)
  return Math.min(0.8, Math.max(0.04, base + ((plates - 0.5) * 0.7 + (veins - 0.5) * 0.16) * noiseAmt));
}

function lavaColor(heat: number): RGB {
  return heat < 0.5 ? mix(C.lavaCrust, C.lava, heat * 2) : mix(C.lava, C.lavaHot, (heat - 0.5) * 2);
}

/** Emissive tag of a lava tile: band 3.0-4.0 is the steady "own colour" glow (night only, none by day), hotter = brighter. */
export function lavaEmis(heat: number): number { // [review-fix] exported for followupRender.test.ts
  return 3.1 + 0.62 * heat * heat;
}

/** True when any tile within `r` of (tx, ty) is lava (Chebyshev). */
export function isNearLava(tiles: Tile[][], tx: number, ty: number, r: number): boolean {
  for (let dy = -r; dy <= r; dy++) {
    const row = tiles[ty + dy];
    if (!row) continue;
    for (let dx = -r; dx <= r; dx++) if (row[tx + dx]?.terrain === 'lava') return true;
  }
  return false;
}

/** True when the rect [x0 - m, x1 + m) x [y0 - m, y1 + m) holds any lava tile (cheap per-chunk gate for the lava passes). */
export function chunkHasLava(tiles: Tile[][], x0: number, y0: number, x1: number, y1: number, m: number): boolean {
  for (let y = Math.max(0, y0 - m); y < Math.min(MAP_SIZE, y1 + m); y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = Math.max(0, x0 - m); x < Math.min(MAP_SIZE, x1 + m); x++) if (row[x]?.terrain === 'lava') return true;
  }
  return false;
}

/** Height of one limestone stratum (world units). Risers and cliff walls share the same global bands. */
const STRATA_H = ELEV_UNIT * 0.25;
const STRATA: RGB[] = [rgb('#e6d8b8'), rgb('#cbb38a'), rgb('#ddcca8'), rgb('#a8916c')];

/** Colour of stratum k (global band index), with a faint per-band value drift so the layers don't tile. */
function strataColor(k: number, strata: readonly [RGB, RGB, RGB, RGB] = STRATA as [RGB, RGB, RGB, RGB]): RGB {
  const base = strata[((k % 4) + 4) % 4];
  return shade(base, 0.97 + hash01(k, 7, 41) * 0.06);
}

/** Stratified limestone/rock colour at world height y (salt adds a small per-facet value jitter for walls). */
function limestoneAt(y: number, salt: number, strata: readonly [RGB, RGB, RGB, RGB] = STRATA as [RGB, RGB, RGB, RGB]): RGB {
  return shade(strataColor(Math.floor(y / STRATA_H), strata), 0.98 + salt * 0.04);
}

/**
 * Pushes one triangle with a shared normal and per-vertex colours, each colour multiplied by `jit` (1 = as given)
 * and clamped to 1. Unrolled into one push per array and free of temporary arrays: this runs for every ground
 * triangle (~7% of a whole-map build before), so per-call allocations showed up as GC time.
 */
function pushTri(g: GeoBatch, a: V3, b: V3, c: V3, n: V3, ca: RGB, cb: RGB, cc: RGB, jit = 1): void {
  if (g.sink) g = g.sink; // LOD scopes (perf/terrainLod.ts)
  // Strata clipping can produce collinear/duplicate points; never emit zero-area slivers
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  if (hypot3(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) <= 1e-7) return;
  g.pushTriRaw(
    a, b, c, n[0], n[1], n[2],
    Math.min(1, ca[0] * jit), Math.min(1, ca[1] * jit), Math.min(1, ca[2] * jit),
    Math.min(1, cb[0] * jit), Math.min(1, cb[1] * jit), Math.min(1, cb[2] * jit),
    Math.min(1, cc[0] * jit), Math.min(1, cc[1] * jit), Math.min(1, cc[2] * jit),
    0
  );
}

const _cAx = new Float64Array(16);
const _cAy = new Float64Array(16);
const _cAz = new Float64Array(16);
const _cBx = new Float64Array(16);
const _cBy = new Float64Array(16);
const _cBz = new Float64Array(16);
const _cp0: V3 = [0, 0, 0];
const _cp1: V3 = [0, 0, 0];
const _cp2: V3 = [0, 0, 0];

/** Clips polygon currently in (_cAx/_cAy/_cAz, len nIn) to y in [y0, y1] into (_cBx/_cBy/_cBz -> _cAx/_cAy/_cAz), returning count. */
function clipScratchPolyY(nIn: number, y0: number, y1: number): number {
  let nb = 0;
  for (let i = 0; i < nIn; i++) {
    const j = i + 1 < nIn ? i + 1 : 0;
    const py = _cAy[i], qy = _cAy[j];
    const pin = py >= y0, qin = qy >= y0;
    if (pin) {
      _cBx[nb] = _cAx[i]; _cBy[nb] = py; _cBz[nb] = _cAz[i]; nb++;
    }
    if (pin !== qin) {
      const u = (y0 - py) / (qy - py);
      _cBx[nb] = _cAx[i] + (_cAx[j] - _cAx[i]) * u;
      _cBy[nb] = y0;
      _cBz[nb] = _cAz[i] + (_cAz[j] - _cAz[i]) * u;
      nb++;
    }
  }
  if (nb < 3) return 0;
  let na = 0;
  for (let i = 0; i < nb; i++) {
    const j = i + 1 < nb ? i + 1 : 0;
    const py = _cBy[i], qy = _cBy[j];
    const pin = py <= y1, qin = qy <= y1;
    if (pin) {
      _cAx[na] = _cBx[i]; _cAy[na] = py; _cAz[na] = _cBz[i]; na++;
    }
    if (pin !== qin) {
      const u = (y1 - py) / (qy - py);
      _cAx[na] = _cBx[i] + (_cBx[j] - _cBx[i]) * u;
      _cAy[na] = y1;
      _cAz[na] = _cBz[i] + (_cBz[j] - _cBz[i]) * u;
      na++;
    }
  }
  return na;
}

const _fn: V3 = [0, 0, 0];
const UP: V3 = [0, 1, 0];
const _qn0: V3 = [0, 0, 0];
const _qn1: V3 = [0, 0, 0];
const _qn: V3 = [0, 0, 0];
const _ca: RGB = [0, 0, 0];
const _cb: RGB = [0, 0, 0];
const _cc: RGB = [0, 0, 0];
const _sca: RGB = [0, 0, 0];
const _scb: RGB = [0, 0, 0];
const _scc: RGB = [0, 0, 0];
const _farCol: RGB = [0, 0, 0];
const _farQuad: V3[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];

function faceNormalInto(a: V3, b: V3, c: V3, out: V3): boolean {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = hypot3(nx, ny, nz);
  if (len < 1e-12) return false;
  out[0] = nx / len;
  out[1] = ny / len;
  out[2] = nz / len;
  return true;
}

function colAtInto(out: RGB, c00: RGB, c10: RGB, c11: RGB, c01: RGB, fx: number, fz: number): void {
  const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w11 = fx * fz, w01 = (1 - fx) * fz;
  out[0] = c00[0] * w00 + c10[0] * w10 + c11[0] * w11 + c01[0] * w01;
  out[1] = c00[1] * w00 + c10[1] * w10 + c11[1] * w11 + c01[1] * w01;
  out[2] = c00[2] * w00 + c10[2] * w10 + c11[2] * w11 + c01[2] * w01;
}

/**
 * Ground triangle with per-vertex colours. Steep facets (terrace risers / cliff slopes / beach bluffs)
 * become horizontal limestone strata: the triangle is sliced at the global stratum heights so every
 * layer is a crisp horizontal band, and both triangles of a riser quad share one normal (`quadN`) so the
 * face shades evenly instead of as an alternating sawtooth.
 * `terraced` = the tile uses the terraced natural surface; linear slopes (roads, zones, tunnel mouths)
 * keep their grass and only darken a touch with slope instead of blending toward pale rock.
 */
function triGround(
  g: GeoBatch, a: V3, b: V3, c: V3, ca: RGB, cb: RGB, cc: RGB, jit: number,
  sandy: boolean, terraced: boolean, quadN: V3 | null, farGroup = 1, pal: ClimateTerrainPalette = DEFAULT_PAL
): void {
  if (!faceNormalInto(a, b, c, _fn)) return;
  const n = quadN ?? _fn;
  const ny = n[1];
  if (ny < 0.84 && (terraced || sandy || ny < 0.6)) {
    if (farGroup > 1) {
      _farQuad[0] = a; _farQuad[1] = b; _farQuad[2] = c;
      farStrata(g, _farQuad, 3, n, farGroup, pal.strata); // far LOD only (perf/farTerrainMerge.ts)
      return;
    }
    const minY = Math.min(a[1], b[1], c[1]), maxY = Math.max(a[1], b[1], c[1]);
    const k0 = Math.floor(minY / STRATA_H), k1 = Math.floor(maxY / STRATA_H);
    // Fake AO at the riser toe: the lowest stratum of each riser is a little darker
    for (let k = k0; k <= k1; k++) {
      const col = shade(strataColor(k, pal.strata), k === k0 && k1 > k0 ? 0.9 : 1);
      if (k0 === k1) {
        pushTri(g, a, b, c, n, col, col, col);
      } else {
        _cAx[0] = a[0]; _cAy[0] = a[1]; _cAz[0] = a[2];
        _cAx[1] = b[0]; _cAy[1] = b[1]; _cAz[1] = b[2];
        _cAx[2] = c[0]; _cAy[2] = c[1]; _cAz[2] = c[2];
        const len = clipScratchPolyY(3, k * STRATA_H, (k + 1) * STRATA_H);
        if (len < 3) continue;
        _cp0[0] = _cAx[0]; _cp0[1] = _cAy[0]; _cp0[2] = _cAz[0];
        for (let i = 1; i < len - 1; i++) {
          _cp1[0] = _cAx[i]; _cp1[1] = _cAy[i]; _cp1[2] = _cAz[i];
          _cp2[0] = _cAx[i + 1]; _cp2[1] = _cAy[i + 1]; _cp2[2] = _cAz[i + 1];
          pushTri(g, _cp0, _cp1, _cp2, n, col, col, col);
        }
      }
    }
    return;
  }
  if (ny < 0.93 && !sandy) {
    // Riser shoulders / linear slopes: keep the grass hue and only deepen it a touch so the slope reads.
    // (Blending toward pale limestone here produced the washed-out triangles at terrace corners.)
    const f = 1 - ((0.93 - ny) / 0.09) * (terraced ? 0.08 : 0.1);
    _sca[0] = Math.min(1, ca[0] * f); _sca[1] = Math.min(1, ca[1] * f); _sca[2] = Math.min(1, ca[2] * f);
    _scb[0] = Math.min(1, cb[0] * f); _scb[1] = Math.min(1, cb[1] * f); _scb[2] = Math.min(1, cb[2] * f);
    _scc[0] = Math.min(1, cc[0] * f); _scc[1] = Math.min(1, cc[1] * f); _scc[2] = Math.min(1, cc[2] * f);
    ca = _sca; cb = _scb; cc = _scc;
  }
  pushTri(g, a, b, c, n === _fn ? _fn : (ny >= 0.93 ? _fn : n), ca, cb, cc, jit);
}

/**
 * Far-LOD riser strata (perf/farTerrainMerge.ts). Slices a steep convex polygon like `triGround` does, but at
 * `G` strata per band (FAR_STRATA_GROUP; 1 = the exact strata): at far zoom one stratum is under ~2 px tall, so
 * the far mesh can draw fewer, taller bands, each coloured with the mean of the strata it replaces (toe darkening
 * included), so the riser keeps its average tone and still reads as layered rock.
 */
function farStrata(g: GeoBatch, poly: V3[], polyLen: number, n: V3, G: number, strata: readonly [RGB, RGB, RGB, RGB] = STRATA as [RGB, RGB, RGB, RGB]): void {
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < polyLen; i++) {
    const py = poly[i][1];
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const k0 = Math.floor(minY / STRATA_H), k1 = Math.floor(maxY / STRATA_H);
  const m0 = Math.floor(k0 / G), m1 = Math.floor(k1 / G);
  for (let m = m0; m <= m1; m++) {
    _farCol[0] = 0; _farCol[1] = 0; _farCol[2] = 0;
    const ka = Math.max(k0, m * G), kb = Math.min(k1, m * G + G - 1);
    const inv = kb - ka + 1;
    for (let k = ka; k <= kb; k++) {
      const c = shade(strataColor(k, strata), k === k0 && k1 > k0 ? 0.9 : 1);
      _farCol[0] += c[0] / inv; _farCol[1] += c[1] / inv; _farCol[2] += c[2] / inv;
    }
    if (m0 === m1) {
      for (let i = 1; i < polyLen - 1; i++) pushTri(g, poly[0], poly[i], poly[i + 1], n, _farCol, _farCol, _farCol);
    } else {
      for (let i = 0; i < polyLen; i++) {
        _cAx[i] = poly[i][0]; _cAy[i] = poly[i][1]; _cAz[i] = poly[i][2];
      }
      const len = clipScratchPolyY(polyLen, m * G * STRATA_H, (m + 1) * G * STRATA_H);
      if (len < 3) continue;
      _cp0[0] = _cAx[0]; _cp0[1] = _cAy[0]; _cp0[2] = _cAz[0];
      for (let i = 1; i < len - 1; i++) {
        _cp1[0] = _cAx[i]; _cp1[1] = _cAy[i]; _cp1[2] = _cAz[i];
        _cp2[0] = _cAx[i + 1]; _cp2[1] = _cAy[i + 1]; _cp2[2] = _cAz[i + 1];
        pushTri(g, _cp0, _cp1, _cp2, n, _farCol, _farCol, _farCol);
      }
    }
  }
}

/** True when shared normal `n` makes a ground facet a strata (rock) face in `triGround`. */
function isStrataFace(n: V3, sandy: boolean, terraced: boolean): boolean {
  return n[1] < 0.84 && (terraced || sandy || n[1] < 0.6);
}

/**
 * Far-LOD riser quad (a, b, c, d in winding order): when it is a strata face folded by at most FAR_STRATA_FOLD,
 * slices it as one polygon (about half the triangles of slicing its two halves). Returns false otherwise.
 */
function farStrataQuad(g: GeoBatch, a: V3, b: V3, c: V3, d: V3, n: V3, sandy: boolean, terraced: boolean, G: number, strata: readonly [RGB, RGB, RGB, RGB] = STRATA as [RGB, RGB, RGB, RGB]): boolean {
  if (!isStrataFace(n, sandy, terraced)) return false;
  _farQuad[0] = a; _farQuad[1] = b; _farQuad[2] = c; _farQuad[3] = d;
  if (!quadFoldOk(_farQuad)) return false;
  farStrata(g, _farQuad, 4, n, G, strata);
  return true;
}

// [gfxCliffs] ----------------------------------------------------------------------------------------------------
// Terraced tiles are cut along the riser contours of the smooth field (terrainField `TerraceContour`), so a cliff is
// one continuous band of rock with straight crest and toe lines whichever way it runs, and its faces turn with the
// hill instead of alternating between the two grid directions.

/**
 * Sample lines the contour mesh is built on, near and far. Every tile uses the same ones, so shared edges agree, and
 * the vertices kept are exact samples of the surface that picking and placement use.
 */
const CONTOUR_NEAR: readonly number[] = [0, 2, 3, 5];
const CONTOUR_FAR: readonly number[] = [0, 2, 5];
/** Soft contact shadow on the ground below a riser, and the sun-dried lip above it (field levels). */
export const CLIFF_FOOT = 0.2;
export const CLIFF_RIM = 0.17;

/** Toned-down rock per climate: the pale limestone glared by day and read as pale blue stripes under moonlight. */
const CLIFF_PALETTES = new WeakMap<ClimateTerrainPalette, ClimateTerrainPalette>();
export function cliffPalette(pal: ClimateTerrainPalette): ClimateTerrainPalette {
  let out = CLIFF_PALETTES.get(pal);
  if (!out) {
    // warm limestone and sandstone go a little warmer; a cool grey stone (nordic) is only darkened
    const tone = (c: RGB): RGB => {
      const warm = smooth01(0, 0.25, (c[0] - c[2]) / Math.max(c[0], 1e-3));
      return [c[0] * (0.66 + 0.08 * warm), c[1] * 0.66, c[2] * (0.66 - 0.11 * warm)];
    };
    out = {
      ...pal,
      strata: [tone(pal.strata[0]), tone(pal.strata[1]), tone(pal.strata[2]), tone(pal.strata[3])],
      rock: tone(pal.rock),
      rockLight: tone(pal.rockLight),
      rockDark: tone(pal.rockDark),
    };
    CLIFF_PALETTES.set(pal, out);
  }
  return out;
}

/**
 * Colours of the turf overhanging a riser (`lip`) and of the sun-dried edge above it (`rim`). On green ground they
 * are the turf and dry-grass tones; on anything else (rock, snow, sand) they are that ground's own colour, shaded
 * and lifted, so peaks and bluffs do not grow green stripes.
 */
export function cliffEdgeColours(ground: RGB, turf: RGB, dry: RGB): { lip: RGB; rim: RGB } {
  const green = smooth01(0.08, 0.35, (ground[1] - ground[0]) / Math.max(ground[1], 1e-3));
  return { lip: mix(shade(ground, 0.66), turf, green), rim: mix(shade(ground, 1.12), dry, green) };
}

/** One horizontal layer of a riser: the part of each level between fractions f0 and f1. */
interface CliffBand { f0: number; f1: number; col: RGB }

/** Layers of a riser, toe to crest: shaded foot, two rock beds, then the turf (or sand) overhanging the top. */
function cliffBands(pal: ClimateTerrainPalette, lip: RGB, sandy: boolean, far: boolean): CliffBand[] {
  const bed = (c: RGB): RGB => (sandy ? mix(c, pal.sandWet, 0.45) : c);
  const toe = shade(bed(pal.strata[3]), 0.72);
  const low = bed(pal.strata[1]);
  const high = shade(bed(pal.strata[0]), 0.94);
  // Far zoom (two strata per band, as `farStrataBands`): a shaded lower half under a lit upper bed
  if (far) return [{ f0: 0, f1: 0.5, col: mix(toe, low, 0.55) }, { f0: 0.5, f1: 1, col: mix(high, lip, 0.2) }];
  return [{ f0: 0, f1: 0.2, col: toe }, { f0: 0.2, f1: 0.5, col: low }, { f0: 0.5, f1: 0.82, col: high }, { f0: 0.82, f1: 1, col: lip }];
}

/** A vertex of the contour mesh: tile-local position, the two smooth fields (and their minimum `k`), and height. */
interface CliffPoint { u: number; v: number; k: number; l: number; c: number; y: number }

const _cliffPool: CliffPoint[] = [];
let _cliffUsed = 0;
function cliffPoint(u: number, v: number, k: number, l: number, c: number, y: number): CliffPoint {
  let p = _cliffPool[_cliffUsed];
  if (!p) _cliffPool[_cliffUsed] = p = { u, v, k, l, c, y };
  else { p.u = u; p.v = v; p.k = k; p.l = l; p.c = c; p.y = y; }
  _cliffUsed++;
  return p;
}

interface ContourTile {
  g: GeoBatch;
  tx: number;
  ty: number;
  surf: TileSurface;
  /** Ground colours of the tile's corners (0,0), (1,0), (1,1), (0,1). */
  c00: RGB; c10: RGB; c11: RGB; c01: RGB;
  bands: CliffBand[];
  rim: RGB;
  sandy: boolean;
  /** Terracing weight at the middle of the cell being drawn, so a rule that changes with it changes on a grid line. */
  cellW: number;
  /** Far zoom: only the toe and crest are cut, and the foot shadow and rim (a few pixels) are left out. */
  far: boolean;
}

/**
 * Rock or grass for a piece of the contour mesh. Open ground and beaches: steep is rock. Where the terracing fades
 * out beside a road or pad, triangle steepness varies facet by facet (a sawtooth of rock and turf), so there the
 * rule is the riser line itself, plus the whole linear side of a tile that is steep to begin with.
 */
function isCliffRock(t: ContourTile, poly: CliffPoint[], cu: number, cv: number, ny: number): boolean {
  if (t.sandy) return ny < 0.84;
  const contour = t.surf.contour!;
  if (contour.weight(cu, cv) > 0.999) return ny < 0.84;
  if (t.cellW <= 0.55) return ny < (contour.baseDrop > ELEV_UNIT * 1.25 ? 0.93 : 0.6);
  let k = 0;
  for (const p of poly) k += p.k / poly.length;
  const f = k - Math.floor(k);
  return f > RISER_LO && f < RISER_HI && ny < 0.84;
}

/** 0..1 position of field value `k` inside the foot shadow (1 at the toe) or, negated, inside the rim (1 at the crest). */
function cliffEdge(k: number): number {
  const f = k - Math.floor(k);
  if (f > RISER_LO - CLIFF_FOOT && f <= RISER_LO + 1e-6) return (f - (RISER_LO - CLIFF_FOOT)) / CLIFF_FOOT;
  if (f >= RISER_HI - 1e-6 && f < RISER_HI + CLIFF_RIM) return -(1 - (f - RISER_HI) / CLIFF_RIM);
  return 0;
}

function treadColorInto(out: RGB, t: ContourTile, p: CliffPoint, jit: number): void {
  colAtInto(out, t.c00, t.c10, t.c11, t.c01, p.u, p.v);
  const e = t.far ? 0 : cliffEdge(p.k);
  let m = jit;
  if (e > 0) m *= 1 - 0.24 * e;
  else if (e < 0) {
    out[0] += (t.rim[0] - out[0]) * -e * 0.5;
    out[1] += (t.rim[1] - out[1]) * -e * 0.5;
    out[2] += (t.rim[2] - out[2]) * -e * 0.5;
  }
  out[0] = Math.min(1, out[0] * m); out[1] = Math.min(1, out[1] * m); out[2] = Math.min(1, out[2] * m);
}

/** Draws one planar piece of a terraced tile: layered rock when it is steep, grass when it is a tread. */
function emitCliffPiece(t: ContourTile, poly: CliffPoint[]): void {
  const n = poly.length;
  if (n < 3) return;
  // Newell normal (robust for the thin trapezoids a riser is cut into)
  let nx = 0, ny = 0, nz = 0, cu = 0, cv = 0, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    nx += (a.y - b.y) * (a.v + b.v);
    ny += (a.v - b.v) * (a.u + b.u);
    nz += (a.u - b.u) * (a.y + b.y);
    cu += a.u / n;
    cv += a.v / n;
    if (a.y < minY) minY = a.y;
    if (a.y > maxY) maxY = a.y;
  }
  const len = hypot3(nx, ny, nz);
  if (len < 1e-7) return;
  nx /= len; ny /= len; nz /= len;
  const wx = t.tx + cu, wz = t.ty + cv;
  const facet = hash01(t.tx * 8 + Math.floor(cu * 5), t.ty * 8 + Math.floor(cv * 5), 29);
  if (maxY - minY > 1e-4 && isCliffRock(t, poly, cu, cv, ny)) {
    // Lift the normal a little so a face turned away from the sun is shaded, not black, and keeps its layers
    const bl = hypot3(nx, ny + 0.45, nz);
    const nrm: V3 = [nx / bl, (ny + 0.45) / bl, nz / bl];
    // Rock tone drifts over a few tiles along the escarpment, with a faint facet-to-facet grain
    const tone = 0.86 + 0.3 * valueNoise2(wx * 0.23, wz * 0.23, 91) + (facet - 0.5) * 0.1;
    const L0 = Math.floor(minY / ELEV_UNIT + 1e-3), L1 = Math.ceil(maxY / ELEV_UNIT - 1e-3) - 1;
    for (let L = L0; L <= L1; L++) {
      for (const band of t.bands) {
        const y0 = (L + band.f0) * ELEV_UNIT, y1 = (L + band.f1) * ELEV_UNIT;
        if (y1 <= minY + 1e-5 || y0 >= maxY - 1e-5) continue;
        for (let i = 0; i < n; i++) { _cAx[i] = t.tx + poly[i].u; _cAy[i] = poly[i].y; _cAz[i] = t.ty + poly[i].v; }
        const m = clipScratchPolyY(n, y0, y1);
        if (m < 3) continue;
        const col = shade(band.col, tone);
        _cp0[0] = _cAx[0]; _cp0[1] = _cAy[0]; _cp0[2] = _cAz[0];
        for (let i = 1; i < m - 1; i++) {
          _cp1[0] = _cAx[i]; _cp1[1] = _cAy[i]; _cp1[2] = _cAz[i];
          _cp2[0] = _cAx[i + 1]; _cp2[1] = _cAy[i + 1]; _cp2[2] = _cAz[i + 1];
          pushTri(t.g, _cp0, _cp1, _cp2, nrm, col, col, col);
        }
      }
    }
    return;
  }
  // Treads and gentle shoulders: the tile's grass, darkened a touch with slope as elsewhere
  // Where the field lingers near a riser line the ground is a broad, gently lumpy ramp: bending its normals toward
  // up keeps the lumps from reading as a checkerboard of lit and unlit facets
  const slope = ny < 0.93 ? 1 - ((0.93 - ny) / 0.09) * 0.06 : 1;
  const jit = (1 + (facet - 0.5) * 0.03) * slope;
  const sl = hypot3(nx, ny + 1.2, nz);
  const nrm: V3 = [nx / sl, (ny + 1.2) / sl, nz / sl];
  const a = poly[0];
  _cp0[0] = t.tx + a.u; _cp0[1] = a.y; _cp0[2] = t.ty + a.v;
  treadColorInto(_sca, t, a, jit);
  for (let i = 1; i < n - 1; i++) {
    const b = poly[i], c = poly[i + 1];
    _cp1[0] = t.tx + b.u; _cp1[1] = b.y; _cp1[2] = t.ty + b.v;
    _cp2[0] = t.tx + c.u; _cp2[1] = c.y; _cp2[2] = t.ty + c.v;
    treadColorInto(_scb, t, b, jit);
    treadColorInto(_scc, t, c, jit);
    pushTri(t.g, _cp0, _cp1, _cp2, nrm, _sca, _scb, _scc);
  }
}

/** Cuts a triangle of the contour mesh at every foot / toe / crest / rim line that crosses it and draws the pieces. */
function emitCliffTriangle(t: ContourTile, a: CliffPoint, b: CliffPoint, c: CliffPoint): void {
  const contour = t.surf.contour!;
  const lo = Math.min(a.k, b.k, c.k), hi = Math.max(a.k, b.k, c.k);
  let poly: CliffPoint[] = [a, b, c];
  for (let L = Math.floor(lo) - 1; L <= Math.floor(hi); L++) {
    for (let e = t.far ? 1 : 0; e < (t.far ? 3 : 4); e++) {
      const cut = L + (e === 0 ? RISER_LO - CLIFF_FOOT : e === 1 ? RISER_LO : e === 2 ? RISER_HI : RISER_HI + CLIFF_RIM);
      if (cut <= lo + 1e-6 || cut >= hi - 1e-6) continue;
      const below: CliffPoint[] = [], above: CliffPoint[] = [];
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        if (p.k <= cut) below.push(p);
        if (p.k >= cut) above.push(p);
        if ((p.k < cut && q.k > cut) || (p.k > cut && q.k < cut)) {
          const s = (cut - p.k) / (q.k - p.k);
          const u = p.u + (q.u - p.u) * s, v = p.v + (q.v - p.v) * s;
          const l = p.l + (q.l - p.l) * s, sh = p.c + (q.c - p.c) * s;
          const m = cliffPoint(u, v, cut, l, sh, contour.heightAt(u, v, l, sh));
          below.push(m);
          above.push(m);
        }
      }
      emitCliffPiece(t, below);
      poly = above;
    }
  }
  emitCliffPiece(t, poly);
}

/**
 * The contour mesh of one terraced tile over the sample lines `lines` (both axes). Cells that no line crosses and
 * that lie flat are merged into bigger rectangles.
 */
function emitContourTerrace(t: ContourTile, lines: readonly number[]): void {
  const { surf } = t;
  const contour = surf.contour!;
  const sub = surf.sub, W = sub + 1;
  const cells = lines.length - 1;
  _cliffUsed = 0;
  const at = (i: number, j: number): CliffPoint =>
    cliffPoint(i / sub, j / sub, contour.key[j * W + i], contour.land[j * W + i], contour.shore[j * W + i], surf.sample(i, j));
  const pts: CliffPoint[] = [];
  for (let b = 0; b <= cells; b++) for (let a = 0; a <= cells; a++) pts.push(at(lines[a], lines[b]));
  const P = (a: number, b: number): CliffPoint => pts[b * (cells + 1) + a];
  // Flat, unshaded cells: nothing to cut and no edge tint, so neighbours at one height can share two triangles
  const flat = (a: number, b: number): boolean => {
    const q = [P(a, b), P(a + 1, b), P(a + 1, b + 1), P(a, b + 1)];
    const y = q[0].y;
    let lo = Infinity, hi = -Infinity;
    for (const p of q) {
      if (Math.abs(p.y - y) > 1e-5 || (!t.far && cliffEdge(p.k) !== 0)) return false;
      lo = Math.min(lo, p.k);
      hi = Math.max(hi, p.k);
    }
    return Math.floor(lo - RISER_HI - CLIFF_RIM) === Math.floor(hi - RISER_HI - CLIFF_RIM) && Math.floor(lo - RISER_LO + CLIFF_FOOT) === Math.floor(hi - RISER_LO + CLIFF_FOOT);
  };
  const done = new Uint8Array(cells * cells);
  for (let b = 0; b < cells; b++) {
    for (let a = 0; a < cells; a++) {
      if (done[b * cells + a]) continue;
      if (flat(a, b)) {
        const y = P(a, b).y;
        const joins = (i: number, j: number): boolean => !done[j * cells + i] && flat(i, j) && Math.abs(P(i, j).y - y) <= 1e-5;
        let a1 = a + 1, b1 = b + 1;
        while (a1 < cells && joins(a1, b)) a1++;
        for (; b1 < cells; b1++) {
          let row = true;
          for (let i = a; i < a1; i++) if (!joins(i, b1)) { row = false; break; }
          if (!row) break;
        }
        for (let j = b; j < b1; j++) for (let i = a; i < a1; i++) done[j * cells + i] = 1;
        emitCliffPiece(t, [P(a, b), P(a, b1), P(a1, b1), P(a1, b)]);
        continue;
      }
      const p00 = P(a, b), p10 = P(a + 1, b), p11 = P(a + 1, b + 1), p01 = P(a, b + 1);
      t.cellW = contour.weight((p00.u + p11.u) / 2, (p00.v + p11.v) / 2);
      if (surf.diag00_11) {
        emitCliffTriangle(t, p00, p01, p11);
        emitCliffTriangle(t, p00, p11, p10);
      } else {
        emitCliffTriangle(t, p00, p01, p10);
        emitCliffTriangle(t, p10, p01, p11);
      }
    }
  }
}
// [/gfxCliffs]

/**
 * The waterline lip of a sand shore (the 'bank' wall between the flat beach and the water): it is drawn into the ground
 * batch with the beach's own edge colour and an up normal, so it shades as part of the sand. A flat `sandWet` vertical
 * face drew a thin tan strip along every jagged shoreline.
 */
interface BeachLip {
  batch: GeoBatch;
  /** Ground colour at a point on the tile edge. */
  colorAt(x: number, z: number): RGB;
}

/** The strip under the joint between a cut-off shore corner and the land: half width and depth below the ground. */
export const SHORE_JOINT_W = 0.03;
export const SHORE_JOINT_DROP = 0.006;

/** Vertical wall between two ground edges (higher side a0/a1, lower side b0/b1). */
function emitWall(
  g: GeoBatch,
  p0: [number, number],
  p1: [number, number],
  hiA: number,
  hiB: number,
  loA: number,
  loB: number,
  facing: [number, number],
  kind: 'cliff' | 'seawall' | 'pad' | 'edge' | 'bank',
  tx: number,
  ty: number,
  lip: RGB | null = null,
  beach: BeachLip | null = null,
  pal: ClimateTerrainPalette = DEFAULT_PAL
): void {
  // Ensure wall faces `facing` (outward toward the low side)
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  // Normal of quad (p0lo, p1lo, p1hi, p0hi) with our tri winding = (-dz, 0, dx)
  let a = p0, b = p1, ha = hiA, hb = hiB, la = loA, lb = loB;
  if (-dz * facing[0] + dx * facing[1] < 0) {
    a = p1; b = p0; ha = hiB; hb = hiA; la = loB; lb = loA;
  }
  if (ha < la - 1e-4 && hb < lb - 1e-4) return;
  if (ha < la) ha = la;
  if (hb < lb) hb = lb;
  const da = ha - la;
  const db = hb - lb;
  const total = Math.max(da, db);
  if (total <= 0.004) return;
  const emitSegment = (
    target: GeoBatch,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y0a: number,
    y1a: number,
    y0b: number,
    y1b: number,
    col: RGB
  ): void => {
    const hA = y1a - y0a;
    const hB = y1b - y0b;
    if (hA <= 1e-5 && hB <= 1e-5) return;
    const A0: V3 = [ax, y0a, az];
    const B0: V3 = [bx, y0b, bz];
    const B1: V3 = [bx, y1b, bz];
    const A1: V3 = [ax, y1a, az];
    if (hA <= 1e-5) target.tri(A0, B0, B1, col);
    else if (hB <= 1e-5) target.tri(A0, B0, A1, col);
    else target.quad(A0, B0, B1, A1, col);
  };
  if (kind === 'cliff' || kind === 'edge') {
    // Stratified limestone (cliff) / earth (diorama skirt) bands with chiselled ledges
    const bandH = ELEV_UNIT * (kind === 'cliff' ? 0.22 : 0.42);
    const nb = Math.max(1, Math.ceil(total / bandH));
    const lipH = lip && kind === 'cliff' && total > 0.08 ? 0.06 : 0;
    const ledgeH = lipH > 0 ? 0.05 : 0;
    for (let i = 0; i < nb; i++) {
      const f0 = i / nb, f1 = (i + 1) / nb;
      let y0a = la + da * f0, y1a = la + da * f1;
      let y0b = lb + db * f0, y1b = lb + db * f1;
      if (lipH > 0 && i === nb - 1) {
        y1a = Math.max(y0a, ha - lipH - ledgeH);
        y1b = Math.max(y0b, hb - lipH - ledgeH);
      }
      let col: RGB;
      if (kind === 'edge') {
        col = i === nb - 1 ? C.earth : mix(C.earthDark, pal.rockDark, (i % 2) * 0.35);
      } else {
        const r = hash01(tx * 3 + i, ty * 5 + i, 11);
        const midY = (y0a + y1a + y0b + y1b) * 0.25;
        col = limestoneAt(midY, r, pal.strata);
        if (i === 0 && total > ELEV_UNIT * 0.8) col = shade(col, 0.78); // shaded toe (fake AO)
        else if (i === 1 && total > ELEV_UNIT * 1.2) col = shade(col, 0.9);
      }
      // Craggy horizontal offset per band for a chiselled look
      const jut = kind === 'cliff' ? (hash01(tx + i, ty - i, 3) - 0.5) * 0.035 : 0;
      const ox = facing[0] * jut, oz = facing[1] * jut;
      emitSegment(g, a[0] + ox, a[1] + oz, b[0] + ox, b[1] + oz, y0a, y1a, y0b, y1b, col);
    }
    if (lipH > 0 && lip) {
      // Grass overhang on the cliff crest
      const o = 0.02;
      // dark ledge shadow under the grass lip, then the bright lip itself
      emitSegment(g, a[0] + facing[0] * 0.004, a[1] + facing[1] * 0.004, b[0] + facing[0] * 0.004, b[1] + facing[1] * 0.004,
        Math.max(la, ha - lipH - ledgeH), Math.max(la, ha - lipH), Math.max(lb, hb - lipH - ledgeH), Math.max(lb, hb - lipH), C.ledgeShadow);
      // bottom edge proud of the wall by `o`, top edge ON the ground edge: a vertical lip standing at `o` left an open
      // slot between it and the ground that showed the sky as a thin pale line along grassy banks
      const lya = Math.max(la, ha - lipH), lyb = Math.max(lb, hb - lipH);
      g.quad([a[0] + facing[0] * o, lya, a[1] + facing[1] * o], [b[0] + facing[0] * o, lyb, b[1] + facing[1] * o],
        [b[0], hb, b[1]], [a[0], ha, a[1]], mix(lip, pal.cliffLip, 0.6));
    }
  } else if (kind === 'bank' && beach) {
    const ca = beach.colorAt(a[0], a[1]), cb = beach.colorAt(b[0], b[1]);
    const A0: V3 = [a[0], la, a[1]], B0: V3 = [b[0], lb, b[1]];
    const B1: V3 = [b[0], hb, b[1]], A1: V3 = [a[0], ha, a[1]];
    pushTri(beach.batch, A0, B0, B1, UP, ca, cb, cb);
    pushTri(beach.batch, A0, B1, A1, UP, ca, cb, ca);
  } else if (kind === 'seawall') {
    const cop = 0.025;
    const c0a = Math.max(la, ha - cop);
    const c0b = Math.max(lb, hb - cop);
    const maxWallH = Math.max(c0a - la, c0b - lb);
    const courses = maxWallH > 0.16 ? 3 : maxWallH > 0.09 ? 2 : 1;
    for (let ci = 0; ci < courses; ci++) {
      const f0 = ci / courses;
      const f1 = (ci + 1) / courses;
      emitSegment(
        g,
        a[0],
        a[1],
        b[0],
        b[1],
        la + (c0a - la) * f0,
        la + (c0a - la) * f1,
        lb + (c0b - lb) * f0,
        lb + (c0b - lb) * f1,
        ci % 2 === 0 ? C.seawallA : C.seawallB
      );
    }
    // Masonry coping line
    emitSegment(
      g,
      a[0] + facing[0] * 0.012,
      a[1] + facing[1] * 0.012,
      b[0] + facing[0] * 0.012,
      b[1] + facing[1] * 0.012,
      c0a,
      ha,
      c0b,
      hb,
      C.seawallTop
    );
    // Dark wet contact strip & tidal moss band above the waterline
    const wlA = Math.min(ha, WATER_Y + 0.045);
    const wlB = Math.min(hb, WATER_Y + 0.045);
    if (wlA > la && wlB > lb) {
      emitSegment(
        g,
        a[0] + facing[0] * 0.004,
        a[1] + facing[1] * 0.004,
        b[0] + facing[0] * 0.004,
        b[1] + facing[1] * 0.004,
        la,
        wlA,
        lb,
        wlB,
        C.waterlineMoss
      );
    }
  } else {
    const col = kind === 'bank' ? pal.sandWet : C.pavingDark;
    emitSegment(g, a[0], a[1], b[0], b[1], la, ha, lb, hb, col);
  }
}

/** Running counters of decorative terrain features (tests / debugging only; never reset by the game). */
const FEATURE_STATS = { riprapRocks: 0, boulders: 0, waterfalls: 0, geothermalVents: 0 };
export function terrainFeatureStats(): { riprapRocks: number; boulders: number; waterfalls: number; geothermalVents: number } {
  return { ...FEATURE_STATS };
}

const SULFUR_CRUST = rgb('#cfb84d');
const SULFUR_OCHRE = rgb('#8f7a30');
const SINTER_RIM = rgb('#d9d1b8');
const HOT_SPRING_AQUA = rgb('#3ec9bc');
const STEAM_PUFF = rgb('#edece6');
const MAGMA_FISSURE = rgb('#ff7315');

/** Basalt fumarole cone with sulfur-yellow mineral collar, optional hot-spring basin, and rising GPU steam plume. */
function emitGeothermalVent(
  walls: GeoBatch,
  nearRocks: GeoBatch,
  glass: GeoBatch,
  nearEmis: GeoBatch | undefined,
  vx: number,
  vy: number,
  vz: number,
  seed: number,
  flatPool: boolean
): void {
  const r = 0.14 + hash01(seed, 3, 851) * 0.06;
  const h = 0.085 + hash01(seed, 5, 852) * 0.055;
  // Basalt mound + sulfur mineral collar
  emitRock(walls, vx, vy - 0.008, vz, r, h, C.lavaRim, seed, SULFUR_OCHRE, 1.12);
  walls.cylinder(vx, vy + h * 0.56, vz, r * 0.54, h * 0.34, SULFUR_OCHRE, 7, r * 0.38, SULFUR_CRUST);
  for (let k = 0; k < 2; k++) {
    const a = hash01(seed, k, 853) * Math.PI * 2;
    const ox = vx + Math.cos(a) * (r * 0.85);
    const oz = vz + Math.sin(a) * (r * 0.85);
    emitRock(nearRocks, ox, vy - 0.006, oz, r * 0.42, h * 0.48, C.lavaRim, seed + k * 17, SULFUR_OCHRE);
  }
  if (flatPool) {
    const px = vx + (hash01(seed, 7, 854) - 0.5) * 0.16;
    const pz = vz + 0.18;
    walls.cylinder(px, vy - 0.004, pz, 0.135, 0.016, SINTER_RIM, 9, 0.115, shade(SINTER_RIM, 1.06));
    glass.cylinder(px, vy + 0.002, pz, 0.095, 0.014, HOT_SPRING_AQUA, 9);
  }
  if (nearEmis) {
    // Subtle magma fissure glow deep in the vent throat (night-only own-colour band 3.0..4.0)
    nearEmis.useEmis = true;
    const glowR = r * 0.24;
    const gy = vy + h * 0.88;
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2;
      const a1 = ((i + 1) / 6) * Math.PI * 2;
      nearEmis.pushTriRaw(
        [vx, gy + 0.004, vz],
        [vx + Math.cos(a1) * glowR, gy, vz + Math.sin(a1) * glowR],
        [vx + Math.cos(a0) * glowR, gy, vz + Math.sin(a0) * glowR],
        0, 1, 0,
        MAGMA_FISSURE[0], MAGMA_FISSURE[1], MAGMA_FISSURE[2],
        MAGMA_FISSURE[0], MAGMA_FISSURE[1], MAGMA_FISSURE[2],
        MAGMA_FISSURE[0], MAGMA_FISSURE[1], MAGMA_FISSURE[2],
        3.35
      );
    }
    // Tall rising geothermal steam plume animated on GPU via smokeTag
    for (let m = 0; m < 5; m++) {
      const ox = (hash01(seed, m, 855) - 0.5) * 0.04;
      const oz = (hash01(seed, m, 856) - 0.5) * 0.04;
      const mr = 0.036 + (m % 3) * 0.012;
      emitMistPuff(nearEmis, vx + ox, vy + h + 0.028, vz + oz, mr, STEAM_PUFF, smokeTag(m, 5, vx + ox, vz + oz, mr));
    }
  }
  FEATURE_STATS.geothermalVents++;
}

/**
 * Faceted low-poly rock (18 triangles): a jittered 6-sided base ring buried 0.02 below `cy`, a twisted
 * shoulder ring and an off-centre crown, so it reads as split stone rather than a dome.
 * Optional `topCol`, `aspect` (> 1 elongates along strike) and `yaw` stratify & sculpt cliff crags at zero extra tris.
 */
function emitRock(
  g: GeoBatch,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  h: number,
  col: RGB,
  seed: number,
  topCol?: RGB,
  aspect = 1,
  yaw?: number
): void {
  const n = 6;
  const base: V3[] = [];
  const mid: V3[] = [];
  const rot = yaw ?? hash01(seed, 7, 1) * Math.PI;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const sx = aspect, sz = 1 / Math.sqrt(aspect);
  const pt = (lx: number, y: number, lz: number): V3 => [cx + lx * cr - lz * sr, y, cz + lx * sr + lz * cr];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rb = r * (0.85 + hash01(seed, i, 2) * 0.3);
    base.push(pt(Math.cos(a) * rb * sx, cy - 0.02, Math.sin(a) * rb * sz));
    const am = a + Math.PI / n;
    const rm = r * (0.62 + hash01(seed, i, 3) * 0.22);
    mid.push(pt(Math.cos(am) * rm * sx, cy + h * (0.5 + hash01(seed, i, 4) * 0.2), Math.sin(am) * rm * sz));
  }
  const top: V3 = pt((hash01(seed, 9, 5) - 0.5) * r * 0.4 * sx, cy + h, (hash01(seed, 9, 6) - 0.5) * r * 0.4 * sz);
  const loCol = shade(col, 0.87);
  const hi = topCol ?? shade(col, 1.12);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    g.tri(base[i], mid[i], base[j], loCol);
    g.tri(base[j], mid[i], mid[j], col);
    g.tri(mid[i], top, mid[j], hi);
  }
}

/**
 * Low-poly outward-normal sphere puff tagged with `smokeTag` into the emissive batch so the chunk shader
 * animates rising, swelling, dither-fading waterfall spray mist on the GPU with zero extra draw calls.
 */
function emitMistPuff(eBatch: GeoBatch, cx: number, cy: number, cz: number, r: number, col: RGB, tag: number): void {
  // Clean 6-sided bipyramid: 12 strictly non-degenerate triangles with unit radial normals for SMOKE_GLSL_VERT.
  const seg = 6;
  const ry = r * 0.78;
  const ring: Array<[number, number, number, number, number, number]> = [];
  for (let i = 0; i < seg; i++) {
    const th = (i / seg) * Math.PI * 2;
    const nx = Math.cos(th);
    const nz = Math.sin(th);
    ring.push([cx + nx * r, cy, cz + nz * r, nx, 0, nz]);
  }
  eBatch.useEmis = true;
  for (let i = 0; i < seg; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % seg];
    // Upper cap (outward CCW viewed from above: top -> b -> a)
    eBatch.pushVertex(cx, cy + ry, cz, 0, 1, 0, col[0], col[1], col[2], tag);
    eBatch.pushVertex(b[0], b[1], b[2], b[3], b[4], b[5], col[0], col[1], col[2], tag);
    eBatch.pushVertex(a[0], a[1], a[2], a[3], a[4], a[5], col[0], col[1], col[2], tag);
    // Lower cap (outward CCW viewed from below: bottom -> a -> b)
    eBatch.pushVertex(cx, cy - ry, cz, 0, -1, 0, col[0], col[1], col[2], tag);
    eBatch.pushVertex(a[0], a[1], a[2], a[3], a[4], a[5], col[0], col[1], col[2], tag);
    eBatch.pushVertex(b[0], b[1], b[2], b[3], b[4], b[5], col[0], col[1], col[2], tag);
  }
}

/** Quad that always faces up (+Y), whatever order the corners arrive in. */
function upQuad(g: GeoBatch, a: V3, b: V3, c: V3, d: V3, col: RGB): void {
  const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  if (ny >= 0) g.quad(a, b, c, d, col);
  else g.quad(a, d, c, b, col);
}

/* Waterfalls --------------------------------------------------------------------------------- */
/** Outward directions matching `Lot.waterWorld`: 0=+Z, 1=+X, 2=-Z, 3=-X. */
const FALL_DIRS: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
interface Fall {
  x: number;
  y: number;
  dir: number;
}

/** Corner heights at the two ends of a tile edge, in the same order emitWall uses (p0 then p1). */
function edgeEnds(mesh: TerrainMeshCache, tiles: Tile[][], x: number, y: number, dir: number): { p0: [number, number]; p1: [number, number]; h0: number; h1: number } {
  const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, x, y);
  if (dir === 0) return { p0: [x, y + 1], p1: [x + 1, y + 1], h0: h01, h1: h11 };
  if (dir === 1) return { p0: [x + 1, y], p1: [x + 1, y + 1], h0: h10, h1: h11 };
  if (dir === 2) return { p0: [x, y], p1: [x + 1, y], h0: h00, h1: h10 };
  return { p0: [x, y], p1: [x, y + 1], h0: h00, h1: h01 };
}

interface Stream {
  /** Dense surface-following samples (y = analytic terrain height). */
  pts: V3[];
  /** Ground height under each sample, without the crest clearance that pts carry (plunge pools sit on this). */
  floor: number[];
  /** Per segment i (pts[i] -> pts[i+1]): true where the stream cascades down a terrace riser. */
  steep: boolean[];
  src: [number, number];
  /** Tiles the stream crosses with their traced heights, and the water tile it ends in (cache validation). */
  tiles: Array<[number, number, number]>;
  mouth: [number, number];
}
let featureCache: { tiles: Tile[][]; mesh: TerrainMeshCache; ver: number; geoVer: number; falls: Fall[]; streams: Stream[] } | null = null;

/** Untouched natural land a stream may cross (no structures, zones, decks or tunnels). */
function streamable(mesh: TerrainMeshCache, t: Tile | undefined): boolean {
  return Boolean(
    t && !isWaterTile(t) && t.structure === 'none' && t.zone === 'none' && !t.elevatedDeck && !t.isTunnel && !t.tunnelTube &&
      isNaturalTile(mesh, t)
  );
}

/**
 * Up to two scenic hill streams. Steepest descent over the tile height grid (raw `mesh.vertexH`, cheap) from a
 * hashed sample of high natural tiles; a path is kept only if it stays on untouched natural land and reaches
 * water. Ranked by total drop plus the number of terrace risers it crosses (each becomes a small cascade).
 * The kept paths are then resampled on `terrainSurfaceHeightAt`, the height the ground mesh draws (tile corners,
 * which `surfaceViewTileCorners` picks against, are the same either way): the streams are decoration only.
 */
function traceStreams(tiles: Tile[][], mesh: TerrainMeshCache): Stream[] {
  const N = MAP_SIZE, S = mesh.stride;
  const th = (x: number, y: number): number =>
    (mesh.vertexH[y * S + x] + mesh.vertexH[y * S + x + 1] + mesh.vertexH[(y + 1) * S + x] + mesh.vertexH[(y + 1) * S + x + 1]) * 0.25;
  const found: Array<{ path: Array<[number, number]>; mouth: [number, number]; score: number }> = [];
  for (let y = 2; y < N - 2; y++) {
    for (let x = 2; x < N - 2; x++) {
      if (hash01(x, y, 401) > 0.06) continue;
      const t0 = tiles[y][x];
      if (!streamable(mesh, t0) || t0.terrain === 'sand' || th(x, y) < 2) continue;
      const path: Array<[number, number]> = [[x, y]];
      let cx = x, cy = y;
      let mouth: [number, number] | null = null;
      let risers = 0;
      for (let step = 0; step < 60 && !mouth; step++) {
        for (const [dx, dy] of FALL_DIRS) {
          const nt = tiles[cy + dy]?.[cx + dx];
          if (nt && isWaterTile(nt) && nt.structure === 'none') {
            mouth = [cx + dx, cy + dy];
            break;
          }
        }
        if (mouth) break;
        let bx = -1, by = -1, bh = th(cx, cy) - 0.02;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = cx + dx, ny = cy + dy;
            if (nx < 1 || ny < 1 || nx >= N - 1 || ny >= N - 1) continue;
            const h = th(nx, ny);
            if (h < bh) { bh = h; bx = nx; by = ny; }
          }
        }
        if (bx < 0 || !streamable(mesh, tiles[by][bx])) break;
        if (th(cx, cy) - bh >= 0.45) risers++;
        cx = bx; cy = by;
        path.push([cx, cy]);
      }
      if (!mouth || path.length < 4 || risers < 1) continue;
      found.push({ path, mouth, score: th(x, y) + risers * 0.6 - path.length * 0.03 + hash01(x, y, 402) * 0.05 });
    }
  }
  found.sort((a, b) => b.score - a.score);
  const kept: typeof found = [];
  for (const f of found) {
    if (kept.length >= 2) break;
    const [sx, sy] = f.path[0];
    if (kept.every((k) => Math.max(Math.abs(k.path[0][0] - sx), Math.abs(k.path[0][1] - sy)) >= 24)) kept.push(f);
  }
  return kept.map(({ path, mouth }) => {
    // Control points: jittered tile centres, then the shared edge with the water tile and a step into the water
    const ctrl: V3[] = path.map(([x, y], i) => {
      const j = i === 0 ? 0 : 0.22;
      return [x + 0.5 + (hash01(x, y, 403) - 0.5) * 2 * j, 0, y + 0.5 + (hash01(x, y, 404) - 0.5) * 2 * j];
    });
    const [lx, ly] = path[path.length - 1];
    ctrl.push([(lx + mouth[0]) / 2 + 0.5, 0, (ly + mouth[1]) / 2 + 0.5]);
    ctrl.push([lx + 0.5 + (mouth[0] - lx) * 0.75, 0, ly + 0.5 + (mouth[1] - ly) * 0.75]);
    const smooth = smoothPolyline(ctrl, 4);
    // Resample at ~0.04 tile so the ribbon hugs the terrace risers. A gentle sine meander (0.14 tile, tapered
    // to zero at source and mouth) keeps straight descents from reading as a pipe; heights still come from the
    // analytic surface, so the channel stays on the ground.
    let total = 0;
    for (let i = 0; i < smooth.length - 1; i++) total += Math.hypot(smooth[i + 1][0] - smooth[i][0], smooth[i + 1][2] - smooth[i][2]);
    const phase = hash01(path[0][0], path[0][1], 405) * Math.PI * 2;
    const pts: V3[] = [];
    const floor: number[] = [];
    // With contoured cliffs the drawn riser is sharper than the sampled surface, so the ribbon is held at the highest
    // ground under its two edges and a short step either way, or crests would swallow it.
    const cliffs = perfOn('gfxCliffs');
    const groundAt = (x: number, z: number): number => Math.max(WATER_Y + 0.004, terrainSurfaceHeightAt(mesh, tiles, x, z));
    const lay = (x: number, z: number, nx: number, nz: number): void => {
      const y = groundAt(x, z);
      floor.push(y);
      if (!cliffs) { pts.push([x, y, z]); return; }
      const top = Math.max(
        y,
        groundAt(x + nx * 0.065, z + nz * 0.065),
        groundAt(x - nx * 0.065, z - nz * 0.065),
        groundAt(x + nz * 0.025, z - nx * 0.025),
        groundAt(x - nz * 0.025, z + nx * 0.025),
      );
      pts.push([x, top, z]);
    };
    let dist = 0;
    for (let i = 0; i < smooth.length - 1; i++) {
      const a = smooth[i], b = smooth[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const nx = segLen > 1e-6 ? -(b[2] - a[2]) / segLen : 0, nz = segLen > 1e-6 ? (b[0] - a[0]) / segLen : 0;
      const n = Math.max(1, Math.ceil(segLen / 0.04));
      for (let k = 0; k < n; k++) {
        const d = dist + (segLen * k) / n;
        const taper = Math.min(1, d / 0.6, Math.max(0, total - d) / 0.6);
        const off = Math.sin(d * 2.4 + phase) * 0.14 * taper;
        const x = a[0] + ((b[0] - a[0]) * k) / n + nx * off, z = a[2] + ((b[2] - a[2]) * k) / n + nz * off;
        lay(x, z, nx, nz);
      }
      dist += segLen;
    }
    const last = smooth[smooth.length - 1];
    lay(last[0], last[2], 0, 0);
    const steep: boolean[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const dh = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2]) || 1e-6;
      steep.push((pts[i][1] - pts[i + 1][1]) / dh > 0.9);
    }
    return { pts, floor, steep, src: path[0], tiles: path.map(([x, y]) => [x, y, th(x, y)] as [number, number, number]), mouth };
  });
}

/** True while every tile a stream crosses is still untouched natural land at its traced height. */
function streamStillValid(tiles: Tile[][], mesh: TerrainMeshCache, st: Stream): boolean {
  const S = mesh.stride;
  for (const [x, y, h] of st.tiles) {
    if (!streamable(mesh, tiles[y]?.[x])) return false;
    const now = (mesh.vertexH[y * S + x] + mesh.vertexH[y * S + x + 1] + mesh.vertexH[(y + 1) * S + x] + mesh.vertexH[(y + 1) * S + x + 1]) * 0.25;
    if (Math.abs(now - h) > 1e-4) return false;
  }
  const m = tiles[st.mouth[1]]?.[st.mouth[0]];
  return Boolean(m && isWaterTile(m) && m.structure === 'none');
}

/**
 * Chunks whose share of the scenic streams changed at the last re-trace and must be rebuilt (drained by the
 * renderer). A stream spans several chunks and each draws only its own part (`emitStreamPart`), but the re-trace
 * happens lazily inside whichever chunk build first notices the edit, so the other chunks would keep stale parts.
 */
const streamDirtyChunks = new Set<number>();

/** Returns and clears the chunk indices (cy * CHUNKS_PER_SIDE + cx) whose stream geometry changed. */
export function takeStreamDirtyChunks(): number[] {
  if (streamDirtyChunks.size === 0) return [];
  const out = [...streamDirtyChunks];
  streamDirtyChunks.clear();
  return out;
}

/** Chunk index -> hash of everything `emitStreamPart` reads for that chunk (sample i, its successor, cascade flag). */
function streamChunkHashes(streams: Stream[]): Map<number, number> {
  const out = new Map<number, number>();
  const q = (v: number): number => Math.round(v * 4096) | 0;
  for (const st of streams) {
    const { pts, steep } = st;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const cx = Math.floor(p[0] / CHUNK), cy = Math.floor(p[2] / CHUNK);
      if (cx < 0 || cy < 0 || cx >= CHUNKS_PER_SIDE || cy >= CHUNKS_PER_SIDE) continue;
      const idx = cy * CHUNKS_PER_SIDE + cx;
      const n = pts[i + 1] ?? p;
      let h = out.get(idx) ?? 17;
      // the plunge pool sits on `floor`, which can move while the sample heights (a five-point maximum) do not
      const f = st.floor[i], fn = st.floor[i + 1] ?? f;
      for (const v of [p[0], p[1], p[2], n[0], n[1], n[2], f, fn, i === 0 ? 2 : steep[i] ? 1 : 0]) h = (Math.imul(h, 16777619) ^ q(v)) | 0;
      out.set(idx, h);
    }
  }
  return out;
}

/**
 * Water features to draw: an edge fall wherever the simulation flags `Tile.hasWaterfall` (a carved river meeting
 * high ground, drawn where the land actually drops), plus up to two scenic hill streams with cascades.
 * `buildingChunk` is the chunk being built by the caller: it draws the new streams itself, so a re-trace does not
 * mark it dirty.
 */
function waterFeaturesFor(tiles: Tile[][], mesh: TerrainMeshCache, buildingChunk = -1): { falls: Fall[]; streams: Stream[] } {
  if (featureCache && featureCache.tiles === tiles && featureCache.mesh === mesh && featureCache.ver === mesh.builtVersion) return featureCache;
  let falls: Fall[];
  if (
    featureCache &&
    featureCache.tiles === tiles &&
    featureCache.mesh === mesh &&
    mesh.builtVersion >= 0 &&
    featureCache.geoVer === mesh.geoVersion &&
    featureCache.falls.every((f) => tiles[f.y]?.[f.x]?.structure === 'none' && tiles[f.y]?.[f.x]?.hasWaterfall)
  ) {
    falls = featureCache.falls;
  } else {
    falls = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = tiles[y][x];
        if (!t.hasWaterfall || isWaterTile(t) || t.structure !== 'none') continue;
        for (let dir = 0; dir < 4; dir++) {
          const [dx, dy] = FALL_DIRS[dir];
          const n = tiles[y + dy]?.[x + dx];
          if (!n || !isWaterTile(n) || n.structure !== 'none') continue;
          const { h0, h1 } = edgeEnds(mesh, tiles, x, y, dir);
          if (Math.min(h0, h1) - WATER_Y > ELEV_UNIT * 0.5) falls.push({ x, y, dir });
        }
      }
    }
  }
  // Re-trace only when the map changed under a kept stream (or on a new map): an edit anywhere else keeps the
  // same streams and costs a ~100-tile check instead of a whole-map trace (~0.1 s) on the next chunk build.
  const prev = featureCache && featureCache.tiles === tiles && featureCache.mesh === mesh ? featureCache.streams : null;
  const streams = prev && prev.every((st) => streamStillValid(tiles, mesh, st)) ? prev : traceStreams(tiles, mesh);
  if (prev && streams !== prev) {
    // Re-traced under kept streams: every chunk whose stream share differs (old path, new path) must be rebuilt.
    const before = streamChunkHashes(prev), after = streamChunkHashes(streams);
    for (const [idx, h] of before) if (after.get(idx) !== h && idx !== buildingChunk) streamDirtyChunks.add(idx);
    for (const [idx, h] of after) if (before.get(idx) !== h && idx !== buildingChunk) streamDirtyChunks.add(idx);
  }
  featureCache = { tiles, mesh, ver: mesh.builtVersion, geoVer: mesh.builtVersion >= 0 ? mesh.geoVersion : -1, falls, streams };
  return featureCache;
}

/**
 * Draws the part of a stream whose segments start inside this chunk: blue channel with a glossy aqua highlight,
 * white aerated cascades on steep runs with flanking mossy boulders and frothy foam rings at each cascade foot,
 * a rocky spring pool at the source and splash foam at the mouth. Counted once, by the chunk holding the source.
 */
function emitStreamPart(g: GeoBatch, gl: GeoBatch, nearG: GeoBatch, nearE: GeoBatch | undefined, st: Stream, mossCol: RGB, x0: number, y0: number, x1: number, y1: number): void {
  const inChunk = (p: V3): boolean => p[0] >= x0 && p[0] < x1 && p[2] >= y0 && p[2] < y1;
  const { pts, steep, floor } = st;
  let i = 0;
  while (i < pts.length - 1) {
    if (!inChunk(pts[i])) { i++; continue; }
    const cls = steep[i];
    const run: V3[] = [pts[i]];
    let j = i;
    while (j < pts.length - 1 && steep[j] === cls && inChunk(pts[j])) {
      run.push(pts[j + 1]);
      j++;
    }
    if (cls) {
      // Glossy aqua cascade sheet + bright aerated whitewater foam core proud of it
      gl.ribbon(run, 0.175, C.fallAqua, 0.015);
      g.ribbon(run, 0.125, C.fallFoam, 0.022);
      const head = run[0];
      const end = run[run.length - 1];
      const foot: V3 = [end[0], floor[j], end[2]];
      const dx = foot[0] - head[0], dz = foot[2] - head[2];
      const len = Math.hypot(dx, dz) || 1;
      const px = -dz / len, pz = dx / len;
      // Frothy beveled plunge pool rings + billowing mist tufts + flanking mossy stream boulders
      gl.cylinder(foot[0], foot[1] - 0.009, foot[2], 0.165, 0.018, C.fallAqua, 10);
      g.cylinder(foot[0], foot[1] - 0.008, foot[2], 0.135, 0.022, shade(C.fallSide, 1.08), 10, 0.11, shade(C.fallSide, 1.16));
      g.cylinder(foot[0], foot[1] - 0.004, foot[2], 0.088, 0.028, C.fallFoam, 8, 0.072, C.fallMist);
      for (const side of [-1, 1]) {
        const bx = foot[0] + px * side * 0.145;
        const bz = foot[2] + pz * side * 0.145;
        const bCol = side < 0 ? C.boulderB : C.outcropA;
        emitRock(nearG, bx, foot[1] - 0.01, bz, 0.055, 0.052, bCol, Math.round(bx * 19 + bz * 37), mix(bCol, mossCol, 0.40));
        emitRock(nearG, foot[0] + px * side * 0.06, foot[1] + 0.004, foot[2] + pz * side * 0.06, 0.042, 0.036, C.fallMist, Math.round(bx * 29 + bz * 13), C.fallFoam);
      }
      // GPU-animated rising waterfall spray mist at each steep cascade plunge
      if (nearE) {
        for (let m = 0; m < 4; m++) {
          const spread = (m - 1.5) * 0.038;
          const mx = foot[0] + px * spread;
          const mz = foot[2] + pz * spread;
          const mr = 0.028 + (m % 2) * 0.008;
          emitMistPuff(nearE, mx, foot[1] + 0.024, mz, mr, C.fallMist, smokeTag(m, 4, mx, mz, mr));
        }
      }
    } else {
      g.ribbon(run, 0.135, C.stream, 0.013);
      gl.ribbon(run, 0.075, C.streamHi, 0.018);
    }
    i = j;
  }
  const [sx, sy] = st.src;
  if (sx >= x0 && sx < x1 && sy >= y0 && sy < y1) {
    const p = pts[0];
    g.cylinder(p[0], p[1] - 0.01, p[2], 0.105, 0.024, C.stream, 10);
    gl.cylinder(p[0], p[1] - 0.005, p[2], 0.075, 0.026, C.fallAqua, 8);
    // Rocky mossy spring grotto stones around the source
    for (let k = 0; k < 3; k++) {
      const a = hash01(sx, sy, 460 + k) * Math.PI * 2;
      const rx = p[0] + Math.cos(a) * 0.115, rz = p[2] + Math.sin(a) * 0.115;
      const gCol = k === 0 ? C.outcropA : C.boulderB;
      emitRock(nearG, rx, p[1] - 0.005, rz, 0.052 + (k % 2) * 0.018, 0.055, gCol, sx * 17 + sy * 31 + k, mix(gCol, mossCol, 0.36));
    }
    FEATURE_STATS.waterfalls++;
  }
  const m = pts[pts.length - 1];
  if (inChunk(m)) {
    g.cylinder(m[0], WATER_Y - 0.010, m[2], 0.195, 0.016, shade(C.fallSide, 1.08), 10, 0.155, shade(C.fallSide, 1.18));
    g.cylinder(m[0], WATER_Y - 0.006, m[2], 0.125, 0.022, C.fallFoam, 8, 0.105, C.fallMist);
  }
}

/** Half-width (tiles) of the stream bed kept clear of trees: channel (0.13) plus a canopy-radius margin. */
const STREAM_BED_CLEAR = 0.24;
const bedCache = new WeakMap<Stream[], { tiles: Set<number>; buckets: Map<number, V3[]> }>();

/**
 * Predicate for decorators (vegetation): true when a tree at tile-space (x, z) would stand on a scenic stream, i.e.
 * on a traced stream tile or within the stream-bed margin of the drawn channel. Deterministic: derived only from the
 * traced streams, which are cached per map; both the near and far tree LOD paths use it, so they stay in agreement.
 * Calling it rebuilds the cached streams exactly as the terrain build does (same re-trace and dirty-chunk rules).
 */
export function streamBedTest(tiles: Tile[][], mesh: TerrainMeshCache, buildingChunk = -1): (x: number, z: number) => boolean {
  const { streams } = waterFeaturesFor(tiles, mesh, buildingChunk);
  if (streams.length === 0) return () => false;
  let bed = bedCache.get(streams);
  if (!bed) {
    const set = new Set<number>(), buckets = new Map<number, V3[]>();
    for (const st of streams) {
      for (const [x, y] of st.tiles) set.add(y * MAP_SIZE + x);
      for (const p of st.pts) {
        const k = Math.floor(p[2]) * MAP_SIZE + Math.floor(p[0]);
        const b = buckets.get(k);
        if (b) b.push(p); else buckets.set(k, [p]);
      }
    }
    bed = { tiles: set, buckets };
    bedCache.set(streams, bed);
  }
  const { tiles: pathTiles, buckets } = bed;
  const r2 = STREAM_BED_CLEAR * STREAM_BED_CLEAR;
  return (x, z) => {
    const tx = Math.floor(x), ty = Math.floor(z);
    if (pathTiles.has(ty * MAP_SIZE + tx)) return true;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const b = buckets.get((ty + dy) * MAP_SIZE + tx + dx);
        if (!b) continue;
        for (const p of b) if ((p[0] - x) * (p[0] - x) + (p[2] - z) * (p[2] - z) <= r2) return true;
      }
    }
    return false;
  };
}

/** Debug / docs: where the current map's scenic streams and sim waterfalls are (source, mouth, sample count). */
export function terrainWaterFeatures(tiles: Tile[][], mesh: TerrainMeshCache): {
  falls: Array<{ x: number; y: number; dir: number }>;
  streams: Array<{ src: [number, number]; mouth: [number, number]; samples: number; cascades: number; tiles: Array<[number, number]>; pts: V3[] }>;
} {
  const w = waterFeaturesFor(tiles, mesh);
  return {
    falls: w.falls.map((f) => ({ ...f })),
    streams: w.streams.map((st) => ({ src: st.src, mouth: st.mouth, samples: st.pts.length, cascades: st.steep.filter(Boolean).length, tiles: st.tiles.map(([x, y]) => [x, y] as [number, number]), pts: st.pts.map((p) => [...p] as V3) })),
  };
}

/** Sculpted waterfall: flared glossy aqua cascade + aerated foam ribbons, mossy gorge boulders, mid-ledge split & animated plunge mist. */
function emitWaterfall(g: GeoBatch, gl: GeoBatch, nearG: GeoBatch, nearE: GeoBatch | undefined, tiles: Tile[][], mesh: TerrainMeshCache, fall: Fall, mossCol: RGB): void {
  const { p0, p1, h0, h1 } = edgeEnds(mesh, tiles, fall.x, fall.y, fall.dir);
  const [fx, fz] = FALL_DIRS[fall.dir];
  let tx = p1[0] - p0[0], tz = p1[1] - p0[1];
  // Quad (Alo, Blo, Bhi, Ahi) along +T faces (-tz, tx): flip T so the sheet faces out over the water
  if (-tz * fx + tx * fz < 0) { tx = -tx; tz = -tz; }
  const cu = 0.5 + (hash01(fall.x, fall.y, 51) - 0.5) * 0.2;
  const cx = p0[0] + (p1[0] - p0[0]) * cu, cz = p0[1] + (p1[1] - p0[1]) * cu;
  const topY = h0 + (h1 - h0) * cu;
  const dropH = topY - WATER_Y;
  const rows = 6;
  const P = (t: number, k: number, extraOut = 0): V3 => {
    const f = k / rows;
    // Pinched rock-chute lip flaring naturally into turbulent spray toward the plunge pool
    const flare = 0.88 + 0.28 * Math.pow(f, 1.35);
    const o = 0.036 + 0.048 * Math.pow(f, 0.68) + extraOut;
    return [cx + tx * (t * flare) + fx * o, topY - dropH * f, cz + tz * (t * flare) + fz * o];
  };
  // Glossy sky-reflective aqua water curtain (batches.glass, zero emissive) with vertical aeration gradient
  const waterStrips: Array<[number, number, RGB]> = [[-0.125, -0.042, C.fallSide], [-0.042, 0.042, C.fallAqua], [0.042, 0.125, C.fallSide]];
  for (const [ta, tb, col] of waterStrips) {
    for (let k = 0; k < rows; k++) {
      const fMid = (k + 0.5) / rows;
      const aerated = mix(col, C.fallFoam, fMid * 0.24);
      const c = shade(aerated, k % 2 === 0 ? 1.02 : 0.96);
      gl.quad(P(ta, k + 1), P(tb, k + 1), P(tb, k), P(ta, k), c);
    }
  }
  // Aerated whitewater foam ribbons slightly proud of the aqua curtain (zero coplanar overlap)
  const foamStrips: Array<[number, number, RGB]> = [[-0.085, -0.052, C.fallFoam], [-0.028, 0.028, C.fallMist], [0.052, 0.085, C.fallFoam]];
  for (const [ta, tb, col] of foamStrips) {
    for (let k = 0; k < rows; k++) {
      const edgeBright = k === 0 || k === rows - 1 ? 1.03 : k % 2 === 0 ? 1.0 : 0.96;
      g.quad(P(ta, k + 1, 0.009), P(tb, k + 1, 0.009), P(tb, k, 0.009), P(ta, k, 0.009), shade(col, edgeBright));
    }
  }
  // Lip: the sheet's top edge folds back onto the crest so the stream visibly pours over it
  upQuad(g, [cx - tx * 0.106, topY + 0.005, cz - tz * 0.106], [cx + tx * 0.106, topY + 0.005, cz + tz * 0.106], P(0.12, 0, 0.009), P(-0.12, 0, 0.009), C.fallFoam);

  // Flanking stratified, spray-mossy gorge boulders framing the crest & plunge pool
  const wallYaw = Math.atan2(tz, tx);
  for (const side of [-1, 1]) {
    const ux = cx + tx * side * 0.16;
    const uz = cz + tz * side * 0.16;
    const crestBase = mix(side < 0 ? C.outcropA : C.outcropB, limestoneAt(topY, 0.5), 0.35);
    emitRock(g, ux + fx * 0.02, topY - 0.06, uz + fz * 0.02, 0.075, 0.095, crestBase, fall.x * 41 + fall.y * 19 + side, mix(crestBase, mossCol, 0.45), 1.22, wallYaw);
    const baseRock = shade(side < 0 ? C.outcropB : C.boulderA, 0.88);
    emitRock(nearG, ux + fx * 0.11, WATER_Y - 0.015, uz + fz * 0.11, 0.085, 0.075, baseRock, fall.x * 53 + fall.y * 23 + side, mix(baseRock, mossCol, 0.25));
  }
  // Mid-height jutting rock shelf on tall falls to split the cascade visually
  if (dropH > ELEV_UNIT * 1.05) {
    const midY = WATER_Y + dropH * 0.46;
    const shelfShift = (hash01(fall.x, fall.y, 58) - 0.5) * 0.05;
    emitRock(g, cx + tx * shelfShift + fx * 0.045, midY - 0.03, cz + tz * shelfShift + fz * 0.045, 0.062, 0.052, C.outcropDark, fall.x * 61 + fall.y * 11, mix(C.outcropDark, mossCol, 0.22), 1.25, wallYaw);
    emitRock(nearG, cx + tx * shelfShift + fx * 0.075, midY + 0.018, cz + tz * shelfShift + fz * 0.075, 0.045, 0.028, C.fallFoam, fall.x * 67 + fall.y * 13, C.fallMist);
  }

  // Stream channel inland (follows the analytic surface, which is exactly what the ground mesh draws)
  const pts: V3[] = [];
  for (let i = 0; i <= 5; i++) {
    const d = 0.02 + i * 0.09;
    const wob = Math.sin(i * 1.3 + fall.x) * 0.03 * (i / 5);
    const x = cx - fx * d + tx * wob, z = cz - fz * d + tz * wob;
    pts.push([x, Math.max(terrainSurfaceHeightAt(mesh, tiles, x, z), i === 0 ? topY : -1e9), z]);
  }
  g.ribbon(pts, 0.11, C.stream, 0.012);
  gl.ribbon(pts, 0.055, C.streamHi, 0.017);
  const end = pts[pts.length - 1];
  g.cylinder(end[0], end[1] - 0.01, end[2], 0.08, 0.022, C.stream, 8);

  // Frothy multi-ring beveled plunge pool + aqua basin + rising spray mist tufts at the base of the cascade
  gl.cylinder(cx + fx * 0.14, WATER_Y - 0.008, cz + fz * 0.14, 0.28, 0.016, C.fallAqua, 12);
  g.cylinder(cx + fx * 0.13, WATER_Y - 0.009, cz + fz * 0.13, 0.24, 0.015, shade(C.fallSide, 1.08), 10, 0.19, shade(C.fallSide, 1.18));
  g.cylinder(cx + fx * 0.10, WATER_Y - 0.006, cz + fz * 0.10, 0.16, 0.021, C.fallFoam, 10, 0.135, C.fallMist);
  for (let m = -1; m <= 1; m++) {
    const mx = cx + fx * (0.11 + (m === 0 ? 0.03 : 0)) + tx * m * 0.085;
    const mz = cz + fz * (0.11 + (m === 0 ? 0.03 : 0)) + tz * m * 0.085;
    emitRock(nearG, mx, WATER_Y + 0.004, mz, m === 0 ? 0.068 : 0.052, m === 0 ? 0.058 : 0.044, C.fallMist, fall.x * 73 + fall.y * 29 + m, C.fallFoam);
  }
  // GPU-animated rising waterfall spray mist puffs (zero extra draw calls via smokeTag shader)
  if (nearE) {
    for (let m = 0; m < 7; m++) {
      const spread = (m - 3) * 0.042;
      const mx = cx + fx * (0.11 + (m % 3) * 0.032) + tx * spread;
      const mz = cz + fz * (0.11 + (m % 3) * 0.032) + tz * spread;
      const mr = 0.030 + (m % 3) * 0.009;
      emitMistPuff(nearE, mx, WATER_Y + 0.026, mz, mr, C.fallMist, smokeTag(m, 7, mx, mz, mr));
    }
  }
  FEATURE_STATS.waterfalls++;
}

export function buildTerrainChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1, season } = ctx;
  const cliffs = perfOn('gfxCliffs');
  const climatePal = getClimateTerrainPalette(ctx.state?.climate);
  const pal = cliffs ? cliffPalette(climatePal) : climatePal;
  // Snowy vs mild winter (visual only). Stable between season changes, which already rebuild every chunk.
  const snowy = ctx.snowyWinter ?? (typeof ctx.state.getSnowyWinter !== 'function' || ctx.state.getSnowyWinter());
  const g = ctx.batches.ground;
  const walls = ctx.batches.solid;
  const N = MAP_SIZE;
  const EDGE_BOTTOM = -1.1;
  // Far-only terrain merging (perf/farTerrainMerge.ts): only on batches with LOD children
  const farMerge = !!g.lodNear && !!g.lodFar && farTerrainMergeOn();
  const farGroup = farMerge ? farStrataGroup() : 1;
  // Flat plain tiles collected for the far merge (local tile index (ty - y0) * CW + (tx - x0))
  const CW = x1 - x0, CH = y1 - y0;
  const plainOk = new Uint8Array(farMerge ? CW * CH : 0);
  const plainH = new Float64Array(farMerge ? CW * CH : 0);
  const plainDiag = new Uint8Array(farMerge ? CW * CH : 0);

  // Small rocks are near-only LOD detail on renderer chunks (sub-pixel when zoomed out); tests build plain batches
  const nearRocks = walls.lodNear ?? walls;

  // Rip-rap (AD round 3 R3): a continuous two-row rubble toe on every seawall, a sparse row under natural
  // cliffs. Far LOD swaps the rocks for one dark sloped rubble strip so the wall foot still reads.
  const emitRiprap = (p0: [number, number], p1: [number, number], facing: [number, number], hx: number, hy: number, full: boolean): void => {
    const rocks = [C.riprapA, C.riprapB, C.riprapC];
    // [count, base offset, offset jitter, radius, height factor]
    const rows: Array<[number, number, number, number, number]> = full
      ? [[4, 0.035, 0.035, 0.08, 0.8], [3, 0.115, 0.05, 0.062, 0.55]]
      : [[4, 0.04, 0.06, 0.075, 0.65]];
    let k = 0;
    for (const [n, off0, offJ, r0, hk] of rows) {
      for (let i = 0; i < n; i++, k++) {
        const u = (i + 0.2 + hash01(hx, hy, 63 + k) * 0.6) / n;
        const off = off0 + hash01(hx, hy, 70 + k) * offJ;
        const cx = p0[0] + (p1[0] - p0[0]) * u + facing[0] * off;
        const cz = p0[1] + (p1[1] - p0[1]) * u + facing[1] * off;
        const r = r0 * (0.75 + hash01(hx, hy, 80 + k) * 0.5);
        const col = shade(rocks[Math.floor(hash01(hx, hy, 100 + k) * 3)], 0.92 + hash01(hx, hy, 110 + k) * 0.16);
        emitRock(nearRocks, cx, WATER_Y - 0.008, cz, r, r * hk, col, hx * 131 + hy * 17 + k);
      }
    }
    FEATURE_STATS.riprapRocks += k;
    if (full && walls.lodFar) {
      const o0 = 0.01, o1 = 0.17;
      upQuad(
        walls.lodFar,
        [p0[0] + facing[0] * o0, WATER_Y + 0.035, p0[1] + facing[1] * o0],
        [p1[0] + facing[0] * o0, WATER_Y + 0.035, p1[1] + facing[1] * o0],
        [p1[0] + facing[0] * o1, WATER_Y - 0.02, p1[1] + facing[1] * o1],
        [p0[0] + facing[0] * o1, WATER_Y - 0.02, p0[1] + facing[1] * o1],
        shade(C.riprapB, 0.95)
      );
    }
  };

  // Sculpted cliff buttress outcrops & coastal sea stacks along dramatic natural rock faces
  const emitCliffOutcrop = (
    p0: [number, number],
    p1: [number, number],
    hiA: number,
    hiB: number,
    loA: number,
    loB: number,
    facing: [number, number],
    hx: number,
    hy: number,
    coastal: boolean
  ): void => {
    const u = 0.24 + hash01(hx, hy, 351) * 0.52;
    const bx = p0[0] + (p1[0] - p0[0]) * u;
    const bz = p0[1] + (p1[1] - p0[1]) * u;
    const topH = hiA + (hiB - hiA) * u;
    const botH = loA + (loB - loA) * u;
    const span = topH - botH;
    if (span < ELEV_UNIT * 0.65) return;
    const seed = hx * 97 + hy * 31;
    const tx = p1[0] - p0[0], tz = p1[1] - p0[1];
    const wallYaw = Math.atan2(tz, tx);
    const mossCol = seasonGrass(pal.cliffLip, season, topH, snowy, pal);
    // Primary jutting cliff buttress anchored into the escarpment wall, colour-stratified to match limestone bands
    const cragR = 0.085 + hash01(hx, hy, 352) * 0.045;
    const cragH = Math.min(span * 0.72, cragR * (1.7 + hash01(hx, hy, 353) * 0.6));
    const cragY = botH + span * (coastal ? 0.12 : 0.18);
    const baseRock = hash01(hx, hy, 354) < 0.5 ? pal.outcropA : pal.outcropB;
    const strataCol = limestoneAt(cragY + cragH * 0.45, hash01(hx, hy, 361), pal.strata);
    const colA = mix(baseRock, strataCol, 0.44);
    emitRock(walls, bx + facing[0] * 0.035, cragY, bz + facing[1] * 0.035, cragR, cragH, colA, seed, mix(strataCol, mossCol, 0.24), 1.28, wallYaw);
    FEATURE_STATS.boulders++;
    // Multi-tiered mossy upper rock shelf on taller natural escarpments (clamped below cliff crest)
    if (span >= ELEV_UNIT * 1.05) {
      const capR = cragR * 0.72;
      const capY = Math.min(topH - 0.045, cragY + cragH * 0.54);
      const capH = Math.max(0.035, Math.min(cragH * 0.40, topH - capY - 0.01));
      const shelfCol = mix(colA, limestoneAt(capY, 0.5, pal.strata), 0.45);
      emitRock(nearRocks, bx + facing[0] * 0.022, capY, bz + facing[1] * 0.022, capR, capH, shelfCol, seed + 7, mix(shelfCol, mossCol, 0.52), 1.32, wallYaw);
      FEATURE_STATS.boulders++;
    }
    // Flanking lower shoulder boulder (near-only detail)
    const side = hash01(hx, hy, 355) < 0.5 ? -1 : 1;
    const toeCol = coastal ? shade(pal.outcropDark, 0.88) : pal.outcropDark;
    emitRock(
      nearRocks,
      bx + facing[0] * 0.055 + tx * side * 0.11,
      botH + span * 0.06,
      bz + facing[1] * 0.055 + tz * side * 0.11,
      cragR * 0.68,
      cragH * 0.52,
      toeCol,
      seed + 11,
      colA
    );
    FEATURE_STATS.boulders++;
    // Coastal rocky headlands occasionally sprout a sculpted tidal sea stack with a beveled aqua-to-foam surf collar
    if (coastal && hash01(hx, hy, 356) < 0.42) {
      const seaOff = 0.22 + hash01(hx, hy, 357) * 0.18;
      const sx = bx + facing[0] * seaOff + tx * (hash01(hx, hy, 358) - 0.5) * 0.24;
      const sz = bz + facing[1] * seaOff + tz * (hash01(hx, hy, 358) - 0.5) * 0.24;
      if (sx > 0.25 && sz > 0.25 && sx < N - 0.25 && sz < N - 0.25) {
        const sr = 0.075 + hash01(hx, hy, 359) * 0.055;
        const sh = sr * (1.35 + hash01(hx, hy, 360) * 0.82);
        const stackYaw = wallYaw + (hash01(hx, hy, 362) - 0.5) * 0.6;
        const stackBody = mix(pal.outcropDark, pal.outcropA, 0.52);
        const stackCap = mix(pal.rock, mossCol, 0.28);
        emitRock(walls, sx, WATER_Y - 0.015, sz, sr, sh, stackBody, seed + 23, stackCap, 1.24, stackYaw);
        const kx = sx + tx * side * (sr * 1.05) + facing[0] * 0.035;
        const kz = sz + tz * side * (sr * 1.05) + facing[1] * 0.035;
        if (kx > 0.15 && kz > 0.15 && kx < N - 0.15 && kz < N - 0.15) {
          emitRock(nearRocks, kx, WATER_Y - 0.012, kz, sr * 0.52, sh * 0.45, shade(pal.outcropDark, 0.92), seed + 29, pal.boulderB);
        }
        // Tapered two-tone tidal surf collar (aqua froth skirt tapering up into crisp whitewater hugging the stack)
        nearRocks.cylinder(sx, WATER_Y - 0.006, sz, sr * 1.54, 0.013, shade(C.fallSide, 1.12), 8, sr * 1.16, C.fallFoam);
        FEATURE_STATS.boulders += 2;
      }
    }
  };

  // Fallen rock at the foot of a dry cliff (T2): reads as scree rather than a placed prop
  const emitScree = (p0: [number, number], p1: [number, number], facing: [number, number], lo: Tile, hx: number, hy: number): void => {
    if (lo.structure !== 'none' || lo.zone !== 'none' || lo.elevatedDeck || lo.isTunnel || lo.tunnelTube) return;
    const u = 0.25 + hash01(hx, hy, 311) * 0.5;
    const off = 0.07 + hash01(hx, hy, 312) * 0.06;
    const x = p0[0] + (p1[0] - p0[0]) * u + facing[0] * off;
    const z = p0[1] + (p1[1] - p0[1]) * u + facing[1] * off;
    if (x <= 0 || z <= 0 || x >= N || z >= N) return;
    const r = 0.05 + hash01(hx, hy, 313) * 0.035;
    const col = [pal.boulderA, pal.boulderB, pal.boulderC][Math.floor(hash01(hx, hy, 314) * 3)];
    emitRock(nearRocks, x, terrainSurfaceHeightAt(mesh, tiles, x, z), z, r, r * 0.8, col, hx * 7 + hy * 13);
    FEATURE_STATS.boulders++;
  };

  // Per-vertex ground colour (smooth large-scale grass variation, coastal-only beaches, crease shading)
  const S = mesh.stride;
  const vcCache = new Map<number, RGB>();
  // [review-fix] lava lakes: vertices within ~3 tiles of lava darken into a cooled basalt rim (only chunks near lava pay for the scan);
  // lavaRim returns the wobbled distance in tiles, 9 when no lava is near
  const lavaChunk = chunkHasLava(tiles, x0, y0, x1, y1, 3);
  const lavaRim = (vx: number, vy: number): number => {
    // distance (tiles) from vertex (vx, vy) to the nearest lava tile square, wobbled so the rim is not a perfect offset curve
    let best = 9;
    for (let dy = -3; dy <= 2; dy++) {
      const row = tiles[vy + dy];
      if (!row) continue;
      const ty0 = vy + dy;
      const ddy = ty0 > vy ? ty0 - vy : ty0 + 1 < vy ? vy - (ty0 + 1) : 0;
      for (let dx = -3; dx <= 2; dx++) {
        if (row[vx + dx]?.terrain !== 'lava') continue;
        const tx0 = vx + dx;
        const ddx = tx0 > vx ? tx0 - vx : tx0 + 1 < vx ? vx - (tx0 + 1) : 0;
        const d = Math.hypot(ddx, ddy);
        if (d < best) best = d;
      }
    }
    if (best >= 3) return 9;
    return best + (valueNoise2(vx * 0.55 + 21, vy * 0.55 - 9, 66) - 0.5) * 0.9;
  };
  // [review-fix] heat at a lattice vertex (continuous in the vertex position, see lavaHeatAt), cached per chunk build
  const lavaVHeat = new Map<number, number>();
  const lavaVertexHeat = (vx: number, vy: number): number => {
    const key = vy * S + vx;
    const hit = lavaVHeat.get(key);
    if (hit !== undefined) return hit;
    const h = lavaHeatAt(tiles, vx, vy);
    lavaVHeat.set(key, h);
    return h;
  };
  const vertexColor = (vx: number, vy: number): RGB => {
    const key = vy * S + vx;
    const hit = vcCache.get(key);
    if (hit) return hit;
    let cnt = 0, forest = 0, fertile = 0, hill = 0, beach = 0, dry = 0, scorched = 0, mountain = 0;
    let moistSum = 0;
    let campusN = 0;
    for (let dy = -1; dy <= 0; dy++) {
      for (let dx = -1; dx <= 0; dx++) {
        const nt = tiles[vy + dy]?.[vx + dx];
        if (nt && nt.structure !== 'none' && CAMPUS_STRUCTURES.has(nt.structure)) campusN++;
        if (!nt || isWaterTile(nt)) continue;
        cnt++;
        moistSum += nt.moisture ?? 50;
        if (nt.terrain === 'mountain') mountain++; // [review-fix]
        if (nt.terrain === 'forest') forest++;
        else if (nt.terrain === 'fertile') fertile++;
        else if (nt.terrain === 'hill' || nt.terrain === 'mountain') hill++;
        else if (nt.terrain === 'scorched' && nt.onFire <= 0) scorched++;
        else if (nt.terrain === 'sand') {
          if (tileShoreSdf(tiles, mesh, nt.x, nt.y) >= -5.5) beach++;
          else dry++;
        }
      }
    }
    const n = fbm2(vx * 0.06, vy * 0.06, 3);
    let c = n < 0.5 ? mix(pal.grassB, pal.grassA, n * 2) : mix(pal.grassA, pal.grassC, (n - 0.5) * 2);
    c = shade(c, 0.94 + 0.12 * fbm2(vx * 0.04 + 50, vy * 0.04 - 20, 9));
    if (cnt > 0) {
      if (forest) c = mix(c, pal.forestFloor, 0.45 * (forest / cnt));
      if (hill) c = mix(c, pal.hill, 0.2 * (hill / cnt));
      if (fertile) c = mix(c, pal.fertile, 0.2 * (fertile / cnt));
      if (dry) c = mix(c, pal.dryGrass, 0.3 * (dry / cnt));
      if (scorched) {
        c = mix(c, pal.dryGrass, 0.35 * (scorched / cnt));
        c = mix(c, C.scorched, 0.20 * (scorched / cnt));
      }
      // Meadow hue + moisture/elevation patches on open grass only: not beaches, mountains or forest-dominated vertices
      if (beach === 0 && mountain === 0 && forest / cnt < 0.5) {
        c = applyMeadowTint(c, vx, vy, pal, season, snowy, moistSum / cnt, mesh.vertexH[key]);
      }
      if (beach === 0) c = applyHillTint(c, vx, vy, mesh.vertexH[key], pal, season, snowy);
    }
    // Concave creases slightly darker, convex ridges slightly lighter
    const hv = mesh.vertexH[key];
    const nb = (ox: number, oy: number): number => {
      const x = Math.max(0, Math.min(N, vx + ox)), y = Math.max(0, Math.min(N, vy + oy));
      return mesh.vertexH[y * S + x];
    };
    const lap = (nb(1, 0) + nb(-1, 0) + nb(0, 1) + nb(0, -1)) / 4 - hv;
    if (lap > 0.03) c = shade(c, 0.94);
    else if (lap < -0.03) c = shade(c, 1.04);
    c = shade(c, 1 + Math.min(0.04, hv * ELEV_UNIT * 0.03));
    const snowVar = season === 'Winter' && snowy ? fbm2(vx * 0.055 + 7, vy * 0.055 - 11, 97) : 0;
    c = seasonGrass(c, season, hv * ELEV_UNIT, snowy, pal, snowVar);
    if (mountain > 0 && cnt > 0) c = applyAlpineRock(c, vx, vy, hv, mountain / cnt, pal, season, snowy);
    // [review-fix] cooled basalt rim around lava lakes (the lava tiles themselves are drawn molten, see lavaHeatAt)
    if (lavaChunk) {
      const d = lavaRim(vx, vy);
      if (d < 3) {
        const rim = 1 - smooth01(0.5, 1.3, d);
        const ash = 1 - smooth01(1.2, 3.0, d);
        c = mix(c, C.scorched, ash * 0.32);
        c = mix(c, C.lavaRim, rim * 0.88);
      }
    }
    // Apron: ground around campus lots (the paths and gaps between them) warms toward the collegiate paving, fading
    // across the tile, so neighbouring halls, quads and fields stitch into one district
    if (campusN > 0) c = mix(c, C.campusLimestone, Math.min(0.6, campusN * 0.3));
    // One-tile beaches would read as a stray tan line, so their sand is drawn solid to the strip's inland edge and
    // fades over the tile behind it.
    const thin = isThinBeachEdge(tiles, vx, vy) ? 1 : 0;
    if (beach > 0 && cnt > 0) {
      const sdf = shoreSdfAt(tiles, mesh, vx, vy);
      // narrow wet band hugging the waterline; beach tapers out by 2.5 tiles inland and fades off above elev 1.25
      const wet = Math.min(1, Math.max(0, (sdf + 0.75) / 0.7));
      const nz = valueNoise2(vx * 0.3, vy * 0.3, 5) - 0.5;
      const streak = valueNoise2(vx * 1.7 + 3, vy * 0.45, 8) - 0.5;
      // wet-sand sheen: a thin cool, glossy-looking strip right at the waterline (works for any sculpted shore)
      const sheen = Math.max(0, 1 - Math.abs(sdf + 0.22) / 0.26);
      const sandC = shade(mix(mix(pal.sand, pal.sandWet, wet), pal.sandSheen, sheen * 0.4), 1 + nz * 0.08 + streak * 0.04);
      const taper = Math.min(1, Math.max(0, (sdf + 6.0) / 0.8));
      const lowBeach = Math.max(0, Math.min(1, (1.25 - hv) / 0.25));
      const amt = Math.max(Math.min(1, (beach / cnt) * 1.6), thin);
      c = mix(c, sandC, amt * taper * lowBeach);
    }
    vcCache.set(key, c);
    return c;
  };


  const isPrimaryDrawbridge = (tile: Tile | undefined): boolean => {
    if (!tile || tile.structure !== 'drawbridge') return false;
    const info = getBridgeSpanInfo(tiles, tile.x, tile.y);
    return !(info.latMax - info.latMin + 1 >= 2 && !info.isLatPrimary);
  };

  const isElevCanalOrDrawbridge = (tile: Tile | undefined): boolean =>
    Boolean(tile && tile.elevation > 0 && (tile.structure === 'canal' || isPrimaryDrawbridge(tile)));

  type WallBlock = { u0: number; u1: number; bot: number; top: number };

  const addTileMasonry = (
    blocks: WallBlock[],
    tile: Tile | undefined,
    eBit: 1 | 2 | 4 | 8,
    perp0Bit: 1 | 2 | 4 | 8,
    perp1Bit: 1 | 2 | 4 | 8
  ): void => {
    if (!tile) return;
    if (tile.structure === 'canal' || tile.structure === 'canal_footbridge') {
      const bY = tileBaseY(tile);
      const topo = computeRoadTileTopology(tiles, tile.x, tile.y);
      const m = topo.canalMask;
      const mTop = bY + 0.055;
      const mBot = Math.min(WATER_Y - 0.15, bY - 0.15);
      if ((m & eBit) === 0) {
        blocks.push({ u0: 0, u1: 1, bot: mBot, top: mTop + 0.004 });
      } else {
        if ((m & perp0Bit) === 0) {
          blocks.push({ u0: 0, u1: 0.132, bot: mBot, top: mTop + 0.004 });
          blocks.push({ u0: 0.132, u1: 0.142, bot: mTop - 0.02, top: mTop + 0.004 });
        }
        if ((m & perp1Bit) === 0) {
          blocks.push({ u0: 0.868, u1: 1, bot: mBot, top: mTop + 0.004 });
          blocks.push({ u0: 0.858, u1: 0.868, bot: mTop - 0.02, top: mTop + 0.004 });
        }
      }
      return;
    }

    if (tile.structure !== 'drawbridge') return;
    const info = getBridgeSpanInfo(tiles, tile.x, tile.y);
    if (info.latMax - info.latMin + 1 >= 2 && !info.isLatPrimary) return;
    const bY = tileBaseY(tile);
    if (tile.elevation > 0) {
      const topo = computeRoadTileTopology(tiles, tile.x, tile.y);
      const m = topo.canalMask;
      const mTop = bY + 0.055;
      const mBot = bY - 0.15;
      if ((m & eBit) === 0) {
        blocks.push({ u0: 0, u1: 1, bot: mBot, top: mTop });
      } else {
        if ((m & perp0Bit) === 0) blocks.push({ u0: 0, u1: 0.122, bot: mBot, top: mTop });
        if ((m & perp1Bit) === 0) blocks.push({ u0: 0.878, u1: 1, bot: mBot, top: mTop });
      }
    }

    const hasStart = info.indexInSpan === 0 || info.spanLen === 1;
    const hasEnd = info.indexInSpan === info.spanLen - 1 && info.spanLen > 1;
    const pierBot = tile.elevation > 0 ? bY - 0.12 : WATER_Y - 0.18;
    const pierTop = getBridgeDeckHeightWithInfo(mesh, tiles, tile.x, tile.y, 0.5, 0.5, info);
    const startBit: 1 | 2 | 4 | 8 = info.axis === 'EW' ? 8 : 1;
    const endBit: 1 | 2 | 4 | 8 = info.axis === 'EW' ? 2 : 4;
    if (eBit === startBit && hasStart) {
      blocks.push({ u0: 0, u1: 0.175, bot: pierBot, top: pierTop });
      blocks.push({ u0: 0.825, u1: 1, bot: pierBot, top: pierTop });
    } else if (eBit === endBit && hasEnd) {
      blocks.push({ u0: 0, u1: 0.175, bot: pierBot, top: pierTop });
      blocks.push({ u0: 0.825, u1: 1, bot: pierBot, top: pierTop });
    } else if (eBit !== startBit && eBit !== endBit) {
      if (hasStart) blocks.push({ u0: 0, u1: 0.185, bot: pierBot, top: pierTop });
      if (hasEnd) blocks.push({ u0: 0.815, u1: 1, bot: pierBot, top: pierTop });
    }

    // Closed road-deck soffit & curb end-caps on longitudinal span ends
    if (!tile.drawbridgeOpen && (eBit === startBit || eBit === endBit)) {
      const fx = eBit === 8 ? 1e-4 : eBit === 2 ? 1 - 1e-4 : 0.5;
      const fz = eBit === 1 ? 1e-4 : eBit === 4 ? 1 - 1e-4 : 0.5;
      const endY = getBridgeDeckHeightWithInfo(mesh, tiles, tile.x, tile.y, fx, fz, info);
      blocks.push({ u0: 0.098, u1: 0.902, bot: endY - 0.061, top: endY });
      blocks.push({ u0: 0.102, u1: 0.158, bot: endY - 0.005, top: endY + 0.055 });
      blocks.push({ u0: 0.842, u1: 0.898, bot: endY - 0.005, top: endY + 0.055 });
    }
  };

  const addNeighborOverhang = (
    blocks: WallBlock[],
    nt: Tile | undefined,
    atStart: boolean,
    edgeAxis: 'X_CONST' | 'Z_CONST',
    edgeCoord: number
  ): void => {
    if (!nt) return;
    if (nt.structure === 'canal' || nt.structure === 'canal_footbridge') {
      const ntBit: 1 | 2 | 4 | 8 =
        edgeAxis === 'X_CONST' ? (nt.x === edgeCoord ? 8 : 2) : nt.y === edgeCoord ? 1 : 4;
      const topo = computeRoadTileTopology(tiles, nt.x, nt.y);
      if ((topo.canalMask & ntBit) === 0) {
        const mTop = tileBaseY(nt) + 0.055;
        if (atStart) blocks.push({ u0: 0, u1: 0.012, bot: mTop - 0.02, top: mTop + 0.004 });
        else blocks.push({ u0: 0.988, u1: 1, bot: mTop - 0.02, top: mTop + 0.004 });
      }
      return;
    }
    if (nt.structure !== 'drawbridge') return;
    const info = getBridgeSpanInfo(tiles, nt.x, nt.y);
    if (info.latMax - info.latMin + 1 >= 2 && !info.isLatPrimary) return;
    const onAxisEnd =
      (edgeAxis === 'X_CONST' && info.axis === 'EW') ||
      (edgeAxis === 'Z_CONST' && info.axis === 'NS');
    if (!onAxisEnd) return;
    const isStartEdge = edgeAxis === 'X_CONST' ? nt.x === edgeCoord : nt.y === edgeCoord;
    const hasTower = isStartEdge
      ? info.indexInSpan === 0 || info.spanLen === 1
      : info.indexInSpan === info.spanLen - 1 && info.spanLen > 1;
    if (!hasTower) return;
    const bY = tileBaseY(nt);
    const pierBot = nt.elevation > 0 ? bY - 0.12 : WATER_Y - 0.18;
    const pierTop = getBridgeDeckHeightWithInfo(mesh, tiles, nt.x, nt.y, 0.5, 0.5, info);
    if (atStart) blocks.push({ u0: 0, u1: 0.015, bot: pierBot, top: pierTop });
    else blocks.push({ u0: 0.985, u1: 1, bot: pierBot, top: pierTop });
  };

  const emitClippedWall = (
    blocks: WallBlock[],
    p0: [number, number],
    p1: [number, number],
    hiA: number,
    hiB: number,
    loA: number,
    loB: number,
    facing: [number, number],
    kind: 'cliff' | 'seawall' | 'pad' | 'edge' | 'bank',
    hiX: number,
    hiY: number,
    beach: BeachLip | null = null
  ): void => {
    if (blocks.length === 0) {
      emitWall(walls, p0, p1, hiA, hiB, loA, loB, facing, kind, hiX, hiY, null, beach, pal);
      return;
    }
    const cuts = [0, 1];
    const addCross = (a0: number, a1: number, b0: number, b1: number): void => {
      const d = (a1 - a0) - (b1 - b0);
      if (Math.abs(d) > 1e-6) {
        const u = (b0 - a0) / d;
        if (u > 0.001 && u < 0.999) cuts.push(u);
      }
    };
    addCross(hiA, hiB, loA, loB);
    for (const blk of blocks) {
      if (blk.u0 > 0.001 && blk.u0 < 0.999) cuts.push(blk.u0);
      if (blk.u1 > 0.001 && blk.u1 < 0.999) cuts.push(blk.u1);
      addCross(hiA, hiB, blk.bot - 0.002, blk.bot - 0.002);
      addCross(hiA, hiB, blk.top + 0.002, blk.top + 0.002);
      addCross(loA, loB, blk.bot - 0.002, blk.bot - 0.002);
      addCross(loA, loB, blk.top + 0.002, blk.top + 0.002);
    }
    cuts.sort((a, b) => a - b);

    for (let ci = 0; ci < cuts.length - 1; ci++) {
      const ua = cuts[ci];
      const ub = cuts[ci + 1];
      if (ub - ua < 0.002) continue;
      const um = (ua + ub) * 0.5;
      const active: Array<{ bot: number; top: number }> = [];
      for (const blk of blocks) {
        if (um >= blk.u0 && um <= blk.u1) {
          active.push({ bot: blk.bot, top: blk.top });
        }
      }
      const q0: [number, number] = [p0[0] + (p1[0] - p0[0]) * ua, p0[1] + (p1[1] - p0[1]) * ua];
      const q1: [number, number] = [p0[0] + (p1[0] - p0[0]) * ub, p0[1] + (p1[1] - p0[1]) * ub];
      const h0 = hiA + (hiB - hiA) * ua;
      const h1 = hiA + (hiB - hiA) * ub;
      const l0 = loA + (loB - loA) * ua;
      const l1 = loA + (loB - loA) * ub;

      if (active.length === 0) {
        if (h0 >= l0 - 1e-4 || h1 >= l1 - 1e-4) {
          emitWall(walls, q0, q1, Math.max(h0, l0), Math.max(h1, l1), l0, l1, facing, kind, hiX, hiY, null, beach, pal);
        }
        continue;
      }

      active.sort((a, b) => a.bot - b.bot);
      const merged: Array<{ bot: number; top: number }> = [active[0]];
      for (let ai = 1; ai < active.length; ai++) {
        const last = merged[merged.length - 1];
        if (active[ai].bot <= last.top + 0.004) {
          if (active[ai].top > last.top) last.top = active[ai].top;
        } else {
          merged.push({ bot: active[ai].bot, top: active[ai].top });
        }
      }

      let curLo0 = l0;
      let curLo1 = l1;
      for (const iv of merged) {
        const subHi0 = Math.min(h0, iv.bot - 0.002);
        const subHi1 = Math.min(h1, iv.bot - 0.002);
        if (subHi0 >= curLo0 - 1e-4 && subHi1 >= curLo1 - 1e-4 && Math.max(subHi0 - curLo0, subHi1 - curLo1) > 0.004) {
          emitWall(
            walls,
            q0,
            q1,
            Math.max(subHi0, curLo0),
            Math.max(subHi1, curLo1),
            curLo0,
            curLo1,
            facing,
            kind === 'seawall' ? 'pad' : kind,
            hiX,
            hiY,
            null,
            beach,
            pal
          );
        }
        curLo0 = Math.max(curLo0, iv.top + 0.002);
        curLo1 = Math.max(curLo1, iv.top + 0.002);
      }
      if (h0 >= curLo0 - 1e-4 && h1 >= curLo1 - 1e-4 && Math.max(h0 - curLo0, h1 - curLo1) > 0.004) {
        emitWall(walls, q0, q1, Math.max(h0, curLo0), Math.max(h1, curLo1), curLo0, curLo1, facing, kind, hiX, hiY, null, beach, pal);
      }
    }
  };

  // Cut-off corners of the shore staircase: ground at the waterline over the inner corner of each step, with the same
  // small lip down to the water as a beach (water/shoreLine.ts). The covered walls turn into
  // ground colour and their pebbles move out to the new edge.
  const coveredEdges = new Set<number>();
  for (const c of collectShoreChamfers(tiles, mesh, x0 - CHAMFER_MAX, y0 - CHAMFER_MAX, x1 + CHAMFER_MAX, y1 + CHAMFER_MAX)) {
    for (const k of chamferEdges(c)) coveredEdges.add(k);
    if (c.tx < x0 || c.tx >= x1 || c.ty < y0 || c.ty >= y1) continue;
    const corner: V3 = [c.vx, 0, c.vy];
    const rim: V3[] = [];
    for (let k = c.la; k > 0; k--) rim.push([c.vx + c.ax * k, 0, c.vy]);
    for (let k = 1; k <= c.lb; k++) rim.push([c.vx, 0, c.vy + c.by * k]);
    const up = c.ax * c.by > 0; // winding that faces up
    // one arm is a single tile: fan from its end, so every vertex on the other arm is shared with the land beside it
    const pivot = c.lb === 1 ? rim[rim.length - 1] : rim[0];
    const arm = c.lb === 1 ? [...rim.slice(0, -1), corner] : [corner, ...rim.slice(1)];
    for (let i = 0; i + 1 < arm.length; i++) {
      const p = arm[i], q = arm[i + 1];
      const cp = vertexColor(p[0], p[2]), cq = vertexColor(q[0], q[2]), cv = vertexColor(pivot[0], pivot[2]);
      if (up) pushTri(g, pivot, p, q, UP, cv, cp, cq);
      else pushTri(g, pivot, q, p, UP, cv, cq, cp);
    }
    // The land's edge has more vertices than this ground (terrace samples), so rasterising the two leaves sub-pixel
    // gaps that let the foam underneath show as a white hairline. A narrow strip just below the joint closes them.
    const jy = -SHORE_JOINT_DROP;
    const strip = (len: number, dx: number, dz: number, sx: number, sz: number): void => {
      for (let k = 0; k < len; k++) {
        const x0s = c.vx + dx * k, z0s = c.vy + dz * k, x1s = x0s + dx, z1s = z0s + dz;
        const c0 = vertexColor(x0s, z0s), c1 = vertexColor(x1s, z1s);
        const w = SHORE_JOINT_W, tip = k === len - 1 ? w * 0.4 : w; // narrower at the pointed end, still wider than the view can see under (~0.009)
        const l0: V3 = [x0s - sx * w, jy, z0s - sz * w], l1: V3 = [x1s - sx * w, jy, z1s - sz * w];
        const s0: V3 = [x0s + sx * w, jy, z0s + sz * w], s1: V3 = [x1s + sx * tip, jy, z1s + sz * tip];
        if (dz * sx - dx * sz > 0) {
          pushTri(g, l0, l1, s1, UP, c0, c1, c1);
          pushTri(g, l0, s1, s0, UP, c0, c1, c0);
        } else {
          pushTri(g, l0, s1, l1, UP, c0, c1, c1);
          pushTri(g, l0, s0, s1, UP, c0, c0, c1);
        }
      }
    };
    strip(c.la, c.ax, 0, 0, c.by);
    strip(c.lb, 0, c.by, c.ax, 0);
    const e0: [number, number] = [c.vx + c.ax * c.la, c.vy], e1: [number, number] = [c.vx, c.vy + c.by * c.lb];
    const len = Math.hypot(c.la, c.lb);
    const out: [number, number] = [(c.ax * c.lb) / len, (c.by * c.la) / len];
    const k0 = vertexColor(e0[0], e0[1]), k1 = vertexColor(e1[0], e1[1]);
    const colorAt = (x: number): RGB => mix(k0, k1, Math.abs(x - e0[0]) / c.la);
    emitWall(walls, e0, e1, 0, 0, WATER_Y - 0.12, WATER_Y - 0.12, out, 'bank', c.tx, c.ty, null, { batch: g, colorAt }, pal);
    if (
      tiles[c.ty]?.[c.tx - c.ax]?.terrain !== 'sand' &&
      tiles[c.ty - c.by]?.[c.tx]?.terrain !== 'sand' &&
      hash01(c.tx, c.ty, 64) < 0.5
    ) {
      emitRiprap(e0, e1, out, c.vx * 7, c.vy, false);
    }
  }

  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      const water = isWaterTile(t);
      const canal0 = t.structure === 'canal' && t.elevation === 0;
      const waterLike = water || canal0;
      const elevCanal = isElevCanalOrDrawbridge(t);
      const openSunken = t.structure === 'road' && Boolean(t.sunkenHighway) && !t.parkCapStyle;
      const skipGround = waterLike || t.structure === 'canal' || elevCanal || openSunken;
      const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, tx, ty);
      const baseY = tileBaseY(t);

      if (!skipGround) {
        const maxH = Math.max(h00, h10, h11, h01);
        const minH = Math.min(h00, h10, h11, h01);
        const steep = (maxH - minH) / ELEV_UNIT;
        const grassy = isGrassyGround(t);
        if (grassy) {
          // Terraced (natural) or linear (roads/zones) surface. Beaches go through the natural surface too:
          // its shore-field cap gives flat strands + crisp bluffs (raw corner heights made sawtooth wedges).
          const surf = naturalTileSurface(mesh, tiles, tx, ty, cliffs);
          const diag = surf.diag00_11;
          const sub = surf.sub;
          const sampleH = (i: number, j: number): number => surf.sample(i, j);
          const c00 = vertexColor(tx, ty), c10 = vertexColor(tx + 1, ty);
          const c11 = vertexColor(tx + 1, ty + 1), c01 = vertexColor(tx, ty + 1);
          const P = (i: number, j: number): V3 => [tx + i / sub, sampleH(i, j), ty + j / sub];
          const terraced = surf.sub > 1 || isNaturalTile(mesh, t);
          // (the gentle ramp behind a one-tile beach counts as sand: no grass slope-darkening facets on it)
          const sandy = t.terrain === 'sand' || beachRampCorners(tiles, tx, ty) !== 0;
          const emit = (a: V3, b: V3, c: V3, salt: number, quadN: V3 | null, farGroup: number): void => {
            const jit = 1 + (hash01(tx * 8 + Math.round((a[0] + b[0] + c[0]) * 4), ty * 8 + Math.round((a[2] + b[2] + c[2]) * 4), 23 + salt) - 0.5) * 0.04;
            colAtInto(_ca, c00, c10, c11, c01, a[0] - tx, a[2] - ty);
            colAtInto(_cb, c00, c10, c11, c01, b[0] - tx, b[2] - ty);
            colAtInto(_cc, c00, c10, c11, c01, c[0] - tx, c[2] - ty);
            triGround(g, a, b, c, _ca, _cb, _cc, jit, sandy, terraced, quadN, farGroup, pal);
          };
          const emitQuad = (t0: [V3, V3, V3], t1: [V3, V3, V3], poly: V3[] | null): void => {
            // One shared normal for steep quads (riser faces) so both halves shade identically
            const ok0 = faceNormalInto(t0[0], t0[1], t0[2], _qn0);
            const ok1 = faceNormalInto(t1[0], t1[1], t1[2], _qn1);
            let qn: V3 | null = null;
            if (ok0 && ok1 && Math.min(_qn0[1], _qn1[1]) < 0.93) {
              const sx = _qn0[0] + _qn1[0], sy = _qn0[1] + _qn1[1], sz = _qn0[2] + _qn1[2];
              const l = hypot3(sx, sy, sz);
              if (l > 1e-6) {
                _qn[0] = sx / l; _qn[1] = sy / l; _qn[2] = sz / l;
                qn = _qn;
              }
            }
            // Far grid only (`poly` set): riser strata per whole quad and FAR_STRATA_GROUP strata per band
            // (perf/farTerrainMerge.ts)
            if (poly && qn && farStrataQuad(g, poly[0], poly[1], poly[2], poly[3], qn, sandy, terraced, farGroup, pal.strata)) return;
            const fg = poly ? farGroup : 1;
            emit(t0[0], t0[1], t0[2], 0, qn, fg);
            emit(t1[0], t1[1], t1[2], 1, qn, fg);
          };
          if (surf.contour) {
            const turf = seasonGrass(mix(pal.forestFloor, pal.grassA, 0.25), season, 0, snowy, pal);
            const dry = seasonGrass(mix(pal.grassC, pal.dryGrass, 0.6), season, 0, snowy, pal);
            const ground = mix(mix(c00, c11, 0.5), mix(c10, c01, 0.5), 0.5);
            const edge = cliffEdgeColours(ground, turf, dry);
            const lip = sandy && t.terrain === 'sand' ? shade(mix(pal.sand, pal.sandWet, 0.5), 0.9) : edge.lip;
            const rim = edge.rim;
            const lod = Boolean(g.lodNear && g.lodFar && !g.sink);
            const tile: ContourTile = { g, tx, ty, surf, c00, c10, c11, c01, bands: cliffBands(pal, lip, sandy, false), rim, sandy, cellW: 1, far: false };
            try {
              if (lod) g.sink = g.lodNear;
              emitContourTerrace(tile, CONTOUR_NEAR);
              if (lod) {
                g.sink = g.lodFar;
                tile.bands = cliffBands(pal, lip, sandy, farGroup > 1);
                tile.far = true;
                emitContourTerrace(tile, CONTOUR_FAR);
              }
            } finally {
              if (lod) g.sink = null;
            }
          } else {
          // Flat plain tile on a LOD chunk: the tile's quad goes near-only and the far LOD draws it as part of a
          // chunk-wide merged rectangle instead (perf/farTerrainMerge.ts, emitted after the tile loop).
          const plainY = sampleH(0, 0);
          const farPlain = farMerge && sub === 1 && sampleH(1, 0) === plainY && sampleH(0, 1) === plainY && sampleH(1, 1) === plainY;
          if (farPlain) {
            const li = (ty - y0) * CW + (tx - x0);
            plainOk[li] = 1;
            plainH[li] = plainY;
            plainDiag[li] = diag ? 1 : 0;
            g.sink = g.lodNear;
          }
          try {
            // Full grid (plus a merged far-LOD grid on renderer chunks: perf/terrainLod.ts)
            emitTerraceGrid(g, sub, diag, P, (q00, q10, q11, q01, dg) => {
              const poly = g.sink !== null && g.sink === g.lodFar && farMerge ? [q00, q01, q11, q10] : null;
              if (dg) emitQuad([q00, q01, q11], [q00, q11, q10], poly);
              else emitQuad([q00, q01, q10], [q10, q01, q11], poly);
            });
          } finally {
            if (farPlain) g.sink = null;
          }
          }
        } else {
          const useDiag00_11 = Math.abs(h00 - h11) <= Math.abs(h10 - h01);
          const avg = (h00 + h10 + h11 + h01) / 4;
          // [review-fix] lava tiles: per-vertex heat ramp (cool crust at the shore, molten inside; no tile checkerboard),
          // drawn into the emissive batch so the lake glows at night (zero by day)
          const lavaTile = t.terrain === 'lava';
          const p00: V3 = [tx, h00, ty], p10: V3 = [tx + 1, h10, ty];
          const p11: V3 = [tx + 1, h11, ty + 1], p01: V3 = [tx, h01, ty + 1];
          if (lavaTile) {
            const k00 = lavaVertexHeat(tx, ty), k10 = lavaVertexHeat(tx + 1, ty), k11 = lavaVertexHeat(tx + 1, ty + 1), k01 = lavaVertexHeat(tx, ty + 1);
            const lg = ctx.batches.emissive ?? g;
            // [review-fix] the glow tag is per VERTEX too (lavaEmis of the vertex heat, all inside the 3.1..3.72 band): the night
            // shader derives the glow colour from the normalised vertex hue, so brightness comes from this tag alone and one
            // tag per tile drew a checkerboard of flat squares. The varying interpolates the tag across the tile.
            const flat = lg === g;
            const lava3 = (a: V3, b: V3, c: V3, ka: number, kb: number, kc: number): void => {
              if (!faceNormalInto(a, b, c, _fn)) return;
              const ca = lavaColor(ka), cb = lavaColor(kb), cc = lavaColor(kc);
              lg.pushVertex(a[0], a[1], a[2], _fn[0], _fn[1], _fn[2], ca[0], ca[1], ca[2], flat ? 0 : lavaEmis(ka));
              lg.pushVertex(b[0], b[1], b[2], _fn[0], _fn[1], _fn[2], cb[0], cb[1], cb[2], flat ? 0 : lavaEmis(kb));
              lg.pushVertex(c[0], c[1], c[2], _fn[0], _fn[1], _fn[2], cc[0], cc[1], cc[2], flat ? 0 : lavaEmis(kc));
            };
            if (Math.abs(h00 - h11) <= Math.abs(h10 - h01)) {
              lava3(p00, p01, p11, k00, k01, k11);
              lava3(p00, p11, p10, k00, k11, k10);
            } else {
              lava3(p00, p01, p10, k00, k01, k10);
              lava3(p10, p01, p11, k10, k01, k11);
            }
          } else {
          const col = groundColor(t, season, steep, avg, snowy, pal);
          // Split along the flatter diagonal for crisp facets
          const v = hash01(tx, ty, 21) * 0.03;
          const c1 = shade(col, 1.0 + v), c2 = shade(col, 0.985 + v);
          if (useDiag00_11) {
            g.tri(p00, p01, p11, c1);
            g.tri(p00, p11, p10, c2);
          } else {
            g.tri(p00, p01, p10, c1);
            g.tri(p10, p01, p11, c2);
          }
          }
        }
      }

      // Walls toward +X / +Z neighbour
      const isPad = mesh.isPad[ty * N + tx] === 1 || elevCanal;
      const edgeX = (nx: number, ny: number, side: 'E' | 'S'): void => {
        const n = tiles[ny]?.[nx];
        if (!n) return;
        const nWater = isWaterTile(n);
        const nWaterLike = nWater || (n.structure === 'canal' && n.elevation === 0);
        const nElevCanal = isElevCanalOrDrawbridge(n);
        const [n00, n10, , n01] = tileCornerHeights(mesh, tiles, nx, ny);
        const nBaseY = tileBaseY(n);
        let aA: number, aB: number, bA: number, bB: number;
        let p0: [number, number], p1: [number, number];
        if (side === 'E') {
          aA = waterLike ? WATER_Y : elevCanal ? baseY : h10;
          aB = waterLike ? WATER_Y : elevCanal ? baseY : h11;
          bA = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n00;
          bB = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n01;
          p0 = [tx + 1, ty]; p1 = [tx + 1, ty + 1];
        } else {
          aA = waterLike ? WATER_Y : elevCanal ? baseY : h01;
          aB = waterLike ? WATER_Y : elevCanal ? baseY : h11;
          bA = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n00;
          bB = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n10;
          p0 = [tx, ty + 1]; p1 = [tx + 1, ty + 1];
        }
        if (waterLike && nWaterLike) return;
        const d0 = aA - bA, d1 = aB - bB;
        if (Math.abs(d0) < 0.01 && Math.abs(d1) < 0.01) return;
        const meHigher = d0 + d1 > 0;
        const hiTile = meHigher ? t : n;
        const loWater = meHigher ? nWaterLike : waterLike;
        const hiPad = meHigher ? isPad : mesh.isPad[ny * N + nx] === 1 || nElevCanal;
        const hiA = meHigher ? aA : bA, hiB = meHigher ? aB : bB;
        let loA = meHigher ? bA : aA, loB = meHigher ? bB : aB;
        if (loWater) { loA = WATER_Y - 0.12; loB = WATER_Y - 0.12; }
        const facing: [number, number] =
          side === 'E' ? (meHigher ? [1, 0] : [-1, 0]) : meHigher ? [0, 1] : [0, -1];
        const drop = Math.max(hiA - loA, hiB - loB) / ELEV_UNIT;
        const sandSeawallWing = loWater && !hiPad && hiTile.terrain === 'sand' && Math.max(hiA, hiB) > ELEV_UNIT * 0.35;
        // under a cut-off corner: ground on both sides, so the wall takes the ground colour (rock showed as a hairline)
        const covered = coveredEdges.has(shoreEdgeKey(p0[0], p0[1], side === 'E'));
        const kind: 'cliff' | 'seawall' | 'pad' | 'bank' = covered
          ? 'bank'
          : loWater && (hiPad || sandSeawallWing)
            ? 'seawall'
            : hiPad && drop < 1.6
              ? 'pad'
              : loWater && !hiPad && hiTile.terrain === 'sand'
                ? 'bank'
                : 'cliff';

        const isCanalOrDrawbridge = (tile: Tile | undefined): boolean =>
          Boolean(tile && (tile.structure === 'canal' || isPrimaryDrawbridge(tile)));

        // Clip against M1 canal/drawbridge bank walls, tower piers & deck end-caps to prevent coplanar z-fighting
        const edgeBitT: 1 | 2 | 4 | 8 = side === 'E' ? 2 : 4;
        const edgeBitN: 1 | 2 | 4 | 8 = side === 'E' ? 8 : 1;
        const perp0Bit: 1 | 2 | 4 | 8 = side === 'E' ? 1 : 8;
        const perp1Bit: 1 | 2 | 4 | 8 = side === 'E' ? 4 : 2;
        const p0dx = side === 'E' ? 0 : -1;
        const p0dy = side === 'E' ? -1 : 0;
        const p1dx = side === 'E' ? 0 : 1;
        const p1dy = side === 'E' ? 1 : 0;
        const edgeAxis = side === 'E' ? 'X_CONST' : 'Z_CONST';
        const edgeCoord = side === 'E' ? nx : ny;

        const hasMasonry =
          isCanalOrDrawbridge(t) ||
          isCanalOrDrawbridge(n) ||
          isCanalOrDrawbridge(tiles[ty + p0dy]?.[tx + p0dx]) ||
          isCanalOrDrawbridge(tiles[ny + p0dy]?.[nx + p0dx]) ||
          isCanalOrDrawbridge(tiles[ty + p1dy]?.[tx + p1dx]) ||
          isCanalOrDrawbridge(tiles[ny + p1dy]?.[nx + p1dx]);

        if (loWater && (kind === 'seawall' || (kind === 'cliff' && hiTile.terrain !== 'sand' && hash01(hiTile.x, hiTile.y, 64) < 0.5))) {
          emitRiprap(p0, p1, facing, hiTile.x * 7 + side.length, hiTile.y, kind === 'seawall');
        } else if (!loWater && kind === 'cliff' && drop >= 0.9 && hash01(hiTile.x * 3 + side.length, hiTile.y, 310) < 0.16) {
          emitScree(p0, p1, facing, meHigher ? n : t, hiTile.x * 3 + side.length, hiTile.y);
        }
        if (kind === 'cliff' && !hiPad && hiTile.terrain !== 'sand' && drop >= 0.85 && hash01(hiTile.x * 5 + side.length, hiTile.y, 350) < (loWater ? 0.44 : 0.28)) {
          emitCliffOutcrop(p0, p1, hiA, hiB, loA, loB, facing, hiTile.x * 5 + side.length, hiTile.y, loWater);
        }
        // Sand bank: continue the beach's own colour down to the water (see BeachLip)
        let beach: BeachLip | null = null;
        if (kind === 'bank' && isGrassyGround(hiTile)) {
          const c0 = vertexColor(p0[0], p0[1]), c1 = vertexColor(p1[0], p1[1]);
          beach = { batch: g, colorAt: (x, z) => mix(c0, c1, side === 'E' ? z - p0[1] : x - p0[0]) };
        }

        if (!hasMasonry) {
          const lip = kind === 'cliff' && !hiPad && isGrassyGround(hiTile) && hiTile.terrain !== 'sand' ? seasonGrass(pal.fertile, season, 0, snowy, pal) : null;
          emitWall(walls, p0, p1, hiA, hiB, loA, loB, facing, kind, hiTile.x, hiTile.y, lip, beach, pal);
          return;
        }

        const blocks: WallBlock[] = [];
        addTileMasonry(blocks, t, edgeBitT, perp0Bit, perp1Bit);
        addTileMasonry(blocks, n, edgeBitN, perp0Bit, perp1Bit);
        addNeighborOverhang(blocks, tiles[ty + p0dy]?.[tx + p0dx], true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ny + p0dy]?.[nx + p0dx], true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ty + p1dy]?.[tx + p1dx], false, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ny + p1dy]?.[nx + p1dx], false, edgeAxis, edgeCoord);

        emitClippedWall(blocks, p0, p1, hiA, hiB, loA, loB, facing, kind, hiTile.x, hiTile.y, beach);
      };
      if (tx + 1 < N) edgeX(tx + 1, ty, 'E');
      if (ty + 1 < N) edgeX(tx, ty + 1, 'S');

      // Diorama edge skirts at map borders (clipped against canal/drawbridge bank walls & piers)
      const b00 = waterLike ? WATER_Y : elevCanal ? baseY : h00;
      const b10 = waterLike ? WATER_Y : elevCanal ? baseY : h10;
      const b11 = waterLike ? WATER_Y : elevCanal ? baseY : h11;
      const b01 = waterLike ? WATER_Y : elevCanal ? baseY : h01;
      const emitBorder = (
        p0: [number, number],
        p1: [number, number],
        hiA: number,
        hiB: number,
        facing: [number, number],
        eBit: 1 | 2 | 4 | 8,
        perp0Bit: 1 | 2 | 4 | 8,
        perp1Bit: 1 | 2 | 4 | 8,
        p0dx: number,
        p0dy: number,
        p1dx: number,
        p1dy: number,
        edgeAxis: 'X_CONST' | 'Z_CONST',
        edgeCoord: number
      ): void => {
        const nt0 = tiles[ty + p0dy]?.[tx + p0dx];
        const nt1 = tiles[ty + p1dy]?.[tx + p1dx];
        const selfActive = t.structure === 'canal' || isPrimaryDrawbridge(t);
        const n0Active = Boolean(nt0 && (nt0.structure === 'canal' || isPrimaryDrawbridge(nt0)));
        const n1Active = Boolean(nt1 && (nt1.structure === 'canal' || isPrimaryDrawbridge(nt1)));
        if (!selfActive && !n0Active && !n1Active) {
          emitWall(walls, p0, p1, hiA, hiB, EDGE_BOTTOM, EDGE_BOTTOM, facing, 'edge', tx, ty, null, null, pal);
          return;
        }
        const blocks: WallBlock[] = [];
        addTileMasonry(blocks, t, eBit, perp0Bit, perp1Bit);
        addNeighborOverhang(blocks, nt0, true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, nt1, false, edgeAxis, edgeCoord);
        emitClippedWall(blocks, p0, p1, hiA, hiB, EDGE_BOTTOM, EDGE_BOTTOM, facing, 'edge', tx, ty);
      };
      if (tx === 0) emitBorder([0, ty], [0, ty + 1], b00, b01, [-1, 0], 8, 1, 4, 0, -1, 0, 1, 'X_CONST', 0);
      if (ty === 0) emitBorder([tx, 0], [tx + 1, 0], b00, b10, [0, -1], 1, 8, 2, -1, 0, 1, 0, 'Z_CONST', 0);
      if (tx === N - 1) emitBorder([N, ty], [N, ty + 1], b10, b11, [1, 0], 2, 1, 4, 0, -1, 0, 1, 'X_CONST', N);
      if (ty === N - 1) emitBorder([tx, N], [tx + 1, N], b01, b11, [0, 1], 4, 8, 2, -1, 0, 1, 0, 'Z_CONST', N);
    }
  }

  // Far LOD: flat plain tiles merged across the chunk into rectangles (perf/farTerrainMerge.ts). Flat tiles have
  // an exactly upward normal and no slope shading, so a rectangle only interpolates the per-vertex ground colour.
  if (farMerge && g.lodFar) {
    const up: V3 = [0, 1, 0];
    const rects = mergePlainTiles(
      CW, CH,
      (i, j) => plainOk[j * CW + i] === 1,
      (i, j) => plainH[j * CW + i],
      (vi, vj) => vertexColor(x0 + vi, y0 + vj),
      (i, j) => plainDiag[j * CW + i] === 1
    );
    for (const [i0, j0, i1, j1, dg] of rects) {
      const y = plainH[j0 * CW + i0];
      const X0 = x0 + i0, Z0 = y0 + j0, X1 = x0 + i1, Z1 = y0 + j1;
      const q00: V3 = [X0, y, Z0], q10: V3 = [X1, y, Z0], q11: V3 = [X1, y, Z1], q01: V3 = [X0, y, Z1];
      const c00 = vertexColor(X0, Z0), c10 = vertexColor(X1, Z0), c11 = vertexColor(X1, Z1), c01 = vertexColor(X0, Z1);
      if (dg === 1) {
        pushTri(g.lodFar, q00, q01, q11, up, c00, c01, c11);
        pushTri(g.lodFar, q00, q11, q10, up, c00, c11, c10);
      } else {
        pushTri(g.lodFar, q00, q01, q10, up, c00, c01, c10);
        pushTri(g.lodFar, q10, q01, q11, up, c10, c01, c11);
      }
    }
  }

  // Rocky outcrops on open hillsides (T2). Same grove mask as vegetation3d, so stones sit in the meadows
  // between tree stands; steeper tiles get more. The largest stone of each outcrop stays in the far LOD.
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      if (t.terrain !== 'hill' && t.terrain !== 'mountain') continue;
      if (isWaterTile(t) || t.structure !== 'none' || t.zone !== 'none' || t.elevatedDeck || t.isTunnel || t.tunnelTube) continue;
      if (fbm2(tx * 0.09, ty * 0.09, 77) > 0.44) continue;
      const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, tx, ty);
      const steep = (Math.max(h00, h10, h11, h01) - Math.min(h00, h10, h11, h01)) / ELEV_UNIT;
      // With gfxCliffs, stones gather in boulder fields (bigger, several to a tile) instead of dusting every slope
      const field = cliffs && valueNoise2(tx * 0.14, ty * 0.14, 95) > 0.66;
      const p = cliffs
        ? (field ? 0.5 : t.terrain === 'mountain' ? 0.1 : 0.012) + (field ? Math.min(0.2, steep * 0.2) : 0)
        : (t.terrain === 'mountain' ? 0.35 : 0.16) + Math.min(0.35, steep * 0.3);
      if (hash01(tx, ty, 301) >= p) continue;
      const big = field ? 1.45 : 1;
      const n = 2 + Math.floor(hash01(tx, ty, 302) * 3);
      const ocx = tx + 0.3 + hash01(tx, ty, 303) * 0.4;
      const ocz = ty + 0.3 + hash01(tx, ty, 304) * 0.4;
      for (let i = 0; i < n; i++) {
        const a = hash01(tx, ty, 305 + i) * Math.PI * 2;
        const d = (i === 0 ? 0 : 0.07 + hash01(tx, ty, 315 + i) * 0.09) * big;
        const x = ocx + Math.cos(a) * d, z = ocz + Math.sin(a) * d;
        const r = (i === 0 ? 0.08 + hash01(tx, ty, 325 + i) * 0.05 : 0.035 + hash01(tx, ty, 325 + i) * 0.04) * big;
        // A stone on a riser would hang in the air or sink: keep to level ground
        const tilt = (dx: number, dz: number): number =>
          Math.abs(terrainSurfaceHeightAt(mesh, tiles, x + dx, z + dz) - terrainSurfaceHeightAt(mesh, tiles, x - dx, z - dz));
        if (cliffs && (tilt(0.1, 0.1) > 0.05 || tilt(0.1, -0.1) > 0.05)) continue;
        const col = [pal.boulderA, pal.boulderB, pal.boulderC][Math.floor(hash01(tx, ty, 335 + i) * 3)];
        const target = i === 0 ? walls : nearRocks;
        emitRock(target, x, terrainSurfaceHeightAt(mesh, tiles, x, z), z, r, r * (0.7 + hash01(tx, ty, 345 + i) * 0.4), col, tx * 31 + ty * 7 + i);
        FEATURE_STATS.boulders++;
      }
    }
  }

  // Sim-flagged edge falls whose crest tile lies in this chunk, and this chunk's share of the scenic streams
  const water = waterFeaturesFor(tiles, mesh, Math.floor(y0 / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x0 / CHUNK));
  const glass = ctx.batches.glass;
  const nearEmis = ctx.batches.emissive?.lodNear ?? ctx.batches.emissive;
  const mossCol = seasonGrass(pal.cliffLip, season, 0, snowy, pal);
  for (const fall of water.falls) {
    if (fall.x >= x0 && fall.x < x1 && fall.y >= y0 && fall.y < y1) emitWaterfall(walls, glass, nearRocks, nearEmis, tiles, mesh, fall, mossCol);
  }
  for (const st of water.streams) emitStreamPart(walls, glass, nearRocks, nearEmis, st, mossCol, x0, y0, x1, y1);

  // Geothermal steam vents & fumaroles on volcanic caldera terrain (zero cost on non-volcanic maps)
  if (ctx.state?.mapPreset === 'volcanic_caldera' && chunkHasLava(tiles, x0, y0, x1, y1, 5)) {
    for (let ty = y0; ty < y1; ty++) {
      for (let tx = x0; tx < x1; tx++) {
        if ((tx + ty) % 2 !== 0) continue; // checkerboard spacing prevents adjacent vent overlap
        const t = tiles[ty]?.[tx];
        if (!t || t.terrain === 'lava' || isWaterTile(t)) continue;
        if (t.structure !== 'none' || t.zone !== 'none' || t.elevatedDeck || t.isTunnel || t.tunnelTube) continue;
        if (!isNearLava(tiles, tx, ty, 4) || isNearLava(tiles, tx, ty, 0)) continue;
        if (hash01(tx, ty, 847) >= 0.24) continue;
        const vx = tx + 0.35 + hash01(tx, ty, 848) * 0.3;
        const vz = ty + 0.35 + hash01(tx, ty, 849) * 0.3;
        const vy = terrainSurfaceHeightAt(mesh, tiles, vx, vz);
        const flatPool = t.elevation === 1 && hash01(tx, ty, 850) < 0.42;
        emitGeothermalVent(walls, nearRocks, glass, nearEmis, vx, vy, vz, tx * 41 + ty * 19, flatPool);
      }
    }
  }
}
