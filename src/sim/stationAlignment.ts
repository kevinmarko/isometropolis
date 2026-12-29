import type { StructureType, Tile } from '../types.ts';
import { MAP_SIZE } from '../types.ts';
import { getFixedMultiTileDims, getMultiTileSize } from './constants.ts';
import { isNavigableWater } from './maritime.ts';

/**
 * Building rotation index across Isometropolis (`buildings3d.ts`, `kit.ts`):
 * - `0`: `+Z` South front (`U = (+1, 0)` E-W, `V = (0, +1)` South `+V` / North `-V`)
 * - `1`: `+X` East front  (`U = (0, -1)` N-S, `V = (+1, 0)` East `+V` / West `-V`)
 * - `2`: `-Z` North front (`U = (-1, 0)` E-W, `V = (0, -1)` North `+V` / South `-V`)
 * - `3`: `-X` West front  (`U = (0, +1)` N-S, `V = (-1, 0)` West `+V` / East `-V`)
 */
export type BuildingRot = 0 | 1 | 2 | 3;

/**
 * Cardinal world side of a building footprint:
 * - `0`: South (`+Y` / `+Z`)
 * - `1`: East  (`+X`)
 * - `2`: North (`-Y` / `-Z`)
 * - `3`: West  (`-X`)
 */
export type WorldSide = 0 | 1 | 2 | 3;

/** 4-way `CardinalDir8` subset (`0 = North, 2 = East, 4 = South, 6 = West`). */
export type CardDir4 = 0 | 2 | 4 | 6;

export type StationElevationMode = 'ground' | 'elevated' | 'dual';

function at(tiles: Tile[][], x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || y >= tiles.length || x >= (tiles[y]?.length ?? MAP_SIZE)) return undefined;
  return tiles[y]?.[x];
}

/** Convert `CardinalDir8` (`0=N, 2=E, 4=S, 6=W`) to `WorldSide` (`0=S, 1=E, 2=N, 3=W`). */
export function worldSideFromCard(card: CardDir4): WorldSide {
  switch (card) {
    case 4:
      return 0;
    case 2:
      return 1;
    case 0:
      return 2;
    case 6:
      return 3;
  }
}

/** Convert `WorldSide` (`0=S, 1=E, 2=N, 3=W`) to `CardinalDir8` (`0=N, 2=E, 4=S, 6=W`). */
export function cardFromWorldSide(side: WorldSide): CardDir4 {
  switch (side) {
    case 0:
      return 4;
    case 1:
      return 2;
    case 2:
      return 0;
    case 3:
      return 6;
  }
}

/**
 * Resolve which cardinal `WorldSide` of footprint `[ox..ox+w-1, oy..oy+h-1]` a neighbor tile `(nx, ny)` sits on.
 * Returns `null` if `(nx, ny)` is inside the footprint or diagonally outside.
 */
export function worldSideOfFootprintNeighbor(
  ox: number,
  oy: number,
  w: number,
  h: number,
  nx: number,
  ny: number
): WorldSide | null {
  if (nx >= ox && nx < ox + w) {
    if (ny === oy + h) return 0; // South (+Y)
    if (ny === oy - 1) return 2; // North (-Y)
    return null;
  }
  if (ny >= oy && ny < oy + h) {
    if (nx === ox + w) return 1; // East (+X)
    if (nx === ox - 1) return 3; // West (-X)
    return null;
  }
  return null;
}

export interface ResolvedBuildingFootprint {
  primary: Tile;
  ox: number;
  oy: number;
  w: number;
  h: number;
}

/** Resolve the primary origin tile and dimensions for a (possibly secondary) building cell. */
export function resolveBuildingFootprint(tiles: Tile[][], tile: Tile | undefined): ResolvedBuildingFootprint | null {
  if (!tile || tile.structure === 'none') return null;
  let primary = tile;
  if (tile.multiTileOrigin) {
    const cand = at(tiles, tile.multiTileOrigin.x, tile.multiTileOrigin.y);
    if (cand && cand.structure === tile.structure) {
      const csz = getMultiTileSize(cand);
      if (
        tile.x >= cand.x &&
        tile.x < cand.x + csz.w &&
        tile.y >= cand.y &&
        tile.y < cand.y + csz.h
      ) {
        primary = cand;
      }
    }
  }
  const sz = getMultiTileSize(primary);
  return {
    primary,
    ox: primary.x,
    oy: primary.y,
    w: sz.w,
    h: sz.h,
  };
}

function isStreetFrontTile(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.structure === 'road') return t.roadStyle !== 'highway_elevated';
  return (
    t.structure === 'pedestrian_street' ||
    t.structure === 'bridge' ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'service_plaza'
  );
}

