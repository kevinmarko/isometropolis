/**
 * Bare-roof probe (docs/features/rooftops.md): builds the downtown chunks of the showcase city (near LOD),
 * rasterises every flat upward face into a top-down grid, and reports "empty expanse" per structure: roof cells
 * whose top surface is a big flat slab (nothing standing there) with no item within D cells (default 0.1 tile).
 *   node node_modules/vite-node/vite-node.mjs tools/perf/roofProbe.ts
 * Env: X0,Y0,X1,Y1 tile window (default downtown 96..144), TOP (lots to list).
 */
import { createShowcaseMetropolis } from '/src/sim/showcaseCity.ts';
import { getTerrainMeshCache } from '/src/render/sprites.ts';
import { CHUNK, tileBaseY } from '/src/render3d/coords3d.ts';
import { BUILDERS } from '/src/render3d/renderer3d.ts';
import { GeoBatch } from '/src/render3d/geoKit.ts';

const X0 = Number(process.env.X0 ?? 96), Y0 = Number(process.env.Y0 ?? 96);
const X1 = Number(process.env.X1 ?? 144), Y1 = Number(process.env.Y1 ?? 144);
const TOP = Number(process.env.TOP ?? 20);
const R = 40; // cells per tile
const BIG = 0.03; // tile^2: a triangle at least this big is a slab, not clutter

const state = createShowcaseMetropolis();
const mesh = getTerrainMeshCache();
mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
const W = (X1 - X0) * R, H = (Y1 - Y0) * R;
const topY = new Float32Array(W * H).fill(-1e9);
const topBig = new Uint8Array(W * H);
const topSat = new Float32Array(W * H);

