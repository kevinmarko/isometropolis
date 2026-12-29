/**
 * Articulated 3D people, units, wildlife, and ambient sidewalk/plaza/park/quay pedestrians
 * for DynamicLayer3D. Zero per-frame heap allocations in update().
 */
import { MAP_SIZE, Season, StructureType, Tile, UnitAgent, UnitRole } from '../../types.ts';
import type { WorldState } from '../../sim/engine.ts';
import { isUnitGarrisoned } from '../../sim/units.ts';
import { paradeFloatLineId } from '../../sim/spectacles.ts';
import { pendingHitHp, stillDying } from '../../sim/war/hitHold.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import { isNightlifeVenue, nightlifeQueueSize } from '../../sim/nightlife.ts';
import { resolveBuildingPlacementRot, usesAutoAlignmentRot } from '../../sim/stationAlignment.ts';
import { isAbandonedLook } from '../../sim/vacancy.ts';
import { CHUNK, WATER_Y, groundHeightAt, hash01, isWaterTile, tileBaseY } from '../coords3d.ts';
import { isNaturalTile, terrainSurfaceHeightAt } from '../terrainField.ts';
import { getRoadDeckHeightAt, roadWidthSpec, surfaceRoadYAt } from '../roads/splines.ts';
import { frontRot } from '../buildings/kit.ts';
import { isRideOperating } from '../buildings/ridePaths.ts';
import { getLiveWeatherState } from '../materials3d.ts';
import { precipitationAt } from '../fx/weather3d.ts';
import { ArchetypeId, DynamicEmitter, POOL_CAPS } from './types.ts';
import {
  isDrawbridgeBlocked,
  isDrawbridgeLeafLifted,
  isDrawbridgeLeafTile,
  noteDrawbridgeVehicle,
  unitsWaitingAtBridge,
} from './drawbridgeState.ts';
import { clamp } from './paths.ts';
import { WalkTripManager } from './walkTrips.ts';
import {
  CivilianArch,
  LOOK_BACKPACK,
  LOOK_BAG,
  LOOK_CASUAL,
  LOOK_DOG,
  LOOK_HAT,
  LOOK_SEATED,
  LOOK_STROLLER,
  LOOK_UMBRELLA,
  RAIN_LOOK,
  SEAT_HIP_Y,
  WALK_LOOKS,
  packPersonTint,
} from './peopleLook.ts';
import { type StyleEra, unitStyleEra } from '../../render/styleEra.ts';

/** Sim roles drawn with the civilian "looks" figures (their tint is packed with skin/hair/look). */
const CIVILIAN_UNIT_ARCH: Partial<Record<UnitRole, CivilianArch>> = {
  villager: 'pedestrian',
  trader: 'commuter',
  builder: 'worker',
  scholar: 'scholar',
  priest: 'priest',
};

const UNIT_ARCH_MAP: Partial<Record<UnitRole, ArchetypeId>> = {
  villager: 'pedestrian',
  trader: 'commuter',
  builder: 'worker',
  scholar: 'scholar',
  priest: 'priest',
  soldier: 'soldier',
  sapper: 'sapper',
  archer: 'archer',
  ranger: 'ranger',
  mage: 'mage',
  cavalry: 'cavalry',
  paladin: 'paladin',
  avatar: 'avatar',
  wildlife: 'wildlife',
  hunter: 'hunter', // [feat-resource-deposits-fish-game] the Hunting Lodge's hunter: the tribal archer model in every style
  warship: 'warship',
  siege: 'siege',
  parade_float: 'parade_float',
  dragon: 'dragon',
  behemoth: 'behemoth',
  kraken: 'kraken',
};

/** Infantry roles that a raiding warband renders with the raider (barbarian) model. */
const RAIDER_INFANTRY = new Set<UnitRole>(['soldier', 'sapper', 'archer', 'ranger']);

type RoleKit = Partial<Record<UnitRole, ArchetypeId>>;
/** Age I (Dawn Tribes): war paint and flint, wolf pelts, painted bareback ponies, rams, outrigger canoes. */
/** Primal monsters for Ages I–II. */
const PRIMAL_MONSTERS: RoleKit = { dragon: 'wyrm', behemoth: 'earth_titan', kraken: 'leviathan' };
const TRIBAL_KIT: RoleKit = {
  soldier: 'tribesman',
  archer: 'hunter',
  cavalry: 'tribal_rider',
  siege: 'ram',
  warship: 'canoe',
  mage: 'shaman',
  ...PRIMAL_MONSTERS,
};
/** Age II (Classical Antiquity): hoplites, Scythian bowmen, chariots, ballistae, triremes. */
const CLASSICAL_KIT: RoleKit = {
  soldier: 'hoplite',
  archer: 'bowman',
  cavalry: 'chariot',
  siege: 'ballista',
  warship: 'trireme',
  mage: 'oracle',
  ...PRIMAL_MONSTERS,
};
/** Age IV (Modern Metropolis): near-future, after the game's Aegis Vanguard, Pulse Artillery and Aegis Cruiser. */
const MODERN_KIT: RoleKit = {
  soldier: 'vanguard',
  archer: 'marksman',
  cavalry: 'interceptor',
  siege: 'pulse_artillery',
  warship: 'aegis_cruiser',
  mage: 'technomancer',
  dragon: 'sky_drake',
  behemoth: 'iron_colossus',
  kraken: 'abyssal_kraken',
};
/** Age V (Astral Pantheon): marble, gold and violet crystal, after the game's Celestial Paladin, Solar Cannon and Star Dreadnought. */
const ASTRAL_KIT: RoleKit = {
  soldier: 'celestial',
  archer: 'starbow',
  cavalry: 'pegasus',
  siege: 'solar_cannon',
  warship: 'dreadnought',
  mage: 'astral_sage',
  dragon: 'star_wyrm',
  behemoth: 'crystal_titan',
  kraken: 'void_kraken',
};
/**
 * Per-era model swaps. Age III (Medieval Kingdom) uses the base models in UNIT_ARCH_MAP, as
 * does any role a kit leaves out (sapper, ranger, paladin, mage, monsters, civilians).
 */
const ERA_KIT: Record<StyleEra, RoleKit> = { 1: TRIBAL_KIT, 2: CLASSICAL_KIT, 3: {}, 4: MODERN_KIT, 5: ASTRAL_KIT };

/**
 * Archetype for a unit drawn in look `style`: raiding infantry first, then that look's kit, then the role's base
 * model (AD8, docs/features/military-units.md).
 */
export function resolveUnitArchForStyle(role: UnitRole, style: StyleEra | undefined, isRaider = false): ArchetypeId | undefined {
  if (isRaider && RAIDER_INFANTRY.has(role)) return 'raider';
  return (style ? ERA_KIT[style][role] : undefined) ?? UNIT_ARCH_MAP[role];
}

/** Archetype for a live unit. Its age picks a look (Age II armies mix classical and medieval kits, see styleEra.ts). */
export function resolveUnitArch(u: Pick<UnitAgent, 'role' | 'era' | 'isRaider'> & { id?: number }): ArchetypeId | undefined {
  return resolveUnitArchForStyle(u.role, u.era ? unitStyleEra(u.era, u.id ?? 0) : undefined, u.isRaider);
}

/** Casual wear: warm, saturated, mid-to-light values so tops pop against asphalt (ad7_people.md). */
const WARDROBE_PALETTE = [
  0xd9654b, // terracotta
  0xe3a83a, // mustard
  0x7fa36b, // sage
  0x2f8f8a, // teal
  0xf08a6c, // coral
  0xeadfc8, // cream
  0x6fa8d6, // sky
  0x9a5a86, // plum
  0xc0612e, // rust
  0x3f7a4a, // forest
  0xe48aa0, // rose
  0x5d7fb8, // cornflower
  0xf2f0ea, // white tee
  0xa48fd1, // lavender
  0xd8452f, // tomato
  0x8b8f3c, // olive
];

/** Office wear: smarter, but not all dark (camel and cream trench coats, burgundy, grey). */
const COMMUTER_PALETTE = [
  0x2c3e50, // navy suit
  0x45494f, // charcoal
  0xb58a5a, // camel coat
  0x7a2e3a, // burgundy
  0x8d929b, // light grey
  0xd8ccb2, // cream trench
  0x3d5a73, // slate
  0x5b4636, // espresso
  0x2f5d50, // bottle green
];

const WORKER_PALETTE = [
  0xf06a14, // safety orange
  0xf2a30f, // amber vest
  0x2f6fd6, // utility blue
  0xc9d62a, // hi-vis lime
];

const SCHOLAR_PALETTE = [0x1d4ed8, 0x7a1f2b, 0x1f5131, 0x2b2b33, 0x5b2d7a];

/** Model scale of civilian archetypes (models.ts ARCHETYPE_SCALE); seated people sink by SEAT_HIP_Y × this. */
const PEOPLE_SCALE = 1.18;
const CHILD_SCALE = 0.64;
/** Pavement walking cadence (rad/s of the swing sine) at REF_SPEED; scaled with speed so feet don't skate. */
const BASE_CADENCE = 3.2;
const REF_SPEED = 0.11;
/**
 * The renderer's cullR is the view half-diagonal plus a CHUNK × 1.5 shadow-caster margin (renderer3d.ts).
 * Ambient people need almost none of that margin (tiny shadows, harmless pop-in at the edge), so they
 * use `cullR - PEOPLE_MARGIN_TRIM`. At close zoom that is roughly a third of the area → a third of the cost.
 */
const PEOPLE_MARGIN_TRIM = CHUNK * 1.5 - 2;
/** Ambient people beyond this view radius are thinned (zoomed out, people are a few pixels tall). */
const THIN_R1 = 20;
const THIN_R2 = 40;
/**
 * Max ambient people emitted per frame (before: ~170 people were drawn at every zoom). The budget is a
 * continuous function of the view radius (no steps while zooming) and is enforced exactly by a keep-hash
 * cutoff in `update`, so panning only fades individual walkers in and out.
 */
const AMBIENT_BUDGET = 160;
/** Mid zoom (viewR > THIN_R1): people are ~5 px tall. */
const AMBIENT_BUDGET_MID = 120;
/** Zoomed far out (viewR > THIN_R2) people are ~2 px specks: a sprinkle is enough. */
const AMBIENT_BUDGET_FAR = 80;
/** Blend widths of the budget / sparse-view thinning between the zoom bands. */
const THIN_BLEND_1 = 6;
const THIN_BLEND_2 = 10;
/**
 * Seated people sit on benches / picnic tables / quay edges that are `detail()` props (near LOD only).
 * Full strength up to this view radius, none from THIN_R1 on (camera zoom does not reach the people
 * layer, so the view radius stands in for the building LOD switch).
 */
const SITTER_FULL_R = 14;
const KEEP_BINS = 1024;
/** Pace (tiles/s) at which a person drawn away from the sim position at a drawbridge walks back to it. */
const BRIDGE_CATCH_UP = 1.2;

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

export interface PedestrianCadence {
  streetKeep: number;
  parkKeep: number;
  beachKeep: number;
  beachAllowed: boolean;
  waterParkAllowed: boolean;
  speedMult: number;
}

