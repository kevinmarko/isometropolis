import {
  getFixedMultiTileDims,
  getMultiTileSize,
  isHighwayTile,
  isMegaWonder,
  isMultiTile,
  isMultiTilePrimary,
  isViaductStation,
  lotAreaRatio,
} from './constants.ts';
import { isNavigableWater, isRoadPassable } from './maritime.ts';
import { computeActiveDealsEffects } from './deals.ts';
import { getNightModifiers } from './seasons.ts';
import { advanceVenueEvent, isEventVenue, paradeRoadLoads, roadSurgeCap, venueSurgeLoads } from './events.ts';
import {
  NIGHTLIFE_VENUE_DEFS,
  isNightlifeVenue,
  neonDistrictSummary,
  type NightlifeSite,
} from './nightlife.ts';
import {
  ArchaeologicalArtifact,
  ArtifactTheme,
  BorderEdgeConnection,
  CityDistrict,
  Civilization,
  CurationSlotSummary,
  CurationState,
  EventSurgeVenue,
  MAP_SIZE,
  Tile,
  TourismReport,
  TransitLine,
  WorldContext,
} from '../types.ts';

export const CURATION_SLOTS_PER_LANDMARK = 3;

export const ARTIFACT_THEMES: readonly ArtifactTheme[] = [
  'ancient_solar',
  'sunken_maritime',
  'arcane_astral',
  'imperial_civic',
] as const;

const ARTIFACT_CATALOG: Record<ArtifactTheme, readonly string[]> = {
  ancient_solar: [
    'Solar Sundial Disc',
    'Aureate Astrolabe',
    'Helios Diadem',
    'Dawn Obelisk Shard',
    'Gilded Sun Chariot Seal',
  ],
  sunken_maritime: [
    'Amphora of Tides',
    'Sunken Brass Sextant',
    'Coral Signet Ring',
    'Pelagic Star-Chart',
    'Nautilus Harbor Compass',
  ],
  arcane_astral: [
    'Astral Tablet',
    'Obsidian Ley-Lens',
    'Etheric Astrolabe',
    'Star-Vault Prism',
    'Celestial Rune Monolith',
  ],
  imperial_civic: [
    'Senate Eagle Standard',
    'Marble Forum Charter',
    'Consular Laurel Seal',
    'Gilded Triumph Relief',
    'Aqueduct Keystone Bronze',
  ],
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function tileHashInt(x: number, y: number, seed: number): number {
  let h = (Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ Math.imul(seed | 0, 3266489917)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function createDefaultCurationState(): CurationState {
  return {
    artifacts: [],
    slots: [],
    activeSetCount: 0,
    totalTourismBonus: 0,
    totalLoreBonus: 0,
    totalFaithBonus: 0,
    tunnelTilesExcavated: 0,
    lastTunnelArtifactTileCount: 0,
  };
}

export function cloneCurationState(state?: CurationState): CurationState | undefined {
  if (!state) return undefined;
  return {
    artifacts: Array.isArray(state.artifacts)
      ? state.artifacts.map((a) => ({
          ...a,
          originTile: a.originTile ? { x: a.originTile.x, y: a.originTile.y } : undefined,
          slottedAt: a.slottedAt ? { ...a.slottedAt } : undefined,
        }))
      : [],
    slots: Array.isArray(state.slots)
      ? state.slots.map((s) => ({
          ...s,
          slottedArtifactIds: Array.isArray(s.slottedArtifactIds) ? [...s.slottedArtifactIds] : [],
        }))
      : [],
    activeSetCount: Number.isFinite(state.activeSetCount) ? state.activeSetCount : 0,
    totalTourismBonus: Number.isFinite(state.totalTourismBonus) ? state.totalTourismBonus : 0,
    totalLoreBonus: Number.isFinite(state.totalLoreBonus) ? state.totalLoreBonus : 0,
    totalFaithBonus: Number.isFinite(state.totalFaithBonus) ? state.totalFaithBonus : 0,
    tunnelTilesExcavated: Number.isFinite(state.tunnelTilesExcavated) ? state.tunnelTilesExcavated : 0,
    lastTunnelArtifactTileCount: Number.isFinite(state.lastTunnelArtifactTileCount)
      ? state.lastTunnelArtifactTileCount
      : 0,
  };
}

export function createDefaultTourismReport(): TourismReport {
  return {
    visitorsTotal: 0,
    arrivalsByGateway: {
      ferry: 0,
      grandCentral: 0,
      highway: 0,
      airdock: 0,
    },
    culturalAppealScore: 0,
    curationSetCount: 0,
    heritageBoostMult: 1,
    leisureDistrictGold: 0,
    nightlifeGold: 0,
    nightlifeVenueCount: 0,
    neonDistricts: 0,
    totalTourismGold: 0,
    isNightlifeActive: false,
    crimeNightlifeDamping: 1,
    activeEventSurges: [],
    eventTransitRidershipBoost: 0,
    eventSurgeCongestionTiles: 0,
  };
}

export function cloneTourismReport(report?: TourismReport): TourismReport | undefined {
  if (!report) return undefined;
  return {
    ...report,
    arrivalsByGateway: {
      ferry: report.arrivalsByGateway?.ferry ?? 0,
      grandCentral: report.arrivalsByGateway?.grandCentral ?? 0,
      highway: report.arrivalsByGateway?.highway ?? 0,
      airdock: report.arrivalsByGateway?.airdock ?? 0,
    },
    activeEventSurges: Array.isArray(report.activeEventSurges)
      ? report.activeEventSurges.map((v) => ({ ...v }))
      : [],
  };
}

export function ensureCivArchaeology(civ: Civilization): CurationState {
  if (!civ.archaeology) {
    civ.archaeology = createDefaultCurationState();
  } else {
    if (!Array.isArray(civ.archaeology.artifacts)) civ.archaeology.artifacts = [];
    if (!Array.isArray(civ.archaeology.slots)) civ.archaeology.slots = [];
  }
  return civ.archaeology;
}

export function ensureCivTourism(civ: Civilization): TourismReport {
  if (!civ.tourism) {
    civ.tourism = createDefaultTourismReport();
  } else {
    if (!reportHasGateways(civ.tourism)) {
      civ.tourism.arrivalsByGateway = { ferry: 0, grandCentral: 0, highway: 0, airdock: 0 };
    }
    if (!Array.isArray(civ.tourism.activeEventSurges)) {
      civ.tourism.activeEventSurges = [];
    }
  }
  return civ.tourism;
}

function reportHasGateways(r: TourismReport): boolean {
  return Boolean(
    r.arrivalsByGateway &&
      typeof r.arrivalsByGateway.ferry === 'number' &&
      typeof r.arrivalsByGateway.grandCentral === 'number' &&
      typeof r.arrivalsByGateway.highway === 'number' &&
      typeof r.arrivalsByGateway.airdock === 'number'
  );
}

function isDriveableRoadTile(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    isRoadPassable(t.structure) ||
    t.elevatedDeck?.kind === 'highway' ||
    t.tunnelTube?.kind === 'road'
  );
}

export function isFerryTerminalBlockaded(tiles: Tile[][], t: Tile): boolean {
  if (t.blockaded) return true;
  for (let d = 0; d < 4; d++) {
    const dx = d === 0 ? 1 : d === 1 ? -1 : 0;
    const dy = d === 2 ? 1 : d === 3 ? -1 : 0;
    const nt = tiles[t.y + dy]?.[t.x + dx];
    if (nt && nt.blockaded && isNavigableWater(nt)) return true;
  }
  return false;
}

function isFerryEndpointBlockaded(tiles: Tile[][], pt: { x: number; y: number }): boolean {
  const ep = tiles[pt.y]?.[pt.x];
  if (!ep) return false;
  if (ep.blockaded) return true;
  if (
    ep.structure === 'ferry_terminal' ||
    ep.structure === 'dock' ||
    ep.structure === 'cargo_seaport'
  ) {
    return isFerryTerminalBlockaded(tiles, ep);
  }
  if (isNavigableWater(ep)) {
    for (let d = 0; d < 4; d++) {
      const dx = d === 0 ? 1 : d === 1 ? -1 : 0;
      const dy = d === 2 ? 1 : d === 3 ? -1 : 0;
      const nt = tiles[ep.y + dy]?.[ep.x + dx];
      if (
        nt &&
        nt.blockaded &&
        (isNavigableWater(nt) ||
          nt.structure === 'ferry_terminal' ||
          nt.structure === 'dock' ||
          nt.structure === 'cargo_seaport')
      ) {
        return true;
      }
    }
  }
  return false;
}

export function isFerryLineActive(tiles: Tile[][], line: TransitLine): boolean {
  if (line.mode !== 'ferry') return false;
  if (isFerryEndpointBlockaded(tiles, line.from) || isFerryEndpointBlockaded(tiles, line.to)) {
    return false;
  }
  if (line.stops && line.stops.some((s) => isFerryEndpointBlockaded(tiles, s))) {
    return false;
  }
  if (line.path && line.path.some((p) => Boolean(tiles[p.y]?.[p.x]?.blockaded))) {
    return false;
  }
  return true;
}

function lookupCiv(
  civs: ReadonlyArray<Civilization> | ReadonlyMap<number, Civilization>,
  id: number
): Civilization | undefined {
  if (civs instanceof Map) return civs.get(id);
  const arr = civs as ReadonlyArray<Civilization>;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].id === id) return arr[i];
  }
  return undefined;
}

