import {
  ERA_DEFS,
  MEGA_WONDER_DEFS,
  MEGA_WONDER_ORDER,
  OVERLAY_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  isMultiTilePrimary,
  type MegaWonderId,
} from '../sim/constants.ts';
import { computeDistrictSummaries } from '../sim/districts.ts';
import type { WorldState } from '../sim/engine.ts';
import { isProblemTile, worstProblemSpot, type ProblemKind } from '../sim/problemSpots.ts';
import type { UxOverlayId } from '../render3d/overlays3d.ts';
import { MAP_SIZE, type Coord, type OverlayMode, type StructureType, type ToolId } from '../types.ts';

export type CommandCategory = 'tool' | 'overlay' | 'district' | 'landmark' | 'problem' | 'panel' | 'action';

export interface CommandEntry {
  id: string;
  label: string;
  category: CommandCategory;
  keywords?: readonly string[];
  subtitle?: string;
  shortcut?: string;
  badge?: string;
  icon?: string;
  /** Optional relative priority (0..100) for empty-query ordering and tie-breaking. */
  priority?: number;
  run: () => void;
}

export type CommandProvider = () => readonly CommandEntry[];

export type PaletteLensId = Extract<UxOverlayId, 'traffic' | 'landValue' | 'pollution' | 'transit'>;

export interface ProblemSpotSummary {
  id: string;
  kind: ProblemKind | 'incident';
  problemKind?: ProblemKind;
  label: string;
  detail: string;
  coord: Coord;
  count: number;
  urgent: boolean;
}

export interface DefaultCommandProviderDeps {
  getState: () => WorldState;
  selectTool: (tool: ToolId) => void;
  toggleOverlay: (mode: OverlayMode) => void;
  getCurrentOverlay?: () => OverlayMode;
  toggle3DLens?: (lens: PaletteLensId) => void;
  get3DLensFlags?: () => Partial<Record<PaletteLensId, boolean>>;
  focusDistrict: (districtId: number, centroid: Coord | null) => void;
  focusTile: (x: number, y: number, opts?: { inspect?: boolean }) => void;
  focusProblemSpot?: (spot: ProblemSpotSummary) => void;
  actions?: {
    openCityHall?: () => void;
    openWorldMap?: () => void;
    openMapGenerator?: () => void;
    openBlueprints?: () => void;
    openUtilities?: () => void;
    openPantheon?: () => void;
    openAges?: () => void;
    openOracles?: () => void;
    openArchCatalog?: () => void;
    saveWorld?: () => void;
    togglePhotoMode?: () => void;
    toggleFollowCam?: () => void;
    toggleUnderground?: () => void;
    openLineBuilder?: () => void;
    toggleDraftPlan?: () => void;
    startTour?: () => void;
    focusCapital?: () => void;
    undo?: () => void;
    redo?: () => void;
    rideCoaster?: () => void;
    rideTransitCab?: () => void;
    startFlyover?: () => void;
    toggleTiltShift?: () => void;
    setHeatmapLens?: (lens: 'none' | 'landValue' | 'pollution' | 'rent' | 'coverageGaps' | 'parking' | 'telecom' | 'resources') => void;
    pinSelectedWatch?: () => void;
    clearWatchCards?: () => void;
  };
}

export const COMMAND_CATEGORY_LABELS: Record<CommandCategory, string> = {
  problem: 'Problem',
  tool: 'Tool',
  overlay: 'Overlay',
  district: 'District',
  landmark: 'Landmark',
  panel: 'Panel',
  action: 'Action',
};

/** Default ordering rank when query is empty or scores tie. */
const CATEGORY_DEFAULT_RANK: Record<CommandCategory, number> = {
  problem: 0,
  panel: 1,
  action: 2,
  district: 3,
  landmark: 4,
  overlay: 5,
  tool: 6,
};

const WORD_SEP_RE = /[\s\-_/:().+·]/;

function isWordBoundary(text: string, index: number): boolean {
  if (index === 0) return true;
  const prev = text[index - 1];
  return WORD_SEP_RE.test(prev);
}

/**
 * Deterministic single-token fuzzy score against already-lowercased target text.
 * Strict ranking hierarchy:
 *   exact match (1000) > exact prefix (800..900) > word-boundary prefix (560..700)
 *   > contiguous substring (410..530) > subsequence (100..380) > no match (0).
 */