function isWaterNeighborTile(t: Tile | undefined): boolean {
  if (!t) return false;
  return t.terrain === 'deep_water' || t.terrain === 'water' || t.elevation <= 0 || t.structure === 'canal';
}

function isAnyRailNeighborTile(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.elevatedDeck?.kind === 'el_rail' || t.elevatedDeck?.kind === 'hsr') return true;
  if (t.tunnelTube?.kind === 'rail') return true;
  if (t.hasRailCrossing) return true;
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    t.structure === 'grand_central_hall' ||
    t.structure === 'transit_hub' ||
    t.structure === 'freight_depot' ||
    t.structure === 'transit_portal'
  );
}

function isSubwayNeighborTile(t: Tile | undefined): boolean {
  if (!t) return false;
  return Boolean(t.subwayTunnel || t.hasSubwayStation || t.structure === 'metro_station');
}

function isElevatedRoadNeighborTile(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.elevatedDeck?.kind === 'highway' ||
    Boolean(t.hasOverpass) ||
    t.structure === 'highway_interchange' ||
    (t.structure === 'road' && t.roadStyle === 'highway_elevated')
  );
}

function countSideMatches(
  tiles: Tile[][],
  ox: number,
  oy: number,
  w: number,
  h: number,
  pred: (t: Tile | undefined) => boolean
): [number, number, number, number] {
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  for (let dx = 0; dx < w; dx++) {
    if (pred(at(tiles, ox + dx, oy + h))) s0++;
    if (pred(at(tiles, ox + dx, oy - 1))) s2++;
  }
  for (let dy = 0; dy < h; dy++) {
    if (pred(at(tiles, ox + w, oy + dy))) s1++;
    if (pred(at(tiles, ox - 1, oy + dy))) s3++;
  }
  return [s0, s1, s2, s3];
}

function bestSideOrDefault(counts: readonly [number, number, number, number], fallback: BuildingRot = 0): BuildingRot {
  let best: BuildingRot = fallback;
  let bestVal = 0;
  for (const side of [0, 1, 2, 3] as const) {
    if (counts[side] > bestVal) {
      bestVal = counts[side];
      best = side;
    }
  }
  return bestVal > 0 ? best : fallback;
}

/**
 * Classify a rail neighbor `(nx, ny)` adjacent to footprint `[ox..ox+w-1, oy..oy+h-1]` along `approachAxis`:
 * - `'approaching'`: rail terminates at or continues along `approachAxis` into the building.
 * - `'passing'`: rail strictly runs perpendicular alongside the footprint without continuing along `approachAxis`.
 * - `'none'`: not a rail tile.
 */
function classifyPerimeterRailNeighbor(
  tiles: Tile[][],
  ox: number,
  oy: number,
  w: number,
  h: number,
  nx: number,
  ny: number,
  approachAxis: 'EW' | 'NS'
): 'approaching' | 'passing' | 'none' {
  const nt = at(tiles, nx, ny);
  if (!isAnyRailNeighborTile(nt) || !nt) return 'none';

  const inFootprint = (x: number, y: number): boolean => x >= ox && x < ox + w && y >= oy && y < oy + h;
  const railOutside = (x: number, y: number): boolean => !inFootprint(x, y) && isAnyRailNeighborTile(at(tiles, x, y));

  const contEW = railOutside(nx - 1, ny) || railOutside(nx + 1, ny);
  const contNS = railOutside(nx, ny - 1) || railOutside(nx, ny + 1);
  const contAlong = approachAxis === 'EW' ? contEW : contNS;
  const contPerp = approachAxis === 'EW' ? contNS : contEW;

  if (contPerp && !contAlong) return 'passing';
  if (contAlong) return 'approaching';

  // Isolated single-tile rail/viaduct/tunnel neighbor: inspect directional hints if present
  if (nt.tunnelTube?.kind === 'rail') {
    return nt.tunnelTube.axis === approachAxis ? 'approaching' : 'passing';
  }
  if (nt.elevatedDeck?.kind === 'el_rail') {
    const rd = nt.elevatedDeck.isRamp ? nt.elevatedDeck.rampConnectDir : nt.elevatedDeck.roadDir;
    if (rd === 0 || rd === 4) return approachAxis === 'NS' ? 'approaching' : 'passing';
    if (rd === 2 || rd === 6) return approachAxis === 'EW' ? 'approaching' : 'passing';
  }
  return 'approaching';
}

