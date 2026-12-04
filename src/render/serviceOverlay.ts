/**
 * The Services map overlay: how well police, fire, schools or hospitals reach each tile, after capacity.
 *
 * One overlay with a picker (the four kinds, plus All for the worst of them) instead of separate overlay buttons.
 * The picked kind lives here so both painters (the map, renderWorld's drawOverlayTint, and the minimap) read the
 * same one without threading it through every call. Colours come from the last city-systems pass
 * (serviceCapacity.ts), so they cost a few typed-array reads per tile.
 *
 * What a tile shows, for the picked kind:
 *   - a station of that kind: its own load, green when it keeps up, amber at half, red when swamped;
 *   - a tile in a station's radius: its strength, green (100%) / yellow (50%+) / orange (under 50%, overloaded);
 *   - a tile past every radius whose residents travel to a station further away: violet, fading with distance
 *     (they are served, slowly, at reduced strength: a debt on land value, safety, health and schooling);
 *   - a tile with residents and no station of that kind anywhere: red, the gap worth a new station;
 *   - empty land with no service, and unclaimed land: no tint, so the map stays readable.
 */
import {
  getServiceReach,
  getServiceStrength,
  getStationLoad,
  getTileOccupants,
  isResidentialServiceTarget,
  serviceKindOf,
  type ServiceKind,
  type StationForecast,
  type StationLoad,
} from '../sim/serviceCapacity.ts';
import type { Tile, WorldContext } from '../types.ts';

/** What the overlay picker can show: one service, or 'all' (each tile's worst service). */
export type ServiceOverlayKind = ServiceKind | 'all';

export const SERVICE_KINDS: readonly ServiceKind[] = ['police', 'fire', 'education', 'health'];
export const SERVICE_OVERLAY_KINDS: readonly ServiceOverlayKind[] = ['police', 'fire', 'education', 'health', 'all'];

export const SERVICE_KIND_LABEL: Record<ServiceOverlayKind, string> = {
  police: 'Police',
  fire: 'Fire',
  education: 'Schools',
  health: 'Health',
  all: 'All services (worst)',
};

let activeKind: ServiceOverlayKind = 'police';

export function getServiceOverlayKind(): ServiceOverlayKind {
  return activeKind;
}

export function setServiceOverlayKind(kind: ServiceOverlayKind): void {
  activeKind = kind;
}

export function isServiceOverlayKind(v: unknown): v is ServiceOverlayKind {
  return typeof v === 'string' && (SERVICE_OVERLAY_KINDS as readonly string[]).includes(v);
}

/** The kind after `kind` in picker order (wraps), for cycling with the overlay's key. */
export function nextServiceOverlayKind(kind: ServiceOverlayKind): ServiceOverlayKind {
  const i = SERVICE_OVERLAY_KINDS.indexOf(kind);
  return SERVICE_OVERLAY_KINDS[(i + 1) % SERVICE_OVERLAY_KINDS.length];
}

/** How a tile reads, worst to best, with its colour. */
export type ServiceTintLevel = 'gap' | 'far' | 'weak' | 'half' | 'full' | 'station';

/** Worst first, for the All view. */
const LEVEL_RANK: Record<ServiceTintLevel, number> = { gap: 0, far: 1, weak: 2, half: 3, full: 4, station: 5 };

export interface ServiceTint {
  level: ServiceTintLevel;
  /** #rrggbb */
  hex: string;
  /** Map tint opacity 0..1. */
  alpha: number;
  /** For the All view: which service is the worst here. */
  kind?: ServiceKind;
}

const GREEN = '#22c55e';
const YELLOW = '#eab308';
const ORANGE = '#f97316';
const RED = '#ef4444';
const VIOLET = '#a855f7';

