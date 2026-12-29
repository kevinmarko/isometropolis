/**
 * Telegraphed multi-stage disasters with player trade-off decisions.
 *
 * Instead of sudden unannounced shocks, incoming Hurricanes, Heatwaves, and Blizzards
 * warn the player ahead (`DISASTER_WARNING_TICKS_BY_KIND`; `warning` -> `impact` -> `recovery`) so they can make
 * concrete trade-off decisions before impact (e.g., pre-deploying flood barriers and shutting
 * coastal plants vs keeping port revenue flowing).
 *
 * Gated strictly by `isCrisisEnabled(ctx, 'disasters')` and uses a deterministic tick hash
 * (never `ctx.rng()`), keeping existing seeded runs identical until a disaster hits.
 */
import {
  MAP_SIZE,
  type Civilization,
  type Coord,
  type DisasterResponseChoice,
  type TelegraphedDisaster,
  type TelegraphedDisasterKind,
  type TelegraphedDisasterStage,
  type StructureType,
  type Tile,
  type WorldContext,
} from '../types.ts';
import { getMultiTileSize, isMegaWonder, isMultiTilePrimary } from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { recordDisasterLoss } from './disasterRecovery.ts';
import { startIncident } from './incidents.ts';
import { isRoadPassable } from './maritime.ts';
import { removeSkybridgesAt } from './cleanTech/skybridge.ts';
import { SEA_LEVEL_SURGE_CM, getSeaLevelSurgeProfile, isCoastalTileShielded } from './seaLevel.ts';
import { SEA_MIN_TILES } from './mapPresetLayouts.ts';
import { STORM_EDGE_SLACK, findShorelineTiles, isVulnerableLowlandTile, stormDistance } from './disasters.ts';
import { hpVisualCrossed } from './war/damageBucket.ts';
import { getCivStructureCounts } from './structureCensus.ts';
import { evacuationEconomyModifiers } from './evacuation.ts';

export const DISASTER_GRACE_TICKS = 36;
export const DISASTER_COOLDOWN_TICKS = 32;
export const DISASTER_CHANCE_PER_TICK = 1 / 55;
export const DISASTER_WARNING_TICKS = 3;
export const DISASTER_IMPACT_TICKS = 4;
export const DISASTER_RECOVERY_TICKS = 2;
/** Ticks of warning before impact. A hurricane gets about 16 seconds at normal speed, time to weigh the plans. */
export const DISASTER_WARNING_TICKS_BY_KIND: Record<TelegraphedDisasterKind, number> = {
  hurricane: 12,
  heatwave: DISASTER_WARNING_TICKS,
  blizzard: DISASTER_WARNING_TICKS,
  earthquake: DISASTER_WARNING_TICKS,
  tornado: 6,
  tsunami: 8,
};
const SECONDS_PER_TICK = 1.35;
/** A hurricane's storm cell before the high-sea bonus. */
const HURRICANE_STORM_RADIUS = 5.5;
/**
 * How far from a town the landfall search looks for open shore. The civ's own coast counts at any distance, so only a
 * civ with no sea shore of either kind gets no hurricanes.
 */
export const HURRICANE_SEARCH_RADIUS = 16;
/** A shore spot scoring at least this share of the best one can also be where the storm comes ashore. */
const HURRICANE_LANDFALL_BAND = 0.75;

export interface DisasterResponseOptionDef {
  id: DisasterResponseChoice;
  label: string;
  costGold: number;
  proSummary: string;
  conSummary: string;
}

export interface TelegraphedDisasterDef {
  kind: TelegraphedDisasterKind;
  title: string;
  icon: string;
  warningHeadline: string;
  impactHeadline: string;
  recoveryHeadline: string;
  choices: readonly [DisasterResponseOptionDef, DisasterResponseOptionDef, DisasterResponseOptionDef];
}

