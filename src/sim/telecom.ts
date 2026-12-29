/**
 * Telecom / Broadband Wireless & Fiber Network (CS2 style).
 *
 * Transient per-world `MAP_SIZE * MAP_SIZE` Uint8Array signal grid (`WeakMap<WorldContext, Uint8Array>`, values 0..100),
 * keeping Tile packed memory completely unchanged.
 *
 * Signal sources (must be built >= 100% and powered at Era II+):
 * - `cell_tower` (1x1 Age II+, hilltop bonus +4 radius & +12 peak on elevation >= 2)
 * - `fiber_hub` (2x1 Age III, full-strength broadband backbone)
 * - `data_center` (complementary tech-park node)
 * - `post_office` (modest early civic comms baseline)
 */
import { MAP_SIZE, type Civilization, type TelecomReport, type Tile, type WorldContext } from '../types.ts';
import { getMultiTileSize, isMultiTilePrimary } from './constants.ts';

const GRID_LEN = MAP_SIZE * MAP_SIZE;
const WORLD_TELECOM_GRID = new WeakMap<WorldContext, Uint8Array>();

export function isTelecomNodeStructure(st: string): boolean {
  return st === 'cell_tower' || st === 'fiber_hub' || st === 'data_center' || st === 'post_office';
}

export function isTelecomBoostedCommercial(st: string): boolean {
  return (
    st === 'office_tower' ||
    st === 'bank' ||
    st === 'business_park' ||
    st === 'department_store' ||
    st === 'emporium' ||
    st === 'data_center' ||
    st === 'stock_exchange' ||
    st === 'mixed_tower'
  );
}

export function isTelecomBoostedTechIndustry(st: string): boolean {
  return (
    st === 'data_center' ||
    st === 'electronics_plant' ||
    st === 'pharma_lab' ||
    st === 'semiconductor_fab' ||
    st === 'mega_gigafactory'
  );
}

export function ensureTelecomGrid(ctx: WorldContext): Uint8Array {
  let buf = WORLD_TELECOM_GRID.get(ctx);
  if (!buf || buf.length !== GRID_LEN) {
    buf = new Uint8Array(GRID_LEN);
    WORLD_TELECOM_GRID.set(ctx, buf);
  }
  return buf;
}

/** O(1) lookup for tile broadband/wireless signal strength (0..100). */
export function getTileTelecomSignal(
  ctx: WorldContext | null | undefined,
  tx: number,
  ty: number
): number {
  if (!ctx) return 0;
  const buf = WORLD_TELECOM_GRID.get(ctx);
  if (!buf) return 0;
  if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return 0;
  return buf[ty * MAP_SIZE + tx] ?? 0;
}

function stampSignal(buf: Uint8Array, cx: number, cy: number, radius: number, peak: number): void {
  const r = Math.max(1, Math.round(radius));
  const rSq = r * r;
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(MAP_SIZE - 1, Math.ceil(cy + r));
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(MAP_SIZE - 1, Math.ceil(cx + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const rowOff = y * MAP_SIZE;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq) continue;
      const dist = Math.sqrt(dSq);
      const falloff = 1 - (dist / r) * 0.72;
      const add = Math.round(peak * falloff);
      if (add <= 0) continue;
      const idx = rowOff + x;
      const next = buf[idx] + add;
      buf[idx] = next > 100 ? 100 : next;
    }
  }
}

/**
 * Stamps the transient world telecom signal grid from built, powered nodes.
 * Called once per `evaluateCitySystems` pass after power/water propagation finishes.
 */
