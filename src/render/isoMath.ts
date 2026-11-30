import {
  CameraRotation,
  CameraState,
  ELEVATION_PX,
  MAP_SIZE,
  TILE_H,
  TILE_W,
  Tile,
} from '../types.ts';
import type { TerrainMeshCache, ViewTileCorners } from './terrainMesh.ts';

/**
 * Optional override for the view-space corner heights (in elevation levels) used by picking.
 * The 3D renderer exaggerates natural relief (terrainField liftRelief), so it supplies the rendered
 * surface heights here; the 2D renderer leaves it undefined and the linear mesh corners are used.
 */
/** Ground corners plus, for tiles carrying a raised deck (bridge, elevated highway/rail, ramp), the drawn deck-top corners. */
export type PickTileCorners = ViewTileCorners & { deck?: { hN: number; hE: number; hS: number; hW: number } };
export type ViewCornerProvider = (tiles: Tile[][], tx: number, ty: number, rot: CameraRotation) => PickTileCorners;

export const MIN_ZOOM = 0.13;
export const MAX_ZOOM = 2.8;
/** The 3D renderer can zoom in far closer (street level: a car ~65 px long) than the 2D sprite renderer. */
export const MAX_ZOOM_3D = 12;
let zoomCeiling = MAX_ZOOM;

/** Picks the closest zoom allowed: MAX_ZOOM_3D while the 3D renderer is active, else MAX_ZOOM. */
export function setCloseZoomAllowed(allowed: boolean): void {
  zoomCeiling = allowed ? MAX_ZOOM_3D : MAX_ZOOM;
}

export function inBounds(tx: number, ty: number): boolean {
  return tx >= 0 && ty >= 0 && tx < MAP_SIZE && ty < MAP_SIZE;
}

export function getCameraRotation(cam?: Pick<CameraState, 'rotation'> | null): CameraRotation {
  const r = cam?.rotation ?? 0;
  return (((r % 4) + 4) % 4) as CameraRotation;
}

/**
 * Maps world grid coordinates (tx, ty) — where integer (ix, iy) is a tile index in [0..MAP_SIZE-1] —
 * into rotated view-grid coordinates (rx, ry) for 90° clockwise camera rotations 0..3.
 */
export function rotateGridCoord(
  tx: number,
  ty: number,
  rotation: CameraRotation = 0
): { rx: number; ry: number } {
  const maxIdx = MAP_SIZE - 1;
  if (rotation === 1) {
    return { rx: maxIdx - ty, ry: tx };
  }
  if (rotation === 2) {
    return { rx: maxIdx - tx, ry: maxIdx - ty };
  }
  if (rotation === 3) {
    return { rx: ty, ry: maxIdx - tx };
  }
  return { rx: tx, ry: ty };
}

/**
 * Inverse of rotateGridCoord: maps rotated view-grid tile index (rx, ry) back to world (tx, ty).
 */
export function unrotateTileIndex(
  rx: number,
  ry: number,
  rotation: CameraRotation = 0
): { tx: number; ty: number } {
  const maxIdx = MAP_SIZE - 1;
  if (rotation === 1) {
    return { tx: ry, ty: maxIdx - rx };
  }
  if (rotation === 2) {
    return { tx: maxIdx - rx, ty: maxIdx - ry };
  }
  if (rotation === 3) {
    return { tx: maxIdx - ry, ty: rx };
  }
  return { tx: rx, ty: ry };
}

/**
 * Maps a rotated directional step (du, dv) in view space back to world (dx, dy) neighbor offsets.
 * At rotation=0: +u is +x (East/SE), +v is +y (South/SW).
 */
export function viewStepToWorldDelta(
  du: number,
  dv: number,
  rotation: CameraRotation = 0
): { dx: number; dy: number } {
  if (rotation === 1) {
    return { dx: dv, dy: -du };
  }
  if (rotation === 2) {
    return { dx: -du, dy: -dv };
  }
  if (rotation === 3) {
    return { dx: -dv, dy: du };
  }
  return { dx: du, dy: dv };
}