export const DISASTER_DEFS: Record<TelegraphedDisasterKind, TelegraphedDisasterDef> = {
  hurricane: {
    kind: 'hurricane',
    title: 'Coastal Hurricane',
    icon: '🌀',
    warningHeadline: 'A severe coastal hurricane is tracking toward your shoreline.',
    impactHeadline: 'Hurricane landfall! High winds and storm surge are hitting the coast.',
    recoveryHeadline: 'The hurricane has passed; floodwaters are receding and crews are clearing debris.',
    choices: [
      {
        id: 'fortify_evacuate',
        label: 'Pre-deploy Flood Barriers & Shut Coastal Plants',
        costGold: 25,
        proSummary: '-75% flood & storm damage; blocks substation outage cascade',
        conSummary: 'Costs 25🪙 and cuts coastal/port revenue by 40% during impact',
      },
      {
        id: 'emergency_drainage',
        label: 'Divert Canals & Mobilize Pump Crews',
        costGold: 15,
        proSummary: '-45% flood & storm damage',
        conSummary: 'Costs 15🪙 and trims coastal revenue by 20% during impact',
      },
      {
        id: 'keep_ports_open',
        label: 'Keep Ports & Plants Running',
        costGold: 0,
        proSummary: '0🪙 upfront and +10% emergency harbor/freight revenue',
        conSummary: 'Full storm surge and building damage on unshielded shore',
      },
    ],
  },
  heatwave: {
    kind: 'heatwave',
    title: 'Extreme Heatwave',
    icon: '🔥',
    warningHeadline: 'A dangerous heat dome is building over the region.',
    impactHeadline: 'Extreme heatwave! Air conditioning demand and water drawdown are spiking.',
    recoveryHeadline: 'Temperatures are cooling back toward seasonal norms.',
    choices: [
      {
        id: 'rolling_conservation',
        label: 'Cooling Centers & Industrial Conservation',
        costGold: 15,
        proSummary: '-25% peak power load and +6 resident health buffer',
        conSummary: 'Costs 15🪙 and trims industrial output by 20% during impact',
      },
      {
        id: 'water_rationing',
        label: 'Water Conservation & Park Shade',
        costGold: 10,
        proSummary: 'Halves summer water drawdown penalty and eases grid stress (-10% load)',
        conSummary: 'Costs 10🪙 and slows commercial footfall slightly (-8%)',
      },
      {
        id: 'full_grid_burn',
        label: 'Push Grid at Full Output',
        costGold: 0,
        proSummary: '0🪙 upfront; keeps 100% factory & commercial output',
        conSummary: '+25% peak power demand and -4 resident health during impact',
      },
    ],
  },
  blizzard: {
    kind: 'blizzard',
    title: 'Arctic Blizzard',
    icon: '❄️',
    warningHeadline: 'A deep polar front and heavy blizzard are approaching.',
    impactHeadline: 'Severe blizzard! Snowdrifts are slowing roads and straining heating grids.',
    recoveryHeadline: 'Skies are clearing; snowplows are reopening main corridors.',
    choices: [
      {
        id: 'plow_and_shelter',
        label: 'Snowplow Surge & Transit Priority',
        costGold: 20,
        proSummary: 'Halves blizzard road slowdown and protects resident health',
        conSummary: 'Costs 20🪙 and slows retail commerce by 15% during impact',
      },
      {
        id: 'district_heating_boost',
        label: 'Protect Utilities & District Heating',
        costGold: 15,
        proSummary: 'Shields power/water lines and boosts health (+4) during freeze',
        conSummary: 'Costs 15🪙 and leaves outer roads moderately slowed',
      },
      {
        id: 'keep_commerce_moving',
        label: 'Keep Arterials & Freight Open',
        costGold: 0,
        proSummary: '0🪙 upfront; preserves full commercial & freight trade',
        conSummary: 'Heavier road wear and -5% health / +15% power load during freeze',
      },
    ],
  },
  earthquake: {
    kind: 'earthquake',
    title: 'Faultline Earthquake',
    icon: '🫨',
    warningHeadline: 'Seismic sensors detect foreshocks along a fault line beneath your city!',
    impactHeadline: 'Major earthquake! Ground shaking is damaging unreinforced structures and utility lines.',
    recoveryHeadline: 'Main tremors have subsided; repair crews are inspecting damaged blocks and aftershocks.',
    choices: [
      {
        id: 'drop_cover_evacuate',
        label: 'Civil Defense Evacuations & Gas Shutoff',
        costGold: 35,
        proSummary: 'Protects resident health (+2 buffer) and halves quake fire ignitions',
        conSummary: 'Costs 35🪙 and slows commercial districts by 22% during shaking',
      },
      {
        id: 'emergency_brace',
        label: 'Emergency Structural & Grid Bracing',
        costGold: 75,
        proSummary: 'Prevents grid cascade and cuts structural HP damage & collapse risk by 40%',
        conSummary: 'Costs 75🪙 upfront for rapid shoring crews',
      },
      {
        id: 'keep_industry_running',
        label: 'Keep Factories & Freight Open',
        costGold: 0,
        proSummary: '0🪙 upfront; keeps industrial lines running (+5% output)',
        conSummary: 'Full structural collapse risk, grid cascade risk, and -5 resident health',
      },
    ],
  },
  tornado: {
    kind: 'tornado',
    title: 'Multi-Vortex Tornado',
    icon: '🌪️',
    warningHeadline: 'Doppler radar tracks a rotating supercell funnel bearing down on your city!',
    impactHeadline: 'Tornado touchdown! Damaging winds are tearing a narrow path across town.',
    recoveryHeadline: 'The funnel has lifted; emergency crews are clearing windfall debris.',
    choices: [
      {
        id: 'sound_sirens_shelter',
        label: 'Sound Sirens & Open Shelters',
        costGold: 20,
        proSummary: '-55% wind damage and strong resident safety buffer',
        conSummary: 'Costs 20🪙 and trims commercial/industrial output by 20%',
      },
      {
        id: 'tornado_spotters',
        label: 'Deploy Spotters & Utility Crews',
        costGold: 12,
        proSummary: '-30% wind damage and shields power relays',
        conSummary: 'Costs 12🪙 and modestly slows traffic',
      },
      {
        id: 'ride_out_twister',
        label: 'Ride Out the Squall',
        costGold: 0,
        proSummary: '0🪙 upfront; keeps commerce running normally',
        conSummary: 'Full funnel damage and higher casualty risk without evacuation',
      },
    ],
  },
  tsunami: {
    kind: 'tsunami',
    title: 'Coastal Tsunami',
    icon: '🌊',
    warningHeadline: 'Offshore tsunami buoys detect a fast-moving ocean surge heading for your bay!',
    impactHeadline: 'Tsunami wave impact! Storm walls are sweeping unshielded coastal lowlands.',
    recoveryHeadline: 'The surge has receded; crews are pumping flooded waterfront districts.',
    choices: [
      {
        id: 'coastal_evacuation',
        label: 'Coastal Evacuation & Harbor Lockdown',
        costGold: 30,
        proSummary: '-65% coastal surge casualties and blocks substation cascade',
        conSummary: 'Costs 30🪙 and halts port/coastal revenue by 40%',
      },
      {
        id: 'seawall_floodgates',
        label: 'Seal Floodgates & Pump Stations',
        costGold: 20,
        proSummary: '-45% flood depth and damage along seawalls and lowlands',
        conSummary: 'Costs 20🪙 and trims harbor revenue by 20%',
      },
      {
        id: 'stay_in_place',
        label: 'Stay in Place',
        costGold: 0,
        proSummary: '0🪙 upfront; keeps docks open',
        conSummary: 'Severe waterfront flooding and unmitigated surge risk',
      },
    ],
  },
};

const VALID_KINDS = new Set<TelegraphedDisasterKind>(['hurricane', 'heatwave', 'blizzard', 'earthquake', 'tornado', 'tsunami']);
const VALID_STAGES = new Set<TelegraphedDisasterStage>(['warning', 'impact', 'recovery']);
const VALID_CHOICES = new Set<DisasterResponseChoice>([
  'none',
  'fortify_evacuate',
  'keep_ports_open',
  'emergency_drainage',
  'rolling_conservation',
  'full_grid_burn',
  'water_rationing',
  'plow_and_shelter',
  'keep_commerce_moving',
  'district_heating_boost',
  'drop_cover_evacuate',
  'emergency_brace',
  'keep_industry_running',
  'sound_sirens_shelter',
  'tornado_spotters',
  'ride_out_twister',
  'coastal_evacuation',
  'seawall_floodgates',
  'stay_in_place',
]);

