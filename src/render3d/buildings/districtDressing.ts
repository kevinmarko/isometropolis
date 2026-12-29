/**
 * Street props that show a district's specialty (docs/features/district-identity.md). Called by the lot loop after a
 * building is drawn, only for lots whose tile belongs to an Arts, Financial, Historic Waterfront or Night Market district.
 *   - Arts District:        tall banner poles with hanging pennants, cafe tables under bright parasols.
 *   - Financial District:   stone planters with hedges, benches, tall twin-head cool-white lamps.
 *   - Historic Waterfront:  cafe tables with parasols, heritage lanterns (brass and harbour green).
 *   - Night Market:         food trucks and neon arches (real shops and venues only).
 * Everything goes into the existing merged chunk batches (no new meshes or draw calls), is deterministic from the lot's
 * tile coordinates and building type (no saved state, no randomness), sits on the street side of the lot (v within about
 * 0.09 of the front edge, u inside the side walls), and is near-only detail, so far zoom drops it. [review-fix] L1:
 * sizes are about 2.3x the first version (banner poles 0.30, tables 0.05 radius, trucks 0.30 long) with saturated
 * colours so they read from zoom 1.2, and the shares are higher (see PROP_CHANCE). Neon uses the neon emissive band
 * (0.9..2.0); lamps use the steady band (2.5+).
 */
import type { DistrictSpecialization, StructureType, Tile } from '../../types.ts';
import { isIdentitySpec, isNightMarketVenue, type IdentitySpec } from '../../sim/districtIdentity.ts';
import { detail, flagPole, hash01, rgb, type Lot, type RGB } from './kit.ts';

export type PropKind = 'banner' | 'cafe_tables' | 'planters' | 'bench' | 'bright_lamp' | 'lantern' | 'food_truck' | 'neon_arch' | 'lantern_string';

const NONE: readonly PropKind[] = Object.freeze([]);

/** Share of eligible lots that get each prop (per salt), documented in the feature doc. */
export const PROP_CHANCE = {
  banner: 0.5,
  arts_cafe: 0.55,
  planters: 0.55,
  bench: 0.35,
  bright_lamp: 0.45,
  waterfront_cafe: 0.55,
  lantern: 0.45,
  /** Lanterns on lots beside the water, a quay or a plaza. */
  lantern_quay: 0.8,
  food_truck: 0.3,
  neon_arch: 0.3,
  /** Strings of paper lanterns on the other (non-shop) street lots of a Night Market. */
  lantern_string: 0.4,
} as const;

/**
 * Building types that count as a street shop: cafe tables go in front of them (Arts, Waterfront) and, with the
 * nightlife venues, they are the only lots a Night Market truck or arch may stand at. Office towers, banks and houses
 * are not shops even when their tile is zoned commercial.
 */
export const STREET_SHOPS: ReadonlySet<StructureType> = new Set<StructureType>([
  'market',
  'bistro',
  'grocer',
  'tavern',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'emporium',
  'shophouse',
  'mixed_block',
  'mixed_tower',
]);

/**
 * Night Market lots that are not shops but still get a string of lanterns across the frontage (residential and
 * department-store street frontage). Offices, banks, industry and civic buildings get nothing.
 */
export const LANTERN_STRING_HOSTS: ReadonlySet<StructureType> = new Set<StructureType>([
  'apartment',
  'townhouse',
  'villa',
  'house',
  'department_store',
  'showroom',
  'grand_hotel',
]);

/** Extra facts about the lot the plan can use. All optional so older callers and tests keep working. */
export interface PropLotInfo {
  /** The lot's building type. When omitted, a shop is any lot zoned 'commercial' (legacy behaviour). */
  st?: StructureType;
  /** The lot stands beside water, a quay or a plaza (Historic Waterfront widens its props to these lots). */
  waterside?: boolean;
}

function isShopLot(zone: string, st: StructureType | undefined): boolean {
  return st === undefined ? zone === 'commercial' || zone === 'mixed' : STREET_SHOPS.has(st);
}

