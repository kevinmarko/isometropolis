/**
 * Citizen "Follow & Life Story" Inspector.
 *
 * Clicking a commuter, hunter, fishing boat, freight driver, or pedestrian opens their
 * personal story: deterministic name, role, Home & Workplace (with clickable map coordinates),
 * live route/activity, and their top real-sim complaint or praise derived from local tiles,
 * districts, housing pressure, traffic, utilities, and resource deposits.
 */
import {
  MAP_SIZE,
  type CitizenLifeStory,
  type Coord,
  type DistrictNeighborhoodReport,
  type StructureType,
  type Tile,
  type UnitAgent,
  type WorldContext,
} from '../types.ts';
import { getStructureZoneCategory, STRUCTURE_DEFS } from './constants.ts';
import { getDistrictForTile } from './districts.ts';
import { boatOriginDock, FISH_TILE_FULL, fishStock, isFishShoal, shoalsInReach } from './fishing.ts';
import { habitatCount, herdCap, HUNT_RANGE } from './hunting.ts';
import { hasRefinedFuelSupply } from './businessEcosystem.ts';
import { DISASTER_DEFS } from './telegraphedDisasters.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { prettyKind } from '../render3d/dynamicPicker.ts';

const FIRST_NAMES = [
  'Elena', 'Marcus', 'Tessa', 'Julian', 'Nadia', 'Soren', 'Clara', 'Mateo',
  'Hana', 'Devon', 'Priya', 'Lucas', 'Mina', 'Theo', 'Aisha', 'Rowan',
  'Kieran', 'Nora', 'Darius', 'Linnea', 'Tomas', 'Zoe', 'Gideon', 'Yuki',
] as const;

const LAST_NAMES = [
  'Vance', 'Solis', 'Kestrel', 'Moretti', 'Lindqvist', 'Okafor', 'Chen', 'Mercer',
  'Kowalski', 'Alvarez', 'Sato', 'Bramwell', 'Haddad', 'Novak', 'Reyes', 'Fisk',
] as const;

function hashIndex(seed: number, mod: number): number {
  let h = Math.imul(seed | 0, 2654435761) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return h % mod;
}

function citizenNameFor(seed: number): string {
  const first = FIRST_NAMES[hashIndex(seed + 17, FIRST_NAMES.length)];
  const last = LAST_NAMES[hashIndex(seed * 31 + 7, LAST_NAMES.length)];
  return `${first} ${last}`;
}

function clampCoord(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(v)));
}

function isResidentialBuilding(st: StructureType): boolean {
  return st === 'house' || st === 'townhouse' || st === 'villa' || st === 'apartment' || st === 'loft_apartments' || st === 'eco_arcology';
}

function isWorkplaceBuilding(st: StructureType): boolean {
  if (st === 'none' || st === 'ruins' || st === 'road' || st === 'bridge' || st === 'rail_track' || st === 'canal') {
    return false;
  }
  const cat = getStructureZoneCategory(st);
  if (cat === 'commercial' || cat === 'industrial' || cat === 'mixed') return true;
  return (
    st === 'town_hall' ||
    st === 'university' ||
    st === 'high_school' ||
    st === 'school' ||
    st === 'hospital' ||
    st === 'dock' ||
    st === 'cargo_seaport' ||
    st === 'cargo_quay' ||
    st === 'hunting_lodge'
  );
}

function findNearestMatchingTile(
  tiles: Tile[][],
  cx: number,
  cy: number,
  civId: number | null,
  radius: number,
  pred: (t: Tile) => boolean
): Tile | null {
  let best: Tile | null = null;
  let bestD = Infinity;
  const minY = Math.max(0, cy - radius);
  const maxY = Math.min(MAP_SIZE - 1, cy + radius);
  const minX = Math.max(0, cx - radius);
  const maxX = Math.min(MAP_SIZE - 1, cx + radius);
  for (let y = minY; y <= maxY; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = minX; x <= maxX; x++) {
      const t = row[x];
      if (!t || t.buildProgress < 80) continue;
      if (civId !== null && t.ownerCivId !== civId) continue;
      if (!pred(t)) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d < bestD) {
        best = t;
        bestD = d;
      }
    }
  }
  return best;
}

function describePlace(
  state: WorldContext,
  tile: Tile | undefined,
  fallbackCoord: Coord | null,
  fallbackLabel: string
): { label: string; coord: Coord | null } {
  if (!tile) {
    return {
      label: fallbackCoord ? `${fallbackLabel} (${fallbackCoord.x}, ${fallbackCoord.y})` : fallbackLabel,
      coord: fallbackCoord,
    };
  }
  const stName =
    tile.structure !== 'none' && STRUCTURE_DEFS[tile.structure]
      ? STRUCTURE_DEFS[tile.structure].label
      : fallbackLabel;
  const dist = getDistrictForTile(state, tile);
  const ward = dist ? ` in ${dist.name}` : '';
  return {
    label: `${stName}${ward} (${tile.x}, ${tile.y})`,
    coord: { x: tile.x, y: tile.y },
  };
}

