import {
  type AerialLineKind,
  type AerialTransitLine,
  type Coord,
  ELEVATION_PX,
  MAP_SIZE,
  type StructureType,
  type Tile,
  type WorldContext,
} from '../types.ts';
import {
  STRUCTURE_DEFS,
  TOOL_DEFS,
  eraWeight,
  getStructureDensityTier,
  getStructureZoneCategory,
  isMegaWonder,
  isMultiTilePrimary,
} from './constants.ts';
import { cemeteryKeepReason } from './deathcare.ts';
import { isNavigableWater } from './maritime.ts';
import { getSeasonalTourismWave } from './seasons.ts';
import { getTransitCapacityLevelMult } from './transitEconomics.ts';

/** World-space Y height per terrain elevation level (mirrors render3d/coords3d.ts ELEV_UNIT). */
export const AERIAL_ELEV_UNIT = ELEVATION_PX / (Math.cos(Math.PI / 6) * 24 * Math.SQRT2);
/** Cable anchor height above station base pad Y. */
export const GONDOLA_SHEAVE_LIFT = 0.44;
export const CABLE_CAR_SHEAVE_LIFT = 0.48;
export const FUNICULAR_RAIL_LIFT = 0.08;
export const PYLON_TOWER_LIFT = 0.56;

const TALL_OBSTACLES: ReadonlySet<StructureType> = new Set<StructureType>([
  'wonder',
  'observation_tower',
  'spaceport',
  'office_tower',
  'apartment',
  'grand_hotel',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'stadium',
  'arena',
  'cathedral',
  'citadel',
  'mage_tower',
  'neon_casino',
  'ferris_wheel',
  'roller_coaster',
]);

const FUNICULAR_BLOCKERS: ReadonlySet<StructureType> = new Set<StructureType>([
  ...TALL_OBSTACLES,
  'house',
  'townhouse',
  'villa',
  'market',
  'tavern',
  'bank',
  'emporium',
  'factory',
  'warehouse',
  'workshop',
  'farm',
  'hospital',
  'school',
  'high_school',
  'university',
  'fire_station',
  'police_station',
  'power_plant',
  'nuclear_plant',
  'train_station',
  'freight_depot',
]);

export const AERIAL_COLORS: Record<AerialLineKind, readonly string[]> = {
  gondola: ['#ea580c', '#0284c7', '#16a34a', '#dc2626'],
  cable_car: ['#dc2626', '#2563eb', '#d97706', '#0d9488'],
  funicular: ['#b91c1c', '#0f766e', '#ca8a04', '#4f46e5'],
};

export interface AerialDragPlan {
  valid: boolean;
  kind: AerialLineKind;
  from: Coord;
  to: Coord;
  spanTiles: number;
  placeStartStation: boolean;
  placeEndStation: boolean;
  pylons: Coord[];
  cost: { wood: number; stone: number; gold: number };
  reason?: string;
}

export interface AerialCatenarySample {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
}

export type GroundHeightSampler = (x: number, z: number) => number;

function defaultGroundHeight(tiles: Tile[][], x: number, z: number): number {
  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(z)));
  const t = tiles[ty]?.[tx];
  return (t?.elevation ?? 1) * AERIAL_ELEV_UNIT;
}

function stationStructFor(kind: AerialLineKind): 'gondola_station' | 'funicular_station' {
  return kind === 'funicular' ? 'funicular_station' : 'gondola_station';
}

function canEndpointHostStation(
  t: Tile | undefined,
  civId: number,
  stationSt: 'gondola_station' | 'funicular_station'
): { ok: boolean; existing: boolean; reason?: string } {
  if (!t) return { ok: false, existing: false, reason: 'Station endpoint is outside the map.' };
  if (t.terrain === 'lava' || t.elevation <= 0) {
    return { ok: false, existing: false, reason: 'Terminal stations must stand on dry land (not water or lava).' };
  }
  if (t.ownerCivId !== null && t.ownerCivId !== civId) {
    return { ok: false, existing: false, reason: "Terminal endpoint belongs to another realm." };
  }
  if (t.structure === stationSt) {
    return { ok: true, existing: true };
  }
  if (t.historic) {
    return { ok: false, existing: false, reason: 'Cannot overwrite a historic landmark at terminal.' };
  }
  if (isMegaWonder(t.structure) || t.structure === 'town_hall' || t.structure === 'wonder') {
    return { ok: false, existing: false, reason: 'Cannot overwrite a protected landmark at terminal.' };
  }
  if (t.elevatedDeck || t.tunnelTube || t.isTunnel) {
    return { ok: false, existing: false, reason: 'Clear elevated decks or tunnel mouths at the station site first.' };
  }
  return { ok: true, existing: false };
}