/** Which props a lot gets, from its tile coordinates, zone and building type. Pure and deterministic. */
export function districtPropPlan(
  spec: DistrictSpecialization | undefined,
  tx: number,
  ty: number,
  zone: string,
  info: PropLotInfo = {}
): readonly PropKind[] {
  if (!isIdentitySpec(spec)) return NONE;
  const shop = isShopLot(zone, info.st);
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
    case 'historic_waterfront': {
      const quay = info.waterside === true;
      if ((shop || quay) && hash01(tx, ty, 7821) < PROP_CHANCE.waterfront_cafe) out.push('cafe_tables');
      if (hash01(tx, ty, 7822) < (quay ? PROP_CHANCE.lantern_quay : PROP_CHANCE.lantern)) out.push('lantern');
      break;
    }
    case 'night_market': {
      // Real shops and night venues only (an office tower on commercial land is not a market stall).
      const eligible = info.st === undefined ? zone === 'commercial' || zone === 'mixed' : STREET_SHOPS.has(info.st) || isNightMarketVenue(info.st);
      if (!eligible) {
        if (info.st !== undefined && LANTERN_STRING_HOSTS.has(info.st) && hash01(tx, ty, 7837) < PROP_CHANCE.lantern_string) out.push('lantern_string');
        break;
      }
      const r = hash01(tx, ty, 7831);
      if (r < PROP_CHANCE.food_truck) out.push('food_truck');
      else if (r < PROP_CHANCE.food_truck + PROP_CHANCE.neon_arch) out.push('neon_arch');
      break;
    }
  }
  return out;
}

const WATERSIDE_STRUCTURES: ReadonlySet<string> = new Set(['quay', 'pedestrian_street', 'service_plaza']);

/** True when the lot's footprint is within 2 tiles of water, or touches a quay, pedestrian street or plaza. */
export function isWatersideLot(lot: Pick<Lot, 'tiles' | 'tx' | 'ty' | 'w' | 'h' | 'waterWorld'>): boolean {
  if (lot.waterWorld.some(Boolean)) return true;
  const { tiles, tx, ty, w, h } = lot;
  for (let y = ty - 2; y < ty + h + 2; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = tx - 2; x < tx + w + 2; x++) {
      const t: Tile | undefined = row[x];
      if (!t) continue;
      if (t.terrain === 'water' || t.terrain === 'deep_water') return true;
      const ring = x >= tx - 1 && x <= tx + w && y >= ty - 1 && y <= ty + h;
      if (ring && (WATERSIDE_STRUCTURES.has(t.structure) || t.parkStyle === 'town_square' || t.parkStyle === 'beach_boardwalk')) return true;
    }
  }
  return false;
}

