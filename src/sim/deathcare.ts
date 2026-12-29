/**
 * Deathcare simulation: Cemeteries, Crematoria, and Hearses.
 *
 * Mortality scales with city population, aging district cohorts, low citizen health, and active outbreaks or
 * disasters. Hamlets below DEATHCARE_MIN_POP have zero deathcare backlog or penalties.
 *
 * Both Cemeteries and Crematoria require road access to operate and dispatch hearses.
 * Cemeteries absorb burials up to a fixed lot capacity (`CEMETERY_CAPACITY_PER_LOT * level`), saved per tile on
 * `Tile.cemeteryUsed`. Full or near-full cemeteries can either Transfer to Crematorium (`cemeteryTransferring`)
 * to reclaim burial plots or be Consecrated as a Historic Memorial Park (`cemeteryConsecrated`).
 */
import type { Civilization, Coord, DeathcareReport, Tile, WorldContext } from '../types.ts';
import { getDepartmentBudgetMult, getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import { isRoadPassable } from './maritime.ts';
import { evacuationDeathcareMultiplier } from './evacuation.ts';

export const DEATHCARE_MIN_POP = 60;
export const CEMETERY_CAPACITY_PER_LOT = 1200;
export const CEMETERY_ABSORB_PER_TICK = 3;
export const CREMATORIUM_RATE_PER_TICK = 4;
export const CREMATORIUM_TRANSFER_PER_TICK = 6;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

export function cemeteryLotCapacity(t: Pick<Tile, 'level'>): number {
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  return CEMETERY_CAPACITY_PER_LOT * lv;
}

/**
 * Why this cemetery cannot be bulldozed or built over, or null when it can (or the tile is no cemetery). Burials stay
 * until they are transferred to a crematorium, so clearing and rebuilding is not a free way to empty one; a
 * consecrated memorial park is permanent. Both are recorded on the main tile only.
 */
export function cemeteryKeepReason(tiles: Tile[][], t: Tile | undefined): string | null {
  if (t?.structure !== 'cemetery') return null;
  const o = t.multiTileOrigin;
  const main = (o ? tiles[o.y]?.[o.x] : undefined) ?? t;
  if (main.cemeteryConsecrated) return 'A Memorial Park is permanent.';
  if ((main.cemeteryUsed ?? 0) <= 0) return null;
  return 'This cemetery holds burials. Transfer them to a Crematorium (Age III) first, or consecrate it as a Memorial Park.';
}

/** A cemetery's records go when it does, so the bare ground, or a new cemetery there, starts clean. */
export function clearCemeteryRecords(t: Tile): void {
  if (t.cemeteryUsed !== undefined) t.cemeteryUsed = undefined;
  if (t.cemeteryTransferring !== undefined) t.cemeteryTransferring = undefined;
  if (t.cemeteryConsecrated !== undefined) t.cemeteryConsecrated = undefined;
}

/** True if the facility is marked `roadConnected` or borders a passable road around its footprint. */
export function hasDeathcareRoadAccess(tiles: Tile[][] | undefined, t: Tile): boolean {
  if (t.roadConnected) return true;
  if (!tiles || tiles.length === 0) return false;
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  const { w, h } = getMultiTileSize(t);
  for (let dy = -1; dy <= h; dy++) {
    for (let dx = -1; dx <= w; dx++) {
      const inside = dx >= 0 && dx < w && dy >= 0 && dy < h;
      if (inside) continue;
      // Only check orthogonal edge perimeter (not diagonal corners)
      const isCorner = (dx === -1 || dx === w) && (dy === -1 || dy === h);
      if (isCorner) continue;
      const nb = tiles[oy + dy]?.[ox + dx];
      if (nb && isRoadPassable(nb)) return true;
    }
  }
  return false;
}

/**
 * The one rule for where a hearse can be based, shared by hearse spawning (civAi.ts) and re-homing (units.ts) so they
 * cannot disagree: the civ's own finished building, on its main tile. A cemetery must not be a memorial park and needs
 * free plots (or be emptying into a crematorium); a crematorium needs power and water. Spawning also asks for a road;
 * it may only ever be stricter than this, or a hearse would be removed as soon as it appeared.
 */
export function isHearseHome(t: Tile | undefined, civId: number): boolean {
  if (!t || t.ownerCivId !== civId || t.buildProgress < 100 || !isMultiTilePrimary(t)) return false;
  if (t.structure === 'cemetery') {
    if (t.cemeteryConsecrated) return false;
    return Boolean(t.cemeteryTransferring) || (t.cemeteryUsed ?? 0) < cemeteryLotCapacity(t);
  }
  return t.structure === 'crematorium' && Boolean(t.powered && t.watered);
}

/**
 * Evaluates one civilization's deathcare state for the current world tick, updating `civ.pendingDeceased`,
 * `Tile.cemeteryUsed`, and `civ.deathcareReport`.
 *
 * Pass `advanceTick = true` once per macro tick (inside stepCivilizationsTick) so reload/evaluation-only calls
 * never double-count deaths.
 */
export function stepDeathcareTick(
  ctx: Pick<WorldContext, 'units' | 'activeDisaster' | 'crisisSettings'> &
    Partial<Pick<WorldContext, 'tiles' | 'markTileDirty' | 'paceYearTicks'>>,
  civ: Civilization,
  ownedTiles: readonly Tile[],
  advanceTick: boolean
): DeathcareReport {
  const pop = Math.max(0, Math.round(civ.population || 0));
  const budgetMult = getDepartmentBudgetMult(civ, 'educationHealth', 'health');

  let cemeteryUsed = 0;
  let cemeteryCapacity = 0;
  let crematoriumRate = 0;
  let operationalCrematoria = 0;
  let operationalCrematoriaLevelSum = 0;
  let disconnectedFacilities = 0;
  let unservicedUtilities = 0;
  const unservicedFacilityCoords: Coord[] = [];
  let transferringCemeteries = 0;
  let consecratedCemeteries = 0;
  let plaguedCount = 0;

  const activeCemeteries: Tile[] = [];
  const transferList: Tile[] = [];

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.plagueTimer > 0) plaguedCount++;
    // Plots are counted on the main tile only. Older saves can hold burials in a large cemetery's other cells.
    if (t.structure === 'cemetery' && t.cemeteryUsed !== undefined && !isMultiTilePrimary(t)) {
      t.cemeteryUsed = undefined;
      ctx.markTileDirty?.(t.x, t.y);
    }
    if (t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
    if (t.structure === 'cemetery') {
      if (t.cemeteryConsecrated) {
        consecratedCemeteries++;
        continue;
      }
      const roadOk = hasDeathcareRoadAccess(ctx.tiles, t);
      if (!roadOk) {
        disconnectedFacilities++;
        unservicedFacilityCoords.push({ x: t.x, y: t.y });
        continue;
      }
      const cap = cemeteryLotCapacity(t);
      const used = clamp(Math.round((t.cemeteryUsed ?? 0) * 100) / 100, 0, cap);
      if (t.cemeteryUsed !== used) t.cemeteryUsed = used;
      cemeteryUsed += used;
      cemeteryCapacity += cap;
      if (t.cemeteryTransferring) {
        if (used > 0) {
          transferringCemeteries++;
          transferList.push(t);
        } else if (advanceTick) {
          t.cemeteryTransferring = false;
          ctx.markTileDirty?.(t.x, t.y);
        }
      } else if (used < cap) {
        activeCemeteries.push(t);
      }
    } else if (t.structure === 'crematorium') {
      const roadOk = hasDeathcareRoadAccess(ctx.tiles, t);
      if (!roadOk) {
        disconnectedFacilities++;
        unservicedFacilityCoords.push({ x: t.x, y: t.y });
        continue;
      }
      if (t.powered && t.watered) {
        const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
        crematoriumRate += CREMATORIUM_RATE_PER_TICK * lv * budgetMult;
        operationalCrematoria++;
        operationalCrematoriaLevelSum += lv;
      } else {
        unservicedUtilities++;
        unservicedFacilityCoords.push({ x: t.x, y: t.y });
      }
    }
  }

  let activeHearses = 0;
  for (let i = 0; i < ctx.units.length; i++) {
    const u = ctx.units[i];
    if (u.hp > 0 && u.civId === civ.id && u.role === 'hearse') activeHearses++;
  }

  // Inspect districtCohorts for aging-ward pressure and hotspot reporting.
  let hotspotDistrictName: string | undefined;
  let maxSeniorDemand = 1.05;
  let cohortSeniorSum = 0;
  let cohortPopSum = 0;
  for (const dc of civ.demographics?.districtCohorts ?? []) {
    if (dc.population > 0) {
      cohortSeniorSum += dc.seniorSharePct * dc.population;
      cohortPopSum += dc.population;
    }
    if (dc.seniorCareDemandFactor >= 1.15 && dc.seniorCareDemandFactor > maxSeniorDemand) {
      maxSeniorDemand = dc.seniorCareDemandFactor;
      hotspotDistrictName = dc.districtName;
    }
  }
  const avgDistrictSeniorPct = cohortPopSum > 0 ? cohortSeniorSum / cohortPopSum : undefined;

  // Mortality rate per tick: scales with elderly share (city + aging district cohorts), low health, plague, or disasters.
  const elderlyShare =
    avgDistrictSeniorPct !== undefined
      ? avgDistrictSeniorPct / 100
      : civ.demographics?.seniorSharePct !== undefined
        ? civ.demographics.seniorSharePct / 100
        : 0.14;
  const agingCohortMult =
    avgDistrictSeniorPct !== undefined ? 1 + clamp((avgDistrictSeniorPct - 15) * 0.015, 0, 0.35) : 1;
  const healthDrag = civ.health < 55 ? (55 - civ.health) * 0.04 : 0;
  const plagueDrag = plaguedCount * 0.25;
  const disasterDrag =
    ctx.crisisSettings?.enabled !== false &&
    ctx.crisisSettings?.disasters !== false &&
    ctx.activeDisaster &&
    ctx.activeDisaster.targetCivId === civ.id &&
    ctx.activeDisaster.stage === 'impact'
      ? 1.2 * evacuationDeathcareMultiplier(ctx, civ)
      : 0;

  const baseDeathsPerTick =
    pop < DEATHCARE_MIN_POP
      ? 0
      : ((pop / 450) * (0.65 + elderlyShare * 2.4) + healthDrag + plagueDrag + disasterDrag) * agingCohortMult;
  // Yearly figures follow the pace (gameplay) year, the one the player sees: 96 ticks in production.
  const ticksPerYear = ctx.paceYearTicks ?? 12;
  const deathsPerYear = Math.round(baseDeathsPerTick * ticksPerYear);

  let pending = Math.max(0, Number(civ.pendingDeceased ?? 0));

  if (advanceTick) {
    // Transferring cemeteries empty plots into operational road-connected crematoria (scales by crematorium level).
    if (operationalCrematoria > 0 && transferList.length > 0) {
      let transferBudget = CREMATORIUM_TRANSFER_PER_TICK * operationalCrematoriaLevelSum * budgetMult;
      for (let i = 0; i < transferList.length && transferBudget > 0; i++) {
        const cem = transferList[i];
        const curUsed = cem.cemeteryUsed ?? 0;
        if (curUsed <= 0) {
          cem.cemeteryTransferring = false;
          continue;
        }
        const drained = Math.min(curUsed, transferBudget);
        const cap = cemeteryLotCapacity(cem);
        const prevTier = curUsed <= 0 ? 0 : Math.min(3, Math.ceil((curUsed / cap) * 3));
        const nextUsed = Math.max(0, Math.round((curUsed - drained) * 100) / 100);
        const nextTier = nextUsed <= 0 ? 0 : Math.min(3, Math.ceil((nextUsed / cap) * 3));
        cem.cemeteryUsed = nextUsed;
        cemeteryUsed = Math.max(0, cemeteryUsed - drained);
        transferBudget -= drained;
        if (nextUsed <= 0) {
          cem.cemeteryTransferring = false;
          ctx.markTileDirty?.(cem.x, cem.y);
        } else if (nextTier !== prevTier) {
          ctx.markTileDirty?.(cem.x, cem.y);
        }
      }
    }

    if (pop < DEATHCARE_MIN_POP) {
      pending = 0;
    } else {
      pending += baseDeathsPerTick;

      // Crematoria process first (road-connected, powered & watered).
      if (crematoriumRate > 0 && pending > 0) {
        const cremated = Math.min(pending, crematoriumRate);
        pending -= cremated;
      }

      // Open road-connected non-transferring cemeteries absorb up to CEMETERY_ABSORB_PER_TICK * level * budgetMult each.
      for (let i = 0; i < activeCemeteries.length && pending > 0; i++) {
        const cem = activeCemeteries[i];
        const cap = cemeteryLotCapacity(cem);
        const used = cem.cemeteryUsed ?? 0;
        const room = cap - used;
        if (room <= 0) continue;
        const lv = Math.max(1, Math.min(4, Math.round(cem.level || 1)));
        const absorb = Math.min(pending, room, CEMETERY_ABSORB_PER_TICK * lv * budgetMult);
        if (absorb > 0) {
          const prevTier = used <= 0 ? 0 : Math.min(3, Math.ceil((used / cap) * 3));
          const nextUsed = Math.min(cap, Math.round((used + absorb) * 100) / 100);
          const nextTier = nextUsed <= 0 ? 0 : Math.min(3, Math.ceil((nextUsed / cap) * 3));
          cem.cemeteryUsed = nextUsed;
          if (nextTier !== prevTier) ctx.markTileDirty?.(cem.x, cem.y);
          cemeteryUsed += absorb;
          pending -= absorb;
        }
      }

      const maxPending = Math.max(25, Math.round(pop * 0.2));
      pending = clamp(Math.round(pending * 100) / 100, 0, maxPending);
    }
    civ.pendingDeceased = pending;
  }

  const totalRatePerTick =
    crematoriumRate +
    activeCemeteries.reduce((s, t) => {
      if ((t.cemeteryUsed ?? 0) >= cemeteryLotCapacity(t)) return s;
      return s + CEMETERY_ABSORB_PER_TICK * Math.max(1, Math.min(4, Math.round(t.level || 1))) * budgetMult;
    }, 0);

  const coveragePct =
    pop < DEATHCARE_MIN_POP || baseDeathsPerTick <= 0
      ? 100
      : Math.round(clamp((totalRatePerTick / Math.max(0.1, baseDeathsPerTick)) * 100, 0, 100));

  const roundedPending = Math.round(pending);
  let status: DeathcareReport['status'] = 'healthy';
  let summary = 'Deathcare capacity is keeping up with demand.';
  if (disconnectedFacilities > 0 && pop >= DEATHCARE_MIN_POP) {
    summary = `${disconnectedFacilities} deathcare facilit${disconnectedFacilities === 1 ? 'y lacks' : 'ies lack'} road access and cannot dispatch hearses.`;
  } else if (unservicedUtilities > 0 && pop >= DEATHCARE_MIN_POP) {
    summary = `${unservicedUtilities} Crematori${unservicedUtilities === 1 ? 'um needs' : 'a need'} power and water to operate.`;
  } else if (transferringCemeteries > 0 && operationalCrematoria === 0) {
    summary = 'Cemetery transfer is paused: build a road-connected, powered & watered Crematorium.';
  } else if (hotspotDistrictName) {
    summary = `Aging cohort demand in ${hotspotDistrictName} — hearses prioritizing elder wards.`;
  }

  if (pop >= DEATHCARE_MIN_POP) {
    if (roundedPending > 15) {
      status = 'crisis';
      summary =
        disconnectedFacilities > 0
          ? 'Deceased are uncollected because deathcare facilities lack road access. Connect a road.'
          : unservicedUtilities > 0
            ? 'Deceased are uncollected because a Crematorium lacks power or water.'
            : cemeteryCapacity > 0 && cemeteryUsed >= cemeteryCapacity
              ? 'Cemeteries are full and deceased are uncollected. Transfer plots to a Crematorium or build a new one.'
              : 'Uncollected deceased are piling up. Build a Cemetery or Crematorium and connect roads.';
    } else if (
      roundedPending > 4 ||
      disconnectedFacilities > 0 ||
      unservicedUtilities > 0 ||
      (cemeteryCapacity > 0 && cemeteryUsed >= cemeteryCapacity * 0.9 && crematoriumRate <= 0)
    ) {
      status = 'strained';
      if (disconnectedFacilities > 0) {
        summary = `${disconnectedFacilities} Cemetery/Crematorium needs road access before hearses can serve the city.`;
      } else if (unservicedUtilities > 0) {
        summary = `${unservicedUtilities} Crematori${unservicedUtilities === 1 ? 'um requires' : 'a require'} power & water.`;
      } else if (cemeteryCapacity > 0 && cemeteryUsed >= cemeteryCapacity * 0.9) {
        summary = 'Cemeteries are nearly full. Transfer to a Crematorium or consecrate as a Historic Memorial Park.';
      } else {
        summary = 'Deathcare capacity is stretched thin. Add a Cemetery or Crematorium.';
      }
    }
  }

  const report: DeathcareReport = {
    deathsPerYear,
    pendingDeceased: roundedPending,
    cemeteryUsed: Math.round(cemeteryUsed),
    cemeteryCapacity,
    crematoriumCapacityPerYear: Math.round(crematoriumRate * ticksPerYear),
    coveragePct,
    activeHearses,
    disconnectedFacilities,
    unservicedUtilities,
    unservicedFacilityCoords,
    transferringCemeteries,
    consecratedCemeteries,
    hotspotDistrictName,
    status,
    summary,
  };
  civ.deathcareReport = report;
  return report;
}