function disasterHashRoll(tick: number, salt: number): number {
  let h = (Math.imul(tick | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export function cloneTelegraphedDisaster(d: TelegraphedDisaster | null | undefined): TelegraphedDisaster | null {
  if (!d) return null;
  return {
    ...d,
    center: { x: d.center.x, y: d.center.y },
  };
}

export function sanitizeTelegraphedDisaster(raw: unknown): TelegraphedDisaster | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<TelegraphedDisaster>;
  if (!r.kind || !VALID_KINDS.has(r.kind)) return null;
  if (!r.stage || !VALID_STAGES.has(r.stage)) return null;
  if (!r.center || !Number.isFinite(r.center.x) || !Number.isFinite(r.center.y)) return null;
  const choice = r.chosenResponse && VALID_CHOICES.has(r.chosenResponse) ? r.chosenResponse : 'none';
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `dis-${r.kind}-0`,
    kind: r.kind,
    stage: r.stage,
    targetCivId: typeof r.targetCivId === 'number' && Number.isFinite(r.targetCivId) ? r.targetCivId : 1,
    center: { x: Math.round(r.center.x), y: Math.round(r.center.y) },
    ticksRemainingInStage: Math.max(0, Math.round(Number(r.ticksRemainingInStage ?? 1))),
    warningTicksTotal: Math.max(1, Math.round(Number(r.warningTicksTotal ?? DISASTER_WARNING_TICKS_BY_KIND[r.kind]))),
    impactTicksTotal: Math.max(1, Math.round(Number(r.impactTicksTotal ?? DISASTER_IMPACT_TICKS))),
    recoveryTicksTotal: Math.max(1, Math.round(Number(r.recoveryTicksTotal ?? DISASTER_RECOVERY_TICKS))),
    chosenResponse: choice,
    responseCostGold: Math.max(0, Number(r.responseCostGold ?? 0) || 0),
    startedTick: Math.max(0, Math.round(Number(r.startedTick ?? 0))),
    summary: typeof r.summary === 'string' ? r.summary : undefined,
  };
}

export interface ActiveDisasterModifiers {
  active: boolean;
  kind?: TelegraphedDisasterKind;
  stage?: TelegraphedDisasterStage;
  floodDamageMult: number;
  blockSubstationCascade: boolean;
  coastalIncomeMult: number;
  industrialOutputMult: number;
  commercialIncomeMult: number;
  powerDemandMult: number;
  waterDemandMult: number;
  healthDelta: number;
  trafficLoadBonus: number;
}

/** Counts completed Emergency Ops & Shelter hubs, Fire Aviation Bases, Broadcast Towers, Radars, Buoys & Shelters. */
export function countDisasterPrepBuildings(
  ctx: Partial<Pick<WorldContext, 'tiles'>>,
  civId: number
): { emergencyOps: number; fireAviation: number; broadcastTowers: number; radars: number; buoys: number; shelters: number } {
  const counts = getCivStructureCounts(ctx, civId, 100);
  return {
    emergencyOps: counts.get('emergency_ops_center') ?? 0,
    fireAviation: counts.get('fire_aviation_base') ?? 0,
    broadcastTowers: counts.get('broadcast_tower') ?? 0,
    radars: counts.get('early_warning_radar') ?? 0,
    buoys: counts.get('tsunami_buoy') ?? 0,
    shelters: counts.get('emergency_shelter') ?? 0,
  };
}

const NEUTRAL_MODS: ActiveDisasterModifiers = {
  active: false,
  floodDamageMult: 1,
  blockSubstationCascade: false,
  coastalIncomeMult: 1,
  industrialOutputMult: 1,
  commercialIncomeMult: 1,
  powerDemandMult: 1,
  waterDemandMult: 1,
  healthDelta: 0,
  trafficLoadBonus: 0,
};

/**
 * Returns active disaster modifiers for `civId`. Zero effect outside `impact` / `recovery`
 * or when `disasters` crisis toggle is off.
 */
export function getActiveDisasterModifiers(
  ctx: Pick<WorldContext, 'activeDisaster' | 'crisisSettings'> &
    Partial<Pick<WorldContext, 'seaLevelCm' | 'tiles'>>,
  civId: number
): ActiveDisasterModifiers {
  if (!isCrisisEnabled(ctx, 'disasters')) return NEUTRAL_MODS;
  const d = ctx.activeDisaster;
  if (!d || d.targetCivId !== civId) return NEUTRAL_MODS;
  if (d.stage === 'warning') return NEUTRAL_MODS;

  const prep = countDisasterPrepBuildings(ctx, civId);
  const opsDmgMult = prep.emergencyOps >= 2 ? 0.45 : prep.emergencyOps === 1 ? 0.65 : 1.0;
  const broadcastDmgMult = prep.broadcastTowers > 0 ? 0.85 : 1.0;

  const isRecovery = d.stage === 'recovery';
  const out: ActiveDisasterModifiers = {
    ...NEUTRAL_MODS,
    active: true,
    kind: d.kind,
    stage: d.stage,
  };

  if (d.kind === 'hurricane') {
    if (isRecovery) {
      out.floodDamageMult = 0.25 * opsDmgMult;
      out.coastalIncomeMult = 0.92;
      return out;
    }
    switch (d.chosenResponse) {
      case 'fortify_evacuate':
        out.floodDamageMult = 0.25;
        out.blockSubstationCascade = true;
        out.coastalIncomeMult = 0.6;
        break;
      case 'emergency_drainage':
        out.floodDamageMult = 0.55;
        out.coastalIncomeMult = 0.8;
        break;
      case 'keep_ports_open':
        out.floodDamageMult = 1.15;
        out.coastalIncomeMult = 1.1;
        break;
      default:
        out.floodDamageMult = 1.0;
        out.coastalIncomeMult = 0.9;
        break;
    }
    out.floodDamageMult = Number((out.floodDamageMult * opsDmgMult * broadcastDmgMult).toFixed(3));
    if (prep.emergencyOps > 0) out.blockSubstationCascade = true;
    return out;
  }

  if (d.kind === 'heatwave') {
    if (isRecovery) {
      out.powerDemandMult = 1.05;
      return out;
    }
    switch (d.chosenResponse) {
      case 'rolling_conservation':
        out.powerDemandMult = 0.75;
        out.industrialOutputMult = 0.8;
        out.healthDelta = 2;
        break;
      case 'water_rationing':
        out.powerDemandMult = 0.9;
        out.waterDemandMult = 0.75;
        out.commercialIncomeMult = 0.92;
        break;
      case 'full_grid_burn':
        out.powerDemandMult = 1.25;
        out.waterDemandMult = 1.2;
        out.healthDelta = -4;
        break;
      default:
        out.powerDemandMult = 1.18;
        out.waterDemandMult = 1.15;
        out.healthDelta = -2;
        break;
    }
    if (prep.emergencyOps > 0) {
      out.healthDelta += 2;
      out.powerDemandMult = Number((out.powerDemandMult * 0.9).toFixed(3));
    }
    return out;
  }

  if (d.kind === 'blizzard') {
    if (isRecovery) {
      out.trafficLoadBonus = 4;
      return out;
    }
    switch (d.chosenResponse) {
      case 'plow_and_shelter':
        out.commercialIncomeMult = 0.85;
        out.trafficLoadBonus = 5;
        out.healthDelta = 1;
        break;
      case 'district_heating_boost':
        out.powerDemandMult = 1.0;
        out.trafficLoadBonus = 10;
        out.blockSubstationCascade = true;
        out.healthDelta = 4;
        break;
      case 'keep_commerce_moving':
        out.powerDemandMult = 1.15;
        out.trafficLoadBonus = 16;
        out.healthDelta = -5;
        break;
      default:
        out.powerDemandMult = 1.1;
        out.trafficLoadBonus = 12;
        out.healthDelta = -3;
        break;
    }
    if (prep.emergencyOps > 0) {
      out.healthDelta += 2;
      out.blockSubstationCascade = true;
      out.trafficLoadBonus = Math.max(2, Math.round(out.trafficLoadBonus * 0.7));
    }
    return out;
  }

  if (d.kind === 'tornado') {
    if (isRecovery) {
      out.floodDamageMult = 0.2 * opsDmgMult;
      out.trafficLoadBonus = 3;
      return out;
    }
    switch (d.chosenResponse) {
      case 'sound_sirens_shelter':
        out.floodDamageMult = 0.45;
        out.commercialIncomeMult = 0.8;
        out.industrialOutputMult = 0.8;
        out.healthDelta = 2;
        break;
      case 'tornado_spotters':
        out.floodDamageMult = 0.7;
        out.blockSubstationCascade = true;
        out.trafficLoadBonus = 5;
        break;
      default:
        out.floodDamageMult = 1.0;
        out.healthDelta = -3;
        break;
    }
    out.floodDamageMult = Number((out.floodDamageMult * opsDmgMult * broadcastDmgMult).toFixed(3));
    return out;
  }

  if (d.kind === 'tsunami') {
    if (isRecovery) {
      out.floodDamageMult = 0.25 * opsDmgMult;
      out.coastalIncomeMult = 0.9;
      return out;
    }
    switch (d.chosenResponse) {
      case 'coastal_evacuation':
        out.floodDamageMult = 0.35;
        out.blockSubstationCascade = true;
        out.coastalIncomeMult = 0.6;
        out.healthDelta = 2;
        break;
      case 'seawall_floodgates':
        out.floodDamageMult = 0.55;
        out.coastalIncomeMult = 0.8;
        break;
      default:
        out.floodDamageMult = 1.1;
        out.healthDelta = -4;
        break;
    }
    out.floodDamageMult = Number((out.floodDamageMult * opsDmgMult * broadcastDmgMult).toFixed(3));
    return out;
  }

  // earthquake
  if (isRecovery) {
    out.trafficLoadBonus = 3;
    return out;
  }
  switch (d.chosenResponse) {
    case 'drop_cover_evacuate':
      out.commercialIncomeMult = 0.78;
      out.trafficLoadBonus = 6;
      out.healthDelta = 2;
      break;
    case 'emergency_brace':
      out.blockSubstationCascade = true;
      out.trafficLoadBonus = 8;
      out.healthDelta = 0;
      break;
    case 'keep_industry_running':
      out.industrialOutputMult = 1.05;
      out.trafficLoadBonus = 12;
      out.healthDelta = -5;
      break;
    default:
      out.trafficLoadBonus = 10;
      out.healthDelta = -3;
      break;
  }
  if (prep.emergencyOps > 0) {
    out.healthDelta += 2;
    out.blockSubstationCascade = true;
  }
  return out;
}

function hurricaneStormRadius(seaLevelCm: number): number {
  return HURRICANE_STORM_RADIUS + getSeaLevelSurgeProfile(seaLevelCm).radiusBonus;
}

/** Each of these shields its own tile, so a surge never damages one (isCoastalTileShielded). */
const FLOOD_DEFENCES: ReadonlySet<StructureType> = new Set([
  'seawall',
  'tidal_surge_barrier',
  'flood_dam',
  'quay',
  'canal',
  'canal_footbridge',
]);

/** A building or street of `civId` that a storm surge could damage if nothing shields it. */
function isSurgeTarget(t: Tile, civId: number): boolean {
  return t.ownerCivId === civId && t.structure !== 'none' && t.structure !== 'ruins' && !FLOOD_DEFENCES.has(t.structure);
}

const isWater = (t: Tile | undefined): t is Tile => t?.terrain === 'water' || t?.terrain === 'deep_water';

/**
 * Says whether a shore tile looks onto the sea: some water within reach belongs to a body of `SEA_MIN_TILES` or more,
 * the map's own line between a sea and a pond. Each body is only filled as far as that, and only once.
 */
function seaShoreTest(rows: Tile[][]): (shore: Tile) => boolean {
  const known = new Map<Tile, boolean>();
  const isSea = (start: Tile): boolean => {
    const cached = known.get(start);
    if (cached !== undefined) return cached;
    const body = new Set([start]);
    let sea = false;
    // a Set also walks what is added while it is being walked, so it is the flood fill's queue
    for (const t of body) {
      for (const n of [rows[t.y]?.[t.x - 1], rows[t.y]?.[t.x + 1], rows[t.y - 1]?.[t.x], rows[t.y + 1]?.[t.x]]) {
        if (!isWater(n)) continue;
        if (known.get(n)) sea = true;
        else body.add(n);
      }
      if (body.size >= SEA_MIN_TILES) sea = true;
      if (sea) break;
    }
    for (const t of body) known.set(t, sea);
    return sea;
  };
  return (shore) => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const n = rows[shore.y + dy]?.[shore.x + dx];
        if (isWater(n) && isSea(n)) return true;
      }
    }
    return false;
  };
}