export function stampTelecomGrid(
  ctx: WorldContext,
  sources: readonly Tile[],
  civById?: Map<number, Civilization>
): Uint8Array {
  const buf = ensureTelecomGrid(ctx);
  buf.fill(0);
  for (let i = 0; i < sources.length; i++) {
    const t = sources[i];
    if (!t || t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
    const st = t.structure;
    if (!isTelecomNodeStructure(st)) continue;
    const owner = t.ownerCivId !== null ? civById?.get(t.ownerCivId) : undefined;
    const era = owner?.era ?? 2;
    if (st !== 'post_office' && era >= 2 && t.powered === false) continue;

    const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
    const { w, h } = getMultiTileSize(t);
    const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
    const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
    const cx = ox + (w - 1) * 0.5;
    const cy = oy + (h - 1) * 0.5;

    if (st === 'cell_tower') {
      const hillBonus = t.elevation >= 2 ? 4 : 0;
      const hillPeak = t.elevation >= 2 ? 12 : 0;
      stampSignal(buf, cx, cy, 11 + hillBonus + (lv - 1) * 2, 78 + hillPeak);
    } else if (st === 'fiber_hub') {
      stampSignal(buf, cx, cy, 15 + (lv - 1) * 2, 100);
    } else if (st === 'data_center') {
      stampSignal(buf, cx, cy, 10 + (lv - 1), 65);
    } else if (st === 'post_office') {
      stampSignal(buf, cx, cy, 8, 38);
    }
  }
  return buf;
}

/**
 * Evaluates a civ's telecom coverage and office/tech output multipliers.
 * Strictly neutral (`1.0x`) when no telecom-boosted buildings or signal exist.
 */
export function evaluateCivTelecom(
  ctx: WorldContext,
  civ: Civilization,
  ownedTiles: readonly Tile[]
): TelecomReport {
  let cellTowerCount = 0;
  let fiberHubCount = 0;
  let dataCenterCount = 0;
  let postOfficeCount = 0;
  let targetCount = 0;
  let coveredCount = 0;
  let sigSum = 0;

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
    const st = t.structure;
    if (st === 'cell_tower') cellTowerCount++;
    else if (st === 'fiber_hub') fiberHubCount++;
    else if (st === 'data_center') dataCenterCount++;
    else if (st === 'post_office') postOfficeCount++;

    if (isTelecomBoostedCommercial(st) || isTelecomBoostedTechIndustry(st)) {
      const sig = getTileTelecomSignal(ctx, t.x, t.y);
      targetCount++;
      sigSum += sig;
      if (sig >= 40) coveredCount++;
    }
  }

  const coveragePct = targetCount > 0 ? Math.round((coveredCount / targetCount) * 100) : 0;
  const avgSignalPct = targetCount > 0 ? Math.round(sigSum / targetCount) : 0;
  const hasActiveInfra = cellTowerCount > 0 || fiberHubCount > 0 || dataCenterCount > 0;
  const officeBoostPct = hasActiveInfra && avgSignalPct > 0
    ? Math.min(18, Math.round((avgSignalPct / 100) * 14 + (fiberHubCount > 0 ? 4 : 0)))
    : 0;
  const techBoostPct = hasActiveInfra && avgSignalPct > 0
    ? Math.min(22, Math.round((avgSignalPct / 100) * 16 + (fiberHubCount > 0 ? 6 : 0)))
    : 0;

  const summary =
    !hasActiveInfra
      ? postOfficeCount > 0
        ? 'Only postal mail links your businesses. Add Cell Towers or a Fiber Hub to boost offices and high-tech output.'
        : 'No wireless or fiber hubs built yet. Add Cell Towers (Age II+) or Fiber Hubs (Age III) for office & tech output bonuses.'
      : coveragePct >= 80
        ? `Strong broadband (${coveragePct}% covered): +${officeBoostPct}% office and +${techBoostPct}% high-tech output.`
        : `Partial broadband (${coveragePct}% covered): add hill Cell Towers or a Fiber Hub to reach +18% / +22% output.`;

  const report: TelecomReport = {
    coveragePct,
    officeBoostPct,
    techBoostPct,
    cellTowerCount,
    fiberHubCount,
    dataCenterCount,
    postOfficeCount,
    avgSignalPct,
    summary,
  };
  civ.telecomReport = report;
  return report;
}

export function telecomOutputMultipliers(civ: Pick<Civilization, 'telecomReport'> | undefined): {
  officeMult: number;
  techMult: number;
} {
  const rep = civ?.telecomReport;
  if (!rep) return { officeMult: 1, techMult: 1 };
  return {
    officeMult: 1 + (rep.officeBoostPct ?? 0) / 100,
    techMult: 1 + (rep.techBoostPct ?? 0) / 100,
  };
}