export function toggleCemeteryTransferOnTile(
  ctx: Pick<WorldContext, 'tiles'>,
  civ: Civilization,
  x: number,
  y: number
): { ok: boolean; transferring: boolean; message: string } {
  const raw = ctx.tiles[y]?.[x];
  if (!raw) return { ok: false, transferring: false, message: 'No tile found.' };
  const ox = raw.multiTileOrigin ? raw.multiTileOrigin.x : raw.x;
  const oy = raw.multiTileOrigin ? raw.multiTileOrigin.y : raw.y;
  const primary = ctx.tiles[oy]?.[ox];
  if (!primary || primary.structure !== 'cemetery' || primary.ownerCivId !== civ.id || primary.buildProgress < 100) {
    return { ok: false, transferring: false, message: 'Select a completed cemetery.' };
  }
  if (primary.cemeteryConsecrated) {
    return { ok: false, transferring: false, message: 'Consecrated Historic Memorial Parks cannot be emptied.' };
  }
  if (!primary.cemeteryTransferring) {
    if ((primary.cemeteryUsed ?? 0) <= 0) {
      return { ok: false, transferring: false, message: 'This cemetery has no occupied plots to transfer.' };
    }
    let hasOpCrem = false;
    for (let ty = 0; ty < ctx.tiles.length && !hasOpCrem; ty++) {
      const row = ctx.tiles[ty];
      for (let tx = 0; tx < row.length; tx++) {
        const t = row[tx];
        if (
          t.ownerCivId === civ.id &&
          t.structure === 'crematorium' &&
          t.buildProgress >= 100 &&
          t.powered &&
          t.watered &&
          hasDeathcareRoadAccess(ctx.tiles, t)
        ) {
          hasOpCrem = true;
          break;
        }
      }
    }
    if (!hasOpCrem) {
      return {
        ok: false,
        transferring: false,
        message: 'Build a road-connected, powered & watered Crematorium first.',
      };
    }
    primary.cemeteryTransferring = true;
    return {
      ok: true,
      transferring: true,
      message: 'Cemetery transfer started — hearses and crematoria are reclaiming plots.',
    };
  }
  primary.cemeteryTransferring = false;
  return { ok: true, transferring: false, message: 'Cemetery transfer paused.' };
}

