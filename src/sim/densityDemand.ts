/**
 * Density demand: the push and pull between tier I, II and III on a zoned lot.
 *
 * Painted density is a ceiling (a lot painted III may hold a I, II or III building; one painted I never goes above
 * I). Which tier the lot actually builds is decided here, per tier, as `net = pull - push`:
 *
 *   Tier III (towers)   PULL  valuable land, jobs / customers / transit close by, a city short of space
 *                       PUSH  crowding (smog, noise, crime, traffic), too little transit and services for the
 *                             height, weak demand, an unhappy city, too many towers already (here and city-wide)
 *   Tier II  (mid-rise) PULL  the easy default for ordinary land, an under-represented tier
 *                       PUSH  crowding
 *   Tier I   (low-rise) PULL  quiet clean streets, soft demand, the edge of town, cheap land, an under-represented tier
 *                       PUSH  expensive land (pressure to densify), a hot market with room to grow
 *
 * The three nets then drive three decisions in `processZonesForCiv` (civAi.ts):
 *   - an empty lot picks a tier with a softmax over the nets (a seeded roll, so a block comes out mixed, but
 *     strongly favours the best tier when the gap is wide);
 *   - an existing building steps UP one tier when the next tier beats its own by TIER_UPGRADE_MARGIN;
 *   - it steps DOWN one tier when the tier below beats it by TIER_DECLINE_MARGIN (a wider band, so a building never
 *     flips straight back), and only when the city is not short of that kind of space.
 *
 * All inputs are the desirability inputs of the lot plus two cheap mix tables: the local tier mix of homes from the
 * summed-area grids in desirability.ts (a few lookups; commercial and industrial lots use the city mix only) and the city-wide mix tallied once per civ per tick from the
 * zoned-tile list the zoning pass already walks. No whole-map scan happens here.
 */
import type { Tile, WorldContext, ZoneDensity } from '../types.ts';
import {
  getStructureDensityTier,
  isMultiTile,
  isMultiTilePrimary,
} from './constants.ts';
import { isStructureNativeToZone } from './nightlife.ts';
import { tierMixAround, type Desirability, type DesirabilityInputs, type DevZone } from './desirability.ts';

/** Softmax temperature: lower is more decisive. A 9-point lead is worth ~2.7x the odds of the runner-up. */
export const TIER_CHOICE_TEMPERATURE = 9;
/** A building grows one tier when the next tier's net beats its own by this much. */
export const TIER_UPGRADE_MARGIN = 10;
/** A building shrinks one tier when the tier below beats its own by this much (wider than the upgrade margin). */
export const TIER_DECLINE_MARGIN = 20;
/** City-wide demand for the zone at or above which density pressure never shrinks a building (must be genuinely soft). */
export const DENSITY_DECLINE_DEMAND_CEILING = 45;
/** Radius (tiles) of the neighbourhood whose tier mix a lot compares itself with. */
export const TIER_MIX_RADIUS = 6;
/** Buildings nearby at which the neighbourhood mix counts as much as the city-wide mix. */
export const TIER_MIX_LOCAL_HALF = 8;
/** The mix each ceiling aims for: the share of tier I, II, III buildings that feels balanced. */
export const TARGET_TIER_MIX: Readonly<Record<2 | 3, readonly [number, number, number]>> = {
  2: [0.4, 0.6, 0],
  3: [0.3, 0.35, 0.35],
};

export type TierMix = readonly [number, number, number];
/** Commercial and industrial lots compare with the whole city only (the local grids count homes). */
const NO_LOCAL: TierMix = [0, 0, 0];
export interface CivTierMix {
  residential: TierMix;
  commercial: TierMix;
  industrial: TierMix;
  mixed?: TierMix;
}