function scoreToken(token: string, textLower: string): number {
  if (!token || !textLower) return 0;
  if (textLower === token) return 1000;

  const tightness = Math.round((token.length / Math.max(1, textLower.length)) * 80);

  if (textLower.startsWith(token)) {
    return 800 + Math.min(100, tightness);
  }

  // Word-boundary contiguous prefix match (find earliest boundary occurrence)
  let searchFrom = 0;
  let bestBoundaryIdx = -1;
  while (searchFrom <= textLower.length - token.length) {
    const idx = textLower.indexOf(token, searchFrom);
    if (idx === -1) break;
    if (isWordBoundary(textLower, idx)) {
      bestBoundaryIdx = idx;
      break;
    }
    searchFrom = idx + 1;
  }
  if (bestBoundaryIdx !== -1) {
    return 620 - Math.min(60, bestBoundaryIdx * 2) + Math.min(70, tightness);
  }

  // Contiguous substring anywhere
  const subIdx = textLower.indexOf(token);
  if (subIdx !== -1) {
    return 460 - Math.min(50, subIdx) + Math.min(60, tightness);
  }

  // Ordered subsequence match with boundary & consecutive run bonuses
  let ti = 0;
  let firstMatch = -1;
  let prevMatch = -1;
  let consecutive = 0;
  let boundaryHits = 0;

  for (let i = 0; i < textLower.length && ti < token.length; i++) {
    if (textLower[i] === token[ti]) {
      // Prefer a later word-boundary occurrence of the same character if available without breaking subsequence
      let chosen = i;
      if (!isWordBoundary(textLower, i) && ti > 0) {
        for (let look = i + 1; look < textLower.length; look++) {
          if (textLower[look] === token[ti] && isWordBoundary(textLower, look)) {
            // Check remaining chars still fit after `look`
            let rem = ti + 1;
            for (let k = look + 1; k < textLower.length && rem < token.length; k++) {
              if (textLower[k] === token[rem]) rem++;
            }
            if (rem === token.length) {
              chosen = look;
              i = look;
            }
            break;
          }
        }
      }
      if (firstMatch === -1) firstMatch = chosen;
      if (prevMatch !== -1 && chosen === prevMatch + 1) consecutive++;
      if (isWordBoundary(textLower, chosen)) boundaryHits++;
      prevMatch = chosen;
      ti++;
    }
  }

  if (ti < token.length) return 0;

  const span = Math.max(1, prevMatch - firstMatch + 1);
  const densityBonus = Math.round((token.length / span) * 80);
  const boundaryBonus = Math.round((boundaryHits / token.length) * 110);
  const consecutiveBonus = Math.round((consecutive / Math.max(1, token.length - 1)) * 60);
  const startPenalty = Math.min(30, firstMatch);

  return Math.max(100, Math.min(380, 130 + densityBonus + boundaryBonus + consecutiveBonus - startPenalty));
}

/**
 * Deterministic fuzzy score for `query` against `text`.
 * Returns 0 when `query` is empty or does not match; higher positive scores indicate better matches.
 * Ranks exact match > exact prefix > word-boundary match > substring > subsequence, and requires every
 * whitespace-separated query token to match for multi-word queries.
 */
export function fuzzyScore(query: string, text: string): number {
  const qNorm = query.trim().toLowerCase();
  if (!qNorm) return 0;
  const tNorm = text.toLowerCase();
  if (!tNorm) return 0;

  const tokens = qNorm.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;

  if (tokens.length === 1) {
    return scoreToken(tokens[0], tNorm);
  }

  let tokenSum = 0;
  for (const tok of tokens) {
    const s = scoreToken(tok, tNorm);
    if (s <= 0) return 0;
    tokenSum += s;
  }

  const avg = tokenSum / tokens.length;
  // Reward matching the full multi-word phrase contiguously as prefix/boundary/substring
  const phraseScore = scoreToken(qNorm, tNorm);
  const phraseBonus = phraseScore >= 800 ? 220 : phraseScore >= 560 ? 150 : phraseScore >= 410 ? 90 : 0;
  return Math.round(avg + phraseBonus);
}

function scoreEntry(entry: CommandEntry, qNorm: string, tokens: readonly string[]): number {
  const labelScore = fuzzyScore(qNorm, entry.label);

  // If the full query matches the label directly, give it primary weight.
  if (labelScore > 0) {
    return labelScore * 10 + (entry.priority ?? 0);
  }

  const categoryLabel = COMMAND_CATEGORY_LABELS[entry.category] ?? entry.category;
  const keywords = entry.keywords ?? [];
  const subtitle = entry.subtitle ?? '';
  const shortcut = entry.shortcut ?? '';

  // For multi-word queries (or keyword/category/subtitle searches), every token must match at least one field.
  let total = 0;
  for (const tok of tokens) {
    let best = scoreToken(tok, entry.label.toLowerCase()) * 1.0;

    for (const kw of keywords) {
      const s = scoreToken(tok, kw.toLowerCase()) * 0.78;
      if (s > best) best = s;
    }

    const catScore = Math.max(
      scoreToken(tok, entry.category.toLowerCase()),
      scoreToken(tok, categoryLabel.toLowerCase())
    ) * 0.68;
    if (catScore > best) best = catScore;

    if (subtitle) {
      const subScore = scoreToken(tok, subtitle.toLowerCase()) * 0.56;
      if (subScore > best) best = subScore;
    }

    if (shortcut) {
      const scScore = scoreToken(tok, shortcut.toLowerCase()) * 0.62;
      if (scScore > best) best = scScore;
    }

    const idScore = scoreToken(tok, entry.id.replace(/[:_]/g, ' ').toLowerCase()) * 0.48;
    if (idScore > best) best = idScore;

    if (best <= 0) return 0;
    total += best;
  }

  return Math.round((total / tokens.length) * 10) + (entry.priority ?? 0);
}

