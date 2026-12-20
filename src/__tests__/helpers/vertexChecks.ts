/**
 * Plain-loop geometry checks for the building and chunk tests.
 *
 * Why these exist: a built chunk holds hundreds of thousands of vertices, and `expect(...)` costs a few
 * microseconds even when it passes (it builds a matcher, and the usual `expect(v, \`label ${x}\`)` also builds
 * the label string eagerly). Calling it once per vertex or per coordinate made several suites spend most of
 * their time asserting rather than building. These helpers do the same checks with a bare loop and return a
 * description of the FIRST problem, so a test makes one `expect(result).toBeNull()` per batch and still
 * reports which vertex was wrong and by how much.
 */

export interface PosBounds {
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  /** Exclusive upper bound on y (a vertex at exactly this height fails), for the old `toBeLessThan` checks. */
  belowY?: number;
  minZ?: number;
  maxZ?: number;
}

/**
 * First vertex of a flat xyz array that is non-finite or outside `bounds`, described for a failure message;
 * `null` when every vertex passes. A bound left out is not checked. Bounds are inclusive, matching the
 * `toBeGreaterThanOrEqual` / `toBeLessThanOrEqual` pairs this replaces.
 */
export function firstBadVertex(pos: ArrayLike<number>, bounds: PosBounds = {}): string | null {
  const { minX, maxX, minY, maxY, belowY, minZ, maxZ } = bounds;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const at = `vertex ${i / 3} (${x}, ${y}, ${z})`;
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) return `${at} is not finite`;
    if (minX !== undefined && x < minX) return `${at}: x < ${minX}`;
    if (maxX !== undefined && x > maxX) return `${at}: x > ${maxX}`;
    if (minY !== undefined && y < minY) return `${at}: y < ${minY}`;
    if (maxY !== undefined && y > maxY) return `${at}: y > ${maxY}`;
    if (belowY !== undefined && !(y < belowY)) return `${at}: y is not below ${belowY}`;
    if (minZ !== undefined && z < minZ) return `${at}: z < ${minZ}`;
    if (maxZ !== undefined && z > maxZ) return `${at}: z > ${maxZ}`;
  }
  return null;
}

/** Index of the first non-finite value in a flat numeric array (any stride), or -1 when all are finite. */
export function firstNonFiniteIndex(values: ArrayLike<number>): number {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) return i;
  }
  return -1;
}

/**
 * First triangle (flat xyz, 9 numbers each) whose area measure is not above `minCross`, described for a
 * failure message; `null` when every triangle is larger. The measure is the length of the edge cross product
 * (twice the area), the same quantity the per-triangle `toBeGreaterThan(1e-8)` checks used.
 */
export function firstDegenerateTriangle(pos: ArrayLike<number>, minCross = 1e-8): string | null {
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const ax = pos[i + 3] - pos[i], ay = pos[i + 4] - pos[i + 1], az = pos[i + 5] - pos[i + 2];
    const bx = pos[i + 6] - pos[i], by = pos[i + 7] - pos[i + 1], bz = pos[i + 8] - pos[i + 2];
    const cross = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
    if (!(cross > minCross)) return `triangle ${i / 9} has cross-product length ${cross}`;
  }
  return null;
}

/**
 * Index (counted in normals, not numbers) of the first normal in a flat xyz array whose length is not within
 * `tolerance` of 1, or -1 when every normal is unit length. A NaN component fails, as the per-normal
 * `toBeLessThan(1e-3)` check it replaces did.
 */
export function firstNonUnitNormal(nor: ArrayLike<number>, tolerance = 1e-3): number {
  for (let i = 0; i + 2 < nor.length; i += 3) {
    const len = Math.hypot(nor[i], nor[i + 1], nor[i + 2]);
    if (!(Math.abs(len - 1) < tolerance)) return i / 3;
  }
  return -1;
}