function districtReportForTile(
  state: WorldContext,
  civId: number | null,
  tile: Tile | undefined
): DistrictNeighborhoodReport | undefined {
  if (!tile || tile.districtId === null || tile.districtId === undefined || civId === null) return undefined;
  const civ = state.getCiv(civId);
  return civ?.neighborhoodReport?.districtReports.find((r) => r.districtId === tile.districtId);
}

interface FeedbackPick {
  kind: 'complaint' | 'praise';
  title: string;
  detail: string;
  tip?: string;
}

function evaluateLocalFeedback(
  state: WorldContext,
  civId: number | null,
  curTile: Tile | undefined,
  homeTile: Tile | undefined,
  workTile: Tile | undefined,
  roleExtra?: { hunterNoWild?: boolean; boatNoShoal?: boolean; portBlockaded?: boolean }
): FeedbackPick {
  if (roleExtra?.portBlockaded) {
    return {
      kind: 'complaint',
      title: 'Harbor Blockade Halted Routes',
      detail: 'Enemy warships or patrols are blockading our home port.',
      tip: 'Clear enemy vessels around the harbor or build an inland warehouse.',
    };
  }
  if (roleExtra?.hunterNoWild) {
    return {
      kind: 'complaint',
      title: 'Too Little Wild Country Around Lodge',
      detail: 'Urban sprawl near this Hunting Lodge leaves almost no open forest or meadow for deer.',
      tip: 'Keep open woods and meadows around the lodge or build another lodge on the wild frontier.',
    };
  }
  if (roleExtra?.boatNoShoal) {
    return {
      kind: 'complaint',
      title: 'No Fish Shoal Within Reach',
      detail: 'There is no active fish shoal along clear water from this dock right now.',
      tip: 'Check the Resources map layer (key 3) for teal fish shoals and build a Harbor Dock nearby.',
    };
  }

  const checkTiles = [homeTile, workTile, curTile].filter((t): t is Tile => Boolean(t));
  for (const t of checkTiles) {
    if (t.missingUtility === 'power') {
      return {
        kind: 'complaint',
        title: 'Power Outage at Home or Work',
        detail: `No grid electricity is reaching (${t.x}, ${t.y}).`,
        tip: 'Build a clean power source or Substation within wireless reach.',
      };
    }
    if (t.missingUtility === 'water') {
      return {
        kind: 'complaint',
        title: 'Low Water Pressure',
        detail: `Tap water pressure is failing around (${t.x}, ${t.y}).`,
        tip: 'Add a Water Pump, Water Tower, or Water Pipe nearby.',
      };
    }
  }

  const homeDistRep = districtReportForTile(state, civId, homeTile ?? curTile);
  const dis = state.activeDisaster;
  if (dis && isCrisisEnabled(state, 'disasters') && dis.targetCivId === civId) {
    const dDef = DISASTER_DEFS[dis.kind];
    if (dis.stage === 'warning' && dis.chosenResponse === 'none') {
      return {
        kind: 'complaint',
        title: `${dDef.icon} Bracing for ${dDef.title} (No Plan Set)`,
        detail: `${dDef.warningHeadline} Impact in ${dis.ticksRemainingInStage} tick(s).`,
        tip: 'Click the Disaster Warning pill or open Emergency Dispatch to choose preparations before landfall.',
      };
    }
    if (dis.stage === 'impact') {
      const mitigated =
        dis.chosenResponse === 'fortify_evacuate' ||
        dis.chosenResponse === 'emergency_drainage' ||
        dis.chosenResponse === 'rolling_conservation' ||
        dis.chosenResponse === 'water_rationing' ||
        dis.chosenResponse === 'plow_and_shelter' ||
        dis.chosenResponse === 'district_heating_boost' ||
        dis.chosenResponse === 'drop_cover_evacuate' ||
        dis.chosenResponse === 'emergency_brace';
      if (mitigated) {
        return {
          kind: 'praise',
          title: `${dDef.icon} Sheltered Through ${dDef.title}`,
          detail: 'Emergency preparations are shielding our neighborhood during peak impact.',
        };
      }
      return {
        kind: 'complaint',
        title: `${dDef.icon} Exposed to ${dDef.title} Impact`,
        detail: `${dDef.impactHeadline}`,
        tip: 'Next forecast, pre-deploy flood barriers, seismic bracing, conservation, or plow crews during the warning window.',
      };
    }
  }
  if (homeDistRep && ((homeDistRep.housingPressurePct ?? 0) >= 62 || homeDistRep.status === 'affordability_squeeze')) {
    return {
      kind: 'complaint',
      title: `Rising Housing Pressure (${homeDistRep.housingPressurePct ?? 65}%)`,
      detail: `Land values in ${homeDistRep.districtName} are pricing out everyday workers.`,
      tip: 'Zone multi-family apartments, boost transit access, or enable Inclusionary Zoning.',
    };
  }

  if (curTile && ((curTile.trafficLoad ?? 0) >= 70 || (curTile.bottleneckDelaySec ?? 0) >= 18)) {
    return {
      kind: 'complaint',
      title: `Gridlocked Corridor (${curTile.trafficLoad ?? 75}% Load)`,
      detail: `Heavy congestion near (${curTile.x}, ${curTile.y}) is stretching daily travel times.`,
      tip: 'Widen the road, add a Bus/Tram stop, or connect a parallel route.',
    };
  }

  const pollTile = homeTile ?? curTile;
  if (pollTile && (pollTile.pollution ?? 0) >= 48) {
    return {
      kind: 'complaint',
      title: `Heavy Smog Nearby (${Math.round(pollTile.pollution ?? 0)} AQI)`,
      detail: `Industrial emissions or traffic smog are drifting over (${pollTile.x}, ${pollTile.y}).`,
      tip: 'Plant parks, enact Eco-Scrubber Mandate, or replace fossil plants with renewables.',
    };
  }

  if (pollTile && pollTile.ownerCivId !== null && (pollTile.crimeRisk ?? 0) >= 55) {
    return {
      kind: 'complaint',
      title: 'Neighborhood Feels Unsafe',
      detail: `Crime risk is elevated around (${pollTile.x}, ${pollTile.y}).`,
      tip: 'Place a Police Precinct nearby to restore safety coverage.',
    };
  }

  // Positive highlights
  const civ = civId !== null ? state.getCiv(civId) : undefined;
  if (homeDistRep?.emergentTraits && homeDistRep.emergentTraits.length > 0) {
    const tr = homeDistRep.emergentTraits[0];
    return {
      kind: 'praise',
      title: `Proud of ${homeDistRep.districtName} (${tr.icon} ${tr.label})`,
      detail: `${tr.proSummary}.`,
    };
  }
  if ((civ?.festivalTimer ?? 0) > 0) {
    return {
      kind: 'praise',
      title: 'City Street Festival Spirits High',
      detail: 'Neighbors are enjoying live music, food stalls, and bustling plazas across town.',
    };
  }
  if (curTile && (curTile.transitCoverage ?? 0) >= 55) {
    return {
      kind: 'praise',
      title: 'Smooth Transit & Short Commute',
      detail: `Frequent service keeps travel around (${curTile.x}, ${curTile.y}) fast and reliable.`,
    };
  }
  return {
    kind: 'praise',
    title: 'Clean Air & Steady Livelihood',
    detail: 'Streets are clear, services are holding steady, and work is within reach.',
  };
}