/** Sample grid cells along the straight chord between `a` and `b` using supercover stepping. */
export function traceAerialChord(a: Coord, b: Coord): Coord[] {
  const out: Coord[] = [];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1) * 2;
  let lastKey = '';
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = Math.round(a.x + dx * u);
    const y = Math.round(a.y + dy * u);
    const k = `${x},${y}`;
    if (k !== lastKey) {
      lastKey = k;
      out.push({ x, y });
    }
  }
  return out;
}

function isPylonAllowedTile(t: Tile | undefined, civId: number): boolean {
  if (!t || t.terrain === 'lava' || t.terrain === 'deep_water') return false;
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return false;
  if (t.multiTileOrigin || t.elevatedDeck || t.tunnelTube || t.isTunnel) return false;
  return t.structure === 'none' || t.structure === 'park' || t.structure === 'ruins' || t.structure === 'quay';
}

/** Computes intermediate steel support pylons every ~4..6 tiles on valid land/shallow tiles. */
export function computeAerialPylons(
  tiles: Tile[][],
  from: Coord,
  to: Coord,
  kind: AerialLineKind,
  civId?: number
): Coord[] {
  if (kind === 'funicular') return [];
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  if (dist < 6) return [];
  const targetSpacing = kind === 'cable_car' ? 6.0 : 4.5;
  const segments = Math.max(2, Math.round(dist / targetSpacing));
  const pylons: Coord[] = [];
  const seen = new Set<string>([`${from.x},${from.y}`, `${to.x},${to.y}`]);

  for (let i = 1; i < segments; i++) {
    const u = i / segments;
    const cx = Math.round(from.x + (to.x - from.x) * u);
    const cy = Math.round(from.y + (to.y - from.y) * u);
    const owner = civId ?? tiles[from.y]?.[from.x]?.ownerCivId ?? 1;
    let chosen: Coord | null = null;
    for (let rad = 0; rad <= 1 && !chosen; rad++) {
      for (let oy = -rad; oy <= rad && !chosen; oy++) {
        for (let ox = -rad; ox <= rad && !chosen; ox++) {
          const px = cx + ox;
          const py = cy + oy;
          const key = `${px},${py}`;
          if (seen.has(key)) continue;
          const pt = tiles[py]?.[px];
          if (isPylonAllowedTile(pt, owner)) {
            chosen = { x: px, y: py };
            seen.add(key);
          }
        }
      }
    }
    if (chosen) pylons.push(chosen);
  }
  return pylons;
}

