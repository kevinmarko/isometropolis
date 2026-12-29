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
// [feat-aviation]
import {
  AIRPORT_TOURISM_WEIGHT,
  aviationArrivalWeight,
  aviationIntlArrivalWeight,
  aviationModularAirportCount,
  refreshCivAviation,
} from './aviation.ts';
import { refreshCivSeaport } from './seaport.ts';
// [/feat-aviation]
import { computeActiveDealsEffects } from './deals.ts';
import { getStandingWith, trustToStandingTier } from './diplomacy.ts';
import { getMayorMandateModifiers } from './mayor.ts';
import { getActiveSpectacleEffects } from './spectacles.ts';
import { getNightModifiers, getSeasonalTourismModifiers, getSeasonalTourismWave } from './seasons.ts';
import { advanceVenueEvent, isEventVenue, isTransientKind, paradeRoadLoads, roadSurgeCap, venueSurgeLoads } from './events.ts';
import {
  NIGHTLIFE_VENUE_DEFS,
  isNightlifeVenue,
  neonDistrictSummary,
  type NightlifeSite,
} from './nightlife.ts';
// [feat-district-identity]
import { applyIdentityTourism } from './districtIdentity.ts';
import { countCivStructureCached } from './structureCensus.ts';
// [/feat-district-identity]
import {
  ArchaeologicalArtifact,
  ArtifactTheme,
  BorderEdgeConnection,
  CityDistrict,
  Civilization,
  Coord,
  CurationSlotSummary,
  CurationState,
  EventSurgeVenue,
  MAP_SIZE,
  StructureType,
  Tile,
  TileTourismMetric,
  TourismEconomyBreakdown,
  TourismReport,
  TransitLine,
  WorldContext,
} from '../types.ts';

export const CURATION_SLOTS_PER_LANDMARK = 3;

const TOURISM_RETAIL_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'market',
  'tavern',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'emporium',
  'showroom',
  'craft_market',
]);

export function isCuratableMuseumOrCathedral(
  st: StructureType
): st is 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral' {
  return (
    st === 'museum' ||
    st === 'art_museum' ||
    st === 'natural_history_museum' ||
    st === 'cathedral'
  );
}

export function isSightseeingStructure(st: StructureType): boolean {
  return (
    st === 'museum' ||
    st === 'art_museum' ||
    st === 'natural_history_museum' ||
    st === 'gallery_loft' ||
    st === 'opera_house' ||
    st === 'stadium' ||
    st === 'arena' ||
    st === 'amphitheater' ||
    st === 'botanical_dome' ||
    st === 'botanical_conservatory' ||
    st === 'cathedral' ||
    st === 'observation_tower' ||
    st === 'hilltop_observatory' ||
    st === 'ski_resort' ||
    st === 'thermal_spa' ||
    st === 'convention_center' ||
    st === 'aquatics_center' ||
    st === 'cinema' ||
    st === 'lighthouse' ||
    st === 'zoo' ||
    st === 'wonder' ||
    isMegaWonder(st)
  );
}

export function getTourismInfrastructureUpkeep(st: StructureType): number {
  switch (st) {
    case 'regional_airport':
      return 3.5;
    case 'international_airport':
      return 8.0;
    case 'cruise_terminal':
      return 4.5;
    case 'tour_bus_depot':
      return 1.8;
    case 'grand_hotel':
      return 0.8;
    default:
      return 0;
  }
}

export function createDefaultTourismEconomyBreakdown(): TourismEconomyBreakdown {
  return {
    sightseeingGold: 0,
    themeParkGold: 0,
    nightlifeGold: 0,
    retailTourismGold: 0,
    lodgingGold: 0,
    tourBusFareGold: 0,
    grossTourismGold: 0,
    infrastructureUpkeepGold: 0,
    netTourismGold: 0,
    retailBoostPct: 0,
    sightseeingVisitors: 0,
    nightlifeVisitors: 0,
    retailVisitors: 0,
    themeParkVisitors: 0,
    lodgingCapacity: 0,
    overnightVisitors: 0,
    dayTripVisitors: 0,
    hotelOccupancyPct: 0,
    transitReachMult: 1,
    seasonalMult: 1,
    spendQualityMult: 1,
    activeTourBusLines: 0,
    activeCruiseShips: 0,
    activeAirports: 0,
  };
}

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

/** Spend weight of a nature-reserve visitor in `spendQualityMult` (ferry 1.1, highway 1.0, airports up to 1.55). */
export const NATURE_SPEND_WEIGHT = 1.1;
/** Share of nature-reserve visitors who want a hotel bed for the night (ferry 0.15, highway 0.25, airports 0.72). */
export const NATURE_OVERNIGHT_SHARE = 0.3;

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
    economy: createDefaultTourismEconomyBreakdown(),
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
      ...(report.arrivalsByGateway?.airport !== undefined
        ? { airport: report.arrivalsByGateway.airport }
        : {}),
      ...(report.arrivalsByGateway?.cruise !== undefined
        ? { cruise: report.arrivalsByGateway.cruise }
        : {}),
      ...(report.arrivalsByGateway?.nature !== undefined
        ? { nature: report.arrivalsByGateway.nature }
        : {}),
    },
    economy: report.economy ? { ...report.economy } : undefined,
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
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const base = tiles[oy]?.[ox] ?? t;
  const { w, h } = getMultiTileSize(base);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const cx = ox + dx;
      const cy = oy + dy;
      const cell = tiles[cy]?.[cx];
      if (!cell) continue;
      if (cell.blockaded) return true;
      for (let d = 0; d < 4; d++) {
        const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0);
        const ny = cy + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx >= ox && nx < ox + w && ny >= oy && ny < oy + h) continue;
        const nt = tiles[ny]?.[nx];
        if (nt && nt.blockaded && isNavigableWater(nt)) return true;
      }
    }
  }
  return false;
}