function moodFromFeedback(fb: FeedbackPick): { emoji: string; label: string } {
  if (fb.kind === 'praise') return { emoji: '😊', label: 'Content' };
  if (fb.title.includes('Outage') || fb.title.includes('Blockade')) return { emoji: '😟', label: 'Disrupted' };
  return { emoji: '😤', label: 'Frustrated' };
}

/**
 * Pure helper mapping normalized simulation `dayTime` (`0..1`) and optional unit role
 * to a role-aware "Day in the Life" schedule phase badge.
 */
export function computeCitizenDayPhase(dayTime: number, role?: string): string {
  const wrapped = ((Number.isFinite(dayTime) ? dayTime : 0.28) % 1 + 1) % 1;
  const isFreight = role === 'freight_truck' || role === 'cargo_ship' || role === 'freight_train';

  if (wrapped >= 0.10 && wrapped < 0.24) {
    if (role === 'hunter') return '🌅 Dawn Track';
    if (role === 'boat') return '🌅 Early Cast';
    if (isFreight) return '🌅 Morning Dispatch';
    return '🌅 Morning Commute';
  }
  if (wrapped >= 0.24 && wrapped < 0.58) {
    if (role === 'hunter') return '🏹 Field Hunt';
    if (role === 'boat') return '⛵ Open-Water Haul';
    if (isFreight) return '📦 Midday Freight';
    return '💼 Midday Shift';
  }
  if (wrapped >= 0.58 && wrapped < 0.68) {
    if (role === 'hunter') return '🏹 Dusk Stalk';
    if (role === 'boat') return '⛵ Return Tide';
    if (isFreight) return '📦 Afternoon Drop-Off';
    return '🛍️ Afternoon Errands';
  }
  if (wrapped >= 0.68 && wrapped < 0.84) {
    if (role === 'hunter') return '🌇 Lodge Return';
    if (role === 'boat') return '🌇 Harbor Landing';
    if (isFreight) return '🌇 Evening Freight Run';
    return '🌇 Evening Rush Home';
  }
  if (role === 'hunter') return '🌙 Campfire Rest';
  if (role === 'boat') return '🌙 Moored at Dock';
  if (isFreight) return '🌙 Overnight Hauling';
  return '🌙 Night Shift & Leisure';
}