/** Validates an aerial gondola, cable car, or mountain funicular line drag. */
export function validateAerialLineDrag(
  tiles: Tile[][],
  civId: number,
  kind: AerialLineKind,
  start: Coord,
  end: Coord,
  existingLines: readonly AerialTransitLine[] = []
): AerialDragPlan {
  const stationSt = stationStructFor(kind);
  const stDef = STRUCTURE_DEFS[stationSt];
  const toolId =
    kind === 'funicular'
      ? 'civ_funicular_line'
      : kind === 'cable_car'
        ? 'civ_cable_car_line'
        : 'civ_gondola_line';
  const lineToolDef = TOOL_DEFS[toolId];

  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const minSpan = 3;
  const maxSpan = kind === 'funicular' ? 18 : 36;
  const fail = (reason: string): AerialDragPlan => ({
    valid: false,
    kind,
    from: { ...start },
    to: { ...end },
    spanTiles: Math.round(dist),
    placeStartStation: false,
    placeEndStation: false,
    pylons: [],
    cost: { wood: 0, stone: 0, gold: 0 },
    reason,
  });

  if (dist < minSpan) {
    return fail(`Drag at least ${minSpan} tiles to string a ${kind.replace('_', ' ')} line.`);
  }
  if (dist > maxSpan) {
    return fail(`Maximum span for ${kind.replace('_', ' ')} is ${maxSpan} tiles (dragged ${Math.round(dist)}).`);
  }
  if (kind === 'funicular' && start.x !== end.x && start.y !== end.y) {
    return fail('Mountain Funicular tracks must run straight along a N-S or E-W hillside axis.');
  }

  const tA = tiles[start.y]?.[start.x];
  const tB = tiles[end.y]?.[end.x];
  const checkA = canEndpointHostStation(tA, civId, stationSt);
  if (!checkA.ok) return fail(checkA.reason!);
  const checkB = canEndpointHostStation(tB, civId, stationSt);
  if (!checkB.ok) return fail(checkB.reason!);
  const kept = cemeteryKeepReason(tiles, tA) ?? cemeteryKeepReason(tiles, tB);
  if (kept) return fail(kept);

  if (kind === 'funicular' && tA && tB && Math.abs(tA.elevation - tB.elevation) < 1) {
    return fail('Mountain Funicular needs an elevation climb of at least 1 level between valley and summit.');
  }

  const duplicate = existingLines.some(
    (l) =>
      l.kind === kind &&
      ((l.from.x === start.x && l.from.y === start.y && l.to.x === end.x && l.to.y === end.y) ||
        (l.from.x === end.x && l.from.y === end.y && l.to.x === start.x && l.to.y === start.y))
  );
  if (duplicate) {
    return fail('An identical aerial line already connects these two terminals.');
  }

  const chord = traceAerialChord(start, end);
  for (let i = 1; i < chord.length - 1; i++) {
    const c = chord[i];
    const ct = tiles[c.y]?.[c.x];
    if (!ct) return fail('Aerial line leaves the map.');
    if (ct.terrain === 'lava') return fail('Cannot string cables directly across active lava.');
    if (kind === 'funicular') {
      if (ct.elevation <= 0 || isNavigableWater(ct)) {
        return fail('Funicular rackway requires solid ground (use Aerial Gondola to cross water).');
      }
      if (ct.ownerCivId !== null && ct.ownerCivId !== civId) {
        return fail("Funicular track cannot cross another realm's territory.");
      }
      if (FUNICULAR_BLOCKERS.has(ct.structure) || ct.multiTileOrigin) {
        return fail(`Funicular path blocked by ${STRUCTURE_DEFS[ct.structure].label} at (${c.x}, ${c.y}).`);
      }
    } else {
      if (TALL_OBSTACLES.has(ct.structure) || isMegaWonder(ct.structure)) {
        return fail(`Aerial cable clearance blocked by tall ${STRUCTURE_DEFS[ct.structure].label} at (${c.x}, ${c.y}).`);
      }
    }
  }

  const placeStartStation = !checkA.existing;
  const placeEndStation = !checkB.existing;
  const stationsNeeded = (placeStartStation ? 1 : 0) + (placeEndStation ? 1 : 0);
  const spanCount = Math.max(1, Math.ceil(dist));
  const pylons = computeAerialPylons(tiles, start, end, kind, civId);

  return {
    valid: true,
    kind,
    from: { ...start },
    to: { ...end },
    spanTiles: spanCount,
    placeStartStation,
    placeEndStation,
    pylons,
    cost: {
      wood: stationsNeeded * stDef.woodCost + spanCount * lineToolDef.woodCost,
      stone: stationsNeeded * stDef.stoneCost + spanCount * lineToolDef.stoneCost,
      gold: stationsNeeded * stDef.goldCost + spanCount * lineToolDef.goldCost,
    },
  };
}

/** Stamps a single `gondola_station` or `funicular_station` onto tile `t`. */
export function stampAerialStationTile(
  t: Tile,
  civId: number,
  era: 1 | 2 | 3,
  st: 'gondola_station' | 'funicular_station',
  buildProgress: number,
  builtYear: number
): void {
  const def = STRUCTURE_DEFS[st];
  if (t.terrain === 'forest') t.terrain = 'grass';
  t.ownerCivId = civId;
  t.structure = st;
  t.zone = getStructureZoneCategory(st);
  t.zoneDensity = getStructureDensityTier(st);
  t.structureEra = era;
  t.level = 1;
  t.maxHp = Math.round(def.maxHp * (1 + (eraWeight(era) - 1) * 0.25));
  t.hp = t.maxHp;
  t.buildProgress = buildProgress;
  t.builtYear = builtYear;
  t.blightLevel = 0;
  t.vacantSince = undefined;
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
}

/**
 * Evaluates a point and forward unit tangent along an `AerialTransitLine` for `s in [0, 1]`.
 * Gondolas & cable cars follow a smooth multi-span parabolic catenary anchored at stations and pylons.
 * Funiculars follow the hillside terrain surface with a symmetric midpoint passing turnout.
 */
