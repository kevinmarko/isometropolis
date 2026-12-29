/**
 * Pinnable Mini-Watch Cards model: lets players pin any intersection, mine/deposit, service/transit station,
 * or building to a compact live HUD tray with rolling sparklines and one-click jump-to-tile.
 *
 * Pure, zero-DOM simulation module (never reads `ctx.year` or `ctx.month`).
 */
import type { Tile, WorldContext } from '../types.ts';
import { STRUCTURE_DEFS, getMultiTileSize } from './constants.ts';
import { getStationLoad } from './serviceCapacity.ts';
import { BUSY_TRAFFIC_LOAD, CONGESTED_TRAFFIC_LOAD } from './trafficThresholds.ts';
import { isRoadPassable } from './maritime.ts';

export type WatchCardKind = 'intersection' | 'mine' | 'station' | 'building' | 'tile';
export type WatchSeverity = 'ok' | 'warn' | 'crit';

export interface WatchCardPin {
  id: string;
  x: number;
  y: number;
  kind: WatchCardKind;
  label: string;
}

export interface WatchCardMetric {
  label: string;
  value: string;
  tone?: WatchSeverity;
}

export interface WatchCardSnapshot {
  id: string;
  x: number;
  y: number;
  kind: WatchCardKind;
  icon: string;
  title: string;
  subtitle: string;
  severity: WatchSeverity;
  metrics: WatchCardMetric[];
  primaryValue: number | null;
  alertText?: string;
}

export const MAX_WATCH_CARDS = 6;
export const WATCH_SPARK_MAX_SAMPLES = 12;

const MINE_STRUCTURES = new Set([
  'coal_mine',
  'oil_derrick',
  'mine',
  'quarry',
  'lumber_camp',
  'fishing_wharf',
  'fishery_cannery',
]);

const TRANSIT_STATION_STRUCTURES = new Set([
  'transit_depot',
  'train_station',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'metro_station',
  'ferry_terminal',
  'ferry_transit_hub',
  'gondola_station',
  'funicular_station',
  'regional_airport',
  'international_airport',
]);

const UTILITY_STATION_STRUCTURES = new Set([
  'power_plant',
  'solar_plant',
  'wind_turbine',
  'offshore_wind',
  'fusion_reactor',
  'water_pump',
  'water_tower',
  'desalination_plant',
  'recycling_center',
]);

const SERVICE_STATION_STRUCTURES = new Set([
  'fire_station',
  'fire_aviation_base',
  'police_station',
  'police_hq',
  'hospital',
  'neighborhood_clinic',
  'medical_research_center',
  'school',
  'university',
  'library',
  'emergency_ops_center',
]);

const RESOURCE_LABEL: Record<string, string> = {
  coal: 'Coal seam',
  oil: 'Oil field',
  gold_ore: 'Gold ore',
  stone: 'Stone quarry',
  timber: 'Timber',
  berries: 'Berries',
  fish: 'Fish shoal',
};

export function resolvePinAnchor(state: Pick<WorldContext, 'tiles'>, x: number, y: number): { id: string; x: number; y: number } | null {
  const raw = state.tiles[Math.round(y)]?.[Math.round(x)];
  if (!raw) return null;
  const ax = raw.multiTileOrigin ? raw.multiTileOrigin.x : raw.x;
  const ay = raw.multiTileOrigin ? raw.multiTileOrigin.y : raw.y;
  const anchor = state.tiles[ay]?.[ax] ?? raw;
  return { id: `tile:${anchor.x},${anchor.y}`, x: anchor.x, y: anchor.y };
}

function countRoadNeighbors(state: Pick<WorldContext, 'tiles'>, x: number, y: number): number {
  let n = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const nb = state.tiles[y + dy]?.[x + dx];
    if (nb && isRoadPassable(nb)) n++;
  }
  return n;
}

