/**
 * Development / Civic Tech Tree (CS2-style progression).
 *
 * Pure, deterministic early-specialization tree with 5 branches × 3 tiers (15 nodes).
 *
 * Semantics (additive & save-safe):
 * - Opt-in per civilization via `civ.techTreeEnabled` (enabled on fresh player worlds from New World Setup;
 *   off/neutral on legacy saves, Showcase, Scenarios, Sandbox, and AI civs so zero existing behavior changes).
 * - Reaching a structure's normal `minEra` STILL unlocks it as usual.
 * - Spending Development Points (DP) unlocks a specialization node that grants EARLY access to that branch's
 *   buildings/transit tools (e.g., rush Metro in Age I, Bullet Rail / Fusion / Mega-Gigafactory / Rehab in Age II!)
 *   plus a small civic bonus flavor.
 *
 * DP sources (monotonic recompute from saved city state):
 * - +1 base DP when `techTreeEnabled`
 * - +1 DP per earned milestone (`civ.milestones`)
 * - +2 DP per Age beyond Age I (`(era - 1) * 2`)
 * - +1 DP per population threshold crossed (`150, 400, 900, 1800, 3500`)
 */
import type {
  Civilization,
  EraId,
  StructureType,
  TechBranchId,
  TechNodeId,
  TechTreeReport,
  ToolId,
  WorldContext,
} from '../types.ts';
import { STRUCTURE_DEFS } from './constants.ts';
import { getToolMinEra } from './smartTools.ts';

export interface TechBranchDef {
  id: TechBranchId;
  name: string;
  icon: string;
  accent: string;
  tagline: string;
}

export interface TechNodeDef {
  id: TechNodeId;
  branch: TechBranchId;
  tier: 1 | 2 | 3;
  name: string;
  icon: string;
  costDp: number;
  minEra: 1 | 2 | 3;
  requires?: TechNodeId;
  structures: readonly StructureType[];
  /** Extra non-structure tools (e.g., elevated deck tools `civ_el_rail` / `civ_hsr`). */
  extraTools?: readonly ToolId[];
  perkSummary: string;
}

export const TECH_POP_THRESHOLDS: readonly number[] = [150, 400, 900, 1800, 3500];

export const TECH_BRANCH_ORDER: readonly TechBranchId[] = [
  'transit',
  'clean_tech',
  'tourism',
  'industry',
  'civic',
];

export const TECH_BRANCH_DEFS: Record<TechBranchId, TechBranchDef> = {
  transit: {
    id: 'transit',
    name: 'Transit & Rail',
    icon: '🚄',
    accent: '#38bdf8',
    tagline: 'Rush metro, gondola, elevated rail & shinkansen networks early.',
  },
  clean_tech: {
    id: 'clean_tech',
    name: 'Clean Tech & Hydro',
    icon: '⚡',
    accent: '#2dd4bf', // teal keeps left rail distinct from emerald unlocked cards
    tagline: 'Jump-start renewables, hydro dams, fusion cores & eco-arcologies.',
  },
  tourism: {
    id: 'tourism',
    name: 'Tourism & Nightlife',
    icon: '🎭',
    accent: '#f472b6',
    tagline: 'Turn your harbor into a cultural, nightlife & global expo magnet.',
  },
  industry: {
    id: 'industry',
    name: 'Industry & Logistics',
    icon: '🏭',
    accent: '#fbbf24',
    tagline: 'Fast-track modular supply chains, logistics hubs & gigafactories.',
  },
  civic: {
    id: 'civic',
    name: 'Resilience & Telecom',
    icon: '🛡️',
    accent: '#a78bfa',
    tagline: 'Deploy radars, buoys, shelters, telecom fiber & rehab services early.',
  },
};

