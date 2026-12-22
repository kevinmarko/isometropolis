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
import { STRUCTURE_DEFS, TOOL_DEFS, eraWeight, getStructureDensityTier, getStructureZoneCategory, isMegaWonder } from './constants.ts';
import { isNavigableWater } from './maritime.ts';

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

/**
 * Evaluates all aerial transit lines: prunes orphaned lines, stamps transit coverage & land value around
 * active terminals, and calculates alpine/scenic tourism Gold & commuter ridership.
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

    const active = tA.buildProgress >= 80 && tB.buildProgress >= 80 && tA.powered !== false && tB.powered !== false;
    if (!active) {
      line.riders = 0;
      line.dailyTourists = 0;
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
    const kindBonus = line.kind === 'cable_car' ? 1.35 : line.kind === 'funicular' ? 1.25 : 1.0;
    const scenicTourists = Math.round((8 + elevDelta * 7 + (crossesWater ? 6 : 0) + span * 0.45) * kindBonus);
    const gold = Number(((scenicTourists * 0.16) + (elevDelta >= 2 ? 1.4 : 0)).toFixed(2));
    line.dailyTourists = scenicTourists;
    if (line.riders === undefined) {
      line.riders = Math.round(scenicTourists * 1.4);
    }

    tourismGoldByCiv.set(line.ownerCivId, (tourismGoldByCiv.get(line.ownerCivId) ?? 0) + gold);
    ridersByCiv.set(line.ownerCivId, (ridersByCiv.get(line.ownerCivId) ?? 0) + (line.riders ?? 0));
  }

  if (prunedCount > 0) {
    ctx.aerialLines = kept;
    ctx.aerialLinesVersion = (ctx.aerialLinesVersion ?? 0) + 1;
  }

  return { tourismGoldByCiv, ridersByCiv, prunedCount };
}
