/**
 * Traffic diagnosis: where the hard spots are, who is stuck in them (commuters, shoppers, people going out, long
 * trips) and what would fix each one. Pure functions over the traffic solver's output; no sim state is changed.
 *
 * The solver loads every road tile with peak-hour vehicles split by trip purpose (`roadVolumeByPurpose`, see
 * tripPurposes.ts). A hot spot is a connected stretch of roads running above capacity; its purpose mix says why
 * (a commute crunch is fixed with transit and wider roads, a night-out crowd with garages and late service, through
 * traffic with a bypass), so the advice differs by cause instead of "build more roads".
 */
import { getEffectiveRoadStyle } from './constants.ts';
import { roadSpec } from './roadSpec.ts';
import { TRAFFIC_ROAD_STRUCTURES } from './trafficThresholds.ts';
import {
  PHASE_LABELS,
  PURPOSE_COUNT,
  RUSH_PHASES,
  TRIP_PURPOSES,
  TRIP_PURPOSE_DEFS,
  dominantPurpose,
  purposeIntensity,
} from './tripPurposes.ts';
import { getRushHourWindow } from './transitEconomics.ts';
import { MAP_SIZE } from '../types.ts';
import type { CommuteStats, RushHourPhase, Tile, TripPurpose } from '../types.ts';

/** Volume over capacity from which a stretch of road counts as a hot spot (the solver starts delaying at 0.72). */
export const HOT_VC = 0.72;
/** A stretch is jammed (not just heavy) when a car loses at least this many seconds on its worst tile: the solver's bottleneck line. */
export const JAM_DELAY_SEC = 12;
/** When nothing is hot, the busiest stretches are still listed as "watch" spots from this v/c. */
export const WATCH_VC = 0.3;
/** At most this many hot spots are reported. */
export const MAX_HOTSPOTS = 6;
/** A purpose is "the cause" of a spot when it is at least this share (0..1) of the vehicles there. */
export const DOMINANT_SHARE = 0.5;
/** Transit coverage (0..100) from which a spot counts as having transit nearby. */
export const TRANSIT_NEARBY = 30;

export type HotspotCause = 'commute_crunch' | 'shopping_crowd' | 'night_out' | 'through_traffic' | 'tourism_crowd' | 'mixed';
export type HotspotLevel = 'jam' | 'heavy' | 'watch';
/** What a fix asks the player to build (the UI picks an icon and wording from it). */
export type FixKind = 'transit' | 'widen' | 'bypass' | 'garage' | 'walkbike' | 'zoning' | 'pricing';

export interface TrafficFix {
  kind: FixKind;
  text: string;
}

export interface TrafficHotspot {
  /** Worst tile of the stretch (the one to jump to). */
  x: number;
  y: number;
  /** Tiles in the connected stretch. */
  tiles: number;
  /** Worst volume / capacity in the stretch. */
  vcRatio: number;
  /** Delay (seconds) a car loses on the worst tile, same curve as the solver's bottleneck report. */
  delaySec: number;
  level: HotspotLevel;
  /** 0..100, for ordering. */
  severity: number;
  /** Peak-hour vehicles on the stretch, summed over its tiles. */
  vehicles: number;
  /** Share (0..100) of those vehicles by purpose. Sums to ~100. */
  mix: Record<TripPurpose, number>;
  dominant: TripPurpose;
  cause: HotspotCause;
  roadKind: string;
  transitNearby: boolean;
  headline: string;
  fixes: TrafficFix[];
}

export interface PurposeRow {
  purpose: TripPurpose;
  label: string;
  icon: string;
  color: string;
  dailyTrips: number;
  /** Share (0..100) of all the day's trips. */
  tripSharePct: number;
  avgMin: number;
  avgDistTiles: number;
  carSharePct: number;
  activeSharePct: number;
  transitSharePct: number;
  /** On the road right now, 0..1, and its share (0..100) of the vehicle load right now. */
  intensity: number;
  loadSharePct: number;
}

export interface PhaseProfile {
  phase: RushHourPhase;
  label: string;
  /** Trips on the road in the phase by purpose (daily trips x intensity), and their total. */
  trips: Record<TripPurpose, number>;
  total: number;
  dominant: TripPurpose;
}

