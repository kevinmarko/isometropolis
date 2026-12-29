/**
 * Unified 3D Heatmap Lens evaluators & metadata.
 *
 * Pure, zero-DOM simulation module (never reads `ctx.year` or `ctx.month`).
 * Reused by `src/render3d/overlays3d.ts` (3D draped terrain/water tints) and `src/ui/heatmapLensBar.ts` (legend & UI).
 */
import type { ResourceNode, Tile, WorldContext } from '../types.ts';
import { getServiceReach, getServiceStrength, getTileOccupants, isResidentialServiceTarget } from './serviceCapacity.ts';
import { isFishShoal } from './fishing.ts';
import { getTileParkingPressure } from './parkingEconomy.ts';
import { getTileTelecomSignal } from './telecom.ts';
import { getEffectiveRoadStyle } from './constants.ts';
import { isWaterTile } from '../render3d/coords3d.ts';

export type HeatmapLensId = 'none' | 'landValue' | 'pollution' | 'rent' | 'coverageGaps' | 'parking' | 'telecom' | 'resources';

export type HeatmapRGB = [number, number, number];

export interface HeatmapLensDef {
  id: Exclude<HeatmapLensId, 'none'>;
  label: string;
  shortLabel: string;
  icon: string;
  hint: string;
  kind: 'gradient' | 'swatches';
  gradientCss?: string;
  lowLabel?: string;
  highLabel?: string;
  swatches?: ReadonlyArray<{ label: string; color: string }>;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
function ramp(stops: ReadonlyArray<[number, HeatmapRGB]>, v: number): HeatmapRGB {
  const x = Math.max(0, Math.min(1, v));
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i][0]) {
      const [p0, c0] = stops[i - 1];
      const [p1, c1] = stops[i];
      const t = (x - p0) / Math.max(1e-6, p1 - p0);
      return [lerp(c0[0], c1[0], t), lerp(c0[1], c1[1], t), lerp(c0[2], c1[2], t)];
    }
  }
  return stops[stops.length - 1][1];
}

/** Rent pressure 0..1 -> calm teal (affordable) -> warm gold -> coral -> crimson (affordability squeeze). */
export function rentColor(v: number): HeatmapRGB {
  return ramp(
    [
      [0, [0.12, 0.72, 0.68]],
      [0.38, [0.95, 0.80, 0.25]],
      [0.68, [0.96, 0.44, 0.24]],
      [1, [0.82, 0.12, 0.28]],
    ],
    v
  );
}

/** Coverage gap 0..1 -> soft emerald (well covered) -> amber (stretched/far) -> bright crimson (uncovered/offline). */
export function coverageGapColor(v: number): HeatmapRGB {
  return ramp(
    [
      [0, [0.16, 0.78, 0.46]],
      [0.38, [0.96, 0.76, 0.16]],
      [0.68, [0.96, 0.42, 0.14]],
      [1, [0.94, 0.16, 0.24]],
    ],
    v
  );
}

/** Parking pressure 0..1 -> cerulean slate (ample) -> warm sand gold (filling) -> terracotta -> deep burgundy (shortage). */
export function parkingPressureColor(v: number): HeatmapRGB {
  return ramp(
    [
      [0.0, [0.18, 0.56, 0.72]],
      [0.38, [0.90, 0.73, 0.30]],
      [0.68, [0.85, 0.41, 0.25]],
      [1.0, [0.54, 0.10, 0.24]],
    ],
    v
  );
}

/** Telecom signal 0..1 -> slate-indigo (no signal) -> vibrant electric indigo -> crisp cyan-aqua (full fiber). */
export function telecomSignalColor(v: number): HeatmapRGB {
  return ramp(
    [
      [0.0, [0.28, 0.36, 0.68]],
      [0.45, [0.38, 0.44, 0.98]],
      [0.80, [0.12, 0.82, 0.94]],
      [1.0, [0.24, 0.96, 0.86]],
    ],
    v
  );
}