export function classifyWatchTarget(state: Pick<WorldContext, 'tiles'>, x: number, y: number): WatchCardPin | null {
  const anchor = resolvePinAnchor(state, x, y);
  if (!anchor) return null;
  const t = state.tiles[anchor.y]?.[anchor.x];
  if (!t) return null;

  const defLabel = STRUCTURE_DEFS[t.structure]?.label ?? t.structure.replace(/_/g, ' ');
  if (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'highway_interchange' || t.structure === 'highway_ramp') {
    const isInt = countRoadNeighbors(state, anchor.x, anchor.y) >= 3 || t.structure === 'highway_interchange';
    return {
      id: anchor.id,
      x: anchor.x,
      y: anchor.y,
      kind: 'intersection',
      label: isInt ? `Intersection (${anchor.x}, ${anchor.y})` : `Road (${anchor.x}, ${anchor.y})`,
    };
  }
  if (MINE_STRUCTURES.has(t.structure) || (t.structure === 'none' && t.resourceNode !== 'none')) {
    const resName = t.resourceNode !== 'none' ? (RESOURCE_LABEL[t.resourceNode] ?? t.resourceNode) : 'Deposit';
    return {
      id: anchor.id,
      x: anchor.x,
      y: anchor.y,
      kind: 'mine',
      label: t.structure !== 'none' ? defLabel : resName,
    };
  }
  if (SERVICE_STATION_STRUCTURES.has(t.structure) || TRANSIT_STATION_STRUCTURES.has(t.structure) || UTILITY_STATION_STRUCTURES.has(t.structure) || t.hasSubwayStation) {
    return {
      id: anchor.id,
      x: anchor.x,
      y: anchor.y,
      kind: 'station',
      label: defLabel,
    };
  }
  if (t.structure !== 'none') {
    return {
      id: anchor.id,
      x: anchor.x,
      y: anchor.y,
      kind: 'building',
      label: defLabel,
    };
  }
  return {
    id: anchor.id,
    x: anchor.x,
    y: anchor.y,
    kind: 'tile',
    label: `Tile (${anchor.x}, ${anchor.y})`,
  };
}

function worstTone(a: WatchSeverity, b: WatchSeverity): WatchSeverity {
  if (a === 'crit' || b === 'crit') return 'crit';
  if (a === 'warn' || b === 'warn') return 'warn';
  return 'ok';
}

function iconForPin(kind: WatchCardKind, t: Tile | undefined): string {
  if (kind === 'intersection') return '🚦';
  if (kind === 'mine') return t?.resourceNode === 'fish' ? '🐟' : t?.resourceNode === 'oil' ? '🛢️' : '⛏️';
  if (kind === 'station') {
    if (t && TRANSIT_STATION_STRUCTURES.has(t.structure)) return '🚉';
    if (t && UTILITY_STATION_STRUCTURES.has(t.structure)) return '⚡';
    return '🏛️';
  }
  if (kind === 'building') return '🏢';
  return '📍';
}

function countServingLines(state: WorldContext, t: Tile): { lines: number; riders: number } {
  const { w, h } = getMultiTileSize(t);
  const ox = t.x;
  const oy = t.y;
  let lines = 0;
  let riders = 0;
  for (const l of state.transitLines) {
    const path = l.path;
    if (!path) continue;
    const hit = path.some((c) => c.x >= ox - 1 && c.x <= ox + w && c.y >= oy - 1 && c.y <= oy + h);
    if (hit) {
      lines++;
      riders += Math.round(l.riders ?? 0);
    }
  }
  return { lines, riders };
}