export function consecrateCemeteryOnTile(
  ctx: Pick<WorldContext, 'tiles' | 'markTileDirty'>,
  civ: Civilization,
  x: number,
  y: number
): { ok: boolean; message: string } {
  const raw = ctx.tiles[y]?.[x];
  if (!raw) return { ok: false, message: 'No tile found.' };
  const ox = raw.multiTileOrigin ? raw.multiTileOrigin.x : raw.x;
  const oy = raw.multiTileOrigin ? raw.multiTileOrigin.y : raw.y;
  const primary = ctx.tiles[oy]?.[ox];
  if (!primary || primary.structure !== 'cemetery' || primary.ownerCivId !== civ.id || primary.buildProgress < 100) {
    return { ok: false, message: 'Select a completed cemetery.' };
  }
  if (primary.cemeteryConsecrated) {
    return { ok: false, message: 'Already consecrated as a Historic Memorial Park.' };
  }
  const cap = cemeteryLotCapacity(primary);
  if ((primary.cemeteryUsed ?? 0) < cap * 0.85) {
    return {
      ok: false,
      message: `Cemetery must be at least 85% full (${Math.ceil(cap * 0.85)} plots) to consecrate as a Historic Memorial Park.`,
    };
  }
  primary.cemeteryConsecrated = true;
  primary.cemeteryTransferring = false;
  const { w, h } = getMultiTileSize(primary);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const sub = ctx.tiles[oy + dy]?.[ox + dx];
      if (!sub) continue;
      sub.historic = true;
      ctx.markTileDirty?.(sub.x, sub.y);
    }
  }
  return {
    ok: true,
    message: 'Consecrated as a Historic Memorial Park (+18 Land Value aura, -6 Smog, preserved permanently).',
  };
}

/** Health penalty (0..18) from uncollected deceased. Zero below DEATHCARE_MIN_POP. */
export function deathcareHealthPenalty(civ: Pick<Civilization, 'population' | 'pendingDeceased'>): number {
  if ((civ.population ?? 0) < DEATHCARE_MIN_POP) return 0;
  const pending = Math.max(0, civ.pendingDeceased ?? 0);
  if (pending <= 4) return 0;
  return Math.min(18, Math.round((pending - 4) * 0.75));
}

/** Happiness penalty (0..16) on the Health need when deathcare falls behind. */
export function deathcareHappinessPenalty(civ: Pick<Civilization, 'population' | 'pendingDeceased'>): number {
  if ((civ.population ?? 0) < DEATHCARE_MIN_POP) return 0;
  const pending = Math.max(0, civ.pendingDeceased ?? 0);
  if (pending <= 4) return 0;
  return Math.min(16, Math.round((pending - 4) * 0.65));
}