function compareDefaultOrder(a: CommandEntry, b: CommandEntry): number {
  const catDiff = CATEGORY_DEFAULT_RANK[a.category] - CATEGORY_DEFAULT_RANK[b.category];
  if (catDiff !== 0) return catDiff;
  const prioDiff = (b.priority ?? 0) - (a.priority ?? 0);
  if (prioDiff !== 0) return prioDiff;
  const lblDiff = a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
  if (lblDiff !== 0) return lblDiff;
  return a.id.localeCompare(b.id);
}

/**
 * Filter and rank commands deterministically for a query string.
 * Empty queries return entries in deterministic default order (problems -> panels -> actions -> districts -> landmarks -> overlays -> tools).
 */
export function searchCommands(
  entries: readonly CommandEntry[],
  query: string,
  limit = 50,
  category: CommandCategory | 'all' = 'all'
): CommandEntry[] {
  const maxItems = Math.max(0, Math.floor(limit));
  if (maxItems === 0) return [];

  const filtered = category === 'all' ? entries : entries.filter((e) => e.category === category);
  const qNorm = query.trim().toLowerCase();

  if (!qNorm) {
    return [...filtered].sort(compareDefaultOrder).slice(0, maxItems);
  }

  const tokens = qNorm.split(/\s+/).filter(Boolean);
  const scored: Array<{ entry: CommandEntry; score: number }> = [];
  for (const entry of filtered) {
    const score = scoreEntry(entry, qNorm, tokens);
    if (score > 0) scored.push({ entry, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return compareDefaultOrder(a.entry, b.entry);
  });

  return scored.slice(0, maxItems).map((item) => item.entry);
}

/**
 * Extensible registry of dynamic command providers.
 * Feature modules (e.g. Phase 2 "Why?" inspector, History Charts, etc.) can call
 * `registerProvider(provider)` to expose commands in the Command Palette without editing core palette code.
 */
export class CommandRegistry {
  private readonly providers: CommandProvider[] = [];

  /** Register a provider; returns an unsubscribe disposer. */
  public registerProvider(provider: CommandProvider): () => void {
    if (!this.providers.includes(provider)) {
      this.providers.push(provider);
    }
    return () => this.unregisterProvider(provider);
  }

  public unregisterProvider(provider: CommandProvider): void {
    const idx = this.providers.indexOf(provider);
    if (idx !== -1) this.providers.splice(idx, 1);
  }

  public clearProviders(): void {
    this.providers.length = 0;
  }

  /** Collect live entries from all registered providers (deduplicated by `id`, later registrations win). */
  public getEntries(): CommandEntry[] {
    const byId = new Map<string, CommandEntry>();
    for (const provider of this.providers) {
      const list = provider();
      for (const entry of list) {
        byId.set(entry.id, entry);
      }
    }
    return [...byId.values()];
  }

  public search(query: string, limit = 50, category: CommandCategory | 'all' = 'all'): CommandEntry[] {
    return searchCommands(this.getEntries(), query, limit, category);
  }
}

const MEGA_WONDER_SET: ReadonlySet<string> = new Set<string>(MEGA_WONDER_ORDER);

export const LANDMARK_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'town_hall',
  'wonder',
  'grand_central',
  'grand_central_hall',
  'regional_airport',
  'international_airport',
  'airfield',
  'airdock',
  'spaceport',
  'solar_colossus',
  'poseidon_harbor',
  'titan_foundry',
  'world_tree_sanctum',
  'cathedral',
  'museum',
  'art_museum',
  'natural_history_museum',
  'opera_house',
  'stadium',
  'arena',
  'observation_tower',
  'university',
  'botanical_dome',
  'eco_arcology',
  'mayors_manor',
  'mayors_statue',
  'war_memorial',
  'stock_exchange',
  'lighthouse',
  'zoo',
  'coastal_aquarium',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'grand_hotel',
  'neon_casino',
  'cruise_terminal',
]);

const AIRPORT_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'regional_airport',
  'international_airport',
  'airfield',
  'airdock',
  'spaceport',
]);

const PROBLEM_KINDS: readonly ProblemKind[] = ['plague', 'power', 'water', 'road', 'trash'];

const PROBLEM_META: Record<ProblemKind, { label: string; icon: string; urgent: boolean; keywords: readonly string[] }> = {
  plague: {
    label: 'Plague Outbreak',
    icon: '☣️',
    urgent: true,
    keywords: ['plague', 'sickness', 'disease', 'health', 'clinic', 'hospital'],
  },
  power: {
    label: 'Unpowered Buildings',
    icon: '⚡',
    urgent: true,
    keywords: ['power', 'electricity', 'blackout', 'grid', 'utility'],
  },
  water: {
    label: 'Unwatered Buildings',
    icon: '💧',
    urgent: true,
    keywords: ['water', 'dry', 'pipes', 'pump', 'utility'],
  },
  road: {
    label: 'Disconnected Buildings',
    icon: '🛤️',
    urgent: true,
    keywords: ['road', 'disconnected', 'isolated', 'street', 'access'],
  },
  trash: {
    label: 'Piled Trash',
    icon: '🗑️',
    urgent: false,
    keywords: ['trash', 'waste', 'garbage', 'landfill', 'sanitation'],
  },
};