interface PerimeterRailScan {
  ewApproach: number;
  nsApproach: number;
  /** E-W track passing alongside South (`0`) or North (`2`) edges. */
  ewPassingSouth: number;
  ewPassingNorth: number;
  /** N-S track passing alongside East (`1`) or West (`3`) edges. */
  nsPassingEast: number;
  nsPassingWest: number;
  /** Which half of a multi-tile station receives approaching rail: North/South (`-Y`/`+Y`) for E-W, West/East (`-X`/`+X`) for N-S. */
  ewNorthHalfHits: number;
  ewSouthHalfHits: number;
  nsWestHalfHits: number;
  nsEastHalfHits: number;
}

function scanPerimeterRail(tiles: Tile[][], ox: number, oy: number, w: number, h: number): PerimeterRailScan {
  const out: PerimeterRailScan = {
    ewApproach: 0,
    nsApproach: 0,
    ewPassingSouth: 0,
    ewPassingNorth: 0,
    nsPassingEast: 0,
    nsPassingWest: 0,
    ewNorthHalfHits: 0,
    ewSouthHalfHits: 0,
    nsWestHalfHits: 0,
    nsEastHalfHits: 0,
  };

  // East (+X) and West (-X) edges -> approachAxis = 'EW'
  for (let dy = 0; dy < h; dy++) {
    for (const [nx, isEast] of [
      [ox + w, true],
      [ox - 1, false],
    ] as const) {
      const cls = classifyPerimeterRailNeighbor(tiles, ox, oy, w, h, nx, oy + dy, 'EW');
      if (cls === 'approaching') {
        out.ewApproach++;
        if (h > 1) {
          if (dy < h / 2) out.ewNorthHalfHits++;
          else out.ewSouthHalfHits++;
        }
      } else if (cls === 'passing') {
        if (isEast) out.nsPassingEast++;
        else out.nsPassingWest++;
      }
    }
  }

  // South (+Y) and North (-Y) edges -> approachAxis = 'NS'
  for (let dx = 0; dx < w; dx++) {
    for (const [ny, isSouth] of [
      [oy + h, true],
      [oy - 1, false],
    ] as const) {
      const cls = classifyPerimeterRailNeighbor(tiles, ox, oy, w, h, ox + dx, ny, 'NS');
      if (cls === 'approaching') {
        out.nsApproach++;
        if (w > 1) {
          if (dx < w / 2) out.nsWestHalfHits++;
          else out.nsEastHalfHits++;
        }
      } else if (cls === 'passing') {
        if (isSouth) out.ewPassingSouth++;
        else out.ewPassingNorth++;
      }
    }
  }

  return out;
}

/**
 * Determine whether a building structure uses context-aware placement / auto-alignment
 * (`resolveBuildingPlacementRot`) when `buildingRot` is unset.
 */
export function usesAutoAlignmentRot(st: StructureType): boolean {
  return (
    st === 'train_station' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'transit_hub' ||
    st === 'freight_depot' ||
    st === 'transit_portal' ||
    st === 'metro_station' ||
    st === 'transit_depot' ||
    st === 'ferry_terminal' ||
    st === 'ferry_transit_hub' ||
    st === 'cargo_seaport' ||
    st === 'cruise_terminal' ||
    st === 'lighthouse' ||
    st === 'dock' ||
    st === 'cargo_quay' ||
    st === 'gantry_crane' ||
    st === 'cruise_pier' ||
    st === 'rail_transfer_yard'
  );
}

/**
 * Resolve effective building rotation (`0 = South +Z, 1 = East +X, 2 = North -Z, 3 = West -X`).
 * - Honors `manualRot` whenever non-nullish.
 * - Aligns `train_station` & `grand_central` through-tracks (`U` axis) with approaching or passing rail,
 *   orienting the headhouse toward adjacent streets and platforms/sheds toward passing rail.
 * - Aligns `freight_depot` long lead-track axis with approaching/parallel rail.
 * - Aligns `transit_portal` `+V` mouth toward surface `rail_track` / `el_rail` (or `-V` toward `subwayTunnel`).
 * - Aligns waterfront buildings (`ferry_terminal`, `cargo_seaport`, `lighthouse`, `dock`) toward water.
 * - Aligns all other buildings toward adjacent street frontage (defaulting to `0`).
 */