/** Weather- and time-of-day pedestrian & beach/water-park attendance rules (no winter/midnight beachgoers). */
export function pedestrianCadenceFactor(
  season: Season,
  nightFactor: number,
  rain: number,
  snow: number,
  activeDisaster?: WorldState['activeDisaster'],
  evacuationActive?: boolean
): PedestrianCadence {
  const nf = clamp(Number.isFinite(nightFactor) ? nightFactor : 0, 0, 1);
  const rn = clamp(Number.isFinite(rain) ? rain : 0, 0, 1);
  const sn = clamp(Number.isFinite(snow) ? snow : 0, 0, 1);
  const kind = activeDisaster?.kind;
  const stage = activeDisaster?.stage;
  const severeStorm = (kind === 'blizzard' || kind === 'hurricane') && (stage === 'impact' || stage === 'warning');
  const quakeImpact = kind === 'earthquake' && stage === 'impact';

  if (evacuationActive) {
    return {
      streetKeep: clamp(0.88 * (1 - nf * 0.2), 0.55, 1.0),
      parkKeep: 0.05,
      beachKeep: 0,
      beachAllowed: false,
      waterParkAllowed: false,
      speedMult: 1.55,
    };
  }

  const beachAllowed = season !== 'Winter' && nf <= 0.55 && rn <= 0.35 && sn <= 0.15 && !severeStorm && !quakeImpact;
  const waterParkAllowed = season !== 'Winter' && nf <= 0.65 && rn <= 0.45 && sn <= 0.15 && !severeStorm && !quakeImpact;

  let streetKeep = 1.0 * (1 - rn * 0.45) * (1 - sn * 0.55) * (1 - nf * 0.42);
  let parkKeep = 1.0 * (1 - rn * 0.72) * (1 - sn * 0.65) * (1 - nf * 0.65);
  let beachKeep = beachAllowed ? 1.0 * (1 - rn * 0.55) * (1 - nf * 0.35) : 0;
  let speedMult = 1.0;

  if (kind === 'blizzard' || kind === 'hurricane') {
    const impactMul = stage === 'impact' ? 0.18 : 0.45;
    streetKeep *= impactMul;
    parkKeep *= stage === 'impact' ? 0.1 : 0.32;
    speedMult = stage === 'impact' ? 0.74 : 0.86;
  } else if (quakeImpact) {
    streetKeep *= 0.35;
    parkKeep *= 0.25;
    beachKeep = 0;
    speedMult = 1.25;
  } else if (kind === 'heatwave' && nf < 0.35) {
    streetKeep *= 0.78;
    parkKeep *= 0.68;
    if (beachAllowed) beachKeep = Math.min(1.15, Math.max(beachKeep, 1.0) * 1.15);
    speedMult = 0.88;
  } else if (rn > 0.25) {
    speedMult = 1.18;
  } else if (sn > 0.2) {
    speedMult = 0.82;
  }

  return {
    streetKeep: clamp(streetKeep, 0.12, 1.0),
    parkKeep: clamp(parkKeep, 0.06, 1.0),
    beachKeep: beachAllowed ? clamp(beachKeep, 0.25, 1.15) : 0,
    beachAllowed,
    waterParkAllowed,
    speedMult,
  };
}

/** Continuous ambient-people budget for a given people view radius. */
export function ambientBudgetFor(viewR: number): number {
  if (viewR <= THIN_R1) return AMBIENT_BUDGET;
  if (viewR < THIN_R1 + THIN_BLEND_1) return AMBIENT_BUDGET + (AMBIENT_BUDGET_MID - AMBIENT_BUDGET) * smoothstep01((viewR - THIN_R1) / THIN_BLEND_1);
  if (viewR <= THIN_R2) return AMBIENT_BUDGET_MID;
  if (viewR < THIN_R2 + THIN_BLEND_2) return AMBIENT_BUDGET_MID + (AMBIENT_BUDGET_FAR - AMBIENT_BUDGET_MID) * smoothstep01((viewR - THIN_R2) / THIN_BLEND_2);
  return AMBIENT_BUDGET_FAR;
}

/** Pre-used pool slots are rounded up to this step; the manager holds the value (hysteresis) against wobble. */
export const RESERVE_STEP = 16;
/**
 * Share of ambient / walk-trip walkers that emit into the shared 'pedestrian' pool; the rest are commuters
 * (separate 'commuter' pool, ~30-40% of the mix in the generators), workers and scholars. Slightly above the
 * typical share so the pool is not overrun in park-heavy views, but without over-thinning.
 */
export const PEDESTRIAN_POOL_SHARE = 0.7;

/**
 * Next held reserve for this frame's pre-used slot count: rounded up to `RESERVE_STEP`, follows a rise at once and
 * a drop only once it is more than two steps below, so a crowd wobbling by a walker never toggles the thinning.
 */
export function holdPedestrianReserve(held: number, reserved: number): number {
  const q = Math.ceil(Math.max(0, reserved) / RESERVE_STEP) * RESERVE_STEP;
  return q > held || q < held - 2 * RESERVE_STEP ? q : held;
}

/**
 * Splits the shared 'pedestrian' instance pool between the walk-trip and ambient walkers. `reserved` is what
 * event crowds, parade marchers, suspects and unit people already took (callers pass a held, step-rounded
 * value). With spare room both budgets come back unchanged; otherwise both shrink by the same factor (the
 * keep-hash cutoffs then drop the same people every frame).
 */
export function splitPedestrianPool(
  cap: number, reserved: number, ambient: number, trips: number, share = PEDESTRIAN_POOL_SHARE
): { ambient: number; trips: number } {
  const wanted = (ambient + trips) * share;
  const avail = Math.max(0, cap - Math.max(0, reserved));
  if (wanted <= avail) return { ambient, trips };
  const f = avail / wanted;
  return { ambient: Math.floor(ambient * f), trips: Math.floor(trips * f) };
}

/** Fraction of in-view walkers kept in sparse views when zoomed out (replaces the old 1/2, 1/3 strides). */
function zoomKeepFor(viewR: number): number {
  if (viewR <= THIN_R1) return 1;
  if (viewR < THIN_R1 + THIN_BLEND_1) return 1 - 0.5 * smoothstep01((viewR - THIN_R1) / THIN_BLEND_1);
  if (viewR <= THIN_R2) return 0.5;
  if (viewR < THIN_R2 + THIN_BLEND_2) return 0.5 - (0.5 - 1 / 3) * smoothstep01((viewR - THIN_R2) / THIN_BLEND_2);
  return 1 / 3;
}

/** Stable hash into [0,1). */
function keepHash(v: number): number {
  const x = Math.sin(v * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

interface PersonTrack {
  hx: number;
  hz: number;
  lastX: number;
  lastZ: number;
  moving: boolean;
  lastSeenStamp: number;
  /** Where the figure is drawn: the sim position, except around a raised drawbridge leaf. */
  drawX: number;
  drawZ: number;
  /** Drawn away from the sim position (waiting at a leaf, or catching back up). */
  offSim: boolean;
}

/**
 * sidewalk / plaza_line: ping-pong along a segment. park_orbit / promenade_loop / play: circle.
 * park_loop: square perimeter path. idle: standing (chatting, window shopping, waiting).
 * seated: benches, picnic tables, quay edges (absolute seat height).
 */
type AmbientKind = 'sidewalk' | 'plaza_line' | 'park_orbit' | 'promenade_loop' | 'park_loop' | 'play' | 'idle' | 'seated';

interface AmbientWalker {
  kind: AmbientKind;
  archetype: ArchetypeId;
  /** Coat colour; skin/hair/look are packed into the tint every frame (peopleLook.ts). */
  coatHex: number;
  skin: number;
  hair: number;
  look: number;
  /** Look worn in the rain (umbrella), or -1 to keep `look`. */
  rainLook: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  radius: number;
  yOffset: number;
  speed: number;
  phase: number;
  isRoadSurface: boolean;
  /** World-space offset from the path (companions walk beside the leader). */
  offX: number;
  offZ: number;
  /** Path phase lag (fraction of a ping-pong leg / loop) behind the group leader. */
  lag: number;
  scale: number;
  /** Swing angular frequency (rad/s); 0 = static. */
  cadence: number;
  /** Facing for idle / seated people. */
  dirX: number;
  dirZ: number;
  /** Absolute instance origin height for seated people (NaN = sample the ground). */
  fixedY: number;
  /** Stable keep-hash in [0,1): the lowest values stay when the crowd is thinned (companions share their leader's). */
  keep: number;
  /** After-dark crowd (queues outside clubs and casinos): shown only at night, more of them the later it gets. */
  nightOnly: boolean;
  /** Semantic area for weather/seasonal attendance filtering. */
  area?: 'beach' | 'water_park' | 'park' | 'street';
}

/** Daytime ambient crowd cap; the after-dark venue queues are added on top of it so thinning never drops them. */
const DAY_AMBIENT_CAP = 960;
const MAX_QUEUE_WALKERS = 280;
const MAX_AMBIENT_WALKERS = DAY_AMBIENT_CAP + MAX_QUEUE_WALKERS;
const AMBIENT_REBUILD_MIN_SEC = 2.5;

function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || !hex.startsWith('#')) return fallback;
  const n = Number.parseInt(hex.slice(1), 16);
  return Number.isFinite(n) ? n : fallback;
}

function isSidewalkRoad(t: Tile | undefined): boolean {
  if (!t || t.structure !== 'road') return false;
  if (t.isTunnel || t.tunnelTube || t.elevatedDeck) return false;
  if (t.hasRailCrossing) return false; // walkers never stroll across the tracks
  const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
  return spec.hasSidewalk;
}

function hasNearStructure(tiles: Tile[][], tx: number, ty: number, r: number, match: (st: string) => boolean): boolean {
  for (let dy = -r; dy <= r; dy++) {
    const row = tiles[ty + dy];
    if (!row) continue;
    for (let dx = -r; dx <= r; dx++) {
      const nt = row[tx + dx];
      if (nt && match(nt.structure)) return true;
    }
  }
  return false;
}

function isShopfront(t: Tile | undefined): boolean {
  return !!t && (t.zone === 'commercial' || t.zone === 'mixed') && t.structure !== 'none' && t.structure !== 'road' && t.buildProgress >= 100;
}

const NEIGH4: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** Cultural landmarks, tourist hubs, hotels, and gateways that draw sightseeing pedestrians & plaza strollers. */
const SIGHTSEEING_STRUCTURES = new Set<StructureType>([
  'museum',
  'art_museum',
  'natural_history_museum',
  'opera_house',
  'cathedral',
  'botanical_dome',
  'observation_tower',
  'stadium',
  'arena',
  'cruise_terminal',
  'regional_airport',
  'international_airport',
  'tour_bus_depot',
  'grand_hotel',
]);

/** Random-person factory: archetype, coat, skin, hair and a dry/rain look, all from a hash stream. */
type Rand = (salt: number) => number;
interface PersonSpec {
  archetype: ArchetypeId;
  coatHex: number;
  skin: number;
  hair: number;
  look: number;
  rainLook: number;
}

function pickFrom<T>(arr: readonly T[], r: number): T {
  return arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];
}

function makePerson(arch: CivilianArch, R: Rand, look?: number): PersonSpec {
  const palette =
    arch === 'commuter' ? COMMUTER_PALETTE : arch === 'worker' ? WORKER_PALETTE : arch === 'scholar' ? SCHOLAR_PALETTE : WARDROBE_PALETTE;
  const h = R(3);
  return {
    archetype: arch,
    coatHex: pickFrom(palette, R(1)),
    skin: Math.floor(R(2) * 8) & 7,
    hair: h < 0.1 ? 7 : Math.floor(((h - 0.1) / 0.9) * 7) & 7,
    look: look ?? pickFrom(WALK_LOOKS[arch], R(4)),
    rainLook: RAIN_LOOK[arch],
  };
}

/**
 * Dog walker / stroller pusher. These looks live in the commuter mesh (fewer instances carry their
 * hidden triangles), so dress them from the casual wardrobe; hands are busy, so no umbrella in the rain.
 */
function makeHandsBusy(R: Rand, look: typeof LOOK_DOG | typeof LOOK_STROLLER): PersonSpec {
  const spec = makePerson('commuter', R, look);
  spec.coatHex = pickFrom(WARDROBE_PALETTE, R(1));
  spec.rainLook = -1;
  return spec;
}