/** Tier counts per zone over a civ's zoned-tile list (primary tiles only, finished or not). */
export function tallyTierMix(zoned: readonly Tile[]): CivTierMix {
  const r = [0, 0, 0];
  const c = [0, 0, 0];
  const n = [0, 0, 0];
  const m = [0, 0, 0];
  for (let i = 0; i < zoned.length; i++) {
    const t = zoned[i];
    if (t.structure === 'none' || t.buildProgress < 100) continue;
    if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
    if (t.zone === 'none' || !isStructureNativeToZone(t.structure, t.zone)) continue;
    const idx = getStructureDensityTier(t.structure) - 1;
    if (t.zone === 'residential') r[idx]++;
    else if (t.zone === 'commercial') c[idx]++;
    else if (t.zone === 'mixed') m[idx]++;
    else n[idx]++;
  }
  return {
    residential: [r[0], r[1], r[2]],
    commercial: [c[0], c[1], c[2]],
    industrial: [n[0], n[1], n[2]],
    mixed: [m[0], m[1], m[2]],
  };
}

const LAST_MIX = new WeakMap<Tile[][], Map<number, CivTierMix>>();

/** Recorded by the zoning pass each tick so the inspector shows the mix the pass used. */
export function noteCivTierMix(ctx: WorldContext, civId: number, mix: CivTierMix): void {
  let m = LAST_MIX.get(ctx.tiles);
  if (!m) LAST_MIX.set(ctx.tiles, (m = new Map()));
  m.set(civId, mix);
}

export function getCivTierMix(ctx: WorldContext, civId: number | null): CivTierMix | undefined {
  if (civId === null) return undefined;
  return LAST_MIX.get(ctx.tiles)?.get(civId);
}

export interface TierTerm {
  label: string;
  points: number;
}

export interface TierDemand {
  tier: ZoneDensity;
  net: number;
  pulls: TierTerm[];
  pushes: TierTerm[];
}

export interface LotTierDemand {
  zone: DevZone;
  /** Tallest tier this lot may hold (painted ceiling, utilities, high-rise ban and the market already applied). */
  allowed: ZoneDensity;
  /** Net demand per tier, index 0 = tier I. Tiers above `allowed` are -Infinity. */
  nets: [number, number, number];
  /** Tier with the highest net among the allowed ones. */
  best: ZoneDensity;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Normalised signals shared by the three tier formulas. */
interface Signals {
  zone: DevZone;
  allowed: ZoneDensity;
  land: number;
  crowd: number;
  access: number;
  /** -1 (glut) .. +1 (shortage) of this zone's space across the whole city. */
  want: number;
  /** 0..1 how well transit and services already serve the lot (what a tall building needs). */
  served: number;
  /** 0..1 how unhappy the city is (0 = fine or unknown). */
  gloom: number;
  /** Share of tier I / II / III the lot sees (neighbourhood blended with the city). */
  share: [number, number, number];
  /** The lot's market score 0..100 (desirability.ts); a strong market is itself a reason to build tall. */
  score: number;
}

function smoothShare(counts: readonly number[]): [number, number, number] {
  const total = counts[0] + counts[1] + counts[2];
  return [(counts[0] + 1) / (total + 3), (counts[1] + 1) / (total + 3), (counts[2] + 1) / (total + 3)];
}

function readSignals(
  zone: DevZone,
  i: DesirabilityInputs,
  local: readonly number[],
  city: TierMix,
  allowed: ZoneDensity,
  score: number
): Signals {
  const crowdRaw =
    zone === 'industrial'
      ? i.crime * 0.25 + i.blight * 0.35 + Math.max(0, (i.traffic ?? 0) - 60) * 0.4
      : i.pollution * 0.45 + i.noise * 0.35 + i.crime * 0.35 + i.blight * 0.3 + Math.max(0, (i.traffic ?? 0) - 45) * 0.4;
  const crowd = clamp(crowdRaw / 55, 0, 1);
  const land = clamp((i.landValue - 35) / 55, 0, 1);
  let access: number;
  let served: number;
  if (zone === 'residential') {
    access = (i.jobAccess * 0.5 + i.transit * 0.5) / 100;
    served = (i.transit * 0.4 + i.health * 0.2 + i.police * 0.2 + i.fire * 0.2) / 100;
  } else if (zone === 'commercial') {
    access = (i.customerAccess * 0.6 + i.transit * 0.4) / 100;
    served = (i.transit * 0.6 + i.police * 0.4) / 100;
  } else if (zone === 'mixed') {
    access = (i.jobAccess * 0.275 + i.customerAccess * 0.27 + i.transit * 0.455) / 100;
    served = (i.transit * 0.49 + i.police * 0.29 + i.health * 0.11 + i.fire * 0.11) / 100;
  } else {
    access = (i.freightAccess * 0.5 + i.workerAccess * 0.5) / 100;
    served = (i.fire * 0.5 + i.freightAccess * 0.5) / 100;
  }
  const cityShare = smoothShare(city);
  const localTotal = local[0] + local[1] + local[2];
  const w = localTotal / (localTotal + TIER_MIX_LOCAL_HALF);
  const share: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const localShare = localTotal > 0 ? local[k] / localTotal : 0;
    share[k] = w * localShare + (1 - w) * cityShare[k];
  }
  return {
    zone,
    allowed,
    land,
    crowd,
    access: clamp(access, 0, 1),
    want: clamp((i.demand - 50) / 40, -1, 1),
    served: clamp(served, 0, 1),
    gloom: i.mood === undefined ? 0 : clamp((45 - i.mood) / 45, 0, 1),
    share,
    score,
  };
}