export const TECH_NODES: readonly TechNodeDef[] = [
  // Branch 1: Transit & Rail
  {
    id: 'rapid_bus_lanes',
    branch: 'transit',
    tier: 1,
    name: 'Rapid Transit Depots',
    icon: '🚌',
    costDp: 1,
    minEra: 1,
    structures: ['transit_depot', 'rail_track', 'train_station'],
    perkSummary: 'Unlocks bus depots & regional rail early.',
  },
  {
    id: 'metro_networks',
    branch: 'transit',
    tier: 2,
    name: 'Metro & Aerial Networks',
    icon: '🚇',
    costDp: 2,
    minEra: 1,
    requires: 'rapid_bus_lanes',
    structures: ['metro_station', 'transit_portal', 'gondola_station'],
    extraTools: ['civ_subway', 'civ_metro'],
    perkSummary: 'Rush underground subway, portals & gondolas in Age I.',
  },
  {
    id: 'bullet_rail',
    branch: 'transit',
    tier: 3,
    name: 'Elevated & Bullet Rail',
    icon: '🚄',
    costDp: 3,
    minEra: 2,
    requires: 'metro_networks',
    structures: ['funicular_station', 'rail_transfer_yard', 'regional_airport'],
    extraTools: ['civ_el_rail', 'civ_hsr'],
    perkSummary: 'Rush Bullet Rail (Age III) plus funiculars & viaducts.',
  },

  // Branch 2: Clean Tech & Hydro
  {
    id: 'solar_wind_grid',
    branch: 'clean_tech',
    tier: 1,
    name: 'Solar & Wind Grid',
    icon: '☀️',
    costDp: 1,
    minEra: 1,
    structures: ['solar_farm', 'wind_turbine', 'battery_park'],
    perkSummary: 'Unlocks utility renewables & grid storage early.',
  },
  {
    id: 'hydro_offshore',
    branch: 'clean_tech',
    tier: 2,
    name: 'Hydro & Offshore Power',
    icon: '💧',
    costDp: 2,
    minEra: 1,
    requires: 'solar_wind_grid',
    structures: ['hydro_dam', 'offshore_wind', 'recycling_center'],
    perkSummary: 'Rush hydro dams, offshore turbines & recycling early.',
  },
  {
    id: 'fusion_arcology',
    branch: 'clean_tech',
    tier: 3,
    name: 'Fusion & Eco-Arcology',
    icon: '⚛️',
    costDp: 3,
    minEra: 2,
    requires: 'hydro_offshore',
    structures: ['fusion_reactor', 'eco_arcology', 'desalination_plant'],
    perkSummary: 'Rush zero-carbon fusion reactors, desalination & arcologies in Age II.',
  },

  // Branch 3: Tourism & Nightlife
  {
    id: 'cultural_promenade',
    branch: 'tourism',
    tier: 1,
    name: 'Cultural Promenade',
    icon: '🎨',
    costDp: 1,
    minEra: 1,
    structures: ['museum', 'shore_boardwalk', 'nightclub', 'jazz_club'],
    perkSummary: 'Unlocks waterfront boardwalks, museums & nightlife venues early.',
  },
  {
    id: 'grand_hospitality',
    branch: 'tourism',
    tier: 2,
    name: 'Grand Hospitality',
    icon: '🏨',
    costDp: 2,
    minEra: 1,
    requires: 'cultural_promenade',
    structures: ['grand_hotel', 'cruise_terminal', 'theme_park_gate', 'opera_house'],
    perkSummary: 'Rush hotels, cruise piers, theme parks & opera houses early.',
  },
  {
    id: 'global_destination',
    branch: 'tourism',
    tier: 3,
    name: 'Global Destination',
    icon: '✈️',
    costDp: 3,
    minEra: 2,
    requires: 'grand_hospitality',
    structures: ['international_airport', 'convention_center', 'stadium'],
    perkSummary: 'Rush international airports, expos & stadiums in Age II.',
  },

  // Branch 4: Industry & Logistics
  {
    id: 'modular_processing',
    branch: 'industry',
    tier: 1,
    name: 'Modular Processing',
    icon: '🪵',
    costDp: 1,
    minEra: 1,
    structures: ['sawmill', 'ore_extractor', 'cargo_quay'],
    perkSummary: 'Rush ore extractors & cargo quays alongside Age I sawmills.',
  },
  {
    id: 'advanced_supply',
    branch: 'industry',
    tier: 2,
    name: 'Advanced Logistics',
    icon: '📦',
    costDp: 2,
    minEra: 1,
    requires: 'modular_processing',
    structures: ['paper_mill', 'logistics_hub', 'parking_garage', 'grand_bakery'],
    perkSummary: 'Rush paper mills, grand bakeries, garages & logistics hubs early.',
  },
  {
    id: 'mega_manufacturing',
    branch: 'industry',
    tier: 3,
    name: 'Mega Manufacturing',
    icon: '🏭',
    costDp: 3,
    minEra: 2,
    requires: 'advanced_supply',
    structures: ['mega_gigafactory', 'printing_press_works', 'fiber_hub'],
    perkSummary: 'Rush mega gigafactories, printing works & fiber hubs in Age II.',
  },

  // Branch 5: Civic Resilience & Telecom
  {
    id: 'early_alert_net',
    branch: 'civic',
    tier: 1,
    name: 'Early Alert Network',
    icon: '📡',
    costDp: 1,
    minEra: 1,
    structures: ['early_warning_radar', 'tsunami_buoy', 'cell_tower'],
    perkSummary: 'Rush Doppler radars, tsunami buoys & cell towers early.',
  },
  {
    id: 'shelters_justice',
    branch: 'civic',
    tier: 2,
    name: 'Shelters & Corrections',
    icon: '🏛️',
    costDp: 2,
    minEra: 1,
    requires: 'early_alert_net',
    structures: ['emergency_shelter', 'emergency_ops_center', 'prison'],
    perkSummary: 'Rush emergency shelters, ops centers & prisons early.',
  },
  {
    id: 'rehab_command',
    branch: 'civic',
    tier: 3,
    name: 'Rehab & Surge Command',
    icon: '🤝',
    costDp: 3,
    minEra: 2,
    requires: 'shelters_justice',
    structures: ['rehab_center', 'medical_research_center', 'tidal_surge_barrier'],
    perkSummary: 'Rush rehab centers, research centers & surge barriers in Age II.',
  },
];

