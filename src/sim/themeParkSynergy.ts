/**
 * Theme Park cluster synergy system (mirrors src/sim/campusSynergy.ts).
 *
 * Modular Theme Park pieces (`THEME_PARK_STRUCTURES`: `theme_park_gate`, `roller_coaster`,
 * `ferris_wheel`, `water_park`, `theme_plaza`) placed near each other form connected Theme Park
 * clusters. Larger multi-attraction clusters unlock Tiers I-III, multiplying attendance,
 * tourism gold, land value, citizen happiness, transit ridership and nearby dining/retail spillover.
 */
import type { Season, StructureType, ThemeParkMiniGameData, ThemeParkSynergySummary, Tile, TransitLine } from '../types.ts';
import { THEME_PARK_STRUCTURES, getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import { getSeasonalTourismModifiers } from './seasons.ts';

/** Max box gap (tiles) between two Theme Park attractions that link into one park cluster. */
export const THEME_PARK_CLUSTER_GAP = 6;
/** Radius around any Theme Park tile where shops, cafes & transit pick up spillover. */
export const THEME_PARK_SPILLOVER_RADIUS = 8;

export interface ThemeParkLotInfo {
  t: Tile;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  st: StructureType;
}

export interface ThemeParkZone {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  tier: 0 | 1 | 2 | 3;
}

export interface ThemeParkTierEffect {
  tier: 0 | 1 | 2 | 3;
  tierLabel: string;
  attendanceMult: number;
  tourismGoldBonus: number;
  landValueBonus: number;
  happinessBonus: number;
  transitRidershipPct: number;
  commercialSpilloverPct: number;
}

export const THEME_PARK_TIER_EFFECTS: Record<0 | 1 | 2 | 3, ThemeParkTierEffect> = {
  0: {
    tier: 0,
    tierLabel: 'Single Ride',
    attendanceMult: 1.0,
    tourismGoldBonus: 0,
    landValueBonus: 0,
    happinessBonus: 0,
    transitRidershipPct: 0,
    commercialSpilloverPct: 0,
  },
  1: {
    tier: 1,
    tierLabel: 'Carnival Fairground',
    attendanceMult: 1.2,
    tourismGoldBonus: 4,
    landValueBonus: 4,
    happinessBonus: 3,
    transitRidershipPct: 10,
    commercialSpilloverPct: 12,
  },
  2: {
    tier: 2,
    tierLabel: 'Adventure Theme Park',
    attendanceMult: 1.45,
    tourismGoldBonus: 10,
    landValueBonus: 8,
    happinessBonus: 6,
    transitRidershipPct: 20,
    commercialSpilloverPct: 22,
  },
  3: {
    tier: 3,
    tierLabel: 'Grand Resort Kingdom',
    attendanceMult: 1.75,
    tourismGoldBonus: 20,
    landValueBonus: 14,
    happinessBonus: 10,
    transitRidershipPct: 32,
    commercialSpilloverPct: 35,
  },
};

export interface ThemeParkEvaluation {
  summary: ThemeParkSynergySummary;
  tileTier: Map<Tile, 0 | 1 | 2 | 3>;
  zones: ThemeParkZone[];
}

export function themeParkClusterTier(buildings: number, distinctKinds: number): 0 | 1 | 2 | 3 {
  if (buildings >= 4 && distinctKinds >= 4) return 3;
  if (buildings >= 3 && distinctKinds >= 3) return 2;
  if (buildings >= 2 && distinctKinds >= 2) return 1;
  return 0;
}

function lotBoxGap(a: ThemeParkLotInfo, b: ThemeParkLotInfo): number {
  const gx = Math.max(0, Math.max(a.x0 - b.x1, b.x0 - a.x1));
  const gy = Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1));
  return Math.max(gx, gy);
}

/** Collects finished primary Theme Park lots belonging to `civId` (test & standalone helper). */
export function collectThemeParkLots(tiles: Tile[][], civId: number): ThemeParkLotInfo[] {
  const out: ThemeParkLotInfo[] = [];
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (
        t.ownerCivId !== civId ||
        t.buildProgress < 80 ||
        !THEME_PARK_STRUCTURES.has(t.structure) ||
        !isMultiTilePrimary(t)
      ) {
        continue;
      }
      const { w, h } = getMultiTileSize(t);
      out.push({ t, x0: t.x, y0: t.y, x1: t.x + w - 1, y1: t.y + h - 1, st: t.structure });
    }
  }
  return out;
}