export const HEATMAP_LENS_DEFS: ReadonlyArray<HeatmapLensDef> = [
  {
    id: 'landValue',
    label: 'Land Value',
    shortLabel: 'Value',
    icon: '💎',
    hint: 'Parks, water and services lift land value; smog and noise lower it.',
    kind: 'gradient',
    gradientCss: 'linear-gradient(90deg,#ad4d0f,#c29438,#29bdf5,#a84cfa)',
    lowLabel: 'Low',
    highLabel: 'Prime',
  },
  {
    id: 'pollution',
    label: 'Pollution',
    shortLabel: 'Smog',
    icon: '🌫️',
    hint: 'Amber to magenta smog from heavy industry, power plants and jammed roads.',
    kind: 'gradient',
    gradientCss: 'linear-gradient(90deg,#f2c738,#f56b24,#eb2e8f)',
    lowLabel: 'Light',
    highLabel: 'Severe',
  },
  {
    id: 'rent',
    label: 'Rent Pressure',
    shortLabel: 'Rent',
    icon: '🏠',
    hint: 'Teal is affordable; coral/crimson shows a rent squeeze. Add lofts, housing or Rent Stabilization.',
    kind: 'gradient',
    gradientCss: 'linear-gradient(90deg,#1fb8ad,#f2cc40,#f5703d,#d11f47)',
    lowLabel: 'Affordable',
    highLabel: 'Squeeze',
  },
  {
    id: 'coverageGaps',
    label: 'Coverage Gaps',
    shortLabel: 'Gaps',
    icon: '🛡️',
    hint: 'Amber means stretched stations; red marks buildings missing roads, power, water or police/fire/school/health reach.',
    kind: 'gradient',
    gradientCss: 'linear-gradient(90deg,#29c775,#f5c229,#f56b24,#f0293d)',
    lowLabel: 'Covered',
    highLabel: 'Critical gap',
  },
  {
    id: 'parking',
    label: 'Parking Pressure',
    shortLabel: 'Parking',
    icon: '🅿️',
    hint: 'Blue means ample curb & garage stalls; gold is filling; burgundy shows drivers circling. Build Parking Garages or transit.',
    kind: 'gradient',
    gradientCss: 'linear-gradient(90deg,#2e8fb8 0%,#e6ba4d 38%,#d96940 68%,#8a1a3d 100%)',
    lowLabel: 'Ample',
    highLabel: 'Shortage',
  },
  {
    id: 'telecom',
    label: 'Broadband Signal',
    shortLabel: 'Signal',
    icon: '📡',
    hint: 'Indigo to bright cyan shows wireless & fiber coverage boosting offices and high-tech parks. Build Cell Towers on hills or Fiber Hubs downtown.',
    kind: 'gradient',
    gradientCss: 'linear-gradient(90deg,#475cad 0%,#6170fa 45%,#1fd1f0 80%,#3df5db 100%)',
    lowLabel: 'No signal',
    highLabel: 'Fiber',
  },
  {
    id: 'resources',
    label: 'Resource Deposits',
    shortLabel: 'Deposits',
    icon: '⛏️',
    hint: 'Mine coal seams, tap oil fields, quarry stone/ore, log timber, or send fishing boats to teal shoals.',
    kind: 'swatches',
    swatches: [
      { label: 'Coal', color: '#2b2d34' },
      { label: 'Oil', color: '#1b2b4a' },
      { label: 'Gold', color: '#facc15' },
      { label: 'Stone', color: '#cbd5e1' },
      { label: 'Timber', color: '#22c55e' },
      { label: 'Fish', color: '#2dd4bf' },
    ],
  },
];

export interface RentContext {
  civBaseById: Map<number, number>;
  districtPressureById: Map<number, number>;
  districtPolicyReliefById: Map<number, number>;
}

/**
 * Precomputes per-civ tax/occupancy rent baselines and per-district pressure/policy relief once per tint build.
 */