/**
 * Where a hurricane would come ashore on `civId`'s coast: a low sea shore tile near one of its towns or on its own
 * land, favouring the stretch with the most buildings (unshielded ones count most). Null when there is no such shore.
 * Decided by the tick and the saved map alone, so a reloaded game gets the same spot.
 */
export function pickHurricaneLandfall(ctx: WorldContext, civId: number, tick: number): Coord | null {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) return null;
  const rows = ctx.tiles;
  const towns = civ.cities.length > 0 ? civ.cities : civ.capital ? [civ.capital] : [];
  const facesSea = seaShoreTest(rows);
  const shore = new Set<Tile>();
  for (const town of towns) {
    for (const t of findShorelineTiles(rows, town, HURRICANE_SEARCH_RADIUS)) {
      if ((t.ownerCivId === null || t.ownerCivId === civId) && facesSea(t)) shore.add(t);
    }
  }
  for (const row of rows) {
    for (const t of row) {
      if (t.ownerCivId === civId && isVulnerableLowlandTile(rows, t) && facesSea(t)) shore.add(t);
    }
  }
  if (shore.size === 0) return null;

  // Each building adds its weight to the spots whose storm would reach it. A whole coast can be hundreds of lots and
  // thousands of spots, too many to compare pair by pair.
  const radius = hurricaneStormRadius(ctx.seaLevelCm ?? 0);
  const reach = Math.floor(radius);
  const disc: Coord[] = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) if (Math.hypot(dx, dy) <= radius) disc.push({ x: dx, y: dy });
  }
  const scores = new Map<Tile, number>();
  for (const b of shore) {
    if (!isSurgeTarget(b, civId)) continue;
    const weight = isCoastalTileShielded(rows, b.x, b.y).protected ? 1 : 4;
    for (const o of disc) {
      const t = rows[b.y + o.y]?.[b.x + o.x];
      if (t && shore.has(t)) scores.set(t, (scores.get(t) ?? 0) + weight);
    }
  }
  let best = 0;
  const scored = [...shore].map((t) => {
    const score = scores.get(t) ?? 0;
    best = Math.max(best, score);
    return { t, score };
  });
  const band = scored.filter((s) => s.score >= best * HURRICANE_LANDFALL_BAND);
  const spot = band[Math.min(band.length - 1, Math.floor(disasterHashRoll(tick, 1301) * band.length))].t;
  return { x: spot.x, y: spot.y };
}