export function sampleAerialCatenary(
  tiles: Tile[][],
  line: Pick<AerialTransitLine, 'from' | 'to' | 'pylons' | 'kind'>,
  s: number,
  sideOffset = 0,
  groundSampler?: GroundHeightSampler
): AerialCatenarySample {
  const clampedS = Math.max(0, Math.min(1, s));
  const sampleY = (wx: number, wz: number): number =>
    groundSampler ? groundSampler(wx, wz) : defaultGroundHeight(tiles, wx, wz);

  const ax = line.from.x + 0.5;
  const az = line.from.y + 0.5;
  const bx = line.to.x + 0.5;
  const bz = line.to.y + 0.5;
  const dx = bx - ax;
  const dz = bz - az;
  const totalLen = Math.hypot(dx, dz) || 1;
  const ux = dx / totalLen;
  const uz = dz / totalLen;
  const rx = -uz;
  const rz = ux;

  if (line.kind === 'funicular') {
    const x0 = ax + dx * clampedS;
    const z0 = az + dz * clampedS;
    // Central passing turnout around s = 0.5 widens laterally so ascending & descending cars pass cleanly
    const turnout = Math.exp(-Math.pow((clampedS - 0.5) / 0.085, 2));
    const lat = sideOffset * (0.04 + 0.14 * turnout);
    const x = x0 + rx * lat;
    const z = z0 + rz * lat;
    const y = sampleY(x, z) + FUNICULAR_RAIL_LIFT;
    const ds = 0.02;
    const sa = Math.max(0, clampedS - ds);
    const sb = Math.min(1, clampedS + ds);
    const ya = sampleY(ax + dx * sa, az + dz * sa) + FUNICULAR_RAIL_LIFT;
    const yb = sampleY(ax + dx * sb, az + dz * sb) + FUNICULAR_RAIL_LIFT;
    const stepLen = Math.max(0.01, (sb - sa) * totalLen);
    const dy = yb - ya;
    const tLen = Math.hypot(stepLen, dy) || 1;
    return {
      x,
      y,
      z,
      tx: (ux * stepLen) / tLen,
      ty: dy / tLen,
      tz: (uz * stepLen) / tLen,
    };
  }

  // Build ordered support nodes along the line: [from, ...pylons, to]
  const anchorLift = line.kind === 'cable_car' ? CABLE_CAR_SHEAVE_LIFT : GONDOLA_SHEAVE_LIFT;
  const nodes: Array<{ u: number; x: number; z: number; y: number }> = [];
  const pushNode = (cx: number, cz: number, lift: number): void => {
    const u = Math.max(0, Math.min(1, ((cx - ax) * ux + (cz - az) * uz) / totalLen));
    nodes.push({ u, x: cx, z: cz, y: sampleY(cx, cz) + lift });
  };
  pushNode(ax, az, anchorLift);
  const sortedPylons = [...(line.pylons ?? [])]
    .map((p) => {
      const px = p.x + 0.5;
      const pz = p.y + 0.5;
      const u = ((px - ax) * ux + (pz - az) * uz) / totalLen;
      return { px, pz, u };
    })
    .filter((p) => p.u > 0.06 && p.u < 0.94)
    .sort((a, b) => a.u - b.u);
  for (const p of sortedPylons) {
    pushNode(p.px, p.pz, PYLON_TOWER_LIFT);
  }
  pushNode(bx, bz, anchorLift);

  const evalAt = (su: number): { x: number; y: number; z: number } => {
    let segIdx = 0;
    for (let i = 0; i < nodes.length - 1; i++) {
      if (su >= nodes[i].u && su <= nodes[i + 1].u) {
        segIdx = i;
        break;
      }
      if (i === nodes.length - 2) segIdx = i;
    }
    const n0 = nodes[segIdx];
    const n1 = nodes[segIdx + 1];
    const spanU = Math.max(1e-4, n1.u - n0.u);
    const localU = Math.max(0, Math.min(1, (su - n0.u) / spanU));
    const spanTiles = Math.hypot(n1.x - n0.x, n1.z - n0.z);
    // Parabolic catenary sag proportional to span length (keep clearance well above ground/water)
    const sag = Math.min(0.28, spanTiles * (line.kind === 'cable_car' ? 0.022 : 0.028));
    const lx = n0.x + (n1.x - n0.x) * localU + rx * sideOffset;
    const lz = n0.z + (n1.z - n0.z) * localU + rz * sideOffset;
    const chordY = n0.y + (n1.y - n0.y) * localU;
    const sagY = sag * 4 * localU * (1 - localU);
    // Prevent cable sag from ever dipping into ground or water below
    const groundClearY = sampleY(lx, lz) + 0.24;
    const y = Math.max(groundClearY, chordY - sagY);
    return { x: lx, y, z: lz };
  };

  const pt = evalAt(clampedS);
  const eps = 0.015;
  const p0 = evalAt(Math.max(0, clampedS - eps));
  const p1 = evalAt(Math.min(1, clampedS + eps));
  const tdx = p1.x - p0.x;
  const tdy = p1.y - p0.y;
  const tdz = p1.z - p0.z;
  const tLen = Math.hypot(tdx, tdy, tdz) || 1;
  return {
    x: pt.x,
    y: pt.y,
    z: pt.z,
    tx: tdx / tLen,
    ty: tdy / tLen,
    tz: tdz / tLen,
  };
}