function walkerFrom(spec: PersonSpec, kind: AmbientKind, init: Partial<AmbientWalker>): AmbientWalker {
  return {
    kind,
    archetype: spec.archetype,
    coatHex: spec.coatHex,
    skin: spec.skin,
    hair: spec.hair,
    look: spec.look,
    rainLook: spec.rainLook,
    ax: 0,
    az: 0,
    bx: 0,
    bz: 0,
    radius: 0,
    yOffset: 0,
    speed: 0,
    phase: 0,
    isRoadSurface: false,
    offX: 0,
    offZ: 0,
    lag: 0,
    scale: 1,
    cadence: 0,
    dirX: 0,
    dirZ: 1,
    fixedY: Number.NaN,
    keep: 0,
    nightOnly: false,
    ...init,
  };
}

function cadenceFor(speed: number, scale: number): number {
  const k = clamp(speed / REF_SPEED, 0.8, 1.45);
  return BASE_CADENCE * k * (scale < 0.9 ? 1.3 : 1);
}

/** Debug: `window.__peopleRain = true|false` forces umbrellas on/off (undefined = follow sim weather). */
function rainOverride(): boolean | undefined {
  const g = globalThis as { __peopleRain?: boolean };
  return typeof g.__peopleRain === 'boolean' ? g.__peopleRain : undefined;
}

/** How high above the ground a dragon flies (before its bob). */
export const DRAGON_FLY_H = 0.95;

/** Scratch result for sampleUnitGroundY (keeps update() allocation-free). */
const groundScratch = { y: 0, skip: false };
function groundResult(y: number, skip: boolean): { y: number; skip: boolean } {
  groundScratch.y = y;
  groundScratch.skip = skip;
  return groundScratch;
}

/**
 * The height a person or land unit (or a warship, or a dragon) is drawn at, standing at (px, pz); `skip` when it is
 * not drawn there at all. The same object is returned every time. The follow camera aims with it too.
 */
export function sampleUnitGroundY(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  u: UnitAgent,
  px: number,
  pz: number,
  timeSec: number
): { y: number; skip: boolean } {
  const tx = clamp(Math.floor(px), 0, MAP_SIZE - 1);
  const ty = clamp(Math.floor(pz), 0, MAP_SIZE - 1);
  const tile = tiles[ty]?.[tx];

  if (u.role === 'warship' || u.role === 'kraken') {
    if (!tile || !isWaterTile(tile)) return groundResult(WATER_Y, true);
    if (tile.structure !== 'none' && !isDrawbridgeBlocked(tile, tx, ty)) {
      return groundResult(WATER_Y, true);
    }
    return groundResult(WATER_Y + Math.sin(timeSec * 2.1 + u.id * 1.1 + u.animPhase) * 0.006, false);
  }

  if (u.role === 'dragon') {
    const base = terrainSurfaceHeightAt(mesh, tiles, px, pz);
    return groundResult(base + DRAGON_FLY_H + Math.sin(timeSec * 3.5 + u.id) * 0.12, false);
  }

  if (tile) {
    if ((tile.isTunnel || tile.tunnelTube) && !tile.tunnelTube?.isPortal) {
      return groundResult(groundHeightAt(mesh, tiles, px, pz), true);
    }
  }

  if (isUnitGarrisoned(tiles, u) && tile) {
    const battlementH =
      tile.structure === 'citadel'
        ? 0.45
        : tile.structure === 'watchtower'
          ? 0.42
          : tile.structure === 'sea_fort'
            ? 0.36
            : 0.28;
    return groundResult(groundHeightAt(mesh, tiles, px, pz) + battlementH, false);
  }

  if (isNaturalTile(mesh, tile)) {
    return groundResult(terrainSurfaceHeightAt(mesh, tiles, px, pz), false);
  }

  if (tile) {
    const st = tile.structure;
    if (st === 'pedestrian_street' || st === 'roundabout' || st === 'toll_booth') {
      return groundResult(surfaceRoadYAt(mesh, tiles, px, pz), false);
    }
    if (st === 'bridge' || st === 'drawbridge') {
      // On the deck, not on the water under it
      return groundResult(getRoadDeckHeightAt(mesh, tiles, px, pz, 'bridge'), false);
    }
    if (st === 'road') {
      const spec = roadWidthSpec(tile.roadStyle ?? 'cobble', tile.level);
      const fx = px - tx;
      const fz = pz - ty;
      const onSidewalk = spec.hasSidewalk && Math.max(Math.abs(fx - 0.5), Math.abs(fz - 0.5)) > spec.kRoad;
      return groundResult(surfaceRoadYAt(mesh, tiles, px, pz) + (onSidewalk ? spec.sidewalkH : 0), false);
    }
    if (st === 'park') {
      const fx = px - tx;
      const fz = pz - ty;
      const onPlaza = Math.abs(fx - 0.5) < 0.19 || Math.abs(fz - 0.5) < 0.19;
      return groundResult(groundHeightAt(mesh, tiles, px, pz) + (onPlaza ? 0.012 : 0.002), false);
    }
    if (st === 'quay' || st === 'dock' || st === 'ferry_terminal') {
      return groundResult(groundHeightAt(mesh, tiles, px, pz) + 0.022, false);
    }
    if (st === 'grand_central' || st === 'train_station') {
      return groundResult(groundHeightAt(mesh, tiles, px, pz) + 0.015, false);
    }
  }

  return groundResult(groundHeightAt(mesh, tiles, px, pz), false);
}

export class PedestrianManager {
  private readonly tracks = new Map<number, PersonTrack>();
  private readonly ambient: AmbientWalker[] = [];
  /** Walkers following the simulation's real walk trips (state.odFlowIndex). */
  public readonly walkTrips = new WalkTripManager((arch, R) => makePerson(arch, R));
  private lastStateRef: WorldState | null = null;
  private lastTilesRef: unknown = null;
  private lastDirtyVersion = -1;
  private lastAmbientRebuildSec = -Infinity;
  private frameStamp = 0;
  private walkClock = -1;
  // Per-frame scratch for the ambient budget pass (positions of every walker, keep-hash histogram)
  private readonly _ax = new Float32Array(MAX_AMBIENT_WALKERS);
  private readonly _az = new Float32Array(MAX_AMBIENT_WALKERS);
  private readonly _adx = new Float32Array(MAX_AMBIENT_WALKERS);
  private readonly _adz = new Float32Array(MAX_AMBIENT_WALKERS);
  private readonly _aok = new Uint8Array(MAX_AMBIENT_WALKERS);
  private readonly _bins = new Uint16Array(KEEP_BINS);
  /** Eligible walkers inside the view last frame, before thinning (for tests / debugging). */
  public lastAmbientInView = 0;
  private reserveHeld = 0;
  /** Seated people emitted last frame (for tests / debugging). */
  public lastAmbientSeated = 0;

  public invalidate(): void {
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
    this.lastAmbientRebuildSec = -Infinity;
    this.walkTrips.invalidate();
  }

  public dispose(): void {
    this.tracks.clear();
    this.ambient.length = 0;
    this.walkTrips.dispose();
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
  }