/**
 * Pure helper estimating trip duration in minutes from Manhattan distance, current-tile
 * congestion/delays, walking/speed modifiers, and transit priority coverage.
 * Always returns an integer clamped strictly to `[3, 95]`.
 */
export function estimateCommuteMinutes(
  homeCoord: Coord | null,
  workCoord: Coord | null,
  curTile: Tile | undefined,
  opts?: { onTransitLine?: boolean; isWalker?: boolean; speed?: number }
): number {
  const rawDist =
    homeCoord && workCoord
      ? Math.abs(homeCoord.x - workCoord.x) + Math.abs(homeCoord.y - workCoord.y)
      : 8;
  const dist = rawDist > 0 ? rawDist : 8;
  let minutes = dist * 1.6 + 4;
  if (opts?.isWalker) {
    minutes *= 1.18;
  } else if (opts?.speed !== undefined && Number.isFinite(opts.speed) && opts.speed > 0) {
    minutes *= Math.max(0.85, Math.min(1.15, 3.2 / opts.speed));
  }
  const trafficLoad = curTile?.trafficLoad ?? 0;
  const delaySec = curTile?.bottleneckDelaySec ?? 0;
  minutes += Math.max(0, trafficLoad - 40) * 0.25 + delaySec * 0.45;
  const transitCov = curTile?.transitCoverage ?? 0;
  if (opts?.onTransitLine || transitCov >= 55) {
    minutes *= 0.72;
  }
  return Math.max(3, Math.min(95, Math.round(minutes)));
}

/**
 * Pure helper scanning `curTile` and a square neighborhood of `radius` tiles (clamped to `MAP_SIZE`)
 * for the worst congested road, bridge, or roundabout corridor.
 */
export function detectCommuteBottleneck(
  state: WorldContext,
  curTile: Tile | undefined,
  radius = 4
): { coord: Coord; label: string } | null {
  if (!curTile) return null;
  const r = Math.max(0, Math.floor(radius));
  const isCorridor = (t: Tile): boolean =>
    t.structure === 'road' || t.structure === 'bridge' || t.structure === 'roundabout';
  const isCongested = (t: Tile): boolean =>
    (t.trafficLoad ?? 0) >= 65 || (t.bottleneckDelaySec ?? 0) >= 12;
  const scoreOf = (t: Tile): number =>
    (t.trafficLoad ?? 0) + (t.bottleneckDelaySec ?? 0) * 2;

  let best: Tile | null = null;
  let bestScore = -Infinity;

  if (isCorridor(curTile) && isCongested(curTile)) {
    best = curTile;
    bestScore = scoreOf(curTile);
  }

  const minY = Math.max(0, curTile.y - r);
  const maxY = Math.min(MAP_SIZE - 1, curTile.y + r);
  const minX = Math.max(0, curTile.x - r);
  const maxX = Math.min(MAP_SIZE - 1, curTile.x + r);
  for (let y = minY; y <= maxY; y++) {
    const row = state.tiles[y];
    if (!row) continue;
    for (let x = minX; x <= maxX; x++) {
      const t = row[x];
      if (!t || !isCorridor(t) || !isCongested(t)) continue;
      const sc = scoreOf(t);
      if (sc > bestScore) {
        best = t;
        bestScore = sc;
      }
    }
  }

  if (!best) return null;
  const stLabel =
    best.structure === 'bridge'
      ? 'Bridge'
      : best.structure === 'roundabout'
        ? 'Roundabout'
        : 'Road';
  return {
    coord: { x: best.x, y: best.y },
    label: `Congested ${stLabel} (${Math.round(best.trafficLoad ?? 0)}% load)`,
  };
}

