/**
 * Fake building reflections for the water surface.
 *
 * No real reflection pass: each land tile that holds a tall/coloured structure contributes a
 * soft, distance-weighted tint to nearby water vertices. The result is baked into the water
 * batch's vertex colour (rgb = tint * strength) and turned into a faint vertical smear by the
 * water fragment shader. Pure data, no THREE dependency, so it is unit-testable.
 */
import type { Tile } from '../../types.ts';
import { isWaterTile } from '../coords3d.ts';

/** Tiles from a reflecting tile to the farthest water vertex it can tint. */
export const REFLECT_RADIUS = 4;
/** Tunables (see docs/features/water-shore.md). */
export const REFLECT_TUNE = { sigma: 1.55, gain: 0.50, maxStrength: 0.88 };

type Spec = { h: number; c: [number, number, number] };

const GLASS: [number, number, number] = [0.52, 0.68, 0.84];
const BRICK: [number, number, number] = [0.80, 0.50, 0.40];
const CREAM: [number, number, number] = [0.90, 0.82, 0.66];
const STEEL: [number, number, number] = [0.60, 0.66, 0.70];
const CIVIC: [number, number, number] = [0.88, 0.84, 0.74];
const GREEN: [number, number, number] = [0.36, 0.62, 0.36];
const STONE: [number, number, number] = [0.72, 0.70, 0.66];
const GOLD: [number, number, number] = [0.96, 0.82, 0.52];
const NEON_WARM: [number, number, number] = [0.96, 0.62, 0.48];
const NEON_COOL: [number, number, number] = [0.58, 0.84, 0.96];
const BRIDGE_AMBER: [number, number, number] = [1.0, 0.74, 0.34];
const PIER_NEON: [number, number, number] = [1.0, 0.48, 0.72];
const MARINA_CYAN: [number, number, number] = [0.42, 0.88, 0.98];