const ACCESS_LABEL: Record<DevZone, string> = {
  residential: 'Jobs and transit nearby',
  commercial: 'Customers and transit nearby',
  industrial: 'Freight and workers nearby',
  mixed: 'Homes, shops and transit nearby',
};
const SHORTAGE_LABEL: Record<DevZone, string> = {
  residential: 'The city is short of homes',
  commercial: 'Shops and offices are in demand',
  industrial: 'Industry is in demand',
  mixed: 'Homes and shops are in demand',
};
const GLUT_LABEL: Record<DevZone, string> = {
  residential: 'Plenty of empty homes already',
  commercial: 'Plenty of empty shops and offices',
  industrial: 'Little demand for more industry',
  mixed: 'Plenty of homes and shops already',
};

type Sink = (label: string, points: number) => void;

/** Net demand for one tier (pull minus push). With a `sink`, every term is reported as it is added. */
function evalTier(tier: ZoneDensity, s: Signals, sink?: Sink): number {
  let net = 0;
  const add = (label: string, points: number): void => {
    net += points;
    if (sink && Math.abs(points) >= 1) sink(label, points);
  };
  // How far this tier is from its balanced share: positive when under-represented, negative when over.
  const target = TARGET_TIER_MIX[s.allowed === 3 ? 3 : 2][tier - 1];
  const share = s.share[tier - 1];
  // Under-represented tiers pull up to 12; an over-represented one is pushed away by up to `pushMax`.
  const pull = target > 0 ? 12 * clamp((target - share) / target, 0, 1) : 0;
  const crowdedOut = (pushMax: number): number =>
    target > 0 && target < 1 ? -pushMax * clamp((share - target) / (1 - target), 0, 1) : 0;
  const mix = pull + crowdedOut(12);
  if (tier === 3) {
    if (s.zone === 'industrial') {
      add('Freight & worker scale', 22 * s.access);
      add('Industrial services & freight links', 10 * s.served);
    } else {
      add('Valuable land', 28 * s.land);
    }
    add(ACCESS_LABEL[s.zone], 18 * s.access);
    add(SHORTAGE_LABEL[s.zone], 22 * Math.max(0, s.want));
    add('Strong market for this lot', clamp((s.score - 50) * 0.8, 0, 24));
    add(s.zone === 'industrial' ? 'Major plants need strong scale' : 'Towers need a reason to rise', -8);
    add(
      s.zone === 'industrial' ? 'Traffic jams, blight or crime' : 'Crowded, noisy or polluted',
      -26 * s.crowd
    );
    add(
      s.zone === 'industrial'
        ? 'Needs freight access and fire cover for major plants'
        : 'Not enough transit and services for tall buildings',
      (-10 * Math.max(0, 0.55 - s.served)) / 0.55
    );
    add(GLUT_LABEL[s.zone], -14 * Math.max(0, -s.want));
    add('Unhappy city', -10 * s.gloom);
    add(
      pull > 0
        ? s.zone === 'industrial'
          ? 'Few major plants here yet'
          : 'Few tall buildings here yet'
        : s.zone === 'industrial'
          ? 'Plenty of major plants already'
          : 'Plenty of tall buildings already',
      pull + crowdedOut(14)
    );
  } else if (tier === 2) {
    add(s.zone === 'industrial' ? 'Mid-size workshops suit most lots' : 'Mid-rise suits most lots', 10);
    add('Healthy market for this lot', clamp((s.score - 40) * 0.4, 0, 10));
    if (s.zone === 'industrial') {
      add('Mid-size industrial corridor', 8 * clamp(1 - Math.abs(s.access - 0.45) * 1.6, 0, 1));
    } else {
      add('Land value suits mid-rise', 10 * clamp(1 - Math.abs(s.land - 0.45) * 1.8, 0, 1));
    }
    add(
      s.zone === 'industrial' ? 'Traffic jams, blight or crime' : 'Crowded, noisy or polluted',
      -10 * s.crowd
    );
    add(
      mix >= 0
        ? s.zone === 'industrial'
          ? 'Few mid-size plants here yet'
          : 'Few mid-rise buildings here yet'
        : s.zone === 'industrial'
          ? 'Plenty of mid-size plants already'
          : 'Plenty of mid-rise already',
      mix
    );
  } else {
    add(s.zone === 'industrial' ? 'Clear roads and low crime' : 'Quiet, clean streets', 12 * (1 - s.crowd));
    add(GLUT_LABEL[s.zone], 14 * Math.max(0, -s.want));
    add('Edge of the busy part of town', 14 * (1 - s.access));
    if (s.zone === 'industrial') {
      add('Local small-lot workshop', 8 * (1 - s.access));
      add('The market supports larger plants', -clamp((s.score - 45) * 0.5, 0, 15));
      add('High freight & worker access favours larger plants', -18 * Math.pow(s.access, 1.4));
    } else {
      add('Cheap land', 10 * (1 - s.land));
      add('The market supports more than low-rise', -clamp((s.score - 45) * 0.5, 0, 15));
      add('Land is too valuable for low-rise', -24 * Math.pow(s.land, 1.4));
    }
    add(
      s.zone === 'industrial' ? 'Strong demand: room for larger plants' : 'Strong demand: room to grow taller',
      -10 * Math.max(0, s.want) * (1 - s.crowd)
    );
    add(
      mix >= 0
        ? s.zone === 'industrial'
          ? 'Few small workshops here yet'
          : 'Few low-rise buildings here yet'
        : s.zone === 'industrial'
          ? 'Plenty of small workshops already'
          : 'Plenty of low-rise already',
      mix
    );
  }
  return net;
}