function transitBadgeForUnit(u: UnitAgent, hasLine: boolean): string {
  if (u.role === 'hunter') return '🏹 Hunting';
  if (u.role === 'boat') return '⛵ Fishing Boat';
  if (u.role === 'train' || u.role === 'freight_train') return '🚆 Rail';
  if (u.role === 'freight_truck') return '🚚 Freight';
  if (u.role === 'cargo_ship') return '🚢 Cargo Ship';
  if (u.role === 'ferry' || u.role === 'water_taxi') return '⛴️ Ferry';
  if (u.role === 'bus' || u.role === 'tram') return hasLine ? '🚌 Transit Line' : '🚌 Bus';
  if (hasLine) return '🚌 Transit Line';
  if (u.role === 'villager') return '🚶 On Foot';
  return '🚗 Driving';
}

/**
 * Builds a complete Citizen Follow & Life Story for any tracked simulation unit
 * (commuter villager, hunter, fishing boat, freight truck, transit vehicle, cargo ship).
 */
export function buildUnitLifeStory(state: WorldContext, u: UnitAgent): CitizenLifeStory {
  const civ = state.getCiv(u.civId);
  const realmName = civ?.name ?? 'Wild';
  const gx = clampCoord(u.x);
  const gy = clampCoord(u.y);
  const curTile = state.tiles[gy]?.[gx];
  const homeRaw = state.tiles[clampCoord(u.homeY)]?.[clampCoord(u.homeX)];
  const destRaw = state.tiles[clampCoord(u.ty)]?.[clampCoord(u.tx)];

  if (u.role === 'wildlife' || u.civId === null) {
    const habCount = habitatCount(state, gx, gy);
    const healthyWild = habCount >= 6;
    return {
      name: `Wild Herd #${u.id}`,
      roleLabel: 'Wild Fauna',
      roleIcon: '🦌',
      realmName: 'Wilderness',
      moodEmoji: healthyWild ? '🌲' : '⚠️',
      moodLabel: healthyWild ? 'Roaming Free' : 'Habitat Shrinking',
      homeLabel: `Forest & Meadow Range (${clampCoord(u.homeX)}, ${clampCoord(u.homeY)})`,
      homeCoord: { x: clampCoord(u.homeX), y: clampCoord(u.homeY) },
      workLabel: `Foraging Clearing (${clampCoord(u.tx)}, ${clampCoord(u.ty)})`,
      workCoord: { x: clampCoord(u.tx), y: clampCoord(u.ty) },
      routeSummary: `Grazing across (${gx}, ${gy})`,
      activityLine: `Local open wilderness: ${habCount} forested/meadow tiles`,
      topFeedbackKind: healthyWild ? 'praise' : 'complaint',
      topFeedbackTitle: healthyWild ? 'Thriving Wild Habitat' : 'Encroaching Urban Sprawl',
      topFeedbackDetail: healthyWild
        ? 'Ample untouched woods and meadows keep this herd healthy.'
        : 'Few wild forest or meadow tiles remain nearby for deer to graze.',
      actionTip: healthyWild ? undefined : 'Preserve greenbelt forest tiles near Hunting Lodges.',
    };
  }

  const name = citizenNameFor(u.id * 97 + (u.civId ?? 0) * 13);
  const distToTarget = Math.hypot(u.tx - u.x, u.ty - u.y);
  const bottleneck = detectCommuteBottleneck(state, curTile);
  const dayPhaseLabel = computeCitizenDayPhase(state.dayTime, u.role);

  if (u.role === 'hunter') {
    const lodgeTile = homeRaw?.structure === 'hunting_lodge' ? homeRaw : curTile;
    const home = describePlace(state, lodgeTile, { x: clampCoord(u.homeX), y: clampCoord(u.homeY) }, 'Hunting Lodge');
    const hab = lodgeTile ? habitatCount(state, lodgeTile.x, lodgeTile.y) : 0;
    const cap = herdCap(hab);
    const targetCoord: Coord = { x: clampCoord(u.tx), y: clampCoord(u.ty) };
    const work = {
      label:
        u.state === 'return'
          ? `Carrying ${u.carryAmount} game meat home`
          : `Deer Range (${targetCoord.x}, ${targetCoord.y}) · Herd cap ${cap}`,
      coord: targetCoord,
    };
    const fb = evaluateLocalFeedback(state, u.civId, curTile, lodgeTile, lodgeTile, {
      hunterNoWild: cap < 2,
    });
    const mood = moodFromFeedback(fb);
    return {
      name,
      roleLabel: 'Frontier Hunter',
      roleIcon: '🏹',
      realmName,
      moodEmoji: mood.emoji,
      moodLabel: mood.label,
      homeLabel: home.label,
      homeCoord: home.coord,
      workLabel: work.label,
      workCoord: work.coord,
      routeSummary:
        u.state === 'return'
          ? `Returning to lodge (${distToTarget.toFixed(1)} tiles left)`
          : u.state === 'work'
            ? 'Tracking & harvesting game'
            : u.state === 'move'
              ? `Heading into hunting range (${distToTarget.toFixed(1)} tiles)`
              : `Resting at lodge (HUNT_RANGE ${HUNT_RANGE}t)`,
      activityLine: `Carry: ${u.carryAmount} Food · Habitat cap: ${cap} deer`,
      topFeedbackKind: fb.kind,
      topFeedbackTitle: fb.title,
      topFeedbackDetail: fb.detail,
      actionTip: fb.tip,
      dayPhaseLabel,
      commuteEstimateMin: estimateCommuteMinutes(home.coord, work.coord, curTile, { isWalker: true }),
      transitModeBadge: transitBadgeForUnit(u, false),
      bottleneckCoord: bottleneck?.coord ?? null,
      bottleneckLabel: bottleneck?.label,
    };
  }

  if (u.role === 'boat') {
    const originDock = civ ? boatOriginDock(state, civ, u) : null;
    let dockTile = homeRaw?.structure === 'dock' ? homeRaw : originDock ? state.tiles[originDock.y]?.[originDock.x] : homeRaw;
    if (dockTile && dockTile.structure !== 'dock') {
      const baseCoord = { x: dockTile.x, y: dockTile.y };
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const adj = state.tiles[baseCoord.y + dy]?.[baseCoord.x + dx];
        if (adj && adj.structure === 'dock' && adj.ownerCivId === u.civId) {
          dockTile = adj;
          break;
        }
      }
    }
    const home = describePlace(
      state,
      dockTile,
      dockTile ? { x: dockTile.x, y: dockTile.y } : originDock ?? { x: clampCoord(u.homeX), y: clampCoord(u.homeY) },
      'Harbor Dock'
    );
    const shoalAtDest = destRaw && isFishShoal(destRaw) ? destRaw : undefined;
    const nearShoalOk = originDock ? shoalsInReach(state, originDock.x, originDock.y) : false;
    const work = shoalAtDest
      ? {
          label: `Fish Shoal (${shoalAtDest.x}, ${shoalAtDest.y}) · ${Math.round(fishStock(shoalAtDest))}/${FISH_TILE_FULL} stock`,
          coord: { x: shoalAtDest.x, y: shoalAtDest.y },
        }
      : {
          label: `Coastal Fishing Grounds (${clampCoord(u.tx)}, ${clampCoord(u.ty)})`,
          coord: { x: clampCoord(u.tx), y: clampCoord(u.ty) },
        };
    const fb = evaluateLocalFeedback(state, u.civId, curTile, dockTile, shoalAtDest ?? destRaw, {
      portBlockaded: Boolean(dockTile?.blockaded),
      boatNoShoal: !shoalAtDest && !nearShoalOk,
    });
    const mood = moodFromFeedback(fb);
    return {
      name: `Capt. ${name}`,
      roleLabel: 'Fishing Boat Skipper',
      roleIcon: '⛵',
      realmName,
      moodEmoji: mood.emoji,
      moodLabel: mood.label,
      homeLabel: home.label,
      homeCoord: home.coord,
      workLabel: work.label,
      workCoord: work.coord,
      routeSummary:
        u.state === 'return'
          ? `Sailing catch back to harbor (${distToTarget.toFixed(1)} tiles)`
          : u.state === 'work'
            ? 'Hauling nets at shoal'
            : `Sailing outbound (${distToTarget.toFixed(1)} tiles)`,
      activityLine: `Cargo: ${u.carryAmount > 0 ? `${u.carryAmount} ${u.carryType}` : 'Empty hold'}`,
      topFeedbackKind: fb.kind,
      topFeedbackTitle: fb.title,
      topFeedbackDetail: fb.detail,
      actionTip: fb.tip,
      dayPhaseLabel,
      commuteEstimateMin: estimateCommuteMinutes(home.coord, work.coord, curTile),
      transitModeBadge: transitBadgeForUnit(u, false),
      bottleneckCoord: bottleneck?.coord ?? null,
      bottleneckLabel: bottleneck?.label,
    };
  }

  // Commuters, villagers, transit drivers, freight trucks, cargo ships
  const resHome =
    homeRaw && isResidentialBuilding(homeRaw.structure)
      ? homeRaw
      : findNearestMatchingTile(state.tiles, gx, gy, u.civId, 16, (t) => isResidentialBuilding(t.structure)) ?? homeRaw;
  const workTile =
    destRaw && isWorkplaceBuilding(destRaw.structure)
      ? destRaw
      : findNearestMatchingTile(state.tiles, gx, gy, u.civId, 20, (t) => isWorkplaceBuilding(t.structure)) ?? destRaw;

  const home = describePlace(state, resHome, { x: clampCoord(u.homeX), y: clampCoord(u.homeY) }, 'Home');
  const work = describePlace(state, workTile, { x: clampCoord(u.tx), y: clampCoord(u.ty) }, 'Workplace');
  const line = u.lineId ? state.transitLines.find((l) => l.id === u.lineId) : undefined;
  const isWalker = u.role === 'villager';
  const onTransitLine =
    Boolean(line) ||
    u.role === 'train' ||
    u.role === 'bus' ||
    u.role === 'tram' ||
    u.role === 'ferry' ||
    u.role === 'water_taxi';
  const rolePretty = u.role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const roleIcon =
    u.role === 'freight_truck'
      ? '🚚'
      : u.role === 'cargo_ship'
        ? '🚢'
        : u.role === 'train' || u.role === 'freight_train'
          ? '🚆'
          : u.role === 'bus' || u.role === 'tram'
            ? '🚌'
            : u.role === 'ferry' || u.role === 'water_taxi'
              ? '⛴️'
              : '🧑';

  const fb = evaluateLocalFeedback(state, u.civId, curTile, resHome, workTile, {
    portBlockaded: Boolean(workTile?.blockaded || resHome?.blockaded),
  });
  const mood = moodFromFeedback(fb);

  const routeSummary = line
    ? `Riding ${line.name ?? line.mode.toUpperCase()} (${line.riders} daily riders)`
    : u.role === 'freight_truck' && u.cargoChain
      ? `Hauling ${u.cargoChain.replace(/_/g, ' ')} (+${(u.cargoValue ?? 0).toFixed(1)}🪙 leg)`
      : `Traveling (${distToTarget.toFixed(1)} tiles remaining)`;

  const baseActivity = curTile
    ? `Road load ${curTile.trafficLoad ?? 0}% · Noise ${curTile.noiseLevel ?? 0} dB`
    : 'En route';
  const fuelSuffix =
    (u.role === 'freight_truck' || u.role === 'cargo_ship') && hasRefinedFuelSupply(civ)
      ? ' · ⛽ Refined Fuel (+10% speed, +15% payout)'
      : '';

  return {
    name,
    roleLabel: rolePretty,
    roleIcon,
    realmName,
    moodEmoji: mood.emoji,
    moodLabel: mood.label,
    homeLabel: home.label,
    homeCoord: home.coord,
    workLabel: work.label,
    workCoord: work.coord,
    routeSummary,
    activityLine: `${baseActivity}${fuelSuffix}`,
    topFeedbackKind: fb.kind,
    topFeedbackTitle: fb.title,
    topFeedbackDetail: fb.detail,
    actionTip: fb.tip,
    dayPhaseLabel,
    commuteEstimateMin: estimateCommuteMinutes(home.coord, work.coord, curTile, { onTransitLine, isWalker }),
    transitModeBadge: transitBadgeForUnit(u, Boolean(line)),
    bottleneckCoord: bottleneck?.coord ?? null,
    bottleneckLabel: bottleneck?.label,
  };
}

