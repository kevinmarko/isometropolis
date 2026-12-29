/**
 * 3D stamp ghost for Blueprints: while the player holds a blueprint over the map (or drags out an area to capture),
 * every tile it covers is painted on the ground, hugging hills and road decks, hidden behind buildings in front of
 * it: green where the stamp can be built, red where it is blocked, pale blue where the tile already matches, cyan
 * for a capture selection. Built with the `add-3d-overlay` recipe (see `smartFixMark3d.ts`, which this follows).
 *
 * Tile (x, y) maps to world (x, z = y) in tile units. Tune: FILL_SUB / LINE_W / LINE_LIFT (shared with Smart Fix),
 * GHOST_COLORS, SOLID_FILL_OPACITY.
 */
import * as THREE from 'three';
import type { Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WATER_Y } from './coords3d.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import { TERRAIN_LIFT, isOverlayRoadTile, roadHeight } from './overlays3d.ts';
import { FILL_SUB, LINE_LIFT, LINE_W, outerEdges, type MarkHeightSampler } from './smartFixMark3d.ts';

export type GhostState =
  | 'ok'
  | 'blocked'
  | 'noop'
  | 'select'
  | 'draft_road'
  | 'draft_transit'
  | 'draft_zone'
  | 'draft_district'
  | 'draft_building';

export interface GhostTile {
  x: number;
  y: number;
  state: GhostState;
}

export interface GhostInput {
  tiles: GhostTile[];
  /** The whole stamp rectangle, outlined even where the blueprint has gaps. */
  outline: { x: number; y: number; w: number; h: number } | null;
}

export interface GhostGeometry {
  fillPositions: number[];
  /** r, g, b per vertex, 0..1. */
  fillColors: number[];
  fillIndices: number[];
  linePositions: number[];
  lineIndices: number[];
  tileCount: number;
  edgeCount: number;
  okCount: number;
  blockedCount: number;
}

/** Per-state tint (true linear 0..1 for SRGBColorSpace output without tone mapping). */
export const GHOST_COLORS: Record<GhostState, readonly [number, number, number]> = {
  ok: [0.03, 0.52, 0.11],
  blocked: [0.75, 0.04, 0.04],
  noop: [0.16, 0.48, 0.94],
  select: [0.02, 0.46, 0.72],
  draft_road: [0.22, 0.78, 0.96],
  draft_transit: [0.68, 0.44, 0.98],
  draft_zone: [0.24, 0.86, 0.56],
  draft_district: [0.96, 0.76, 0.22],
  draft_building: [0.45, 0.85, 0.98],
};
export const SOLID_FILL_OPACITY = 0.46;
export const SOLID_LINE_OPACITY = 0.95;
/** The see-through pass (shows the ghost behind a building) relative to the solid pass. */
export const HIDDEN_FACTOR = 0.45;

function emptyGeometry(): GhostGeometry {
  return {
    fillPositions: [],
    fillColors: [],
    fillIndices: [],
    linePositions: [],
    lineIndices: [],
    tileCount: 0,
    edgeCount: 0,
    okCount: 0,
    blockedCount: 0,
  };
}

/** Pure geometry builder: no three.js objects or WebGL needed. */
export function buildBlueprintGhostGeometry(input: GhostInput | null, h: MarkHeightSampler): GhostGeometry {
  const g = emptyGeometry();
  if (!input || (input.tiles.length === 0 && !input.outline)) return g;
  const n = FILL_SUB + 1;
  const seen = new Set<string>();
  for (const t of input.tiles) {
    const key = `${t.x},${t.y}`;
    if (seen.has(key)) continue; // a tile drawn twice would z-fight itself
    seen.add(key);
    g.tileCount++;
    if (t.state === 'ok') g.okCount++;
    if (t.state === 'blocked') g.blockedCount++;
    const [r, gg, b] = GHOST_COLORS[t.state];
    const base = g.fillPositions.length / 3;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = t.x + i / FILL_SUB;
        const z = t.y + j / FILL_SUB;
        g.fillPositions.push(x, h(x, z, t.x, t.y), z);
        g.fillColors.push(r, gg, b);
      }
    }
    for (let j = 0; j < FILL_SUB; j++) {
      for (let i = 0; i < FILL_SUB; i++) {
        const a = base + j * n + i;
        g.fillIndices.push(a, a + n, a + n + 1, a, a + n + 1, a + 1);
      }
    }
  }
  // Outline: the stamp rectangle (plus any separate 'select' source footprint), else the outer edge of the painted tiles.
  const outlineSets: Set<string>[] = [];
  if (input.outline) {
    const destSet = new Set<string>();
    const o = input.outline;
    for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) destSet.add(`${x},${y}`);
    outlineSets.push(destSet);
    const selectSet = new Set<string>();
    for (const t of input.tiles) {
      if (t.state === 'select') selectSet.add(`${t.x},${t.y}`);
    }
    if (selectSet.size > 0) outlineSets.push(selectSet);
  } else {
    outlineSets.push(seen);
  }
  for (const outlineSet of outlineSets) {
    for (const e of outerEdges(outlineSet)) {
      g.edgeCount++;
      const { x, y, dir } = e;
      let ax: number, az: number, bx: number, bz: number, nx: number, nz: number;
      if (dir === 0) { ax = x; az = y; bx = x + 1; bz = y; nx = 0; nz = 1; }
      else if (dir === 1) { ax = x + 1; az = y; bx = x + 1; bz = y + 1; nx = -1; nz = 0; }
      else if (dir === 2) { ax = x; az = y + 1; bx = x + 1; bz = y + 1; nx = 0; nz = -1; }
      else { ax = x; az = y; bx = x; bz = y + 1; nx = 1; nz = 0; }
      for (let s = 0; s < FILL_SUB; s++) {
        const x0 = ax + ((bx - ax) * s) / FILL_SUB, z0 = az + ((bz - az) * s) / FILL_SUB;
        const x1 = ax + ((bx - ax) * (s + 1)) / FILL_SUB, z1 = az + ((bz - az) * (s + 1)) / FILL_SUB;
        const i0 = g.linePositions.length / 3;
        const pts: [number, number][] = [[x0, z0], [x1, z1], [x1 + nx * LINE_W, z1 + nz * LINE_W], [x0 + nx * LINE_W, z0 + nz * LINE_W]];
        for (const [px, pz] of pts) g.linePositions.push(px, h(px, pz, x, y) + LINE_LIFT, pz);
        g.lineIndices.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
      }
    }
  }
  return g;
}