for (let cy = Math.floor(Y0 / CHUNK); cy < Math.ceil(Y1 / CHUNK); cy++) {
  for (let cx = Math.floor(X0 / CHUNK); cx < Math.ceil(X1 / CHUNK); cx++) {
    // plain batches (no LOD): detail() geometry included, farOnly() skipped == the near view
    const batches = { solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch(), treeNear: new GeoBatch(), treeFar: new GeoBatch() };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx: any = { state, tiles: state.tiles, mesh, season: 'Summer', batches, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK };
    BUILDERS[3](ctx); // buildings only
    for (const b of [batches.solid, batches.emissive, batches.glass, batches.metal, batches.treeNear]) {
      const p = b.pos, c = b.col;
      for (let i = 0; i + 8 < p.length; i += 9) {
        const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
        const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const len = Math.hypot(nx, ny, nz);
        if (len < 1e-12) continue;
        if (Math.abs(ny) / len < Number(process.env.FLAT ?? 0.99)) continue; // only flat faces (pitched roofs are not "bare")
        const area = len / 2;
        const big = area >= BIG ? 1 : 0;
        const ci = i; // vertex colour of first vertex
        const r = c[ci], g = c[ci + 1], bl = c[ci + 2];
        const sat = Math.max(r, g, bl) - Math.min(r, g, bl);
        const yMax = Math.max(p[i + 1], p[i + 4], p[i + 7]);
        // rasterise the triangle's xz bounding box, test cells by barycentrics
        const xs = [p[i], p[i + 3], p[i + 6]], zs = [p[i + 2], p[i + 5], p[i + 8]];
        const gx0 = Math.max(0, Math.floor((Math.min(...xs) - X0) * R)), gx1 = Math.min(W - 1, Math.ceil((Math.max(...xs) - X0) * R));
        const gz0 = Math.max(0, Math.floor((Math.min(...zs) - Y0) * R)), gz1 = Math.min(H - 1, Math.ceil((Math.max(...zs) - Y0) * R));
        const d = (zs[1] - zs[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (zs[0] - zs[2]);
        if (Math.abs(d) < 1e-14) continue;
        for (let gz = gz0; gz <= gz1; gz++) {
          for (let gx = gx0; gx <= gx1; gx++) {
            const px = X0 + (gx + 0.5) / R, pz = Y0 + (gz + 0.5) / R;
            const l0 = ((zs[1] - zs[2]) * (px - xs[2]) + (xs[2] - xs[1]) * (pz - zs[2])) / d;
            const l1 = ((zs[2] - zs[0]) * (px - xs[2]) + (xs[0] - xs[2]) * (pz - zs[2])) / d;
            const l2 = 1 - l0 - l1;
            if (l0 < 0 || l1 < 0 || l2 < 0) continue;
            const k = gz * W + gx;
            if (yMax > topY[k] + 1e-4) { topY[k] = yMax; topBig[k] = big; topSat[k] = sat; }
          }
        }
      }
    }
  }
}

// covered = roof cell with something standing on it; "empty" = bare roof cell with nothing covered within D cells
const D = Number(process.env.D ?? 4);
const covered = new Uint8Array(W * H);
for (let k = 0; k < W * H; k++) if (topY[k] > -1e8 && !(topBig[k] && topSat[k] < 0.15)) covered[k] = 1;
const near = new Uint8Array(W * H); // dilation of covered by D (separable square)
const tmp = new Uint8Array(W * H);
for (let gz = 0; gz < H; gz++) for (let gx = 0; gx < W; gx++) { let v = 0; for (let d = -D; d <= D && !v; d++) { const x = gx + d; if (x >= 0 && x < W && covered[gz * W + x]) v = 1; } tmp[gz * W + gx] = v; }
for (let gz = 0; gz < H; gz++) for (let gx = 0; gx < W; gx++) { let v = 0; for (let d = -D; d <= D && !v; d++) { const z = gz + d; if (z >= 0 && z < H && tmp[z * W + gx]) v = 1; } near[gz * W + gx] = v; }
interface Lot { key: string; st: string; style: string; w: number; h: number; roof: number; bare: number; x: number; y: number }
const lots = new Map<string, Lot>();
let roofAll = 0, bareAll = 0;
for (let gz = 0; gz < H; gz++) {
  for (let gx = 0; gx < W; gx++) {
    const tx = X0 + Math.floor(gx / R), ty = Y0 + Math.floor(gz / R);
    const t = state.tiles[ty][tx];
    const k = gz * W + gx;
    if (topY[k] < tileBaseY(t) + 0.15) continue; // not a roof (ground, low props)
    const o = t.multiTileOrigin ?? { x: tx, y: ty };
    const key = `${o.x},${o.y}`;
    let lot = lots.get(key);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ta: any = state.tiles[o.y][o.x];
    if (!lot) lots.set(key, (lot = { key, st: ta.structure, style: String(ta.zoneType ?? ta.zone ?? ''), w: ta.multiTileSize?.w ?? 1, h: ta.multiTileSize?.h ?? 1, roof: 0, bare: 0, x: o.x, y: o.y }));
    lot.roof++;
    roofAll++;
    if (topBig[k] && topSat[k] < 0.15 && !near[k]) { lot.bare++; bareAll++; }
  }
}
const cell = 1 / (R * R);
console.log(`window ${X0},${Y0}-${X1},${Y1}: roof area ${(roofAll * cell).toFixed(1)} tiles, empty expanse ${(bareAll * cell).toFixed(1)} tiles (${((100 * bareAll) / Math.max(1, roofAll)).toFixed(1)}%)`);
const bySt = new Map<string, { n: number; roof: number; bare: number }>();
for (const l of lots.values()) {
  const s = bySt.get(l.st) ?? { n: 0, roof: 0, bare: 0 };
  s.n++; s.roof += l.roof; s.bare += l.bare;
  bySt.set(l.st, s);
}
console.log('\nby structure (empty tiles^2 | roof tiles^2 | empty% | lots):');
for (const [st, s] of [...bySt].sort((a, b) => b[1].bare - a[1].bare).slice(0, 25)) {
  console.log(`  ${st.padEnd(24)} ${(s.bare * cell).toFixed(2).padStart(7)} ${(s.roof * cell).toFixed(2).padStart(7)} ${((100 * s.bare) / s.roof).toFixed(0).padStart(4)}%  ${s.n}`);
}
console.log(`\ntop ${TOP} lots by empty roof:`);
for (const l of [...lots.values()].sort((a, b) => b.bare - a.bare).slice(0, TOP)) {
  console.log(`  ${l.key.padEnd(8)} ${l.st.padEnd(22)} ${l.w}x${l.h} bare ${(l.bare * cell).toFixed(2)} of ${(l.roof * cell).toFixed(2)} (${((100 * l.bare) / l.roof).toFixed(0)}%)`);
}
console.log('PROBE ' + JSON.stringify({ roof: roofAll * cell, empty: bareAll * cell }));
