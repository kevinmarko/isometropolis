/**
 * Test-only reference: the water route search of src/render3d/dynamic/transit.ts as it was before the per-search memo
 * and scratch buffers (verbatim apart from the export and imports). waterRouteSearch.test.ts compares it with the
 * optimised findWaterRoute. Don't optimise this file.
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import { isWaterTile } from '../../render3d/coords3d.ts';
import { bridgeTowerLayout, getBridgeSpanInfo } from '../../render3d/roads/splines.ts';
import { clamp } from '../../render3d/dynamic/paths.ts';

function isCanalWaterTile(t: Tile | undefined | null): boolean {
  return (
    !!t &&
    t.elevation > 0 &&
    t.terrain !== 'lava' &&
    (t.structure === 'canal' || t.structure === 'drawbridge' || (t.structure === 'rail_bridge' && Boolean(t.underCanal)))
  );
}

function isBlockedWaterBridge(
  tiles: Tile[][],
  tx: number,
  ty: number,
  strictTowers: boolean,
  allowCanal = false
): boolean {
  const t = tiles[ty]?.[tx];
  if (!t || (!isWaterTile(t) && !(allowCanal && isCanalWaterTile(t)))) return true;
  if (
    t.structure === 'dock' ||
    t.structure === 'ferry_terminal' ||
    t.structure === 'cargo_seaport' ||
    t.structure === 'quay' ||
    t.structure === 'sea_fort' ||
    t.structure === 'poseidon_harbor'
  ) {
    return true;
  }
  if (t.structure === 'drawbridge' && !t.drawbridgeOpen) return true;
  if (allowCanal && t.structure === 'rail_bridge' && Boolean(t.underCanal)) return false;
  if (t.structure === 'bridge' || t.structure === 'rail_bridge') {
    if (t.bridgeKind === 'causeway' || t.bridgeKind === 'wooden_trestle' || t.bridgeKind === 'covered_bridge') return true;
    if (strictTowers) {
      if (t.bridgeKind === 'stone_arch') return true;
      const info = getBridgeSpanInfo(tiles, tx, ty);
      // Tower-bearing kinds (suspension, steel arch, cantilever, cable-stayed) block exactly the tiles their emitter
      // stands a tower / pylon / river pier on; other kinds keep the generic span-info tower slots.
      const layout = bridgeTowerLayout(t.bridgeKind, info.spanLen, t.structure === 'rail_bridge');
      if ((layout ? layout.pierTiles : info.towerIndices).includes(info.indexInSpan)) return true;
      if ((info.isStartShore && info.indexInSpan === 0) || (info.isEndShore && info.indexInSpan === info.spanLen - 1)) {
        return true;
      }
    }
  }
  return false;
}

function findNearestWaterCoord(tiles: Tile[][], cx: number, cy: number, allowCanal = false): { x: number; y: number } | null {
  const sx = clamp(Math.floor(cx), 0, MAP_SIZE - 1);
  const sy = clamp(Math.floor(cy), 0, MAP_SIZE - 1);
  if (!isBlockedWaterBridge(tiles, sx, sy, true, allowCanal)) return { x: sx, y: sy };
  for (let r = 1; r <= 4; r++) {
    let best: { x: number; y: number } | null = null;
    let bestD2 = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = sx + dx;
        const ny = sy + dy;
        if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) continue;
        if (!isBlockedWaterBridge(tiles, nx, ny, true, allowCanal)) {
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = { x: nx, y: ny };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function hasWaterLineOfSight(
  tiles: Tile[][],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  strictTowers: boolean,
  allowCanal = false
): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist < 1e-4) return true;
  const steps = Math.max(2, Math.ceil(dist * 4));
  const rx = -(bz - az) / dist;
  const rz = (bx - ax) / dist;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = ax + (bx - ax) * u;
    const z = az + (bz - az) * u;
    const tx = clamp(Math.floor(x), 0, MAP_SIZE - 1);
    const ty = clamp(Math.floor(z), 0, MAP_SIZE - 1);
    if (isBlockedWaterBridge(tiles, tx, ty, strictTowers, allowCanal)) return false;
    // Check lateral hull clearance (±0.28) so chords don't clip shorelines or piers
    for (const side of [-0.28, 0.28]) {
      const lx = clamp(Math.floor(x + rx * side), 0, MAP_SIZE - 1);
      const lz = clamp(Math.floor(z + rz * side), 0, MAP_SIZE - 1);
      if (isBlockedWaterBridge(tiles, lx, lz, strictTowers, allowCanal)) return false;
    }
  }
  return true;
}

function runWaterAStar(
  tiles: Tile[][],
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  strictTowers: boolean,
  allowCanal = false
): Array<readonly [number, number]> | null {
  const N = MAP_SIZE;
  const total = N * N;
  const gScore = new Float32Array(total);
  gScore.fill(1e9);
  const parent = new Int32Array(total);
  parent.fill(-1);
  const closed = new Uint8Array(total);

  // Binary min-heap of [f, idx]
  const heapIdx: number[] = [];
  const heapF: number[] = [];
  const pushHeap = (idx: number, f: number): void => {
    let i = heapIdx.length;
    heapIdx.push(idx);
    heapF.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= f) break;
      heapIdx[i] = heapIdx[p];
      heapF[i] = heapF[p];
      i = p;
    }
    heapIdx[i] = idx;
    heapF[i] = f;
  };
  const popHeap = (): number => {
    const top = heapIdx[0];
    const lastIdx = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    if (heapIdx.length > 0) {
      let i = 0;
      const n = heapIdx.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let sm = i;
        if (l < n && heapF[l] < lastF) sm = l;
        if (r < n && heapF[r] < (sm === i ? lastF : heapF[sm])) sm = r;
        if (sm === i) break;
        heapIdx[i] = heapIdx[sm];
        heapF[i] = heapF[sm];
        i = sm;
      }
      heapIdx[i] = lastIdx;
      heapF[i] = lastF;
    }
    return top;
  };

  const startIdx = sy * N + sx;
  const goalIdx = gy * N + gx;
  gScore[startIdx] = 0;
  pushHeap(startIdx, Math.hypot(gx - sx, gy - sy));

  const dirs: ReadonlyArray<readonly [number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  let found = false;
  let expanded = 0;
  while (heapIdx.length > 0 && expanded++ < total) {
    const cur = popHeap();
    if (cur === goalIdx) {
      found = true;
      break;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % N;
    const cy = (cur / N) | 0;
    const curG = gScore[cur];

    for (let d = 0; d < 8; d++) {
      const [dx, dy, baseCost] = dirs[d];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
      const nIdx = ny * N + nx;
      if (closed[nIdx]) continue;
      if (isBlockedWaterBridge(tiles, nx, ny, strictTowers, allowCanal)) continue;
      // Prevent diagonal corner-cutting across land or piers
      if (dx !== 0 && dy !== 0) {
        if (
          isBlockedWaterBridge(tiles, cx + dx, cy, strictTowers, allowCanal) ||
          isBlockedWaterBridge(tiles, cx, cy + dy, strictTowers, allowCanal)
        ) {
          continue;
        }
      }

      // Shoreline clearance penalty so vessels prefer open water away from beaches/quays
      let penalty = 0;
      if (
        !isWaterTile(tiles[ny - 1]?.[nx]) ||
        !isWaterTile(tiles[ny + 1]?.[nx]) ||
        !isWaterTile(tiles[ny]?.[nx - 1]) ||
        !isWaterTile(tiles[ny]?.[nx + 1])
      ) {
        penalty += 2.2;
      }
      const nt = tiles[ny][nx];
      if (nt.structure === 'bridge' || nt.structure === 'rail_bridge') {
        penalty += strictTowers ? 1.5 : 40;
      }

      const ng = curG + baseCost + penalty;
      if (ng < gScore[nIdx]) {
        gScore[nIdx] = ng;
        parent[nIdx] = cur;
        pushHeap(nIdx, ng + Math.hypot(gx - nx, gy - ny));
      }
    }
  }

  if (!found) return null;
  const raw: Array<readonly [number, number]> = [];
  let p = goalIdx;
  while (p !== -1) {
    const px = p % N;
    const py = (p / N) | 0;
    raw.push([px + 0.5, py + 0.5]);
    p = parent[p];
  }
  raw.reverse();
  if (raw.length <= 2) return raw;

  // String-pull / smooth grid path into clean maritime chords
  const smoothed: Array<readonly [number, number]> = [raw[0]];
  let i = 0;
  while (i < raw.length - 1) {
    let farthest = i + 1;
    for (let j = raw.length - 1; j > i + 1; j--) {
      if (hasWaterLineOfSight(tiles, raw[i][0], raw[i][1], raw[j][0], raw[j][1], strictTowers, allowCanal)) {
        farthest = j;
        break;
      }
    }
    smoothed.push(raw[farthest]);
    i = farthest;
  }
  return smoothed;
}

export function findWaterRouteLegacy(
  tiles: Tile[][],
  from: { x: number; y: number },
  to: { x: number; y: number },
  allowCanal = false
): Array<readonly [number, number]> {
  const s = findNearestWaterCoord(tiles, from.x, from.y, allowCanal);
  const g = findNearestWaterCoord(tiles, to.x, to.y, allowCanal);
  if (!s || !g) return [];
  return (
    runWaterAStar(tiles, s.x, s.y, g.x, g.y, true, allowCanal) ??
    runWaterAStar(tiles, s.x, s.y, g.x, g.y, false, allowCanal) ??
    []
  );
}