function areCivsAtWar(
  civs: ReadonlyArray<Civilization> | ReadonlyMap<number, Civilization>,
  aId: number | null | undefined,
  bId: number | null | undefined
): boolean {
  if (aId == null || bId == null || aId === bId) return false;
  const civA = lookupCiv(civs, aId);
  const civB = lookupCiv(civs, bId);
  return civA?.relations[bId] === 'war' || civB?.relations[aId] === 'war';
}

export function isFerryLineAtWar(
  tiles: Tile[][],
  line: TransitLine,
  civs: ReadonlyArray<Civilization> | ReadonlyMap<number, Civilization>
): boolean {
  if (line.mode !== 'ferry') return false;
  const fromOwner = tiles[line.from.y]?.[line.from.x]?.ownerCivId ?? null;
  const toOwner = tiles[line.to.y]?.[line.to.x]?.ownerCivId ?? null;
  if (
    areCivsAtWar(civs, line.civId, fromOwner) ||
    areCivsAtWar(civs, line.civId, toOwner) ||
    areCivsAtWar(civs, fromOwner, toOwner)
  ) {
    return true;
  }
  if (line.stops) {
    for (let i = 0; i < line.stops.length; i++) {
      const stop = line.stops[i];
      const stopOwner = tiles[stop.y]?.[stop.x]?.ownerCivId ?? null;
      if (
        areCivsAtWar(civs, line.civId, stopOwner) ||
        areCivsAtWar(civs, fromOwner, stopOwner) ||
        areCivsAtWar(civs, toOwner, stopOwner)
      ) {
        return true;
      }
    }
  }
  return false;
}

export function isFerryLineOperational(
  tiles: Tile[][],
  line: TransitLine,
  civs?: ReadonlyArray<Civilization> | ReadonlyMap<number, Civilization>
): boolean {
  if (!isFerryLineActive(tiles, line)) return false;
  if (civs && isFerryLineAtWar(tiles, line, civs)) return false;
  return true;
}

function pickThemeAndName(
  tile: Tile,
  seedVal: number,
  source: 'ruins' | 'tunnel',
  ctx: WorldContext
): { theme: ArtifactTheme; name: string } {
  const hash = tileHashInt(tile.x, tile.y, seedVal);
  let themeIdx = hash % ARTIFACT_THEMES.length;
  if (source === 'ruins' && tile.terrain === 'sand' && (hash & 3) === 0) {
    themeIdx = 1; // sunken_maritime slight coastal affinity
  } else if (source === 'tunnel' && tile.elevation >= 3 && (hash & 3) === 0) {
    themeIdx = 2; // arcane_astral slight deep-rock affinity
  }
  const theme = ARTIFACT_THEMES[themeIdx];
  const names = ARTIFACT_CATALOG[theme];
  const nameIdx = (hash >>> 4) % names.length;
  void ctx;
  return { theme, name: names[nameIdx] };
}

function computeThemedSetBonus(
  theme: ArtifactTheme,
  matchCount: number
): { tourism: number; lore: number; faith: number; lv: number } {
  if (matchCount < 2) return { tourism: 0, lore: 0, faith: 0, lv: 0 };
  const mult = matchCount >= 3 ? 1.6 : 1.0;
  switch (theme) {
    case 'ancient_solar':
      return {
        tourism: 10 * mult,
        lore: 1.5 * mult,
        faith: 2.0 * mult,
        lv: 6,
      };
    case 'sunken_maritime':
      return {
        tourism: 12 * mult,
        lore: 2.5 * mult,
        faith: 0.5 * mult,
        lv: 6,
      };
    case 'arcane_astral':
      return {
        tourism: 9 * mult,
        lore: 3.5 * mult,
        faith: 1.0 * mult,
        lv: 6,
      };
    case 'imperial_civic':
      return {
        tourism: 11 * mult,
        lore: 2.0 * mult,
        faith: 2.0 * mult,
        lv: 8,
      };
  }
}

/**
 * Every museum / cathedral tile on the map, whoever owns it and however far built. One whole-map pass that several
 * civs can share: pass the result as `ownedTiles` to `autoCurateArtifactsInWorld` / `recomputeCurationState`, which
 * re-apply the owner, primary-tile and build-progress checks per civ, so the answer is the same as a scan of their own.
 */
export function isCuratableMuseum(st: Tile['structure']): boolean {
  return st === 'museum' || st === 'art_museum' || st === 'natural_history_museum';
}

export function isCuratableLandmark(st: Tile['structure']): boolean {
  return isCuratableMuseum(st) || st === 'cathedral';
}

export function collectCuratableLandmarkTiles(tiles: Tile[][]): Tile[] {
  const out: Tile[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (isCuratableLandmark(t.structure)) out.push(t);
    }
  }
  return out;
}

function collectCuratableLandmarks(
  ctx: WorldContext,
  civId: number,
  ownedTiles?: Tile[]
): Tile[] {
  const out: Tile[] = [];
  if (ownedTiles) {
    for (let i = 0; i < ownedTiles.length; i++) {
      const t = ownedTiles[i];
      if (
        t.ownerCivId === civId &&
        isCuratableLandmark(t.structure) &&
        (!isMultiTile(t) || isMultiTilePrimary(t)) &&
        t.buildProgress >= 80
      ) {
        out.push(t);
      }
    }
    return out;
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (
        t.ownerCivId === civId &&
        isCuratableLandmark(t.structure) &&
        (!isMultiTile(t) || isMultiTilePrimary(t)) &&
        t.buildProgress >= 80
      ) {
        out.push(t);
      }
    }
  }
  return out;
}