export function tileToWorld(
  tx: number,
  ty: number,
  rotation: CameraRotation = 0
): { x: number; y: number } {
  const { rx, ry } = rotateGridCoord(tx, ty, rotation);
  return {
    x: (rx - ry) * (TILE_W / 2),
    y: (rx + ry) * (TILE_H / 2),
  };
}

export function tileToScreen(
  tx: number,
  ty: number,
  cam: CameraState,
  viewportW: number,
  viewportH: number
): { x: number; y: number } {
  const rot = getCameraRotation(cam);
  const world = tileToWorld(tx, ty, rot);
  return {
    x: (world.x - cam.x) * cam.zoom + viewportW / 2,
    y: (world.y - cam.y) * cam.zoom + viewportH / 2,
  };
}

export function tileToScreenElevated(
  tx: number,
  ty: number,
  elevation: number,
  cam: CameraState,
  viewportW: number,
  viewportH: number
): { x: number; y: number } {
  const base = tileToScreen(tx, ty, cam, viewportW, viewportH);
  return {
    x: base.x,
    y: base.y - elevation * ELEVATION_PX * cam.zoom,
  };
}

export function screenToTile(
  sx: number,
  sy: number,
  cam: CameraState,
  viewportW: number,
  viewportH: number
): { tx: number; ty: number } {
  const rot = getCameraRotation(cam);
  const isoX = (sx - viewportW / 2) / cam.zoom + cam.x;
  const isoY = (sy - viewportH / 2) / cam.zoom + cam.y;
  const a = isoX / (TILE_W / 2);
  const b = isoY / (TILE_H / 2);
  const rx = Math.floor((a + b) / 2);
  const ry = Math.floor((b - a) / 2);
  return unrotateTileIndex(rx, ry, rot);
}