export function buildRentContext(state: Pick<WorldContext, 'civs' | 'districts'>): RentContext {
  const civBaseById = new Map<number, number>();
  const districtPressureById = new Map<number, number>();
  const districtPolicyReliefById = new Map<number, number>();

  for (const civ of state.civs) {
    const resTax = civ.taxPolicy ? civ.taxPolicy.residentialTaxPct : civ.taxRate;
    const occ = civ.housingCap > 0 ? civ.population / civ.housingCap : civ.population > 0 ? 1.15 : 0.4;
    const base = Math.max(0, resTax - 8) * 2.4 + Math.max(0, occ - 0.85) * 70;
    civBaseById.set(civ.id, base);
    for (const dr of civ.neighborhoodReport?.districtReports ?? []) {
      districtPressureById.set(dr.districtId, dr.housingPressurePct ?? 0);
    }
  }

  for (const d of state.districts) {
    let relief = 0;
    if (d.policies?.inclusionaryZoning && d.policies?.rentStabilization) relief = 26;
    else if (d.policies?.inclusionaryZoning) relief = 18;
    else if (d.policies?.rentStabilization) relief = 15;
    districtPolicyReliefById.set(d.id, relief);
  }

  return { civBaseById, districtPressureById, districtPolicyReliefById };
}

/** Normalized 0..1 rent pressure score for developed/zoned land tiles, or NaN on water / empty wilderness. */
export function tileRentScore(t: Tile | undefined | null, ctx: RentContext | null): number {
  if (!t || isWaterTile(t) || t.elevation <= 0) return NaN;
  if (t.ownerCivId === null && t.structure === 'none') return NaN;
  // Leave empty unzoned grass/hills untinted so actual neighborhoods and zoned districts read clearly.
  if (t.structure === 'none' && t.zone === 'none') return NaN;
  const isLoft = t.structure === 'loft_apartments';
  const effLv = Math.max(10, (t.landValue ?? 40) - (isLoft ? 12 : 0));
  const lvTerm = Math.max(0, effLv - 28) * 0.92;
  const civBase = t.ownerCivId !== null && ctx ? (ctx.civBaseById.get(t.ownerCivId) ?? 0) : 0;
  const distId = t.districtId ?? null;
  const distPress = distId !== null && ctx ? (ctx.districtPressureById.get(distId) ?? 0) : 0;
  const distRelief = distId !== null && ctx ? (ctx.districtPolicyReliefById.get(distId) ?? 0) : 0;
  const raw = distPress > 0 ? lvTerm * 0.52 + distPress * 0.48 + civBase * 0.4 - distRelief : 14 + lvTerm * 0.78 + civBase * 0.65;
  return Math.max(0, Math.min(1, raw / 100));
}

/**
 * Normalized 0..1 utility & service coverage gap severity for a tile, or NaN on water / unclaimed land.
 * Higher = worse gap (`0.95` missing utility, `0.92` unserved occupied lot, `0.62` far/weak, `0.34` partial).
 */
export function tileCoverageGapScore(t: Tile | undefined | null, state: WorldContext | null): number {
  if (!t || isWaterTile(t) || t.elevation <= 0) return NaN;
  if (t.ownerCivId === null) return NaN;
  const hasBuilding = t.structure !== 'none';
  const hasZone = t.zone !== 'none';
  if (!hasBuilding && !hasZone) return 0;

  if (t.missingUtility === 'road' || t.missingUtility === 'power' || t.missingUtility === 'water') {
    return 0.95;
  }
  if (!state) return 0;

  const isRes = isResidentialServiceTarget(t);
  const occupants = getTileOccupants(state, t.x, t.y);
  const kinds: ReadonlyArray<'police' | 'fire' | 'education' | 'health'> = isRes
    ? ['police', 'fire', 'education', 'health']
    : ['police', 'fire'];

  let worst = 0;
  for (const k of kinds) {
    const q = getServiceStrength(state, k, t.x, t.y);
    if (q <= 0) {
      if (occupants > 0 || (isRes && hasBuilding)) worst = Math.max(worst, 0.92);
      else if (hasBuilding) worst = Math.max(worst, 0.55);
      continue;
    }
    const reach = getServiceReach(state, k, t.x, t.y);
    if (reach === 'far' || q < 40) worst = Math.max(worst, 0.62);
    else if (q < 80) worst = Math.max(worst, 0.34);
  }
  return worst > 0 ? worst : 0.06;
}