export function recomputeCurationState(
  ctx: WorldContext,
  civ: Civilization,
  ownedTiles?: Tile[]
): CurationState {
  const arch = ensureCivArchaeology(civ);
  const landmarks = collectCuratableLandmarks(ctx, civ.id, ownedTiles);
  const landmarkMap = new Map<string, Tile>();
  for (const lm of landmarks) {
    landmarkMap.set(`${lm.x},${lm.y}`, lm);
  }

  // Build district heritage multiplier lookup from Wave 3 neighborhoodReport
  const districtHeritageById = new Map<number, number>();
  const distReports = civ.neighborhoodReport?.districtReports;
  if (distReports) {
    for (let i = 0; i < distReports.length; i++) {
      const dr = distReports[i];
      if (dr.status === 'heritage_quarter' || dr.tourismHeritageMult > 1) {
        districtHeritageById.set(dr.districtId, dr.tourismHeritageMult);
      }
    }
  }

  // Validate slottedAt against live owned completed museums/cathedrals and cap per slot
  const grouped = new Map<string, ArchaeologicalArtifact[]>();
  for (const lm of landmarks) {
    grouped.set(`${lm.x},${lm.y}`, []);
  }

  for (const art of arch.artifacts) {
    if (!art.slottedAt) continue;
    const key = `${art.slottedAt.x},${art.slottedAt.y}`;
    const lm = landmarkMap.get(key);
    if (!lm) {
      art.slottedAt = undefined;
      continue;
    }
    const list = grouped.get(key)!;
    if (list.length >= CURATION_SLOTS_PER_LANDMARK) {
      art.slottedAt = undefined;
      continue;
    }
    art.slottedAt.structure = lm.structure as 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral';
    list.push(art);
  }

  const slots: CurationSlotSummary[] = [];
  let activeSetCount = 0;
  let totalTourismBonus = 0;
  let totalLoreBonus = 0;
  let totalFaithBonus = 0;

  landmarks.sort((a, b) => a.y * MAP_SIZE + a.x - (b.y * MAP_SIZE + b.x));

  for (const lm of landmarks) {
    const key = `${lm.x},${lm.y}`;
    const slotted = grouped.get(key) ?? [];
    const themeCounts = new Map<ArtifactTheme, number>();
    let baseTourism = 0;
    let baseLore = 0;
    let baseFaith = 0;
    let baseLv = 0;

    for (const art of slotted) {
      themeCounts.set(art.theme, (themeCounts.get(art.theme) ?? 0) + 1);
      baseTourism += 4;
      baseLv += 2;
      if (isCuratableMuseum(lm.structure)) baseLore += 1.5;
      else baseFaith += 1.5;
    }

    let dominantTheme: ArtifactTheme | null = null;
    let dominantCount = 0;
    for (const theme of ARTIFACT_THEMES) {
      const count = themeCounts.get(theme) ?? 0;
      if (count > dominantCount) {
        dominantCount = count;
        dominantTheme = theme;
      }
    }

    const setBonusActive = dominantTheme !== null && dominantCount >= 2;
    const setBonus =
      setBonusActive && dominantTheme
        ? computeThemedSetBonus(dominantTheme, dominantCount)
        : { tourism: 0, lore: 0, faith: 0, lv: 0 };

    const districtHeritageMult =
      lm.districtId != null ? (districtHeritageById.get(lm.districtId) ?? 1.0) : 1.0;
    const setHeritageSynergy = setBonusActive && districtHeritageMult > 1.0 ? 1.1 : 1.0;

    const tourismBonus = Number(
      ((baseTourism + setBonus.tourism) * districtHeritageMult * setHeritageSynergy).toFixed(2)
    );
    const loreBonus = Number((baseLore + setBonus.lore).toFixed(2));
    const faithBonus = Number((baseFaith + setBonus.faith).toFixed(2));
    const lvBonus = Math.round(baseLv + setBonus.lv);

    if (setBonusActive) activeSetCount++;
    totalTourismBonus += tourismBonus;
    totalLoreBonus += loreBonus;
    totalFaithBonus += faithBonus;

    slots.push({
      x: lm.x,
      y: lm.y,
      structure: lm.structure as 'museum' | 'cathedral',
      capacity: CURATION_SLOTS_PER_LANDMARK,
      slottedArtifactIds: slotted.map((a) => a.id),
      activeThemeSet: setBonusActive ? dominantTheme : null,
      setBonusActive,
      tourismBonus,
      loreBonus,
      faithBonus,
      lvBonus,
    });
  }

  arch.slots = slots;
  arch.activeSetCount = activeSetCount;
  arch.totalTourismBonus = Number(totalTourismBonus.toFixed(2));
  arch.totalLoreBonus = Number(totalLoreBonus.toFixed(2));
  arch.totalFaithBonus = Number(totalFaithBonus.toFixed(2));
  return arch;
}

export function excavateRuinsTile(
  ctx: WorldContext,
  civ: Civilization,
  tile: Tile
): ArchaeologicalArtifact | null {
  if (!civ || !civ.isAlive || tile.structure !== 'ruins' || tile.excavated) {
    return null;
  }
  const worldSeed = (ctx as { worldSeed?: number }).worldSeed ?? 2026;
  const seed = tile.ruinArtifactSeed ?? tileHashInt(tile.x, tile.y, worldSeed + 7919);
  tile.ruinArtifactSeed = seed;
  tile.excavated = true;

  const arch = ensureCivArchaeology(civ);
  const id = `art-${civ.id}-r-${tile.x}-${tile.y}-${seed}`;
  if (arch.artifacts.some((a) => a.id === id)) {
    return null;
  }

  const { theme, name } = pickThemeAndName(tile, seed, 'ruins', ctx);
  const artifact: ArchaeologicalArtifact = {
    id,
    name,
    theme,
    source: 'ruins',
    discoveredTick: ctx.totalTicks ?? 0,
    originTile: { x: tile.x, y: tile.y },
  };
  arch.artifacts.push(artifact);
  recomputeCurationState(ctx, civ);
  ctx.markTileDirty?.(tile.x, tile.y);
  ctx.addChronicle(
    `🏺 ${civ.name} uncovered ${name} (${theme.replace('_', ' ')}) while excavating ancient ruins at (${tile.x}, ${tile.y})!`,
    'good',
    { x: tile.x, y: tile.y }
  );
  return artifact;
}

export function maybeDiscoverTunnelArtifact(
  ctx: WorldContext,
  civ: Civilization,
  tile: Tile,
  kind: 'subway' | 'mountain_tunnel'
): ArchaeologicalArtifact | null {
  if (!civ || !civ.isAlive || tile.excavated) {
    return null;
  }
  tile.excavated = true;
  const arch = ensureCivArchaeology(civ);
  const excavatedCount = (arch.tunnelTilesExcavated ?? 0) + 1;
  arch.tunnelTilesExcavated = excavatedCount;

  const tunnelRelicCount = arch.artifacts.filter((a) => a.source === 'tunnel').length;
  const hasTunnelArtifact = tunnelRelicCount > 0;
  const tilesSinceLast = excavatedCount - (arch.lastTunnelArtifactTileCount ?? 0);
  const worldSeed = (ctx as { worldSeed?: number }).worldSeed ?? 2026;
  const hash = tileHashInt(tile.x, tile.y, worldSeed + excavatedCount * 31);
  const minGap = tunnelRelicCount >= 10 ? 18 : tunnelRelicCount >= 6 ? 9 : 4;
  const modRoll = tunnelRelicCount >= 10 ? 10 : tunnelRelicCount >= 6 ? 6 : 4;

  const shouldDiscover =
    (kind === 'mountain_tunnel' && !hasTunnelArtifact) ||
    (!hasTunnelArtifact && excavatedCount >= 3) ||
    (tilesSinceLast >= minGap && hash % modRoll === 0);

  if (!shouldDiscover) return null;

  arch.lastTunnelArtifactTileCount = excavatedCount;
  const id = `art-${civ.id}-t-${tile.x}-${tile.y}-${excavatedCount}`;
  if (arch.artifacts.some((a) => a.id === id)) return null;

  const { theme, name } = pickThemeAndName(tile, hash, 'tunnel', ctx);
  const artifact: ArchaeologicalArtifact = {
    id,
    name,
    theme,
    source: 'tunnel',
    discoveredTick: ctx.totalTicks ?? 0,
    originTile: { x: tile.x, y: tile.y },
  };
  arch.artifacts.push(artifact);
  recomputeCurationState(ctx, civ);
  ctx.markTileDirty?.(tile.x, tile.y);
  ctx.addChronicle(
    `⛏️ ${civ.name} tunnel crews unearthed ${name} (${theme.replace('_', ' ')}) beneath (${tile.x}, ${tile.y})!`,
    'good',
    { x: tile.x, y: tile.y }
  );
  return artifact;
}