/** Seasonal attendance/spending multiplier for a single outdoor/water/theme attraction. */
export function getAttractionSeasonalMult(
  st: StructureType,
  season?: Season | Lowercase<Season>
): number {
  const mods = getSeasonalTourismModifiers(season);
  if (st === 'water_park' || st === 'beach_resort') return mods.beachAndWaterParkMult;
  if (
    THEME_PARK_STRUCTURES.has(st) ||
    st === 'park' ||
    st === 'campsite' ||
    st === 'naturist_camp' ||
    st === 'zoo' ||
    st === 'botanical_dome'
  ) {
    return mods.parksMult;
  }
  if (st === 'cruise_terminal' || st === 'ferry_terminal' || st === 'ferry_transit_hub' || st === 'poseidon_harbor') {
    return mods.cruiseMult;
  }
  return mods.overallMult;
}

/** Lot-weighted seasonal multiplier across a civ's Theme Park attractions (`water_park` swings sharpest by season). */
export function getThemeParkSeasonalMult(
  lots: readonly Pick<ThemeParkLotInfo, 'st'>[],
  season?: Season | Lowercase<Season>
): number {
  if (!season || lots.length === 0) return 1.0;
  let sum = 0;
  for (let i = 0; i < lots.length; i++) {
    sum += getAttractionSeasonalMult(lots[i].st, season);
  }
  return Number((sum / lots.length).toFixed(3));
}

/** Groups one civ's Theme Park lots into nearby clusters and evaluates Tiers I-III (+ Mini-Park Studio bonus). */
export function evaluateThemeParkSynergy(
  lots: readonly ThemeParkLotInfo[],
  miniGame?: ThemeParkMiniGameData,
  season?: Season | Lowercase<Season>
): ThemeParkEvaluation {
  const tileTier = new Map<Tile, 0 | 1 | 2 | 3>();
  const zones: ThemeParkZone[] = [];
  const n = lots.length;
  const visited = new Uint8Array(n);

  let bestTier: 0 | 1 | 2 | 3 = 0;
  let clustersCount = 0;
  const allDistinct = new Set<StructureType>();
  let totalTourismBonus = 0;
  let bestLandValueBonus = 0;
  let totalHappinessBonus = 0;
  let bestTransitPct = 0;
  let bestSpilloverPct = 0;

  for (let i = 0; i < n; i++) allDistinct.add(lots[i].st);

  // Best cluster pays 100%, secondary clusters pay 35% (capped at 36 G/t before studio/coaster bonuses)
  const clusterTourismBonuses: number[] = [];
  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    visited[i] = 1;
    const queue = [i];
    const cluster: ThemeParkLotInfo[] = [];
    while (queue.length > 0) {
      const idx = queue.pop()!;
      const cur = lots[idx];
      cluster.push(cur);
      for (let j = 0; j < n; j++) {
        if (visited[j]) continue;
        if (lotBoxGap(cur, lots[j]) <= THEME_PARK_CLUSTER_GAP) {
          visited[j] = 1;
          queue.push(j);
        }
      }
    }

    const kinds = new Set<StructureType>();
    let minX = cluster[0].x0;
    let minY = cluster[0].y0;
    let maxX = cluster[0].x1;
    let maxY = cluster[0].y1;
    for (const lot of cluster) {
      kinds.add(lot.st);
      if (lot.x0 < minX) minX = lot.x0;
      if (lot.y0 < minY) minY = lot.y0;
      if (lot.x1 > maxX) maxX = lot.x1;
      if (lot.y1 > maxY) maxY = lot.y1;
    }

    const tier = themeParkClusterTier(cluster.length, kinds.size);
    const fx = THEME_PARK_TIER_EFFECTS[tier];
    for (const lot of cluster) tileTier.set(lot.t, tier);
    if (tier > 0) {
      clustersCount++;
      zones.push({ x0: minX, y0: minY, x1: maxX, y1: maxY, tier });
      clusterTourismBonuses.push(fx.tourismGoldBonus);
      totalHappinessBonus += fx.happinessBonus;
      if (fx.landValueBonus > bestLandValueBonus) bestLandValueBonus = fx.landValueBonus;
      if (fx.transitRidershipPct > bestTransitPct) bestTransitPct = fx.transitRidershipPct;
      if (fx.commercialSpilloverPct > bestSpilloverPct) bestSpilloverPct = fx.commercialSpilloverPct;
    }
    if (tier > bestTier) bestTier = tier;
  }

  clusterTourismBonuses.sort((a, b) => b - a);
  for (let ci = 0; ci < clusterTourismBonuses.length; ci++) {
    totalTourismBonus += ci === 0 ? clusterTourismBonuses[ci] : Math.round(clusterTourismBonuses[ci] * 0.35);
  }
  totalTourismBonus = Math.min(36, totalTourismBonus);

  const bestFx = THEME_PARK_TIER_EFFECTS[bestTier];
  const miniStars = miniGame?.stars ?? 0;
  const activeMiniStars = n > 0 ? miniStars : 0;
  const miniGoldBonus = activeMiniStars > 0 ? activeMiniStars * 3 + (miniGame?.coasterClosed ? 2 : 0) : 0;
  const miniAttBonus = activeMiniStars > 0 ? Number((activeMiniStars * 0.05).toFixed(2)) : 0;
  const miniHappyBonus = activeMiniStars > 0 ? activeMiniStars : 0;
  const miniSpillBonus = activeMiniStars > 0 ? activeMiniStars * 4 : 0;

  // Custom-designed 3D roller coasters add distinctive landmark variety (+2 gold & +1 happiness per archetype, capped!)
  const customArchetypes = new Set<string>();
  for (const lot of lots) {
    if (lot.st === 'roller_coaster' && lot.t.customCoaster) {
      customArchetypes.add(lot.t.customCoaster.archetype);
    }
  }
  const customGoldBonus = Math.min(6, customArchetypes.size * 2);
  const customHappyBonus = Math.min(3, customArchetypes.size);

  const seasonMult = season ? getThemeParkSeasonalMult(lots, season) : 1.0;
  const rawAttendanceMult = bestFx.attendanceMult + miniAttBonus + customArchetypes.size * 0.04;
  const rawTourismGold = totalTourismBonus + miniGoldBonus + customGoldBonus;

  const summary: ThemeParkSynergySummary = {
    tier: bestTier,
    tierLabel: bestFx.tierLabel,
    attractionsCount: n,
    distinctKinds: allDistinct.size,
    clustersCount,
    attendanceMult: Math.min(2.0, Number((rawAttendanceMult * seasonMult).toFixed(2))),
    ...(season ? { seasonMult } : {}),
    tourismGoldBonus: season ? Number((rawTourismGold * seasonMult).toFixed(2)) : rawTourismGold,
    landValueBonus: bestLandValueBonus + (miniStars >= 4 && n > 0 ? 2 : 0),
    happinessBonus: Math.min(24, totalHappinessBonus + miniHappyBonus + customHappyBonus),
    transitRidershipPct: bestTransitPct + (miniStars >= 3 && n > 0 ? 5 : 0),
    commercialSpilloverPct: bestSpilloverPct + miniSpillBonus,
    ...(miniGame && miniStars > 0
      ? {
          miniParkStars: miniStars,
          miniParkRating: miniGame.rating,
          miniParkPalette: miniGame.palette,
          miniParkDispatch: miniGame.dispatchMode,
        }
      : {}),
  };
  return { summary, tileTier, zones };
}