const INCIDENT_LABEL: Record<string, { label: string; icon: string }> = {
  fire: { label: 'Active Fire', icon: '🔥' },
  crime: { label: 'Active Crime', icon: '🚨' },
  blackout: { label: 'Grid Outage', icon: '⚡' },
  flood: { label: 'Urban Flood', icon: '🌊' },
  medical: { label: 'Medical Emergency', icon: '🚑' },
};

/**
 * Scan the chosen civ's tiles and live incidents to locate active problem spots on the map.
 * Uses `isProblemTile` and `worstProblemSpot` from `src/sim/problemSpots.ts`.
 */
export function collectProblemSpots(state: WorldState): ProblemSpotSummary[] {
  const civId = state.chosenCivId;
  const buckets: Record<ProblemKind, Coord[]> = {
    plague: [],
    power: [],
    water: [],
    road: [],
    trash: [],
  };

  const tiles = state.tiles;
  const h = tiles.length;
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    const w = row.length;
    for (let x = 0; x < w; x++) {
      const tile = row[x];
      if (tile.ownerCivId !== civId) continue;
      for (const kind of PROBLEM_KINDS) {
        if (isProblemTile(tile, kind)) {
          buckets[kind].push({ x, y });
        }
      }
    }
  }

  const spots: ProblemSpotSummary[] = [];

  for (const inc of state.incidents ?? []) {
    if (inc.civId !== civId || inc.phase === 'resolved') continue;
    const meta = INCIDENT_LABEL[inc.kind] ?? { label: `Incident (${inc.kind})`, icon: '⚠️' };
    const structLabel = STRUCTURE_DEFS[inc.structure]?.label ?? inc.structure;
    spots.push({
      id: `incident-${inc.id}`,
      kind: 'incident',
      label: `${meta.label} at ${structLabel}`,
      detail: `Severity ${inc.severity} · (${inc.x}, ${inc.y})`,
      coord: { x: inc.x, y: inc.y },
      count: 1,
      urgent: true,
    });
  }

  for (const kind of PROBLEM_KINDS) {
    const coords = buckets[kind];
    if (coords.length === 0) continue;
    const focus = worstProblemSpot(coords);
    if (!focus) continue;
    const meta = PROBLEM_META[kind];
    spots.push({
      id: `spot-${kind}`,
      kind,
      problemKind: kind,
      label: `${meta.label} (${coords.length})`,
      detail: `Worst cluster near (${focus.x}, ${focus.y})`,
      coord: focus,
      count: coords.length,
      urgent: meta.urgent,
    });
  }

  return spots;
}

const TOOL_CATEGORY_LABEL: Record<string, string> = {
  command: 'Command',
  decree: 'Build',
  terraform: 'Terraform',
  blessing: 'Blessing',
  wrath: 'Wrath',
};

const TOOL_ALIASES: Partial<Record<ToolId, readonly string[]>> = {
  civ_road: ['smart road', 'street', 'avenue', 'corridor', 'bridge', 'tunnel'],
  smite_clear: ['demolish', 'bulldoze', 'erase', 'destroy'],
  civ_power: ['power plant', 'electricity', 'energy'],
  civ_subway: ['metro', 'underground rail'],
  civ_el_rail: ['elevated rail', 'monorail', 'skytrain'],
};

function formatToolSubtitle(def: (typeof TOOL_DEFS)[ToolId]): string {
  const costs: string[] = [];
  if (def.woodCost > 0) costs.push(`${def.woodCost} wood`);
  if (def.stoneCost > 0) costs.push(`${def.stoneCost} stone`);
  if (def.goldCost > 0) costs.push(`${def.goldCost} gold`);
  if (def.faithCost > 0) costs.push(`${def.faithCost}⚡`);
  const costPrefix = costs.length > 0 ? `${costs.join(', ')} · ` : '';
  const desc = def.description.length > 72 ? `${def.description.slice(0, 69).trimEnd()}…` : def.description;
  return `${costPrefix}${desc}`;
}

const LENS_DEFS: ReadonlyArray<{
  id: PaletteLensId;
  label: string;
  subtitle: string;
  icon: string;
  keywords: readonly string[];
}> = [
  {
    id: 'traffic',
    label: '3D Lens: Traffic Heatmap',
    subtitle: 'Toggle 3D road congestion & traffic load overlay',
    icon: '🚦',
    keywords: ['3d', 'lens', 'traffic', 'heatmap', 'congestion', 'roads', 'overlay'],
  },
  {
    id: 'landValue',
    label: '3D Lens: Land Value',
    subtitle: 'Toggle 3D terrain land-value desirability tint',
    icon: '💎',
    keywords: ['3d', 'lens', 'land value', 'wealth', 'desirability', 'overlay'],
  },
  {
    id: 'pollution',
    label: '3D Lens: Pollution & Smog',
    subtitle: 'Toggle 3D smog and industrial pollution tint',
    icon: '🌫️',
    keywords: ['3d', 'lens', 'pollution', 'smog', 'air', 'overlay'],
  },
  {
    id: 'transit',
    label: '3D Lens: Transit Lines',
    subtitle: 'Toggle 3D bus, tram, rail, metro & ferry route ribbons',
    icon: '🚇',
    keywords: ['3d', 'lens', 'transit', 'bus', 'rail', 'subway', 'metro', 'ferry', 'lines', 'overlay'],
  },
];