export interface AerialEvalResult {
  tourismGoldByCiv: Map<number, number>;
  ridersByCiv: Map<number, number>;
  prunedCount: number;
}

export interface AerialStampTarget {
  stampTransit: (cx: number, cy: number, radius: number, peak: number, civId: number) => void;
  stampLandValue: (cx: number, cy: number, radius: number, peak: number) => void;
}

export interface AerialModeSpec {
  label: string;
  capPerCabin: number;
  minCabins: number;
  maxCabins: number;
  minutesPerTile: number;
  stormSensitive: boolean;
  windHoldMinSeverity: 'storm' | 'tornado';
  baseOpCostPerCabin: number;
  fareRate: Record<'free' | 'standard' | 'premium', number>;
  fareTourismMult: Record<'free' | 'standard' | 'premium', number>;
}

export const AERIAL_MODE_SPECS: Record<AerialLineKind, AerialModeSpec> = {
  gondola: {
    label: 'Gondola',
    capPerCabin: 12,
    minCabins: 2,
    maxCabins: 16,
    minutesPerTile: 0.45,
    stormSensitive: true,
    windHoldMinSeverity: 'storm',
    baseOpCostPerCabin: 0.35,
    fareRate: { free: 0, standard: 0.14, premium: 0.24 },
    fareTourismMult: { free: 1.3, standard: 1.0, premium: 0.62 },
  },
  cable_car: {
    label: 'Cable Car',
    capPerCabin: 48,
    minCabins: 2,
    maxCabins: 4,
    minutesPerTile: 0.36,
    stormSensitive: true,
    windHoldMinSeverity: 'storm',
    baseOpCostPerCabin: 0.9,
    fareRate: { free: 0, standard: 0.18, premium: 0.30 },
    fareTourismMult: { free: 1.3, standard: 1.0, premium: 0.62 },
  },
  funicular: {
    label: 'Funicular',
    capPerCabin: 40,
    minCabins: 2,
    maxCabins: 4,
    minutesPerTile: 0.55,
    stormSensitive: false,
    windHoldMinSeverity: 'tornado',
    baseOpCostPerCabin: 0.75,
    fareRate: { free: 0, standard: 0.15, premium: 0.26 },
    fareTourismMult: { free: 1.3, standard: 1.0, premium: 0.62 },
  },
};

const AERIAL_DESTINATION_SCORES: Readonly<Record<string, { score: number; label: string }>> = {
  wonder: { score: 26, label: 'Monument Wonder' },
  observation_tower: { score: 18, label: 'Observation Tower' },
  cathedral: { score: 16, label: 'Cathedral' },
  citadel: { score: 15, label: 'Citadel' },
  museum: { score: 16, label: 'Museum' },
  art_museum: { score: 18, label: 'Art Museum' },
  natural_history_museum: { score: 18, label: 'Natural History Museum' },
  grand_hotel: { score: 16, label: 'Grand Hotel' },
  theme_park_gate: { score: 18, label: 'Theme Park' },
  roller_coaster: { score: 16, label: 'Roller Coaster' },
  ferris_wheel: { score: 14, label: 'Ferris Wheel' },
  water_park: { score: 15, label: 'Water Park' },
  neon_casino: { score: 14, label: 'Resort Casino' },
  opera_house: { score: 15, label: 'Opera House' },
  stadium: { score: 14, label: 'Stadium' },
  arena: { score: 13, label: 'Arena' },
  botanical_dome: { score: 14, label: 'Botanical Dome' },
  zoo: { score: 13, label: 'Zoo' },
  marina: { score: 12, label: 'Marina' },
  park: { score: 6, label: 'Scenic Park' },
  ski_resort: { score: 18, label: 'Ski Resort' },
  thermal_spa: { score: 12, label: 'Thermal Spa' },
  reserve_lodge: { score: 12, label: 'Nature Reserve Lodge' },
  beach_resort: { score: 10, label: 'Beach Resort' },
  arcade_pier: { score: 8, label: 'Arcade Pier' },
};

/** The lines with a terminal on `coord`, in the order they were built. */
export function aerialLinesAtStation(lines: readonly AerialTransitLine[], coord: Coord): AerialTransitLine[] {
  const here = (c: Coord): boolean => c.x === coord.x && c.y === coord.y;
  return lines.filter((l) => here(l.from) || here(l.to));
}