export const TECH_NODE_BY_ID: Record<TechNodeId, TechNodeDef> = Object.fromEntries(
  TECH_NODES.map((n) => [n.id, n])
) as Record<TechNodeId, TechNodeDef>;

const STRUCTURE_TO_TECH: Partial<Record<StructureType, TechNodeDef>> = {};
const TOOL_TO_TECH: Partial<Record<ToolId, TechNodeDef>> = {};

for (const node of TECH_NODES) {
  for (const st of node.structures) {
    STRUCTURE_TO_TECH[st] = node;
    const guessedTool = (`civ_${st}` as ToolId);
    TOOL_TO_TECH[guessedTool] = node;
  }
  for (const tid of node.extraTools ?? []) {
    TOOL_TO_TECH[tid] = node;
  }
}

// Explicit aliases for ToolIds whose names don't match `civ_<structure>`
TOOL_TO_TECH.civ_transit = TECH_NODE_BY_ID.rapid_bus_lanes;
TOOL_TO_TECH.civ_rail = TECH_NODE_BY_ID.rapid_bus_lanes;
TOOL_TO_TECH.civ_parking = TECH_NODE_BY_ID.advanced_supply;
TOOL_TO_TECH.civ_opera = TECH_NODE_BY_ID.grand_hospitality;

export function getStructureTechNode(st: StructureType): TechNodeDef | undefined {
  return STRUCTURE_TO_TECH[st];
}

export function getToolTechNode(toolId: ToolId): TechNodeDef | undefined {
  return TOOL_TO_TECH[toolId];
}

/** True only when this civ actively uses the Civic Tech Tree (neutral on Sandbox, legacy saves, AI, Showcase). */
export function isTechTreeActive(
  ctx: Pick<WorldContext, 'infiniteMana'>,
  civ: Pick<Civilization, 'techTreeEnabled'> | undefined
): boolean {
  return Boolean(civ?.techTreeEnabled && !ctx.infiniteMana);
}

/** Deterministic DP earning breakdown derived solely from saved civ progression fields. */
export function computeDevPointsBreakdown(
  civ: Pick<Civilization, 'techTreeEnabled' | 'era' | 'population' | 'milestones' | 'devPointsSpent'>
): TechTreeReport {
  const base = civ.techTreeEnabled ? 1 : 0;
  let milestoneCount = 0;
  if (civ.milestones) {
    for (const v of Object.values(civ.milestones)) {
      if (Number.isFinite(v)) milestoneCount++;
    }
  }
  const eraBonus = Math.max(0, Math.floor((civ.era || 1) - 1)) * 2;
  let popBonus = 0;
  const pop = Math.max(0, civ.population || 0);
  for (const threshold of TECH_POP_THRESHOLDS) {
    if (pop >= threshold) popBonus++;
  }
  const earned = base + milestoneCount + eraBonus + popBonus;
  const spent = Math.max(0, Math.round(civ.devPointsSpent ?? 0));
  const available = Math.max(0, earned - spent);
  return {
    base,
    milestones: milestoneCount,
    eraBonus,
    popBonus,
    earned,
    spent,
    available,
  };
}

export function syncCivTechPoints(civ: Civilization): TechTreeReport {
  const rep = computeDevPointsBreakdown(civ);
  if (civ.techTreeEnabled) {
    civ.devPointsEarned = Math.max(civ.devPointsEarned ?? 0, rep.earned);
  }
  return rep;
}

export function hasUnlockedTech(
  civ: Pick<Civilization, 'techTreeEnabled' | 'unlockedTechIds'> | undefined,
  nodeId: TechNodeId
): boolean {
  if (!civ?.techTreeEnabled || !civ.unlockedTechIds) return false;
  return civ.unlockedTechIds.includes(nodeId);
}

/** True when every structure and tool granted by `node` is already unlocked by the civ's current Age. */
export function isNodeCoveredByEra(
  civ: Pick<Civilization, 'era'>,
  node: TechNodeDef
): boolean {
  for (const st of node.structures) {
    if ((STRUCTURE_DEFS[st]?.minEra ?? 1) > civ.era) return false;
  }
  for (const tid of node.extraTools ?? []) {
    if (getToolMinEra(tid) > civ.era) return false;
  }
  return true;
}

