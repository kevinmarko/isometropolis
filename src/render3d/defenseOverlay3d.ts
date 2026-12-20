/**
 * 3D "Defense" data overlay: tints the player's own land by how good it is to defend, draped on the real terrain
 * inside the three.js scene so buildings in front of it hide it.
 *   amber = narrow pass (chokepoint), green = high ground (elevation 2+), teal = forest cover.
 * Amber wins over green and teal; other civs' land, unowned land and water get no tint.
 *
 * One merged vertex-coloured mesh (RGBA per vertex), rebuilt only for a window around the camera and only when the
 * map version, the viewer's civ or the window changes (throttled), never per frame and never over all 65k tiles.
 * Tile (x,y) maps to world (x, z=y) in tile units. Tune: DEFENSE_SUB, DEFENSE_RADIUS, DEFENSE_COLORS.
 */
import * as THREE from 'three';
import type { Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHOKEPOINT_MIN_SCORE } from '../sim/war/terrainCombatConfig.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import { TERRAIN_LIFT, isOverlayRoadTile, roadHeight } from './overlays3d.ts';

/** Sub-cells per tile edge so the tint bends over slopes. */
export const DEFENSE_SUB = 2;
/** Half-size, in tiles, of the square around the camera that is tinted. */
export const DEFENSE_RADIUS = 48;
/** Rebuild when the camera has moved this many tiles from the window's centre. */
export const DEFENSE_RECENTRE = 16;
/** Fewest seconds between rebuilds caused by the map changing (not by the camera or the viewer changing). */
export const DEFENSE_VERSION_MIN_SEC = 1.5;
/** Elevation at which land counts as high ground. */
export const HIGH_GROUND_ELEVATION = 2;
/** Draw order: above the Smart Fix mark (30-37). */
const RENDER_ORDER = 40;

export type Rgba = [number, number, number, number];

export const DEFENSE_COLORS = {
  chokepoint: [1.0, 0.72, 0.1, 0.55] as Rgba,
  highGround: [0.2, 0.82, 0.36, 0.42] as Rgba,
  forest: [0.1, 0.7, 0.72, 0.42] as Rgba,
} as const;

/** RGBA 0..1 for a tile on the Defense overlay, or null for no tint. `playerCivId` is the viewer's civ. */
export function defenseOverlayColor(tile: Tile, choke: number, playerCivId: number | null): Rgba | null {
  if (playerCivId === null || tile.ownerCivId !== playerCivId) return null;
  if (tile.terrain === 'water' || tile.terrain === 'deep_water' || tile.terrain === 'lava') return null;
  if (choke >= CHOKEPOINT_MIN_SCORE) return [...DEFENSE_COLORS.chokepoint];
  if (tile.elevation >= HIGH_GROUND_ELEVATION) return [...DEFENSE_COLORS.highGround];
  if (tile.terrain === 'forest') return [...DEFENSE_COLORS.forest];
  return null;
}

/** Height sampler: world (x,z) inside tile (tx,ty) -> world Y, already including the drape lift. */
export type DefenseHeightSampler = (x: number, z: number, tx: number, ty: number) => number;

export interface DefenseWindow {
  x0: number;
  y0: number;
  /** Exclusive. */
  x1: number;
  /** Exclusive. */
  y1: number;
}

export interface DefenseOverlayGeometry {
  positions: number[];
  /** RGBA per vertex. */
  colors: number[];
  indices: number[];
  tileCount: number;
}

/** The square of tiles within DEFENSE_RADIUS of a camera look point, clamped to the map. */
export function defenseWindowAround(lookX: number, lookY: number, mapW: number, mapH: number, radius = DEFENSE_RADIUS): DefenseWindow {
  return {
    x0: Math.max(0, Math.floor(lookX - radius)),
    y0: Math.max(0, Math.floor(lookY - radius)),
    x1: Math.min(mapW, Math.ceil(lookX + radius)),
    y1: Math.min(mapH, Math.ceil(lookY + radius)),
  };
}