interface Pass {
  fill: THREE.Mesh;
  line: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
  lineMat: THREE.MeshBasicMaterial;
}

function makePass(ghost: boolean, order: number): Pass {
  const common = {
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: !ghost,
    fog: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
  };
  const fillMat = new THREE.MeshBasicMaterial({ ...common, vertexColors: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const lineMat = new THREE.MeshBasicMaterial({ ...common, color: 0xf8fafc, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const fill = new THREE.Mesh(new THREE.BufferGeometry(), fillMat);
  const line = new THREE.Mesh(new THREE.BufferGeometry(), lineMat);
  fill.renderOrder = order;
  line.renderOrder = order + 1;
  for (const m of [fill, line]) {
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.name = 'overlay-blueprint-ghost';
  }
  return { fill, line, fillMat, lineMat };
}

export class BlueprintGhost3D {
  public readonly group = new THREE.Group();
  /** [see-through (depthTest off), solid (depthTest on)]. */
  private readonly passes: Pass[];
  private current: GhostInput | null = null;
  private hasTiles = false;

  constructor(scene: THREE.Scene, renderOrderOffset = 0) {
    this.group.name = 'blueprint-ghost-3d';
    this.group.visible = false;
    this.passes = [makePass(true, 40 + renderOrderOffset), makePass(false, 42 + renderOrderOffset)];
    for (const p of this.passes) this.group.add(p.fill, p.line);
    scene.add(this.group);
  }

  /** True while there is a ghost to show. */
  public get active(): boolean {
    return this.hasTiles;
  }

  /** Rebuilds geometry only when the input object changes (identity). Pass null to clear. */
  public set(input: GhostInput | null, tiles: Tile[][], mesh: TerrainMeshCache): void {
    if (input === this.current) return;
    this.current = input;
    const sampler: MarkHeightSampler = (x, z, tx, ty) => {
      const t = tiles[ty]?.[tx];
      if (t && isOverlayRoadTile(t)) return roadHeight(mesh, tiles, t, x, z);
      return Math.max(terrainSurfaceHeightAt(mesh, tiles, x, z), WATER_Y + 0.015) + TERRAIN_LIFT;
    };
    const g = buildBlueprintGhostGeometry(input, sampler);
    for (const p of this.passes) {
      p.fill.geometry.dispose();
      p.line.geometry.dispose();
      const fillGeo = new THREE.BufferGeometry();
      fillGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.fillPositions), 3));
      fillGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.fillColors), 3));
      fillGeo.setIndex(g.fillIndices);
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.linePositions), 3));
      lineGeo.setIndex(g.lineIndices);
      p.fill.geometry = fillGeo;
      p.line.geometry = lineGeo;
    }
    this.hasTiles = g.tileCount > 0;
    this.group.visible = this.hasTiles;
  }

  /** Gentle pulse so the ghost reads as "not built yet". */
  public update(timeSec: number): void {
    if (!this.hasTiles) return;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.2);
    const fill = SOLID_FILL_OPACITY * (0.82 + 0.18 * pulse);
    const [hidden, solid] = this.passes;
    solid.fillMat.opacity = fill;
    solid.lineMat.opacity = SOLID_LINE_OPACITY;
    hidden.fillMat.opacity = fill * HIDDEN_FACTOR;
    hidden.lineMat.opacity = SOLID_LINE_OPACITY * HIDDEN_FACTOR;
  }

  public dispose(): void {
    for (const p of this.passes) {
      p.fill.geometry.dispose();
      p.line.geometry.dispose();
      p.fillMat.dispose();
      p.lineMat.dispose();
    }
    this.group.removeFromParent();
  }
}