/**
 * Builds a Citizen Follow & Life Story for a procedural 3D commuter car, cyclist, or pedestrian.
 */
export function buildProceduralCitizenLifeStory(
  state: WorldContext,
  proc: { kind: string; x: number; z: number; speed: number; ageSec: number; storySeed?: number; originX?: number; originZ?: number }
): CitizenLifeStory {
  const gx = clampCoord(proc.x);
  const gy = clampCoord(proc.z);
  const ox = clampCoord(proc.originX ?? proc.x);
  const oy = clampCoord(proc.originZ ?? proc.z);
  const curTile = state.tiles[gy]?.[gx];
  const originTile = state.tiles[oy]?.[ox] ?? curTile;
  const civId = originTile?.ownerCivId ?? curTile?.ownerCivId ?? state.chosenCivId;
  const civ = state.getCiv(civId);
  const realmName = civ?.name ?? 'City';
  const seed = proc.storySeed ?? ox * 257 + oy * 17 + proc.kind.length * 41;
  const name = citizenNameFor(seed);

  const homeTile = findNearestMatchingTile(state.tiles, ox, oy, civId, 18, (t) => isResidentialBuilding(t.structure));
  const workTile = findNearestMatchingTile(state.tiles, ox, oy, civId, 22, (t) => isWorkplaceBuilding(t.structure));

  const home = describePlace(state, homeTile ?? undefined, curTile ? { x: curTile.x, y: curTile.y } : null, 'Residential Block');
  const work = describePlace(state, workTile ?? undefined, curTile ? { x: curTile.x, y: curTile.y } : null, 'Downtown Workplace');

  const fb = evaluateLocalFeedback(state, civId, curTile, homeTile ?? undefined, workTile ?? undefined);
  const mood = moodFromFeedback(fb);
  const isWalker = proc.kind.includes('pedestrian') || proc.kind.includes('walker') || proc.kind.includes('cyclist');
  const bottleneck = detectCommuteBottleneck(state, curTile);

  return {
    name,
    roleLabel: prettyKind(proc.kind),
    roleIcon: isWalker ? '🚶' : '🚗',
    realmName,
    moodEmoji: mood.emoji,
    moodLabel: mood.label,
    homeLabel: home.label,
    homeCoord: home.coord,
    workLabel: work.label,
    workCoord: work.coord,
    routeSummary: `${isWalker ? 'Walking' : 'Driving'} through (${gx}, ${gy}) at ${proc.speed.toFixed(1)} t/s`,
    activityLine: curTile
      ? `Corridor traffic ${curTile.trafficLoad ?? 0}% · Noise ${curTile.noiseLevel ?? 0} dB`
      : 'Commuting across town',
    topFeedbackKind: fb.kind,
    topFeedbackTitle: fb.title,
    topFeedbackDetail: fb.detail,
    actionTip: fb.tip,
    dayPhaseLabel: computeCitizenDayPhase(state.dayTime, proc.kind),
    commuteEstimateMin: estimateCommuteMinutes(home.coord, work.coord, curTile, {
      isWalker,
      speed: proc.speed,
    }),
    transitModeBadge: isWalker ? '🚶 On Foot' : '🚗 Driving',
    bottleneckCoord: bottleneck?.coord ?? null,
    bottleneckLabel: bottleneck?.label,
  };
}