export function resolveBuildingPlacementRot(
  tiles: Tile[][],
  st: StructureType,
  ox: number,
  oy: number,
  mw: number,
  mh: number,
  manualRot?: (0 | 1 | 2 | 3) | null
): 0 | 1 | 2 | 3 {
  if (manualRot !== null && manualRot !== undefined) return manualRot;

  const roads = countSideMatches(tiles, ox, oy, mw, mh, isStreetFrontTile);

  if (st === 'train_station' || st === 'grand_central' || st === 'grand_central_hall' || st === 'transit_hub') {
    const scan = scanPerimeterRail(tiles, ox, oy, mw, mh);
    const ewPassing = scan.ewPassingSouth + scan.ewPassingNorth;
    const nsPassing = scan.nsPassingEast + scan.nsPassingWest;

    let wantEW: boolean | null = null;
    if (scan.ewApproach > 0 && scan.nsApproach === 0) wantEW = true;
    else if (scan.nsApproach > 0 && scan.ewApproach === 0) wantEW = false;
    else if (scan.ewApproach > 0 && scan.nsApproach > 0) wantEW = scan.ewApproach >= scan.nsApproach;
    else if (ewPassing > 0 && nsPassing === 0) wantEW = true;
    else if (nsPassing > 0 && ewPassing === 0) wantEW = false;

    if (wantEW === true) {
      if (st === 'grand_central' || st === 'grand_central_hall' || st === 'transit_hub') {
        // grand_central: +V = Beaux-Arts headhouse/plaza, -V = 3 barrel-vaulted train sheds
        // rot=0 -> +V South, -V North; rot=2 -> +V North, -V South
        const score0 = roads[0] * 2 + scan.ewNorthHalfHits * 3 + scan.ewPassingNorth * 3;
        const score2 = roads[2] * 2 + scan.ewSouthHalfHits * 3 + scan.ewPassingSouth * 3;
        return score2 > score0 ? 2 : 0;
      }
      // train_station: +V = side platform & glass canopy, -V = 2-storey brick headhouse
      // rot=0 -> +V South (platform), -V North (headhouse); rot=2 -> +V North (platform), -V South (headhouse)
      const score0 = scan.ewPassingSouth * 4 + roads[2] * 2;
      const score2 = scan.ewPassingNorth * 4 + roads[0] * 2;
      return score2 > score0 ? 2 : 0;
    }

    if (wantEW === false) {
      if (st === 'grand_central' || st === 'grand_central_hall' || st === 'transit_hub') {
        // rot=1 -> +V East (headhouse), -V West (train sheds); rot=3 -> +V West (headhouse), -V East (train sheds)
        const score1 = roads[1] * 2 + scan.nsWestHalfHits * 3 + scan.nsPassingWest * 3;
        const score3 = roads[3] * 2 + scan.nsEastHalfHits * 3 + scan.nsPassingEast * 3;
        return score3 > score1 ? 3 : 1;
      }
      // train_station: rot=1 -> +V East (platform), -V West (headhouse); rot=3 -> +V West (platform), -V East (headhouse)
      const score1 = scan.nsPassingEast * 4 + roads[3] * 2;
      const score3 = scan.nsPassingWest * 4 + roads[1] * 2;
      return score3 > score1 ? 3 : 1;
    }

    return bestSideOrDefault(roads, 0);
  }

  if (st === 'freight_depot' || st === 'rail_transfer_yard') {
    const existing = at(tiles, ox, oy);
    const alreadyStamped = Boolean(existing && existing.structure === st);

    if (alreadyStamped && mw !== mh) {
      if (mw > mh) {
        return roads[2] > roads[0] ? 2 : 0;
      }
      return roads[3] > roads[1] ? 3 : 1;
    }

    // Pre-placement (or square fallback): compare E-W footprint vs N-S footprint along perimeter rail
    const ewDims = getFixedMultiTileDims(st, 0) ?? { w: mw, h: mh };
    const nsDims = getFixedMultiTileDims(st, 1) ?? { w: mh, h: mw };
    const ewScan = scanPerimeterRail(tiles, ox, oy, ewDims.w, ewDims.h);
    const nsScan = scanPerimeterRail(tiles, ox, oy, nsDims.w, nsDims.h);
    const ewScore = ewScan.ewApproach * 3 + ewScan.ewPassingSouth + ewScan.ewPassingNorth;
    const nsScore = nsScan.nsApproach * 3 + nsScan.nsPassingEast + nsScan.nsPassingWest;

    if (nsScore > ewScore) {
      const rNs = countSideMatches(tiles, ox, oy, nsDims.w, nsDims.h, isStreetFrontTile);
      return rNs[3] > rNs[1] ? 3 : 1;
    }
    if (ewScore > 0) {
      const rEw = countSideMatches(tiles, ox, oy, ewDims.w, ewDims.h, isStreetFrontTile);
      return rEw[2] > rEw[0] ? 2 : 0;
    }

    if (st === 'rail_transfer_yard') {
      const waters = countSideMatches(tiles, ox, oy, mw, mh, isWaterNeighborTile);
      if (waters[0] > 0 || waters[1] > 0 || waters[2] > 0 || waters[3] > 0) {
        return bestSideOrDefault(waters, 0);
      }
    }

    const bestRoad = bestSideOrDefault(roads, 0);
    return bestRoad;
  }

  if (st === 'transit_portal') {
    // +V mouth faces approaching surface rail / el_rail; -V faces underground subwayTunnel
    let bestDir: BuildingRot | null = null;
    let bestScore = 0;
    const dirs: ReadonlyArray<readonly [BuildingRot, number, number, 'EW' | 'NS']> = [
      [0, 0, 1, 'NS'],  // South (+Y)
      [1, 1, 0, 'EW'],  // East (+X)
      [2, 0, -1, 'NS'], // North (-Y)
      [3, -1, 0, 'EW'], // West (-X)
    ];
    for (const [rot, dx, dy, axis] of dirs) {
      const nx = dx > 0 ? ox + mw : dx < 0 ? ox - 1 : ox;
      const ny = dy > 0 ? oy + mh : dy < 0 ? oy - 1 : oy;
      const cls = classifyPerimeterRailNeighbor(tiles, ox, oy, mw, mh, nx, ny, axis);
      if (cls === 'none') continue;
      let score = cls === 'approaching' ? 4 : 1;
      const oppX = dx > 0 ? ox - 1 : dx < 0 ? ox + mw : ox;
      const oppY = dy > 0 ? oy - 1 : dy < 0 ? oy + mh : oy;
      if (isSubwayNeighborTile(at(tiles, oppX, oppY))) score += 4;
      if (score > bestScore) {
        bestScore = score;
        bestDir = rot;
      }
    }
    if (bestDir !== null) return bestDir;

    const subSides = countSideMatches(tiles, ox, oy, mw, mh, isSubwayNeighborTile);
    const bestSub = bestSideOrDefault(subSides, 0);
    if (subSides[bestSub] > 0) {
      return ((bestSub + 2) % 4) as BuildingRot;
    }

    return bestSideOrDefault(roads, 0);
  }

  if (st === 'cruise_terminal' || st === 'cargo_quay' || st === 'cruise_pier') {
    const existing = at(tiles, ox, oy);
    const alreadyStamped = Boolean(existing && existing.structure === st);

    if (alreadyStamped && mw !== mh) {
      const navWaters = countSideMatches(tiles, ox, oy, mw, mh, isNavigableWater);
      const anyWaters = countSideMatches(tiles, ox, oy, mw, mh, isWaterNeighborTile);
      if (mw > mh) {
        // E-W: +v faces South (0) or North (2)
        const s0 = navWaters[0] * 20 + anyWaters[0] * 3 + roads[2];
        const s2 = navWaters[2] * 20 + anyWaters[2] * 3 + roads[0];
        return s2 > s0 ? 2 : 0;
      }
      // N-S: +v faces East (1) or West (3)
      const s1 = navWaters[1] * 20 + anyWaters[1] * 3 + roads[3];
      const s3 = navWaters[3] * 20 + anyWaters[3] * 3 + roads[1];
      return s3 > s1 ? 3 : 1;
    }

    // Pre-placement: compare long-edge {0,2} (E-W) vs {1,3} (N-S) so +v faces adjacent open navigable water
    const defDims = st === 'cruise_terminal' ? { w: 3, h: 2 } : { w: 2, h: 1 };
    const ewDims = getFixedMultiTileDims(st, 0) ?? defDims;
    const nsDims = getFixedMultiTileDims(st, 1) ?? { w: defDims.h, h: defDims.w };
    const ewNav = countSideMatches(tiles, ox, oy, ewDims.w, ewDims.h, isNavigableWater);
    const nsNav = countSideMatches(tiles, ox, oy, nsDims.w, nsDims.h, isNavigableWater);
    const ewAny = countSideMatches(tiles, ox, oy, ewDims.w, ewDims.h, isWaterNeighborTile);
    const nsAny = countSideMatches(tiles, ox, oy, nsDims.w, nsDims.h, isWaterNeighborTile);
    const ewRoads = countSideMatches(tiles, ox, oy, ewDims.w, ewDims.h, isStreetFrontTile);
    const nsRoads = countSideMatches(tiles, ox, oy, nsDims.w, nsDims.h, isStreetFrontTile);
    const fitsShore = (fw: number, fh: number): boolean => {
      for (let dy = 0; dy < fh; dy++) {
        for (let dx = 0; dx < fw; dx++) {
          const cell = at(tiles, ox + dx, oy + dy);
          if (!cell || cell.elevation !== 1 || cell.terrain === 'lava') return false;
        }
      }
      return true;
    };
    const ewFits = fitsShore(ewDims.w, ewDims.h);
    const nsFits = fitsShore(nsDims.w, nsDims.h);
    const candidates: Array<{ rot: BuildingRot; score: number }> = [
      { rot: 0, score: (ewFits ? 1000 : 0) + ewNav[0] * 20 + ewAny[0] * 3 + ewRoads[2] },
      { rot: 2, score: (ewFits ? 1000 : 0) + ewNav[2] * 20 + ewAny[2] * 3 + ewRoads[0] },
      { rot: 1, score: (nsFits ? 1000 : 0) + nsNav[1] * 20 + nsAny[1] * 3 + nsRoads[3] },
      { rot: 3, score: (nsFits ? 1000 : 0) + nsNav[3] * 20 + nsAny[3] * 3 + nsRoads[1] },
    ];
    let best = candidates[0];
    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i].score > best.score) best = candidates[i];
    }
    return best.rot;
  }

  if (
    st === 'ferry_terminal' ||
    st === 'ferry_transit_hub' ||
    st === 'cargo_seaport' ||
    st === 'gantry_crane' ||
    st === 'lighthouse' ||
    st === 'dock'
  ) {
    const waters = countSideMatches(tiles, ox, oy, mw, mh, isWaterNeighborTile);
    if (waters[0] > 0 || waters[1] > 0 || waters[2] > 0 || waters[3] > 0) {
      return bestSideOrDefault(waters, 0);
    }
    return bestSideOrDefault(roads, 0);
  }

  return bestSideOrDefault(roads, 0);
}