/**
 * Net demand per tier for a lot. `allowed` is the tallest tier the lot may hold (already capped by the painted
 * density, utilities, any High-Rise Ban and the market score); taller tiers are -Infinity.
 */
export function tierNets(
  zone: DevZone,
  inputs: DesirabilityInputs,
  local: readonly number[],
  city: TierMix,
  allowed: ZoneDensity,
  score = 50
): [number, number, number] {
  const s = readSignals(zone, inputs, local, city, allowed, score);
  return [
    evalTier(1, s),
    allowed >= 2 ? evalTier(2, s) : Number.NEGATIVE_INFINITY,
    allowed >= 3 ? evalTier(3, s) : Number.NEGATIVE_INFINITY,
  ];
}

function bestOf(nets: readonly number[], allowed: ZoneDensity): ZoneDensity {
  let best: ZoneDensity = 1;
  for (let t = 2; t <= allowed; t++) if (nets[t - 1] > nets[best - 1]) best = t as ZoneDensity;
  return best;
}

function cityMixForZone(cityMix: CivTierMix | undefined, zone: DevZone): TierMix {
  if (!cityMix) return [0, 0, 0];
  if (zone !== 'mixed') return cityMix[zone];
  const m = cityMix.mixed ?? [0, 0, 0];
  const r = cityMix.residential;
  const c = cityMix.commercial;
  return [
    m[0] + Math.round((r[0] + c[0]) * 0.25),
    m[1] + Math.round((r[1] + c[1]) * 0.25),
    m[2] + Math.round((r[2] + c[2]) * 0.25),
  ];
}