export function isAerialLineWindHeld(
  ctx: Pick<WorldContext, 'weather' | 'activeDisaster'>,
  line: AerialTransitLine
): boolean {
  const spec = AERIAL_MODE_SPECS[line.kind] ?? AERIAL_MODE_SPECS.gondola;
  const capLevel = Math.max(1, Math.min(4, Math.round(line.capacityLevel ?? 1)));
  const dx = line.to.x - line.from.x;
  const dy = line.to.y - line.from.y;
  const lenSq = dx * dx + dy * dy;
  // Measured to the nearest point of the cable, so weather anywhere along a long span holds the cars.
  const hitsArea = (cx: number, cy: number, radius: number): boolean => {
    const u = lenSq > 0 ? Math.max(0, Math.min(1, ((cx - line.from.x) * dx + (cy - line.from.y) * dy) / lenSq)) : 0;
    return Math.hypot(line.from.x + dx * u - cx, line.from.y + dy * u - cy) <= radius + 1.5;
  };
  for (const wc of ctx.weather ?? []) {
    if (wc.type === 'tornado' && hitsArea(wc.x, wc.y, wc.radius ?? 4)) {
      return true;
    }
    // Cap Lv.3+ aerial lines add heavy stabilized haul cables capable of riding through standard storms
    if (spec.stormSensitive && capLevel < 3 && wc.type === 'storm' && hitsArea(wc.x, wc.y, wc.radius ?? 5)) {
      return true;
    }
  }
  const ad = ctx.activeDisaster;
  if (
    ad &&
    ad.stage === 'impact' &&
    ad.kind === 'hurricane' &&
    spec.stormSensitive &&
    hitsArea(ad.center.x, ad.center.y, 14)
  ) {
    return true;
  }
  return false;
}

export function evaluateAerialDestinationAnchors(
  ctx: Pick<WorldContext, 'tiles'>,
  line: AerialTransitLine
): { score: number; names: string[] } {
  const h = ctx.tiles.length;
  const w = ctx.tiles[0]?.length ?? 0;
  const seenTiles = new Set<number>();
  const names: string[] = [];
  const seenNames = new Set<string>();
  let rawScore = 0;

  const pushName = (label: string) => {
    if (!seenNames.has(label) && names.length < 4) {
      seenNames.add(label);
      names.push(label);
    }
  };

  for (const endCoord of [line.from, line.to]) {
    const minY = Math.max(0, endCoord.y - 6);
    const maxY = Math.min(h - 1, endCoord.y + 6);
    const minX = Math.max(0, endCoord.x - 6);
    const maxX = Math.min(w - 1, endCoord.x + 6);
    for (let ty = minY; ty <= maxY; ty++) {
      const row = ctx.tiles[ty];
      for (let tx = minX; tx <= maxX; tx++) {
        if (Math.hypot(tx - endCoord.x, ty - endCoord.y) > 6) continue;
        const idx = ty * MAP_SIZE + tx;
        if (seenTiles.has(idx)) continue;
        seenTiles.add(idx);
        const t = row[tx];
        if (!t || t.buildProgress < 80) continue;
        if (!isMultiTilePrimary(t)) continue;
        if (isMegaWonder(t.structure)) {
          rawScore += 26;
          pushName(STRUCTURE_DEFS[t.structure]?.label ?? 'Grand Wonder');
          continue;
        }
        if (t.structure === 'ruins' && t.ruinKind === 'archaeological_park') {
          rawScore += 12;
          pushName('Archaeological Park');
          continue;
        }
        if (t.structure === 'cemetery' && t.cemeteryConsecrated) {
          rawScore += 8;
          pushName('Memorial Park');
          continue;
        }
        const entry = AERIAL_DESTINATION_SCORES[t.structure];
        if (entry) {
          rawScore += entry.score;
          pushName(entry.label);
        }
      }
    }
  }

  const tA = ctx.tiles[line.from.y]?.[line.from.x];
  const tB = ctx.tiles[line.to.y]?.[line.to.x];
  if (Math.max(tA?.elevation ?? 0, tB?.elevation ?? 0) >= 3) {
    rawScore += 10;
    pushName('Alpine Summit');
  }

  return { score: Math.min(100, rawScore), names };
}

/**
 * Evaluates all aerial transit lines: prunes orphaned lines, stamps transit coverage & land value around
 * active terminals, applies storm wind-holds, and calculates destination-anchored tourism & ridership.
 */
