/**
 * Street props that show a district's specialty (docs/features/district-identity.md). Called by the lot loop after a
 * building is drawn, only for lots whose tile belongs to an Arts, Financial, Historic Waterfront or Night Market district.
 *   - Arts District:        banner flags on slim poles, cafe tables.
 *   - Financial District:   tidy planters and benches, brighter cool-white lamps.
 *   - Historic Waterfront:  cafe tables with parasols, heritage lanterns.
 *   - Night Market:         food trucks and neon arches.
 * Everything goes into the existing merged chunk batches (no new meshes or draw calls), is deterministic from the lot's
 * tile coordinates (no saved state, no randomness), stays inside the lot's own footprint on the street side (v within
 * 0.058 of the front edge, u inside the side walls), is sparse (at most about one lot in three gets any prop), and is
 * near-only detail, so far zoom drops it. Neon uses the neon emissive band (0.9..2.0); lamps use the steady band (2.5+).
 */
import type { DistrictSpecialization } from '../../types.ts';
import { isIdentitySpec, type IdentitySpec } from '../../sim/districtIdentity.ts';
import { detail, flagPole, hash01, rgb, type Lot, type RGB } from './kit.ts';

export type PropKind = 'banner' | 'cafe_tables' | 'planters' | 'bench' | 'bright_lamp' | 'lantern' | 'food_truck' | 'neon_arch';

const NONE: readonly PropKind[] = Object.freeze([]);

/** Share of lots that get each prop (per salt), documented in the feature doc. */
export const PROP_CHANCE = {
  banner: 0.35,
  arts_cafe: 0.25,
  planters: 0.45,
  bench: 0.2,
  bright_lamp: 0.3,
  waterfront_cafe: 0.3,
  lantern: 0.25,
  food_truck: 0.2,
  neon_arch: 0.18,
} as const;

/** Which props a lot gets, from its tile coordinates and zone alone. Pure and deterministic. */
export function districtPropPlan(spec: DistrictSpecialization | undefined, tx: number, ty: number, zone: string): readonly PropKind[] {
  if (!isIdentitySpec(spec)) return NONE;
  const shop = zone === 'commercial';
  const out: PropKind[] = [];
  switch (spec) {
    case 'arts_district':
      if (hash01(tx, ty, 7801) < PROP_CHANCE.banner) out.push('banner');
      if (shop && hash01(tx, ty, 7802) < PROP_CHANCE.arts_cafe) out.push('cafe_tables');
      break;
    case 'financial_district':
      if (hash01(tx, ty, 7811) < PROP_CHANCE.planters) out.push('planters');
      if (hash01(tx, ty, 7812) < PROP_CHANCE.bench) out.push('bench');
      if (hash01(tx, ty, 7813) < PROP_CHANCE.bright_lamp) out.push('bright_lamp');
      break;
    case 'historic_waterfront':
      if (shop && hash01(tx, ty, 7821) < PROP_CHANCE.waterfront_cafe) out.push('cafe_tables');
      if (hash01(tx, ty, 7822) < PROP_CHANCE.lantern) out.push('lantern');
      break;
    case 'night_market': {
      if (!shop) break;
      const r = hash01(tx, ty, 7831);
      if (r < PROP_CHANCE.food_truck) out.push('food_truck');
      else if (r < PROP_CHANCE.food_truck + PROP_CHANCE.neon_arch) out.push('neon_arch');
      break;
    }
  }
  return out;
}

const BANNER_COLS: readonly RGB[] = [rgb('#d946a8'), rgb('#14b8a6'), rgb('#f59e0b'), rgb('#7c5cff')];
const TRUCK_COLS: readonly RGB[] = [rgb('#e8b33a'), rgb('#2aa198'), rgb('#cf4a3c'), rgb('#efe6cf')];
const NEON_COLS: readonly RGB[] = [rgb('#ff4fa3'), rgb('#38e8ff'), rgb('#b36bff'), rgb('#ffb347')];
const IRON = rgb('#2f353d');
const CREAM = rgb('#efe6d2');
const HEDGE = rgb('#3f7d3a');
const PLANTER = rgb('#8d8a82');
const WOOD = rgb('#8b5a2b');
const TIRE = rgb('#1f2328');
const BRASS = rgb('#c9a24a');
const LAMP_COOL = rgb('#e6f4ff');
const LAMP_WARM = rgb('#ffd890');
const LAMP_OFF = rgb('#5a5f66');
const PARASOLS: readonly RGB[] = [rgb('#e8e0cc'), rgb('#4f7fb0'), rgb('#b8453a')];

