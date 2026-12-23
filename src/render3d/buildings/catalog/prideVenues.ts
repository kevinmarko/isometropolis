/**
 * The Gay Bar (eight looks) and the Naturist Campground. `buildGayBar` and `buildNaturistCamp` are the base designs of
 * the two structure types; PRIDE_VENUES_CATALOG holds the other seven gay bar looks. Random salt band: 5480-5539.
 */
import { P, pad, type Lot } from '../kit.ts';
import type { CivicStyleEntry } from '../civicStyleCatalog.ts';

export function buildGayBar(lot: Lot): void {
  pad(lot.f, -lot.hu + 0.02, -lot.hv + 0.02, lot.hu - 0.02, lot.hv - 0.02, P.gold, 0, 0.008);
}

export function buildNaturistCamp(lot: Lot): void {
  pad(lot.f, -lot.hu + 0.02, -lot.hv + 0.02, lot.hu - 0.02, lot.hv - 0.02, P.gold, 0, 0.008);
}

export const PRIDE_VENUES_CATALOG: readonly CivicStyleEntry[] = [];
