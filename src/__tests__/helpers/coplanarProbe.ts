/** Area-thresholded coplanar overlap probe, shared by the building variety and real-world design suites. */
import type { GeoBatch } from '../../render3d/geoKit.ts';
import { isSmokeEmis } from '../../render3d/smoke.ts';

type P2 = [number, number];

/* ---------------- coplanar overlap probe (same algorithm as T5-01) ---------------- */
// Debug aid: run with CPDBG=1 to print each offending face pair (normal, vertices, colours).
const CPDBG = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CPDBG;
function clip(poly: P2[], a: P2, b: P2): P2[] {
  if (poly.length === 0) return [];
  const ex = b[0] - a[0], ey = b[1] - a[1];
  const ins = (p: P2): number => ex * (p[1] - a[1]) - ey * (p[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
    const dc = ins(cur), dp = ins(prev);
    if (dc >= 0) {
      if (dp < 0) { const t = dp / (dp - dc); out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]); }
      out.push(cur);
    } else if (dp >= 0) { const t = dp / (dp - dc); out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]); }
  }
  return out;
}
function area(poly: P2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}
function overlap(p: P2[], q: P2[]): number {
  const qa = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  const c = qa >= 0 ? q : [q[0], q[2], q[1]];
  let poly = p;
  for (let i = 0; i < 3; i++) { poly = clip(poly, c[i], c[(i + 1) % 3]); if (poly.length < 3) return 0; }
  return area(poly);
}
// PR #3 review F5: 2e-5 catches the 12 mm x 40 mm pilaster / plinth overlaps that a 1e-3 threshold let through.
// The AD5 archetypes and empty lots are held to it; older builders (houses, villas) still have sub-1e-3 overlaps.
export const COPLANAR_STRICT = 2e-5, COPLANAR_LOOSE = 1e-3;
/**
 * True when the smaller triangle really lies within 1 mm of the other's plane at one corner or crosses it. The plane
 * distances `coplanarHits` compares are taken from the world origin, so two faces that lean slightly apart can match there
 * while standing well clear of each other.
 */
function touching(a: { n: number[]; d: number; v: number[] }, b: { n: number[]; d: number; v: number[] }): boolean {
  const area = (v: number[]): number =>
    Math.hypot(
      (v[4] - v[1]) * (v[8] - v[2]) - (v[5] - v[2]) * (v[7] - v[1]),
      (v[5] - v[2]) * (v[6] - v[0]) - (v[3] - v[0]) * (v[8] - v[2]),
      (v[3] - v[0]) * (v[7] - v[1]) - (v[4] - v[1]) * (v[6] - v[0])
    );
  const [small, big] = area(a.v) < area(b.v) ? [a, b] : [b, a];
  const gaps = [0, 3, 6].map((k) => big.n[0] * small.v[k] + big.n[1] * small.v[k + 1] + big.n[2] * small.v[k + 2] - big.d);
  return Math.min(...gaps) <= 1e-3 && Math.max(...gaps) >= -1e-3;
}

export function coplanarHits(bats: GeoBatch[], minArea = COPLANAR_LOOSE, touchingOnly = false): number {
  interface T { n: number[]; d: number; v: number[]; c: number[]; bb: number[] }
  const buckets = new Map<string, T[]>();
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      if (isSmokeEmis(bat.emis[i / 3])) continue; // smoke puffs are animated apart on the GPU, never a static z-fight
      const v = Array.from(bat.pos.subarray(i, i + 9)), n = Array.from(bat.nor.subarray(i, i + 3));
      const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      const rec: T = { n, d, v, c: Array.from(bat.col.subarray(i, i + 3)), bb: [Math.min(v[0], v[3], v[6]), Math.max(v[0], v[3], v[6]), Math.min(v[1], v[4], v[7]), Math.max(v[1], v[4], v[7]), Math.min(v[2], v[5], v[8]), Math.max(v[2], v[5], v[8])] };
      const key = `${Math.round(n[0] * 20)}:${Math.round(n[1] * 20)}:${Math.round(n[2] * 20)}:${Math.round(d * 200)}`;
      (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(rec);
    }
  }
  let hits = 0;
  for (const list of buckets.values()) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const rx = Math.abs(a.n[0]) < 0.8 ? 1 : 0, ry = Math.abs(a.n[0]) < 0.8 ? 0 : 1;
      let ux = ry * a.n[2], uy = -rx * a.n[2], uz = rx * a.n[1] - ry * a.n[0];
      const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
      const vx = a.n[1] * uz - a.n[2] * uy, vy = a.n[2] * ux - a.n[0] * uz, vz = a.n[0] * uy - a.n[1] * ux;
      const pr = (v: number[], k: number): P2 => [v[k] * ux + v[k + 1] * uy + v[k + 2] * uz, v[k] * vx + v[k + 1] * vy + v[k + 2] * vz];
      const pa = [pr(a.v, 0), pr(a.v, 3), pr(a.v, 6)];
      for (let j = i + 1; j < list.length; j++) {
        const q = list[j];
        if (a.bb[1] < q.bb[0] - 1e-4 || q.bb[1] < a.bb[0] - 1e-4 || a.bb[3] < q.bb[2] - 1e-4 || q.bb[3] < a.bb[2] - 1e-4 || a.bb[5] < q.bb[4] - 1e-4 || q.bb[5] < a.bb[4] - 1e-4) continue;
        if (a.n[0] * q.n[0] + a.n[1] * q.n[1] + a.n[2] * q.n[2] <= 0.999 || Math.abs(a.d - q.d) >= 1e-3) continue;
        if (Math.hypot(a.c[0] - q.c[0], a.c[1] - q.c[1], a.c[2] - q.c[2]) <= 0.05) continue;
        if (touchingOnly && !touching(a, q)) continue;
        if (overlap(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]) > minArea) {
          hits++;
          if (CPDBG) {
            const fx = (v: number[], k: number): string => v.map((x) => x.toFixed(k)).join(',');
            console.log(`HIT n ${fx(a.n, 2)}\n  A ${fx(a.v, 3)} col ${fx(a.c, 2)}\n  B ${fx(q.v, 3)} col ${fx(q.c, 2)}`);
          }
        }
      }
    }
  }
  return hits;
}