/** The target civ's buildings and streets in the path of this surge, by lot, split by whether a flood defence covers them. */
export function hurricaneExposure(ctx: WorldContext, d: TelegraphedDisaster): { exposed: number; shielded: number } {
  const rows = ctx.tiles;
  const seaCm = ctx.seaLevelCm ?? 0;
  const surge = getSeaLevelSurgeProfile(seaCm);
  const edge = hurricaneStormRadius(seaCm) + STORM_EDGE_SLACK;
  const wx = d.center.x + 0.5;
  const wy = d.center.y + 0.5;
  const span = Math.ceil(edge) + 1;
  let exposed = 0;
  let shielded = 0;
  for (let y = Math.max(0, d.center.y - span); y <= Math.min(rows.length - 1, d.center.y + span); y++) {
    for (let x = Math.max(0, d.center.x - span); x <= Math.min(rows[y].length - 1, d.center.x + span); x++) {
      const t = rows[y][x];
      if (!isSurgeTarget(t, d.targetCivId) || stormDistance(x, y, wx, wy) > edge) continue;
      if (!isVulnerableLowlandTile(rows, t, surge.reachBonus, seaCm >= SEA_LEVEL_SURGE_CM)) continue;
      if (isCoastalTileShielded(rows, x, y).protected) shielded++;
      else exposed++;
    }
  }
  return { exposed, shielded };
}

/** The warning card's line for `hurricaneExposure`. */
export function hurricaneExposureText({ exposed, shielded }: { exposed: number; shielded: number }): string {
  if (exposed + shielded === 0) return 'None of your buildings or streets are in its path.';
  return `In its path: ${exposed} exposed · ${shielded} shielded lots with buildings or streets. Lots behind seawalls, quays and flood dams count as shielded.`;
}

function pickSeasonDisasterKind(ctx: WorldContext, tick: number, civId: number): TelegraphedDisasterKind {
  const season = ctx.season;
  const climate = ctx.climate ?? 'temperate';
  const r = disasterHashRoll(tick, 907);
  if (ctx.activeScenario?.id === 'seismic_faultline' && r < 0.72) {
    return 'earthquake';
  }
  if (r < 0.18) return 'earthquake';
  // A hurricane or tsunami needs a coast to come ashore on; inland cities get weather hazards instead.
  const coastal = (): boolean => pickHurricaneLandfall(ctx, civId, tick) !== null;
  if (season === 'Winter' || climate === 'nordic') {
    if (r >= 0.88 && coastal()) return 'tsunami';
    return r < 0.74 || !coastal() ? 'blizzard' : 'hurricane';
  }
  if (season === 'Summer' || climate === 'arid') {
    if (r >= 0.84 && r < 0.94) return 'tornado';
    if (r >= 0.94 && coastal()) return 'tsunami';
    return r < 0.7 || !coastal() ? 'heatwave' : 'hurricane';
  }
  if (r >= 0.8 && r < 0.92) return 'tornado';
  if (r >= 0.92 && coastal()) return 'tsunami';
  if (r < 0.54) return coastal() ? 'hurricane' : r < 0.36 ? 'heatwave' : 'blizzard';
  return r < 0.8 ? 'heatwave' : 'blizzard';
}