const PETITIONER_ROLES: Record<string, readonly string[]> = {
  pedestrian_core: ['Corner Baker', 'Elementary Teacher', 'Shopkeeper', 'Cyclist Commuter'],
  oppose_highway: ['Apartment Tenant', 'Pediatric Nurse', 'Retired Gardener', 'Neighborhood Parent'],
  night_market: ['Street-Food Chef', 'Jazz Musician', 'Lantern Artisan', 'Evening Vendor'],
  eco_preserve: ['Rooftop Botanist', 'City Hydrologist', 'Community Gardener', 'High-School Teacher'],
};

const PETITIONER_QUOTES: Record<string, readonly string[]> = {
  pedestrian_core: [
    'Families and shoppers can barely cross the main avenue at rush hour — give this block back to people on foot.',
    'Turn our busiest retail strip into a walkable promenade and foot traffic will carry every shop here.',
  ],
  oppose_highway: [
    'Truck roar rattles our bedroom windows past midnight — put up clean-air protections instead of widening the road.',
    'Our children breathe exhaust every morning on the walk to school; we need quieter streets and cleaner buses.',
  ],
  night_market: [
    'Warm lanterns, local noodles, and live music after dusk would bring neighbors together and boost evening trade.',
    'Right now the square goes dark at seven — charter a night market and watch the whole district come alive.',
  ],
  eco_preserve: [
    'Our rooftop sensors caught smog drifting right over the schoolyard — green scrubbers will pay back in health.',
    'Trees and clean-air upgrades cost a fraction of fixing blight later. Let us keep this ward breathable.',
  ],
};

/**
 * Deterministic neighborhood spokesperson tied to Citizen Life Stories naming,
 * used by Mayor Petitions (`src/sim/mayorPetitions.ts`) with zero `Math.random()`.
 */
export function pickNeighborhoodPetitioner(
  worldSeed: number,
  districtId: number,
  districtName: string,
  paceYear: number,
  topic: string
): { name: string; role: string; quote: string } {
  const seed = Math.imul(worldSeed | 0, 73856093) ^ Math.imul((districtId + 3) | 0, 19349663) ^ Math.imul(paceYear | 0, 83492791) ^ topic.length * 131;
  const roles = PETITIONER_ROLES[topic] ?? PETITIONER_ROLES.pedestrian_core;
  const quotes = PETITIONER_QUOTES[topic] ?? PETITIONER_QUOTES.pedestrian_core;
  const role = roles[hashIndex(seed + 53, roles.length)];
  const baseQuote = quotes[hashIndex(seed + 97, quotes.length)];
  return {
    name: citizenNameFor(seed),
    role: `${role} in ${districtName}`,
    quote: baseQuote,
  };
}