export function evaluateAerialTransitNetwork(
  ctx: WorldContext,
  stampTarget?: AerialStampTarget
): AerialEvalResult {
  const tourismGoldByCiv = new Map<number, number>();
  const ridersByCiv = new Map<number, number>();
  const lines = ctx.aerialLines;
  if (!lines || lines.length === 0) {
    return { tourismGoldByCiv, ridersByCiv, prunedCount: 0 };
  }

  let prunedCount = 0;
  const kept: AerialTransitLine[] = [];
  const h = ctx.tiles.length;
  const w = ctx.tiles[0]?.length ?? 0;

  for (const line of lines) {
    const tA = ctx.tiles[line.from.y]?.[line.from.x];
    const tB = ctx.tiles[line.to.y]?.[line.to.x];
    const wantSt = stationStructFor(line.kind);
    if (!tA || !tB || tA.structure !== wantSt || tB.structure !== wantSt) {
      prunedCount++;
      continue;
    }
    kept.push(line);

    const spec = AERIAL_MODE_SPECS[line.kind] ?? AERIAL_MODE_SPECS.gondola;
    line.cabins = Math.max(spec.minCabins, Math.min(spec.maxCabins, Math.round(line.cabins || spec.minCabins)));
    const fareTier = line.fareTier ?? 'standard';
    const capLevel = Math.max(1, Math.min(4, Math.round(line.capacityLevel ?? 1))) as 1 | 2 | 3 | 4;

    const wasHeld = line.windHold === true;
    const active = tA.buildProgress >= 80 && tB.buildProgress >= 80 && tA.powered !== false && tB.powered !== false;
    if (!active) {
      // A held line stays held while the wind lasts, so a power cut mid-storm is not logged as a second stop.
      line.windHold = wasHeld && isAerialLineWindHeld(ctx, line);
      line.riders = 0;
      line.dailyTourists = 0;
      line.fareRevenue = 0;
      line.operatingCost = 0;
      line.peakLoadPct = 0;
      line.overcrowded = false;
      line.headwayMin = 0;
      continue;
    }

    const dest = evaluateAerialDestinationAnchors(ctx, line);
    line.destinationScore = dest.score;
    line.destinationNames = dest.names;

    const windHold = isAerialLineWindHeld(ctx, line);
    line.windHold = windHold;
    if (windHold !== wasHeld && line.ownerCivId === ctx.chosenCivId) {
      const name = line.name || AERIAL_MODE_SPECS[line.kind].label;
      ctx.addChronicle(
        windHold
          ? `🌬️ High winds have stopped ${name}. It reopens when the storm moves off the cable.`
          : `🚡 Winds have eased: ${name} is running again.`,
        windHold ? 'warn' : 'good',
        { ...line.from }
      );
    }
    if (windHold) {
      line.riders = 0;
      line.dailyTourists = 0;
      line.fareRevenue = 0;
      line.peakLoadPct = 0;
      line.overcrowded = false;
      line.headwayMin = 0;
      line.operatingCost = Number((line.cabins * spec.baseOpCostPerCabin * 0.4).toFixed(2));
      continue;
    }

    // Stamp local transit coverage (r=5) & scenic land value lift (r=4) around both valley & summit terminals
    for (const endCoord of [line.from, line.to]) {
      if (stampTarget) {
        stampTarget.stampTransit(endCoord.x, endCoord.y, 5, 52, line.ownerCivId);
        stampTarget.stampLandValue(endCoord.x, endCoord.y, 4, 14);
      } else {
        const minY = Math.max(0, endCoord.y - 5);
        const maxY = Math.min(h - 1, endCoord.y + 5);
        const minX = Math.max(0, endCoord.x - 5);
        const maxX = Math.min(w - 1, endCoord.x + 5);
        for (let ty = minY; ty <= maxY; ty++) {
          const row = ctx.tiles[ty];
          for (let tx = minX; tx <= maxX; tx++) {
            const d = Math.hypot(tx - endCoord.x, ty - endCoord.y);
            const tile = row[tx];
            if (d <= 5) {
              tile.transitCoverage = Math.min(100, Math.max(tile.transitCoverage ?? 0, Math.round(52 - d * 6)));
            }
            if (d <= 4 && tile.elevation > 0) {
              tile.landValue = Math.min(100, (tile.landValue ?? 40) + Math.round(14 - d * 2.5));
            }
          }
        }
      }
    }

    const elevDelta = Math.abs(tA.elevation - tB.elevation);
    const span = Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y);
    let crossesWater = false;
    const chord = traceAerialChord(line.from, line.to);
    for (const c of chord) {
      const ct = ctx.tiles[c.y]?.[c.x];
      if (ct && (isNavigableWater(ct) || ct.structure === 'canal')) {
        crossesWater = true;
        break;
      }
    }
    const wave = getSeasonalTourismWave(ctx.season);
    const destNames = dest.names;
    const hasAlpineAnchor =
      Math.max(tA.elevation, tB.elevation) >= 3 ||
      destNames.some((n) => n === 'Ski Resort' || n === 'Thermal Spa' || n === 'Alpine Summit');
    const hasNatureAnchor = destNames.some(
      (n) => n === 'Nature Reserve Lodge' || n === 'Botanical Dome' || n === 'Observation Tower'
    );
    const hasBeachAnchor = destNames.some((n) => n === 'Beach Resort' || n === 'Arcade Pier' || n === 'Marina');
    const seasonalDemandMult = Number(
      (hasAlpineAnchor
        ? wave.skiAlpineMult
        : hasNatureAnchor
          ? wave.natureReserveMult
          : hasBeachAnchor
            ? wave.beachBoardwalkMult
            : wave.gondolaScenicMult
      ).toFixed(2)
    );
    line.seasonalDemandMult = seasonalDemandMult;
    const kindBonus = line.kind === 'cable_car' ? 1.35 : line.kind === 'funicular' ? 1.25 : 1.0;
    const capMult = getTransitCapacityLevelMult(capLevel);
    const fareElasticity = spec.fareTourismMult[fareTier];
    const baseScenic = 2 + elevDelta * 2 + (crossesWater ? 3 : 0) + Math.min(6, span * 0.25);
    const destBoost = 1 + dest.score * 0.045;
    const cabinsFactor = Math.min(2.2, 0.75 + (line.cabins * spec.capPerCabin * capMult) / 220);
    const scenicTourists = Math.max(
      1,
      Math.round(baseScenic * destBoost * fareElasticity * kindBonus * cabinsFactor * seasonalDemandMult)
    );
    const goldPerTourist = 0.18;
    const gold = Number((scenicTourists * goldPerTourist + (dest.score >= 20 ? 1.2 : 0)).toFixed(2));
    line.dailyTourists = scenicTourists;
    // Update riders from scenic demand (preserve any higher commuter-assigned ridership scaled conservatively only when unset)
    line.riders = Math.round(scenicTourists * 1.35);
    const pairs = Math.max(1, Math.floor(line.cabins / 2));
    line.headwayMin = Number(Math.max(2, (span * spec.minutesPerTile * 2) / pairs).toFixed(1));
    const capacity = Math.max(1, Math.round(line.cabins * spec.capPerCabin * capMult));
    line.peakLoadPct = Math.min(160, Math.round(((line.riders ?? 0) / capacity) * 100));
    line.overcrowded = line.peakLoadPct >= 100;
    line.fareRevenue = Number(((line.riders ?? 0) * spec.fareRate[fareTier]).toFixed(2));
    line.operatingCost = Number((line.cabins * spec.baseOpCostPerCabin * (0.85 + 0.15 * capLevel)).toFixed(2));

    tourismGoldByCiv.set(line.ownerCivId, (tourismGoldByCiv.get(line.ownerCivId) ?? 0) + gold);
    ridersByCiv.set(line.ownerCivId, (ridersByCiv.get(line.ownerCivId) ?? 0) + (line.riders ?? 0));
  }

  if (prunedCount > 0) {
    ctx.aerialLines = kept;
    ctx.aerialLinesVersion = (ctx.aerialLinesVersion ?? 0) + 1;
  }

  return { tourismGoldByCiv, ridersByCiv, prunedCount };
}