function applyEarthquakeImpactTick(ctx: WorldContext, d: TelegraphedDisaster): void {
  if (!isCrisisEnabled(ctx, 'disasters')) return;
  const civ = ctx.getCiv(d.targetCivId);
  if (!civ || !civ.isAlive) return;
  const tiles = ctx.tiles;
  const tick = ctx.totalTicks ?? 0;
  const seismicCode = Boolean(civ.ordinances.seismic_code);
  const prep = countDisasterPrepBuildings(ctx, civ.id);
  const opsMult = prep.emergencyOps >= 2 ? 0.45 : prep.emergencyOps === 1 ? 0.65 : 1.0;
  const broadcastMult = prep.broadcastTowers > 0 ? 0.85 : 1.0;
  const fireAviationMult = prep.fireAviation > 0 ? 0.55 : 1.0;
  const braceMult = d.chosenResponse === 'emergency_brace' ? 0.6 : 1.0;
  const codeMult = seismicCode ? 0.5 : 1.0;
  const dmgMult = braceMult * codeMult * opsMult * broadcastMult;

  const radius = 10;
  const y0 = Math.max(0, d.center.y - radius);
  const y1 = Math.min(MAP_SIZE - 1, d.center.y + radius);
  const x0 = Math.max(0, d.center.x - radius);
  const x1 = Math.min(MAP_SIZE - 1, d.center.x + radius);

  let collapsedAny = false;
  let firesStarted = 0;

  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    for (let x = x0; x <= x1; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civ.id || t.buildProgress < 100) continue;
      const st = t.structure;
      if (
        st === 'none' ||
        st === 'ruins' ||
        st === 'park' ||
        st === 'canal' ||
        st === 'rail_track' ||
        st === 'town_hall' ||
        st === 'wonder' ||
        t.historic ||
        isMegaWonder(st) ||
        isRoadPassable(t) ||
        !isMultiTilePrimary(t)
      ) {
        continue;
      }

      const roll = disasterHashRoll(tick * 131 + x, y * 97 + 17);
      const hitChance = (t.level >= 3 ? 0.24 : t.level === 2 ? 0.16 : 0.1) * (d.chosenResponse === 'keep_industry_running' ? 1.15 : 1);
      if (roll >= hitChance) continue;

      const baseDmg = Math.max(12, Math.round((28 + (t.level ?? 1) * 14) * dmgMult));
      const beforeHp = t.hp;
      if (t.maxHp > 0 && t.hp > 0) {
        t.hp = Math.max(0, t.hp - baseDmg);
      }

      const collapseChance =
        (seismicCode ? 0.4 : 1.0) * (d.chosenResponse === 'emergency_brace' ? 0.6 : 1.0) * opsMult;
      if (t.hp <= 0) {
        if (disasterHashRoll(tick + 7, x * 31 + y) < collapseChance) {
          recordDisasterLoss(ctx, t, 'earthquake');
          const sz = getMultiTileSize(t);
          for (let dy = 0; dy < sz.h; dy++) {
            for (let dx = 0; dx < sz.w; dx++) {
              const sub = tiles[y + dy]?.[x + dx];
              if (!sub) continue;
              sub.structure = 'ruins';
              sub.excavated = true;
              sub.ruinArtifactSeed = undefined;
              sub.ruinKind = 'collapsed';
              sub.hp = 0;
              sub.maxHp = 0;
              sub.multiTileOrigin = null;
              sub.multiTileSize = null;
              sub.historic = false;
              sub.vacantSince = undefined;
              sub.adaptedFrom = undefined;
              sub.builtYear = undefined;
              sub.cemeteryUsed = undefined;
              sub.cemeteryTransferring = undefined;
              sub.cemeteryConsecrated = undefined;
              sub.hasEncampment = undefined;
              sub.hasSubwayStation = false;
              sub.elevatedDeck = undefined;
              sub.landfillFill = undefined;
              sub.parkStyle = undefined;
              sub.casinoTheme = undefined;
              sub.customCoaster = undefined;
              sub.underCanal = undefined;
              removeSkybridgesAt(ctx, sub.x, sub.y);
              ctx.markTileDirty?.(sub.x, sub.y);
            }
          }
          collapsedAny = true;
          continue;
        }
        // Reinforced or braced structure survived without collapsing: keep it above 0 HP.
        t.hp = Math.max(1, Math.round(t.maxHp * 0.12));
      }

      if (hpVisualCrossed(beforeHp, t.hp, t.maxHp)) {
        ctx.markTileDirty?.(x, y);
      }
      if (
        firesStarted < 1 &&
        !t.fireCoverage &&
        d.chosenResponse !== 'drop_cover_evacuate' &&
        (st === 'factory' || st === 'workshop' || st === 'warehouse' || st === 'market' || st === 'power_plant') &&
        disasterHashRoll(tick + 19, x * 13 + y) < 0.22 * codeMult * fireAviationMult
      ) {
        startIncident(ctx, 'fire', t, 1);
        firesStarted++;
      }
    }
  }

  if (collapsedAny) {
    ctx.recalculatePopAndCap();
  }
}

function spawnHurricaneStormCell(ctx: WorldContext, d: TelegraphedDisaster): void {
  const tick = ctx.totalTicks ?? 0;
  const duration = d.impactTicksTotal * SECONDS_PER_TICK;
  ctx.weather.push({
    id: ctx.nextId(),
    type: 'storm',
    x: d.center.x + 0.5,
    y: d.center.y + 0.5,
    vx: 0,
    vy: 0,
    radius: hurricaneStormRadius(ctx.seaLevelCm ?? 0),
    duration,
    maxDuration: duration,
    expiresAtTick: tick + d.impactTicksTotal,
  });
}

/**
 * Starts a telegraphed disaster immediately in the `warning` stage (used by natural triggers,
 * tests, and `window.__isoDebug.startTelegraphedDisaster`). A hurricane comes ashore at `pickHurricaneLandfall`
 * unless a centre is given; with no shore to hit, none starts.
 */
export function startTelegraphedDisaster(
  ctx: WorldContext,
  kind: TelegraphedDisasterKind,
  centerOpt?: Coord
): TelegraphedDisaster | null {
  if (!isCrisisEnabled(ctx, 'disasters')) return null;
  const civ = ctx.getCiv(ctx.chosenCivId) ?? ctx.civs.find((c) => c.isAlive);
  if (!civ || !civ.isAlive) return null;
  const tick = ctx.totalTicks ?? 0;
  const center =
    centerOpt ??
    (kind === 'hurricane' || kind === 'tsunami'
      ? pickHurricaneLandfall(ctx, civ.id, tick)
      : (civ.capital ?? civ.cities[0] ?? { x: 128, y: 128 }));
  if (!center) return null;
  const def = DISASTER_DEFS[kind];
  const surge = kind === 'hurricane' || kind === 'tsunami' ? getSeaLevelSurgeProfile(ctx.seaLevelCm ?? 0) : null;
  const prep = countDisasterPrepBuildings(ctx, civ.id);
  const radarBonus =
    kind === 'tornado'
      ? Math.min(8, prep.radars * 4)
      : kind === 'hurricane'
        ? Math.min(8, prep.radars * 3 + prep.buoys * 2)
        : kind === 'tsunami'
          ? Math.min(10, prep.buoys * 5 + prep.radars * 2)
          : kind === 'blizzard'
            ? Math.min(6, prep.radars * 3)
            : Math.min(4, prep.radars * 2);
  const warnTicks =
    DISASTER_WARNING_TICKS_BY_KIND[kind] +
    (prep.broadcastTowers > 0 ? 1 : 0) +
    radarBonus;
  const warnSourceNote =
    prep.buoys > 0 && (kind === 'tsunami' || kind === 'hurricane')
      ? ` (Buoy + Radar: +${radarBonus}t)`
      : prep.radars > 0
        ? ` (Radar: +${radarBonus}t)`
        : '';
  const created: TelegraphedDisaster = {
    id: `disaster-${kind}-${tick}`,
    kind,
    stage: 'warning',
    targetCivId: civ.id,
    center: { x: center.x, y: center.y },
    ticksRemainingInStage: warnTicks,
    warningTicksTotal: warnTicks,
    impactTicksTotal: DISASTER_IMPACT_TICKS,
    recoveryTicksTotal: DISASTER_RECOVERY_TICKS,
    chosenResponse: 'none',
    responseCostGold: 0,
    startedTick: tick,
    summary:
      surge && surge.surgeMult > 1
        ? `${def.warningHeadline} Elevated Sea Level amplifies Storm Surge: ${surge.label}!`
        : def.warningHeadline,
  };
  ctx.activeDisaster = created;
  ctx.addChronicle(
    `${def.icon} EARLY WARNING (${warnTicks} ticks${warnSourceNote}): ${def.title} approaching ${civ.name}${
      surge && surge.surgeMult > 1 ? ` [${surge.label}]` : ''
    }! Open Emergency Dispatch to choose a response.`,
    'warn',
    created.center
  );
  return created;
}