export function slotArtifactInWorld(
  ctx: WorldContext,
  civId: number,
  artifactId: string,
  x: number,
  y: number
): boolean {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive || !inBounds(x, y)) return false;
  const rawTile = ctx.tiles[y]?.[x];
  if (!rawTile) return false;
  const anchorX = rawTile.multiTileOrigin?.x ?? x;
  const anchorY = rawTile.multiTileOrigin?.y ?? y;
  const anchor = ctx.tiles[anchorY]?.[anchorX];
  if (
    !anchor ||
    anchor.ownerCivId !== civId ||
    !isCuratableLandmark(anchor.structure) ||
    anchor.buildProgress < 80
  ) {
    return false;
  }

  const arch = ensureCivArchaeology(civ);
  const artifact = arch.artifacts.find((a) => a.id === artifactId);
  if (!artifact) return false;

  if (artifact.slottedAt && artifact.slottedAt.x === anchorX && artifact.slottedAt.y === anchorY) {
    recomputeCurationState(ctx, civ);
    return true;
  }

  const currentlySlottedHere = arch.artifacts.filter(
    (a) => a.slottedAt && a.slottedAt.x === anchorX && a.slottedAt.y === anchorY
  ).length;
  if (currentlySlottedHere >= CURATION_SLOTS_PER_LANDMARK) {
    return false;
  }

  artifact.slottedAt = {
    x: anchorX,
    y: anchorY,
    structure: anchor.structure as 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral',
  };
  recomputeCurationState(ctx, civ);
  ctx.markTileDirty?.(anchorX, anchorY, false);
  return true;
}

export function unslotArtifactInWorld(
  ctx: WorldContext,
  civId: number,
  artifactId: string
): boolean {
  const civ = ctx.getCiv(civId);
  if (!civ) return false;
  const arch = ensureCivArchaeology(civ);
  const artifact = arch.artifacts.find((a) => a.id === artifactId);
  if (!artifact || !artifact.slottedAt) return false;
  const { x, y } = artifact.slottedAt;
  artifact.slottedAt = undefined;
  recomputeCurationState(ctx, civ);
  ctx.markTileDirty?.(x, y, false);
  return true;
}

export function unslotArtifactsAtAnchor(
  ctx: WorldContext,
  civId: number,
  anchorX: number,
  anchorY: number
): number {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.archaeology) return 0;
  let removed = 0;
  for (const art of civ.archaeology.artifacts) {
    if (art.slottedAt && art.slottedAt.x === anchorX && art.slottedAt.y === anchorY) {
      art.slottedAt = undefined;
      removed++;
    }
  }
  if (removed > 0) {
    recomputeCurationState(ctx, civ);
  }
  return removed;
}

export function autoCurateArtifactsInWorld(
  ctx: WorldContext,
  civId: number,
  ownedTiles?: Tile[]
): number {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) return 0;
  const arch = recomputeCurationState(ctx, civ, ownedTiles);
  if (arch.slots.length === 0) return 0;

  const unslotted = arch.artifacts.filter((a) => !a.slottedAt);
  if (unslotted.length === 0) return 0;

  let placed = 0;
  for (const art of unslotted) {
    // Prefer a landmark that already holds a matching theme and has free capacity
    let bestSlot: CurationSlotSummary | null = null;
    let bestScore = -1;
    for (const slot of arch.slots) {
      if (slot.slottedArtifactIds.length >= slot.capacity) continue;
      let matchingCount = 0;
      for (const sid of slot.slottedArtifactIds) {
        const sArt = arch.artifacts.find((a) => a.id === sid);
        if (sArt?.theme === art.theme) matchingCount++;
      }
      const emptyBonus = slot.slottedArtifactIds.length === 0 ? 1 : 0;
      const affinityBonus =
        (slot.structure === 'cathedral' && (art.theme === 'ancient_solar' || art.theme === 'imperial_civic')) ||
        (isCuratableMuseum(slot.structure) && (art.theme === 'sunken_maritime' || art.theme === 'arcane_astral'))
          ? 0.5
          : 0;
      const score = matchingCount * 10 + emptyBonus * 2 + affinityBonus;
      if (score > bestScore) {
        bestScore = score;
        bestSlot = slot;
      }
    }
    if (bestSlot && slotArtifactInWorld(ctx, civId, art.id, bestSlot.x, bestSlot.y)) {
      placed++;
    }
  }
  return placed;
}

export function stampCurationLandValuePass(
  ctx: WorldContext,
  ownedTiles: ReadonlyArray<Tile>,
  lvBonusGrid: Float32Array
): void {
  const ownedByCiv = new Map<number, Tile[]>();
  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (
      t.ownerCivId !== null &&
      isCuratableLandmark(t.structure) &&
      (!isMultiTile(t) || isMultiTilePrimary(t))
    ) {
      let arr = ownedByCiv.get(t.ownerCivId);
      if (!arr) {
        arr = [];
        ownedByCiv.set(t.ownerCivId, arr);
      }
      arr.push(t);
    }
  }

  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    const arch = recomputeCurationState(ctx, civ, ownedByCiv.get(civ.id) ?? []);
    for (const slot of arch.slots) {
      if (slot.lvBonus <= 0) continue;
      const radius = slot.structure === 'cathedral' ? 6 : 5;
      const maxD = radius + 0.35;
      const denom = radius + 0.85;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = slot.y + dy;
        if (ny < 0 || ny >= MAP_SIZE) continue;
        const rowBase = ny * MAP_SIZE;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = slot.x + dx;
          if (nx < 0 || nx >= MAP_SIZE) continue;
          const d = Math.hypot(dx, dy);
          if (d > maxD) continue;
          const falloff = Math.max(0, 1 - d / denom);
          if (falloff > 0) {
            lvBonusGrid[rowBase + nx] += slot.lvBonus * falloff;
          }
        }
      }
    }
  }
}

const SURGED_TILES_BY_GRID = new WeakMap<Tile[][], Tile[]>();