/** Resolve effective `BuildingRot` for an already-placed building footprint. */
export function resolvePlacedBuildingRot(tiles: Tile[][], fp: ResolvedBuildingFootprint): BuildingRot {
  if (fp.primary.buildingRot !== undefined) return fp.primary.buildingRot;
  return resolveBuildingPlacementRot(tiles, fp.primary.structure, fp.ox, fp.oy, fp.w, fp.h, null);
}

/**
 * Whether `stationTile` accepts physical 3D rail connections from `fromDir`
 * (`0 = South (+Y), 1 = East (+X), 2 = North (-Y), 3 = West (-X)`).
 * - `train_station` & `grand_central`: ONLY in-line `±U` ends (`1 | 3` when `rot = 0 | 2`, `0 | 2` when `rot = 1 | 3`),
 *   preventing perpendicular 90° T-stubs into side platforms or headhouses.
 * - `transit_portal`: ONLY its `+V` portal mouth (`fromDir === rot`).
 * - `freight_depot` & other rail-connectable structures: `true` for ground rail sockets (a depot takes its lead track on
 *   the long axis `±L` and spur sidings on its flanks).
 */
export function stationAcceptsRailFromDir(
  tiles: Tile[][],
  stationTile: Tile | undefined,
  fromDir: WorldSide
): boolean {
  const fp = resolveBuildingFootprint(tiles, stationTile);
  if (!fp) return false;
  const st = fp.primary.structure;
  const rot = resolvePlacedBuildingRot(tiles, fp);

  if (st === 'train_station' || st === 'grand_central' || st === 'grand_central_hall' || st === 'transit_hub') {
    const trackEW = rot === 0 || rot === 2;
    return trackEW ? fromDir === 1 || fromDir === 3 : fromDir === 0 || fromDir === 2;
  }

  if (st === 'transit_portal') {
    return fromDir === rot;
  }

  return true;
}