function pointInTri(
  px: number,
  py: number,
  a: [number, number],
  b: [number, number],
  c: [number, number]
): boolean {
  const s1 = (px - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (py - b[1]);
  const s2 = (px - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (py - c[1]);
  const s3 = (px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1]);
  const hasNeg = s1 < -0.5 || s2 < -0.5 || s3 < -0.5;
  const hasPos = s1 > 0.5 || s2 > 0.5 || s3 > 0.5;
  return !(hasNeg && hasPos);
}

export function screenToTileElevated(
  sx: number,
  sy: number,
  tiles: Tile[][],
  cam: CameraState,
  viewportW: number,
  viewportH: number,
  mesh?: TerrainMeshCache,
  cornerProvider?: ViewCornerProvider
): { tx: number; ty: number } {
  const rot = getCameraRotation(cam);
  const isoX = (sx - viewportW / 2) / cam.zoom + cam.x;
  const isoY = (sy - viewportH / 2) / cam.zoom + cam.y;
  const a = isoX / (TILE_W / 2);
  const b = isoY / (TILE_H / 2);
  const baseRx = Math.floor((a + b) / 2);
  const baseRy = Math.floor((b - a) / 2);
  const z = cam.zoom;
  const hw = (TILE_W * z) / 2;
  const hh = (TILE_H * z) / 2;

  // Scan candidate tiles front-to-back in rotated view space (descending rx + ry)
  const candidates: Array<{ tile: Tile; depth: number }> = [];
  // Lifted 3D relief can rise well above 4 elevation levels, so scan further down-screen when overridden.
  const reach = cornerProvider ? 6 : 3;
  for (let dry = -1; dry <= reach; dry++) {
    for (let drx = -1; drx <= reach; drx++) {
      const crx = baseRx + drx;
      const cry = baseRy + dry;
      const { tx, ty } = unrotateTileIndex(crx, cry, rot);
      if (inBounds(tx, ty)) {
        candidates.push({ tile: tiles[ty][tx], depth: crx + cry });
      }
    }
  }
  candidates.sort((c1, c2) => c2.depth - c1.depth);

  for (const { tile: t } of candidates) {
    const top = tileToScreenElevated(t.x, t.y, t.elevation, cam, viewportW, viewportH);
    if (mesh) {
      const corners = cornerProvider ? cornerProvider(tiles, t.x, t.y, rot) : mesh.getViewTileCorners(tiles, t.x, t.y, rot);
      const deck = (corners as PickTileCorners).deck;
      if (deck) {
        // A raised deck is drawn above the ground; test its top face first (this tile sorts in front of
        // the tiles behind it that the lifted deck overlaps on screen) so the visible deck wins.
        const dN: [number, number] = [top.x, top.y + (t.elevation - deck.hN) * ELEVATION_PX * z];
        const dE: [number, number] = [top.x + hw, top.y + hh + (t.elevation - deck.hE) * ELEVATION_PX * z];
        const dS: [number, number] = [top.x, top.y + TILE_H * z + (t.elevation - deck.hS) * ELEVATION_PX * z];
        const dW: [number, number] = [top.x - hw, top.y + hh + (t.elevation - deck.hW) * ELEVATION_PX * z];
        const deckHit =
          Math.abs(deck.hN - deck.hS) <= Math.abs(deck.hE - deck.hW)
            ? pointInTri(sx, sy, dN, dE, dS) || pointInTri(sx, sy, dN, dS, dW)
            : pointInTri(sx, sy, dN, dE, dW) || pointInTri(sx, sy, dE, dS, dW);
        if (deckHit) return { tx: t.x, ty: t.y };
      }
      const pN: [number, number] = [top.x, top.y + (t.elevation - corners.hN) * ELEVATION_PX * z];
      const pE: [number, number] = [top.x + hw, top.y + hh + (t.elevation - corners.hE) * ELEVATION_PX * z];
      const pS: [number, number] = [top.x, top.y + TILE_H * z + (t.elevation - corners.hS) * ELEVATION_PX * z];
      const pW: [number, number] = [top.x - hw, top.y + hh + (t.elevation - corners.hW) * ELEVATION_PX * z];
      const hitTop =
        Math.abs(corners.hN - corners.hS) <= Math.abs(corners.hE - corners.hW)
          ? pointInTri(sx, sy, pN, pE, pS) || pointInTri(sx, sy, pN, pS, pW)
          : pointInTri(sx, sy, pN, pE, pW) || pointInTri(sx, sy, pE, pS, pW);
      if (hitTop) return { tx: t.x, ty: t.y };

      const maxH = Math.max(corners.hN, corners.hE, corners.hS, corners.hW);
      const drop = maxH * ELEVATION_PX * z;
      if (maxH > 0 && Math.abs(sx - top.x) <= hw) {
        const wallTopY =
          sx <= top.x
            ? pW[1] + ((sx - pW[0]) / Math.max(1e-6, top.x - pW[0])) * (pS[1] - pW[1])
            : pS[1] + ((sx - top.x) / Math.max(1e-6, pE[0] - top.x)) * (pE[1] - pS[1]);
        if (sy >= wallTopY && sy <= top.y + TILE_H * z + drop) {
          return { tx: t.x, ty: t.y };
        }
      }
      continue;
    }

    const centerX = top.x;
    const centerY = top.y + hh;
    const norm = Math.abs(sx - centerX) / hw + Math.abs(sy - centerY) / hh;
    if (norm <= 1.03) {
      return { tx: t.x, ty: t.y };
    }
    const drop = t.elevation * ELEVATION_PX * z;
    if (
      t.elevation > 0 &&
      Math.abs(sx - centerX) <= hw &&
      sy >= centerY &&
      sy <= top.y + TILE_H * z + drop
    ) {
      return { tx: t.x, ty: t.y };
    }
  }

  return unrotateTileIndex(baseRx, baseRy, rot);
}

export function centerCameraOnTile(cam: CameraState, tx: number, ty: number): void {
  const rot = getCameraRotation(cam);
  const { rx, ry } = rotateGridCoord(tx, ty, rot);
  cam.x = (rx - ry) * (TILE_W / 2);
  cam.y = (rx + ry + 1) * (TILE_H / 2);
}

export function rotateCameraBy(
  cam: CameraState,
  deltaSteps: number,
  tiles: Tile[][],
  viewportW: number,
  viewportH: number,
  mesh?: TerrainMeshCache
): CameraRotation {
  const center = screenToTileElevated(viewportW / 2, viewportH / 2, tiles, cam, viewportW, viewportH, mesh);
  const clampedTx = Math.max(0, Math.min(MAP_SIZE - 1, center.tx));
  const clampedTy = Math.max(0, Math.min(MAP_SIZE - 1, center.ty));
  let elev: number = tiles[clampedTy]?.[clampedTx]?.elevation ?? 0;
  const nextRot = ((((getCameraRotation(cam) + deltaSteps) % 4) + 4) % 4) as CameraRotation;
  if (mesh) {
    const c = mesh.getViewTileCorners(tiles, clampedTx, clampedTy, nextRot);
    elev =
      Math.abs(c.hN - c.hS) <= Math.abs(c.hE - c.hW)
        ? (c.hN + c.hS) * 0.5
        : (c.hE + c.hW) * 0.5;
  }
  cam.rotation = nextRot;
  centerCameraOnTile(cam, clampedTx, clampedTy);
  cam.y -= elev * ELEVATION_PX;
  return nextRot;
}

export function getCompassHeadingLabel(rotation: CameraRotation = 0): {
  short: string;
  full: string;
  degrees: number;
} {
  if (rotation === 1) return { short: 'E', full: 'East-Top (90°)', degrees: 90 };
  if (rotation === 2) return { short: 'S', full: 'South-Top (180°)', degrees: 180 };
  if (rotation === 3) return { short: 'W', full: 'West-Top (270°)', degrees: 270 };
  return { short: 'N', full: 'North-Top (0°)', degrees: 0 };
}

export function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(zoomCeiling, zoom));
}