export function prepareEventSurgesForCitySystems(
  ctx: WorldContext,
  tiles: Tile[][],
  transitLines: TransitLine[],
  ownedTiles: Tile[]
): void {
  // Clear prior surge load on tracked tiles and around previously active venues (avoids scanning all 65k tiles)
  const prevSurged = SURGED_TILES_BY_GRID.get(tiles);
  if (prevSurged) {
    for (let i = 0; i < prevSurged.length; i++) {
      prevSurged[i].eventSurgeLoad = undefined;
    }
  }
  for (let ci = 0; ci < ctx.civs.length; ci++) {
    const prevVenues = ctx.civs[ci].tourism?.activeEventSurges;
    if (!prevVenues || prevVenues.length === 0) continue;
    for (let vi = 0; vi < prevVenues.length; vi++) {
      const pv = prevVenues[vi];
      const y0 = Math.max(0, pv.y - 5);
      const y1 = Math.min(MAP_SIZE - 1, pv.y + 8);
      const x0 = Math.max(0, pv.x - 5);
      const x1 = Math.min(MAP_SIZE - 1, pv.x + 8);
      for (let ry = y0; ry <= y1; ry++) {
        const row = tiles[ry];
        if (!row) continue;
        for (let rx = x0; rx <= x1; rx++) {
          if (row[rx].eventSurgeLoad !== undefined) {
            row[rx].eventSurgeLoad = undefined;
          }
        }
      }
    }
  }
  const nextSurgedTiles: Tile[] = [];

  const nightMods = getNightModifiers(ctx.dayTime);
  const surgeDeltaByLineId = new Map<string, number>();

  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    const tourism = ensureCivTourism(civ);
    const prevByKey = new Map<string, EventSurgeVenue>();
    for (const v of tourism.activeEventSurges) {
      prevByKey.set(`${v.x},${v.y}:${v.structure}`, v);
    }

    const shouldAdvance = (tourism.lastEventTick ?? -1) !== ctx.totalTicks && ctx.totalTicks > 0;
    const nextVenues: EventSurgeVenue[] = [];
    let totalTransitBoost = 0;
    // The chosen civ's sports and music venues run the city events of sim/events.ts (the schedule is saved right in
    // each entry, so there is one source of truth for the road jam, the transit surge and the event itself). Rival
    // civs keep the plain stadium / opera house cycle below.
    const runsEvents = civ.id === ctx.chosenCivId;
    const surgeCap = roadSurgeCap(ctx);
    let bigEvents = 0;
    if (runsEvents) {
      for (const v of tourism.activeEventSurges) if (v.eventPhase) bigEvents++;
      for (const ev of ctx.events ?? []) if (ev.kind === 'parade' && ev.phase !== 'done') bigEvents++;
    }

    for (let i = 0; i < ownedTiles.length; i++) {
      const vt = ownedTiles[i];
      if (vt.ownerCivId !== civ.id) continue;
      if (
        runsEvents
          ? !isEventVenue(vt.structure)
          : vt.structure !== 'stadium' && vt.structure !== 'arena' && vt.structure !== 'opera_house'
      ) continue;
      if (isMultiTile(vt) && !isMultiTilePrimary(vt)) continue;

      const eligible = vt.buildProgress >= 80 && Boolean(vt.powered) && Boolean(vt.roadConnected);
      const key = `${vt.x},${vt.y}:${vt.structure}`;
      const prev = prevByKey.get(key);

      let phase: EventSurgeVenue['phase'] = prev ? prev.phase : 'idle';
      let ticksRemaining = prev ? prev.ticksRemaining : 1;
      let eventFields: Partial<EventSurgeVenue> | null = null;
      let eventLoads: { road: number; transit: number } | null = null;

      if (runsEvents) {
        const adv = advanceVenueEvent(ctx, civ, vt, prev, eligible, shouldAdvance, bigEvents);
        if (adv.started) bigEvents++;
        const { phase: p, ticksRemaining: tr, x: _x, y: _y, structure: _s, ...rest } = adv.entry;
        phase = p;
        ticksRemaining = tr;
        eventFields = rest;
        eventLoads = venueSurgeLoads(ctx, civ, vt, adv.entry, transitLines);
      } else if (!eligible) {
        phase = 'idle';
        ticksRemaining = 1;
      } else if (!prev) {
        if (ctx.totalTicks > 0 && (nightMods.nightFactor >= 0.5 || (civ.festivalTimer ?? 0) > 0 || (ctx.totalTicks + vt.x + vt.y) % 3 === 0)) {
          phase = 'event';
          ticksRemaining = 2;
        } else {
          phase = 'idle';
          ticksRemaining = 1;
        }
      } else if (shouldAdvance) {
        ticksRemaining -= 1;
        if (phase === 'idle') {
          if (ticksRemaining <= 0 || nightMods.nightFactor >= 0.5 || (civ.festivalTimer ?? 0) > 0) {
            phase = 'event';
            ticksRemaining = 2;
          }
        } else if (phase === 'event') {
          if (ticksRemaining <= 0) {
            phase = 'post_event_surge';
            ticksRemaining = 2;
          }
        } else if (phase === 'post_event_surge') {
          if (ticksRemaining <= 0) {
            phase = 'idle';
            ticksRemaining = 2;
          }
        }
      }

      const rawRoadSurgeLoad = eventLoads
        ? eventLoads.road
        : phase === 'post_event_surge'
          ? vt.structure === 'stadium'
            ? 42
            : vt.structure === 'arena'
              ? 36
              : 30
          : phase === 'event'
            ? vt.structure === 'stadium'
              ? 14
              : vt.structure === 'arena'
                ? 12
                : 10
            : 0;
      const roadSurgeLoad =
        ctx.crisisSettings?.enabled === false ? Math.min(12, rawRoadSurgeLoad) : rawRoadSurgeLoad;
      const transitRidershipBoost = eventLoads
        ? eventLoads.transit
        : phase === 'post_event_surge'
          ? vt.structure === 'stadium'
            ? 48
            : vt.structure === 'arena'
              ? 42
              : 34
          : phase === 'event'
            ? vt.structure === 'stadium'
              ? 16
              : vt.structure === 'arena'
                ? 14
                : 12
            : 0;

      const venue: EventSurgeVenue = {
        x: vt.x,
        y: vt.y,
        structure: vt.structure,
        phase,
        ticksRemaining: Math.max(0, ticksRemaining),
        roadSurgeLoad,
        transitRidershipBoost,
        ...(eventFields ?? {}),
      };
      nextVenues.push(venue);

      if (roadSurgeLoad > 0) {
        const { w: mw, h: mh } = getMultiTileSize(vt);
        const maxX = vt.x + mw - 1;
        const maxY = vt.y + mh - 1;
        for (let ry = vt.y - 5; ry <= maxY + 5; ry++) {
          if (ry < 0 || ry >= MAP_SIZE) continue;
          for (let rx = vt.x - 5; rx <= maxX + 5; rx++) {
            if (rx < 0 || rx >= MAP_SIZE) continue;
            const rt = tiles[ry][rx];
            if (!isDriveableRoadTile(rt)) continue;
            const dx = rx < vt.x ? vt.x - rx : rx > maxX ? rx - maxX : 0;
            const dy = ry < vt.y ? vt.y - ry : ry > maxY ? ry - maxY : 0;
            const dist = Math.hypot(dx, dy);
            if (dist > 5.2) continue;
            const falloff = Math.max(0.25, 1 - dist / 5.5);
            if (rt.eventSurgeLoad === undefined) {
              nextSurgedTiles.push(rt);
            }
            rt.eventSurgeLoad = Math.min(
              surgeCap,
              (rt.eventSurgeLoad ?? 0) + Math.round(roadSurgeLoad * falloff)
            );
          }
        }
      }

      if (transitRidershipBoost > 0) {
        const { w: mw, h: mh } = getMultiTileSize(vt);
        const maxX = vt.x + mw - 1;
        const maxY = vt.y + mh - 1;
        const matchingLines: TransitLine[] = [];
        for (let li = 0; li < transitLines.length; li++) {
          const line = transitLines[li];
          if (line.mode === 'freight_rail') continue;
          if (line.mode === 'ferry' && !isFerryLineOperational(tiles, line, ctx.civs)) continue;
          const belongs =
            line.civId === civ.id ||
            (line.mode === 'ferry' &&
              (tiles[line.to.y]?.[line.to.x]?.ownerCivId === civ.id ||
                tiles[line.from.y]?.[line.from.x]?.ownerCivId === civ.id) &&
              (civ.relations[line.civId] ?? 'neutral') !== 'war');
          if (!belongs) continue;
          const radius = line.mode === 'ferry' ? 8 : 6;
          let near = false;
          const coords = [line.from, line.to, ...(line.stops ?? []), ...(line.path ?? [])];
          for (let ci = 0; ci < coords.length; ci++) {
            const pt = coords[ci];
            const dx = pt.x < vt.x ? vt.x - pt.x : pt.x > maxX ? pt.x - maxX : 0;
            const dy = pt.y < vt.y ? vt.y - pt.y : pt.y > maxY ? pt.y - maxY : 0;
            if (Math.hypot(dx, dy) <= radius) {
              near = true;
              break;
            }
          }
          if (near) matchingLines.push(line);
        }

        if (matchingLines.length > 0) {
          const basePerLine = Math.max(
            4,
            Math.round(transitRidershipBoost / Math.max(1, Math.sqrt(matchingLines.length)))
          );
          for (let mi = 0; mi < matchingLines.length; mi++) {
            const line = matchingLines[mi];
            const modeMult =
              line.mode === 'metro' || line.mode === 'rail' || line.mode === 'el_rail'
                ? 1.2
                : line.mode === 'bus'
                  ? 0.85
                  : 1.0;
            const delta = Math.max(3, Math.round(basePerLine * modeMult));
            surgeDeltaByLineId.set(line.id, (surgeDeltaByLineId.get(line.id) ?? 0) + delta);
            totalTransitBoost += delta;
          }
        }
      }
    }

    if (runsEvents) {
      // Parades close the streets they march along (transient events, so they are rebuilt from ctx.events here).
      for (const p of paradeRoadLoads(ctx)) {
        const rt = tiles[p.y]?.[p.x];
        if (!rt || !isDriveableRoadTile(rt)) continue;
        if (rt.eventSurgeLoad === undefined) nextSurgedTiles.push(rt);
        rt.eventSurgeLoad = Math.min(surgeCap, (rt.eventSurgeLoad ?? 0) + p.load);
      }
    }

    if (shouldAdvance) {
      tourism.lastEventTick = ctx.totalTicks;
    }
    tourism.activeEventSurges = nextVenues;
    tourism.eventTransitRidershipBoost = totalTransitBoost;
  }

  SURGED_TILES_BY_GRID.set(tiles, nextSurgedTiles);

  for (let li = 0; li < transitLines.length; li++) {
    const line = transitLines[li];
    if (line.mode === 'freight_rail') {
      line.eventSurgeRiders = undefined;
      continue;
    }
    const delta = surgeDeltaByLineId.get(line.id) ?? 0;
    const baseRiders = Math.max(0, line.riders - (line.eventSurgeRiders ?? 0));
    line.eventSurgeRiders = delta > 0 ? delta : undefined;
    line.riders = baseRiders + delta;
  }
}