/** `CardinalDir8` (`0=N, 2=E, 4=S, 6=W`) wrapper around `stationAcceptsRailFromDir` (`fromCard` = side of station). */
export function stationAcceptsRailFromCard(
  tiles: Tile[][],
  stationTile: Tile | undefined,
  fromCard: CardDir4
): boolean {
  return stationAcceptsRailFromDir(tiles, stationTile, worldSideFromCard(fromCard));
}

/**
 * Convenience helper for road/rail spline builders at `(fromX, fromY)` looking into adjacent `stationTile`:
 * resolves which side of `stationTile`'s footprint `(fromX, fromY)` sits on and checks `stationAcceptsRailFromDir`.
 */
export function stationAcceptsRailStep(
  tiles: Tile[][],
  fromX: number,
  fromY: number,
  stationTile: Tile | undefined
): boolean {
  const fp = resolveBuildingFootprint(tiles, stationTile);
  if (!fp) return false;
  const side = worldSideOfFootprintNeighbor(fp.ox, fp.oy, fp.w, fp.h, fromX, fromY);
  if (side === null) return false;
  return stationAcceptsRailFromDir(tiles, fp.primary, side);
}

/**
 * Whether `stationTile` accepts an elevated `el_rail` viaduct deck connection from `(fromX, fromY)` at `HIGHWAY_DECK_H`.
 * - `train_station`, `grand_central`, `transit_portal`: same in-line mouth rules as `stationAcceptsRailFromDir`.
 * - `freight_depot`: accepts `el_rail` on every side, as on the ground (lead track on the long axis, spur sidings on the flanks).
 */
