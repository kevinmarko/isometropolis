/**
 * 3D Industry Freight Links overlay: ground-draped/elevated curved ribbons connecting matched
 * Extractor -> Processor -> Mega-Factory -> Port pairs, color-coded by SupplyChainId.
 *
 * Polished after 3-Art-Director review:
 * - High graceful arcs clearing 1.0-1.4u roofs cleanly (`depthTest: true`).
 * - Distinct high-contrast colors that never vanish into grass or collide with each other.
 * - Deterministic lateral Bezier bow per chain so multi-chain links between nearby hubs never overlap.
 * - Curve-tangent-aligned chevron arrowheads.
 */
import * as THREE from 'three';
import type { FreightLinkEdge, SupplyChainId, Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import { TERRAIN_LIFT, isOverlayRoadTile, roadHeight } from './overlays3d.ts';

export type LinkHeightSampler = (x: number, z: number, tx: number, ty: number) => number;

export const CHAIN_LINK_COLORS: Record<SupplyChainId, number> = {
  food: 0xf59e0b, // warm amber/gold
  timber: 0xc2783e, // warm cedar-copper (distinct from grass!)
  steel_auto: 0x818cf8, // indigo-steel (distinct from cyan!)
  clean_tech: 0x22d3ee, // bright cyan
};

const CHAIN_BOW_SIGN: Record<SupplyChainId, number> = {
  food: -1.0,
  timber: 0.9,
  steel_auto: -0.45,
  clean_tech: 1.35,
};

export interface ChainRibbonGeometry {
  positions: number[];
  indices: number[];
  edgeCount: number;
}

export interface IndustryLinksFilter {
  x?: number;
  y?: number;
  chain?: SupplyChainId;
}

const RIBBON_HALF_W = 0.115;

/** Pure geometry builder returning per-chain ribbon buffers (no three.js objects). */
export function buildIndustryLinksGeometry(
  links: readonly FreightLinkEdge[],
  sampler: LinkHeightSampler,
  filter?: IndustryLinksFilter
): Record<SupplyChainId, ChainRibbonGeometry> {
  const out: Record<SupplyChainId, ChainRibbonGeometry> = {
    food: { positions: [], indices: [], edgeCount: 0 },
    timber: { positions: [], indices: [], edgeCount: 0 },
    steel_auto: { positions: [], indices: [], edgeCount: 0 },
    clean_tech: { positions: [], indices: [], edgeCount: 0 },
  };
  for (let i = 0; i < links.length; i++) {
    const e = links[i];
    if (filter) {
      if (filter.chain && e.chain !== filter.chain) continue;
      if (
        filter.x !== undefined &&
        filter.y !== undefined &&
        !((e.fromX === filter.x && e.fromY === filter.y) || (e.toX === filter.x && e.toY === filter.y))
      ) {
        continue;
      }
    }
    const sx = e.fromX + 0.5;
    const sz = e.fromY + 0.5;
    const ex = e.toX + 0.5;
    const ez = e.toY + 0.5;
    const dx = ex - sx;
    const dz = ez - sz;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const px = nx * RIBBON_HALF_W;
    const pz = nz * RIBBON_HALF_W;
    const g = out[e.chain];
    const base = g.positions.length / 3;
    const segs = Math.max(12, Math.min(28, Math.ceil(len * 1.4)));
    const arcLift = Math.min(1.45, 0.45 + len * 0.08);
    const bow = Math.min(0.9, len * 0.09) * CHAIN_BOW_SIGN[e.chain];

    const evalPt = (t: number): [number, number, number] => {
      const s = Math.sin(t * Math.PI);
      const cx = sx + dx * t + nx * bow * s;
      const cz = sz + dz * t + nz * bow * s;
      const groundY = sampler(cx, cz, Math.floor(cx), Math.floor(cz));
      return [cx, groundY + s * arcLift, cz];
    };

    for (let s = 0; s <= segs; s++) {
      const [cx, y, cz] = evalPt(s / segs);
      g.positions.push(cx - px, y, cz - pz, cx + px, y, cz + pz);
    }
    for (let s = 0; s < segs; s++) {
      const a = base + s * 2;
      g.indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
    // Curve-tangent-aligned chevron arrowhead near 75%
    const [tipX, tipY, tipZ] = evalPt(0.76);
    const [prvX, prvY, prvZ] = evalPt(0.68);
    const tdx = tipX - prvX;
    const tdy = tipY - prvY;
    const tdz = tipZ - prvZ;
    const tlen = Math.hypot(tdx, tdz) || 1;
    const ux = tdx / tlen;
    const uz = tdz / tlen;
    const ax = -uz * RIBBON_HALF_W * 2.15;
    const az = ux * RIBBON_HALF_W * 2.15;
    const tailX = tipX - ux * 0.42;
    const tailY = tipY - tdy * (0.42 / tlen) + 0.03;
    const tailZ = tipZ - uz * 0.42;
    const headBase = g.positions.length / 3;
    g.positions.push(
      tipX, tipY + 0.04, tipZ,
      tailX - ax, tailY, tailZ - az,
      tailX + ax, tailY, tailZ + az
    );
    g.indices.push(headBase, headBase + 1, headBase + 2);
    g.edgeCount++;
  }
  return out;
}

export class IndustryLinks3D {
  readonly group = new THREE.Group();
  private readonly meshes: Record<SupplyChainId, THREE.Mesh>;
  private readonly materials: Record<SupplyChainId, THREE.MeshBasicMaterial>;
  private lastKey = '';
  private lastRef: readonly FreightLinkEdge[] | null = null;
  private hasEdges = false;

  constructor(scene: THREE.Scene) {
    this.group.name = 'industryLinks3d';
    this.group.visible = false;
    this.meshes = {} as Record<SupplyChainId, THREE.Mesh>;
    this.materials = {} as Record<SupplyChainId, THREE.MeshBasicMaterial>;
    (['food', 'timber', 'steel_auto', 'clean_tech'] as const).forEach((chain) => {
      const mat = new THREE.MeshBasicMaterial({
        color: CHAIN_LINK_COLORS[chain],
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        depthTest: true,
        fog: false,
        toneMapped: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -3,
      });
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 34;
      mesh.visible = false;
      this.materials[chain] = mat;
      this.meshes[chain] = mesh;
      this.group.add(mesh);
    });
    scene.add(this.group);
  }

  get active(): boolean {
    return this.hasEdges;
  }

  set(
    links: readonly FreightLinkEdge[] | null | undefined,
    tiles: Tile[][],
    mesh: TerrainMeshCache | null,
    filter?: IndustryLinksFilter
  ): void {
    if (!links || links.length === 0 || !mesh) {
      if (this.hasEdges) {
        this.hasEdges = false;
        this.lastRef = null;
        this.lastKey = '';
        (['food', 'timber', 'steel_auto', 'clean_tech'] as const).forEach((c) => {
          this.meshes[c].visible = false;
        });
      }
      return;
    }
    const fKey = filter ? `${filter.x ?? ''},${filter.y ?? ''},${filter.chain ?? ''}` : 'all';
    const nextKey = `${links.length}:${fKey}`;
    if (this.lastRef === links && this.lastKey === nextKey) return;
    this.lastRef = links;
    this.lastKey = nextKey;

    const sampler: LinkHeightSampler = (x, z, tx, ty) => {
      const t = tiles[ty]?.[tx];
      if (t && isOverlayRoadTile(t)) return roadHeight(mesh, tiles, t, x, z) + 0.08;
      return terrainSurfaceHeightAt(mesh, tiles, x, z) + TERRAIN_LIFT + 0.1;
    };
    const built = buildIndustryLinksGeometry(links, sampler, filter);
    let total = 0;
    (['food', 'timber', 'steel_auto', 'clean_tech'] as const).forEach((chain) => {
      const g = built[chain];
      const m = this.meshes[chain];
      m.geometry.dispose();
      const bg = new THREE.BufferGeometry();
      if (g.indices.length > 0) {
        bg.setAttribute('position', new THREE.Float32BufferAttribute(g.positions, 3));
        bg.setIndex(g.indices);
        bg.computeBoundingSphere();
        m.geometry = bg;
        m.visible = true;
        total += g.edgeCount;
      } else {
        m.geometry = bg;
        m.visible = false;
      }
    });
    this.hasEdges = total > 0;
  }

  update(timeSec: number): void {
    if (!this.hasEdges) return;
    const pulse = 0.72 + 0.18 * Math.sin(timeSec * 2.8);
    (['food', 'timber', 'steel_auto', 'clean_tech'] as const).forEach((c) => {
      this.materials[c].opacity = pulse;
    });
  }

  dispose(): void {
    (['food', 'timber', 'steel_auto', 'clean_tech'] as const).forEach((c) => {
      this.meshes[c].geometry.dispose();
      this.materials[c].dispose();
    });
    this.group.removeFromParent();
  }
}