/** Normalized `0..1` parking pressure on built/road tiles (NaN on water/empty wilderness so rural land stays clean). */
export function tileParkingPressureScore(t: Tile | undefined | null, state: WorldContext | null): number {
  if (!t || isWaterTile(t) || t.elevation <= 0) return NaN;
  if (t.structure === 'none' && t.zone === 'none') return NaN;
  if (t.isTunnel || t.elevatedDeck?.kind === 'highway') return NaN;
  if (t.structure === 'highway_ramp' || t.structure === 'highway_interchange' || t.structure === 'quay') return NaN;
  if (t.structure === 'road' || t.structure === 'bridge') {
    const rs = getEffectiveRoadStyle(t);
    if (rs === 'highway' || rs === 'highway_elevated') return NaN;
  }
  const base = getTileParkingPressure(state, t.x, t.y);
  if (base <= 0.02) return base;
  if (t.structure === 'parking_garage') return Math.max(0.04, base - 0.22);
  if (t.structure === 'road' && t.noStreetParking) return Math.min(1, base + 0.10);
  if (
    t.zone === 'commercial' ||
    t.zone === 'mixed' ||
    t.structure === 'office_tower' ||
    t.structure === 'department_store'
  ) {
    return Math.min(1, base + 0.08);
  }
  if (t.zone === 'residential' && (t.zoneDensity ?? 1) <= 1) {
    return Math.max(0, base - 0.06);
  }
  return base;
}

/** Normalized `0..1` telecom/broadband signal on any lit coverage ring tile or zoned/built dead-zone (NaN on water / empty zero-signal land). */
export function tileTelecomSignalScore(t: Tile | undefined | null, state: WorldContext | null): number {
  if (!t || isWaterTile(t) || t.elevation <= 0) return NaN;
  const sig = getTileTelecomSignal(state, t.x, t.y);
  if (sig > 0) return Math.max(0, Math.min(1, sig / 100));
  if (t.structure === 'none' && t.zone === 'none') return NaN;
  return 0;
}

const RESOURCE_COLOR: Record<Exclude<ResourceNode, 'none'>, HeatmapRGB> = {
  coal: [0.18, 0.19, 0.22],
  oil: [0.10, 0.17, 0.34],
  gold_ore: [0.98, 0.82, 0.12],
  stone: [0.80, 0.84, 0.88],
  timber: [0.15, 0.78, 0.38],
  berries: [0.92, 0.38, 0.68],
  fish: [0.18, 0.84, 0.76],
};

/** Discrete high-contrast RGB + alpha for resource deposits (land deposits and shallow-water fish shoals). */
export function tileResourceTint(t: Tile | undefined | null): { rgb: HeatmapRGB; alpha: number } | null {
  if (!t || t.resourceNode === 'none') return null;
  if (t.resourceNode === 'fish' && !isFishShoal(t)) return null;
  const rgb = RESOURCE_COLOR[t.resourceNode];
  if (!rgb) return null;
  const amt = Math.max(0, Number.isFinite(t.resourceAmount) ? t.resourceAmount : 100);
  const strength = Math.min(1, amt / 120);
  const alpha =
    t.resourceNode === 'coal' || t.resourceNode === 'oil'
      ? 0.58 + strength * 0.28
      : t.resourceNode === 'fish'
        ? 0.42 + strength * 0.34
        : 0.45 + strength * 0.32;
  return { rgb, alpha };
}