export function evaluateWatchCard(state: WorldContext, pin: WatchCardPin): WatchCardSnapshot {
  const t = state.tiles[pin.y]?.[pin.x];
  if (!t) {
    return {
      id: pin.id,
      x: pin.x,
      y: pin.y,
      kind: pin.kind,
      icon: '📍',
      title: pin.label,
      subtitle: `(${pin.x}, ${pin.y})`,
      severity: 'warn',
      metrics: [{ label: 'Status', value: 'Off map', tone: 'warn' }],
      primaryValue: null,
    };
  }

  let severity: WatchSeverity = 'ok';
  const metrics: WatchCardMetric[] = [];
  let primaryValue: number | null = null;
  let alertText: string | undefined;

  if (pin.kind === 'intersection') {
    const load = Math.round(t.trafficLoad ?? 0);
    primaryValue = load;
    const loadTone: WatchSeverity = load >= CONGESTED_TRAFFIC_LOAD ? 'crit' : load >= BUSY_TRAFFIC_LOAD ? 'warn' : 'ok';
    severity = worstTone(severity, loadTone);
    const loadWord = load >= CONGESTED_TRAFFIC_LOAD ? 'Jammed' : load >= BUSY_TRAFFIC_LOAD ? 'Busy' : 'Free';
    metrics.push({ label: 'Traffic', value: `${load}% ${loadWord}`, tone: loadTone });
    const transitCov = Math.round(t.transitCoverage ?? 0);
    metrics.push({ label: 'Transit', value: `${transitCov}%`, tone: loadTone === 'crit' && transitCov < 30 ? 'warn' : 'ok' });
    if (t.roadCondition !== undefined) {
      const cond = Math.round(t.roadCondition);
      const condTone: WatchSeverity = cond < 40 ? 'crit' : cond < 70 ? 'warn' : 'ok';
      severity = worstTone(severity, condTone);
      metrics.push({ label: 'Surface', value: `${cond}%`, tone: condTone });
    }
    if (loadTone === 'crit') alertText = transitCov < 30 ? 'Jammed — add bus/tram line' : 'Heavy congestion';
  } else if (pin.kind === 'mine') {
    const stock = Math.round(t.resourceAmount ?? 0);
    primaryValue = stock;
    const resName = t.resourceNode !== 'none' ? (RESOURCE_LABEL[t.resourceNode] ?? t.resourceNode) : 'Empty';
    const stockTone: WatchSeverity = stock <= 0 ? 'crit' : stock < 30 ? 'warn' : 'ok';
    severity = worstTone(severity, stockTone);
    metrics.push({ label: 'Resource', value: resName });
    metrics.push({ label: 'Stock', value: stock > 0 ? String(stock) : 'Depleted', tone: stockTone });
    if (t.structure !== 'none') {
      const offline = t.missingUtility === 'power' || t.missingUtility === 'road' || t.missingUtility === 'water';
      const stTone: WatchSeverity = offline ? 'crit' : t.buildProgress < 100 ? 'warn' : 'ok';
      severity = worstTone(severity, stTone);
      const stVal = offline ? `No ${t.missingUtility}` : t.buildProgress < 100 ? `Build ${Math.round(t.buildProgress)}%` : 'Running';
      metrics.push({ label: 'Status', value: stVal, tone: stTone });
      if (offline) alertText = `Connect ${t.missingUtility} to run`;
      else if (stock <= 0) alertText = 'Deposit depleted';
    } else if (stock <= 0) {
      alertText = 'Deposit depleted';
    }
  } else if (pin.kind === 'station') {
    const stLoad = getStationLoad(state, pin.x, pin.y);
    if (stLoad) {
      const pct = Math.round(stLoad.ratio * 100);
      primaryValue = pct;
      const loadTone: WatchSeverity = stLoad.ratio < 0.5 ? 'crit' : stLoad.ratio < 0.999 ? 'warn' : 'ok';
      severity = worstTone(severity, loadTone);
      metrics.push({ label: 'Load', value: `${pct}% cap`, tone: loadTone });
      metrics.push({ label: 'Serving', value: `${Math.round(stLoad.load)}/${Math.round(stLoad.capacity)}` });
      if (loadTone === 'crit') alertText = 'Overloaded — add another station';
    } else if (TRANSIT_STATION_STRUCTURES.has(t.structure) || t.hasSubwayStation) {
      const transit = countServingLines(state, t);
      primaryValue = transit.riders;
      metrics.push({ label: 'Lines', value: String(transit.lines), tone: transit.lines === 0 ? 'warn' : 'ok' });
      metrics.push({ label: 'Riders', value: String(transit.riders) });
      if (transit.lines === 0) {
        severity = worstTone(severity, 'warn');
        alertText = 'No transit lines stop here';
      }
    }
    const offline = t.missingUtility === 'power' || t.missingUtility === 'road' || t.missingUtility === 'water';
    if (offline) {
      severity = worstTone(severity, 'crit');
      metrics.push({ label: 'Utility', value: `No ${t.missingUtility}`, tone: 'crit' });
      alertText = `Connect ${t.missingUtility}`;
    } else if (t.maxHp > 0) {
      const hpPct = Math.round((t.hp / Math.max(1, t.maxHp)) * 100);
      if (primaryValue === null) primaryValue = hpPct;
      metrics.push({ label: 'Cond', value: `${hpPct}%`, tone: hpPct < 50 ? 'crit' : hpPct < 80 ? 'warn' : 'ok' });
    }
  } else {
    const lv = Math.round(t.landValue ?? 40);
    primaryValue = lv;
    metrics.push({ label: 'Value', value: String(lv) });
    const poll = Math.round(t.pollution ?? 0);
    const pollTone: WatchSeverity = poll >= 60 ? 'crit' : poll >= 35 ? 'warn' : 'ok';
    severity = worstTone(severity, pollTone);
    metrics.push({ label: 'Smog', value: String(poll), tone: pollTone });
    if (t.missingUtility) {
      severity = worstTone(severity, 'crit');
      metrics.push({ label: 'Needs', value: t.missingUtility, tone: 'crit' });
      alertText = `Missing ${t.missingUtility}`;
    } else if (t.maxHp > 0 && t.structure !== 'none') {
      const hpPct = Math.round((t.hp / Math.max(1, t.maxHp)) * 100);
      metrics.push({ label: 'Cond', value: `${hpPct}%`, tone: hpPct < 50 ? 'crit' : hpPct < 80 ? 'warn' : 'ok' });
    }
  }

  return {
    id: pin.id,
    x: pin.x,
    y: pin.y,
    kind: pin.kind,
    icon: iconForPin(pin.kind, t),
    title: pin.label,
    subtitle: `(${pin.x}, ${pin.y})`,
    severity,
    metrics: metrics.slice(0, 3),
    primaryValue,
    alertText,
  };
}