export interface TrafficDiagnosis {
  phase: RushHourPhase;
  phaseLabel: string;
  headline: string;
  hotspots: TrafficHotspot[];
  purposes: PurposeRow[];
  /** The day in four phases: how the mix of trips changes from the morning rush to the night. */
  profile: PhaseProfile[];
  /** The busiest phase of the day by trips on the road. */
  peakPhase: RushHourPhase;
  longTripSharePct: number;
  shortTripSharePct: number;
  /** True while the solver has not produced volumes yet (a brand new world). */
  empty: boolean;
}

export interface DiagnosisInput {
  tiles: Tile[][];
  dayTime: number;
  roadVolumeVeh?: Float32Array;
  roadVolumeVehDeck?: Float32Array;
  roadVolumeByPurpose?: Float32Array[];
  /** The solver's volume / capacity per tile (-1: not judged); when present the diagnosis does not recompute capacities. */
  roadVcRatio?: Float32Array;
}

const EVENT_SURGE_VC = 1.6;

function isRoadTile(t: Tile | undefined): t is Tile {
  return Boolean(t) && (TRAFFIC_ROAD_STRUCTURES.has(t!.structure) || t!.elevatedDeck?.kind === 'highway');
}

/** Same delay curve as the solver's bottleneck report (seconds a car loses on a tile at this v/c): roundabouts and one-ways flow better. */
export function delayForVc(
  vc: number,
  t?: Pick<Tile, 'structure' | 'roadStyle' | 'level' | 'roadCondition' | 'intersectionControl'>
): number {
  const baseMult = t?.structure === 'roundabout' ? 0.25 : t && getEffectiveRoadStyle(t) === 'one_way' ? 0.65 : 1;
  const sigMult =
    t?.intersectionControl === 'all_way_stop'
      ? 1.18
      : t?.intersectionControl === 'ns_priority' || t?.intersectionControl === 'ew_priority'
        ? 0.88
        : t?.intersectionControl === 'transit_priority'
          ? 1.05
          : 1;
  return vc > 0.72 ? Math.round(Math.min(90, Math.pow(vc - 0.55, 2) * 34 * baseMult * sigMult)) : 0;
}

function roadKindOf(t: Tile): string {
  if (t.structure === 'roundabout') return 'roundabout';
  const spec = roadSpec(t);
  if (spec.motorway) return 'highway';
  if (spec.lanesPerDir >= 2) return 'avenue';
  return 'street';
}

/** Hot-spot tile volume / capacity, mirroring the solver's bottleneck test. */
const VC_SCRATCH = new Float32Array(MAP_SIZE * MAP_SIZE);
const SEEN_SCRATCH = new Uint8Array(MAP_SIZE * MAP_SIZE);
/** Indices (row-major, ascending) of this civ's road tiles from the v/c pass, so the hot-spot pass skips the empty map. */
const ROAD_LIST_SCRATCH = new Int32Array(MAP_SIZE * MAP_SIZE);
/** Flood-fill stack and member list (each tile enters both at most once per diagnosis). */
const STACK_SCRATCH = new Int32Array(MAP_SIZE * MAP_SIZE);
const MEMBERS_SCRATCH = new Int32Array(MAP_SIZE * MAP_SIZE);

function tileVc(t: Tile, idx: number, veh: Float32Array, deck: Float32Array | undefined): number {
  const cap = Math.max(1, roadSpec(t).capacity);
  const total = veh[idx] + (deck ? deck[idx] : 0) + ((t.eventSurgeLoad ?? 0) / 100) * cap * EVENT_SURGE_VC;
  return Math.min(3, total / cap);
}

const NB_DX = new Int8Array([0, 1, 1, 1, 0, -1, -1, -1]);
const NB_DY = new Int8Array([-1, -1, 0, 1, 1, 1, 0, -1]);

function causeFor(mix: Record<TripPurpose, number>, roadKind: string): HotspotCause {
  const share = (p: TripPurpose): number => mix[p] / 100;
  if (share('longhaul') >= 0.3 || (roadKind === 'highway' && share('longhaul') >= 0.2)) return 'through_traffic';
  const dom = dominantPurpose(mix);
  if (share(dom) < DOMINANT_SHARE) return 'mixed';
  return dom === 'work'
    ? 'commute_crunch'
    : dom === 'errand'
      ? 'shopping_crowd'
      : dom === 'leisure'
        ? 'night_out'
        : dom === 'tourism'
          ? 'tourism_crowd'
          : 'through_traffic';
}