  private rebuildAmbientIfNeeded(state: WorldState, timeSec: number, deferRebuild = false): void {
    const sameWorld = this.lastStateRef === state && this.lastTilesRef === state.tiles;
    if (deferRebuild && sameWorld && this.lastDirtyVersion >= 0) {
      return;
    }
    if (sameWorld && this.lastDirtyVersion === state.renderDirtyVersion) {
      return;
    }
    // The full-map ambient scan costs ~10-15 ms on a 288² map and renderDirtyVersion bumps on every sim
    // tick, so rebuilding on each bump hitches a frame per tick. Same world → refresh at most every 2.5 s.
    if (sameWorld && timeSec - this.lastAmbientRebuildSec >= 0 && timeSec - this.lastAmbientRebuildSec < AMBIENT_REBUILD_MIN_SEC) {
      return;
    }
    this.lastAmbientRebuildSec = timeSec;
    this.lastStateRef = state;
    this.lastTilesRef = state.tiles;
    this.lastDirtyVersion = state.renderDirtyVersion;
    this.ambient.length = 0;

    const tiles = state.tiles;
    const candidates: AmbientWalker[] = [];
    const queue: AmbientWalker[] = [];

    // 1. Horizontal & vertical paved sidewalk runs (with companions walking beside the leader)
    const usedH = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const usedV = new Uint8Array(MAP_SIZE * MAP_SIZE);

    const pickSidewalkArch = (tx: number, ty: number, salt: number): CivilianArch => {
      const h = hash01(tx, ty, salt);
      if (h < 0.12 && hasNearStructure(tiles, tx, ty, 3, (s) => s === 'school' || s === 'high_school' || s === 'university' || s === 'academy' || s === 'library' || s === 'campus_dorm' || s === 'science_hall' || s === 'campus_quad' || s === 'student_union' || s === 'lecture_hall' || s === 'campus_chapel')) {
        return 'scholar';
      }
      if (h < 0.14 && hasNearStructure(tiles, tx, ty, 3, (s) => s === 'factory' || s === 'warehouse' || s === 'cargo_seaport' || s === 'workshop')) {
        return 'worker';
      }
      return h < 0.4 ? 'commuter' : 'pedestrian';
    };

    /**
     * Pushes a sidewalk leader and maybe a companion (and a child) on the building side of the path.
     * `outX/outZ` is the unit direction away from the road; `room` is how far they may step that way.
     */
    const pushSidewalkGroup = (
      tx: number,
      ty: number,
      salt: number,
      seg: { ax: number; az: number; bx: number; bz: number; yOffset: number },
      outX: number,
      outZ: number,
      room: number
    ): void => {
      const R: Rand = (s) => hash01(tx, ty, salt * 31 + s);
      const arch = pickSidewalkArch(tx, ty, salt);
      let spec = makePerson(arch, R);
      if (arch === 'pedestrian' && R(9) < 0.07) spec = makeHandsBusy(R, LOOK_STROLLER);
      const speed = 0.085 + R(10) * 0.045;
      const phase = R(11);
      const base = { ...seg, speed, phase, isRoadSurface: true };
      candidates.push(walkerFrom(spec, 'sidewalk', { ...base, cadence: cadenceFor(speed, 1) }));
      // Figures are ~0.055 wide arms included (0.0234 × 2 × PEOPLE_SCALE): side-by-side needs that much room
      if (room < 0.05 || spec.look === LOOK_STROLLER || R(12) > 0.38) return;
      const off = Math.min(0.056, room);
      const mate: CivilianArch = arch === 'commuter' ? (R(13) < 0.7 ? 'commuter' : 'pedestrian') : arch === 'pedestrian' ? (R(13) < 0.75 ? 'pedestrian' : 'commuter') : arch;
      candidates.push(
        walkerFrom(makePerson(mate, (s) => R(40 + s)), 'sidewalk', {
          ...base,
          offX: outX * off,
          offZ: outZ * off,
          lag: 0.006,
          cadence: cadenceFor(speed, 1) * 1.04,
        })
      );
      if (arch === 'pedestrian' && R(14) < 0.3) {
        // A child trotting a little ahead, between the two adults
        candidates.push(
          walkerFrom(makePerson('pedestrian', (s) => R(80 + s), pickFrom([LOOK_CASUAL, LOOK_HAT, LOOK_BACKPACK], R(15))), 'sidewalk', {
            ...base,
            offX: outX * off * 0.5,
            offZ: outZ * off * 0.5,
            lag: -0.055,
            scale: CHILD_SCALE,
            cadence: cadenceFor(speed, CHILD_SCALE),
          })
        );
      }
    };

    for (let y = 0; y < MAP_SIZE; y++) {
      let x = 0;
      while (x < MAP_SIZE) {
        const t = tiles[y][x];
        if (isSidewalkRoad(t) && !usedH[y * MAP_SIZE + x]) {
          const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
          let ex = x;
          while (ex < MAP_SIZE) {
            const ct = tiles[y][ex];
            if (!isSidewalkRoad(ct) || usedH[y * MAP_SIZE + ex]) break;
            const cSpec = roadWidthSpec(ct.roadStyle ?? 'cobble', ct.level);
            if (
              Math.abs(cSpec.kRoad - spec.kRoad) > 1e-4 ||
              Math.abs(cSpec.sidewalkH - spec.sidewalkH) > 1e-4
            ) {
              break;
            }
            usedH[y * MAP_SIZE + ex] = 1;
            ex++;
          }
          const len = ex - x;
          if (len >= 2) {
            const lat = spec.kRoad + (0.5 - spec.kRoad) * 0.34;
            const room = 0.5 - lat - 0.022;
            const count = Math.min(12, Math.max(1, Math.round(len * 1.0)));
            for (let k = 0; k < count; k++) {
              const side = k % 2 === 0 ? 1 : -1;
              const zPos = y + 0.5 + side * lat;
              const sampleX = x + Math.min(len - 1, Math.floor(((k + 0.5) / count) * len));
              pushSidewalkGroup(sampleX, y, 17 + k, { ax: x + 0.15, az: zPos, bx: ex - 0.15, bz: zPos, yOffset: spec.sidewalkH }, 0, side, room);
            }
          }
          x = ex;
        } else {
          x++;
        }
      }
    }

    for (let x = 0; x < MAP_SIZE; x++) {
      let y = 0;
      while (y < MAP_SIZE) {
        const t = tiles[y][x];
        if (isSidewalkRoad(t) && !usedV[y * MAP_SIZE + x]) {
          const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
          let ey = y;
          while (ey < MAP_SIZE) {
            const ct = tiles[ey][x];
            if (!isSidewalkRoad(ct) || usedV[ey * MAP_SIZE + x]) break;
            const cSpec = roadWidthSpec(ct.roadStyle ?? 'cobble', ct.level);
            if (
              Math.abs(cSpec.kRoad - spec.kRoad) > 1e-4 ||
              Math.abs(cSpec.sidewalkH - spec.sidewalkH) > 1e-4
            ) {
              break;
            }
            usedV[ey * MAP_SIZE + x] = 1;
            ey++;
          }
          const len = ey - y;
          if (len >= 2) {
            const lat = spec.kRoad + (0.5 - spec.kRoad) * 0.34;
            const room = 0.5 - lat - 0.022;
            const count = Math.min(12, Math.max(1, Math.round(len * 1.0)));
            for (let k = 0; k < count; k++) {
              const side = k % 2 === 0 ? 1 : -1;
              const xPos = x + 0.5 + side * lat;
              const sampleY = y + Math.min(len - 1, Math.floor(((k + 0.5) / count) * len));
              pushSidewalkGroup(x, sampleY, 71 + k, { ax: xPos, az: y + 0.15, bx: xPos, bz: ey - 0.15, yOffset: spec.sidewalkH }, side, 0, room);
            }
          }
          y = ey;
        } else {
          y++;
        }
      }
    }

    // 2. Shopfronts, pedestrian streets, parks, quays & transit plazas
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        const st = t.structure;
        const R: Rand = (s) => hash01(x, y, 400 + s);
        if (isSidewalkRoad(t)) {
          this.addShopfrontIdlers(tiles, t, x, y, R, candidates);
          this.addVenueQueues(tiles, t, x, y, R, queue);
        } else if (st === 'pedestrian_street') {
          const pStyle = t.plazaStyle ?? 'cobble_plaza';
          for (let k = 0; k < 2; k++) {
            const off = k === 0 ? -0.09 : 0.09;
            const speed = 0.08 + R(10 + k) * 0.045;
            candidates.push(
              walkerFrom(makePerson(k === 0 ? 'pedestrian' : 'commuter', (s) => R(20 + k * 10 + s)), 'plaza_line', {
                ax: x + 0.18,
                az: y + 0.5 + off,
                bx: x + 0.82,
                bz: y + 0.5 + off,
                speed,
                phase: R(12 + k),
                isRoadSurface: true,
                cadence: cadenceFor(speed, 1),
              })
            );
          }
          // Evening Night Market & Café Promenade crowd boost
          if (pStyle === 'night_market_street' || pStyle === 'cafe_promenade') {
            const extraEvening = pStyle === 'night_market_street' ? 3 : 2;
            for (let k = 0; k < extraEvening; k++) {
              const speed = 0.07 + R(60 + k) * 0.04;
              queue.push(
                walkerFrom(
                  makePerson('pedestrian', (s) => R(120 + k * 14 + s), pickFrom([LOOK_CASUAL, LOOK_HAT, LOOK_BAG], R(135 + k))),
                  'plaza_line',
                  {
                    ax: x + 0.2 + (k % 2) * 0.6,
                    az: y + 0.2 + Math.floor(k / 2) * 0.4,
                    bx: x + 0.8 - (k % 2) * 0.6,
                    bz: y + 0.78 - Math.floor(k / 2) * 0.35,
                    speed,
                    phase: R(140 + k) * 0.75,
                    isRoadSurface: true,
                    nightOnly: true,
                    cadence: cadenceFor(speed, 1),
                  }
                )
              );
            }
          }
          // Deterministic Street Performers + semicircle of spectators
          if (R(85) < (pStyle === 'night_market_street' ? 0.52 : 0.32) && !t.hasSubwayStation && !t.manualStopKind) {
            const pxCenter = x + 0.5;
            const pzCenter = y + 0.52;
            candidates.push(
              walkerFrom(makePerson('pedestrian', (s) => R(180 + s), LOOK_HAT), 'park_orbit', {
                ax: pxCenter,
                az: pzCenter,
                radius: 0.045,
                speed: 0.07,
                phase: R(185),
                isRoadSurface: true,
                cadence: 1.5,
              })
            );
            for (let sp = 0; sp < 3; sp++) {
              const ang = -Math.PI * 0.75 + sp * (Math.PI * 0.55) + R(190 + sp) * 0.25;
              const sr = 0.17 + R(195 + sp) * 0.04;
              candidates.push(
                walkerFrom(
                  makePerson('pedestrian', (s) => R(210 + sp * 12 + s), pickFrom([LOOK_CASUAL, LOOK_BAG], R(225 + sp))),
                  'idle',
                  {
                    ax: pxCenter + Math.cos(ang) * sr,
                    az: pzCenter + Math.sin(ang) * sr,
                    isRoadSurface: true,
                    phase: R(230 + sp),
                    dirX: -Math.cos(ang),
                    dirZ: -Math.sin(ang),
                  }
                )
              );
            }
          } else if (R(50) < 0.3) {
            this.pushChatPair(x + 0.3 + R(51) * 0.4, y + 0.5 + (R(52) < 0.5 ? -0.2 : 0.2), 0, true, R, candidates);
          }
        } else if (
          (st === 'park' ||
            st === 'campsite' ||
            st === 'beach_resort' ||
            st === 'zoo' ||
            st === 'theme_park_gate' ||
            st === 'roller_coaster' ||
            st === 'ferris_wheel' ||
            st === 'water_park' ||
            st === 'theme_plaza') &&
          isMultiTilePrimary(t) &&
          t.buildProgress >= 100
        ) {
          this.addParkLife(tiles, t, x, y, R, candidates);
        } else if (
          SIGHTSEEING_STRUCTURES.has(st) &&
          isMultiTilePrimary(t) &&
          t.buildProgress >= 100 &&
          !isAbandonedLook(t) &&
          t.powered !== false &&
          t.missingUtility !== 'power'
        ) {
          const visitorsTotal = state.getCiv(t.ownerCivId)?.tourism?.visitorsTotal ?? 0;
          this.addSightseeingTourists(tiles, t, x, y, visitorsTotal, R, candidates);
        } else if (st === 'quay' || st === 'ferry_terminal' || st === 'grand_central' || st === 'train_station') {
          const isQuay = st === 'quay' || st === 'ferry_terminal';
          const speed = 0.08 + R(1) * 0.04;
          let spec = makePerson(isQuay ? 'pedestrian' : 'commuter', R);
          if (isQuay && R(5) < 0.2) spec = makeHandsBusy(R, LOOK_DOG);
          candidates.push(
            walkerFrom(spec, 'promenade_loop', {
              ax: x + 0.5,
              az: y + 0.5,
              radius: isQuay ? 0.24 : 0.28,
              yOffset: isQuay ? 0.022 : 0.015,
              speed,
              phase: R(2),
              cadence: cadenceFor(speed, 1),
            })
          );
          if (isQuay) this.addQuayLife(tiles, x, y, R, candidates);
          else if (R(30) < 0.6) {
            // Commuters waiting on the concourse
            const a = R(31) * Math.PI * 2;
            candidates.push(
              walkerFrom(makePerson('commuter', (s) => R(60 + s)), 'idle', {
                ax: x + 0.5 + Math.cos(a) * 0.12,
                az: y + 0.5 + Math.sin(a) * 0.12,
                yOffset: 0.015,
                phase: R(32),
                dirX: Math.cos(a + 1.9),
                dirZ: Math.sin(a + 1.9),
              })
            );
          }
        }
      }
    }

    if (candidates.length <= DAY_AMBIENT_CAP) {
      for (let i = 0; i < candidates.length; i++) this.ambient.push(candidates[i]);
    } else {
      const step = candidates.length / DAY_AMBIENT_CAP;
      for (let i = 0; i < DAY_AMBIENT_CAP; i++) {
        this.ambient.push(candidates[Math.floor(i * step)]);
      }
    }
    // After-dark queues outside the clubs and casinos ride on top of the cap (evenly thinned if there are too many)
    const queueStep = Math.max(1, queue.length / MAX_QUEUE_WALKERS);
    for (let i = 0; i < Math.min(queue.length, MAX_QUEUE_WALKERS); i++) this.ambient.push(queue[Math.floor(i * queueStep)]);
    // Stable keep-hash: from the phase (companions share it, so groups thin together); sitters have no
    // phase, so they hash their seat position.
    for (let i = 0; i < this.ambient.length; i++) {
      const w = this.ambient[i];
      w.keep = w.phase !== 0 ? keepHash(w.phase * 1009) : keepHash(w.ax * 7.131 + w.az * 3.771);
    }
  }

  /** Two people facing each other (chatting) at a fixed spot; `alongX` sets which axis they stand along. */
  private pushChatPair(
    cx: number,
    cz: number,
    yOffset: number,
    roadSurface: boolean,
    R: Rand,
    out: AmbientWalker[],
    alongX = true,
    area?: AmbientWalker['area']
  ): void {
    const gap = 0.023;
    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? -1 : 1;
      const arch: CivilianArch = R(70 + k) < 0.35 ? 'commuter' : 'pedestrian';
      out.push(
        walkerFrom(makePerson(arch, (s) => R(100 + k * 20 + s), arch === 'pedestrian' ? pickFrom([LOOK_CASUAL, LOOK_BAG, LOOK_HAT], R(72 + k)) : undefined), 'idle', {
          ax: cx + (alongX ? sgn * gap : 0),
          az: cz + (alongX ? 0 : sgn * gap),
          yOffset,
          isRoadSurface: roadSurface,
          phase: R(74),
          dirX: alongX ? -sgn : 0,
          dirZ: alongX ? 0 : -sgn,
          area,
        })
      );
    }
  }

  /** Chatting pairs and window shoppers on the building edge of sidewalks that front shops. */
  private addShopfrontIdlers(tiles: Tile[][], t: Tile, x: number, y: number, R: Rand, out: AmbientWalker[]): void {
    const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
    for (let d = 0; d < 4; d++) {
      const [nx, nz] = NEIGH4[d];
      if (!isShopfront(tiles[y + nz]?.[x + nx])) continue;
      if (R(200 + d) > 0.2) continue;
      const edge = 0.5 - 0.035;
      if (edge <= spec.kRoad + 0.01) continue;
      const along = (R(210 + d) - 0.5) * 0.5;
      const cx = x + 0.5 + nx * edge + (nx === 0 ? along : 0);
      const cz = y + 0.5 + nz * edge + (nz === 0 ? along : 0);
      if (R(220 + d) < 0.55) {
        this.pushChatPair(cx, cz, spec.sidewalkH, true, (s) => R(300 + d * 40 + s), out, nx === 0);
      } else {
        // Window shopper facing the shop
        const arch: CivilianArch = R(230 + d) < 0.3 ? 'commuter' : 'pedestrian';
        out.push(
          walkerFrom(makePerson(arch, (s) => R(240 + d * 20 + s)), 'idle', {
            ax: cx,
            az: cz,
            yOffset: spec.sidewalkH,
            isRoadSurface: true,
            phase: R(250 + d),
            dirX: nx,
            dirZ: nz,
          })
        );
      }
    }
  }

  /**
   * After dark, people line up on the sidewalk outside every lit club, bar and casino, facing the door: a short
   * queue per road tile along the frontage (longer for the big draws). Hidden by day; see `nightOnly`.
   */
  private addVenueQueues(tiles: Tile[][], t: Tile, x: number, y: number, R: Rand, out: AmbientWalker[]): void {
    const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
    const edge = 0.5 - 0.035;
    if (edge <= spec.kRoad + 0.01) return;
    for (let d = 0; d < 4; d++) {
      const [nx, nz] = NEIGH4[d];
      const vt = tiles[y + nz]?.[x + nx];
      if (!vt || !isNightlifeVenue(vt.structure) || vt.buildProgress < 100) continue;
      // same "lit" test the 3D lot uses: unpowered or abandoned venues have no crowd
      if (vt.powered === false || vt.missingUtility === 'power' || isAbandonedLook(vt)) continue;
      const n = Math.round(nightlifeQueueSize(vt.structure) * (0.65 + 0.35 * R(800 + d)));
      if (n <= 0 || R(810 + d) > 0.9) continue;
      const step = 0.085;
      for (let k = 0; k < n; k++) {
        const along = (k - (n - 1) / 2) * step;
        const arch: CivilianArch = R(820 + d * 8 + k) < 0.3 ? 'commuter' : 'pedestrian';
        const look = arch === 'pedestrian' ? pickFrom([LOOK_CASUAL, LOOK_BAG, LOOK_HAT], R(830 + d * 8 + k)) : undefined;
        out.push(
          walkerFrom(makePerson(arch, (s) => R(840 + d * 40 + k * 5 + s), look), 'idle', {
            ax: x + 0.5 + nx * edge + (nx === 0 ? along : 0),
            az: y + 0.5 + nz * edge + (nz === 0 ? along : 0),
            yOffset: spec.sidewalkH,
            isRoadSurface: true,
            // never 0: the keep-hash and the night fade both derive from the phase
            phase: 0.05 + 0.9 * R(850 + d * 8 + k),
            dirX: nx,
            dirZ: nz,
            nightOnly: true,
          })
        );
      }
    }
  }

  /** Bench + picnic sitters, a perimeter-path walker (dog / stroller / jogger), playground kids, and theme park guests & ride queues. */
  private addParkLife(tiles: Tile[][], t: Tile, x: number, y: number, R: Rand, out: AmbientWalker[]): void {
    const sz = getMultiTileSize(t);
    const rotRaw =
      t.buildingRot !== undefined
        ? t.buildingRot
        : usesAutoAlignmentRot(t.structure)
          ? resolveBuildingPlacementRot(tiles, t.structure, x, y, sz.w, sz.h, null)
          : frontRot(tiles, x, y, sz.w, sz.h);
    const rot = ((rotRaw % 4) + 4) % 4;
    const cx = x + sz.w / 2;
    const cz = y + sz.h / 2;
    // Same local frame as buildParkFurniture / buildBuildingsChunk (buildings3d.ts / kit.ts Frame)
    const V = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot];
    const U = [[1, 0], [0, -1], [-1, 0], [0, 1]][rot];
    const odd = (rot & 1) === 1;
    const hu = odd ? sz.h / 2 : sz.w / 2;
    const hv = odd ? sz.w / 2 : sz.h / 2;
    const wx = (u: number, v: number): number => cx + u * U[0] + v * V[0];
    const wz = (u: number, v: number): number => cz + u * U[1] + v * V[1];
    const y0 = tileBaseY(t);
    const sink = SEAT_HIP_Y * PEOPLE_SCALE;

    if (t.parkStyle === 'beach_boardwalk') {
      this.addBeachLife(hu, hv, U, wx, wz, R, out);
      return;
    }

    if (
      t.structure === 'roller_coaster' ||
      t.structure === 'ferris_wheel' ||
      t.structure === 'theme_park_gate' ||
      t.structure === 'theme_plaza' ||
      t.structure === 'water_park' ||
      t.structure === 'zoo' ||
      t.structure === 'beach_resort' ||
      t.structure === 'campsite'
    ) {
      this.addAttractionGuests(t, cx, cz, hu, hv, U, V, wx, wz, y0, sink, R, out);
      return;
    }

    // Plaza orbit (existing life), now with a dog walker now and then
    {
      const speed = 0.13 + R(1) * 0.06;
      const spec = R(5) < 0.15 ? makeHandsBusy(R, LOOK_DOG) : makePerson('pedestrian', R);
      out.push(walkerFrom(spec, 'park_orbit', { ax: cx, az: cz, radius: 0.172, yOffset: 0.012, speed, phase: R(2), cadence: cadenceFor(speed, 1), area: 'park' }));
    }

    // Bench sitters: benches at local (-0.15, 0.075) and (0.15, -0.075), seat top y0 + 0.026, long along U
    const benches: ReadonlyArray<readonly [number, number]> = [[-0.15, 0.075], [0.15, -0.075]];
    for (let i = 0; i < benches.length; i++) {
      if (R(10 + i) > 0.7) continue;
      const [bu, bv] = benches[i];
      const face = bv > 0 ? -1 : 1; // face the central plaza
      const arch: CivilianArch = R(12 + i) < 0.3 ? 'commuter' : 'pedestrian';
      out.push(
        walkerFrom(makePerson(arch, (s) => R(500 + i * 20 + s), LOOK_SEATED), 'seated', {
          ax: wx(bu, bv - face * 0.004),
          az: wz(bu, bv - face * 0.004),
          fixedY: y0 + 0.026 - sink,
          dirX: V[0] * face,
          dirZ: V[1] * face,
          rainLook: -1,
          area: 'park',
        })
      );
    }

    const k = Math.min(hu, hv) / 0.5;
    // Picnic table (local fu + 0.02, fv - 0.15) with bench seats at v ± 0.026, seat top y0 + 0.013
    if (R(20) < 0.45) {
      const tu = -0.25 * k + 0.02;
      const tv = 0.23 * k - 0.15;
      for (let s = 0; s < 2; s++) {
        if (s === 1 && R(21) < 0.35) break;
        const sv = s === 0 ? -1 : 1;
        out.push(
          walkerFrom(makePerson('pedestrian', (q) => R(540 + s * 20 + q), LOOK_SEATED), 'seated', {
            ax: wx(tu + (R(22 + s) - 0.5) * 0.03, tv + sv * 0.03),
            az: wz(tu + (R(22 + s) - 0.5) * 0.03, tv + sv * 0.03),
            fixedY: y0 + 0.013 - sink,
            dirX: -V[0] * sv,
            dirZ: -V[1] * sv,
            rainLook: -1,
            area: 'park',
          })
        );
      }
    }

    // Perimeter loop path (half-size hu - 0.15): dog walker, stroller or jogger
    {
      const r = R(30);
      const jog = r >= 0.6;
      const loopSpec = jog ? makePerson('pedestrian', (s) => R(560 + s), LOOK_CASUAL) : makeHandsBusy((s) => R(560 + s), r < 0.35 ? LOOK_DOG : LOOK_STROLLER);
      const speed = jog ? 0.28 + R(31) * 0.06 : 0.11 + R(31) * 0.04;
      out.push(
        walkerFrom(loopSpec, 'park_loop', {
          ax: cx,
          az: cz,
          bx: Math.max(0.12, hu - 0.15),
          bz: Math.max(0.12, hv - 0.15),
          yOffset: 0.006,
          speed,
          phase: R(32),
          cadence: jog ? BASE_CADENCE * 1.55 : cadenceFor(speed, 1),
          rainLook: jog ? LOOK_UMBRELLA : -1,
          area: 'park',
        })
      );
    }

    // Playground kids circling near the swings / slide (local 0.25k, -0.23k)
    const kids = R(40) < 0.6 ? (R(41) < 0.4 ? 2 : 1) : 0;
    for (let i = 0; i < kids; i++) {
      const speed = 0.19 + R(42 + i) * 0.07;
      const pu = 0.25 * k - 0.025;
      const pv = -0.23 * k + 0.035;
      out.push(
        walkerFrom(makePerson('pedestrian', (s) => R(600 + i * 20 + s), pickFrom([LOOK_CASUAL, LOOK_HAT, LOOK_BACKPACK], R(44 + i))), 'play', {
          ax: wx(pu, pv),
          az: wz(pu, pv),
          radius: 0.06 + i * 0.015,
          yOffset: 0.006,
          speed,
          phase: R(46 + i),
          scale: CHILD_SCALE,
          cadence: cadenceFor(speed, CHILD_SCALE),
          rainLook: -1,
          area: 'park',
        })
      );
    }
  }

  /**
   * Beach Boardwalk life (layout from parkStyles.ts buildBeachBoardwalk, local frame): strollers pacing the cedar
   * boardwalk along the back edge, beachcombers walking the wet sand at the front edge, a person circling the
   * volleyball court on wide lots, a chat pair by the snack kiosk and kids running about on the sand.
   */
  private addBeachLife(
    hu: number,
    hv: number,
    U: readonly number[],
    wx: (u: number, v: number) => number,
    wz: (u: number, v: number) => number,
    R: Rand,
    out: AmbientWalker[]
  ): void {
    const bwDepth = Math.min(0.28, hv * 0.52);
    const bwCenterV = -hv + 0.02 + bwDepth * 0.5;
    const bwV1 = -hv + 0.02 + bwDepth;
    const sandV0 = bwV1 + 0.12;
    const sandV1 = hv - 0.12;
    const sandCenterV = (sandV0 + sandV1) * 0.5;
    const uLo = -hu + 0.15;
    const uHi = hu - 0.15;
    if (uHi - uLo < 0.2) return;

    // Boardwalk strollers: one or two, a dog walker now and then (deck top is 0.042 above the sand base)
    const deckWalkers = hu >= 0.9 ? 2 : 1;
    for (let i = 0; i < deckWalkers; i++) {
      const speed = 0.11 + R(100 + i) * 0.05;
      const dv = (i === 0 ? -1 : 1) * 0.04;
      const spec = R(104 + i) < 0.25 ? makeHandsBusy((s) => R(110 + i * 7 + s), LOOK_DOG) : makePerson('pedestrian', (s) => R(110 + i * 7 + s));
      out.push(
        walkerFrom(spec, 'plaza_line', {
          ax: wx(uLo, bwCenterV + dv),
          az: wz(uLo, bwCenterV + dv),
          bx: wx(uHi, bwCenterV + dv),
          bz: wz(uHi, bwCenterV + dv),
          yOffset: 0.044,
          speed,
          phase: R(106 + i),
          cadence: cadenceFor(speed, 1),
          area: 'beach',
        })
      );
    }

    // Beachcombers pacing the waterline strip at the front edge of the sand
    const shoreCount = hu >= 0.9 ? 2 : 1;
    for (let i = 0; i < shoreCount; i++) {
      const speed = 0.10 + R(120 + i) * 0.04;
      const v = hv - 0.075 - i * 0.03;
      out.push(
        walkerFrom(makePerson('pedestrian', (s) => R(130 + i * 7 + s), pickFrom([LOOK_CASUAL, LOOK_HAT], R(124 + i))), 'plaza_line', {
          ax: wx(uLo, v),
          az: wz(uLo, v),
          bx: wx(uHi, v),
          bz: wz(uHi, v),
          yOffset: 0.006,
          speed,
          phase: R(126 + i),
          cadence: cadenceFor(speed, 1),
          area: 'beach',
        })
      );
    }

    // Someone circling the volleyball court (court at u = -hu * 0.28, sand centre line; see buildBeachBoardwalk)
    if (hu >= 0.48 && hv >= 0.48 && hu * hv >= 0.45) {
      const vcW = Math.min(0.46, hu * 0.44);
      const vcD = Math.min(0.28, (sandV1 - sandV0) * 0.62);
      const rad = Math.hypot(vcW * 0.5, vcD * 0.5) + 0.04;
      const speed = 0.12 + R(140) * 0.04;
      out.push(
        walkerFrom(makePerson('pedestrian', (s) => R(150 + s)), 'promenade_loop', {
          ax: wx(-hu * 0.28, sandCenterV),
          az: wz(-hu * 0.28, sandCenterV),
          radius: rad,
          yOffset: 0.006,
          speed,
          phase: R(142),
          cadence: cadenceFor(speed, 1),
          area: 'beach',
        })
      );
    }

    // A chat pair by the snack kiosk, at the foot of the boardwalk steps
    if (R(160) < 0.7) {
      const ku = -hu + Math.min(0.22, hu * 0.42);
      const along = Math.abs(U[0]) > 0.5;
      this.pushChatPair(wx(ku, bwV1 + 0.1), wz(ku, bwV1 + 0.1), 0.006, false, (s) => R(170 + s), out, along, 'beach');
    }

    // Kids running around on the sand
    const kids = R(180) < 0.65 ? (R(181) < 0.4 ? 2 : 1) : 0;
    for (let i = 0; i < kids; i++) {
      const speed = 0.19 + R(182 + i) * 0.07;
      const ku = hu * 0.35 + i * 0.1;
      out.push(
        walkerFrom(makePerson('pedestrian', (s) => R(190 + i * 20 + s), pickFrom([LOOK_CASUAL, LOOK_HAT, LOOK_BACKPACK], R(186 + i))), 'play', {
          ax: wx(Math.min(ku, hu - 0.15), sandCenterV + 0.05),
          az: wz(Math.min(ku, hu - 0.15), sandCenterV + 0.05),
          radius: 0.07 + i * 0.015,
          yOffset: 0.006,
          speed,
          phase: R(188 + i),
          scale: CHILD_SCALE,
          cadence: cadenceFor(speed, CHILD_SCALE),
          rainLook: -1,
          area: 'beach',
        })
      );
    }
  }

  /** Queues, promenade walkers, and spectators tailored to Theme Park rides, resorts, zoos, and campsites. */
  private addAttractionGuests(
    t: Tile,
    cx: number,
    cz: number,
    hu: number,
    hv: number,
    U: readonly number[],
    V: readonly number[],
    wx: (u: number, v: number) => number,
    wz: (u: number, v: number) => number,
    y0: number,
    sink: number,
    R: Rand,
    out: AmbientWalker[]
  ): void {
    const alongU = Math.abs(U[0]) > 0.5;
    const operating = isRideOperating(t);

    if (t.structure === 'roller_coaster') {
      const sc = Math.min(hu, hv) / 2.0;
      // Switchback queue guests lined up beside station pavilion (stU1 + 0.14..0.46, v = 0.98..1.38*sc)
      if (operating) {
        for (let r = 0; r < 6; r++) {
          const row = r < 3 ? 0 : 1;
          const col = r % 3;
          const qu = (-0.28 + 0.18 + col * 0.11) * sc;
          const qv = (1.03 + row * 0.14) * sc;
          out.push(
            walkerFrom(
              makePerson(r % 2 === 0 ? 'pedestrian' : 'commuter', (s) => R(20 + r * 11 + s), pickFrom([LOOK_CASUAL, LOOK_HAT, LOOK_BACKPACK], R(22 + r))),
              'idle',
              {
                ax: wx(qu, qv),
                az: wz(qu, qv),
                yOffset: 0.008,
                phase: 0.1 + R(30 + r) * 0.85,
                dirX: -U[0],
                dirZ: -U[1],
              }
            )
          );
        }
      }
      // Front midway strolling guests + spectators watching the 360° vertical loop
      for (let i = 0; i < 3; i++) {
        const speed = 0.13 + R(50 + i) * 0.05;
        const vLine = (1.62 + i * 0.10) * sc;
        out.push(
          walkerFrom(makePerson('pedestrian', (s) => R(60 + i * 17 + s)), 'plaza_line', {
            ax: wx(-1.25 * sc, vLine),
            az: wz(-1.25 * sc, vLine),
            bx: wx(1.25 * sc, vLine),
            bz: wz(1.25 * sc, vLine),
            yOffset: 0.008,
            speed,
            phase: R(55 + i),
            cadence: cadenceFor(speed, 1),
          })
        );
      }
      this.pushChatPair(wx(0.56 * sc, 1.56 * sc), wz(0.56 * sc, 1.56 * sc), 0.008, false, (s) => R(120 + s), out, alongU);
      return;
    }

    if (t.structure === 'ferris_wheel') {
      const sc = Math.min(hu, hv) / 1.5;
      // Waiting ticket buyers & boarders queuing at the Victorian pavilion & timber promenade
      if (operating) {
        for (let i = 0; i < 5; i++) {
          const qu = (-0.22 + i * 0.11) * sc;
          const qv = (1.02 + (i % 2) * 0.08) * sc;
          out.push(
            walkerFrom(
              makePerson('pedestrian', (s) => R(200 + i * 13 + s), pickFrom([LOOK_CASUAL, LOOK_BAG, LOOK_HAT], R(205 + i))),
              'idle',
              {
                ax: wx(qu, qv),
                az: wz(qu, qv),
                yOffset: 0.008,
                phase: 0.08 + R(210 + i) * 0.85,
                dirX: -V[0],
                dirZ: -V[1],
              }
            )
          );
        }
      }
      // Promenade walkers strolling across the front apron between reflecting pools
      for (let i = 0; i < 2; i++) {
        const speed = 0.12 + R(220 + i) * 0.05;
        const vLine = (0.42 + i * 0.72) * sc;
        out.push(
          walkerFrom(makePerson('pedestrian', (s) => R(230 + i * 17 + s)), 'plaza_line', {
            ax: wx(-0.76 * sc, vLine),
            az: wz(-0.76 * sc, vLine),
            bx: wx(0.76 * sc, vLine),
            bz: wz(0.76 * sc, vLine),
            yOffset: 0.024,
            speed,
            phase: R(225 + i),
            cadence: cadenceFor(speed, 1),
          })
        );
      }
      // Benches flanking the pier
      for (const su of [-1, 1]) {
        if (R(250 + su) < 0.8) {
          out.push(
            walkerFrom(makePerson('pedestrian', (s) => R(260 + su * 9 + s), LOOK_SEATED), 'seated', {
              ax: wx(su * 0.60 * sc, hv * 0.42),
              az: wz(su * 0.60 * sc, hv * 0.42),
              fixedY: y0 + 0.024 - sink,
              dirX: -V[0],
              dirZ: -V[1],
              rainLook: -1,
            })
          );
        }
      }
      return;
    }

    if (t.structure === 'theme_park_gate') {
      // Main Street crowd parading toward the Fairytale Castle gate
      for (let i = 0; i < 4; i++) {
        const speed = 0.075 + R(300 + i) * 0.03;
        const uLine = (-0.16 + i * 0.11) * hu;
        out.push(
          walkerFrom(makePerson('pedestrian', (s) => R(310 + i * 19 + s), pickFrom([LOOK_CASUAL, LOOK_HAT, LOOK_BACKPACK], R(315 + i))), 'plaza_line', {
            ax: wx(uLine, hv * 0.16),
            az: wz(uLine, hv * 0.16),
            bx: wx(uLine, hv * 0.84),
            bz: wz(uLine, hv * 0.84),
            yOffset: 0.014,
            speed,
            phase: R(305 + i),
            cadence: cadenceFor(speed, 1),
          })
        );
      }
      this.pushChatPair(wx(-hu * 0.14, hv * 0.72), wz(-hu * 0.14, hv * 0.72), 0.014, false, (s) => R(350 + s), out, alongU);
      return;
    }

    if (t.structure === 'theme_plaza') {
      const sc = Math.min(hu, hv) / 1.5;
      // Spectators circling outer carousel ring (beyond cR = 0.62*sc) & visiting booths
      for (let i = 0; i < 2; i++) {
        const speed = 0.07 + R(400 + i) * 0.03;
        out.push(
          walkerFrom(makePerson('pedestrian', (s) => R(410 + i * 17 + s)), 'park_orbit', {
            ax: cx,
            az: cz,
            radius: 0.86 * sc,
            yOffset: 0.014,
            speed,
            phase: R(405 + i),
            cadence: cadenceFor(speed, 1),
          })
        );
      }
      this.pushChatPair(wx(-hu * 0.56, hv * 0.58), wz(-hu * 0.56, hv * 0.58), 0.008, false, (s) => R(440 + s), out, alongU);
      this.pushChatPair(wx(hu * 0.56, hv * 0.58), wz(hu * 0.56, hv * 0.58), 0.008, false, (s) => R(460 + s), out, alongU);
      return;
    }

    if (t.structure === 'water_park') {
      const sc = Math.min(hu, hv) / 2.0;
      for (let i = 0; i < 3; i++) {
        const speed = 0.07 + R(500 + i) * 0.025;
        const vLine = (1.56 + i * 0.12) * sc;
        out.push(
          walkerFrom(makePerson('pedestrian', (s) => R(510 + i * 17 + s), pickFrom([LOOK_CASUAL, LOOK_HAT], R(515 + i))), 'plaza_line', {
            ax: wx(-1.1 * sc, vLine),
            az: wz(-1.1 * sc, vLine),
            bx: wx(1.1 * sc, vLine),
            bz: wz(1.1 * sc, vLine),
            yOffset: 0.016,
            speed,
            phase: R(505 + i),
            cadence: cadenceFor(speed, 1),
            area: 'water_park',
          })
        );
      }
      return;
    }

    if (t.structure === 'zoo') {
      const sc = Math.min(hu, hv) / 2.0;
      for (let i = 0; i < 3; i++) {
        const speed = 0.07 + R(600 + i) * 0.03;
        const vLine = (0.35 + i * 0.52) * sc;
        out.push(
          walkerFrom(makePerson('pedestrian', (s) => R(610 + i * 17 + s), pickFrom([LOOK_CASUAL, LOOK_HAT, LOOK_STROLLER], R(615 + i))), 'plaza_line', {
            ax: wx(-0.85 * sc, vLine),
            az: wz(-0.85 * sc, vLine),
            bx: wx(0.85 * sc, vLine),
            bz: wz(0.85 * sc, vLine),
            yOffset: 0.014,
            speed,
            phase: R(605 + i),
            cadence: cadenceFor(speed, 1),
          })
        );
      }
      return;
    }

    if (t.structure === 'beach_resort') {
      // Strollers along inland cedar boardwalk (-v) and sand shore (+v)
      for (let i = 0; i < 2; i++) {
        const speed = 0.065 + R(700 + i) * 0.025;
        const pv = i === 0 ? -hv * 0.72 : hv * 0.54;
        const yOff = i === 0 ? 0.044 : 0.008;
        out.push(
          walkerFrom(makePerson('pedestrian', (s) => R(710 + i * 17 + s)), 'plaza_line', {
            ax: wx(-hu * 0.76, pv),
            az: wz(-hu * 0.76, pv),
            bx: wx(hu * 0.76, pv),
            bz: wz(hu * 0.76, pv),
            yOffset: yOff,
            speed,
            phase: R(705 + i),
            cadence: cadenceFor(speed, 1),
            area: 'beach',
          })
        );
      }
      return;
    }

    // Campsite fallback: perimeter hikers staying clear of the central campfire
    const speed = 0.07 + R(800) * 0.03;
    out.push(
      walkerFrom(makePerson('pedestrian', (s) => R(810 + s), LOOK_BACKPACK), 'park_orbit', {
        ax: cx,
        az: cz,
        radius: Math.max(0.24, Math.min(hu, hv) * 0.56),
        yOffset: 0.006,
        speed,
        phase: R(805),
        cadence: cadenceFor(speed, 1),
      })
    );
  }

  /**
   * Sightseeing pedestrians & plaza strollers at cultural landmarks, hotels, tour hubs, and gateways,
   * scaled smoothly by `civ.tourism?.visitorsTotal` while staying strictly within the shared pedestrian pool budget.
   */
  private addSightseeingTourists(
    tiles: Tile[][],
    t: Tile,
    x: number,
    y: number,
    visitorsTotal: number,
    R: Rand,
    out: AmbientWalker[]
  ): void {
    const sz = getMultiTileSize(t);
    const rotRaw =
      t.buildingRot !== undefined
        ? t.buildingRot
        : usesAutoAlignmentRot(t.structure)
          ? resolveBuildingPlacementRot(tiles, t.structure, x, y, sz.w, sz.h, null)
          : frontRot(tiles, x, y, sz.w, sz.h);
    const rot = ((rotRaw % 4) + 4) % 4;
    const cx = x + sz.w * 0.5;
    const cz = y + sz.h * 0.5;
    const V = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot];
    const U = [[1, 0], [0, -1], [-1, 0], [0, 1]][rot];
    const odd = (rot & 1) === 1;
    const hu = odd ? sz.h * 0.5 : sz.w * 0.5;
    const hv = odd ? sz.w * 0.5 : sz.h * 0.5;
    const wx = (u: number, v: number): number => cx + u * U[0] + v * V[0];
    const wz = (u: number, v: number): number => cz + u * U[1] + v * V[1];
    const alongU = Math.abs(U[0]) > 0.5;

    // Scale stroller count smoothly with city tourism volume (1 baseline stroller, up to 4 when bustling)
    const strollerCount = visitorsTotal <= 0 ? 1 : clamp(Math.floor(1 + visitorsTotal / 140), 1, 4);
    const isGateway =
      t.structure === 'cruise_terminal' ||
      t.structure === 'regional_airport' ||
      t.structure === 'international_airport' ||
      t.structure === 'tour_bus_depot';
    const isCruise = t.structure === 'cruise_terminal';
    const uSpan = Math.max(0.24, hu - 0.16);

    // Front plaza promenade (cruise_terminal uses landward -v forecourt so passengers stay off open water)
    for (let i = 0; i < strollerCount; i++) {
      const laneOff = (i - (strollerCount - 1) * 0.5) * 0.055;
      const pv = isCruise ? -hv + 0.14 + laneOff * 0.5 : hv - 0.13 - Math.abs(laneOff);
      const speed = 0.12 + R(900 + i) * 0.05;
      const arch: CivilianArch =
        (isGateway || t.structure === 'grand_hotel') && R(910 + i) < 0.35 ? 'commuter' : 'pedestrian';
      const look =
        arch === 'pedestrian'
          ? pickFrom([LOOK_BACKPACK, LOOK_HAT, LOOK_BAG, LOOK_CASUAL], R(920 + i))
          : undefined;
      out.push(
        walkerFrom(makePerson(arch, (s) => R(930 + i * 19 + s), look), 'plaza_line', {
          ax: wx(-uSpan, pv),
          az: wz(-uSpan, pv),
          bx: wx(uSpan, pv),
          bz: wz(uSpan, pv),
          yOffset: 0.014,
          speed,
          phase: R(905 + i),
          cadence: cadenceFor(speed, 1),
        })
      );
    }

    // Add a sightseeing / photo-snapping pair on bustling tourism plazas (`visitorsTotal >= 80`)
    if (visitorsTotal >= 80) {
      const pu = (R(980) - 0.5) * uSpan * 1.1;
      const pv = isCruise ? -hv + 0.18 : hv - 0.16;
      this.pushChatPair(wx(pu, pv), wz(pu, pv), 0.014, false, (s) => R(985 + s), out, alongU);
    }
  }

  /** Quay life: people sitting on the water edge, and onlookers at the rail. */
  private addQuayLife(tiles: Tile[][], x: number, y: number, R: Rand, out: AmbientWalker[]): void {
    for (let d = 0; d < 4; d++) {
      const [nx, nz] = NEIGH4[d];
      const nt = tiles[y + nz]?.[x + nx];
      if (!nt || !isWaterTile(nt) || nt.structure !== 'none') continue;
      const r = R(700 + d);
      if (r > 0.55) continue;
      const along = (R(710 + d) - 0.5) * 0.5;
      const px = x + 0.5 + (nx === 0 ? along : 0);
      const pz = y + 0.5 + (nz === 0 ? along : 0);
      if (r < 0.3) {
        // Sitting on the edge, legs over the water. Seat = quay surface (ground + 0.022)
        out.push(
          walkerFrom(makePerson('pedestrian', (s) => R(720 + d * 20 + s), LOOK_SEATED), 'seated', {
            ax: px + nx * 0.43,
            az: pz + nz * 0.43,
            fixedY: Number.NaN,
            yOffset: 0.022 - SEAT_HIP_Y * PEOPLE_SCALE,
            dirX: nx,
            dirZ: nz,
            rainLook: -1,
          })
        );
      } else {
        out.push(
          walkerFrom(makePerson(R(730 + d) < 0.25 ? 'commuter' : 'pedestrian', (s) => R(740 + d * 20 + s)), 'idle', {
            ax: px + nx * 0.36,
            az: pz + nz * 0.36,
            yOffset: 0.022,
            phase: R(750 + d),
            dirX: nx,
            dirZ: nz,
          })
        );
      }
      return; // one spot per quay tile keeps the edge from crowding
    }
  }

  /**
   * Sets where a person or land unit is drawn. The sim lets one already on a span walk on over it, and may step one
   * onto leaves that are still coming down. Neither is drawn on a lifted leaf: an opening span puts it on the fixed
   * deck past the leaves, a closing one keeps it waiting short of them. Those the sim holds at the end of a raised
   * span stand there, spread back a little so they do not stack on one point.
   */
  private placeAtDrawbridge(tiles: Tile[][], u: UnitAgent, track: PersonTrack, dt: number): void {
    const tx = clamp(Math.floor(u.x), 0, MAP_SIZE - 1);
    const ty = clamp(Math.floor(u.y), 0, MAP_SIZE - 1);
    const tile = tiles[ty]?.[tx];
    let x = u.x;
    let z = u.y;
    let onLeaf = false;
    const waiting = unitsWaitingAtBridge.has(u);
    if (waiting) {
      track.moving = false;
      const back = (u.id % 5) * 0.07;
      x -= track.hx * back;
      z -= track.hz * back;
    }
    if (tile?.structure === 'drawbridge') {
      noteDrawbridgeVehicle(tx, ty); // the leaves wait for people to get off, as they do for cars
      onLeaf = isDrawbridgeLeafLifted(tx, ty);
      if (onLeaf) {
        const alongX = Math.abs(track.hx) >= Math.abs(track.hz);
        const ahead = (alongX ? track.hx : track.hz) >= 0 ? 1 : -1;
        const step = tile.drawbridgeOpen ? ahead : -ahead;
        if (!tile.drawbridgeOpen) track.moving = false; // standing, waiting for the leaves
        let k = alongX ? tx : ty;
        for (let n = 0; n < 2 && isDrawbridgeLeafTile(alongX ? k : tx, alongX ? ty : k); n++) k += step;
        // Just inside the first fixed tile; people spread out rather than stand on one point
        const inset = 0.07 + (u.id % 5) * 0.06;
        const edge = k + (step > 0 ? inset : 1 - inset);
        if (alongX) x = edge;
        else z = edge;
      }
    }
    if (onLeaf || waiting || track.offSim) {
      const dx = x - track.drawX;
      const dz = z - track.drawZ;
      const gap = Math.hypot(dx, dz);
      const max = BRIDGE_CATCH_UP * dt;
      if (gap > max && gap < 3) {
        track.drawX += (dx / gap) * max;
        track.drawZ += (dz / gap) * max;
        track.offSim = true;
        return;
      }
      track.offSim = onLeaf || waiting;
    }
    track.drawX = x;
    track.drawZ = z;
  }

  private getUnitTint(state: WorldState, u: UnitAgent, raining: boolean): number {
    const civArch = CIVILIAN_UNIT_ARCH[u.role];
    if (civArch) {
      const coat = u.role === 'villager' ? WARDROBE_PALETTE[u.id % WARDROBE_PALETTE.length] : this.getRawUnitTint(state, u);
      const h = (salt: number): number => hash01(u.id, u.id * 7 + 3, salt);
      const rainLook = RAIN_LOOK[civArch];
      const looks = WALK_LOOKS[civArch];
      const look = raining && rainLook >= 0 ? rainLook : looks[Math.floor(h(3) * looks.length) % looks.length];
      return packPersonTint(coat, Math.floor(h(1) * 8), Math.floor(h(2) * 8), look);
    }
    return this.getRawUnitTint(state, u);
  }

  private getRawUnitTint(state: WorldState, u: UnitAgent): number {
    if (u.isRaider) return 0xb8382f; // warband colour wins over role colours (raider model)
    if (u.role === 'ranger') return 0x2f6b3c;
    if (u.role === 'sapper') return 0xb45309;
    if (u.role === 'paladin') return 0xeab308;
    if (u.role === 'villager') return WARDROBE_PALETTE[u.id % WARDROBE_PALETTE.length];
    const civ = state.getCiv(u.civId);
    return parseHexColor(civ?.color, 0x2563eb);
  }

  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    deferRebuild = false,
    /** 'pedestrian' pool slots other systems (event crowds, suspects) already filled this frame. */
    reservedPedestrianSlots = 0
  ): void {
    let reservedPed = reservedPedestrianSlots;
    this.rebuildAmbientIfNeeded(state, timeSec, deferRebuild);
    const tiles = state.tiles;
    const cullR2 = cullR <= 0 ? -1 : cullR * cullR;
    // Civilians (units and ambient) use the trimmed people radius; armies, ships and monsters keep cullR
    const viewR = Math.max(8, cullR - PEOPLE_MARGIN_TRIM);
    const viewR2 = cullR2 < 0 ? -1 : viewR * viewR;
    const forcedRain = rainOverride();
    const raining = forcedRain ?? precipitationAt(state.weather, targetX, targetZ, 6) > 0.3;
    const stepDt = clamp(dt, 0, 0.1);
    const stamp = ++this.frameStamp;

    // 1. Live non-vehicle UnitAgents (all 20 humanoid / wildlife / boss / warship / siege roles), then the casualties of
    //    a shot that has not landed (sim/war/hitHold.ts): the sim removed them when the shot was fired, they are drawn
    //    until it touches down so nothing vanishes before the arrow reaches it.
    const dying = state.dyingUnits;
    const inAir = dying.length > 0 ? pendingHitHp(state.effects) : null;
    // [feat-pride] the floats of a Pride parade carry the rainbow; two cities can each be holding one
    const prideLines: string[] = [];
    let prideFloats = 0;
    for (const ev of state.events ?? []) if (ev.theme === 'pride') prideLines.push(paradeFloatLineId(ev.id));
    const liveCount = state.units.length;
    for (let i = 0; i < liveCount + dying.length; i++) {
      const isDying = i >= liveCount;
      const u = isDying ? dying[i - liveCount] : state.units[i];
      if (isDying ? !stillDying(u, inAir!) : u.hp <= 0) continue;
      let arch = resolveUnitArch(u);
      if (!arch) continue;
      if (arch === 'parade_float' && u.lineId && prideLines.includes(u.lineId)) arch = prideFloats++ % 2 ? 'pride_float_trans' : 'pride_float';

      const distToTarget = Math.hypot(u.tx - u.x, u.ty - u.y);
      let track = this.tracks.get(u.id);
      if (!track) {
        let ix = u.tx - u.x;
        let iz = u.ty - u.y;
        const il = Math.hypot(ix, iz);
        if (il > 0.01) {
          ix /= il;
          iz /= il;
        } else {
          ix = 0;
          iz = 1;
        }
        track = {
          hx: ix,
          hz: iz,
          lastX: u.x,
          lastZ: u.y,
          moving: u.state !== 'idle' && distToTarget > 0.03,
          lastSeenStamp: stamp,
          drawX: u.x,
          drawZ: u.y,
          offSim: false,
        };
        this.tracks.set(u.id, track);
      } else {
        track.lastSeenStamp = stamp;
        const mdx = u.x - track.lastX;
        const mdz = u.y - track.lastZ;
        const mLen = Math.hypot(mdx, mdz);
        let thX = track.hx;
        let thZ = track.hz;
        if (mLen > 0.001) {
          thX = mdx / mLen;
          thZ = mdz / mLen;
          track.moving = true;
        } else if (u.state !== 'idle' && distToTarget > 0.03) {
          thX = (u.tx - u.x) / distToTarget;
          thZ = (u.ty - u.y) / distToTarget;
          track.moving = true;
        } else {
          track.moving = false;
        }
        const blend = clamp(stepDt * 9.0, 0.1, 0.4);
        track.hx += (thX - track.hx) * blend;
        track.hz += (thZ - track.hz) * blend;
        const hl = Math.hypot(track.hx, track.hz) || 1;
        track.hx /= hl;
        track.hz /= hl;
        track.lastX = u.x;
        track.lastZ = u.y;
      }

      if (u.role === 'warship' || u.role === 'kraken' || u.role === 'dragon' || u.role === 'avatar') {
        track.drawX = u.x;
        track.drawZ = u.y;
      } else {
        this.placeAtDrawbridge(tiles, u, track, stepDt);
      }
      const px = track.drawX;
      const pz = track.drawZ;
      const ddx = px - targetX;
      const ddz = pz - targetZ;
      if (ddx * ddx + ddz * ddz > (CIVILIAN_UNIT_ARCH[u.role] ? viewR2 : cullR2)) continue;

      const sampled = sampleUnitGroundY(mesh, tiles, u, px, pz, timeSec);
      if (sampled.skip) continue;

      const isWinged = u.role === 'dragon' || u.role === 'avatar';
      const swing = track.moving || isWinged ? Math.sin(timeSec * (isWinged ? 7.0 : 5.4) + u.id * 1.7) : 0;
      const bounce = track.moving && u.role !== 'warship' && u.role !== 'siege' && u.role !== 'parade_float' && !isWinged
        ? Math.abs(Math.cos(timeSec * 5.4 + u.id * 1.7)) * 0.0025
        : 0;
      const tint = this.getUnitTint(state, u, raining);
      emitter.emitVehicle(arch, px, sampled.y + bounce, pz, track.hx, 0, track.hz, tint, 1, swing);
      if (arch === 'pedestrian') reservedPed++;
    }
    const rawAmbient = ambientBudgetFor(viewR);
    this.reserveHeld = holdPedestrianReserve(this.reserveHeld, reservedPed);
    const split = splitPedestrianPool(POOL_CAPS.pedestrian, this.reserveHeld, rawAmbient, Math.round(rawAmbient * 0.5));

    // Prune stale tracks
    if (this.tracks.size > state.units.length + 16 || stamp % 120 === 0) {
      for (const [id, tr] of this.tracks) {
        if (tr.lastSeenStamp !== stamp) this.tracks.delete(id);
      }
    }

    // 2. Real walk trips from the commute solver: sidewalk walkers that wait at signalised junctions
    if (cullR2 >= 0) {
      this.walkTrips.update(
        state, mesh, timeSec, targetX, targetZ, viewR,
        split.trips, zoomKeepFor(viewR), raining, emitter, deferRebuild
      );
    }

    // 3. Ambient sidewalk / plaza / park / quay people
    if (cullR2 < 0) return;
    // Budget: pass 1 finds every walker's real position and whether it is eligible and in view; a keep-hash
    // histogram then gives the exact cutoff that leaves at most the budget, so a small change in the
    // in-view count only changes a few walkers (no stride cliffs). Pass 2 emits.
    const bins = this._bins;
    bins.fill(0);
    const liveWx = getLiveWeatherState();
    const precip = precipitationAt(state.weather, targetX, targetZ, 6);
    const season = state.season ?? 'Summer';
    const rainLvl = forcedRain !== undefined ? (forcedRain ? 0.75 : 0) : season === 'Winter' ? 0 : Math.max(precip, liveWx.rain);
    const snowLvl = season === 'Winter' ? Math.max(precip, liveWx.snow) : 0;
    const evacOn = Boolean(state.getChosenCiv()?.evacuationActive && state.crisisSettings?.enabled !== false && state.crisisSettings?.disasters !== false);
    const cadence = pedestrianCadenceFactor(season, nightFactor, rainLvl, snowLvl, state.activeDisaster, evacOn);
    if (this.walkClock < 0) this.walkClock = timeSec;
    else if (stepDt > 0) this.walkClock += stepDt * cadence.speedMult;
    const walkTime = stepDt > 0 ? this.walkClock : timeSec * cadence.speedMult;
    const severeImpact =
      (state.activeDisaster?.kind === 'blizzard' || state.activeDisaster?.kind === 'hurricane') &&
      state.activeDisaster.stage === 'impact';

    const sitFrac = smoothstep01((THIN_R1 - viewR) / (THIN_R1 - SITTER_FULL_R));
    // 0 by day, all of the queue by about midnight
    const queueFrac = clamp((nightFactor - 0.2) / 0.7, 0, 1);
    let inView = 0;
    for (let i = 0; i < this.ambient.length; i++) {
      const w = this.ambient[i];
      this._aok[i] = 0;
      if (w.area === 'beach' && !cadence.beachAllowed) continue;
      if (w.area === 'water_park' && !cadence.waterParkAllowed) continue;
      if (w.kind === 'seated' && (raining || w.keep >= sitFrac)) continue; // no benches at this LOD / in the rain
      // the queues form as dusk falls: a stable per-person threshold so the line grows from the door outward
      if (w.nightOnly) {
        if (w.phase >= queueFrac || (severeImpact && w.keep >= 0.2)) continue;
      } else {
        const areaKeep =
          w.area === 'beach' || w.area === 'water_park'
            ? cadence.beachKeep
            : w.area === 'park'
              ? cadence.parkKeep
              : cadence.streetKeep;
        if (w.keep >= areaKeep) continue;
      }
      let px = w.ax;
      let pz = w.az;
      let dx = w.dirX;
      let dz = w.dirZ;
      const moving = w.kind !== 'idle' && w.kind !== 'seated';

      if (w.kind === 'sidewalk' || w.kind === 'plaza_line') {
        const segX = w.bx - w.ax;
        const segZ = w.bz - w.az;
        const segLen = Math.hypot(segX, segZ) || 1;
        let raw = ((walkTime * w.speed) / segLen + w.phase - w.lag / segLen) % 2;
        if (raw < 0) raw += 2;
        const forward = raw <= 1;
        const u = forward ? raw : 2 - raw;
        px = w.ax + segX * u + w.offX;
        pz = w.az + segZ * u + w.offZ;
        const sgn = forward ? 1 : -1;
        dx = (segX / segLen) * sgn;
        dz = (segZ / segLen) * sgn;
      } else if (w.kind === 'park_loop') {
        // Square perimeter path, half extents bx (x) / bz (z), walked anticlockwise
        const ex = w.bx;
        const ez = w.bz;
        const per = 4 * (ex + ez);
        let s = ((walkTime * w.speed + w.phase * per) % per + per) % per;
        if (s < 2 * ex) {
          px = w.ax - ex + s; pz = w.az - ez; dx = 1; dz = 0;
        } else if ((s -= 2 * ex) < 2 * ez) {
          px = w.ax + ex; pz = w.az - ez + s; dx = 0; dz = 1;
        } else if ((s -= 2 * ez) < 2 * ex) {
          px = w.ax + ex - s; pz = w.az + ez; dx = -1; dz = 0;
        } else {
          s -= 2 * ex;
          px = w.ax - ex; pz = w.az + ez - s; dx = 0; dz = -1;
        }
      } else if (moving) {
        // Linear pace ~half the walker speed (circles read as strolling, not orbiting); kids run tight loops
        const lin = w.speed * (w.kind === 'play' ? 0.45 : 0.5);
        const ang = (walkTime * lin) / Math.max(0.03, w.radius) + w.phase * Math.PI * 2;
        px = w.ax + Math.cos(ang) * w.radius;
        pz = w.az + Math.sin(ang) * w.radius;
        dx = -Math.sin(ang);
        dz = Math.cos(ang);
      }

      const ddx = px - targetX;
      const ddz = pz - targetZ;
      if (ddx * ddx + ddz * ddz > viewR2) continue;
      this._ax[i] = px;
      this._az[i] = pz;
      this._adx[i] = dx;
      this._adz[i] = dz;
      this._aok[i] = 1;
      inView++;
      bins[(w.keep * KEEP_BINS) | 0]++;
    }
    this.lastAmbientInView = inView;
    const limit = Math.min(split.ambient, Math.ceil(inView * zoomKeepFor(viewR)));
    this.lastAmbientSeated = 0;
    let cutoff = 0; // keep-bins below this stay
    for (let acc = 0; cutoff < KEEP_BINS && acc + bins[cutoff] <= limit; cutoff++) acc += bins[cutoff];
    for (let i = 0; i < this.ambient.length; i++) {
      if (this._aok[i] === 0) continue;
      const w = this.ambient[i];
      if (((w.keep * KEEP_BINS) | 0) >= cutoff) continue;
      if (w.kind === 'seated') this.lastAmbientSeated++;
      const px = this._ax[i];
      const pz = this._az[i];
      const dx = this._adx[i];
      const dz = this._adz[i];
      const moving = w.kind !== 'idle' && w.kind !== 'seated';

      const tx = clamp(Math.floor(px), 0, MAP_SIZE - 1);
      const ty = clamp(Math.floor(pz), 0, MAP_SIZE - 1);
      const tile = tiles[ty]?.[tx];
      if (!tile || isDrawbridgeBlocked(tile, tx, ty)) continue;
      // Quay-edge sitters dangle their legs over the water; everyone else must stand on land
      if (isWaterTile(tile) && w.kind !== 'seated') continue;

      let y: number;
      if (!Number.isNaN(w.fixedY)) {
        y = w.fixedY;
      } else {
        const baseY = w.isRoadSurface ? surfaceRoadYAt(mesh, tiles, px, pz) : groundHeightAt(mesh, tiles, w.kind === 'seated' ? w.ax - w.dirX * 0.06 : px, w.kind === 'seated' ? w.az - w.dirZ * 0.06 : pz);
        y = baseY + w.yOffset;
      }

      let swing = 0;
      if (moving) {
        const ph = timeSec * w.cadence + w.phase * 19.0 + i * 0.7;
        swing = Math.sin(ph);
        y += Math.abs(Math.cos(ph)) * 0.0022 * w.scale;
      } else if (w.kind === 'idle') {
        // Weight shifts / gestures while chatting or waiting
        swing = 0.14 * Math.sin(timeSec * 1.7 + w.phase * 23.0 + i * 1.3);
      }

      const look = raining && w.rainLook >= 0 ? w.rainLook : w.look;
      const tint = packPersonTint(w.coatHex, w.skin, w.hair, look);
      emitter.emitVehicle(w.archetype, px, y, pz, dx, 0, dz, tint, w.scale, swing);
    }
  }
}