/**
 * Stamps active non-windHold aerial terminal coverage & scenic LV lift into `evaluateCitySystems`
 * grids so later tile assignment does not overwrite aerial transit coverage or reward wind-held lines.
 */
export function stampAerialTransitGrids(
  ctx: Pick<WorldContext, 'tiles' | 'aerialLines'>,
  transitGrid: Float32Array,
  lvBonusGrid: Float32Array,
  mapSize: number
): void {
  const lines = ctx.aerialLines ?? [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.windHold) continue;
    const tA = ctx.tiles[line.from.y]?.[line.from.x];
    const tB = ctx.tiles[line.to.y]?.[line.to.x];
    if (!tA || !tB || tA.buildProgress < 80 || tB.buildProgress < 80) continue;
    if (tA.powered === false || tB.powered === false) continue;
    for (const endCoord of [line.from, line.to]) {
      const minY = Math.max(0, endCoord.y - 5);
      const maxY = Math.min(mapSize - 1, endCoord.y + 5);
      const minX = Math.max(0, endCoord.x - 5);
      const maxX = Math.min(mapSize - 1, endCoord.x + 5);
      for (let ty = minY; ty <= maxY; ty++) {
        for (let tx = minX; tx <= maxX; tx++) {
          const d = Math.hypot(tx - endCoord.x, ty - endCoord.y);
          const idx = ty * mapSize + tx;
          if (d <= 5) {
            const cov = Math.round(52 - d * 6);
            if (cov > transitGrid[idx]) transitGrid[idx] = cov;
          }
          if (d <= 4 && (ctx.tiles[ty]?.[tx]?.elevation ?? 0) > 0) {
            lvBonusGrid[idx] += Math.round(14 - d * 2.5);
          }
        }
      }
    }
  }
}
