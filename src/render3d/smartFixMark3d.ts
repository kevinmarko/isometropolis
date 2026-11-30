/**
 * 3D Smart Fix mark: the amber `area` / pulsing cyan `spot` outline, draped on the ground (or road deck) inside the
 * three.js scene so buildings in front of it occlude it, instead of the 2D canvas painting it over their facades.
 * A second, faint `depthTest:false` pass keeps a hidden spot readable as "behind that building".
 *
 * Tile (x,y) maps to world (x, z=y) in tile units. Tune: FILL_SUB (drape resolution), LINE_W, GHOST_FILL / GHOST_LINE.
 */
import * as THREE from 'three';
import type { Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { SmartFixMark } from '../render/sprites.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import { TERRAIN_LIFT, isOverlayRoadTile, roadHeight } from './overlays3d.ts';

/** Sub-cells per tile edge used to drape the fill over uneven ground. */
export const FILL_SUB = 2;
/** Outline ribbon width in tile units (drawn just inside the set's outer edge). */
export const LINE_W = 0.06;
/** Extra lift of the outline over the fill so the two never z-fight. */
export const LINE_LIFT = 0.006;
/** Hidden-pass strength relative to the visible pass. */
export const GHOST_FILL = 0.18;
export const GHOST_LINE = 0.35;
/** The spot is where to act, so its see-through copy stays strong enough to find behind a tower. */
export const GHOST_SPOT_FILL = 0.45;
export const GHOST_SPOT_LINE = 0.7;

/** Height sampler: world (x,z) inside tile (tx,ty) -> world Y, already including the drape lift. */
export type MarkHeightSampler = (x: number, z: number, tx: number, ty: number) => number;

export interface MarkLayerGeometry {
  fillPositions: number[];
  fillIndices: number[];
  linePositions: number[];
  lineIndices: number[];
  /** Number of outer tile edges outlined (interior shared edges excluded). */
  edgeCount: number;
  tileCount: number;
}

export interface SmartFixGeometry {
  area: MarkLayerGeometry;
  spot: MarkLayerGeometry;
}

/** Edge directions: north (-z), east (+x), south (+z), west (-x). */
const NEIGHBOURS: readonly [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function parseKey(k: string): [number, number] | null {
  const i = k.indexOf(',');
  if (i < 0) return null;
  const x = Number(k.slice(0, i));
  const y = Number(k.slice(i + 1));
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

/** Tile edges of `set` that face a tile outside the set (the outline), as tile + direction index. */
export function outerEdges(set: ReadonlySet<string>): { x: number; y: number; dir: number }[] {
  const out: { x: number; y: number; dir: number }[] = [];
  for (const k of set) {
    const p = parseKey(k);
    if (!p) continue;
    for (let d = 0; d < 4; d++) {
      const [dx, dy] = NEIGHBOURS[d];
      if (!set.has(`${p[0] + dx},${p[1] + dy}`)) out.push({ x: p[0], y: p[1], dir: d });
    }
  }
  return out;
}

function emptyLayer(): MarkLayerGeometry {
  return { fillPositions: [], fillIndices: [], linePositions: [], lineIndices: [], edgeCount: 0, tileCount: 0 };
}

function buildLayer(set: ReadonlySet<string>, exclude: ReadonlySet<string> | null, h: MarkHeightSampler): MarkLayerGeometry {
  const g = emptyLayer();
  for (const k of set) {
    if (exclude?.has(k)) continue; // a tile in both is drawn as spot only (as in 2D)
    const p = parseKey(k);
    if (!p) continue;
    const [tx, ty] = p;
    g.tileCount++;
    const n = FILL_SUB + 1;
    const base = g.fillPositions.length / 3;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = tx + i / FILL_SUB;
        const z = ty + j / FILL_SUB;
        g.fillPositions.push(x, h(x, z, tx, ty), z);
      }
    }
    for (let j = 0; j < FILL_SUB; j++) {
      for (let i = 0; i < FILL_SUB; i++) {
        const a = base + j * n + i;
        g.fillIndices.push(a, a + n, a + n + 1, a, a + n + 1, a + 1);
      }
    }
  }
  // Outline: a thin ribbon along each outer edge, inset into the tile.
  for (const e of outerEdges(set)) {
    if (exclude?.has(`${e.x},${e.y}`)) continue;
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
  return g;
}

/** Pure geometry builder: no three.js objects or WebGL needed. */
export function buildSmartFixGeometry(mark: SmartFixMark | null, h: MarkHeightSampler): SmartFixGeometry {
  if (!mark || (mark.area.size === 0 && mark.spot.size === 0)) return { area: emptyLayer(), spot: emptyLayer() };
  return {
    // As in drawSmartFixMark: a tile in both sets draws as spot, and each set outlines its own outer edges.
    area: buildLayer(mark.area, mark.spot, h),
    spot: buildLayer(mark.spot, null, h),
  };
}

interface Pass {
  fill: THREE.Mesh;
  line: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
  lineMat: THREE.MeshBasicMaterial;
}

function makePass(color: number, ghost: boolean, order: number): Pass {
  const common = {
    color,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: !ghost,
    fog: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
  };
  const fillMat = new THREE.MeshBasicMaterial({ ...common, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const lineMat = new THREE.MeshBasicMaterial({ ...common, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const fill = new THREE.Mesh(new THREE.BufferGeometry(), fillMat);
  const line = new THREE.Mesh(new THREE.BufferGeometry(), lineMat);
  fill.renderOrder = order;
  line.renderOrder = order + 1;
  for (const m of [fill, line]) {
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.name = 'overlay-smart-fix';
  }
  return { fill, line, fillMat, lineMat };
}

function toGeometry(positions: number[], indices: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  g.setIndex(indices);
  return g;
}

const SPOT_COLOR = 0x22d3ee;
const AREA_COLOR = 0xfbbf24;

export class SmartFixMark3D {
  public readonly group = new THREE.Group();
  /** [ghost (depthTest off), solid (depthTest on)] per kind. */
  private readonly passes: { spot: Pass[]; area: Pass[] };
  private current: SmartFixMark | null = null;
  private hasSpot = false;
  private hasArea = false;

  constructor(scene: THREE.Scene) {
    this.group.name = 'smart-fix-mark-3d';
    this.group.visible = false;
    this.passes = {
      area: [makePass(AREA_COLOR, true, 30), makePass(AREA_COLOR, false, 32)],
      spot: [makePass(SPOT_COLOR, true, 34), makePass(SPOT_COLOR, false, 36)],
    };
    for (const p of [...this.passes.area, ...this.passes.spot]) this.group.add(p.fill, p.line);
    scene.add(this.group);
  }

  /** True while there is a mark to show. */
  public get active(): boolean {
    return this.hasArea || this.hasSpot;
  }

  /** Rebuilds geometry only when the mark object changes (identity). Pass null to clear. */
  public set(mark: SmartFixMark | null, tiles: Tile[][], mesh: TerrainMeshCache): void {
    if (mark === this.current) return;
    this.current = mark;
    const sampler: MarkHeightSampler = (x, z, tx, ty) => {
      const t = tiles[ty]?.[tx];
      if (t && isOverlayRoadTile(t)) return roadHeight(mesh, tiles, t, x, z);
      return terrainSurfaceHeightAt(mesh, tiles, x, z) + TERRAIN_LIFT;
    };
    const geo = buildSmartFixGeometry(mark, sampler);
    this.apply(this.passes.area, geo.area);
    this.apply(this.passes.spot, geo.spot);
    this.hasArea = geo.area.tileCount > 0;
    this.hasSpot = geo.spot.tileCount > 0;
    this.group.visible = this.active;
  }

  private apply(passes: Pass[], g: MarkLayerGeometry): void {
    for (const p of passes) {
      p.fill.geometry.dispose();
      p.line.geometry.dispose();
      p.fill.geometry = toGeometry(g.fillPositions, g.fillIndices);
      p.line.geometry = toGeometry(g.linePositions, g.lineIndices);
    }
  }

  /** Per-frame pulse; matches the 2D alphas (cyan 0.18 + 0.22 * pulse, amber 0.12). */
  public update(timeSec: number): void {
    if (!this.active) return;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4);
    const [aGhost, aSolid] = this.passes.area;
    const [sGhost, sSolid] = this.passes.spot;
    aSolid.fillMat.opacity = 0.12;
    aSolid.lineMat.opacity = 0.95;
    aGhost.fillMat.opacity = 0.12 * GHOST_FILL;
    aGhost.lineMat.opacity = 0.95 * GHOST_LINE;
    const sf = 0.18 + 0.22 * pulse;
    const sl = 0.8 + 0.2 * pulse;
    sSolid.fillMat.opacity = sf;
    sSolid.lineMat.opacity = sl;
    sGhost.fillMat.opacity = sf * GHOST_SPOT_FILL;
    sGhost.lineMat.opacity = sl * GHOST_SPOT_LINE;
  }

  public dispose(): void {
    for (const p of [...this.passes.area, ...this.passes.spot]) {
      p.fill.geometry.dispose();
      p.line.geometry.dispose();
      p.fillMat.dispose();
      p.lineMat.dispose();
    }
    this.group.removeFromParent();
  }
}