const BANNER_COLS: readonly RGB[] = [rgb('#e0218a'), rgb('#00b3a4'), rgb('#ff9f0a'), rgb('#6d4aff')];
const TRUCK_COLS: readonly RGB[] = [rgb('#f2b631'), rgb('#1fa59a'), rgb('#d9402f'), rgb('#f3ead2')];
const NEON_COLS: readonly RGB[] = [rgb('#ff4fa3'), rgb('#38e8ff'), rgb('#b36bff'), rgb('#ffb347')];
const IRON = rgb('#2f353d');
const CREAM = rgb('#f1e8d2');
const HEDGE = rgb('#2f8f3a');
const PLANTER = rgb('#a29d92');
const WOOD = rgb('#a8672a');
const TIRE = rgb('#1f2328');
const BRASS = rgb('#d4a93c');
const HARBOUR_GREEN = rgb('#2c6a52');
const LAMP_COOL = rgb('#cfe9ff');
const LAMP_WARM = rgb('#ffd890');
const LAMP_OFF = rgb('#5a5f66');
const WINDSCREEN = rgb('#34536b');
const ARTS_PARASOLS: readonly RGB[] = [rgb('#e0218a'), rgb('#00b3a4'), rgb('#ff9f0a'), rgb('#6d4aff')];
const PARASOLS: readonly RGB[] = [rgb('#f1e8d2'), rgb('#3f78b5'), rgb('#c0392b'), rgb('#e9a92a')];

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
  const waterside = spec === 'historic_waterfront' ? isWatersideLot(lot) : false;
  const plan = districtPropPlan(spec, lot.tx, lot.ty, lot.t.zone, { st: lot.st, waterside });
  if (plan.length === 0) return;
  const lit = lot.lit > 0;
  const f = lot.f;
  const tx = lot.tx;
  const ty = lot.ty;
  const vFront = hv - 0.042; // centre line of the props: the strip in front of the facade, on the street side
  detail(f, () => {
    for (const kind of plan) {
      switch (kind) {
        case 'banner': {
          const col = BANNER_COLS[Math.floor(hash01(tx, ty, 7803) * BANNER_COLS.length)];
          // Tall pole with a fluttering pennant on the left (its cloth runs toward +u, so the pole stays on the left edge).
          flagPole(f, -hu + 0.09, vFront, 0, 0.38, col);
          // A hanging street banner on the right pole when the lot is wide enough.
          if (hu >= 0.45) {
            const col2 = BANNER_COLS[(BANNER_COLS.indexOf(col) + 1 + Math.floor(hash01(tx, ty, 7804) * 3)) % BANNER_COLS.length];
            const u = hu - 0.09;
            f.cyl(f.b.m, u, 0, vFront, 0.009, 0.4, IRON, 5);
            f.box(f.b.m, u - 0.045, 0.37, vFront, 0.11, 0.012, 0.012, IRON);
            f.box(f.b.s, u - 0.048, 0.1, vFront, 0.08, 0.27, 0.01, col2);
            f.box(f.b.s, u - 0.048, 0.15, vFront, 0.05, 0.034, 0.012, CREAM); // a cream emblem band so it reads as a banner
          }
          break;
        }
        case 'cafe_tables': {
          const n = hu >= 0.45 ? 2 : 1;
          const vT = vFront + 0.012;
          for (let i = 0; i < n; i++) {
            const u = (n === 1 ? 0 : i === 0 ? -1 : 1) * Math.min(hu - 0.13, 0.26);
            f.cyl(f.b.m, u, 0, vT, 0.008, 0.06, IRON, 4);
            f.cyl(f.b.s, u, 0.06, vT, 0.05, 0.011, CREAM, 6);
            for (const cu of [-0.075, 0.075]) {
              f.box(f.b.s, u + cu, 0, vT, 0.034, 0.05, 0.034, WOOD, { noBottom: true });
            }
            if (spec === 'arts_district' || i === 0) {
              const pc =
                spec === 'arts_district'
                  ? ARTS_PARASOLS[Math.floor(hash01(tx + i, ty, 7805) * ARTS_PARASOLS.length)]
                  : PARASOLS[Math.floor(hash01(tx, ty, 7823) * PARASOLS.length)];
              f.cyl(f.b.m, u, 0.07, vT, 0.005, 0.1, IRON, 4);
              f.cyl(f.b.s, u, 0.16, vT, 0.095, 0.03, pc, 6, 0.008);
            }
          }
          break;
        }
        case 'planters': {
          for (const side of [-1, 1]) {
            const u = side * (hu - 0.14);
            f.box(f.b.s, u, 0, vFront, 0.12, 0.055, 0.05, PLANTER, { top: HEDGE });
            f.box(f.b.s, u, 0.055, vFront, 0.1, 0.05, 0.04, HEDGE);
            // a cool uplight strip on the planter face: the Financial District's night signature (steady band, powered lots only)
            if (lit) f.box(f.b.e, u, 0.018, vFront + 0.0255, 0.09, 0.012, 0.004, LAMP_COOL, { e: LAMP_E });
          }
          break;
        }
        case 'bench': {
          const u = hash01(tx, ty, 7814) < 0.5 ? -hu * 0.3 : hu * 0.3;
          f.box(f.b.s, u, 0.032, vFront + 0.008, 0.17, 0.014, 0.05, WOOD);
          f.box(f.b.s, u, 0.046, vFront - 0.014, 0.17, 0.05, 0.01, WOOD);
          for (const sg of [-1, 1]) f.box(f.b.m, u + sg * 0.065, 0, vFront + 0.008, 0.012, 0.032, 0.04, IRON);
          break;
        }
        case 'bright_lamp': {
          const u = hu * 0.52;
          f.cyl(f.b.m, u, 0, vFront, 0.009, 0.4, IRON, 5);
          f.box(f.b.m, u, 0.39, vFront, 0.22, 0.014, 0.016, IRON); // cross arm: a twin-head lamp is easy to tell from a street lamp
          for (const sg of [-1, 1]) {
            if (lit) f.box(f.b.e, u + sg * 0.09, 0.35, vFront, 0.07, 0.05, 0.07, LAMP_COOL, { e: LAMP_E });
            else f.box(f.b.s, u + sg * 0.09, 0.35, vFront, 0.07, 0.05, 0.07, LAMP_OFF);
          }
          break;
        }
        case 'lantern': {
          const u = -hu * 0.3;
          f.cyl(f.b.m, u, 0, vFront, 0.009, 0.2, HARBOUR_GREEN, 5);
          f.cyl(f.b.m, u, 0.2, vFront, 0.02, 0.016, BRASS, 5, 0.012);
          if (lit) f.box(f.b.e, u, 0.216, vFront, 0.06, 0.09, 0.06, LAMP_WARM, { e: 2.75 });
          else f.box(f.b.s, u, 0.216, vFront, 0.06, 0.09, 0.06, LAMP_OFF);
          f.box(f.b.m, u, 0.306, vFront, 0.08, 0.014, 0.08, BRASS);
          f.cyl(f.b.m, u, 0.32, vFront, 0.009, 0.03, BRASS, 5, 0.002);
          break;
        }
        case 'food_truck': {
          const body = TRUCK_COLS[Math.floor(hash01(tx, ty, 7832) * TRUCK_COLS.length)];
          const awn = TRUCK_COLS[(TRUCK_COLS.indexOf(body) + 2) % TRUCK_COLS.length];
          const u = (hash01(tx, ty, 7833) < 0.5 ? -1 : 1) * hu * 0.3;
          const vT = hv - 0.04;
          f.box(f.b.s, u, 0.026, vT, 0.3, 0.13, 0.07, body, { noBottom: true });
          f.box(f.b.s, u - 0.18, 0.026, vT, 0.07, 0.09, 0.066, body, { noBottom: true }); // cab
          f.box(f.b.s, u - 0.2, 0.07, vT, 0.03, 0.04, 0.068, WINDSCREEN, { noBottom: true }); // windscreen
          for (const wu of [-0.1, 0.1, -0.18]) {
            f.box(f.b.s, u + wu, 0, vT, 0.05, 0.05, 0.076, TIRE, { noBottom: true });
          }
          f.box(f.b.s, u + 0.02, 0.1, vT + 0.045, 0.22, 0.012, 0.04, awn); // coloured awning over the serving hatch
          if (lit) {
            const neon = NEON_COLS[Math.floor(hash01(tx, ty, 7834) * NEON_COLS.length)];
            f.box(f.b.e, u + 0.02, 0.055, vT + 0.036, 0.15, 0.04, 0.004, LAMP_WARM, { e: NEON_E }); // lit hatch
            f.box(f.b.e, u, 0.158, vT, 0.2, 0.026, 0.012, neon, { e: NEON_E }); // roof sign
          } else {
            f.box(f.b.s, u + 0.02, 0.055, vT + 0.036, 0.15, 0.04, 0.004, LAMP_OFF);
            f.box(f.b.s, u, 0.158, vT, 0.2, 0.026, 0.012, LAMP_OFF);
          }
          break;
        }
        case 'neon_arch': {
          const half = Math.min(0.26, hu * 0.6);
          const a = NEON_COLS[Math.floor(hash01(tx, ty, 7835) * NEON_COLS.length)];
          const b = NEON_COLS[(NEON_COLS.indexOf(a) + 1 + Math.floor(hash01(tx, ty, 7836) * 3)) % NEON_COLS.length];
          for (const side of [-1, 1]) f.cyl(f.b.m, side * half, 0, vFront, 0.01, 0.32, IRON, 5);
          const bar = lit ? f.b.e : f.b.s;
          const opts = lit ? { e: NEON_E } : {};
          const col = lit ? a : LAMP_OFF;
          const col2 = lit ? b : LAMP_OFF;
          f.box(bar, 0, 0.32, vFront, half * 2 + 0.03, 0.026, 0.02, col, opts);
          for (const side of [-1, 1]) f.box(bar, side * (half - 0.04), 0.285, vFront, 0.05, 0.026, 0.02, col, opts);
          // A hanging sign board in a second neon colour so the arch reads as a gate to a market street.
          f.box(bar, 0, 0.19, vFront, 0.11, 0.09, 0.012, col2, opts);
          break;
        }
        case 'lantern_string': {
          // Two short masts with a sagging string of paper lanterns between them (neon band, powered lots only).
          const half = Math.min(0.36, hu - 0.1);
          for (const side of [-1, 1]) f.cyl(f.b.m, side * half, 0, vFront, 0.008, 0.3, IRON, 5);
          f.box(f.b.m, 0, 0.292, vFront, half * 2, 0.005, 0.005, IRON);
          const n = 7;
          const c0 = Math.floor(hash01(tx, ty, 7838) * NEON_COLS.length);
          for (let i = 0; i < n; i++) {
            const k = (i + 0.5) / n;
            const u = -half + k * half * 2;
            const sag = 0.05 * Math.sin(k * Math.PI);
            const col = NEON_COLS[(c0 + i) % NEON_COLS.length];
            if (lit) f.box(f.b.e, u, 0.25 - sag, vFront, 0.04, 0.05, 0.04, col, { e: NEON_E });
            else f.box(f.b.s, u, 0.25 - sag, vFront, 0.04, 0.05, 0.04, LAMP_OFF);
          }
          break;
        }
      }
    }
  });
}

export type { IdentitySpec };