const SPECS: Partial<Record<Tile['structure'], Spec>> = {
  office_tower: { h: 3.4, c: GLASS },
  observation_tower: { h: 3.2, c: GLASS },
  stock_exchange: { h: 2.4, c: CIVIC },
  neon_casino: { h: 2.6, c: NEON_WARM },
  grand_hotel: { h: 2.4, c: GOLD },
  cathedral: { h: 2.3, c: CIVIC },
  ferris_wheel: { h: 2.2, c: NEON_COOL },
  lighthouse: { h: 2.1, c: GOLD },
  bank: { h: 1.6, c: CIVIC },
  grand_central: { h: 2.0, c: CIVIC },
  train_station: { h: 1.3, c: BRICK },
  metro_station: { h: 0.9, c: GLASS },
  apartment: { h: 1.8, c: BRICK },
  hospital: { h: 1.6, c: CREAM },
  university: { h: 1.4, c: BRICK },
  academy: { h: 1.2, c: CIVIC },
  town_hall: { h: 1.6, c: CIVIC },
  courthouse: { h: 1.5, c: CIVIC },
  library: { h: 1.3, c: CREAM },
  museum: { h: 1.4, c: CIVIC },
  post_office: { h: 1.1, c: BRICK },
  fire_station: { h: 1.1, c: BRICK },
  police_station: { h: 1.1, c: STONE },
  mayors_manor: { h: 1.2, c: CIVIC },
  opera_house: { h: 1.6, c: CIVIC },
  stadium: { h: 1.6, c: STONE },
  arena: { h: 1.6, c: STEEL },
  art_museum: { h: 1.3, c: CREAM },
  natural_history_museum: { h: 1.4, c: BRICK },
  botanical_dome: { h: 1.5, c: GLASS },
  wonder: { h: 3.0, c: CIVIC },
  solar_colossus: { h: 3.0, c: GOLD },
  poseidon_harbor: { h: 2.2, c: CIVIC },
  titan_foundry: { h: 2.4, c: STEEL },
  world_tree_sanctum: { h: 2.6, c: GREEN },
  citadel: { h: 2.0, c: STONE },
  sea_fort: { h: 1.2, c: STONE },
  watchtower: { h: 1.6, c: STONE },
  mage_tower: { h: 2.2, c: CIVIC },
  townhouse: { h: 0.9, c: BRICK },
  villa: { h: 0.8, c: CREAM },
  house: { h: 0.6, c: CREAM },
  market: { h: 0.8, c: BRICK },
  tavern: { h: 0.7, c: BRICK },
  emporium: { h: 1.0, c: CREAM },
  department_store: { h: 1.6, c: CREAM },
  business_park: { h: 1.5, c: GLASS },
  boutique_arcade: { h: 1.1, c: CREAM },
  showroom: { h: 1.1, c: GLASS },
  data_center: { h: 1.2, c: STEEL },
  rooftop_bar: { h: 1.6, c: NEON_WARM },
  karaoke_tower: { h: 1.8, c: NEON_COOL },
  nightclub: { h: 1.3, c: NEON_WARM },
  cabaret_theater: { h: 1.4, c: GOLD },
  jazz_club: { h: 1.1, c: NEON_WARM },
  night_market: { h: 0.9, c: GOLD },
  school: { h: 0.9, c: BRICK },
  warehouse: { h: 0.9, c: STEEL },
  factory: { h: 1.3, c: STEEL },
  workshop: { h: 0.8, c: STEEL },
  power_plant: { h: 1.6, c: STEEL },
  cargo_seaport: { h: 1.0, c: STEEL },
  cruise_terminal: { h: 1.4, c: CREAM },
  beach_resort: { h: 1.2, c: GOLD },
  ferry_terminal: { h: 0.9, c: CREAM },
  freight_depot: { h: 0.8, c: STEEL },
  parking_garage: { h: 1.0, c: STONE },
  roller_coaster: { h: 1.4, c: NEON_WARM },
  theme_park_gate: { h: 1.2, c: GOLD },
  park: { h: 0.32, c: GREEN },
  quay: { h: 0.16, c: STONE },
  dock: { h: 0.30, c: CREAM },
  wall: { h: 0.22, c: STONE },
  arcade_pier: { h: 1.85, c: PIER_NEON },
  marina_berth: { h: 1.15, c: MARINA_CYAN },
  cruise_pier: { h: 1.55, c: GOLD },
  shore_boardwalk: { h: 0.95, c: GOLD },
  spaceport: { h: 2.5, c: NEON_COOL },
  seawall: { h: 0.75, c: STONE },
  flood_dam: { h: 1.4, c: STEEL },
  mayors_statue: { h: 1.25, c: GOLD },
  eco_arcology: { h: 2.8, c: GREEN },
  heliostat_tower: { h: 2.6, c: GOLD },
  cemetery: { h: 0.55, c: GREEN },
  crematorium: { h: 0.95, c: STONE },
};

/** Over-water structures (bridges, piers, marinas, offshore turbines, rail/highway spans) that reflect onto surrounding water. */
const WATER_SPECS: Partial<Record<Tile['structure'], Spec>> = {
  bridge: { h: 1.45, c: BRIDGE_AMBER },
  drawbridge: { h: 1.75, c: BRIDGE_AMBER },
  rail_bridge: { h: 1.25, c: BRIDGE_AMBER },
  canal_footbridge: { h: 0.75, c: GOLD },
  arcade_pier: { h: 2.0, c: PIER_NEON },
  marina_berth: { h: 1.15, c: MARINA_CYAN },
  cruise_pier: { h: 1.65, c: GOLD },
  shore_boardwalk: { h: 0.95, c: GOLD },
  offshore_wind: { h: 1.1, c: NEON_COOL },
  tsunami_buoy: { h: 0.95, c: GOLD },
  sea_fort: { h: 1.2, c: GOLD },
  dock: { h: 0.75, c: BRIDGE_AMBER },
  ferry_terminal: { h: 1.25, c: GOLD },
  cruise_terminal: { h: 1.65, c: GOLD },
  cargo_seaport: { h: 1.35, c: BRIDGE_AMBER },
  lighthouse: { h: 2.3, c: GOLD },
  flood_dam: { h: 1.4, c: BRIDGE_AMBER },
  seawall: { h: 0.75, c: STONE },
};