/**
 * Records the player's pre-impact decision during the `warning` stage.
 */
export function chooseDisasterResponse(
  ctx: WorldContext,
  choice: DisasterResponseChoice
): { ok: boolean; message: string } {
  if (!isCrisisEnabled(ctx, 'disasters')) {
    return { ok: false, message: 'Disasters are disabled in Crisis Settings.' };
  }
  const d = ctx.activeDisaster;
  if (!d) return { ok: false, message: 'No incoming disaster forecast is active.' };
  if (d.stage !== 'warning') {
    return { ok: false, message: 'Preparations can only be changed during the early warning stage.' };
  }
  const def = DISASTER_DEFS[d.kind];
  const opt = def.choices.find((c) => c.id === choice);
  if (!opt) return { ok: false, message: 'Invalid response choice for this disaster.' };

  const civ = ctx.getCiv(d.targetCivId);
  if (!civ || !civ.isAlive) return { ok: false, message: 'Target city is inactive.' };

  if (d.chosenResponse === choice) {
    return { ok: true, message: `${opt.label} is already active.` };
  }

  // Refund any prior warning-stage pick if the player revises their plan before impact.
  const priorCost = d.responseCostGold ?? 0;
  const netGold = opt.costGold - priorCost;
  if (!ctx.infiniteMana && netGold > 0 && civ.gold < netGold) {
    return { ok: false, message: `Need ${netGold}🪙 Gold for "${opt.label}".` };
  }
  if (!ctx.infiniteMana) {
    civ.gold = Math.max(0, civ.gold - netGold);
  }

  d.chosenResponse = opt.id;
  d.responseCostGold = ctx.infiniteMana ? 0 : opt.costGold;
  ctx.addChronicle(
    `${def.icon} Emergency Plan Set: ${opt.label} (${opt.proSummary}).`,
    'info',
    d.center
  );
  return { ok: true, message: `Prepared: ${opt.label}.` };
}

/**
 * Advances active telegraphed disasters (`warning` -> `impact` -> `recovery` -> cleared)
 * and periodically spawns new forecasts when `disasters` is enabled.
 */
function spawnTornadoCell(ctx: WorldContext, d: TelegraphedDisaster): void {
  const tick = ctx.totalTicks ?? 0;
  const duration = d.impactTicksTotal * SECONDS_PER_TICK + 4;
  const vx = (disasterHashRoll(tick, 733) - 0.5) * 1.1 || 0.6;
  const vy = (disasterHashRoll(tick, 739) - 0.5) * 0.9 || 0.4;
  ctx.weather.push({
    id: ctx.nextId(),
    type: 'tornado',
    x: d.center.x + 0.5,
    y: d.center.y + 0.5,
    vx,
    vy,
    radius: 2.6,
    duration,
    maxDuration: duration,
    expiresAtTick: tick + d.impactTicksTotal,
  });
}

