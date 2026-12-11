/**
 * How the Mayor's ordinances show on buildings (sim/ordinanceLooks.ts decides which tiles get which mark):
 *   - 24-Hour Nightlife District: transom-mounted neon fascia strip (core, e = 3.85 true-hue) & slim perpendicular
 *     blade sign on open, powered commercial lots.
 *   - Historic Preservation Zone: slim verdigris-bronze heritage lanterns with brass collars inset clear of street
 *     corners on landmarked buildings (strictly gated on `lit` so damaged/unpowered lots stay dark).
 */
import { ORD_LOOK } from '../../sim/ordinanceLooks.ts';
import { detail, hash01, rgb, type Lot, type RGB } from './kit.ts';

const NEON_COLS: readonly RGB[] = [rgb('#ff4fa3'), rgb('#38e8ff'), rgb('#b36bff'), rgb('#ffb347')];
const IRON = rgb('#2f353d');
const VERDIGRIS = rgb('#3b564e');
const BRASS = rgb('#d7b14a');
const PLAQUE_BLUE = rgb('#264c7d');
const LAMP_WARM = rgb('#ffd890');
const LAMP_OFF = rgb('#5a5f66');

/** Draws the marks for `bits` on a finished lot. Called by the lot loop after the builder has run. */
export function emitOrdinanceDressing(lot: Lot, bits: number): void {
  if (bits === 0) return;
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;
  const lit = lot.lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;

  if ((bits & ORD_LOOK.NEON) !== 0 && lit) {
    const a = NEON_COLS[Math.floor(hash01(lot.tx, lot.ty, 7401) * NEON_COLS.length)];
    const b = NEON_COLS[(NEON_COLS.indexOf(a) + 1 + Math.floor(hash01(lot.tx, lot.ty, 7402) * 3)) % NEON_COLS.length];
    const half = Math.min(hu - 0.08, 0.34);
    if (half >= 0.08) {
      // Transom-height neon fascia strictly inside lot bounds with >= 1mm clearance between rail, tube & blade
      const vRail = hv - 0.056;
      f.box(f.b.m, 0, 0.150, vRail - 0.008, half * 2 + 0.02, 0.028, 0.010, IRON);
      f.box(f.b.e, 0, 0.160, vRail + 0.004, half * 2, 0.012, 0.010, a, { e: 3.85 });
      f.box(f.b.e, 0, 0.148, vRail + 0.004, half * 1.75, 0.008, 0.010, b, { e: 3.78 });
      detail(f, () => {
        // Inward steel standoff arms anchoring the fascia to the building wall
        for (const s of [-0.65, 0.65]) {
          f.box(f.b.m, s * half, 0.156, vRail - 0.026, 0.012, 0.012, 0.024, IRON);
        }
        // Slim perpendicular blade sign cleanly proud of bracket (max v = hv - 0.006 <= hv)
        const side = hash01(lot.tx, lot.ty, 7403) < 0.5 ? -1 : 1;
        const bu = side * (half - 0.02);
        f.box(f.b.m, bu, 0.225, vRail - 0.016, 0.008, 0.012, 0.022, IRON);
        f.box(f.b.e, bu, 0.185, vRail + 0.024, 0.014, 0.105, 0.052, b, { e: 3.85 });
      });
    }
  }

  if ((bits & ORD_LOOK.HERITAGE) !== 0) {
    detail(f, () => {
      const uOff = Math.max(0.08, hu - 0.14);
      const v = hv - 0.045;
      for (const side of [-1, 1]) {
        const u = side * uOff;
        f.cyl(f.b.s, u, 0, v, 0.016, 0.026, VERDIGRIS, 6);
        f.cyl(f.b.m, u, 0.026, v, 0.008, 0.155, VERDIGRIS, 6);
        f.cyl(f.b.m, u, 0.175, v, 0.012, 0.01, BRASS, 6);
        if (lit) {
          f.box(f.b.e, u, 0.185, v, 0.022, 0.032, 0.022, LAMP_WARM, { e: 2.75 });
        } else {
          f.box(f.b.s, u, 0.185, v, 0.022, 0.032, 0.022, LAMP_OFF);
        }
        f.box(f.b.s, u, 0.218, v, 0.03, 0.008, 0.03, VERDIGRIS);
        f.cyl(f.b.s, u, 0.226, v, 0.002, 0.014, BRASS, 4);
      }
      // Blue-and-gold heritage landmark plaque bollard near front center so preservation reads clearly in daylight
      if (hu >= 0.24) {
        const pu = (hash01(lot.tx, lot.ty, 7408) < 0.5 ? -1 : 1) * Math.min(0.08, uOff * 0.45);
        f.cyl(f.b.m, pu, 0, v, 0.007, 0.055, IRON, 5);
        f.box(f.b.s, pu, 0.055, v, 0.042, 0.028, 0.008, PLAQUE_BLUE, { top: BRASS });
      }
    });
  }
}