export function addWatchPin(pins: readonly WatchCardPin[], pin: WatchCardPin): { pins: WatchCardPin[]; added: boolean; replaced?: string } {
  const existingIdx = pins.findIndex((p) => p.id === pin.id);
  if (existingIdx >= 0) {
    const next = [...pins];
    next[existingIdx] = pin;
    return { pins: next, added: false };
  }
  if (pins.length >= MAX_WATCH_CARDS) {
    return { pins: [...pins.slice(1), pin], added: true, replaced: pins[0].label };
  }
  return { pins: [...pins, pin], added: true };
}

export function removeWatchPin(pins: readonly WatchCardPin[], id: string): WatchCardPin[] {
  return pins.filter((p) => p.id !== id);
}

export function pushSparkSample(
  history: Map<string, number[]>,
  id: string,
  value: number | null,
  maxSamples = WATCH_SPARK_MAX_SAMPLES
): void {
  if (value === null || !Number.isFinite(value)) return;
  let arr = history.get(id);
  if (!arr) {
    arr = [];
    history.set(id, arr);
  }
  arr.push(value);
  if (arr.length > maxSamples) arr.splice(0, arr.length - maxSamples);
}

export function serializeWatchPins(pins: readonly WatchCardPin[]): string {
  return JSON.stringify(pins.slice(0, MAX_WATCH_CARDS));
}

export function parseWatchPins(raw: string | null): WatchCardPin[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validKinds = new Set<WatchCardKind>(['intersection', 'mine', 'station', 'building', 'tile']);
    const out: WatchCardPin[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.id !== 'string' || typeof item.label !== 'string') continue;
      if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      if (!validKinds.has(item.kind)) continue;
      if (out.some((p) => p.id === item.id)) continue;
      out.push({ id: item.id, x: Math.round(item.x), y: Math.round(item.y), kind: item.kind, label: item.label.slice(0, 40) });
      if (out.length >= MAX_WATCH_CARDS) break;
    }
    return out;
  } catch {
    return [];
  }
}