function isFerryEndpointBlockaded(tiles: Tile[][], pt: { x: number; y: number }): boolean {
  const ep = tiles[pt.y]?.[pt.x];
  if (!ep) return false;
  if (ep.blockaded) return true;
  if (
    ep.structure === 'ferry_terminal' ||
    ep.structure === 'ferry_transit_hub' ||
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
          nt.structure === 'ferry_transit_hub' ||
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
      if (isCuratableMuseumOrCathedral(t.structure)) out.push(t);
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
        isCuratableMuseumOrCathedral(t.structure) &&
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
        isCuratableMuseumOrCathedral(t.structure) &&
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
    if (!isCuratableMuseumOrCathedral(lm.structure)) {
      art.slottedAt = undefined;
      continue;
    }
    art.slottedAt.structure = lm.structure;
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

    if (!isCuratableMuseumOrCathedral(lm.structure)) continue;
    slots.push({
      x: lm.x,
      y: lm.y,
      structure: lm.structure,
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
  if (!civ || !civ.isAlive || tile.structure !== 'ruins' || tile.excavated || tile.ruinKind === 'collapsed' || tile.ruinKind === 'archaeological_park') {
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

export const ARCHAEOLOGY_DIG_COST = 45;
export const ARCHAEOLOGY_DIG_KNOWLEDGE = 15;
export const ARCHAEOLOGY_PARK_COST = 30;
const RELIC_SWAP_MIN_TRUST = 35;
const RELIC_SWAP_COOLDOWN_TICKS = 12;
export const RELIC_SWAP_ENVOY_FEE = 25;
/** How far from its own land (in steps) a civ's field team can work an unclaimed ruin. */
const FIELD_TEAM_REACH = 6;

/** Ancient ruins nobody has dug or preserved yet: the relic is still in the ground. Burned-out rubble is not one. */
export function isUnexploredRuin(t: Pick<Tile, 'structure' | 'ruinKind' | 'excavated'>): boolean {
  return t.structure === 'ruins' && !t.excavated && t.ruinKind !== 'collapsed' && t.ruinKind !== 'archaeological_park';
}

/** Said before the click whenever a tool would take an unexplored ruin with it. */
export const RUIN_LOSS_WARNING = '⚠️ Ancient ruin here: its relic will be lost';

/**
 * `civ` is bulldozing, building over or reshaping the ground of an unexplored ruin. For the player the relic is lost:
 * only a funded dig brings one up. Computer civs keep what their builders turn up. This is the one place to change if
 * clearing a ruin should hand the player its relic again.
 */
export function destroyUnexploredRuin(ctx: WorldContext, civ: Civilization, tile: Tile): void {
  if (!isUnexploredRuin(tile)) return;
  if (civ.id !== ctx.chosenCivId) {
    excavateRuinsTile(ctx, civ, tile);
    return;
  }
  tile.excavated = true;
  tile.ruinArtifactSeed = undefined;
  ctx.markTileDirty?.(tile.x, tile.y);
  ctx.addChronicle(
    `🏺 Ancient ruins at (${tile.x}, ${tile.y}) were cleared without a dig. Whatever was buried there is lost.`,
    'warn',
    { x: tile.x, y: tile.y }
  );
}

/** May `civId` dig or preserve the ruin at (x, y)? On its own land, or unclaimed and within a field team's reach. */
export function canReachRuin(
  tiles: ReadonlyArray<ReadonlyArray<Pick<Tile, 'ownerCivId'>>>,
  civId: number,
  x: number,
  y: number
): boolean {
  const owner = tiles[y]?.[x]?.ownerCivId;
  if (owner === civId) return true;
  if (owner !== null) return false;
  const r = FIELD_TEAM_REACH;
  for (let dy = -r; dy <= r; dy++) {
    const row = tiles[y + dy];
    if (!row) continue;
    for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > r) continue;
      if (row[x + dx]?.ownerCivId === civId) return true;
    }
  }
  return false;
}

function canCivActOnRuinsTile(ctx: WorldContext, civ: Civilization, tile: Tile): boolean {
  return canReachRuin(ctx.tiles, civ.id, tile.x, tile.y);
}

/**
 * Fund a supervised archaeological dig on ancient ruins (45🪙, +15 Knowledge, biased toward completing a
 * 1-of-N museum theme set if the civ already holds a single relic of a theme).
 */
export function fundRuinsDigOnTile(
  ctx: WorldContext,
  civ: Civilization,
  x: number,
  y: number
):
  | { ok: true; artifact: ArchaeologicalArtifact; knowledgeGain: number; cost: number }
  | { ok: false; reason: string } {
  if (!civ || !civ.isAlive) return { ok: false, reason: 'Civilization is inactive.' };
  const tile = ctx.tiles[y]?.[x];
  if (!tile || tile.structure !== 'ruins') {
    return { ok: false, reason: 'Target tile is not ancient ruins.' };
  }
  if (tile.ruinKind === 'collapsed') {
    return { ok: false, reason: 'Collapsed rubble contains no ancient relics.' };
  }
  if (tile.ruinKind === 'archaeological_park') {
    return { ok: false, reason: 'These ruins are already preserved as an Archaeological Park.' };
  }
  if (tile.excavated) {
    return { ok: false, reason: 'These ruins have already been excavated.' };
  }
  if (!canCivActOnRuinsTile(ctx, civ, tile)) {
    return { ok: false, reason: 'Ruins are outside territory and beyond field-team reach (6 tiles).' };
  }
  const cost = ctx.infiniteMana ? 0 : ARCHAEOLOGY_DIG_COST;
  if (civ.gold < cost) {
    return { ok: false, reason: `${civ.name} needs ${ARCHAEOLOGY_DIG_COST}🪙 to fund an archaeological dig.` };
  }

  civ.gold -= cost;
  if (tile.ownerCivId === null) tile.ownerCivId = civ.id;

  const worldSeed = (ctx as { worldSeed?: number }).worldSeed ?? 2026;
  const seed = tile.ruinArtifactSeed ?? tileHashInt(tile.x, tile.y, worldSeed + 7919);
  tile.ruinArtifactSeed = seed;
  tile.excavated = true;

  const arch = ensureCivArchaeology(civ);
  const counts = new Map<ArtifactTheme, number>();
  for (const a of arch.artifacts) {
    counts.set(a.theme, (counts.get(a.theme) ?? 0) + 1);
  }
  const singleTheme = ARTIFACT_THEMES.find((th) => counts.get(th) === 1);
  let { theme, name } = pickThemeAndName(tile, seed, 'ruins', ctx);
  if (singleTheme) {
    theme = singleTheme;
    const pool = ARTIFACT_CATALOG[theme];
    const usedNames = new Set(arch.artifacts.map((a) => a.name));
    name = pool.find((cand) => !usedNames.has(cand)) ?? pool[tileHashInt(tile.x, tile.y, seed + 17) % pool.length];
  }

  const id = `art-${civ.id}-r-${tile.x}-${tile.y}-${seed}`;
  const artifact: ArchaeologicalArtifact = {
    id,
    name,
    theme,
    source: 'ruins',
    discoveredTick: ctx.totalTicks ?? 0,
    originTile: { x: tile.x, y: tile.y },
  };
  if (!arch.artifacts.some((a) => a.id === id)) {
    arch.artifacts.push(artifact);
  }
  civ.knowledge += ARCHAEOLOGY_DIG_KNOWLEDGE;
  recomputeCurationState(ctx, civ);
  ctx.markTileDirty?.(tile.x, tile.y);
  ctx.addChronicle(
    `⛏️ ${civ.name} funded an expedition at (${tile.x}, ${tile.y}), uncovering ${name} (${theme.replace('_', ' ')}) and +${ARCHAEOLOGY_DIG_KNOWLEDGE} Lore!`,
    'good',
    { x: tile.x, y: tile.y }
  );
  return { ok: true, artifact, knowledgeGain: ARCHAEOLOGY_DIG_KNOWLEDGE, cost };
}

/**
 * Consecrate ancient ruins as a permanent Historic Archaeological Park (30🪙; +16 LV radius 4, -6 smog radius 3,
 * +8 Tourism appeal, protected from redevelopment). Allowed even if previously excavated.
 */
export function preserveArchaeologicalParkOnTile(
  ctx: WorldContext,
  civ: Civilization,
  x: number,
  y: number
): { ok: true; cost: number; relicBuried: boolean } | { ok: false; reason: string } {
  if (!civ || !civ.isAlive) return { ok: false, reason: 'Civilization is inactive.' };
  const tile = ctx.tiles[y]?.[x];
  if (!tile || tile.structure !== 'ruins') {
    return { ok: false, reason: 'Target tile is not ancient ruins.' };
  }
  if (tile.ruinKind === 'collapsed') {
    return { ok: false, reason: 'Collapsed building rubble cannot be preserved as an Archaeological Park.' };
  }
  if (tile.ruinKind === 'archaeological_park') {
    return { ok: false, reason: 'Already preserved as an Archaeological Park.' };
  }
  if (!canCivActOnRuinsTile(ctx, civ, tile)) {
    return { ok: false, reason: 'Ruins are outside territory and beyond preservation reach (6 tiles).' };
  }
  const cost = ctx.infiniteMana ? 0 : ARCHAEOLOGY_PARK_COST;
  if (civ.gold < cost) {
    return { ok: false, reason: `${civ.name} needs ${ARCHAEOLOGY_PARK_COST}🪙 to preserve an Archaeological Park.` };
  }

  civ.gold -= cost;
  const relicBuried = isUnexploredRuin(tile);
  if (tile.ownerCivId === null) tile.ownerCivId = civ.id;
  tile.ruinKind = 'archaeological_park';
  tile.excavated = true;
  tile.historic = true;
  ctx.markTileDirty?.(tile.x, tile.y);
  ctx.addChronicle(
    `🏛️ ${civ.name} preserved the ancient ruins at (${tile.x}, ${tile.y}) as a Historic Archaeological Park!${relicBuried ? ' The relic underneath stays buried for good.' : ''}`,
    'good',
    { x: tile.x, y: tile.y }
  );
  return { ok: true, cost, relicBuried };
}

/**
 * The ids of relics that are part of a working museum set: two or more of one theme shown in the same wing. An
 * automatic swap pick never takes one of these.
 */
export function relicsInActiveSets(artifacts: readonly ArchaeologicalArtifact[]): Set<string> {
  const wings = new Map<string, ArchaeologicalArtifact[]>();
  for (const a of artifacts) {
    if (!a.slottedAt) continue;
    const key = `${a.slottedAt.x},${a.slottedAt.y},${a.theme}`;
    const shown = wings.get(key);
    if (shown) shown.push(a);
    else wings.set(key, [a]);
  }
  const ids = new Set<string>();
  for (const shown of wings.values()) if (shown.length >= 2) for (const a of shown) ids.add(a.id);
  return ids;
}

type RelicSwapOutcome =
  | { ok: true; given: ArchaeologicalArtifact; received: ArchaeologicalArtifact }
  | { ok: false; reason: string };

/**
 * Which relics a swap with `targetCivId` would move, or why it cannot happen. Changes nothing. A relic the player
 * names (`giveId` / `takeId`) is used as chosen; a missing one is picked to help a museum set and never out of one.
 */
export function previewRelicSwap(
  ctx: WorldContext,
  civId: number,
  targetCivId: number,
  giveId?: string,
  takeId?: string
): RelicSwapOutcome {
  const civ = ctx.getCiv(civId);
  const target = ctx.getCiv(targetCivId);
  if (!civ || !civ.isAlive || !target || !target.isAlive || civ.id === target.id) {
    return { ok: false, reason: 'Invalid diplomatic partner for relic swap.' };
  }
  if ((civ.relations[target.id] ?? 'neutral') === 'war' || (target.relations[civ.id] ?? 'neutral') === 'war') {
    return { ok: false, reason: `Cannot swap relics while at war with ${target.name}.` };
  }
  const stAB = getStandingWith(civ, target.id);
  const stBA = getStandingWith(target, civ.id);
  if (Math.min(stAB.trust, stBA.trust) < RELIC_SWAP_MIN_TRUST) {
    return { ok: false, reason: `Need ${RELIC_SWAP_MIN_TRUST}+ Trust with ${target.name} to arrange a museum relic swap.` };
  }
  if ((stAB.relicSwapCooldown ?? 0) > 0) {
    return {
      ok: false,
      reason: `Relic exchange envoy with ${target.name} is on cooldown (${stAB.relicSwapCooldown} ticks remaining).`,
    };
  }

  const mine = civ.archaeology?.artifacts ?? [];
  const theirs = target.archaeology?.artifacts ?? [];
  if (mine.length === 0) {
    return { ok: false, reason: `${civ.name} holds no relics to offer in exchange.` };
  }
  if (theirs.length === 0) {
    return { ok: false, reason: `${target.name} holds no relics available for exchange.` };
  }

  const chosenGive = giveId ? mine.find((a) => a.id === giveId) : undefined;
  const chosenTake = takeId ? theirs.find((a) => a.id === takeId) : undefined;
  if ((giveId && !chosenGive) || (takeId && !chosenTake)) {
    return { ok: false, reason: 'That relic is no longer available. Choose again.' };
  }

  const countThemes = (arts: readonly ArchaeologicalArtifact[]) => {
    const m = new Map<ArtifactTheme, number>();
    for (const a of arts) m.set(a.theme, (m.get(a.theme) ?? 0) + 1);
    return m;
  };
  const countsA = countThemes(mine);
  const countsB = countThemes(theirs);
  const myLocked = relicsInActiveSets(mine);
  const theirLocked = relicsInActiveSets(theirs);

  const pickGive = (incoming: ArtifactTheme): ArchaeologicalArtifact | undefined => {
    const spare = mine.filter((a) => !myLocked.has(a.id) && a.theme !== incoming);
    return (
      spare.find((a) => !a.slottedAt && (countsA.get(a.theme) ?? 0) < 2 && countsB.get(a.theme) === 1) ??
      spare.find((a) => !a.slottedAt && (countsA.get(a.theme) ?? 0) < 2) ??
      spare.find((a) => !a.slottedAt) ??
      spare.find((a) => (countsA.get(a.theme) ?? 0) < 2) ??
      spare[0]
    );
  };

  // What we would ask for, best first: a theme we hold one or two of, then one they can spare, then anything.
  const loose = theirs.filter((a) => !theirLocked.has(a.id) && a.theme !== chosenGive?.theme);
  const wanted = chosenTake
    ? [chosenTake]
    : [
        ...loose.filter((a) => countsA.get(a.theme) === 1 || countsA.get(a.theme) === 2),
        ...loose.filter((a) => (countsB.get(a.theme) ?? 0) < 2),
        ...loose,
      ];
  let given = chosenGive;
  let received: ArchaeologicalArtifact | undefined;
  for (const candidate of wanted) {
    const offer = chosenGive ?? pickGive(candidate.theme);
    if (!offer) continue;
    given = offer;
    received = candidate;
    break;
  }
  if (!given || !received) {
    const reason =
      !chosenGive && mine.every((a) => myLocked.has(a.id))
        ? 'Every relic you hold is part of a museum set. Choose one yourself if you want to give it up.'
        : !chosenTake && theirs.every((a) => theirLocked.has(a.id))
          ? `${target.name} keeps every relic in a museum set. Choose one yourself to ask for it.`
          : 'No relic of a different theme can be spared. Choose both relics yourself.';
    return { ok: false, reason };
  }
  if (!ctx.infiniteMana && civ.gold < RELIC_SWAP_ENVOY_FEE) {
    return { ok: false, reason: `Need ${RELIC_SWAP_ENVOY_FEE}🪙 to dispatch a museum relic envoy.` };
  }
  return { ok: true, given, received };
}

/**
 * Bilateral Diplomatic Relic Swap: exchange an artifact with a non-hostile civ (Trust >= 35, 12-tick cooldown).
 * The relics are the ones `previewRelicSwap` names for the same arguments.
 */
export function swapRelicWithCiv(
  ctx: WorldContext,
  civId: number,
  targetCivId: number,
  giveId?: string,
  takeId?: string
): RelicSwapOutcome {
  const preview = previewRelicSwap(ctx, civId, targetCivId, giveId, takeId);
  if (!preview.ok) return preview;
  const { given, received } = preview;
  const civ = ctx.getCiv(civId)!;
  const target = ctx.getCiv(targetCivId)!;
  const stAB = getStandingWith(civ, target.id);
  const stBA = getStandingWith(target, civ.id);
  const archA = ensureCivArchaeology(civ);
  const archB = ensureCivArchaeology(target);
  const idxA = archA.artifacts.indexOf(given);
  const idxB = archB.artifacts.indexOf(received);
  if (idxA < 0 || idxB < 0) return { ok: false, reason: 'Relic exchange failed.' };
  if (!ctx.infiniteMana) civ.gold -= RELIC_SWAP_ENVOY_FEE;

  given.slottedAt = undefined;
  // Auto-slot received relic if the player has a museum wing of that theme with an open slot
  const openWing =
    archA.slots.find(
      (s) =>
        s.slottedArtifactIds.filter((id) => id !== given.id).length < s.capacity &&
        s.slottedArtifactIds.some((id) => id !== given.id && archA.artifacts.find((a) => a.id === id)?.theme === received.theme)
    ) ??
    archA.slots.find((s) => s.slottedArtifactIds.filter((id) => id !== given.id).length < s.capacity);
  received.slottedAt = openWing
    ? { x: openWing.x, y: openWing.y, structure: openWing.structure }
    : undefined;
  archA.artifacts[idxA] = received;
  archB.artifacts[idxB] = given;

  recomputeCurationState(ctx, civ);
  recomputeCurationState(ctx, target);

  if (!civ.diplomacyStandings) civ.diplomacyStandings = {};
  if (!target.diplomacyStandings) target.diplomacyStandings = {};
  const nextTrustAB = Math.min(100, stAB.trust + 4);
  const nextTrustBA = Math.min(100, stBA.trust + 4);
  const hasEmbassy = countCivStructureCached(ctx, civ.id, 'embassy', 100) > 0;
  const effectiveCooldown = hasEmbassy ? Math.max(4, Math.round(RELIC_SWAP_COOLDOWN_TICKS * 0.65)) : RELIC_SWAP_COOLDOWN_TICKS;
  civ.diplomacyStandings[target.id] = {
    ...stAB,
    trust: nextTrustAB,
    tier: trustToStandingTier(nextTrustAB, civ.relations[target.id]),
    relicSwapCooldown: effectiveCooldown,
    driverSummary: 'Cultural relic exchange (+4 Trust)',
  };
  target.diplomacyStandings[civ.id] = {
    ...stBA,
    trust: nextTrustBA,
    tier: trustToStandingTier(nextTrustBA, target.relations[civ.id]),
    relicSwapCooldown: effectiveCooldown,
    driverSummary: 'Cultural relic exchange (+4 Trust)',
  };

  ctx.addChronicle(
    `🏺 ${civ.name} & ${target.name} completed a Cultural Relic Swap: ${given.name} ⇄ ${received.name} (+4 Trust)!`,
    'good',
    civ.capital ?? undefined
  );
  return { ok: true, given, received };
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
  // The player's crews tunnelling under a standing ruin leave it for the player to dig or preserve.
  if (civ.id === ctx.chosenCivId && isUnexploredRuin(tile)) return null;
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
    !isCuratableMuseumOrCathedral(anchor.structure) ||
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
      const isMuseumSlot =
        slot.structure === 'museum' ||
        slot.structure === 'art_museum' ||
        slot.structure === 'natural_history_museum';
      const affinityBonus =
        (slot.structure === 'cathedral' && (art.theme === 'ancient_solar' || art.theme === 'imperial_civic')) ||
        (isMuseumSlot && (art.theme === 'sunken_maritime' || art.theme === 'arcane_astral'))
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
      isCuratableMuseumOrCathedral(t.structure) &&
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
      for (const ev of ctx.events ?? []) {
        if (ev.civId === civ.id && ev.phase !== 'done' && ev.kind !== 'exhibition' && isTransientKind(ev.kind)) {
          bigEvents++;
        }
      }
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

    if (shouldAdvance) {
      tourism.lastEventTick = ctx.totalTicks;
    }
    tourism.activeEventSurges = nextVenues;
    tourism.eventTransitRidershipBoost = totalTransitBoost;
  }

  // Apply parade route surge loads once across all civs (both player and visible rival parades)
  // so every route tile enters nextSurgedTiles and clears back to 0 when the parade ends.
  const globalSurgeCap = roadSurgeCap(ctx);
  const nextSurgedSet = new Set<Tile>(nextSurgedTiles);
  for (const p of paradeRoadLoads(ctx)) {
    const rt = tiles[p.y]?.[p.x];
    if (!rt || !isDriveableRoadTile(rt)) continue;
    if (!nextSurgedSet.has(rt)) {
      if (!prevSurged && rt.eventSurgeLoad !== undefined) rt.eventSurgeLoad = undefined;
      nextSurgedSet.add(rt);
      nextSurgedTiles.push(rt);
    }
    rt.eventSurgeLoad = Math.min(globalSurgeCap, (rt.eventSurgeLoad ?? 0) + p.load);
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
  tileBonuses?: ReadonlyMap<Tile, { outputMult: number; note: string }>;
  activeCruiseShips?: number;
}

type SightseeingCategory = 'museums' | 'performing_sports' | 'nature_dome' | 'monuments_wonders';

function isCruiseTerminalBlockaded(tiles: Tile[][], t: Tile): boolean {
  const { w, h } = getMultiTileSize(t);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const cell = tiles[t.y + dy]?.[t.x + dx];
      if (!cell) continue;
      if (cell.blockaded) return true;
      for (let d = 0; d < 4; d++) {
        const ndx = d === 0 ? 1 : d === 1 ? -1 : 0;
        const ndy = d === 2 ? 1 : d === 3 ? -1 : 0;
        const nt = tiles[cell.y + ndy]?.[cell.x + ndx];
        if (nt && nt.blockaded && isNavigableWater(nt)) return true;
      }
    }
  }
  return false;
}

function tileBoxDistToCoord(t: Tile, pt: Coord): number {
  const { w, h } = getMultiTileSize(t);
  const maxX = t.x + w - 1;
  const maxY = t.y + h - 1;
  const dx = pt.x < t.x ? t.x - pt.x : pt.x > maxX ? pt.x - maxX : 0;
  const dy = pt.y < t.y ? t.y - pt.y : pt.y > maxY ? pt.y - maxY : 0;
  return Math.max(dx, dy);
}

function tileBoxDistToTile(a: Tile, b: Tile): number {
  const { w: aw, h: ah } = getMultiTileSize(a);
  const { w: bw, h: bh } = getMultiTileSize(b);
  const ax1 = a.x + aw - 1;
  const ay1 = a.y + ah - 1;
  const bx1 = b.x + bw - 1;
  const by1 = b.y + bh - 1;
  const dx = Math.max(0, Math.max(a.x - bx1, b.x - ax1));
  const dy = Math.max(0, Math.max(a.y - by1, b.y - ay1));
  return Math.max(dx, dy);
}

function isTileNearAnyCoord(t: Tile, coords: readonly Coord[], maxDist: number): boolean {
  for (let i = 0; i < coords.length; i++) {
    if (tileBoxDistToCoord(t, coords[i]) <= maxDist) return true;
  }
  return false;
}

function isTileNearAnyTile(t: Tile, others: readonly Tile[], maxDist: number): boolean {
  for (let i = 0; i < others.length; i++) {
    if (others[i] !== t && tileBoxDistToTile(t, others[i]) <= maxDist) return true;
  }
  return false;
}

function transitLineStopCoords(line: TransitLine): Coord[] {
  const out: Coord[] = [line.from, line.to];
  if (line.stops) {
    for (let i = 0; i < line.stops.length; i++) out.push(line.stops[i]);
  }
  return out;
}

function sightseeingCategoryFor(st: StructureType): SightseeingCategory | null {
  switch (st) {
    case 'museum':
    case 'art_museum':
    case 'natural_history_museum':
    case 'gallery_loft':
      return 'museums';
    case 'opera_house':
    case 'stadium':
    case 'arena':
    case 'amphitheater':
      return 'performing_sports';
    case 'zoo':
    case 'botanical_dome':
    case 'botanical_conservatory':
    case 'ski_resort':
    case 'thermal_spa':
      return 'nature_dome';
    case 'cathedral':
    case 'observation_tower':
    case 'hilltop_observatory':
    case 'convention_center':
    case 'aquatics_center':
    case 'cinema':
    case 'lighthouse':
    case 'wonder':
      return 'monuments_wonders';
    default:
      return isMegaWonder(st) ? 'monuments_wonders' : null;
  }
}

function sightseeingWeightFor(st: StructureType): number {
  switch (st) {
    case 'museum':
      return 2.0;
    case 'gallery_loft':
      return 1.6;
    case 'art_museum':
    case 'natural_history_museum':
      return 2.4;
    case 'opera_house':
    case 'zoo':
      return 2.4;
    case 'stadium':
    case 'arena':
      return 2.2;
    case 'botanical_dome':
    case 'observation_tower':
      return 2.0;
    case 'ski_resort':
      return 2.6;
    case 'thermal_spa':
    case 'hilltop_observatory':
      return 2.1;
    case 'convention_center':
      return 2.8;
    case 'botanical_conservatory':
    case 'aquatics_center':
      return 1.8;
    case 'cinema':
      return 1.2;
    case 'cathedral':
      return 1.9;
    case 'amphitheater':
      return 1.4;
    case 'lighthouse':
      return 1.1;
    case 'wonder':
      return 3.0;
    default:
      return isMegaWonder(st) ? 2.8 : 0;
  }
}

function retailTourismBaseWeight(st: StructureType): number {
  switch (st) {
    case 'department_store':
    case 'emporium':
      return 1.6;
    case 'boutique_arcade':
    case 'cocktail_bar':
    case 'showroom':
      return 1.3;
    case 'craft_market':
    case 'bistro':
    case 'taproom':
    case 'tavern':
      return 1.15;
    case 'market':
    case 'grocer':
    default:
      return 1.0;
  }
}

function mergeTileTourismMetric(
  map: Map<number, TileTourismMetric>,
  tile: Tile,
  role: TileTourismMetric['role'],
  visitors: number,
  goldPerTick: number,
  tourBusServed: boolean,
  spendBoostPct: number
): void {
  const key = tile.y * MAP_SIZE + tile.x;
  const prev = map.get(key);
  if (!prev) {
    map.set(key, {
      visitors: Math.max(0, Math.round(visitors)),
      goldPerTick: Number(Math.max(0, goldPerTick).toFixed(2)),
      tourBusServed,
      spendBoostPct: Math.max(0, Math.round(spendBoostPct)),
      role,
    });
    return;
  }
  prev.visitors = Math.max(0, Math.round(prev.visitors + visitors));
  prev.goldPerTick = Number(Math.max(0, prev.goldPerTick + goldPerTick).toFixed(2));
  prev.tourBusServed = prev.tourBusServed || tourBusServed;
  prev.spendBoostPct = Math.max(prev.spendBoostPct, Math.round(spendBoostPct));
}

export function evaluateCivTourism(
  ctx: WorldContext,
  civ: Civilization,
  params: EvaluateCivTourismParams
): TourismReport {
  const { ownedTiles, borderConnections, transitLines, ferryLinesCount, avgCrime } = params;
  // [feat-aviation] airport tier + runway noise summary, rebuilt once per civ per city-systems pass
  refreshCivAviation(ctx.tiles, civ, ownedTiles);
  refreshCivSeaport(civ, ctx.tiles, ownedTiles);
  // [/feat-aviation]
  const tourism = ensureCivTourism(civ);
  const arch = recomputeCurationState(ctx, civ, ownedTiles);
  const seasonMods = getSeasonalTourismModifiers(ctx.season);
  const seasonWave = getSeasonalTourismWave(ctx.season);
  const macroMult = ctx.macroCycle?.tourismGoldMult ?? 1.0;
  let beachBoardwalkSites = 0;
  let beachBoardwalkStrength = 0;
  let skiResortCount = 0;
  let historicCapAppealBonus = 0;

  const districtById = new Map<number, CityDistrict>();
  for (let i = 0; i < ctx.districts.length; i++) {
    const d = ctx.districts[i];
    if (d.civId === civ.id) districtById.set(d.id, d);
  }

  let landmarkAppeal = 0;
  let parkAppeal = 0;
  let coastalAppealRaw = 0;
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
  let regionalAirportPoweredCount = 0;
  let regionalAirportUnpoweredCount = 0;
  let intlAirportPoweredCount = 0;
  let intlAirportUnpoweredCount = 0;
  let cruisePoweredCount = 0;
  let cruiseUnpoweredCount = 0;
  let cruisePierPoweredCount = 0;
  let cruisePierUnpoweredCount = 0;
  let airportTilePresent = false;
  let cruiseTilePresent = false;
  let leisureVenuePower = 0;
  let tavernCount = 0;
  let leisureTavernCount = 0;
  let operaCount = 0;
  let stadiumCount = 0;
  let arenaCount = 0;
  let structureUpkeepSum = 0;
  const nightlifeSites: NightlifeSite[] = [];
  const nightlifeTiles: Tile[] = [];
  let quarterVenueBonus = 0;
  let eventSurgeCongestionTiles = 0;

  const sightseeingCategories = new Set<SightseeingCategory>();
  const sightseeingEntries: Array<{ tile: Tile; weight: number }> = [];
  const themeParkEntries: Array<{ tile: Tile; weight: number; isWaterOrBeach: boolean }> = [];
  const gatewayEntries: Array<{
    tile: Tile;
    channel: 'ferry' | 'cruise' | 'grandCentral' | 'airdock' | 'airport';
    weight: number;
  }> = [];
  const lodgingEntries: Array<{ tile: Tile; capacity: number; primaryLodging: boolean }> = [];
  const tourHubTiles: Tile[] = [];
  const retailTiles: Tile[] = [];
  const tourBusStopCoords: Coord[] = [];
  const aerialStationTiles: Tile[] = [];
  const bizOrHotelTiles: Tile[] = [];

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.ownerCivId !== civ.id) continue;
    if (t.buildProgress >= 80 && isMultiTilePrimary(t)) {
      if (t.structure === 'gondola_station' || t.structure === 'funicular_station') {
        aerialStationTiles.push(t);
      } else if (t.structure === 'business_park' || t.structure === 'grand_hotel') {
        bizOrHotelTiles.push(t);
      }
    }
    if ((t.eventSurgeLoad ?? 0) >= 10 && isDriveableRoadTile(t)) {
      eventSurgeCongestionTiles++;
    }
    if (t.hasTourBusStop || t.manualStopKind === 'tour_bus') {
      tourBusStopCoords.push({ x: t.x, y: t.y });
    }
    if (t.structure === 'regional_airport' || t.structure === 'international_airport') {
      airportTilePresent = true;
    } else if (t.structure === 'cruise_terminal') {
      cruiseTilePresent = true;
    }
    if (t.buildProgress < 80) continue;
    if (isHighwayTile(t) && t.roadConnected) {
      internalHighwayTiles++;
    }
    if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;

    structureUpkeepSum += getTourismInfrastructureUpkeep(t.structure);

    if (isViaductStation(t)) {
      trainStationCount++;
      gatewayEntries.push({ tile: t, channel: 'grandCentral', weight: 10 });
    }
    if (isNightlifeVenue(t.structure)) {
      landmarkAppeal += NIGHTLIFE_VENUE_DEFS[t.structure].appeal;
      // Dark venues (no power) draw no crowd and earn nothing.
      if (t.powered) {
        nightlifeSites.push({ x: t.x, y: t.y, structure: t.structure });
        nightlifeTiles.push(t);
        if (t.structure === 'neon_casino') {
          lodgingEntries.push({ tile: t, capacity: 40, primaryLodging: false });
        }
      }
    }

    const ssCat = sightseeingCategoryFor(t.structure);
    if (ssCat) {
      sightseeingCategories.add(ssCat);
      const ssWt = sightseeingWeightFor(t.structure);
      if (ssWt > 0) sightseeingEntries.push({ tile: t, weight: ssWt });
    }

    if (t.powered && TOURISM_RETAIL_STRUCTURES.has(t.structure)) {
      retailTiles.push(t);
    }

    switch (t.structure) {
      case 'museum':
        landmarkAppeal += 18;
        break;
      case 'art_museum':
      case 'natural_history_museum':
        landmarkAppeal += 20;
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
        landmarkAppeal += 18;
        arenaCount++;
        break;
      case 'cathedral':
        landmarkAppeal += 16;
        break;
      case 'observation_tower':
        landmarkAppeal += 16;
        break;
      case 'botanical_dome':
        landmarkAppeal += 16;
        break;
      case 'botanical_conservatory':
        landmarkAppeal += 14;
        parkAppeal = Math.min(24, parkAppeal + 4);
        break;
      case 'ski_resort': {
        skiResortCount++;
        const alpineElevMult = t.elevation >= 2 ? 1.35 : 1.0;
        const alpineWinterMult = ctx.season === 'Winter' ? 2.0 : 1.0;
        landmarkAppeal += Math.round(18 * alpineElevMult * seasonWave.skiAlpineMult);
        lodgingEntries.push({
          tile: t,
          capacity: Math.round(32 * alpineElevMult * alpineWinterMult),
          primaryLodging: true,
        });
        break;
      }
      case 'thermal_spa':
        landmarkAppeal += Math.round(14 * (t.elevation >= 2 ? 1.25 : 1.0) * seasonWave.skiAlpineMult);
        break;
      case 'hilltop_observatory':
        landmarkAppeal += 12 + Math.max(0, t.elevation - 1) * 6;
        break;
      case 'convention_center':
        landmarkAppeal += 22;
        leisureVenuePower += 2.2;
        break;
      case 'vineyard':
        landmarkAppeal += 5;
        break;
      case 'cinema':
      case 'public_bathhouse':
        landmarkAppeal += 6;
        break;
      case 'aquatics_center':
        landmarkAppeal += 12;
        break;
      case 'lighthouse':
        landmarkAppeal += 8;
        coastalAppealRaw += 0.25;
        break;
      case 'amphitheater':
        landmarkAppeal += 10;
        break;
      case 'wonder':
        landmarkAppeal += 24;
        break;
      case 'grand_hotel':
        landmarkAppeal += 10;
        lodgingEntries.push({
          tile: t,
          capacity: 45 * Math.max(1, t.level ?? 1),
          primaryLodging: true,
        });
        break;
      case 'tour_bus_depot':
        tourHubTiles.push(t);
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
      case 'shore_boardwalk':
      case 'arcade_pier':
      case 'marina_berth':
      case 'yacht_club': {
        beachBoardwalkSites++;
        const baseW =
          t.structure === 'arcade_pier' ? 1.35 : t.structure === 'yacht_club' ? 1.15 : t.structure === 'marina_berth' ? 0.9 : 0.6;
        beachBoardwalkStrength += baseW;
        landmarkAppeal += Math.round(baseW * 8 * seasonWave.beachBoardwalkMult);
        if (t.structure === 'arcade_pier' || t.structure === 'yacht_club') {
          sightseeingEntries.push({ tile: t, weight: baseW * seasonWave.beachBoardwalkMult });
        }
        coastalAppealRaw += baseW * 0.2;
        break;
      }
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
          beachBoardwalkSites++;
          beachBoardwalkStrength += coastal ? 1.0 : 0.6;
          landmarkAppeal += Math.round((coastal ? 12 : 8) * seasonWave.beachBoardwalkMult);
          parkAppeal = Math.min(20, parkAppeal + 4);
          if (coastal) coastalAppealRaw += 0.25;
        } else {
          parkAppeal = Math.min(18, parkAppeal + 3);
        }
        break;
      case 'ruins':
        if (t.ruinKind === 'archaeological_park') {
          parkAppeal = Math.min(28, parkAppeal + 8);
          landmarkAppeal += 4;
        }
        break;
      case 'ferry_terminal':
        if (!isFerryTerminalBlockaded(ctx.tiles, t)) {
          ferryTerminalCount++;
          coastalAppealRaw += 0.15;
          gatewayEntries.push({ tile: t, channel: 'ferry', weight: 12 });
        }
        break;
      case 'ferry_transit_hub':
        if (!isFerryTerminalBlockaded(ctx.tiles, t)) {
          ferryTerminalCount++;
          coastalAppealRaw += 0.25;
          gatewayEntries.push({ tile: t, channel: 'ferry', weight: 28 });
        }
        break;
      case 'water_taxi_stop':
        coastalAppealRaw += 0.12;
        landmarkAppeal += 2;
        gatewayEntries.push({ tile: t, channel: 'ferry', weight: 6 });
        break;
      case 'dock':
        if (!isFerryTerminalBlockaded(ctx.tiles, t)) {
          dockCount++;
          coastalAppealRaw += 0.1;
          if (civ.era < 3) {
            gatewayEntries.push({ tile: t, channel: 'ferry', weight: 8 });
          }
        }
        break;
      case 'poseidon_harbor':
        landmarkAppeal += 22;
        if (!isFerryTerminalBlockaded(ctx.tiles, t)) {
          poseidonHarborCount++;
          coastalAppealRaw += 0.5;
          gatewayEntries.push({ tile: t, channel: 'ferry', weight: 22 });
        }
        break;
      case 'cruise_terminal':
        if (!isCruiseTerminalBlockaded(ctx.tiles, t)) {
          if (t.powered) {
            cruisePoweredCount++;
            gatewayEntries.push({ tile: t, channel: 'cruise', weight: 44 });
          } else {
            cruiseUnpoweredCount++;
            gatewayEntries.push({ tile: t, channel: 'cruise', weight: 14 });
          }
        }
        break;
      case 'cruise_pier':
        cruiseTilePresent = true;
        coastalAppealRaw += 0.2;
        if (!isCruiseTerminalBlockaded(ctx.tiles, t)) {
          if (t.powered) {
            cruisePierPoweredCount++;
            gatewayEntries.push({ tile: t, channel: 'cruise', weight: 44 });
          } else {
            cruisePierUnpoweredCount++;
            gatewayEntries.push({ tile: t, channel: 'cruise', weight: 14 });
          }
        }
        break;
      case 'grand_central':
        grandCentralCount++;
        gatewayEntries.push({ tile: t, channel: 'grandCentral', weight: 28 });
        break;
      case 'grand_central_hall': {
        grandCentralCount++;
        const { w: gw } = getMultiTileSize(t);
        gatewayEntries.push({ tile: t, channel: 'grandCentral', weight: gw >= 4 ? 46 : 36 });
        break;
      }
      case 'transit_hub':
        grandCentralCount++;
        gatewayEntries.push({ tile: t, channel: 'grandCentral', weight: 26 });
        break;
      case 'gondola_station':
      case 'funicular_station':
        if (t.powered !== false) {
          sightseeingEntries.push({ tile: t, weight: t.elevation >= 3 ? 2.4 : 1.4 });
        }
        break;
      case 'train_station':
        trainStationCount++;
        gatewayEntries.push({ tile: t, channel: 'grandCentral', weight: 10 });
        break;
      case 'service_plaza':
        servicePlazaCount++;
        break;
      case 'airdock':
        if (t.powered) {
          airdockPoweredCount++;
          gatewayEntries.push({ tile: t, channel: 'airdock', weight: 32 });
        } else {
          airdockUnpoweredCount++;
          gatewayEntries.push({ tile: t, channel: 'airdock', weight: 18 });
        }
        break;
      case 'spaceport':
        if (t.powered) {
          spaceportPoweredCount++;
          gatewayEntries.push({ tile: t, channel: 'airdock', weight: 28 });
        } else {
          spaceportUnpoweredCount++;
          gatewayEntries.push({ tile: t, channel: 'airdock', weight: 14 });
        }
        break;
      case 'regional_airport':
        if (t.powered) {
          regionalAirportPoweredCount++;
          gatewayEntries.push({ tile: t, channel: 'airport', weight: 58 });
        } else {
          regionalAirportUnpoweredCount++;
          gatewayEntries.push({ tile: t, channel: 'airport', weight: 16 });
        }
        break;
      // [feat-aviation] modular airfields share the airport channel's visitors on the inspector (arrivals come from
      // civ.aviation, see aviationArrivalWeight)
      case 'airfield':
        // [review-fix] was 40 here against 18 in the sim; one constant now (aviation.ts AIRPORT_TOURISM_WEIGHT)
        if (t.powered) gatewayEntries.push({ tile: t, channel: 'airport', weight: AIRPORT_TOURISM_WEIGHT[1] });
        break;
      // [/feat-aviation]
      case 'international_airport':
        if (t.powered) {
          intlAirportPoweredCount++;
          gatewayEntries.push({ tile: t, channel: 'airport', weight: 135 });
        } else {
          intlAirportUnpoweredCount++;
          gatewayEntries.push({ tile: t, channel: 'airport', weight: 32 });
        }
        break;
      case 'campsite':
      case 'naturist_camp': {
        const scenic =
          t.terrain === 'forest' ||
          t.terrain === 'sand' ||
          [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
            const nt = ctx.tiles[t.y + dy]?.[t.x + dx];
            return Boolean(nt && (nt.elevation === 0 || nt.terrain === 'forest'));
          });
        landmarkAppeal += scenic ? 9 : 6;
        parkAppeal = Math.min(24, parkAppeal + 4);
        lodgingEntries.push({ tile: t, capacity: 14, primaryLodging: true });
        themeParkEntries.push({ tile: t, weight: 1.0, isWaterOrBeach: false });
        break;
      }
      case 'beach_resort': {
        const coastal =
          t.terrain === 'sand' ||
          [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
            const nt = ctx.tiles[t.y + dy]?.[t.x + dx];
            return Boolean(nt && (nt.elevation === 0 || nt.terrain === 'sand'));
          });
        beachBoardwalkSites++;
        beachBoardwalkStrength += coastal ? 1.8 : 1.0;
        landmarkAppeal += Math.round((coastal ? 26 : 16) * seasonWave.beachBoardwalkMult);
        parkAppeal = Math.min(26, parkAppeal + 5);
        leisureVenuePower += (coastal ? 2.4 : 1.5) * seasonWave.beachBoardwalkMult;
        coastalAppealRaw += coastal ? 0.5 : 0.3;
        lodgingEntries.push({ tile: t, capacity: 35, primaryLodging: true });
        themeParkEntries.push({ tile: t, weight: coastal ? 2.6 : 1.9, isWaterOrBeach: true });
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
        const baseTp =
          t.structure === 'theme_park_gate' || t.structure === 'roller_coaster'
            ? 18
            : t.structure === 'theme_plaza'
              ? 10
              : 16;
        landmarkAppeal += Math.round(baseTp * tpMult);
        parkAppeal = Math.min(28, parkAppeal + 4);
        if (
          t.structure === 'ferris_wheel' ||
          t.structure === 'roller_coaster' ||
          t.structure === 'theme_plaza'
        ) {
          quarterVenueBonus += 1.4 * tpMult;
        }
        if (t.structure === 'water_park') coastalAppealRaw += 0.3;
        const tpWt =
          t.structure === 'roller_coaster'
            ? 2.6
            : t.structure === 'water_park'
              ? 2.4
              : t.structure === 'theme_plaza'
                ? 1.4
                : 2.0;
        themeParkEntries.push({
          tile: t,
          weight: tpWt,
          isWaterOrBeach: t.structure === 'water_park',
        });
        break;
      }
      case 'taproom':
      case 'cocktail_bar':
        tavernCount++;
        quarterVenueBonus += t.structure === 'cocktail_bar' ? 1.8 : 1.5;
        break;
      case 'tavern':
        tavernCount++;
        lodgingEntries.push({ tile: t, capacity: 6, primaryLodging: false });
        break;
      default:
        if (isMegaWonder(t.structure)) landmarkAppeal += 22;
        break;
    }

    const district = t.districtId != null ? districtById.get(t.districtId) : undefined;
    // [feat-district-identity] Night Market income and Historic Waterfront ferry / cruise pull
    if (district !== undefined) quarterVenueBonus += applyIdentityTourism(district, t, civ.era, gatewayEntries);
    // [/feat-district-identity]
    if (district?.specialization === 'nightlife_quarter' && isNightlifeVenue(t.structure)) {
      quarterVenueBonus += NIGHTLIFE_VENUE_DEFS[t.structure].nightlifeGold * 0.15;
    }
    if (
      district?.policies.nightlifeZone &&
      t.powered &&
      (isNightlifeVenue(t.structure) ||
        t.structure === 'tavern' ||
        t.structure === 'cocktail_bar' ||
        t.structure === 'taproom')
    ) {
      const baseVenueGold = isNightlifeVenue(t.structure)
        ? NIGHTLIFE_VENUE_DEFS[t.structure].nightlifeGold
        : t.structure === 'cocktail_bar'
          ? 2.2
          : 1.6;
      quarterVenueBonus += baseVenueGold * 0.25;
    }
    if (district?.policies.historicHeightCap && (t.historic || isCuratableMuseumOrCathedral(t.structure))) {
      historicCapAppealBonus += 2;
    }
    if (
      district?.specialization === 'tourism_leisure' ||
      district?.specialization === 'nightlife_quarter'
    ) {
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
        case 'grand_hotel':
          leisureVenuePower += 1.5 * yieldWt;
          break;
        case 'park':
        case 'campsite':
        case 'naturist_camp':
        case 'beach_resort':
        case 'zoo':
        case 'theme_park_gate':
        case 'roller_coaster':
        case 'ferris_wheel':
        case 'water_park':
        case 'theme_plaza':
          leisureVenuePower += (t.structure === 'park' || t.structure === 'campsite' || t.structure === 'naturist_camp' ? 0.75 : 1.8) * yieldWt;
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
          leisureVenuePower += 1.6 * yieldWt;
          break;
        case 'art_museum':
        case 'natural_history_museum':
          leisureVenuePower += 1.8 * yieldWt;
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

  // Sightseeing category diversity multiplier: 1 + min(0.32, (categories - 1) * 0.08)
  const sightseeingDiversityMult =
    sightseeingCategories.size > 1
      ? Number((1 + Math.min(0.32, (sightseeingCategories.size - 1) * 0.08)).toFixed(2))
      : 1.0;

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
    Math.round(
      (landmarkAppeal + parkAppeal + curationAppeal + (civ.campusSynergy?.tourismBonus ?? 0)) *
        heritageBoostMult
    )
  );
  const spectacleFx = getActiveSpectacleEffects(ctx, civ);
  const spectacleTourismMult = 1 + spectacleFx.tourismBoostPct / 100;
  const appealMult = (0.6 + Math.min(2.4, culturalAppealScore / 45)) * spectacleTourismMult;

  // Tour Bus & Municipal Transit Reach Multiplier (transitReachMult ∈ [0.75, 1.50])
  const civTourBusLines = transitLines.filter(
    (l) => l.civId === civ.id && l.mode === 'tour_bus'
  );
  const activeTourBusLines = civTourBusLines.length;
  for (let i = 0; i < civTourBusLines.length; i++) {
    const coords = transitLineStopCoords(civTourBusLines[i]);
    for (let j = 0; j < coords.length; j++) {
      tourBusStopCoords.push(coords[j]);
    }
  }

  const civRegularTransitLines = transitLines.filter(
    (l) =>
      l.civId === civ.id &&
      (l.mode === 'bus' ||
        l.mode === 'tram' ||
        l.mode === 'metro' ||
        l.mode === 'rail' ||
        l.mode === 'el_rail')
  );
  const regularTransitCoords: Coord[] = [];
  for (let i = 0; i < civRegularTransitLines.length; i++) {
    const coords = transitLineStopCoords(civRegularTransitLines[i]);
    for (let j = 0; j < coords.length; j++) regularTransitCoords.push(coords[j]);
  }

  const allAttractionTiles: Tile[] = [];
  const seenAttrKeys = new Set<number>();
  const addUniqueAttr = (t: Tile): void => {
    const k = t.y * MAP_SIZE + t.x;
    if (!seenAttrKeys.has(k)) {
      seenAttrKeys.add(k);
      allAttractionTiles.push(t);
    }
  };
  for (const e of sightseeingEntries) addUniqueAttr(e.tile);
  for (const e of themeParkEntries) addUniqueAttr(e.tile);
  for (const t of nightlifeTiles) addUniqueAttr(t);
  for (const e of lodgingEntries) {
    if (e.primaryLodging) addUniqueAttr(e.tile);
  }

  let gatewaysWithRegularTransit = 0;
  let connectedRoadGateways = 0;
  for (let i = 0; i < gatewayEntries.length; i++) {
    const g = gatewayEntries[i];
    if (g.tile.roadConnected || g.channel === 'ferry' || g.channel === 'cruise') {
      connectedRoadGateways++;
    }
    if (regularTransitCoords.length > 0 && isTileNearAnyCoord(g.tile, regularTransitCoords, 6)) {
      gatewaysWithRegularTransit++;
    }
  }
  let attractionsWithRegularTransit = 0;
  let attractionsWithTourBus = 0;
  for (let i = 0; i < allAttractionTiles.length; i++) {
    const at = allAttractionTiles[i];
    if (regularTransitCoords.length > 0 && isTileNearAnyCoord(at, regularTransitCoords, 6)) {
      attractionsWithRegularTransit++;
    }
    if (tourBusStopCoords.length > 0 && isTileNearAnyCoord(at, tourBusStopCoords, 6)) {
      attractionsWithTourBus++;
    }
  }

  let tourBusLinksGatewayToAttraction = false;
  for (let i = 0; i < civTourBusLines.length; i++) {
    const coords = transitLineStopCoords(civTourBusLines[i]);
    const hitsGatewayOrHub =
      gatewayEntries.some((g) => isTileNearAnyCoord(g.tile, coords, 6)) ||
      tourHubTiles.some((h) => isTileNearAnyCoord(h, coords, 6)) ||
      lodgingEntries.some((l) => l.primaryLodging && isTileNearAnyCoord(l.tile, coords, 6));
    const hitsAttraction =
      allAttractionTiles.some((a) => isTileNearAnyCoord(a, coords, 6)) ||
      retailTiles.some((r) => isTileNearAnyCoord(r, coords, 6));
    if (hitsGatewayOrHub && hitsAttraction) {
      tourBusLinksGatewayToAttraction = true;
      break;
    }
  }

  let transitReachMult = 1.0;
  if (
    gatewayEntries.length > 0 ||
    activeTourBusLines > 0 ||
    civRegularTransitLines.length > 0 ||
    tourBusStopCoords.length > 0
  ) {
    const roadDisconnectedPenalty =
      gatewayEntries.length > 0 && connectedRoadGateways < gatewayEntries.length
        ? 0.14 * (1 - connectedRoadGateways / gatewayEntries.length)
        : 0;
    let reach = 0.92 - roadDisconnectedPenalty;
    if (civRegularTransitLines.length > 0) {
      reach += 0.08;
      if (gatewaysWithRegularTransit > 0) reach += 0.04;
      if (attractionsWithRegularTransit > 0) reach += 0.04;
    }
    if (activeTourBusLines > 0) {
      reach += 0.14 + Math.min(0.1, (activeTourBusLines - 1) * 0.05);
      if (tourBusLinksGatewayToAttraction) reach += 0.08;
      if (allAttractionTiles.length > 0) {
        reach += 0.06 * (attractionsWithTourBus / allAttractionTiles.length);
      } else if (tourBusStopCoords.length >= 2) {
        reach += 0.04;
      }
      if (tourHubTiles.length > 0) reach += 0.04;
    } else if (tourBusStopCoords.length > 0) {
      reach += 0.03;
    }
    transitReachMult = Number(clamp(reach, 0.75, 1.5).toFixed(2));
  }

  // 6 Gateway Arrivals (Ferry, Cruise, Grand Central/Rail, Highway, Airdock/Spaceport, Regional/Intl Airport)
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
        ? Math.round(
            (ferryTerminalCount * 8 + earlyDockCount * 6 + poseidonHarborCount * 18) *
              appealMult *
              transitReachMult
          )
        : Math.round(
            (activeFerryLines.length * 26 +
              crossCivFerries * 14 +
              ferryTerminalCount * 12 +
              earlyDockCount * 8 +
              poseidonHarborCount * 22 +
              (hasSeaBorder ? 10 : 0)) *
              appealMult *
              transitReachMult
          );

  const activeCruiseShips =
    typeof params.activeCruiseShips === 'number' && Number.isFinite(params.activeCruiseShips)
      ? Math.max(0, Math.floor(params.activeCruiseShips))
      : ctx.units.filter((u) => u.role === 'cruise_ship' && u.civId === civ.id && u.hp > 0).length;
  const coastalAppeal = clamp(coastalAppealRaw, 0, 1.0);
  const modularCruiseWeight = civ.seaport?.cruiseArrivalWeight ?? 0;
  const standaloneCruiseWeight =
    modularCruiseWeight > 0 ? modularCruiseWeight : cruisePierPoweredCount * 36 + cruisePierUnpoweredCount * 12;
  const cruiseTotal = cruisePoweredCount + cruiseUnpoweredCount + cruisePierPoweredCount + cruisePierUnpoweredCount;
  const cruiseArrivals =
    cruiseTotal === 0 && standaloneCruiseWeight === 0
      ? 0
      : Math.round(
          (cruisePoweredCount * (44 + (hasSeaBorder ? 34 : 0) + 18 * coastalAppeal) +
            standaloneCruiseWeight +
            (cruiseTotal > 0 ? 28 * activeCruiseShips : 0) +
            cruiseUnpoweredCount * 14) *
            appealMult *
            seasonMods.cruiseMult *
            transitReachMult
        );

  const railLines = transitLines.filter(
    (l) => l.civId === civ.id && (l.mode === 'rail' || l.mode === 'el_rail' || l.mode === 'metro' || l.mode === 'hsr')
  );
  const railBorders = borderConnections.filter((c) => c.civId === civ.id && c.kind === 'rail').length;
  const hsrBorders = borderConnections.filter((c) => c.civId === civ.id && c.kind === 'hsr').length;
  const grandCentralArrivals =
    grandCentralCount === 0 && trainStationCount === 0 && hsrBorders === 0
      ? 0
      : Math.round(
          (grandCentralCount * 28 +
            trainStationCount * 10 +
            railLines.length * 18 +
            railBorders * 24 +
            hsrBorders * 44) *
            appealMult *
            transitReachMult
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
            appealMult *
            transitReachMult
        );

  const airdockTotal =
    airdockPoweredCount + airdockUnpoweredCount + spaceportPoweredCount + spaceportUnpoweredCount;
  const airportTotal =
    regionalAirportPoweredCount +
    regionalAirportUnpoweredCount +
    intlAirportPoweredCount +
    intlAirportUnpoweredCount;
  const activeAirports =
    regionalAirportPoweredCount +
    intlAirportPoweredCount +
    aviationModularAirportCount(civ); // [feat-aviation] modular airfield complexes
  const airRoutes = ctx.tradeRoutes.filter(
    (r) => r.active && r.mode === 'air' && (r.fromCivId === civ.id || r.toCivId === civ.id)
  );
  const externalAirRoutes = airRoutes.filter((r) => r.fromCivId !== r.toCivId).length;
  const domesticAirRoutes = airRoutes.length - externalAirRoutes;
  // Prevent double-counting air trade routes when both airdock and modern airports exist
  const airRoutesToAirport = airportTotal > 0 || aviationArrivalWeight(civ) > 0; // [feat-aviation] modular airports too
  const airdockArrivals =
    airdockTotal === 0
      ? 0
      : Math.round(
          (airdockPoweredCount * 32 +
            airdockUnpoweredCount * 18 +
            spaceportPoweredCount * 28 +
            spaceportUnpoweredCount * 14 +
            (airRoutesToAirport ? 0 : domesticAirRoutes * 24 + externalAirRoutes * 29)) *
            appealMult *
            transitReachMult
        );

  const regionalAirportRaw = regionalAirportPoweredCount * 58 + regionalAirportUnpoweredCount * 16;
  const intlAirportRaw = intlAirportPoweredCount * 135 + intlAirportUnpoweredCount * 32;
  // [feat-aviation] modular airport complexes add arrival weight by tier (18 / 58 / 135)
  const modularAirportRaw = aviationArrivalWeight(civ);
  // [/feat-aviation]
  const aviationFuelMult = civ.aviation?.fuelBoosted ? 1.15 : 1.0;
  const airportArrivals =
    airportTotal === 0 && modularAirportRaw === 0
      ? 0
      : Math.round(
          (regionalAirportRaw +
            intlAirportRaw +
            modularAirportRaw +
            domesticAirRoutes * 24 +
            externalAirRoutes * 32) *
            appealMult *
            transitReachMult *
            aviationFuelMult
        );

  // [feat-living-waterfronts] nature reserve complexes draw nature tourists (sim/natureReserve.ts). They carry their
  // own spend weight and overnight share below, and their own `nature` gateway entry, so they add to the economy
  // instead of watering down the average spend of the gateways above.
  const natureReserveArrivals = Math.round(
    (civ.natureReserve?.arrivalWeight ?? 0) * appealMult * transitReachMult * seasonWave.natureReserveMult
  );

  const visitorsTotal =
    ferryArrivals +
    cruiseArrivals +
    grandCentralArrivals +
    highwayArrivals +
    airdockArrivals +
    airportArrivals +
    natureReserveArrivals;

  // Weighted Spend Quality (spendQualityMult ∈ [1.0, 1.55])
  // [review-fix] modular tier-3 airports are international too (they were rated regional: 1.25 instead of 1.55)
  const modularIntlRaw = Math.min(modularAirportRaw, aviationIntlArrivalWeight(civ));
  const intlAirportShare =
    regionalAirportRaw + intlAirportRaw + modularAirportRaw > 0
      ? (intlAirportRaw + modularIntlRaw) / (regionalAirportRaw + intlAirportRaw + modularAirportRaw)
      : 0;
  const intlAirportArrivals = Math.round(airportArrivals * intlAirportShare);
  const regionalAirportArrivals = Math.max(0, airportArrivals - intlAirportArrivals);
  const spendQualityMult =
    visitorsTotal > 0
      ? Number(
          clamp(
            (intlAirportArrivals * 1.55 +
              cruiseArrivals * 1.4 +
              airdockArrivals * 1.3 +
              regionalAirportArrivals * 1.25 +
              grandCentralArrivals * 1.15 +
              ferryArrivals * 1.1 +
              // [review-fix] nature tourists spend like ferry visitors (guided tours, lodge stays); left out, they
              // only diluted the average and cut lodging/nightlife gold when a reserve opened
              natureReserveArrivals * NATURE_SPEND_WEIGHT +
              highwayArrivals * 1.0) /
              visitorsTotal,
            1.0,
            1.55
          ).toFixed(2)
        )
      : 1.0;

  // Lodging Capacity & Overnight Stays
  let lodgingCapacity = 0;
  for (let i = 0; i < lodgingEntries.length; i++) {
    lodgingCapacity += lodgingEntries[i].capacity;
  }
  const coastalOvernightDelta =
    beachBoardwalkSites > 0
      ? Math.round(beachBoardwalkStrength * (seasonWave.beachBoardwalkMult - 1) * 18)
      : 0;
  const alpineOvernightDelta =
    skiResortCount > 0 ? Math.round(skiResortCount * 28 * (seasonWave.skiAlpineMult - 1)) : 0;
  const natureOvernightDelta =
    natureReserveArrivals > 0
      ? Math.round(natureReserveArrivals * 0.12 * Math.max(0, seasonWave.natureReserveMult - 1))
      : 0;
  const seasonalOvernightDelta = coastalOvernightDelta + alpineOvernightDelta + natureOvernightDelta;
  const targetOvernight = Math.max(
    0,
    Math.round(
      airportArrivals * 0.72 +
        airdockArrivals * 0.55 +
        grandCentralArrivals * 0.45 +
        highwayArrivals * 0.25 +
        cruiseArrivals * 0.18 +
        ferryArrivals * 0.15 +
        natureReserveArrivals * NATURE_OVERNIGHT_SHARE
    ) + seasonalOvernightDelta
  );
  const overnightVisitors = Math.min(targetOvernight, lodgingCapacity);
  const dayTripVisitors = Math.max(0, visitorsTotal - overnightVisitors);
  const hotelOccupancyPct =
    lodgingCapacity > 0 ? Math.min(100, Math.round((overnightVisitors / lodgingCapacity) * 100)) : 0;
  const lodgingGold = Number(
    (overnightVisitors * 0.085 * spendQualityMult * heritageBoostMult * macroMult).toFixed(2)
  );

  // Sightseeing Spending Loop
  let sightseeingEffectivePower = 0;
  const sightseeingScored: Array<{ tile: Tile; score: number; tourBusServed: boolean }> = [];
  for (let i = 0; i < sightseeingEntries.length; i++) {
    const e = sightseeingEntries[i];
    const tourBusServed =
      tourBusStopCoords.length > 0 && isTileNearAnyCoord(e.tile, tourBusStopCoords, 6);
    let synergyMult = 1.0;
    if (e.tile.structure === 'ski_resort') {
      if (e.tile.elevation >= 2) synergyMult *= 1.35;
      synergyMult *= seasonWave.skiAlpineMult;
      if (aerialStationTiles.length > 0 && isTileNearAnyTile(e.tile, aerialStationTiles, 6)) {
        synergyMult *= 1.45;
      }
    } else if (e.tile.structure === 'thermal_spa') {
      if (e.tile.elevation >= 2) synergyMult *= 1.25;
      synergyMult *= seasonWave.skiAlpineMult;
    } else if (e.tile.structure === 'hilltop_observatory') {
      synergyMult *= 1 + Math.max(0, e.tile.elevation - 1) * 0.3;
    } else if (e.tile.structure === 'convention_center') {
      if (bizOrHotelTiles.length > 0 && isTileNearAnyTile(e.tile, bizOrHotelTiles, 8)) {
        synergyMult *= 1.3;
      }
    }
    const score = e.weight * synergyMult * (tourBusServed ? 1.25 : 1.0);
    sightseeingEffectivePower += score;
    sightseeingScored.push({ tile: e.tile, score, tourBusServed });
  }
  const sightseeingShare =
    sightseeingEntries.length > 0
      ? clamp(
          0.18 + Math.min(0.45, sightseeingEffectivePower * 0.045) * sightseeingDiversityMult,
          0,
          0.72
        )
      : 0;
  const sightseeingVisitors = Math.round(visitorsTotal * sightseeingShare);
  const curationTourismGold = Number((arch.totalTourismBonus * 0.22).toFixed(2));
  const visitorSightseeingGold =
    visitorsTotal > 0 && sightseeingEffectivePower > 0
      ? sightseeingVisitors *
        0.048 *
        Math.min(2.2, 0.75 + sightseeingEffectivePower * 0.14) *
        sightseeingDiversityMult *
        spendQualityMult *
        seasonMods.cultureMult *
        heritageBoostMult *
        macroMult
      : 0;
  let aerialScenicGold = 0;
  for (const al of ctx.aerialLines ?? []) {
    if (al.ownerCivId !== civ.id || al.windHold || (al.dailyTourists ?? 0) <= 0) continue;
    const tA = ctx.tiles[al.from.y]?.[al.from.x];
    const tB = ctx.tiles[al.to.y]?.[al.to.x];
    if (!tA || !tB || tA.buildProgress < 80 || tB.buildProgress < 80 || tA.powered === false || tB.powered === false) continue;
    const goldPerTourist = 0.18;
    aerialScenicGold += Number(
      (((al.dailyTourists ?? 0) * goldPerTourist) + ((al.destinationScore ?? 0) >= 20 ? 1.2 : 0)).toFixed(2)
    );
  }
  const sightseeingGold = Number((visitorSightseeingGold + curationTourismGold + aerialScenicGold).toFixed(2));

  // Theme Park & Resort Spending Loop
  const tpAttendanceMult = civ.themeParkSynergy?.attendanceMult ?? 1.0;
  let themeParkEffectivePower = 0;
  let themeParkSeasonWeighted = 0;
  const themeParkScored: Array<{ tile: Tile; score: number; tourBusServed: boolean }> = [];
  for (let i = 0; i < themeParkEntries.length; i++) {
    const e = themeParkEntries[i];
    const tourBusServed =
      tourBusStopCoords.length > 0 && isTileNearAnyCoord(e.tile, tourBusStopCoords, 6);
    const tileSeasonMult = e.isWaterOrBeach
      ? seasonMods.beachAndWaterParkMult
      : seasonMods.beachAndWaterParkMult * 0.65 + seasonMods.parksMult * 0.35;
    const score = e.weight * (tourBusServed ? 1.25 : 1.0);
    themeParkEffectivePower += score;
    themeParkSeasonWeighted += score * tileSeasonMult;
    themeParkScored.push({ tile: e.tile, score, tourBusServed });
  }
  const themeParkSeasonMult =
    themeParkEffectivePower > 0
      ? themeParkSeasonWeighted / themeParkEffectivePower
      : seasonMods.beachAndWaterParkMult;
  const themeParkShare =
    themeParkEntries.length > 0
      ? clamp(0.14 + Math.min(0.42, themeParkEffectivePower * 0.055) * tpAttendanceMult, 0, 0.65)
      : 0;
  const themeParkVisitors = Math.round(visitorsTotal * themeParkShare);
  const themeParkSynergyGold = civ.themeParkSynergy?.tourismGoldBonus ?? 0;
  const themeParkVisitorGold =
    visitorsTotal > 0 && themeParkEffectivePower > 0
      ? themeParkVisitors * 0.052 * spendQualityMult * themeParkSeasonMult * macroMult
      : 0;
  const themeParkGold = Number((themeParkSynergyGold + themeParkVisitorGold).toFixed(2));

  // tourism_leisure District Spending & Nightlife Spending Loop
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
  const hasNightlife24h = Boolean(civ.ordinances?.nightlife_24h);
  const hasNightOwl = transitLines.some(
    (l) =>
      l.civId === civ.id &&
      l.schedule === 'night_owl' &&
      l.mode !== 'freight_rail' &&
      (l.mode !== 'ferry' || isFerryLineOperational(ctx.tiles, l, ctx.civs))
  );
  const hasCasinoStrip = dealsEff.activeIds.includes('grand_casino_strip');

  const neon = neonDistrictSummary(nightlifeSites);
  const hasNightlifeVenues =
    neon.venues > 0 || tavernCount > 0 || operaCount > 0 || stadiumCount > 0 || arenaCount > 0;
  let nightlifeServedCount = 0;
  for (let i = 0; i < nightlifeTiles.length; i++) {
    if (tourBusStopCoords.length > 0 && isTileNearAnyCoord(nightlifeTiles[i], tourBusStopCoords, 6)) {
      nightlifeServedCount++;
    }
  }
  const tourBusNightlifeMult =
    nightlifeTiles.length > 0 && nightlifeServedCount > 0
      ? 1 + 0.15 * (nightlifeServedCount / nightlifeTiles.length)
      : 1.0;

  let rawNightlife =
    neon.rawGold +
    quarterVenueBonus +
    tavernCount * 1.6 +
    leisureTavernCount * 0.8 +
    operaCount * 3.2 +
    stadiumCount * 3.5 +
    arenaCount * 2.8 +
    (hasNightMarkets ? 3.5 : 0) +
    (hasNightlife24h ? 2.5 : 0) +
    (hasNightOwl ? 2.5 : 0) +
    (hasCasinoStrip ? 5.5 : 0);

  if (rawNightlife > 0) {
    rawNightlife += visitorsTotal * 0.035;
  }
  const nightlifeSeasonMult = hasNightlifeVenues ? seasonMods.nightlifeMult : 1.0;
  if (hasNightlifeVenues && overnightVisitors > 0) {
    rawNightlife += overnightVisitors * 0.045 * spendQualityMult * nightlifeSeasonMult;
  }
  const ordMult =
    (hasNightMarkets ? 1.3 : 1.0) *
    (hasNightlife24h ? 1.18 : 1.0) *
    (hasNightOwl ? 1.2 : 1.0) *
    (hasCasinoStrip ? 1.25 : 1.0);
  const timeFactor = nightMods.isNight
    ? Math.max(0.65, nightMods.nightFactor)
    : hasNightlife24h
      ? Math.max(0.35, nightMods.nightFactor * 0.65)
      : nightMods.nightFactor * 0.5;
  const nightlifeGold = Number(
    (
      rawNightlife *
      ordMult *
      timeFactor *
      crimeNightlifeDamping *
      tourBusNightlifeMult
    ).toFixed(2)
  );
  const nightlifeVisitors =
    hasNightlifeVenues && visitorsTotal > 0
      ? Math.round(
          visitorsTotal *
            clamp(
              0.12 +
                Math.min(0.28, (neon.venues + tavernCount) * 0.04) +
                (overnightVisitors / Math.max(1, visitorsTotal)) * 0.28,
              0,
              0.65
            ) *
            (nightMods.isNight ? 1.0 : 0.35 + nightMods.nightFactor * 0.65)
        )
      : 0;

  // Retail & Dining Tourist Spending Loop (connected to businessEcosystem tileBonuses!)
  const retailScored: Array<{
    tile: Tile;
    score: number;
    tourBusServed: boolean;
    nearAttraction: boolean;
    ecoMult: number;
  }> = [];
  let totalRetailScore = 0;
  for (let i = 0; i < retailTiles.length; i++) {
    const rt = retailTiles[i];
    const baseWt = retailTourismBaseWeight(rt.structure);
    const nearAttraction =
      allAttractionTiles.length > 0 && isTileNearAnyTile(rt, allAttractionTiles, 8);
    const tourBusServed =
      tourBusStopCoords.length > 0 && isTileNearAnyCoord(rt, tourBusStopCoords, 6);
    const dist = rt.districtId != null ? districtById.get(rt.districtId) : undefined;
    const inLeisureDist =
      dist?.specialization === 'tourism_leisure' || dist?.specialization === 'nightlife_quarter';
    const ecoMult = params.tileBonuses?.get(rt)?.outputMult ?? 1.0;
    const score =
      baseWt *
      (nearAttraction ? 1.35 : 1.0) *
      (tourBusServed ? 1.25 : 1.0) *
      (inLeisureDist ? 1.22 : 1.0) *
      ecoMult;
    totalRetailScore += score;
    retailScored.push({ tile: rt, score, tourBusServed, nearAttraction, ecoMult });
  }

  let retailVisitors = 0;
  let retailTourismGold = 0;
  let retailBoostPct = 0;
  if (visitorsTotal > 0 && retailScored.length > 0 && totalRetailScore > 0) {
    const avgRetailQuality = totalRetailScore / retailScored.length;
    const retailCoverage = clamp(
      0.28 + Math.min(0.45, retailScored.length * 0.06) + Math.min(0.18, (avgRetailQuality - 1) * 0.14),
      0.25,
      0.88
    );
    retailVisitors = Math.round(visitorsTotal * retailCoverage);
    const effectiveRetailSpenders = dayTripVisitors * 0.85 + overnightVisitors * 1.35;
    retailTourismGold = Number(
      (
        effectiveRetailSpenders *
        retailCoverage *
        0.042 *
        spendQualityMult *
        Math.min(1.85, Math.max(0.9, avgRetailQuality * 0.72)) *
        seasonMods.overallMult *
        macroMult
      ).toFixed(2)
    );
    const visitorsPerShop = retailVisitors / Math.max(1, retailScored.length);
    retailBoostPct = Math.min(
      60,
      Math.round(visitorsPerShop * 0.55 * spendQualityMult * Math.min(1.4, avgRetailQuality * 0.8))
    );
  }

  // Tour Bus Fares & Infrastructure Upkeep
  let tourBusLineFareSum = 0;
  let tourBusOperatingCostSum = 0;
  for (let i = 0; i < civTourBusLines.length; i++) {
    const l = civTourBusLines[i];
    tourBusLineFareSum += Math.max(0, l.fareRevenue ?? 0);
    tourBusOperatingCostSum += Math.max(0, l.operatingCost ?? 0);
  }
  const tourBusFareGold = Number(
    (tourBusLineFareSum + activeTourBusLines * Math.min(12, visitorsTotal * 0.018)).toFixed(2)
  );
  const infrastructureUpkeepGold = Number((structureUpkeepSum + tourBusOperatingCostSum).toFixed(2));

  // Total Itemized Tourism P&L
  const mandateTourismMult = getMayorMandateModifiers(civ).tourismMult;
  const grossTourismGold = Number(
    (
      (visitorsTotal * 0.02 +
        sightseeingGold +
        themeParkGold +
        nightlifeGold +
        retailTourismGold +
        lodgingGold +
        leisureDistrictGold +
        tourBusFareGold) *
      mandateTourismMult
    ).toFixed(2)
  );
  const netTourismGold = Number((grossTourismGold - infrastructureUpkeepGold).toFixed(2));
  const totalTourismGold = grossTourismGold;
  // The same takings without the time of day, for pricing a spectacle (sim/spectacles.ts): nightlife at its full-night
  // level, and tour bus lines at what visitors alone would ride them for (their real fares follow the rush hours).
  const nightlifeAtNight = rawNightlife * ordMult * crimeNightlifeDamping * tourBusNightlifeMult;
  const tourFaresFromVisitors = activeTourBusLines * Math.round(visitorsTotal * 0.28) * 0.22;
  const showPricingGold = Number(
    (grossTourismGold + (nightlifeAtNight - nightlifeGold + tourFaresFromVisitors - tourBusLineFareSum) * mandateTourismMult).toFixed(2)
  );

  // Populate transient per-tile tourism metrics (key = y * MAP_SIZE + x)
  const tileMetrics = new Map<number, TileTourismMetric>();
  const channelArrivals: Record<'ferry' | 'cruise' | 'grandCentral' | 'airdock' | 'airport', number> = {
    ferry: ferryArrivals,
    cruise: cruiseArrivals,
    grandCentral: grandCentralArrivals,
    airdock: airdockArrivals,
    airport: airportArrivals,
  };
  const channelWeightSum: Record<'ferry' | 'cruise' | 'grandCentral' | 'airdock' | 'airport', number> = {
    ferry: 0,
    cruise: 0,
    grandCentral: 0,
    airdock: 0,
    airport: 0,
  };
  for (let i = 0; i < gatewayEntries.length; i++) {
    channelWeightSum[gatewayEntries[i].channel] += gatewayEntries[i].weight;
  }
  for (let i = 0; i < gatewayEntries.length; i++) {
    const g = gatewayEntries[i];
    const chTotal = channelArrivals[g.channel];
    const wtSum = Math.max(1, channelWeightSum[g.channel]);
    const tileVis = Math.round((chTotal * g.weight) / wtSum);
    const tourBusServed =
      tourBusStopCoords.length > 0 && isTileNearAnyCoord(g.tile, tourBusStopCoords, 6);
    const spendBoost = Math.round((spendQualityMult - 1) * 100 + (tourBusServed ? 25 : 0));
    mergeTileTourismMetric(
      tileMetrics,
      g.tile,
      'gateway',
      tileVis,
      tileVis * 0.02,
      tourBusServed,
      spendBoost
    );
  }

  for (let i = 0; i < tourHubTiles.length; i++) {
    const h = tourHubTiles[i];
    const hubVis = activeTourBusLines > 0 ? Math.round((visitorsTotal * 0.22) / tourHubTiles.length) : 0;
    const hubGold = tourBusFareGold / Math.max(1, tourHubTiles.length);
    const tourBusServed =
      activeTourBusLines > 0 ||
      (tourBusStopCoords.length > 0 && isTileNearAnyCoord(h, tourBusStopCoords, 6));
    mergeTileTourismMetric(
      tileMetrics,
      h,
      'tour_hub',
      hubVis,
      hubGold,
      tourBusServed,
      Math.max(0, Math.round((transitReachMult - 1) * 100))
    );
  }

  for (let i = 0; i < lodgingEntries.length; i++) {
    const l = lodgingEntries[i];
    if (!l.primaryLodging) continue;
    const share = lodgingCapacity > 0 ? l.capacity / lodgingCapacity : 0;
    const tileVis = Math.round(overnightVisitors * share);
    const tileGold = lodgingGold * share;
    const tourBusServed =
      tourBusStopCoords.length > 0 && isTileNearAnyCoord(l.tile, tourBusStopCoords, 6);
    mergeTileTourismMetric(
      tileMetrics,
      l.tile,
      'lodging',
      tileVis,
      tileGold,
      tourBusServed,
      Math.round((spendQualityMult - 1) * 100 + (tourBusServed ? 25 : 0))
    );
  }

  for (let i = 0; i < themeParkScored.length; i++) {
    const e = themeParkScored[i];
    const share = themeParkEffectivePower > 0 ? e.score / themeParkEffectivePower : 0;
    const tileVis = Math.round(themeParkVisitors * share);
    const tileGold = themeParkGold * share;
    const isLodgingTile = e.tile.structure === 'beach_resort' || e.tile.structure === 'campsite' || e.tile.structure === 'naturist_camp';
    mergeTileTourismMetric(
      tileMetrics,
      e.tile,
      isLodgingTile ? 'lodging' : 'theme_park',
      tileVis,
      tileGold,
      e.tourBusServed,
      Math.round((themeParkSeasonMult - 1) * 100 + (e.tourBusServed ? 25 : 0))
    );
  }

  let nightlifeWeightSum = 0;
  for (let i = 0; i < nightlifeTiles.length; i++) {
    const st = nightlifeTiles[i].structure;
    nightlifeWeightSum += isNightlifeVenue(st) ? NIGHTLIFE_VENUE_DEFS[st].nightlifeGold : 1;
  }
  for (let i = 0; i < nightlifeTiles.length; i++) {
    const nt = nightlifeTiles[i];
    const wt = isNightlifeVenue(nt.structure) ? NIGHTLIFE_VENUE_DEFS[nt.structure].nightlifeGold : 1;
    const share = nightlifeWeightSum > 0 ? wt / nightlifeWeightSum : 0;
    const tileVis = Math.round(nightlifeVisitors * share);
    let tileGold = nightlifeGold * share;
    if (nt.structure === 'neon_casino' && lodgingCapacity > 0) {
      tileGold += lodgingGold * (40 / lodgingCapacity);
    }
    const tourBusServed =
      tourBusStopCoords.length > 0 && isTileNearAnyCoord(nt, tourBusStopCoords, 6);
    mergeTileTourismMetric(
      tileMetrics,
      nt,
      'nightlife',
      tileVis,
      tileGold,
      tourBusServed,
      Math.round((nightlifeSeasonMult - 1) * 100 + (tourBusServed ? 25 : 0))
    );
  }

  for (let i = 0; i < sightseeingScored.length; i++) {
    const e = sightseeingScored[i];
    const share = sightseeingEffectivePower > 0 ? e.score / sightseeingEffectivePower : 0;
    const tileVis = Math.round(sightseeingVisitors * share);
    const tileGold = sightseeingGold * share;
    mergeTileTourismMetric(
      tileMetrics,
      e.tile,
      'sightseeing',
      tileVis,
      tileGold,
      e.tourBusServed,
      Math.round((sightseeingDiversityMult - 1) * 100 + (e.tourBusServed ? 25 : 0))
    );
  }

  for (let i = 0; i < retailScored.length; i++) {
    const e = retailScored[i];
    const share = totalRetailScore > 0 ? e.score / totalRetailScore : 0;
    const tileVis = Math.round(retailVisitors * share);
    let tileGold = retailTourismGold * share;
    if (e.tile.structure === 'tavern' && lodgingCapacity > 0) {
      tileGold += lodgingGold * (6 / lodgingCapacity);
    }
    const tileSpendBoostPct = Math.min(
      75,
      Math.round(
        tileVis * 0.65 * spendQualityMult * (e.tourBusServed ? 1.25 : 1.0) +
          (e.ecoMult - 1) * 50
      )
    );
    mergeTileTourismMetric(
      tileMetrics,
      e.tile,
      'retail',
      tileVis,
      tileGold,
      e.tourBusServed,
      tileSpendBoostPct
    );
  }

  civ.tourismTileMetrics = tileMetrics;

  const economy: TourismEconomyBreakdown = {
    sightseeingGold,
    themeParkGold,
    nightlifeGold,
    retailTourismGold,
    lodgingGold,
    tourBusFareGold,
    grossTourismGold,
    infrastructureUpkeepGold,
    netTourismGold,
    retailBoostPct,
    sightseeingVisitors,
    nightlifeVisitors,
    retailVisitors,
    themeParkVisitors,
    lodgingCapacity,
    overnightVisitors,
    dayTripVisitors,
    hotelOccupancyPct,
    transitReachMult,
    seasonalMult: seasonMods.overallMult,
    spendQualityMult,
    activeTourBusLines,
    activeCruiseShips,
    activeAirports,
  };

  const nextReport: TourismReport = {
    ...tourism,
    visitorsTotal,
    arrivalsByGateway: {
      ferry: ferryArrivals,
      grandCentral: grandCentralArrivals,
      highway: highwayArrivals,
      airdock: airdockArrivals,
      ...(airportTilePresent || airportArrivals > 0 ? { airport: airportArrivals } : {}),
      ...(cruiseTilePresent || cruiseArrivals > 0 ? { cruise: cruiseArrivals } : {}),
      ...(natureReserveArrivals > 0 ? { nature: natureReserveArrivals } : {}),
    },
    culturalAppealScore: culturalAppealScore + historicCapAppealBonus,
    curationSetCount,
    heritageBoostMult,
    leisureDistrictGold,
    nightlifeGold,
    nightlifeVenueCount: neon.venues,
    neonDistricts: neon.districts,
    totalTourismGold,
    showPricingGold,
    economy,
    seasonalWave: {
      season: seasonWave.season,
      peakSector: seasonWave.peakSector,
      headline: seasonWave.headline,
      beachBoardwalkMult: seasonWave.beachBoardwalkMult,
      skiAlpineMult: seasonWave.skiAlpineMult,
      gondolaScenicMult: seasonWave.gondolaScenicMult,
      natureReserveMult: seasonWave.natureReserveMult,
      seasonalOvernightDelta,
      seasonalTransitBoostPct: Math.round(
        ((transitLines
          .filter((l) => l.civId === civ.id)
          .reduce((s, l) => s + (l.seasonalTouristRiders ?? 0), 0)) /
          Math.max(1, visitorsTotal)) *
          100
      ),
    },
    isNightlifeActive,
    crimeNightlifeDamping,
    eventSurgeCongestionTiles,
  };

  civ.tourism = nextReport;
  return nextReport;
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