/** Neon band for arches and truck signs (0.90-2.0; the shader flickers this band). */
const NEON_E = 1.5;
/** Steady architectural-accent band for lamps (2.5+). */
const LAMP_E = 2.9;

/** Draws the props for `lot`, which belongs to a district of `spec`. */
export function emitDistrictDressing(lot: Lot, spec: DistrictSpecialization): void {
  if (!isIdentitySpec(spec)) return;
  if (lot.abandoned || lot.damaged || lot.scorched) return;
  const hu = lot.hu;
  const hv = lot.hv;
  if (hu < 0.3 || hv < 0.3) return;
  const plan = districtPropPlan(spec, lot.tx, lot.ty, lot.t.zone);
  if (plan.length === 0) return;
  const lit = lot.lit > 0;
  const f = lot.f;
  const tx = lot.tx;
  const ty = lot.ty;
  const vFront = hv - 0.032; // centre line of the props: the last 0.058 of the lot, on the street side
  detail(f, () => {
    for (const kind of plan) {
      switch (kind) {
        case 'banner': {
          const col = BANNER_COLS[Math.floor(hash01(tx, ty, 7803) * BANNER_COLS.length)];
          // Fluttering pennant on the left (its cloth runs toward +u, so the pole stays on the left edge).
          flagPole(f, -hu + 0.07, vFront, 0, 0.17, col);
          // A hanging banner on the right pole when the lot is wide enough.
          if (hu >= 0.45) {
            const col2 = BANNER_COLS[(BANNER_COLS.indexOf(col) + 1 + Math.floor(hash01(tx, ty, 7804) * 3)) % BANNER_COLS.length];
            const u = hu - 0.07;
            f.cyl(f.b.m, u, 0, vFront, 0.005, 0.17, IRON, 5);
            f.box(f.b.m, u - 0.016, 0.152, vFront, 0.034, 0.006, 0.006, IRON);
            f.box(f.b.s, u - 0.018, 0.058, vFront, 0.024, 0.092, 0.004, col2);
          }
          break;
        }
        case 'cafe_tables': {
          const n = hu >= 0.45 ? 2 : 1;
          for (let i = 0; i < n; i++) {
            const u = (n === 1 ? 0 : i === 0 ? -1 : 1) * Math.min(hu - 0.1, 0.24);
            f.cyl(f.b.m, u, 0, vFront, 0.004, 0.026, IRON, 5);
            f.cyl(f.b.s, u, 0.026, vFront, 0.02, 0.006, CREAM, 8);
            for (const [cu, cv] of [[-0.03, 0], [0.03, 0]] as const) {
              f.box(f.b.s, u + cu, 0, vFront + cv, 0.014, 0.022, 0.014, WOOD, { noBottom: true });
            }
            if (spec === 'historic_waterfront' && i === 0) {
              const pc = PARASOLS[Math.floor(hash01(tx, ty, 7823) * PARASOLS.length)];
              f.cyl(f.b.m, u, 0.03, vFront, 0.003, 0.07, IRON, 4);
              f.cyl(f.b.s, u, 0.092, vFront, 0.03, 0.014, pc, 6, 0.004);
            }
          }
          break;
        }
        case 'planters': {
          for (const side of [-1, 1]) {
            const u = side * (hu - 0.09);
            f.box(f.b.s, u, 0, vFront, 0.05, 0.026, 0.028, PLANTER, { top: HEDGE });
            f.box(f.b.s, u, 0.026, vFront, 0.04, 0.018, 0.02, HEDGE);
          }
          break;
        }
        case 'bench': {
          const u = hash01(tx, ty, 7814) < 0.5 ? -hu * 0.3 : hu * 0.3;
          f.box(f.b.s, u, 0.016, vFront + 0.004, 0.08, 0.008, 0.02, WOOD);
          f.box(f.b.s, u, 0.024, vFront - 0.008, 0.08, 0.02, 0.004, WOOD);
          for (const s of [-1, 1]) f.box(f.b.m, u + s * 0.03, 0, vFront + 0.004, 0.006, 0.016, 0.016, IRON);
          break;
        }
        case 'bright_lamp': {
          const u = hu * 0.52;
          f.cyl(f.b.m, u, 0, vFront, 0.005, 0.17, IRON, 6);
          f.box(f.b.m, u, 0.168, vFront, 0.026, 0.006, 0.026, IRON);
          if (lit) f.box(f.b.e, u, 0.176, vFront, 0.02, 0.02, 0.02, LAMP_COOL, { e: LAMP_E });
          else f.box(f.b.s, u, 0.176, vFront, 0.02, 0.02, 0.02, LAMP_OFF);
          break;
        }
        case 'lantern': {
          const u = -hu * 0.3;
          f.cyl(f.b.m, u, 0, vFront, 0.005, 0.11, IRON, 6);
          f.cyl(f.b.m, u, 0.11, vFront, 0.011, 0.01, BRASS, 6);
          if (lit) f.box(f.b.e, u, 0.12, vFront, 0.02, 0.028, 0.02, LAMP_WARM, { e: 2.75 });
          else f.box(f.b.s, u, 0.12, vFront, 0.02, 0.028, 0.02, LAMP_OFF);
          f.box(f.b.m, u, 0.148, vFront, 0.026, 0.006, 0.026, IRON);
          break;
        }
        case 'food_truck': {
          const body = TRUCK_COLS[Math.floor(hash01(tx, ty, 7832) * TRUCK_COLS.length)];
          const u = (hash01(tx, ty, 7833) < 0.5 ? -1 : 1) * hu * 0.28;
          f.box(f.b.s, u, 0.012, vFront, 0.17, 0.07, 0.044, body, { noBottom: true });
          f.box(f.b.s, u - 0.095, 0.012, vFront, 0.03, 0.05, 0.04, body, { noBottom: true }); // cab
          for (const wu of [-0.055, 0.055]) {
            f.box(f.b.s, u + wu, 0, vFront, 0.022, 0.02, 0.048, TIRE, { noBottom: true });
          }
          f.box(f.b.s, u + 0.01, 0.052, hv - 0.008, 0.12, 0.006, 0.01, CREAM); // awning over the serving hatch
          if (lit) {
            const neon = NEON_COLS[Math.floor(hash01(tx, ty, 7834) * NEON_COLS.length)];
            f.box(f.b.e, u + 0.01, 0.034, hv - 0.0105, 0.08, 0.016, 0.003, LAMP_WARM, { e: NEON_E }); // lit hatch
            f.box(f.b.e, u, 0.088, vFront, 0.07, 0.008, 0.01, neon, { e: NEON_E }); // roof sign
          } else {
            f.box(f.b.s, u + 0.01, 0.034, hv - 0.0105, 0.08, 0.016, 0.003, LAMP_OFF);
          }
          break;
        }
        case 'neon_arch': {
          const half = Math.min(0.13, hu * 0.55);
          const a = NEON_COLS[Math.floor(hash01(tx, ty, 7835) * NEON_COLS.length)];
          for (const side of [-1, 1]) f.cyl(f.b.m, side * half, 0, vFront, 0.004, 0.15, IRON, 5);
          const bar = lit ? f.b.e : f.b.s;
          const opts = lit ? { e: NEON_E } : {};
          const col = lit ? a : LAMP_OFF;
          f.box(bar, 0, 0.15, vFront, half * 2 + 0.012, 0.01, 0.01, col, opts);
          for (const side of [-1, 1]) f.box(bar, side * (half - 0.018), 0.138, vFront, 0.026, 0.01, 0.01, col, opts);
          break;
        }
      }
    }
  });
}

export type { IdentitySpec };