/** Stamps the Land Value uplift from active Theme Park clusters (plus Studio mastery bonus) around their tiles. */
export function applyThemeParkLandValue(
  tiles: Tile[][],
  zones: readonly ThemeParkZone[],
  miniParkStars = 0
): void {
  if (zones.length === 0) return;
  const H = tiles.length;
  const W = tiles[0]?.length ?? 0;
  const studioExtraLv = miniParkStars >= 4 ? 2 : 0;
  for (const z of zones) {
    const fx = THEME_PARK_TIER_EFFECTS[z.tier];
    const lvTotal = fx.landValueBonus + studioExtraLv;
    if (lvTotal <= 0) continue;
    const x0 = Math.max(0, z.x0 - THEME_PARK_SPILLOVER_RADIUS);
    const y0 = Math.max(0, z.y0 - THEME_PARK_SPILLOVER_RADIUS);
    const x1 = Math.min(W - 1, z.x1 + THEME_PARK_SPILLOVER_RADIUS);
    const y1 = Math.min(H - 1, z.y1 + THEME_PARK_SPILLOVER_RADIUS);
    for (let y = y0; y <= y1; y++) {
      const row = tiles[y];
      for (let x = x0; x <= x1; x++) {
        const dx = x < z.x0 ? z.x0 - x : x > z.x1 ? x - z.x1 : 0;
        const dy = y < z.y0 ? z.y0 - y : y > z.y1 ? y - z.y1 : 0;
        const dist = Math.max(dx, dy);
        if (dist > THEME_PARK_SPILLOVER_RADIUS) continue;
        const t = row[x];
        if (t.elevation === 0) continue;
        const falloff = Math.max(0.25, 1 - dist / (THEME_PARK_SPILLOVER_RADIUS + 2));
        const bonus = Math.round(lvTotal * falloff);
        if (bonus > 0) t.landValue = Math.min(100, (t.landValue ?? 40) + bonus);
      }
    }
  }
}