export interface EvaluateCivTourismParams {
  ownedTiles: Tile[];
  borderConnections: BorderEdgeConnection[];
  transitLines: TransitLine[];
  ferryLinesCount: number;
  avgCrime: number;
}

export function evaluateCivTourism(
  ctx: WorldContext,
  civ: Civilization,
  params: EvaluateCivTourismParams
): TourismReport {
  const { ownedTiles, borderConnections, transitLines, ferryLinesCount, avgCrime } = params;
  const tourism = ensureCivTourism(civ);
  const arch = recomputeCurationState(ctx, civ, ownedTiles);
  const districtById = new Map<number, CityDistrict>();
  for (let i = 0; i < ctx.districts.length; i++) {
    const d = ctx.districts[i];
    if (d.civId === civ.id) districtById.set(d.id, d);
  }

  let landmarkAppeal = 0;
  let parkAppeal = 0;
  let ferryTerminalCount = 0;
  let dockCount = 0;
  let poseidonHarborCount = 0;
  let grandCentralCount = 0;
  let trainStationCount = 0;
  let internalHighwayTiles = 0;
  let servicePlazaCount = 0;
  let airdockPoweredCount = 0;
  let airdockUnpoweredCount = 0;
  let spaceportPoweredCount = 0;
  let spaceportUnpoweredCount = 0;
  let leisureVenuePower = 0;
  let tavernCount = 0;
  let leisureTavernCount = 0;
  let operaCount = 0;
  let stadiumCount = 0;
  const nightlifeSites: NightlifeSite[] = [];
  let quarterVenueBonus = 0;
  let eventSurgeCongestionTiles = 0;

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.ownerCivId !== civ.id) continue;
    if ((t.eventSurgeLoad ?? 0) >= 10 && isDriveableRoadTile(t)) {
      eventSurgeCongestionTiles++;
    }
    if (t.buildProgress < 80) continue;
    if (isHighwayTile(t) && t.roadConnected) {
      internalHighwayTiles++;
    }
    if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
    if (isViaductStation(t)) trainStationCount++;
    if (isNightlifeVenue(t.structure)) {
      landmarkAppeal += NIGHTLIFE_VENUE_DEFS[t.structure].appeal;
      // Dark venues (no power) draw no crowd and earn nothing.
      if (t.powered) nightlifeSites.push({ x: t.x, y: t.y, structure: t.structure });
    }

    switch (t.structure) {
      case 'museum':
        landmarkAppeal += 18;
        break;
      case 'art_museum':
      case 'natural_history_museum':
        landmarkAppeal += 19;
        break;
      case 'opera_house':
        landmarkAppeal += 20;
        operaCount++;
        break;
      case 'stadium':
        landmarkAppeal += 18;
        stadiumCount++;
        break;
      case 'arena':
        landmarkAppeal += 16;
        stadiumCount++;
        break;
      case 'cathedral':
        landmarkAppeal += 16;
        break;
      case 'observation_tower':
        landmarkAppeal += 16;
        break;
      case 'amphitheater':
        landmarkAppeal += 10;
        break;
      case 'wonder':
        landmarkAppeal += 24;
        break;
      case 'campus_field':
        landmarkAppeal += 6;
        break;
      case 'student_union':
        landmarkAppeal += 6;
        break;
      case 'campus_chapel':
        landmarkAppeal += 8;
        break;
      case 'campus_quad':
        parkAppeal = Math.min(20, parkAppeal + 4);
        break;
      case 'park':
        if (t.parkStyle === 'beach_boardwalk') {
          const coastal =
            t.terrain === 'sand' ||
            [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([dx, dy]) => {
              const nt = ctx.tiles[t.y + dy]?.[t.x + dx];
              return Boolean(nt && (nt.elevation === 0 || nt.terrain === 'sand'));
            });
          landmarkAppeal += coastal ? 12 : 8;
          parkAppeal = Math.min(20, parkAppeal + 4);
        } else {
          parkAppeal = Math.min(18, parkAppeal + 3);
        }
        break;
      case 'ferry_terminal':
        if (!isFerryTerminalBlockaded(ctx.tiles, t)) {
          ferryTerminalCount++;
        }
        break;
      case 'dock':
        if (!isFerryTerminalBlockaded(ctx.tiles, t)) {
          dockCount++;
        }
        break;
      case 'poseidon_harbor':
        landmarkAppeal += 22;
        if (!isFerryTerminalBlockaded(ctx.tiles, t)) {
          poseidonHarborCount++;
        }
        break;
      case 'grand_central':
        grandCentralCount++;
        break;
      case 'train_station':
        trainStationCount++;
        break;
      case 'service_plaza':
        servicePlazaCount++;
        break;
      case 'airdock':
        if (t.powered) airdockPoweredCount++;
        else airdockUnpoweredCount++;
        break;
      case 'spaceport':
        if (t.powered) spaceportPoweredCount++;
        else spaceportUnpoweredCount++;
        break;
      case 'campsite': {
        const scenic =
          t.terrain === 'forest' ||
          t.terrain === 'sand' ||
          [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
            const nt = ctx.tiles[t.y + dy]?.[t.x + dx];
            return Boolean(nt && (nt.elevation === 0 || nt.terrain === 'forest'));
          });
        landmarkAppeal += scenic ? 9 : 6;
        parkAppeal = Math.min(24, parkAppeal + 4);
        break;
      }
      case 'beach_resort': {
        const coastal =
          t.terrain === 'sand' ||
          [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
            const nt = ctx.tiles[t.y + dy]?.[t.x + dx];
            return Boolean(nt && (nt.elevation === 0 || nt.terrain === 'sand'));
          });
        landmarkAppeal += coastal ? 26 : 16;
        parkAppeal = Math.min(26, parkAppeal + 5);
        leisureVenuePower += (coastal ? 2.4 : 1.5);
        break;
      }
      case 'zoo':
        landmarkAppeal += 22;
        parkAppeal = Math.min(26, parkAppeal + 5);
        leisureVenuePower += 2.0;
        break;
      case 'theme_park_gate':
      case 'roller_coaster':
      case 'ferris_wheel':
      case 'water_park':
      case 'theme_plaza': {
        const tpMult = civ.themeParkSynergy?.attendanceMult ?? 1.0;
        const baseTp = t.structure === 'theme_park_gate' || t.structure === 'roller_coaster' ? 18 : t.structure === 'theme_plaza' ? 10 : 16;
        landmarkAppeal += Math.round(baseTp * tpMult);
        parkAppeal = Math.min(28, parkAppeal + 4);
        if (t.structure === 'ferris_wheel' || t.structure === 'roller_coaster' || t.structure === 'theme_plaza') {
          quarterVenueBonus += 1.4 * tpMult;
        }
        break;
      }
      case 'taproom':
      case 'cocktail_bar':
        tavernCount++;
        quarterVenueBonus += t.structure === 'cocktail_bar' ? 1.8 : 1.5;
        break;
      case 'tavern':
        tavernCount++;
        break;
      default:
        if (isMegaWonder(t.structure)) landmarkAppeal += 22;
        break;
    }

    const district = t.districtId != null ? districtById.get(t.districtId) : undefined;
    if (district?.specialization === 'nightlife_quarter' && isNightlifeVenue(t.structure)) {
      quarterVenueBonus += NIGHTLIFE_VENUE_DEFS[t.structure].nightlifeGold * 0.15;
    }
    if (district?.specialization === 'tourism_leisure' || district?.specialization === 'nightlife_quarter') {
      const { w: mw, h: mh } = getMultiTileSize(t);
      const ratio = lotAreaRatio(t.structure, mw, mh);
      const yieldWt = 1 + (ratio - 1) * 0.45;
      switch (t.structure) {
        case 'market':
          leisureVenuePower += 0.8 * yieldWt;
          break;
        case 'tavern':
        case 'bistro':
        case 'taproom':
        case 'cocktail_bar':
          leisureVenuePower += (t.structure === 'cocktail_bar' ? 1.3 : 1.0) * yieldWt;
          leisureTavernCount++;
          break;
        case 'grocer':
        case 'boutique_arcade':
          leisureVenuePower += (t.structure === 'boutique_arcade' ? 1.5 : 0.85) * yieldWt;
          break;
        case 'emporium':
        case 'department_store':
          leisureVenuePower += 2.1 * yieldWt;
          break;
        case 'park':
        case 'campsite':
        case 'beach_resort':
        case 'zoo':
        case 'theme_park_gate':
        case 'roller_coaster':
        case 'ferris_wheel':
        case 'water_park':
        case 'theme_plaza':
          leisureVenuePower += (t.structure === 'park' || t.structure === 'campsite' ? 0.75 : 1.8) * yieldWt;
          break;
        case 'pedestrian_street':
          leisureVenuePower += 0.35;
          break;
        case 'service_plaza':
          leisureVenuePower += 1.2 * yieldWt;
          break;
        case 'amphitheater':
          leisureVenuePower += 1.0 * yieldWt;
          break;
        case 'museum':
        case 'art_museum':
        case 'natural_history_museum':
          leisureVenuePower += 1.6 * yieldWt;
          break;
        case 'cathedral':
          leisureVenuePower += 1.5 * yieldWt;
          break;
        case 'opera_house':
          leisureVenuePower += 2.0 * yieldWt;
          break;
        case 'stadium':
          leisureVenuePower += 2.2 * yieldWt;
          break;
        case 'arena':
          leisureVenuePower += 2.0 * yieldWt;
          break;
        case 'botanical_dome':
          leisureVenuePower += 1.6 * yieldWt;
          break;
        case 'observation_tower':
          leisureVenuePower += 1.6 * yieldWt;
          break;
        default:
          if (isNightlifeVenue(t.structure)) {
            leisureVenuePower += NIGHTLIFE_VENUE_DEFS[t.structure].nightlifeGold * 0.45 * yieldWt;
          }
          break;
      }
    }
  }

  let slottedCount = 0;
  for (const s of arch.slots) {
    slottedCount += s.slottedArtifactIds.length;
  }
  const curationSetCount = arch.activeSetCount;
  const curationAppeal = arch.totalTourismBonus + slottedCount * 3;
  const heritageBoostMult = Number(
    ((civ.neighborhoodReport?.tourismHeritageMult ?? 1.0) * (1 + Math.min(0.4, curationSetCount * 0.08))).toFixed(2)
  );
  const culturalAppealScore = Math.max(
    0,
    Math.round((landmarkAppeal + parkAppeal + curationAppeal + (civ.campusSynergy?.tourismBonus ?? 0)) * heritageBoostMult)
  );
  const appealMult = 0.6 + Math.min(2.4, culturalAppealScore / 45);

  // F8: 4 Gateway Arrivals (scales naturally from Age I Docks/Caravans to Age IV-V Terminals/Airdocks)
  const activeFerryLines = transitLines.filter(
    (l) =>
      isFerryLineOperational(ctx.tiles, l, ctx.civs) &&
      (l.civId === civ.id ||
        ctx.tiles[l.to.y]?.[l.to.x]?.ownerCivId === civ.id ||
        ctx.tiles[l.from.y]?.[l.from.x]?.ownerCivId === civ.id)
  );
  const crossCivFerries = activeFerryLines.filter((l) => {
    const o1 = ctx.tiles[l.from.y]?.[l.from.x]?.ownerCivId ?? l.civId;
    const o2 = ctx.tiles[l.to.y]?.[l.to.x]?.ownerCivId ?? l.civId;
    return o1 !== null && o2 !== null && o1 !== o2;
  }).length;
  const hasSeaBorder = borderConnections.some((c) => c.civId === civ.id && c.kind === 'sea');
  void ferryLinesCount;
  const earlyDockCount = civ.era < 3 ? dockCount : 0;
  const maritimePortCount = ferryTerminalCount + earlyDockCount + poseidonHarborCount;
  const ferryArrivals =
    maritimePortCount === 0 && activeFerryLines.length === 0
      ? 0
      : activeFerryLines.length === 0 && !hasSeaBorder
        ? Math.round((ferryTerminalCount * 8 + earlyDockCount * 6 + poseidonHarborCount * 18) * appealMult)
        : Math.round(
            (activeFerryLines.length * 26 +
              crossCivFerries * 14 +
              ferryTerminalCount * 12 +
              earlyDockCount * 8 +
              poseidonHarborCount * 22 +
              (hasSeaBorder ? 10 : 0)) *
              appealMult
          );

  const railLines = transitLines.filter(
    (l) => l.civId === civ.id && (l.mode === 'rail' || l.mode === 'el_rail' || l.mode === 'metro')
  );
  const railBorders = borderConnections.filter((c) => c.civId === civ.id && c.kind === 'rail').length;
  const grandCentralArrivals =
    grandCentralCount === 0 && trainStationCount === 0
      ? 0
      : Math.round(
          (grandCentralCount * 28 +
            trainStationCount * 10 +
            railLines.length * 18 +
            railBorders * 24) *
            appealMult
        );

  const dealsEff = computeActiveDealsEffects(civ);
  const highwayBorders = borderConnections.filter((c) => c.civId === civ.id && c.kind === 'highway').length;
  const earlyLandTradeRoutes =
    civ.era < 3
      ? ctx.tradeRoutes.filter(
          (r) =>
            r.active &&
            r.mode === 'land' &&
            r.fromCivId !== r.toCivId &&
            (r.fromCivId === civ.id || r.toCivId === civ.id)
        ).length
      : 0;
  const highwayGrantMult = dealsEff.activeIds.includes('regional_highway_grant') ? 1.15 : 1.0;
  const highwayArrivals =
    highwayBorders === 0 &&
    internalHighwayTiles === 0 &&
    servicePlazaCount === 0 &&
    earlyLandTradeRoutes === 0
      ? 0
      : Math.round(
          (highwayBorders * 34 +
            Math.min(36, internalHighwayTiles * 2.5) +
            servicePlazaCount * 12 +
            earlyLandTradeRoutes * 9) *
            highwayGrantMult *
            appealMult
        );

  const airdockTotal =
    airdockPoweredCount + airdockUnpoweredCount + spaceportPoweredCount + spaceportUnpoweredCount;
  const airRoutes = ctx.tradeRoutes.filter(
    (r) => r.active && r.mode === 'air' && (r.fromCivId === civ.id || r.toCivId === civ.id)
  );
  const externalAirRoutes = airRoutes.filter((r) => r.fromCivId !== r.toCivId).length;
  const domesticAirRoutes = airRoutes.length - externalAirRoutes;
  const airdockArrivals =
    airdockTotal === 0
      ? 0
      : Math.round(
          (airdockPoweredCount * 32 +
            airdockUnpoweredCount * 18 +
            spaceportPoweredCount * 28 +
            spaceportUnpoweredCount * 14 +
            domesticAirRoutes * 24 +
            externalAirRoutes * 29) *
            appealMult
        );

  const visitorsTotal = ferryArrivals + grandCentralArrivals + highwayArrivals + airdockArrivals;

  // F9: tourism_leisure District Spending & Nightlife Spending Loop
  const leisureDistrictGold =
    leisureVenuePower <= 0
      ? 0
      : Number(
          (
            (leisureVenuePower * 1.1 +
              visitorsTotal * 0.045 * Math.min(2.5, 0.5 + leisureVenuePower * 0.25)) *
            heritageBoostMult
          ).toFixed(2)
        );

  const nightMods = getNightModifiers(ctx.dayTime);
  const isNightlifeActive = nightMods.isNight;
  const blightPct = civ.neighborhoodReport?.blightPct ?? 0;
  const penaltyPoints = Math.max(0, avgCrime - 5) * 0.009 + Math.max(0, blightPct - 6) * 0.006;
  const minCrimeDamping = ctx.crisisSettings?.enabled === false ? 0.85 : 0.3;
  const crimeNightlifeDamping = Number(clamp(1 - penaltyPoints, minCrimeDamping, 1.0).toFixed(3));

  const hasNightMarkets = Boolean(civ.ordinances?.night_markets);
  const hasNightOwl = transitLines.some(
    (l) =>
      l.civId === civ.id &&
      l.schedule === 'night_owl' &&
      l.mode !== 'freight_rail' &&
      (l.mode !== 'ferry' || isFerryLineOperational(ctx.tiles, l, ctx.civs))
  );
  const hasCasinoStrip = dealsEff.activeIds.includes('grand_casino_strip');

  const neon = neonDistrictSummary(nightlifeSites);
  let rawNightlife =
    neon.rawGold +
    quarterVenueBonus +
    tavernCount * 1.6 +
    leisureTavernCount * 0.8 +
    operaCount * 3.2 +
    stadiumCount * 3.5 +
    (hasNightMarkets ? 3.5 : 0) +
    (hasNightOwl ? 2.5 : 0) +
    (hasCasinoStrip ? 5.5 : 0);

  if (rawNightlife > 0) {
    rawNightlife += visitorsTotal * 0.035;
  }
  const ordMult =
    (hasNightMarkets ? 1.3 : 1.0) *
    (hasNightOwl ? 1.2 : 1.0) *
    (hasCasinoStrip ? 1.25 : 1.0);
  const timeFactor = nightMods.isNight ? Math.max(0.65, nightMods.nightFactor) : nightMods.nightFactor * 0.5;
  const nightlifeGold = Number((rawNightlife * ordMult * timeFactor * crimeNightlifeDamping).toFixed(2));

  const curationTourismGold = Number((arch.totalTourismBonus * 0.22).toFixed(2));
  const themeParkSynergyGold = civ.themeParkSynergy?.tourismGoldBonus ?? 0;
  const totalTourismGold = Number(
    (visitorsTotal * 0.025 + leisureDistrictGold + nightlifeGold + curationTourismGold + themeParkSynergyGold).toFixed(2)
  );

  tourism.visitorsTotal = visitorsTotal;
  tourism.arrivalsByGateway = {
    ferry: ferryArrivals,
    grandCentral: grandCentralArrivals,
    highway: highwayArrivals,
    airdock: airdockArrivals,
  };
  tourism.culturalAppealScore = culturalAppealScore;
  tourism.curationSetCount = curationSetCount;
  tourism.heritageBoostMult = heritageBoostMult;
  tourism.leisureDistrictGold = leisureDistrictGold;
  tourism.nightlifeGold = nightlifeGold;
  tourism.nightlifeVenueCount = neon.venues;
  tourism.neonDistricts = neon.districts;
  tourism.totalTourismGold = totalTourismGold;
  tourism.isNightlifeActive = isNightlifeActive;
  tourism.crimeNightlifeDamping = crimeNightlifeDamping;
  tourism.eventSurgeCongestionTiles = eventSurgeCongestionTiles;

  civ.tourism = tourism;
  return tourism;
}

/** Ensures newly created or showcase civs have synchronized R2 defaults. */
export function syncCivTourismForInit(ctx: WorldContext, civ: Civilization): void {
  recomputeCurationState(ctx, civ);
  ensureCivTourism(civ);
}

export function getFixedLandmarkAnchor(ctx: WorldContext, x: number, y: number): Tile | null {
  const t = ctx.tiles[y]?.[x];
  if (!t) return null;
  const ax = t.multiTileOrigin?.x ?? x;
  const ay = t.multiTileOrigin?.y ?? y;
  const anchor = ctx.tiles[ay]?.[ax];
  if (!anchor) return null;
  const dims = getFixedMultiTileDims(anchor.structure);
  void dims;
  return anchor;
}