function fixesFor(cause: HotspotCause, roadKind: string, transitNearby: boolean, level: HotspotLevel): TrafficFix[] {
  const out: TrafficFix[] = [];
  const widen = (): void => {
    if (roadKind === 'roundabout') out.push({ kind: 'widen', text: 'Relieve the roundabout: an overpass or a parallel street lets through traffic skip it' });
    else if (roadKind === 'street') out.push({ kind: 'widen', text: 'Upgrade the street to a 4-lane avenue (or add a parallel street)' });
    else if (roadKind === 'avenue') out.push({ kind: 'widen', text: 'Add a parallel avenue or raise the road level for more lanes' });
    else out.push({ kind: 'widen', text: 'Add a second highway corridor or more on/off ramps nearby' });
  };
  switch (cause) {
    case 'commute_crunch':
      out.push(
        transitNearby
          ? { kind: 'transit', text: 'Boost the transit already here: shorter headways or more capacity on the line' }
          : { kind: 'transit', text: 'Run a bus, tram or metro line through here: nobody in the jam has a transit option' }
      );
      out.push({ kind: 'garage', text: 'Build a parking garage with park and ride at the edge of town' });
      widen();
      out.push({ kind: 'zoning', text: 'Paint Mixed-Use blocks so residents live above shops and cut cross-town commutes' });
      out.push({ kind: 'pricing', text: 'Congestion pricing in the district pushes rush-hour drivers to transit' });
      break;
    case 'shopping_crowd':
      out.push({ kind: 'walkbike', text: 'Give shoppers a way to walk or bike: bike lanes, a pedestrian street, a closer shop' });
      out.push({ kind: 'zoning', text: 'Spread shops out or paint Mixed-Use blocks so each neighbourhood has ground-floor retail beside homes' });
      out.push({ kind: 'garage', text: 'Add a parking garage by the shops so cars stop circling' });
      break;
    case 'night_out':
      out.push({ kind: 'transit', text: 'Run transit late: the night-out crowd drives because nothing else is running' });
      out.push({ kind: 'garage', text: 'Put a parking garage near the venues' });
      out.push({ kind: 'zoning', text: 'Space the clubs and bars across districts instead of one neon strip' });
      break;
    case 'through_traffic':
      out.push({ kind: 'bypass', text: 'Build a highway bypass or ring road so long trips skip this stretch' });
      out.push({ kind: 'transit', text: 'Add a fast rail or express link between the far ends of the city' });
      widen();
      break;
    case 'tourism_crowd':
      out.push({ kind: 'transit', text: 'Run a Tour Bus loop or express rail linking airports, cruise piers and landmarks' });
      out.push({ kind: 'walkbike', text: 'Add pedestrian streets or Tour Bus stops near attractions so visitors leave cars behind' });
      out.push({ kind: 'garage', text: 'Build a parking garage beside major hotels and sightseeing districts' });
      break;
    default:
      widen();
      out.push(
        transitNearby
          ? { kind: 'transit', text: 'Add capacity to the transit lines here: the jam has several kinds of traveller' }
          : { kind: 'transit', text: 'Add a transit line: a jam with a mix of travellers has no alternative to the car' }
      );
      break;
  }
  if (level === 'watch') return out.slice(0, 1);
  return out.slice(0, 3);
}

const CAUSE_TITLE: Record<HotspotCause, string> = {
  commute_crunch: 'Commute crunch',
  shopping_crowd: 'Shopping crowd',
  night_out: 'Night-out crowd',
  through_traffic: 'Through traffic',
  tourism_crowd: 'Sightseeing rush',
  mixed: 'Mixed traffic',
};
export function causeTitle(c: HotspotCause): string {
  return CAUSE_TITLE[c];
}

/** The day in four phases: trips on the road by purpose, from the daily trips the solver reported. */
export function buildPhaseProfile(stats: CommuteStats | undefined): PhaseProfile[] {
  return RUSH_PHASES.map((phase) => {
    const trips = { work: 0, errand: 0, leisure: 0, longhaul: 0, tourism: 0 } as Record<TripPurpose, number>;
    let total = 0;
    for (const p of TRIP_PURPOSES) {
      const daily = stats?.byPurpose?.[p]?.dailyTrips ?? 0;
      trips[p] = Math.round(daily * purposeIntensity(p, phase));
      total += trips[p];
    }
    return { phase, label: PHASE_LABELS[phase], trips, total, dominant: dominantPurpose(trips) };
  });
}

