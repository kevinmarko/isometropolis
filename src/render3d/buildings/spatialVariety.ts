/**
 * Deterministic 2D spatial anti-clustering (stratified blue-noise lattice) for 3D building variety.
 *
 * Pure i.i.d. per-tile hashing (`Math.floor(hash01(tx, ty, salt) * N)`) causes frequent adjacent
 * repeats by the birthday paradox (e.g. ~66% of tiles have an identical neighbor when N = 8).
 *
 * Instead, `stratifiedIndex(tx, ty, count, salt)` maps every tile `(tx, ty)` onto an optimal 2D
 * modular lattice `(x + s * y) mod N` where `s` maximizes the minimum Euclidean repeat distance
 * `min_{(dx,dy) != (0,0), dx + s*dy ≡ 0 (mod N)} sqrt(dx^2 + dy^2)`, then applies a deterministic
 * salt-seeded bijective Fisher-Yates permutation so each structure/pool shuffles independently:
 *   - N = 2: checkerboard (zero orthogonal repeats)
 *   - N = 3: zero orthogonal repeats
 *   - N >= 4: ZERO repeats in the entire 3×3 neighborhood (all 8 orthogonal + diagonal neighbors differ)
 *   - N >= 13: ZERO repeats within a 5×5 neighborhood (minimum repeat distance >= 3.16 tiles)
 *   - Uniform coverage across every building in the pool, 100% pure on `(tx, ty, count, salt)`
 *     (zero neighbor tile reads, zero chunk-halo churn, guaranteed renderer/inspector agreement).
 */

const OPTIMAL_STRIDE_CACHE = new Map<number, number>();
const PERM_CACHE = new Map<number, Int32Array>();

/** Deterministic 32-bit integer mix (Murmur3 finalizer). */
function mix32(x: number): number {
  let h = x | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a), y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/**
 * Computes the stride `s` in `[1, n-1]` that maximizes the minimum squared Euclidean distance
 * between two distinct grid points `(dx, dy)` satisfying `dx + s * dy ≡ 0 (mod n)`.
 * Prefers strides coprime to `n` (`gcd(s, n) === 1`) whenever one achieves `minD2 >= 4`
 * (zero 8-neighbor repeats), so walking along either a horizontal or vertical street visits
 * every single entry in `[0..n-1]` without repeating a subset.
 */
export function optimalLatticeStride(n: number): number {
  if (n <= 2) return 1;
  if (n === 3) return 2;
  const cached = OPTIMAL_STRIDE_CACHE.get(n);
  if (cached !== undefined) return cached;

  let bestAnyS = 2;
  let bestAnyD2 = -1;
  let bestCopS = -1;
  let bestCopD2 = -1;
  const maxCheck = Math.min(n - 1, Math.ceil(Math.sqrt(n) * 2) + 2);

  for (let s = 2; s <= n - 2; s++) {
    let minD2 = n * n;
    for (let dy = 1; dy <= maxCheck; dy++) {
      const rem = (s * dy) % n;
      const dx = Math.min(rem, n - rem);
      const d2 = dx * dx + dy * dy;
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 > bestAnyD2) {
      bestAnyD2 = minD2;
      bestAnyS = s;
    }
    if (gcd(s, n) === 1 && minD2 > bestCopD2) {
      bestCopD2 = minD2;
      bestCopS = s;
    }
  }
  const bestS = bestCopS !== -1 && bestCopD2 >= 4 ? bestCopS : bestAnyS;
  OPTIMAL_STRIDE_CACHE.set(n, bestS);
  return bestS;
}

/** Cached bijective permutation of `[0..n-1]` seeded by `salt`. */
function getPermutation(n: number, salt: number): Int32Array {
  const key = n * 65537 + (salt & 0xffff);
  const cached = PERM_CACHE.get(key);
  if (cached) return cached;

  const arr = new Int32Array(n);
  for (let i = 0; i < n; i++) arr[i] = i;
  let state = mix32((salt | 0) * 0x9e3779b1 + n * 0x7f4a7c15);
  for (let i = n - 1; i > 0; i--) {
    state = mix32(state + 0x9e3779b9);
    const j = state % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  if (PERM_CACHE.size > 2048) PERM_CACHE.clear();
  PERM_CACHE.set(key, arr);
  return arr;
}

/**
 * Returns a spatially anti-clustered index in `[0, count - 1]` for tile `(tx, ty)`.
 * Guarantees zero adjacent repeats for `count >= 4`, uniform coverage across all entries,
 * and strict determinism from `(tx, ty, count, salt)`.
 */
export function stratifiedIndex(tx: number, ty: number, count: number, salt: number): number {
  if (count <= 1) return 0;
  const s = optimalLatticeStride(count);
  const off = mix32(salt * 0x27d4eb2d + count * 0x165667b1);
  // Gently flip lattice axis orientation per salt so different pools never align along the same diagonals
  const swap = (off & 1) === 1;
  const u = swap ? ty : tx;
  const v = swap ? tx : ty;
  const shift = (off >>> 1) % count;
  const raw = (((u + s * v + shift) % count) + count) % count;
  return getPermutation(count, salt)[raw];
}

/** Spatially anti-clustered pick from a non-empty readonly array. */
export function stratifiedPick<T>(items: readonly T[], tx: number, ty: number, salt: number): T {
  return items[stratifiedIndex(tx, ty, items.length, salt)];
}