/** Extra passengers drawn by transit lines serving a synergistic Theme Park cluster. */
export function themeParkTransitBonus(lines: readonly TransitLine[], zones: readonly ThemeParkZone[]): number {
  if (zones.length === 0) return 0;
  let best = 0;
  for (const z of zones) {
    const pct = THEME_PARK_TIER_EFFECTS[z.tier].transitRidershipPct;
    if (pct <= best) continue;
    for (const line of lines) {
      if (line.mode === 'freight_rail') continue;
      for (const stop of line.stops ?? []) {
        const dx = stop.x < z.x0 ? z.x0 - stop.x : stop.x > z.x1 ? stop.x - z.x1 : 0;
        const dy = stop.y < z.y0 ? z.y0 - stop.y : stop.y > z.y1 ? stop.y - z.y1 : 0;
        if (Math.max(dx, dy) <= 6) {
          best = pct;
          break;
        }
      }
      if (best === pct) break;
    }
  }
  return best;
}

/** Per-line transit ridership multiplier for passenger routes serving an active Theme Park cluster. */
export function themeParkTransitRidershipMult(
  line: Pick<TransitLine, 'from' | 'to' | 'stops'>,
  zones: readonly ThemeParkZone[] | undefined,
  miniParkStars = 0
): number {
  if (!zones || zones.length === 0) return 1;
  let bestPct = 0;
  const stops = [line.from, ...(line.stops ?? []), line.to];
  for (const z of zones) {
    const pct = THEME_PARK_TIER_EFFECTS[z.tier].transitRidershipPct;
    if (pct <= bestPct) continue;
    for (const s of stops) {
      const dx = s.x < z.x0 ? z.x0 - s.x : s.x > z.x1 ? s.x - z.x1 : 0;
      const dy = s.y < z.y0 ? z.y0 - s.y : s.y > z.y1 ? s.y - z.y1 : 0;
      if (Math.max(dx, dy) <= 6) {
        bestPct = pct;
        break;
      }
    }
  }
  const studioPct = bestPct > 0 && miniParkStars >= 3 ? 5 : 0;
  const totalPct = bestPct + studioPct;
  return totalPct > 0 ? 1 + totalPct / 100 : 1;
}

export function isNearThemeParkZone(x: number, y: number, zones: readonly ThemeParkZone[]): ThemeParkTierEffect | null {
  let best: ThemeParkTierEffect | null = null;
  for (const z of zones) {
    const dx = x < z.x0 ? z.x0 - x : x > z.x1 ? x - z.x1 : 0;
    const dy = y < z.y0 ? z.y0 - y : y > z.y1 ? y - z.y1 : 0;
    if (Math.max(dx, dy) <= THEME_PARK_SPILLOVER_RADIUS) {
      const fx = THEME_PARK_TIER_EFFECTS[z.tier];
      if (!best || fx.tier > best.tier) best = fx;
    }
  }
  return best;
}

const STUDIO_PALETTE_SHORT: Record<string, string> = {
  classic_crimson: 'Crimson',
  electric_neon: 'Cyber Neon',
  royal_sapphire: 'Sapphire',
  emerald_tropic: 'Emerald',
};

export function themeParkSynergyInspectorText(s: ThemeParkSynergySummary): string {
  const palName = s.miniParkPalette ? STUDIO_PALETTE_SHORT[s.miniParkPalette] ?? s.miniParkPalette : '';
  const dispName = s.miniParkDispatch === 'turbo' ? 'Turbo' : s.miniParkDispatch === 'relaxed' ? 'Scenic' : s.miniParkDispatch === 'balanced' ? 'Balanced' : '';
  const styleMeta = palName || dispName ? ` [${[palName, dispName].filter(Boolean).join(' · ')}]` : '';
  const studioNote =
    s.miniParkStars && s.miniParkStars > 0
      ? ` · Studio ★${s.miniParkStars} (${s.miniParkRating}/100)${styleMeta}`
      : '';
  if (s.attractionsCount === 0 && s.miniParkStars && s.miniParkStars > 0) {
    return `Mini-Park Studio ★${s.miniParkStars} (${s.miniParkRating}/100)${styleMeta} saved — build a Theme Park ride on the map to activate bonuses`;
  }
  if (s.tier === 0) {
    return `Single attraction${studioNote} — cluster 2+ distinct Theme Park attractions within 6 tiles for Carnival Fairground Tier I`;
  }
  const seasonNote =
    s.seasonMult !== undefined && Math.abs(s.seasonMult - 1) >= 0.005
      ? ` (×${s.seasonMult.toFixed(2)} season)`
      : '';
  return `Tier ${s.tier}: ${s.tierLabel} · ${s.attractionsCount} attractions (${s.distinctKinds} kinds)${studioNote} · ×${s.attendanceMult.toFixed(2)} attendance${seasonNote}, +${s.tourismGoldBonus} Tour Gold, +${s.commercialSpilloverPct}% nearby dining & retail`;
}