export interface VisibleViewBounds {
  minRx: number;
  maxRx: number;
  minRy: number;
  maxRy: number;
}

/**
 * Projects all 4 viewport corners into rotated grid space (rx, ry) and pads
 * for max terrain elevation and tall multi-tile skyscrapers so render passes
 * iterate strictly visible tiles instead of all 16,384 cells.
 */
export function computeVisibleViewBounds(
  cam: CameraState,
  viewportW: number,
  viewportH: number,
  pad = 5
): VisibleViewBounds {
  const rot = getCameraRotation(cam);
  const corners = [
    screenToTile(0, 0, cam, viewportW, viewportH),
    screenToTile(viewportW, 0, cam, viewportW, viewportH),
    screenToTile(viewportW, viewportH, cam, viewportW, viewportH),
    screenToTile(0, viewportH, cam, viewportW, viewportH),
  ];
  let minRx = MAP_SIZE - 1;
  let maxRx = 0;
  let minRy = MAP_SIZE - 1;
  let maxRy = 0;
  for (const c of corners) {
    const { rx, ry } = rotateGridCoord(c.tx, c.ty, rot);
    if (rx < minRx) minRx = rx;
    if (rx > maxRx) maxRx = rx;
    if (ry < minRy) minRy = ry;
    if (ry > maxRy) maxRy = ry;
  }
  const extraBot = Math.ceil(pad + 6);
  return {
    minRx: Math.max(0, minRx - pad),
    maxRx: Math.min(MAP_SIZE - 1, maxRx + extraBot),
    minRy: Math.max(0, minRy - pad),
    maxRy: Math.min(MAP_SIZE - 1, maxRy + extraBot),
  };
}

export function zoomAtScreenPoint(
  cam: CameraState,
  nextZoom: number,
  sx: number,
  sy: number,
  viewportW: number,
  viewportH: number
): void {
  const clamped = clampZoom(nextZoom);
  const worldBeforeX = (sx - viewportW / 2) / cam.zoom + cam.x;
  const worldBeforeY = (sy - viewportH / 2) / cam.zoom + cam.y;
  cam.zoom = clamped;
  cam.x = worldBeforeX - (sx - viewportW / 2) / cam.zoom;
  cam.y = worldBeforeY - (sy - viewportH / 2) / cam.zoom;
}
