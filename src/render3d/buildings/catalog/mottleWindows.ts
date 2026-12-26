// Gives every window face of a design its own night on/off roll.
//
// The night shader (materials3d.ts `patchEmissive`) switches windows off in groups that share one emissive value
// and colour on one tile cell. A design that reuses one value for every pane can therefore go completely black at
// once. Nudging each face's emissive by at most 0.003 leaves the brightness looking the same, stays inside the
// same window schedule, and splits those groups.
import type { GeoBatch } from '../../geoKit.ts';
import type { Lot } from '../kit.ts';

const JITTER = 0.003;

/** Deterministic (0, 1) hash of a face's geometry, independent of batch/LOD order. */
function faceHash(pos: ArrayLike<number>, p: number): number {
  let h = 2166136261;
  for (let k = 0; k < 9; k++) {
    const q = Math.round(pos[p + k] * 1000) | 0;
    h = Math.imul(h ^ q, 16777619);
  }
  return ((h >>> 0) + 1) / 0x100000001;
}

/** The emissive value moved by `amount`, staying inside its own window band (office 0.12+, residential 0.23+). */
function nudge(e: number, amount: number): number {
  const floor = e < 0.23 ? 0.12 : 0.23;
  return e - floor >= JITTER ? e - amount : e + amount;
}

/** Nudges the window faces written to `batch` from vertex `start` on. */
function mottleBatch(batch: GeoBatch, start: number): void {
  const pos = batch.pos;
  const col = batch.col;
  const emis = batch.emis;
  const same = (i: number, j: number): boolean => pos[i] === pos[j] && pos[i + 1] === pos[j + 1] && pos[i + 2] === pos[j + 2];
  let v = start;
  while (v + 2 < emis.length) {
    const p = v * 3;
    // a quad is two triangles a-b-c, a-c-d with one colour and emissive; both halves must get the same value
    const quad =
      v + 5 < emis.length &&
      same(p + 9, p) &&
      same(p + 12, p + 6) &&
      col[p] === col[p + 9] && col[p + 1] === col[p + 10] && col[p + 2] === col[p + 11] &&
      emis[v + 3] === emis[v];
    const verts = quad ? 6 : 3;
    const e = emis[v];
    if (e >= 0.12 && e < 0.9) {
      const next = nudge(e, faceHash(pos, p) * JITTER);
      for (let k = 0; k < verts; k++) emis[v + k] = next;
    }
    v += verts;
  }
}

function batchesOf(lot: Lot): GeoBatch[] {
  const out: GeoBatch[] = [];
  for (const b of [lot.f.b.s, lot.f.b.e, lot.f.b.g, lot.f.b.m]) {
    out.push(b);
    if (b.lodNear) out.push(b.lodNear);
    if (b.lodFar) out.push(b.lodFar);
  }
  return out;
}

/** The same catalog entries, with each build's window faces mottled. */
export function mottled<T extends { fn: (lot: Lot) => void }>(entries: readonly T[]): T[] {
  return entries.map((entry) => {
    const fn = (lot: Lot): void => {
      const before = new Map(batchesOf(lot).map((b) => [b, b.emis.length]));
      entry.fn(lot);
      for (const b of batchesOf(lot)) mottleBatch(b, before.get(b) ?? 0);
    };
    // `source` lets the design-sheet tool still trace the wrapped build back to its builder and file
    return { ...entry, fn: Object.assign(fn, { source: entry.fn }) };
  });
}