/** Reflection spec of one tile, or null if it is plain open water / does not reflect. Height scales mildly with level. */
export function tileReflectSpec(t: Tile | undefined | null): { h: number; c: [number, number, number] } | null {
  if (!t) return null;
  const water = isWaterTile(t);
  const s = water ? WATER_SPECS[t.structure] : SPECS[t.structure];
  if (!s) return null;
  let baseH = s.h;
  let col = s.c;
  if (water && t.structure === 'bridge') {
    if (t.bridgeKind === 'suspension' || t.bridgeKind === 'cable_stayed') {
      baseH = 2.35;
    } else if (t.bridgeKind === 'stone_arch' || t.bridgeKind === 'steel_arch' || t.bridgeKind === 'tied_arch') {
      baseH = 1.95;
    } else if (t.bridgeKind === 'covered_bridge') {
      baseH = 1.15;
      col = GOLD;
    }
  }
  const lv = t.level && t.level > 1 ? 1 + (t.level - 1) * 0.18 : 1;
  // Unpowered buildings still cast a faint daytime facade silhouette, but stay subdued for night shimmer
  const pwr = t.powered === false ? 0.35 : 1;
  return { h: baseH * lv * pwr, c: col };
}

/**
 * Builds a sampler for a chunk rectangle. `tintAt(x, z)` returns [r, g, b] premultiplied by a 0..1
 * strength (so max(r,g,b) is the strength) for a world-space water vertex, or null when nothing reflects.
 */
export function buildReflectionSampler(
  tiles: Tile[][],
  x0: number, y0: number, x1: number, y1: number
): ((x: number, z: number, out: [number, number, number]) => boolean) | null {
  const R = REFLECT_RADIUS;
  const gx0 = x0 - R, gy0 = y0 - R;
  const gw = x1 - x0 + 2 * R, gh = y1 - y0 + 2 * R;
  const grid = new Float32Array(gw * gh * 4);
  let any = false;
  for (let j = 0; j < gh; j++) {
    const row = tiles[gy0 + j];
    if (!row) continue;
    for (let i = 0; i < gw; i++) {
      const s = tileReflectSpec(row[gx0 + i]);
      if (!s) continue;
      const o = (j * gw + i) * 4;
      grid[o] = s.c[0]; grid[o + 1] = s.c[1]; grid[o + 2] = s.c[2]; grid[o + 3] = s.h;
      any = true;
    }
  }
  if (!any) return null;
  const { sigma, gain, maxStrength } = REFLECT_TUNE;
  const inv2s2 = 1 / (2 * sigma * sigma);
  return (x, z, out) => {
    let wr = 0, wg = 0, wb = 0, ws = 0;
    const ix0 = Math.floor(x - R), ix1 = Math.floor(x + R);
    const iy0 = Math.floor(z - R), iy1 = Math.floor(z + R);
    for (let ty = iy0; ty <= iy1; ty++) {
      const j = ty - gy0;
      if (j < 0 || j >= gh) continue;
      for (let tx = ix0; tx <= ix1; tx++) {
        const i = tx - gx0;
        if (i < 0 || i >= gw) continue;
        const o = (j * gw + i) * 4;
        const h = grid[o + 3];
        if (h === 0) continue;
        const dx = tx + 0.5 - x, dz = ty + 0.5 - z;
        const d2 = dx * dx + dz * dz;
        if (d2 > R * R) continue;
        const w = h * Math.exp(-d2 * inv2s2);
        wr += grid[o] * w; wg += grid[o + 1] * w; wb += grid[o + 2] * w; ws += w;
      }
    }
    if (ws <= 1e-4) return false;
    const strength = Math.min(maxStrength, 1 - Math.exp(-ws * gain));
    out[0] = (wr / ws) * strength; out[1] = (wg / ws) * strength; out[2] = (wb / ws) * strength;
    return true;
  };
}
