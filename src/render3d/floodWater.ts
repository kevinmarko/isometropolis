/**
 * Pure geometry/layout helpers for seamless, slope-hugging 3D standing floodwater tiles.
 */
import type { Tile } from '../types.ts';
import { isWaterTile } from './coords3d.ts';

export interface FloodTileLayout {
  y: number;
  nx: number;
  ny: number;
  nz: number;
  sx: number;
  sz: number;
  /** Cardinal neighbor connectivity [west, east, north, south] in {0, 1}. */
  neighbors: [number, number, number, number];
  /** Cardinal ocean/river neighbor flags [west, east, north, south] in {0, 1} for soft coastal feathering. */
  waterNeighbors: [number, number, number, number];
  /** Diagonal neighbor connectivity [nw, ne, sw, se] in {0, 1} for L-shaped corner blending. */
  corners: [number, number, number, number];
}

function isSeaOrCanalZero(t: Tile | undefined | null): boolean {
  return Boolean(t && (isWaterTile(t) || (t.structure === 'canal' && t.elevation === 0)));
}

export function isFloodConnectedTile(t: Tile | undefined | null): boolean {
  return Boolean(t && ((t.floodTimer ?? 0) > 0 || isSeaOrCanalZero(t)));
}

const SAMPLE_EPS = 0.05;
const SAMPLE_SPAN = 1 - SAMPLE_EPS * 2;

export function computeFloodTileLayout(
  tiles: readonly (readonly Tile[])[],
  tx: number,
  ty: number,
  sampleHeight: (x: number, z: number) => number
): FloodTileLayout {
  const tw = tiles[ty]?.[tx - 1];
  const te = tiles[ty]?.[tx + 1];
  const tn = tiles[ty - 1]?.[tx];
  const ts = tiles[ty + 1]?.[tx];

  const w = isFloodConnectedTile(tw) ? 1 : 0;
  const e = isFloodConnectedTile(te) ? 1 : 0;
  const n = isFloodConnectedTile(tn) ? 1 : 0;
  const s = isFloodConnectedTile(ts) ? 1 : 0;

  const ww = isSeaOrCanalZero(tw) ? 1 : 0;
  const we = isSeaOrCanalZero(te) ? 1 : 0;
  const wn = isSeaOrCanalZero(tn) ? 1 : 0;
  const ws = isSeaOrCanalZero(ts) ? 1 : 0;

  const nw = isFloodConnectedTile(tiles[ty - 1]?.[tx - 1]) ? 1 : 0;
  const ne = isFloodConnectedTile(tiles[ty - 1]?.[tx + 1]) ? 1 : 0;
  const sw = isFloodConnectedTile(tiles[ty + 1]?.[tx - 1]) ? 1 : 0;
  const se = isFloodConnectedTile(tiles[ty + 1]?.[tx + 1]) ? 1 : 0;

  const hC = sampleHeight(tx + 0.5, ty + 0.5);
  const hW = sampleHeight(tx + SAMPLE_EPS, ty + 0.5);
  const hE = sampleHeight(tx + 1 - SAMPLE_EPS, ty + 0.5);
  const hN = sampleHeight(tx + 0.5, ty + SAMPLE_EPS);
  const hS = sampleHeight(tx + 0.5, ty + 1 - SAMPLE_EPS);

  const dhdx = (hE - hW) / SAMPLE_SPAN;
  const dhdz = (hS - hN) / SAMPLE_SPAN;
  const len = Math.hypot(-dhdx, 1, -dhdz) || 1;
  const nx = -dhdx / len;
  const ny = 1 / len;
  const nz = -dhdz / len;

  const sx = Math.min(1.45, Math.hypot(1, dhdx));
  const sz = Math.min(1.45, Math.hypot(1, dhdz));
  const roadLift = tiles[ty]?.[tx]?.structure === 'road' ? 0.004 : 0;
  const y = hC + 0.026 + roadLift + Math.min(0.035, (Math.abs(dhdx) + Math.abs(dhdz)) * 0.04);

  return {
    y,
    nx,
    ny,
    nz,
    sx,
    sz,
    neighbors: [w, e, n, s],
    waterNeighbors: [ww, we, wn, ws],
    corners: [nw, ne, sw, se],
  };
}
