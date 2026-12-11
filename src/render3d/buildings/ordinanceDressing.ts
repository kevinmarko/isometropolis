/**
 * How the Mayor's ordinances show on buildings (sim/ordinanceLooks.ts decides which tiles get which mark):
 *   - 24-Hour Nightlife District: a neon fascia strip and a blade sign on the street front of open shops.
 *   - Historic Preservation Zone: a pair of cast-iron heritage lamps at the front corners of landmarked buildings.
 * (The Green Roof Mandate lives in kit.ts `roofClutter`, next to the roofs it plants.)
 *
 * Merged vertex-colour batches only, no per-object meshes. Everything is small `detail()` geometry, so it costs nothing
 * when zoomed out, and the whole file does nothing for a tile with no `ordLook` bits.
 */
import { ORD_LOOK } from '../../sim/ordinanceLooks.ts';
import { detail, hash01, rgb, type Lot, type RGB } from './kit.ts';

const NEON_COLS: readonly RGB[] = [rgb('#ff4fa3'), rgb('#38e8ff'), rgb('#b36bff'), rgb('#ffb347')];
const IRON = rgb('#2f353d');
const LAMP_WARM = rgb('#ffd890');
const LAMP_OFF = rgb('#5a5f66');

/** Draws the marks for `bits` on a finished lot. Called by the lot loop after the builder has run. */
export function emitOrdinanceDressing(lot: Lot, bits: number): void {
  if (bits === 0) return;
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;
  const lit = lot.lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;

  if (bits & ORD_LOOK.NEON && lit) {
    const a = NEON_COLS[Math.floor(hash01(lot.tx, lot.ty, 7401) * NEON_COLS.length)];
    const b = NEON_COLS[(NEON_COLS.indexOf(a) + 1 + Math.floor(hash01(lot.tx, lot.ty, 7402) * 3)) % NEON_COLS.length];
    detail(f, () => {
      const half = Math.min(hu - 0.07, 0.34);
      if (half < 0.08) return;
      // fascia tube across the front, with a dark backing rail so it reads against any wall colour
      f.box(f.b.m, 0, 0.1, hv - 0.03, half * 2 + 0.03, 0.045, 0.02, IRON);
      f.box(f.b.e, 0, 0.112, hv - 0.014, half * 2, 0.022, 0.016, a, { e: 3.2 });
      // blade sign hanging at one end
      const side = hash01(lot.tx, lot.ty, 7403) < 0.5 ? -1 : 1;
      const bu = side * (half - 0.04);
      f.box(f.b.m, bu, 0.2, hv - 0.03, 0.03, 0.016, 0.016, IRON);
      f.box(f.b.e, bu, 0.1, hv - 0.022, 0.04, 0.12, 0.03, b, { e: 3.2 });
    });
  }

  if (bits & ORD_LOOK.HERITAGE) {
    detail(f, () => {
      for (const side of [-1, 1]) {
        const u = side * (hu - 0.06);
        const v = hv - 0.05;
        f.cyl(f.b.s, u, 0, v, 0.026, 0.035, IRON, 6);
        f.cyl(f.b.m, u, 0.035, v, 0.012, 0.19, IRON, 6);
        if (lit || lot.lit > 0) {
          f.box(f.b.e, u, 0.2, v, 0.034, 0.045, 0.034, LAMP_WARM, { e: 2.75 });
        } else {
          f.box(f.b.s, u, 0.2, v, 0.034, 0.045, 0.034, LAMP_OFF);
        }
        f.box(f.b.s, u, 0.245, v, 0.044, 0.01, 0.044, IRON);
        f.cyl(f.b.s, u, 0.255, v, 0.002, 0.02, IRON, 4);
      }
    });
  }
}
