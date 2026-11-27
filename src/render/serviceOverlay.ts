/**
 * The Services map overlay: how well police, fire, schools or hospitals reach each tile, after capacity.
 *
 * One overlay with a picker (the four kinds) instead of four overlay buttons. The picked kind lives here so both
 * painters (the map, renderWorld's drawOverlayTint, and the minimap) read the same one without threading it through
 * every call. Colours come from the last city-systems pass (serviceCapacity.ts), so they cost a few typed-array
 * reads per tile.
 *
 * What a tile shows, for the picked kind:
 *   - a station of that kind: its own load, green when it keeps up, amber at half, red when swamped;
 *   - any other tile: the best strength reaching it, green (100%) / yellow (50%+) / orange (under 50%);
 *   - a tile with residents and no service at all: red, the gap worth a new station;
 *   - empty land with no service, and unclaimed land: no tint, so the map stays readable.
 */
import {
  getServiceStrength,
  getStationLoad,
  getTileOccupants,
  type ServiceKind,
  type StationForecast,
} from '../sim/serviceCapacity.ts';
import type { Tile, WorldContext } from '../types.ts';

export const SERVICE_OVERLAY_KINDS: readonly ServiceKind[] = ['police', 'fire', 'education', 'health'];

export const SERVICE_KIND_LABEL: Record<ServiceKind, string> = {
  police: 'Police',
  fire: 'Fire',
  education: 'Schools',
  health: 'Health',
};

let activeKind: ServiceKind = 'police';

export function getServiceOverlayKind(): ServiceKind {
  return activeKind;
}

export function setServiceOverlayKind(kind: ServiceKind): void {
  activeKind = kind;
}

/** The kind after `kind` in picker order (wraps), for cycling with the overlay's key. */
export function nextServiceOverlayKind(kind: ServiceKind): ServiceKind {
  const i = SERVICE_OVERLAY_KINDS.indexOf(kind);
  return SERVICE_OVERLAY_KINDS[(i + 1) % SERVICE_OVERLAY_KINDS.length];
}

/** How a tile reads, worst to best, with its colour. */
export type ServiceTintLevel = 'gap' | 'weak' | 'half' | 'full' | 'station';

export interface ServiceTint {
  level: ServiceTintLevel;
  /** #rrggbb */
  hex: string;
  /** Map tint opacity 0..1. */
  alpha: number;
}

const GREEN = '#22c55e';
const YELLOW = '#eab308';
const ORANGE = '#f97316';
const RED = '#ef4444';

/** Tint of tile `t` for service `kind`, or null for no tint (water, or empty unserved land). */
export function serviceOverlayTint(ctx: WorldContext, t: Tile, kind: ServiceKind): ServiceTint | null {
  // Claimed land only: a station's circle also covers wild forest and beach, and tinting those buries the city.
  if (t.elevation <= 0 || t.ownerCivId === null) return null;
  const station = getStationLoad(ctx, t.x, t.y);
  if (station && station.kind === kind) {
    const hex = station.ratio >= 0.999 ? GREEN : station.ratio >= 0.5 ? YELLOW : RED;
    return { level: 'station', hex, alpha: 0.85 };
  }
  const q = getServiceStrength(ctx, kind, t.x, t.y);
  if (q >= 100) return { level: 'full', hex: GREEN, alpha: 0.4 };
  if (q >= 50) return { level: 'half', hex: YELLOW, alpha: 0.48 };
  if (q > 0) return { level: 'weak', hex: ORANGE, alpha: 0.55 };
  if (getTileOccupants(ctx, t.x, t.y) > 0) return { level: 'gap', hex: RED, alpha: 0.6 };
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