export function stationAcceptsElRailFromDir(
  tiles: Tile[][],
  stationTile: Tile | undefined,
  fromDir: WorldSide
): boolean {
  const fp = resolveBuildingFootprint(tiles, stationTile);
  if (!fp) return false;
  const st = fp.primary.structure;
  if (st === 'freight_depot') {
    // Like the ground depot: the lead track on the long axis and spur sidings on the flanks, so a viaduct may come in
    // on any side (the flank ones join the lead track through a short curve on the deck).
    return true;
  }
  if (st === 'train_station' || st === 'grand_central' || st === 'grand_central_hall' || st === 'transit_hub' || st === 'transit_portal') {
    return stationAcceptsRailFromDir(tiles, fp.primary, fromDir);
  }
  return false;
}

export function stationAcceptsElRailStep(
  tiles: Tile[][],
  fromX: number,
  fromY: number,
  stationTile: Tile | undefined
): boolean {
  const fp = resolveBuildingFootprint(tiles, stationTile);
  if (!fp) return false;
  const side = worldSideOfFootprintNeighbor(fp.ox, fp.oy, fp.w, fp.h, fromX, fromY);
  if (side === null) return false;
  return stationAcceptsElRailFromDir(tiles, fp.primary, side);
}

function footprintDirectlyTouchesElRail(tiles: Tile[][], ox: number, oy: number, w: number, h: number): boolean {
  for (let dx = 0; dx < w; dx++) {
    if (at(tiles, ox + dx, oy + h)?.elevatedDeck?.kind === 'el_rail') return true;
    if (at(tiles, ox + dx, oy - 1)?.elevatedDeck?.kind === 'el_rail') return true;
  }
  for (let dy = 0; dy < h; dy++) {
    if (at(tiles, ox + w, oy + dy)?.elevatedDeck?.kind === 'el_rail') return true;
    if (at(tiles, ox - 1, oy + dy)?.elevatedDeck?.kind === 'el_rail') return true;
  }
  return false;
}

function isElevatedStationPeerTile(
  tiles: Tile[][],
  selfOx: number,
  selfOy: number,
  n: Tile | undefined
): boolean {
  if (!n) return false;
  const st = n.structure;
  if (st !== 'train_station' && st !== 'grand_central' && st !== 'grand_central_hall' && st !== 'transit_hub' && st !== 'freight_depot' && st !== 'transit_portal') {
    return false;
  }
  const fp = resolveBuildingFootprint(tiles, n);
  if (!fp || (fp.ox === selfOx && fp.oy === selfOy)) return false;
  return footprintDirectlyTouchesElRail(tiles, fp.ox, fp.oy, fp.w, fp.h);
}

function isGroundOnlyRailNeighbor(n: Tile | undefined): boolean {
  if (!n || n.elevatedDeck?.kind === 'el_rail') return false;
  return (
    n.structure === 'rail_track' ||
    n.structure === 'rail_bridge' ||
    Boolean(n.hasRailCrossing) ||
    n.tunnelTube?.kind === 'rail'
  );
}

/**
 * Determine whether a station, freight depot, or transit portal renders in `'ground'`, `'elevated'`, or `'dual'` mode.
 */
