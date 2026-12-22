/**
 * Utility layers for the "Utilities" map overlay (utilities overhaul, docs/features/utilities-overhaul.md, workstream D).
 *
 * The Utilities overlay keeps its overview (road link, water mains, grid cover) and gains a picker, in the same way
 * the Services overlay has one (serviceOverlay.ts): Power, Water, Contamination and Trash. The picked layer lives here
 * so the map painter (sprites.ts drawOverlayTint) and the minimap read the same one. Every colour is a pure function
 * of one tile (`utilityLayerTint`), read from fields the sim already keeps per tile, so it costs a few property reads.
 *
 *   power         built tiles: lit green when `powered`, red when not; generators and substations gold
 *   water         built tiles: blue when `watered`, red when not; wells, pumps, towers and plants cyan
 *   contam        water tiles by `waterContam` (0-100): yellow, orange, red; land stays clear
 *   trash         tiles by `wasteLoad` (0-100): yellow, orange, red; landfills violet (red once nearly full)
 */
import type { StructureType, Tile } from '../types.ts';

export type UtilityLayer = 'overview' | 'power' | 'water' | 'contam' | 'trash';

export const UTILITY_LAYERS: readonly UtilityLayer[] = ['overview', 'power', 'water', 'contam', 'trash'];

export const UTILITY_LAYER_LABEL: Record<UtilityLayer, string> = {
  overview: 'Overview',
  power: 'Power coverage',
  water: 'Water coverage',
  contam: 'Water contamination',
  trash: 'Trash load',
};

/** Legend text and gradient the HUD shows for each layer. */
export const UTILITY_LAYER_LEGEND: Record<UtilityLayer, { low: string; high: string; gradient: string }> = {
  overview: { low: 'No Road / Dry', high: 'Road + Water + Power', gradient: 'linear-gradient(90deg, #ef4444, #eab308, #38bdf8, #22c55e)' },
  power: { low: 'No power', high: 'Powered', gradient: 'linear-gradient(90deg, #ef4444, #22c55e, #facc15)' },
  water: { low: 'Dry', high: 'Watered', gradient: 'linear-gradient(90deg, #ef4444, #38bdf8, #22d3ee)' },
  contam: { low: 'Clean', high: 'Raw sewage', gradient: 'linear-gradient(90deg, #eab308, #f97316, #ef4444)' },
  trash: { low: 'Clean', high: 'Piled up', gradient: 'linear-gradient(90deg, #eab308, #f97316, #ef4444)' },
};

let activeLayer: UtilityLayer = 'overview';

export function getUtilityLayer(): UtilityLayer {
  return activeLayer;
}

export function setUtilityLayer(layer: UtilityLayer): void {
  activeLayer = layer;
}

export function isUtilityLayer(v: unknown): v is UtilityLayer {
  return typeof v === 'string' && (UTILITY_LAYERS as readonly string[]).includes(v);
}

/** The layer after `layer` in picker order (wraps), for cycling by clicking the Utilities button again. */
export function nextUtilityLayer(layer: UtilityLayer): UtilityLayer {
  return UTILITY_LAYERS[(UTILITY_LAYERS.indexOf(layer) + 1) % UTILITY_LAYERS.length];
}

export interface UtilityTint {
  /** #rrggbb */
  hex: string;
  /** Map tint opacity 0..1. */
  alpha: number;
}

const GREEN = '#22c55e';
const BLUE = '#38bdf8';
const CYAN = '#22d3ee';
const GOLD = '#facc15';
const RED = '#ef4444';
const ORANGE = '#f97316';
const YELLOW = '#eab308';
const VIOLET = '#a855f7';

const POWER_SOURCES = new Set<StructureType>([
  'power_plant',
  'gas_plant',
  'wind_turbine',
  'solar_farm',
  'offshore_wind',
  'heliostat_tower',
  'nuclear_plant',
  'incinerator',
  'plasma_gasifier',
  'substation',
]);
const WATER_SOURCES = new Set<StructureType>(['water_well', 'water_pump', 'water_tower', 'water_treatment']);

const num = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Colour of one tile for a layer, or null for "leave the map alone". 'overview' is painted by the old code. */
export function utilityLayerTint(t: Tile, layer: UtilityLayer): UtilityTint | null {
  if (layer === 'overview') return null;
  const owned = t.ownerCivId !== null && t.ownerCivId !== undefined;
  const built = t.structure !== 'none' && owned;
  switch (layer) {
    case 'power':
      if (POWER_SOURCES.has(t.structure)) return { hex: GOLD, alpha: 0.78 };
      if (built) return t.powered ? { hex: GREEN, alpha: 0.52 } : { hex: RED, alpha: 0.64 };
      if (owned && t.elevation > 0 && t.powered) return { hex: GREEN, alpha: 0.2 };
      return null;
    case 'water':
      if (WATER_SOURCES.has(t.structure)) return { hex: CYAN, alpha: 0.78 };
      if (built) return t.watered ? { hex: BLUE, alpha: 0.5 } : { hex: RED, alpha: 0.64 };
      if (owned && t.elevation > 0 && t.watered) return { hex: BLUE, alpha: 0.2 };
      return null;
    case 'contam': {
      const c = num(t.waterContam);
      if (c < 5) return null;
      if (c >= 60) return { hex: RED, alpha: 0.7 };
      if (c >= 30) return { hex: ORANGE, alpha: 0.6 };
      return { hex: YELLOW, alpha: 0.5 };
    }
    case 'trash': {
      if (t.structure === 'landfill') return num(t.landfillFill) >= 90 ? { hex: RED, alpha: 0.72 } : { hex: VIOLET, alpha: 0.6 };
      if (t.structure === 'recycling_center') return { hex: CYAN, alpha: 0.62 };
      if (t.structure === 'incinerator' || t.structure === 'plasma_gasifier') return { hex: VIOLET, alpha: 0.6 };
      if (t.structure === 'compost_yard') return { hex: GREEN, alpha: 0.58 };
      const w = num(t.wasteLoad);
      if (w < 10) return null;
      if (w >= 60) return { hex: RED, alpha: 0.68 };
      if (w >= 30) return { hex: ORANGE, alpha: 0.56 };
      return { hex: YELLOW, alpha: 0.42 };
    }
  }
  return null;
}

/** rgba() string for the canvas painter. */
export function utilityTintCss(c: UtilityTint): string {
  const n = parseInt(c.hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${c.alpha})`;
}

/** Minimap colour (opaque pixels): only the tiles the layer marks, so terrain stays readable. */
export function utilityLayerMinimapHex(t: Tile, layer: UtilityLayer): string | null {
  return utilityLayerTint(t, layer)?.hex ?? null;
}