function applyTornadoImpactTick(ctx: WorldContext, d: TelegraphedDisaster): void {
  if (!isCrisisEnabled(ctx, 'disasters')) return;
  const civ = ctx.getCiv(d.targetCivId);
  if (!civ || !civ.isAlive) return;
  const prep = countDisasterPrepBuildings(ctx, civ.id);
  const opsMult = prep.emergencyOps >= 2 ? 0.45 : prep.emergencyOps === 1 ? 0.65 : 1.0;
  const choiceMult = d.chosenResponse === 'sound_sirens_shelter' ? 0.45 : d.chosenResponse === 'tornado_spotters' ? 0.7 : 1.0;
  const evacMult = evacuationEconomyModifiers(ctx, civ).healthDrainMult;
  const dmgMult = opsMult * choiceMult * evacMult;
  const tick = ctx.totalTicks ?? 0;
  const radius = 5;
  for (let y = Math.max(0, d.center.y - radius); y <= Math.min(MAP_SIZE - 1, d.center.y + radius); y++) {
    for (let x = Math.max(0, d.center.x - radius); x <= Math.min(MAP_SIZE - 1, d.center.x + radius); x++) {
      const t = ctx.tiles[y]?.[x];
      if (!t || t.ownerCivId !== civ.id || t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
      if (t.structure === 'none' || t.structure === 'ruins' || t.structure === 'emergency_shelter' || isRoadPassable(t) || t.historic) continue;
      if (disasterHashRoll(tick * 71 + x, y * 43 + 11) > 0.22) continue;
      if (t.maxHp > 0 && t.hp > 0) {
        const before = t.hp;
        t.hp = Math.max(Math.round(t.maxHp * 0.15), t.hp - Math.max(8, Math.round(24 * dmgMult)));
        if (hpVisualCrossed(before, t.hp, t.maxHp)) ctx.markTileDirty?.(x, y);
      }
    }
  }
}

function applyTsunamiImpactTick(ctx: WorldContext, d: TelegraphedDisaster): void {
  if (!isCrisisEnabled(ctx, 'disasters')) return;
  const civ = ctx.getCiv(d.targetCivId);
  if (!civ || !civ.isAlive) return;
  const prep = countDisasterPrepBuildings(ctx, civ.id);
  const opsMult = prep.emergencyOps >= 2 ? 0.5 : prep.emergencyOps === 1 ? 0.7 : 1.0;
  const choiceMult = d.chosenResponse === 'coastal_evacuation' ? 0.4 : d.chosenResponse === 'seawall_floodgates' ? 0.55 : 1.0;
  const buoyMult = prep.buoys > 0 ? 0.85 : 1.0;
  const radius = 5;
  for (let y = Math.max(0, d.center.y - radius); y <= Math.min(MAP_SIZE - 1, d.center.y + radius); y++) {
    for (let x = Math.max(0, d.center.x - radius); x <= Math.min(MAP_SIZE - 1, d.center.x + radius); x++) {
      const t = ctx.tiles[y]?.[x];
      if (!t || t.ownerCivId !== civ.id || t.elevation > 1 || t.elevation <= 0) continue;
      if (isCoastalTileShielded(ctx.tiles, x, y).protected) continue;
      if ((t.floodTimer ?? 0) < 5) {
        t.floodTimer = 5;
        ctx.markTileDirty?.(x, y);
      }
      if (t.structure !== 'none' && t.structure !== 'ruins' && t.structure !== 'emergency_shelter' && !isRoadPassable(t) && t.maxHp > 0 && t.hp > 0) {
        const before = t.hp;
        t.hp = Math.max(Math.round(t.maxHp * 0.12), t.hp - Math.max(6, Math.round(18 * opsMult * choiceMult * buoyMult)));
        if (hpVisualCrossed(before, t.hp, t.maxHp)) ctx.markTileDirty?.(x, y);
      }
    }
  }
}

export function stepTelegraphedDisasterTick(ctx: WorldContext): void {
  if (!isCrisisEnabled(ctx, 'disasters')) {
    ctx.activeDisaster = null;
    return;
  }

  const tick = ctx.totalTicks ?? 0;
  const active = ctx.activeDisaster;
  if (active) {
    const def = DISASTER_DEFS[active.kind];
    if (active.stage === 'impact' && active.kind === 'earthquake') {
      applyEarthquakeImpactTick(ctx, active);
    } else if (active.stage === 'impact' && active.kind === 'tornado') {
      applyTornadoImpactTick(ctx, active);
    } else if (active.stage === 'impact' && active.kind === 'tsunami') {
      applyTsunamiImpactTick(ctx, active);
    }
    active.ticksRemainingInStage = Math.max(0, active.ticksRemainingInStage - 1);
    if (active.ticksRemainingInStage > 0) return;

    if (active.stage === 'warning') {
      active.stage = 'impact';
      active.ticksRemainingInStage = active.impactTicksTotal;
      const surge = active.kind === 'hurricane' ? getSeaLevelSurgeProfile(ctx.seaLevelCm ?? 0) : null;
      active.summary =
        surge && surge.surgeMult > 1
          ? `${def.impactHeadline} Compound Storm Surge active: ${surge.label}!`
          : def.impactHeadline;
      if (active.kind === 'hurricane') {
        spawnHurricaneStormCell(ctx, active);
        ctx.spawnEffect({
          type: 'shockwave',
          x: active.center.x + 0.5,
          y: active.center.y + 0.5,
          timer: 1.8,
          maxTimer: 1.8,
          color: '#38bdf8',
          label: '🌀 Hurricane Landfall',
        });
      } else if (active.kind === 'heatwave') {
        ctx.spawnEffect({
          type: 'steam',
          x: active.center.x + 0.5,
          y: active.center.y + 0.5,
          timer: 1.8,
          maxTimer: 1.8,
          color: '#fb923c',
          label: '🔥 Heat Dome',
        });
      } else if (active.kind === 'earthquake') {
        ctx.spawnEffect({
          type: 'shockwave',
          x: active.center.x + 0.5,
          y: active.center.y + 0.5,
          timer: 2.0,
          maxTimer: 2.0,
          color: '#f59e0b',
          label: '🫨 Seismic Quake',
        });
      } else if (active.kind === 'tornado') {
        spawnTornadoCell(ctx, active);
        ctx.spawnEffect({
          type: 'shockwave',
          x: active.center.x + 0.5,
          y: active.center.y + 0.5,
          timer: 1.8,
          maxTimer: 1.8,
          color: '#cbd5e1',
          label: '🌪️ Tornado Touchdown',
        });
      } else if (active.kind === 'tsunami') {
        applyTsunamiImpactTick(ctx, active);
        ctx.spawnEffect({
          type: 'shockwave',
          x: active.center.x + 0.5,
          y: active.center.y + 0.5,
          timer: 2.2,
          maxTimer: 2.2,
          color: '#0ea5e9',
          label: '🌊 Tsunami Surge',
        });
      } else {
        ctx.spawnEffect({
          type: 'spark',
          x: active.center.x + 0.5,
          y: active.center.y + 0.5,
          timer: 1.8,
          maxTimer: 1.8,
          color: '#bae6fd',
          label: '❄️ Blizzard Front',
        });
      }
      ctx.addChronicle(
        `${def.icon} ${def.title.toUpperCase()} IMPACT: ${active.summary}`,
        'urgent',
        active.center
      );
      return;
    }

    if (active.stage === 'impact') {
      active.stage = 'recovery';
      active.ticksRemainingInStage = active.recoveryTicksTotal;
      active.summary = def.recoveryHeadline;
      ctx.addChronicle(
        `${def.icon} ${def.title} weakening — ${def.recoveryHeadline}`,
        'info',
        active.center
      );
      return;
    }

    // Recovery complete — also stand down any active evacuation automatically
    const targetCiv = ctx.getCiv(active.targetCivId);
    if (targetCiv) {
      if (active.kind === 'earthquake') {
        targetCiv.earthquakesSurvived = (targetCiv.earthquakesSurvived ?? 0) + 1;
      }
      if (targetCiv.evacuationActive) {
        targetCiv.evacuationActive = false;
        ctx.addChronicle('✅ All Clear: Evacuation lifted after disaster recovery.', 'good', active.center);
      }
    }
    ctx.activeDisaster = null;
    ctx.lastDisasterEndTick = tick;
    ctx.addChronicle(
      `🌤️ ${def.title} recovery complete: city operations are back to normal.`,
      'good',
      active.center
    );
    return;
  }

  const graceTicks = ctx.activeScenario?.id === 'seismic_faultline' ? 12 : DISASTER_GRACE_TICKS;
  if (tick < graceTicks) return;
  if (ctx.lastDisasterEndTick !== undefined && tick - ctx.lastDisasterEndTick < DISASTER_COOLDOWN_TICKS) {
    return;
  }
  const chosen: Civilization | undefined = ctx.getCiv(ctx.chosenCivId);
  if (!chosen || !chosen.isAlive || chosen.population < 40) return;
  const chance = ctx.activeScenario?.id === 'seismic_faultline' && (chosen.earthquakesSurvived ?? 0) === 0 ? 0.14 : DISASTER_CHANCE_PER_TICK;
  if (disasterHashRoll(tick, 419) >= chance) return;

  const kind = pickSeasonDisasterKind(ctx, tick, chosen.id);
  startTelegraphedDisaster(ctx, kind);
}