export function canUnlockTechNode(
  ctx: Pick<WorldContext, 'infiniteMana'>,
  civ: Civilization,
  nodeId: TechNodeId
): { ok: boolean; reason?: string } {
  const node = TECH_NODE_BY_ID[nodeId];
  if (!node) return { ok: false, reason: 'Unknown specialization node.' };
  if (!civ.techTreeEnabled) {
    return { ok: false, reason: 'Enable Civic Tech Tree first.' };
  }
  if (hasUnlockedTech(civ, nodeId)) {
    return { ok: false, reason: 'Already unlocked.' };
  }
  if (node.requires && !hasUnlockedTech(civ, node.requires)) {
    return { ok: false, reason: `Requires ${TECH_NODE_BY_ID[node.requires].name}.` };
  }
  if (civ.era < node.minEra && !ctx.infiniteMana) {
    return { ok: false, reason: `Requires Age ${node.minEra}.` };
  }
  const rep = computeDevPointsBreakdown(civ);
  if (rep.available < node.costDp && !ctx.infiniteMana) {
    return { ok: false, reason: `Need ${node.costDp} DP (${rep.available} available).` };
  }
  return { ok: true };
}

export function unlockTechNodeInWorld(
  ctx: Pick<WorldContext, 'infiniteMana' | 'getCiv' | 'chosenCivId' | 'addChronicle'>,
  nodeId: TechNodeId,
  civId?: number
): { ok: boolean; message: string } {
  const civ = ctx.getCiv(civId ?? ctx.chosenCivId);
  if (!civ || !civ.isAlive) return { ok: false, message: 'No active city.' };
  const check = canUnlockTechNode(ctx, civ, nodeId);
  if (!check.ok) return { ok: false, message: check.reason ?? 'Cannot unlock node.' };
  const node = TECH_NODE_BY_ID[nodeId];
  const nextIds = new Set<TechNodeId>(civ.unlockedTechIds ?? []);
  nextIds.add(nodeId);
  civ.unlockedTechIds = [...nextIds];
  if (!ctx.infiniteMana) {
    civ.devPointsSpent = Math.max(0, (civ.devPointsSpent ?? 0) + node.costDp);
  }
  syncCivTechPoints(civ);
  const msg = `🌳 Unlocked ${node.icon} ${node.name} (${TECH_BRANCH_DEFS[node.branch].name})!`;
  ctx.addChronicle(msg, 'good', civ.capital ?? undefined);
  return { ok: true, message: msg };
}

/**
 * Early specialization unlock gate for any `StructureType`:
 * True if Infinite Mana is on, OR the civ reached normal `minEra`, OR the civ unlocked the
 * structure's Civic Tech Tree node (allowing Age I–II early rush without extra restrictions!).
 */
export function isStructureUnlockedForCiv(
  ctx: Pick<WorldContext, 'infiniteMana'>,
  civ: Pick<Civilization, 'era' | 'techTreeEnabled' | 'unlockedTechIds'>,
  st: StructureType
): boolean {
  if (ctx.infiniteMana) return true;
  if ((STRUCTURE_DEFS[st]?.minEra ?? 1) <= civ.era) return true;
  if (civ.techTreeEnabled && civ.unlockedTechIds?.length) {
    const node = STRUCTURE_TO_TECH[st];
    if (node && civ.unlockedTechIds.includes(node.id)) return true;
  }
  return false;
}

export interface ToolUnlockStatus {
  unlocked: boolean;
  minEra: EraId;
  viaTech?: TechNodeDef;
  rushableBy?: TechNodeDef;
}

export function getToolUnlockStatus(
  ctx: Pick<WorldContext, 'infiniteMana'>,
  civ: Pick<Civilization, 'era' | 'techTreeEnabled' | 'unlockedTechIds'>,
  toolId: ToolId,
  structureOverride?: StructureType
): ToolUnlockStatus {
  const minEra = (structureOverride ? (STRUCTURE_DEFS[structureOverride]?.minEra ?? 1) : getToolMinEra(toolId)) as EraId;
  if (ctx.infiniteMana || civ.era >= minEra) {
    return { unlocked: true, minEra };
  }
  const node = structureOverride ? STRUCTURE_TO_TECH[structureOverride] : TOOL_TO_TECH[toolId];
  if (node && civ.techTreeEnabled && civ.unlockedTechIds?.includes(node.id)) {
    return { unlocked: true, minEra, viaTech: node };
  }
  return { unlocked: false, minEra, rushableBy: node };
}