/** Tier demand for the lot at `t`, using the local mix grids and the civ's tallied city mix. */
export function lotTierDemand(
  ctx: WorldContext,
  t: Tile,
  des: Desirability,
  allowed: ZoneDensity,
  cityMix: CivTierMix | undefined,
  localExtra?: TierMix
): LotTierDemand {
  const zone = des.zone;
  const usesLocal = zone === 'residential' || zone === 'mixed';
  let local: TierMix = usesLocal ? tierMixAround(ctx, t.x, t.y, TIER_MIX_RADIUS) : NO_LOCAL;
  if (usesLocal && localExtra) {
    local = [local[0] + localExtra[0], local[1] + localExtra[1], local[2] + localExtra[2]];
  }
  const nets = tierNets(zone, des.inputs, local, cityMixForZone(cityMix, zone), allowed, des.score);
  return { zone, allowed, nets, best: bestOf(nets, allowed) };
}

/** Full breakdown of every allowed tier, for the inspector (builds term lists, so not for per-tick use). */
export function explainTierDemand(
  ctx: WorldContext,
  t: Tile,
  des: Desirability,
  allowed: ZoneDensity,
  cityMix: CivTierMix | undefined
): TierDemand[] {
  const usesLocal = des.zone === 'residential' || des.zone === 'mixed';
  const local = usesLocal ? tierMixAround(ctx, t.x, t.y, TIER_MIX_RADIUS) : NO_LOCAL;
  const s = readSignals(des.zone, des.inputs, local, cityMixForZone(cityMix, des.zone), allowed, des.score);
  const out: TierDemand[] = [];
  for (let tier = 1 as ZoneDensity; tier <= 3; tier = (tier + 1) as ZoneDensity) {
    const pulls: TierTerm[] = [];
    const pushes: TierTerm[] = [];
    const net =
      tier <= allowed
        ? evalTier(tier, s, (label, points) => (points > 0 ? pulls : pushes).push({ label, points }))
        : Number.NEGATIVE_INFINITY;
    pulls.sort((a, b) => b.points - a.points);
    pushes.sort((a, b) => a.points - b.points);
    out.push({ tier, net, pulls, pushes });
  }
  return out;
}

/**
 * A new building's tier: a softmax over the allowed tiers' nets, using one roll in [0, 1). Deterministic for a
 * given roll, so a seeded sim is reproducible.
 */
export function chooseTierByDemand(roll: number, nets: readonly number[], allowed: ZoneDensity): ZoneDensity {
  if (allowed <= 1) return 1;
  let top = Number.NEGATIVE_INFINITY;
  for (let t = 1; t <= allowed; t++) top = Math.max(top, nets[t - 1]);
  const weights: number[] = [];
  let total = 0;
  for (let t = 1; t <= allowed; t++) {
    const w = Math.exp((nets[t - 1] - top) / TIER_CHOICE_TEMPERATURE);
    weights.push(w);
    total += w;
  }
  let r = roll * total;
  for (let t = 1; t <= allowed; t++) {
    r -= weights[t - 1];
    if (r < 0) return t as ZoneDensity;
  }
  return allowed;
}

/**
 * The tier an existing building of `cur` should be offered next: one step up when the next tier clearly beats it
 * (TIER_UPGRADE_MARGIN), otherwise where it is (never above `allowed`, so a lot the market no longer supports
 * keeps the old rule: nothing is built over it, the decline pass handles it).
 */
export function upgradeTarget(nets: readonly number[], cur: ZoneDensity, allowed: ZoneDensity): ZoneDensity {
  if (cur >= allowed) return allowed;
  return nets[cur] - nets[cur - 1] >= TIER_UPGRADE_MARGIN ? ((cur + 1) as ZoneDensity) : cur;
}