/** Pure geometry builder: no three.js objects or WebGL needed. Only tiles inside `window` (default: all) are scanned. */
export function buildDefenseOverlayGeometry(
  tiles: Tile[][],
  playerCivId: number | null,
  chokeOf: (x: number, y: number) => number,
  window: DefenseWindow | undefined,
  h: DefenseHeightSampler
): DefenseOverlayGeometry {
  const g: DefenseOverlayGeometry = { positions: [], colors: [], indices: [], tileCount: 0 };
  if (playerCivId === null) return g;
  const rows = tiles.length;
  const cols = tiles[0]?.length ?? 0;
  const x0 = Math.max(0, window?.x0 ?? 0);
  const y0 = Math.max(0, window?.y0 ?? 0);
  const x1 = Math.min(cols, window?.x1 ?? cols);
  const y1 = Math.min(rows, window?.y1 ?? rows);
  const n = DEFENSE_SUB + 1;
  for (let ty = y0; ty < y1; ty++) {
    const row = tiles[ty];
    for (let tx = x0; tx < x1; tx++) {
      const t = row[tx];
      // Cheap ownership test first so the chokepoint lookup only runs for tiles that can be drawn.
      if (!t || t.ownerCivId !== playerCivId) continue;
      const c = defenseOverlayColor(t, chokeOf(tx, ty), playerCivId);
      if (!c) continue;
      g.tileCount++;
      const base = g.positions.length / 3;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const x = tx + i / DEFENSE_SUB;
          const z = ty + j / DEFENSE_SUB;
          g.positions.push(x, h(x, z, tx, ty), z);
          g.colors.push(c[0], c[1], c[2], c[3]);
        }
      }
      for (let j = 0; j < DEFENSE_SUB; j++) {
        for (let i = 0; i < DEFENSE_SUB; i++) {
          const a = base + j * n + i;
          g.indices.push(a, a + n, a + n + 1, a, a + n + 1, a + 1);
        }
      }
    }
  }
  return g;
}

export class DefenseOverlay3D {
  public readonly group = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private shown = false;
  private hasTiles = false;
  private builtVersion = -1;
  private builtCiv: number | null | undefined = undefined;
  private builtWindow: DefenseWindow | null = null;
  private builtCx = 0;
  private builtCy = 0;
  private lastBuildSec = -Infinity;
  private dirty = true;

  constructor(scene: THREE.Scene) {
    this.group.name = 'defense-overlay-3d';
    this.group.visible = false;
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.name = 'overlay-defense';
    this.group.add(this.mesh);
    scene.add(this.group);
  }

  /** True while the overlay is switched on and has something to show. */
  public get active(): boolean {
    return this.shown && this.hasTiles;
  }

  /** Switch the overlay on or off. Turning it on forces a fresh build on the next `set`. */
  public setVisible(on: boolean): void {
    if (on && !this.shown) this.dirty = true;
    this.shown = on;
    this.group.visible = this.active;
  }

  /** Forget the built tint so the next `set` rebuilds (e.g. after loading a save). */
  public invalidate(): void {
    this.dirty = true;
  }

  /**
   * Call each frame while visible. Rebuilds only when the viewer's civ changed, the camera left the built window, or
   * the map version moved on (at most every DEFENSE_VERSION_MIN_SEC); otherwise it costs nothing.
   * `chokeOf` is e.g. `(x, y) => chokepointScore(state, x, y)`; `lookX/lookY` is the camera look point in tile units.
   */
  public set(
    tiles: Tile[][],
    mesh: TerrainMeshCache,
    playerCivId: number | null,
    version: number,
    chokeOf: (x: number, y: number) => number,
    lookX: number,
    lookY: number,
    nowSec: number
  ): void {
    if (!this.shown) return;
    const moved = Math.abs(lookX - this.builtCx) > DEFENSE_RECENTRE || Math.abs(lookY - this.builtCy) > DEFENSE_RECENTRE;
    const civChanged = playerCivId !== this.builtCiv;
    const versionChanged = version !== this.builtVersion && nowSec - this.lastBuildSec >= DEFENSE_VERSION_MIN_SEC;
    if (!(this.dirty || civChanged || moved || versionChanged)) return;
    // Moving the camera after the first build still waits a moment so a fast pan does not rebuild every frame.
    if (!this.dirty && !civChanged && nowSec - this.lastBuildSec < 0.25) return;

    const sampler: DefenseHeightSampler = (x, z, tx, ty) => {
      const t = tiles[ty]?.[tx];
      if (t && isOverlayRoadTile(t)) return roadHeight(mesh, tiles, t, x, z);
      return terrainSurfaceHeightAt(mesh, tiles, x, z) + TERRAIN_LIFT;
    };
    const win = defenseWindowAround(lookX, lookY, tiles[0]?.length ?? 0, tiles.length);
    const geo = buildDefenseOverlayGeometry(tiles, playerCivId, chokeOf, win, sampler);
    this.apply(geo);
    this.builtVersion = version;
    this.builtCiv = playerCivId;
    this.builtWindow = win;
    this.builtCx = lookX;
    this.builtCy = lookY;
    this.lastBuildSec = nowSec;
    this.dirty = false;
    this.hasTiles = geo.tileCount > 0;
    this.group.visible = this.active;
  }

  /** The tile window the current tint covers (for debugging / tests). */
  public get window(): DefenseWindow | null {
    return this.builtWindow;
  }

  private apply(g: DefenseOverlayGeometry): void {
    this.mesh.geometry.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.positions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.colors), 4));
    geo.setIndex(g.indices);
    this.mesh.geometry = geo;
  }

  /** Per-frame: a slow breathing so the tint reads as an overlay, not terrain paint. */
  public update(timeSec: number): void {
    if (!this.active) return;
    this.material.opacity = 0.88 + 0.12 * Math.sin(timeSec * 2.2);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}