export function resolveStationElevationMode(
  tiles: Tile[][],
  ox: number,
  oy: number,
  w: number,
  h: number,
  rot?: BuildingRot
): StationElevationMode {
  const primary = at(tiles, ox, oy);
  const st = primary?.structure;

  if (st === 'transit_portal') {
    const effRot =
      rot ??
      primary?.buildingRot ??
      resolveBuildingPlacementRot(tiles, 'transit_portal', ox, oy, w, h, null);
    const checkPortalSide = (side: WorldSide): boolean => {
      if (side === 0) {
        for (let dx = 0; dx < w; dx++) {
          const n = at(tiles, ox + dx, oy + h);
          if (n?.elevatedDeck?.kind === 'el_rail' || isElevatedStationPeerTile(tiles, ox, oy, n)) return true;
        }
      } else if (side === 1) {
        for (let dy = 0; dy < h; dy++) {
          const n = at(tiles, ox + w, oy + dy);
          if (n?.elevatedDeck?.kind === 'el_rail' || isElevatedStationPeerTile(tiles, ox, oy, n)) return true;
        }
      } else if (side === 2) {
        for (let dx = 0; dx < w; dx++) {
          const n = at(tiles, ox + dx, oy - 1);
          if (n?.elevatedDeck?.kind === 'el_rail' || isElevatedStationPeerTile(tiles, ox, oy, n)) return true;
        }
      } else {
        for (let dy = 0; dy < h; dy++) {
          const n = at(tiles, ox - 1, oy + dy);
          if (n?.elevatedDeck?.kind === 'el_rail' || isElevatedStationPeerTile(tiles, ox, oy, n)) return true;
        }
      }
      return false;
    };
    return checkPortalSide(effRot) ? 'elevated' : 'ground';
  }

  let hasElRail = false;
  let hasElevatedRoad = false;
  let hasElevatedStationPeer = false;
  let hasGroundRail = false;

  // An el_rail only counts on a side where the station can actually take a viaduct deck (in-line mouth, axis-aware):
  // a parallel viaduct running past a station's flank must not flip it to elevated with no connecting deck.
  const sideAcceptance: Array<boolean | undefined> = [undefined, undefined, undefined, undefined];
  const acceptsElRailOnSide = (side: WorldSide): boolean => {
    const cached = sideAcceptance[side];
    if (cached !== undefined) return cached;
    let ok = true;
    if (primary && (st === 'train_station' || st === 'grand_central' || st === 'grand_central_hall' || st === 'transit_hub' || st === 'freight_depot')) {
      // An unresolvable footprint (mid-placement) keeps the permissive behaviour.
      ok = resolveBuildingFootprint(tiles, primary) ? stationAcceptsElRailFromDir(tiles, primary, side) : true;
    }
    sideAcceptance[side] = ok;
    return ok;
  };

  const inspectNeighbor = (n: Tile | undefined, side: WorldSide): void => {
    if (!n) return;
    if ((n.elevatedDeck?.kind === 'el_rail' || n.elevatedDeck?.kind === 'hsr') && acceptsElRailOnSide(side)) hasElRail = true;
    if (isElevatedRoadNeighborTile(n)) hasElevatedRoad = true;
    if (isElevatedStationPeerTile(tiles, ox, oy, n)) hasElevatedStationPeer = true;
    if (isGroundOnlyRailNeighbor(n)) hasGroundRail = true;
  };

  for (let dx = 0; dx < w; dx++) {
    inspectNeighbor(at(tiles, ox + dx, oy + h), 0);
    inspectNeighbor(at(tiles, ox + dx, oy - 1), 2);
  }
  for (let dy = 0; dy < h; dy++) {
    inspectNeighbor(at(tiles, ox + w, oy + dy), 1);
    inspectNeighbor(at(tiles, ox - 1, oy + dy), 3);
  }

  if ((hasElRail || hasElevatedStationPeer) && hasGroundRail) {
    return 'dual';
  }
  if (hasElRail || hasElevatedStationPeer) {
    return 'elevated';
  }
  if (st === 'freight_depot' && hasElevatedRoad && !hasGroundRail) {
    return 'elevated';
  }
  return 'ground';
}

/** True when any perimeter neighbor of `[ox..ox+w-1, oy..oy+h-1]` carries an elevated highway deck, overpass, or interchange. */
export function hasAdjacentElevatedRoad(
  tiles: Tile[][],
  ox: number,
  oy: number,
  w: number,
  h: number
): boolean {
  const sides = elevatedRoadWorldSides(tiles, ox, oy, w, h);
  return sides[0] || sides[1] || sides[2] || sides[3];
}

/** World-side booleans `[South, East, North, West]` indicating an adjacent elevated road / overpass. */
export function elevatedRoadWorldSides(
  tiles: Tile[][],
  ox: number,
  oy: number,
  w: number,
  h: number
): [boolean, boolean, boolean, boolean] {
  const counts = countSideMatches(tiles, ox, oy, w, mhSafe(h), isElevatedRoadNeighborTile);
  return [counts[0] > 0, counts[1] > 0, counts[2] > 0, counts[3] > 0];
}

/** World-side booleans `[South, East, North, West]` indicating an adjacent `el_rail` viaduct deck. */
export function elRailWorldSides(
  tiles: Tile[][],
  ox: number,
  oy: number,
  w: number,
  h: number
): [boolean, boolean, boolean, boolean] {
  const counts = countSideMatches(tiles, ox, oy, w, mhSafe(h), (t) => t?.elevatedDeck?.kind === 'el_rail');
  return [counts[0] > 0, counts[1] > 0, counts[2] > 0, counts[3] > 0];
}

function mhSafe(h: number): number {
  return h > 0 ? h : 1;
}
