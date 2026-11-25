/**
 * Tiny non-indexed, vertex-coloured geometry builder shared by the city-life layers
 * (birds.ts, boats.ts). Flat-shaded, Lambert-lit, no emissive anything.
 */
import * as THREE from 'three';

export class MiniGeo {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly c = new THREE.Color();

  tri(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    hex: number
  ): this {
    this.c.setHex(hex);
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
    return this;
  }

  quad(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
    hex: number
  ): this {
    return this.tri(a, b, c, hex).tri(a, c, d, hex);
  }

  /** Axis-aligned box centred on x/z, sitting on y. */
  box(cx: number, y: number, cz: number, sx: number, sy: number, sz: number, hex: number): this {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, z0 = cz - sz / 2, z1 = cz + sz / 2, y1 = y + sy;
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], hex); // top
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], hex); // +z
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], hex); // -z
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], hex); // +x
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], hex); // -x
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

export function makeLifeMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
}

/** Small deterministic PRNG (mulberry32). */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