/** Tint of tile `t` for service `kind` (or the worst of all four), or null for no tint (water, empty unserved land). */
export function serviceOverlayTint(ctx: WorldContext, t: Tile, kind: ServiceOverlayKind): ServiceTint | null {
  // Claimed land only: a station's circle also covers wild forest and beach, and tinting those buries the city.
  if (t.elevation <= 0 || t.ownerCivId === null) return null;
  if (kind !== 'all') return kindTint(ctx, t, kind);
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const station = getStationLoad(ctx, ox, oy);
  if (station) return kindTint(ctx, t, station.kind);
  const ownKind = t.buildProgress >= 80 ? serviceKindOf(t.structure) : null;
  if (ownKind) return { level: 'station', hex: GREEN, alpha: 0.85, kind: ownKind };
  let worst: ServiceTint | null = null;
  for (const k of SERVICE_KINDS) {
    const c = kindTint(ctx, t, k);
    if (c && (!worst || LEVEL_RANK[c.level] < LEVEL_RANK[worst.level])) worst = c;
  }
  return worst;
}

function kindTint(ctx: WorldContext, t: Tile, kind: ServiceKind): ServiceTint | null {
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const station = getStationLoad(ctx, ox, oy);
  if (station && station.kind === kind) {
    const hex = station.ratio >= 0.999 ? GREEN : station.ratio >= 0.5 ? YELLOW : RED;
    return { level: 'station', hex, alpha: 0.85, kind };
  }
  if (t.buildProgress >= 80 && serviceKindOf(t.structure) === kind) {
    return { level: 'station', hex: GREEN, alpha: 0.85, kind };
  }
  if ((kind === 'education' || kind === 'health') && !isResidentialServiceTarget(t)) {
    return null;
  }
  const q = getServiceStrength(ctx, kind, t.x, t.y);
  if (q > 0 && getServiceReach(ctx, kind, t.x, t.y) === 'far') {
    // Stronger violet near a station (about 50%), paler at the floor far away (about 10%).
    // Empty land shows it at half strength: where a new home would land, without burying the city in violet.
    const alpha = 0.22 + Math.min(1, q / 50) * 0.33;
    const homes = t.structure !== 'none' || getTileOccupants(ctx, t.x, t.y) > 0;
    return { level: 'far', hex: VIOLET, alpha: homes ? alpha : alpha * 0.5, kind };
  }
  if (q >= 100) return { level: 'full', hex: GREEN, alpha: 0.4, kind };
  if (q >= 50) return { level: 'half', hex: YELLOW, alpha: 0.48, kind };
  if (q > 0) return { level: 'weak', hex: ORANGE, alpha: 0.55, kind };
  if (getTileOccupants(ctx, t.x, t.y) > 0) return { level: 'gap', hex: RED, alpha: 0.6, kind };
  return null;
}

export function tintToCss(c: ServiceTint): string {
  const n = parseInt(c.hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${c.alpha})`;
}

export const fmtResidents = (n: number): string => Math.round(n).toLocaleString('en-US');

/** "≈1,850 residents for 1,200 capacity → 65%", plus who it would help. */
export function forecastText(f: StationForecast): string {
  if (f.residentsInRange <= 0) return `No residents in reach yet · capacity ${fmtResidents(f.capacity)}`;
  const pct = Math.round(f.ratio * 100);
  const head =
    f.load < f.residentsInRange - 0.5
      ? `≈${fmtResidents(f.load)} of ${fmtResidents(f.residentsInRange)} residents (shared)`
      : `≈${fmtResidents(f.load)} residents`;
  const helps = f.underservedInRange >= 1 ? ` · helps ${fmtResidents(f.underservedInRange)} underserved` : '';
  return `${head} / cap ${fmtResidents(f.capacity)} → ${pct}%${helps}`;
}

/** Live station load summary text & colour for any cell `(x, y)` of a `1x1..4x4` service building. */
export function liveStationLoadLine(
  ctx: WorldContext,
  x: number,
  y: number
): { text: string; color: string; load: StationLoad } | null {
  const l = getStationLoad(ctx, x, y);
  if (!l) return null;
  const pct = Math.round(l.ratio * 100);
  const color = l.ratio >= 0.999 ? '#4ade80' : l.ratio >= 0.5 ? '#facc15' : '#f87171';
  return {
    text: `Serving ≈${fmtResidents(l.load)} / cap ${fmtResidents(l.capacity)} → ${pct}%`,
    color,
    load: l,
  };
}