export function diagnoseTraffic(input: DiagnosisInput, civId: number, stats?: CommuteStats): TrafficDiagnosis {
  const phase = getRushHourWindow(input.dayTime).id;
  const veh = input.roadVolumeVeh;
  const deck = input.roadVolumeVehDeck;
  const byP = input.roadVolumeByPurpose;
  const profile = buildPhaseProfile(stats);
  const peak = profile.reduce((a, b) => (b.total > a.total ? b : a), profile[0]);
  const empty = !veh || !byP || byP.length !== PURPOSE_COUNT;

  // Per-purpose daily summary
  const dailyAll = TRIP_PURPOSES.reduce((a, p) => a + (stats?.byPurpose?.[p]?.dailyTrips ?? 0), 0);
  const loadAll = TRIP_PURPOSES.reduce((a, p) => a + (stats?.byPurpose?.[p]?.vehicleLoad ?? 0), 0);
  const purposes: PurposeRow[] = TRIP_PURPOSES.map((p) => {
    const def = TRIP_PURPOSE_DEFS[p];
    const s = stats?.byPurpose?.[p];
    return {
      purpose: p,
      label: def.label,
      icon: def.icon,
      color: def.color,
      dailyTrips: s?.dailyTrips ?? 0,
      tripSharePct: dailyAll > 0 ? Math.round(((s?.dailyTrips ?? 0) / dailyAll) * 100) : 0,
      avgMin: s?.avgMin ?? 0,
      avgDistTiles: s?.avgDistTiles ?? 0,
      carSharePct: s?.carSharePct ?? 0,
      activeSharePct: s?.activeSharePct ?? 0,
      transitSharePct: s?.transitSharePct ?? 0,
      intensity: purposeIntensity(p, phase),
      loadSharePct: loadAll > 0 ? Math.round(((s?.vehicleLoad ?? 0) / loadAll) * 100) : 0,
    };
  });

  const base: TrafficDiagnosis = {
    phase,
    phaseLabel: PHASE_LABELS[phase],
    headline: '',
    hotspots: [],
    purposes,
    profile,
    peakPhase: peak.phase,
    longTripSharePct: stats?.longTripSharePct ?? 0,
    shortTripSharePct: stats?.shortTripSharePct ?? 0,
    empty,
  };
  if (empty || !veh) {
    base.headline = 'No traffic data yet: build some roads and homes, then jobs and shops, and let a day pass.';
    return base;
  }

  // Road tiles of this civ with their v/c
  // Module-level scratch buffers (cleared, not reallocated) keep this pass allocation-free; results never escape.
  const vc = VC_SCRATCH;
  const solverVc = input.roadVcRatio;
  vc.fill(0);
  let maxVc = 0;
  const roadList = ROAD_LIST_SCRATCH;
  let roadCount = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = input.tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      // The owner test is a plain field read and rejects most of the map before the structure-set lookup.
      if (!t || t.ownerCivId !== civId || !isRoadTile(t)) continue;
      const idx = y * MAP_SIZE + x;
      roadList[roadCount++] = idx;
      const sv = solverVc ? solverVc[idx] : -1;
      const v = sv >= 0 ? sv : tileVc(t, idx, veh, deck);
      vc[idx] = v;
      if (v > maxVc) maxVc = v;
    }
  }

  // Hot tiles, or (when nothing is hot) the busiest stretches as "watch" spots
  let threshold = HOT_VC;
  let watchOnly = false;
  if (maxVc < HOT_VC) {
    threshold = Math.max(WATCH_VC, maxVc * 0.7);
    watchOnly = maxVc >= WATCH_VC;
  }
  const seen = SEEN_SCRATCH;
  seen.fill(0);
  const spots: TrafficHotspot[] = [];
  if (maxVc >= threshold && maxVc > 0) {
    const stack = STACK_SCRATCH;
    const members = MEMBERS_SCRATCH;
    // Only road tiles carry a v/c above zero, and the threshold is positive, so walking the road list (row-major, as
    // the whole-map scan was) starts the same stretches in the same order.
    for (let ri = 0; ri < roadCount; ri++) {
      const start = roadList[ri];
      if (seen[start] || vc[start] < threshold) continue;
      {
        // Flood fill the connected stretch (8-neighbour: diagonal roads and ramps connect)
        let sp = 0;
        let memberCount = 0;
        stack[sp++] = start;
        seen[start] = 1;
        while (sp > 0) {
          const cur = stack[--sp];
          members[memberCount++] = cur;
          const cx = cur % MAP_SIZE;
          const cy = (cur / MAP_SIZE) | 0;
          for (let k = 0; k < 8; k++) {
            const nx = cx + NB_DX[k];
            const ny = cy + NB_DY[k];
            if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
            const ni = ny * MAP_SIZE + nx;
            if (seen[ni] || vc[ni] < threshold) continue;
            seen[ni] = 1;
            stack[sp++] = ni;
          }
        }
        let worst = members[0];
        let vehicles = 0;
        const sums = new Float64Array(PURPOSE_COUNT);
        for (let mi = 0; mi < memberCount; mi++) {
          const m = members[mi];
          if (vc[m] > vc[worst]) worst = m;
          vehicles += veh[m] + (deck ? deck[m] : 0);
          for (let p = 0; p < PURPOSE_COUNT; p++) sums[p] += byP![p][m];
        }
        const sumAll = sums.reduce((a, b) => a + b, 0);
        const mix = { work: 0, errand: 0, leisure: 0, longhaul: 0, tourism: 0 } as Record<TripPurpose, number>;
        for (let p = 0; p < PURPOSE_COUNT; p++) mix[TRIP_PURPOSES[p]] = sumAll > 0 ? Math.round((sums[p] / sumAll) * 100) : 0;
        const wx = worst % MAP_SIZE;
        const wy = (worst / MAP_SIZE) | 0;
        const wt = input.tiles[wy][wx];
        const worstVc = vc[worst];
        const delaySec = wt.bottleneckDelaySec ?? delayForVc(worstVc, wt);
        const level: HotspotLevel = watchOnly ? 'watch' : delaySec >= JAM_DELAY_SEC ? 'jam' : 'heavy';
        const kind = roadKindOf(wt);
        const transitNearby = (wt.transitCoverage ?? 0) >= TRANSIT_NEARBY;
        const cause = causeFor(mix, kind);
        const dominant = dominantPurpose(mix);
        const severity = Math.round(Math.min(100, (worstVc / 1.6) * 70 + Math.min(30, memberCount * 1.5)));
        const headline = `${CAUSE_TITLE[cause]} at (${wx}, ${wy}): ${mix[dominant]}% ${TRIP_PURPOSE_DEFS[dominant].label.toLowerCase()}, ${Math.round(worstVc * 100)}% of capacity${memberCount > 1 ? `, ${memberCount} tiles long` : ''}`;
        spots.push({
          x: wx,
          y: wy,
          tiles: memberCount,
          vcRatio: Number(worstVc.toFixed(2)),
          delaySec,
          level,
          severity,
          vehicles: Math.round(vehicles),
          mix,
          dominant,
          cause,
          roadKind: kind,
          transitNearby,
          headline,
          fixes: fixesFor(cause, kind, transitNearby, level),
        });
      }
    }
  }
  spots.sort((a, b) => b.severity - a.severity || b.vcRatio - a.vcRatio);
  base.hotspots = spots.slice(0, MAX_HOTSPOTS);

  // One-line summary for the top of the card
  const topP = purposes.reduce((a, b) => (b.loadSharePct > a.loadSharePct ? b : a), purposes[0]);
  const jams = base.hotspots.filter((h) => h.level === 'jam').length;
  const heavy = base.hotspots.filter((h) => h.level === 'heavy').length;
  const mixLine = loadAll > 0 ? `${topP.icon} ${topP.label} is ${topP.loadSharePct}% of the traffic` : 'Roads are quiet';
  if (jams > 0) base.headline = `${PHASE_LABELS[phase]}: ${jams} jammed stretch${jams === 1 ? '' : 'es'}${heavy > 0 ? ` and ${heavy} heavy` : ''}. ${mixLine}.`;
  else if (heavy > 0) base.headline = `${PHASE_LABELS[phase]}: ${heavy} heavy stretch${heavy === 1 ? '' : 'es'}, nothing jammed. ${mixLine}.`;
  else base.headline = `${PHASE_LABELS[phase]}: traffic is flowing${maxVc > 0 ? ` (busiest road at ${Math.round(maxVc * 100)}% of capacity)` : ''}. ${mixLine}.`;
  return base;
}