/** How much the tier below beats the current one (<= 0 when it does not). 0 for tier I. */
export function densityDeclinePressure(nets: readonly number[], cur: ZoneDensity): number {
  if (cur <= 1) return 0;
  return Math.max(0, nets[cur - 2] - nets[cur - 1]);
}

/**
 * True when a mid-rise building (`cur === 2`) should shrink one tier because density demand moved strongly against it.
 * Tier-III skyscrapers carry built-in protection and never shrink due to tier-mix balancing — only severe desirability
 * collapse (see `shouldDecline` in desirability.ts) or fires/disasters can bring them down.
 */
export function shouldDensityDecline(nets: readonly number[], cur: ZoneDensity, zoneDemand: number): boolean {
  if (cur <= 1 || cur >= 3 || zoneDemand >= DENSITY_DECLINE_DEMAND_CEILING) return false;
  return densityDeclinePressure(nets, cur) >= TIER_DECLINE_MARGIN;
}

/** One plain sentence on what this lot wants, from its tier demand. Used by the inspector card. */
export function densityHeadline(
  tiers: readonly TierDemand[],
  allowed: ZoneDensity,
  painted: ZoneDensity,
  zone?: DevZone
): string {
  const roman = (n: number): string => (n === 3 ? 'III' : n === 2 ? 'II' : 'I');
  const live = tiers.filter((t) => t.tier <= allowed);
  let best = live[0];
  for (const t of live) if (t.net > best.net) best = t;
  const ind = zone === 'industrial';
  const label = ind
    ? best.tier === 3
      ? 'major heavy industry'
      : best.tier === 2
        ? 'mid-size plants'
        : 'small workshops'
    : best.tier === 3
      ? 'high-rise'
      : best.tier === 2
        ? 'mid-rise'
        : 'low-rise';
  if (allowed === 1) {
    return painted > 1
      ? `This block can only hold ${ind ? 'small workshops' : 'low-rise'} right now: improve the drags on its market score to let it scale up.`
      : `Painted for low density: it stays ${ind ? 'small-lot workshops' : 'low-rise'}.`;
  }
  const top = live.find((t) => t.tier === allowed)!;
  if (best.tier < allowed) {
    const why = top.pushes[0]?.label.toLowerCase();
    if (ind) {
      const topLabel = top.pushes[0]?.label ?? '';
      const tip = /traffic|blight|crime/i.test(topLabel)
        ? 'Ease street jams with freight rail or avenues, and add Police or Fire cover to let larger plants grow.'
        : /freight|fire/i.test(topLabel)
          ? 'Add a Logistics Hub, Warehouse, Freight Rail Depot, Cargo Quay, and Fire Station nearby.'
          : 'Add freight hubs, nearby homes for workers, or satisfy industrial goods demand to scale up.';
      return `This block wants ${label}${why ? `: ${why}` : ''}. ${tip}`;
    }
    return `This block wants ${label}${why ? `: ${why}` : ''}. ${
      top.pushes[0] && /crowd|noisy|polluted/i.test(top.pushes[0].label)
        ? 'Add transit or parks and cut the smog to let it grow taller.'
        : /transit|services/i.test(top.pushes[0]?.label ?? '')
          ? 'Add transit, police and clinics to let it grow taller.'
          : 'It will grow taller when the push eases.'
    }`;
  }
  if (ind) {
    return best.tier === 3
      ? 'This industrial block wants major heavy plants: strong freight, workers, and fire cover.'
      : `This industrial block wants ${label}${painted > best.tier ? ` (painted ${roman(painted)}, so larger plants are allowed)` : ''}.`;
  }
  if (zone === 'mixed') {
    return best.tier === 3
      ? 'This mixed-use block wants a live-work tower: strong homes and retail demand on well-connected land.'
      : `This mixed-use block wants ${label}${painted > best.tier ? ` (painted ${roman(painted)}, so taller is allowed)` : ''}.`;
  }
  return best.tier === 3
    ? 'This block wants high-rise: valuable, well-connected land.'
    : `This block wants ${label}${painted > best.tier ? ` (painted ${roman(painted)}, so taller is allowed)` : ''}.`;
}