/**
 * Register all built-in Isometropolis command providers onto `registry`:
 * tools/decrees, map overlays + 3D lenses, player districts, map landmarks/wonders,
 * active problem spots, and core panels/actions.
 */
export function registerDefaultProviders(
  registry: CommandRegistry,
  deps: DefaultCommandProviderDeps
): () => void {
  const disposers: Array<() => void> = [];

  // 1. Placeable tools & decrees (TOOL_DEFS)
  disposers.push(
    registry.registerProvider(() => {
      const entries: CommandEntry[] = [];
      for (const def of Object.values(TOOL_DEFS)) {
        entries.push({
          id: `tool:${def.id}`,
          label: def.label,
          category: 'tool',
          icon: def.icon,
          shortcut: def.shortcut || undefined,
          badge: TOOL_CATEGORY_LABEL[def.category] ?? def.category,
          subtitle: formatToolSubtitle(def),
          keywords: [
            def.shortLabel,
            def.id.replace(/_/g, ' '),
            def.category,
            ...(TOOL_ALIASES[def.id] ?? []),
          ],
          priority: def.shortcut ? 20 : 10,
          run: () => deps.selectTool(def.id),
        });
      }
      return entries;
    })
  );

  // 2. Map overlays (OVERLAY_DEFS) + 3D Lenses (traffic/landValue/pollution/transit)
  disposers.push(
    registry.registerProvider(() => {
      const currentOverlay = deps.getCurrentOverlay?.() ?? 'none';
      const lensFlags = deps.get3DLensFlags?.() ?? {};
      const entries: CommandEntry[] = [];

      for (const ov of OVERLAY_DEFS) {
        const isActive = currentOverlay === ov.id && ov.id !== 'none';
        entries.push({
          id: `overlay:${ov.id}`,
          label: ov.id === 'none' ? 'Normal View (Clear Overlays)' : `${ov.label} Overlay`,
          category: 'overlay',
          icon: ov.id === 'none' ? '🗺️' : '🧭',
          shortcut: ov.shortcut || undefined,
          badge: isActive ? 'Active' : 'Overlay',
          subtitle:
            ov.lowLabel && ov.highLabel ? `${ov.lowLabel} → ${ov.highLabel}` : 'Clear active map overlays',
          keywords: [ov.id.replace(/_/g, ' '), ov.label, 'overlay', 'layer', 'map', ov.lowLabel, ov.highLabel].filter(
            Boolean
          ),
          priority: isActive ? 35 : ov.shortcut ? 25 : 15,
          run: () => deps.toggleOverlay(ov.id),
        });
      }

      if (deps.toggle3DLens) {
        const toggleLens = deps.toggle3DLens;
        for (const lens of LENS_DEFS) {
          const active = Boolean(lensFlags[lens.id]);
          entries.push({
            id: `lens:${lens.id}`,
            label: lens.label,
            category: 'overlay',
            icon: lens.icon,
            badge: active ? 'On' : '3D Lens',
            subtitle: lens.subtitle,
            keywords: lens.keywords,
            priority: active ? 36 : 22,
            run: () => toggleLens(lens.id),
          });
        }
      }

      return entries;
    })
  );

  // 3. Player districts (state.districts)
  disposers.push(
    registry.registerProvider(() => {
      const state = deps.getState();
      const summaries = computeDistrictSummaries(state, state.chosenCivId);
      return summaries.map(({ district, tileCount, centroid }) => {
        const specText =
          district.specialization && district.specialization !== 'general'
            ? ` · ${district.specialization.replace(/_/g, ' ')}`
            : '';
        const locText = centroid ? ` · (${centroid.x}, ${centroid.y})` : ' · Unpainted';
        return {
          id: `district:${district.id}`,
          label: district.name,
          category: 'district' as const,
          icon: '🗺️',
          badge: state.activeDistrictId === district.id ? 'Selected' : 'District',
          subtitle: `${tileCount} tile${tileCount === 1 ? '' : 's'}${specText}${locText}`,
          keywords: [
            'district',
            'neighborhood',
            district.name,
            district.specialization.replace(/_/g, ' '),
            district.archTheme ?? '',
          ].filter(Boolean),
          priority: state.activeDistrictId === district.id ? 40 : 25,
          run: () => deps.focusDistrict(district.id, centroid),
        };
      });
    })
  );

  // 4. Landmarks, wonders, town hall, airports, grand central, mega-wonders & historic tiles on the map
  disposers.push(
    registry.registerProvider(() => {
      const state = deps.getState();
      const chosenCivId = state.chosenCivId;
      const entries: CommandEntry[] = [];
      const tiles = state.tiles;
      const h = tiles.length;

      for (let y = 0; y < h; y++) {
        const row = tiles[y];
        const w = row.length;
        for (let x = 0; x < w; x++) {
          const tile = row[x];
          if (tile.structure === 'none') continue;
          if (!isMultiTilePrimary(tile)) continue;

          const st = tile.structure;
          const isMegaWonder = MEGA_WONDER_SET.has(st);
          const isNamedLandmark = LANDMARK_STRUCTURES.has(st);
          const isHistoric = Boolean(tile.historic);
          if (!isNamedLandmark && !isHistoric) continue;
          // Show all chosen civ landmarks, plus rival wonders/capitals so players can locate them.
          const isOwned = tile.ownerCivId === chosenCivId;
          if (!isOwned && st !== 'wonder' && st !== 'town_hall' && !isMegaWonder) continue;

          const civ = state.civs.find((c) => c.id === tile.ownerCivId);
          const baseLabel = isMegaWonder
            ? MEGA_WONDER_DEFS[st as MegaWonderId].name
            : st === 'wonder' && civ
              ? `${ERA_DEFS[civ.era].wonderName} (Wonder)`
              : (STRUCTURE_DEFS[st]?.label ?? st.replace(/_/g, ' '));
          const label = isHistoric && !isNamedLandmark ? `${baseLabel} (Historic)` : baseLabel;

          const icon = isMegaWonder
            ? MEGA_WONDER_DEFS[st as MegaWonderId].icon
            : AIRPORT_STRUCTURES.has(st)
              ? '✈️'
              : st === 'grand_central' || st === 'grand_central_hall'
                ? '🚉'
                : st === 'town_hall'
                  ? '🏛️'
                  : st === 'wonder'
                    ? '✨'
                    : '🗿';

          const badge = isMegaWonder
            ? 'Mega-Wonder'
            : st === 'wonder'
              ? 'Wonder'
              : AIRPORT_STRUCTURES.has(st)
                ? 'Airport'
                : st === 'town_hall'
                  ? 'Capitol'
                  : isHistoric
                    ? 'Historic'
                    : 'Landmark';

          const subParts: string[] = [];
          if (!isOwned && civ) subParts.push(civ.name);
          if (tile.buildProgress < 100) subParts.push(`Building ${Math.round(tile.buildProgress)}%`);
          subParts.push(`(${x}, ${y})`);

          const keywords = [
            st.replace(/_/g, ' '),
            'landmark',
            badge.toLowerCase(),
            ...(isMegaWonder ? ['mega wonder', 'megaproject', 'wonder'] : []),
            ...(AIRPORT_STRUCTURES.has(st) ? ['airport', 'aviation', 'flight', 'runway'] : []),
            ...(st === 'grand_central' || st === 'grand_central_hall' ? ['grand central', 'station', 'rail', 'transit'] : []),
            ...(st === 'town_hall' ? ['town hall', 'capitol', 'capital', 'city hall'] : []),
            ...(isHistoric ? ['historic', 'heritage'] : []),
            ...(civ ? [civ.name] : []),
          ];

          const priority =
            (isOwned ? 20 : 0) +
            (isMegaWonder || st === 'wonder' ? 30 : st === 'town_hall' ? 28 : AIRPORT_STRUCTURES.has(st) ? 24 : 15);

          const tx = x;
          const ty = y;
          entries.push({
            id: `landmark:${st}:${tx}:${ty}`,
            label,
            category: 'landmark',
            icon,
            badge,
            subtitle: subParts.join(' · '),
            keywords,
            priority,
            run: () => deps.focusTile(tx, ty, { inspect: true }),
          });
        }
      }

      return entries;
    })
  );

  // 5. Active problem spots (src/sim/problemSpots.ts + active incidents)
  disposers.push(
    registry.registerProvider(() => {
      const state = deps.getState();
      const spots = collectProblemSpots(state);
      return spots.map((spot) => {
        const meta = spot.problemKind ? PROBLEM_META[spot.problemKind] : null;
        return {
          id: `problem:${spot.id}`,
          label: spot.label,
          category: 'problem' as const,
          icon: meta?.icon ?? '⚠️',
          badge: spot.urgent ? 'Urgent' : 'Problem',
          subtitle: spot.detail,
          keywords: [
            'problem',
            'alert',
            'fix',
            'issue',
            spot.kind,
            ...(meta?.keywords ?? ['incident', 'emergency']),
          ],
          priority: spot.urgent ? 80 + Math.min(20, spot.count) : 50 + Math.min(20, spot.count),
          run: () => {
            if (deps.focusProblemSpot) {
              deps.focusProblemSpot(spot);
            } else {
              deps.focusTile(spot.coord.x, spot.coord.y, { inspect: true });
            }
          },
        };
      });
    })
  );

  // 6. Key panels & actions
  disposers.push(
    registry.registerProvider(() => {
      const a = deps.actions;
      if (!a) return [];
      const entries: CommandEntry[] = [];

      const addPanel = (
        id: string,
        label: string,
        icon: string,
        subtitle: string,
        keywords: readonly string[],
        fn?: () => void,
        priority = 40
      ) => {
        if (!fn) return;
        entries.push({
          id: `panel:${id}`,
          label,
          category: 'panel',
          icon,
          badge: 'Panel',
          subtitle,
          keywords: ['panel', 'dialog', 'open', ...keywords],
          priority,
          run: fn,
        });
      };

      const addAction = (
        id: string,
        label: string,
        icon: string,
        subtitle: string,
        keywords: readonly string[],
        fn?: () => void,
        shortcut?: string,
        priority = 35
      ) => {
        if (!fn) return;
        entries.push({
          id: `action:${id}`,
          label,
          category: 'action',
          icon,
          badge: 'Action',
          shortcut,
          subtitle,
          keywords: ['action', ...keywords],
          priority,
          run: fn,
        });
      };

      addPanel(
        'city-hall',
        'Open City Hall',
        '🏛️',
        'Budget, taxes, council, transit lines, tourism & trophies',
        ['city hall', 'budget', 'taxes', 'council', 'economy', 'trophies'],
        a.openCityHall,
        60
      );
      addPanel(
        'world-map',
        'Open World Map / Save Slots',
        '🌍',
        'Saved games, realms, diplomacy, export & map presets',
        ['world map', 'world', 'save', 'load', 'realms', 'diplomacy'],
        a.openWorldMap,
        55
      );
      addPanel(
        'map-generator',
        'Open Map Generator Studio',
        '🗺️',
        'Customize world archetype, seed, sea level, mountains & rivers',
        ['map generator', 'new world', 'seed', 'terrain', 'archetype'],
        a.openMapGenerator,
        45
      );
      addPanel(
        'blueprints',
        'Open Blueprints',
        '📐',
        'Copy a city block and stamp copies elsewhere',
        ['blueprints', 'copy', 'stamp', 'template'],
        a.openBlueprints,
        50
      );
      addPanel(
        'utilities',
        'Open Utilities Report',
        '⚡',
        'Power, water, sewage and trash supply vs. demand',
        ['utilities', 'power', 'water', 'sewage', 'trash', 'report'],
        a.openUtilities,
        48
      );
      addPanel(
        'pantheon',
        'Open Pantheon & Megaprojects',
        '✨',
        'Patron deity aspects, street festivals & mega-wonders',
        ['pantheon', 'patron', 'deity', 'festival', 'megaproject'],
        a.openPantheon,
        42
      );
      addPanel(
        'ages',
        'Open Ages & Eras',
        '📜',
        'Track progression from Dawn to Kingdoms to Metropolis',
        ['ages', 'era', 'tech', 'progression'],
        a.openAges,
        40
      );
      addPanel(
        'oracles',
        'Open Oracles & Petitions',
        '🔮',
        'Review civic petitions, prophecies & dilemmas',
        ['oracles', 'petitions', 'dilemmas'],
        a.openOracles,
        38
      );
      addPanel(
        'arch-catalog',
        'Open Architecture Catalog',
        '📚',
        'Browse every building design across your city',
        ['architecture', 'catalog', 'buildings', 'designs'],
        a.openArchCatalog,
        36
      );

      addAction(
        'save',
        'Save World',
        '💾',
        'Quicksave the current city into its active save slot',
        ['save', 'quicksave', 'world'],
        a.saveWorld,
        '⌘S',
        58
      );
      addAction(
        'photo-mode',
        'Toggle Photo Mode',
        '📷',
        'Hide HUD for clean isometric postcard photography',
        ['photo', 'screenshot', 'postcard', 'camera', 'hud'],
        a.togglePhotoMode,
        'Shift+C',
        50
      );
      addAction(
        'follow-cam',
        'Toggle Follow-Cam Ride',
        '🎥',
        'Ride along with a bus, tram, train, ferry or ship',
        ['follow', 'cam', 'camera', 'ride', 'commute'],
        a.toggleFollowCam,
        'Shift+F',
        48
      );
      addAction(
        'underground-xray',
        'Toggle Underground X-Ray',
        '🕳️',
        'Cutaway view of subways, tunnels, water pipes & power conduits',
        ['underground', 'xray', 'x-ray', 'subway', 'pipes', 'tunnels'],
        a.toggleUnderground,
        '\\',
        47
      );
      addAction(
        'line-builder',
        'Open Transit Line Builder',
        '🚌',
        'Create or edit bus, tram, rail, metro, ferry or tour bus lines',
        ['line builder', 'transit', 'route', 'bus', 'tram', 'metro'],
        a.openLineBuilder,
        undefined,
        46
      );
      addAction(
        'draft-plan',
        'Toggle Draft Plan (Master Plan)',
        '📝',
        'Sketch unpaid roads, transit, zones & buildings before committing',
        ['draft plan', 'master plan', 'ghost', 'sketch', 'plan'],
        a.toggleDraftPlan,
        'Shift+P',
        45
      );
      addAction(
        'tour',
        'Start Guided Tour',
        '🧭',
        'Replay the interactive guided camera tour of Isometropolis',
        ['tour', 'tutorial', 'guide', 'walkthrough'],
        a.startTour,
        undefined,
        40
      );
      addAction(
        'focus-capital',
        'Jump to Capital',
        '🏰',
        'Center camera on your civilization Town Hall',
        ['capital', 'capitol', 'home', 'center', 'town hall'],
        a.focusCapital,
        undefined,
        42
      );
      addAction(
        'undo',
        'Undo Last Action',
        '↩️',
        'Revert the most recent edit',
        ['undo', 'revert'],
        a.undo,
        '⌘Z',
        34
      );
      addAction(
        'redo',
        'Redo Action',
        '↪️',
        'Re-apply the last undone edit',
        ['redo'],
        a.redo,
        '⌘⇧Z',
        32
      );
      addAction(
        'ride-coaster',
        'Ride Roller Coaster (Front Seat)',
        '🎢',
        'Ride a finished roller coaster from the front seat through your live 3D city',
        ['coaster', 'roller coaster', 'ride', 'front seat', 'first person', 'pov'],
        a.rideCoaster,
        undefined,
        52
      );
      addAction(
        'ride-transit-cab',
        'Ride Transit Cab (1st-Person)',
        '🚂',
        'Ride inside a train, tram, bus, ferry, or gondola cab across your live 3D city',
        ['transit', 'train', 'tram', 'bus', 'ferry', 'gondola', 'cab', 'first person', 'pov', 'ride'],
        a.rideTransitCab,
        undefined,
        51
      );
      addAction(
        'cinematic-flyover',
        'Start Cinematic Flyover',
        '🎬',
        'Tour skyline, landmarks & waterfront with smooth scripted camera sweeps',
        ['flyover', 'cinematic', 'orbit', 'tour', 'showcase', 'camera'],
        a.startFlyover,
        undefined,
        51
      );
      addAction(
        'toggle-tilt-shift',
        'Toggle Miniature Tilt-Shift',
        '🔭',
        'Open Photo Mode with miniature tilt-shift blur controls',
        ['tilt shift', 'miniature', 'blur', 'dof', 'postcard'],
        a.toggleTiltShift,
        undefined,
        49
      );
      if (a.setHeatmapLens) {
        const setLens = a.setHeatmapLens;
        for (const [id, label, icon, kw] of [
          ['landValue', '3D Lens: Land Value', '💎', ['lens', 'heatmap', 'land value', '3d']],
          ['pollution', '3D Lens: Pollution / Smog', '🌫️', ['lens', 'heatmap', 'pollution', 'smog', '3d']],
          ['rent', '3D Lens: Rent Pressure', '🏠', ['lens', 'heatmap', 'rent', 'housing', 'affordability']],
          ['coverageGaps', '3D Lens: Coverage Gaps', '🛡️', ['lens', 'heatmap', 'coverage', 'gaps', 'services']],
          ['parking', '3D Lens: Parking Pressure', '🅿️', ['lens', 'heatmap', 'parking', 'garage', 'curb']],
          ['telecom', '3D Lens: Broadband Signal', '📡', ['lens', 'heatmap', 'telecom', 'signal', 'broadband', 'cell', 'fiber']],
          ['resources', '3D Lens: Resource Deposits', '⛏️', ['lens', 'heatmap', 'resources', 'coal', 'oil', 'fish', 'deposits']],
          ['none', '3D Lens: Off', '✖', ['lens', 'heatmap', 'clear', 'off']],
        ] as const) {
          addAction(`lens-${id}`, label, icon, 'Switch the unified 3D heatmap lens overlay', [...kw], () => setLens(id), undefined, 43);
        }
      }
      addAction(
        'pin-watch-card',
        'Pin Selected Tile to Watch Cards',
        '📌',
        'Watch an intersection, mine, station or building in the floating HUD tray',
        ['watch', 'pin', 'monitor', 'intersection', 'mine', 'station'],
        a.pinSelectedWatch,
        undefined,
        41
      );
      addAction(
        'clear-watch-cards',
        'Clear All Watch Cards',
        '🧹',
        'Remove all pinned watch cards from the viewport tray',
        ['watch', 'clear', 'unpin'],
        a.clearWatchCards,
        undefined,
        30
      );

      return entries;
    })
  );

  return () => {
    for (const dispose of disposers) dispose();
  };
}

export function createDefaultCommandRegistry(deps: DefaultCommandProviderDeps): CommandRegistry {
  const registry = new CommandRegistry();
  registerDefaultProviders(registry, deps);
  return registry;
}

/**
 * Shared application-wide CommandRegistry instance wired by `src/main.ts`.
 * Feature modules (e.g. Phase 2 "Why?" inspector, History Charts) can register dynamic
 * commands directly via `registerCommandProvider(provider)` or `appCommandRegistry.registerProvider(provider)`.
 */
export const appCommandRegistry = new CommandRegistry();

/** Convenience helper to plug a dynamic command provider into the shared app Command Palette. */
export function registerCommandProvider(provider: CommandProvider): () => void {
  return appCommandRegistry.registerProvider(provider);
}

export function mapBoundsGuard(coord: Coord): boolean {
  return coord.x >= 0 && coord.y >= 0 && coord.x < MAP_SIZE && coord.y < MAP_SIZE;
}
