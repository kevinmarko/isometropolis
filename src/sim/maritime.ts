import type {
  Civilization,
  Coord,
  SeaportExportReport,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';
import { BRIDGE_KIND_DEFS, getMultiTileSize, isMultiTilePrimary, eraWeight } from './constants.ts';

export function isNavigableWater(tile: Tile | null | undefined): boolean {
  if (!tile || tile.terrain === 'lava') return false;
  if (
    tile.structure === 'canal' ||
    tile.structure === 'drawbridge' ||
    (tile.structure === 'rail_bridge' && Boolean(tile.underCanal))
  ) {
    return true;
  }
  if (tile.elevation !== 0) return false;
  if (tile.terrain !== 'water' && tile.terrain !== 'deep_water') return false;
  if (tile.structure === 'bridge') {
    return Boolean(tile.bridgeKind && BRIDGE_KIND_DEFS[tile.bridgeKind]?.shipClearance !== 'none');
  }
  if (tile.structure === 'rail_bridge') {
    return Boolean(!tile.bridgeKind || BRIDGE_KIND_DEFS[tile.bridgeKind]?.shipClearance !== 'none');
  }
  return (
    tile.structure === 'none' ||
    tile.structure === 'aqueduct'
  );
}

export function isRoadPassable(
  tileOrSt: Pick<Tile, 'structure' | 'elevatedDeck' | 'tunnelTube'> | StructureType | null | undefined
): boolean {
  if (!tileOrSt) return false;
  if (typeof tileOrSt !== 'string') {
    if (tileOrSt.elevatedDeck?.kind === 'highway' || tileOrSt.tunnelTube?.kind === 'road') {
      return true;
    }
  }
  const st = typeof tileOrSt === 'string' ? tileOrSt : tileOrSt.structure;
  return (
    st === 'road' ||
    st === 'bridge' ||
    st === 'gate' ||
    st === 'drawbridge' ||
    st === 'roundabout' ||
    st === 'toll_booth' ||
    st === 'highway_ramp' ||
    st === 'highway_interchange'
  );
}

export function computeSeaportExportReport(
  ctx: Pick<WorldContext, 'tiles' | 'units'>,
  civ: Pick<Civilization, 'id' | 'era' | 'seaport'>,
  goodsProduced: number,
  goodsDemanded: number,
  goldMult = 1.0,
  seaportTilesOpt?: Tile[]
): SeaportExportReport {
  const safeProduced = Math.max(0, Number.isFinite(goodsProduced) ? goodsProduced : 0);
  const safeDemanded = Math.max(0, Number.isFinite(goodsDemanded) ? goodsDemanded : 0);
  const safeGoldMult = Math.max(0, Number.isFinite(goldMult) ? goldMult : 0);
  const surplusGoods = Math.max(0, safeProduced - safeDemanded);
  let seaportCount = 0;
  let activeSeaports = 0;
  let blockadedSeaports = 0;

  if (seaportTilesOpt) {
    for (let i = 0; i < seaportTilesOpt.length; i++) {
      const t = seaportTilesOpt[i];
      if (
        t &&
        t.ownerCivId === civ.id &&
        (t.structure === 'cargo_seaport' || t.structure === 'cargo_quay') &&
        t.buildProgress >= 100 &&
        isMultiTilePrimary(t)
      ) {
        seaportCount++;
        if (t.blockaded) {
          blockadedSeaports++;
        } else {
          activeSeaports++;
        }
      }
    }
  } else {
    for (const row of ctx.tiles) {
      if (!row) continue;
      for (const t of row) {
        if (!t) continue;
        if (
          t.ownerCivId === civ.id &&
          (t.structure === 'cargo_seaport' || t.structure === 'cargo_quay') &&
          t.buildProgress >= 100 &&
          isMultiTilePrimary(t)
        ) {
          seaportCount++;
          if (t.blockaded) {
            blockadedSeaports++;
          } else {
            activeSeaports++;
          }
        }
      }
    }
  }

  const activeCargoShips = ctx.units.filter(
    (u) => u.hp > 0 && u.civId === civ.id && u.role === 'cargo_ship'
  ).length;

  const capPerPort = 28 + eraWeight(civ.era) * 6;
  const shipBoost = 1 + Math.min(1.0, activeCargoShips * 0.25);
  const modularBonus = civ.seaport?.exportCapacityBonus ?? 0;
  const maxCapacity = activeSeaports * capPerPort * shipBoost + modularBonus;
  const exportedGoods =
    activeSeaports > 0 && surplusGoods > 0
      ? Number(Math.min(surplusGoods, maxCapacity).toFixed(2))
      : 0;
  const goldPerTick =
    activeSeaports > 0 && exportedGoods > 0
      ? Number((exportedGoods * 0.28 * safeGoldMult).toFixed(2))
      : 0;

  return {
    civId: civ.id,
    seaportCount,
    activeSeaports,
    blockadedSeaports,
    activeCargoShips,
    surplusGoods,
    exportedGoods,
    goldPerTick,
  };
}

export function findCargoShipTargets(
  ctx: Pick<WorldContext, 'tiles' | 'civs'>,
  civId: number,
  from: Coord
): Coord[] {
  const grid = ctx.tiles;
  const h = grid.length;
  const w = grid[0]?.length ?? 0;
  if (h === 0 || w === 0) return [];

  const civ = ctx.civs.find((c) => c.id === civId);
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;

  // Seed BFS from `from` if navigable, else adjacent navigable water around `from` (and 2x2 seaport footprint if applicable)
  const seeds: Coord[] = [];
  const startTile = inBounds(from.x, from.y) ? grid[from.y]?.[from.x] : undefined;
  if (isNavigableWater(startTile)) {
    seeds.push({ x: from.x, y: from.y });
  } else if (startTile) {
    const fw =
      startTile.structure === 'cargo_seaport' || startTile.structure === 'cargo_quay'
        ? (startTile.multiTileSize?.w ?? 2)
        : 1;
    const fh =
      startTile.structure === 'cargo_seaport' || startTile.structure === 'cargo_quay'
        ? (startTile.multiTileSize?.h ?? (startTile.structure === 'cargo_quay' ? 1 : 2))
        : 1;
    const ox = startTile.multiTileOrigin?.x ?? from.x;
    const oy = startTile.multiTileOrigin?.y ?? from.y;
    for (let dy = -1; dy <= fh; dy++) {
      for (let dx = -1; dx <= fw; dx++) {
        const nx = ox + dx;
        const ny = oy + dy;
        if (!inBounds(nx, ny)) continue;
        if (isNavigableWater(grid[ny]?.[nx])) {
          seeds.push({ x: nx, y: ny });
        }
      }
    }
  }

  if (seeds.length === 0) return [];

  const visited = new Uint8Array(w * h);
  const stepDist = new Int16Array(w * h).fill(-1);
  const queue: number[] = [];
  for (const s of seeds) {
    const idx = s.y * w + s.x;
    if (!visited[idx]) {
      visited[idx] = 1;
      stepDist[idx] = 0;
      queue.push(idx);
    }
  }

  const foreignPorts: Array<{ coord: Coord; dist: number }> = [];
  const borderSeaExits: Array<{ coord: Coord; dist: number; side: string }> = [];
  const seenSides = new Set<string>();

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const cx = idx % w;
    const cy = Math.floor(idx / w);
    const curSteps = stepDist[idx];
    const dist = Math.hypot(cx - from.x, cy - from.y);

    // Check if this water tile touches a non-hostile foreign port
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny)) continue;
      const nt = grid[ny]?.[nx];
      if (!nt) continue;
      if (
        nt.ownerCivId !== null &&
        nt.ownerCivId !== civId &&
        nt.buildProgress >= 100 &&
        !nt.blockaded &&
        (nt.structure === 'dock' ||
          nt.structure === 'cargo_seaport' ||
          nt.structure === 'cargo_quay' ||
          nt.structure === 'ferry_terminal' ||
          nt.structure === 'ferry_transit_hub')
      ) {
        const otherCiv = ctx.civs.find((c) => c.id === nt.ownerCivId);
        if (!otherCiv || !otherCiv.isAlive) continue;
        const rel = civ?.relations[nt.ownerCivId] ?? 'neutral';
        const revRel = otherCiv.relations[civId] ?? 'neutral';
        if (rel !== 'war' && revRel !== 'war' && dist >= 4) {
          foreignPorts.push({ coord: { x: cx, y: cy }, dist });
          break;
        }
      }
    }

    // Check if this navigable water tile reaches a map edge sea lane
    if (cx === 0 || cx === w - 1 || cy === 0 || cy === h - 1) {
      const side = cy === 0 ? 'N' : cy === h - 1 ? 'S' : cx === 0 ? 'W' : 'E';
      if (!seenSides.has(side) && dist >= 3) {
        seenSides.add(side);
        borderSeaExits.push({ coord: { x: cx, y: cy }, dist, side });
      }
    }

    if (curSteps >= 156) continue;

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny)) continue;
      const nIdx = ny * w + nx;
      if (visited[nIdx]) continue;
      if (isNavigableWater(grid[ny]?.[nx])) {
        visited[nIdx] = 1;
        stepDist[nIdx] = curSteps + 1;
        queue.push(nIdx);
      }
    }
  }

  foreignPorts.sort((a, b) => a.dist - b.dist);
  borderSeaExits.sort((a, b) => a.dist - b.dist);

  const results: Coord[] = [];
  const seenKey = new Set<string>();
  for (const item of [...foreignPorts, ...borderSeaExits]) {
    const key = `${item.coord.x},${item.coord.y}`;
    if (!seenKey.has(key)) {
      seenKey.add(key);
      results.push(item.coord);
    }
  }
  return results;
}

/**
 * BFS over `isNavigableWater` (up to 160 steps) from a `cruise_terminal` footprint to find
 * open-sea border exits and non-hostile foreign `cruise_terminal` / `ferry_terminal` harbors.
 */
export function findCruiseShipTargets(
  tiles: Tile[][],
  ox: number,
  oy: number,
  civId: number,
  civs: readonly Civilization[]
): Coord[] {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  if (h === 0 || w === 0) return [];

  const civ = civs.find((c) => c.id === civId);
  const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;

  const seeds: Coord[] = [];
  const startTile = inBounds(ox, oy) ? tiles[oy]?.[ox] : undefined;
  if (isNavigableWater(startTile)) {
    seeds.push({ x: ox, y: oy });
  } else if (startTile) {
    const baseX = startTile.multiTileOrigin?.x ?? ox;
    const baseY = startTile.multiTileOrigin?.y ?? oy;
    const primary = tiles[baseY]?.[baseX] ?? startTile;
    const sz = getMultiTileSize(primary);
    for (let dy = -1; dy <= sz.h; dy++) {
      for (let dx = -1; dx <= sz.w; dx++) {
        if (dx >= 0 && dx < sz.w && dy >= 0 && dy < sz.h) continue;
        const nx = baseX + dx;
        const ny = baseY + dy;
        if (!inBounds(nx, ny)) continue;
        if (isNavigableWater(tiles[ny]?.[nx])) {
          seeds.push({ x: nx, y: ny });
        }
      }
    }
  }

  if (seeds.length === 0) return [];

  const visited = new Uint8Array(w * h);
  const stepDist = new Int16Array(w * h).fill(-1);
  const queue: number[] = [];
  for (const s of seeds) {
    const idx = s.y * w + s.x;
    if (!visited[idx]) {
      visited[idx] = 1;
      stepDist[idx] = 0;
      queue.push(idx);
    }
  }

  const foreignPorts: Array<{ coord: Coord; dist: number }> = [];
  const borderSeaExits: Array<{ coord: Coord; dist: number; side: string }> = [];
  const seenSides = new Set<string>();

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const cx = idx % w;
    const cy = Math.floor(idx / w);
    const curSteps = stepDist[idx];
    const dist = Math.hypot(cx - ox, cy - oy);

    // Check if this water tile touches a non-hostile foreign cruise/ferry harbor
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny)) continue;
      const nt = tiles[ny]?.[nx];
      if (!nt) continue;
      if (
        nt.ownerCivId !== null &&
        nt.ownerCivId !== civId &&
        nt.buildProgress >= 100 &&
        !nt.blockaded &&
        (nt.structure === 'cruise_terminal' ||
          nt.structure === 'cruise_pier' ||
          nt.structure === 'ferry_terminal' ||
          nt.structure === 'ferry_transit_hub')
      ) {
        const otherCiv = civs.find((c) => c.id === nt.ownerCivId);
        if (!otherCiv || !otherCiv.isAlive) continue;
        const rel = civ?.relations[nt.ownerCivId] ?? 'neutral';
        const revRel = otherCiv.relations[civId] ?? 'neutral';
        if (rel !== 'war' && revRel !== 'war' && dist >= 4) {
          foreignPorts.push({ coord: { x: cx, y: cy }, dist });
          break;
        }
      }
    }

    // Check if this navigable water tile reaches a map edge sea lane
    if (cx === 0 || cx === w - 1 || cy === 0 || cy === h - 1) {
      const side = cy === 0 ? 'N' : cy === h - 1 ? 'S' : cx === 0 ? 'W' : 'E';
      if (!seenSides.has(side) && dist >= 3) {
        seenSides.add(side);
        borderSeaExits.push({ coord: { x: cx, y: cy }, dist, side });
      }
    }

    if (curSteps >= 160) continue;

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny)) continue;
      const nIdx = ny * w + nx;
      if (visited[nIdx]) continue;
      if (isNavigableWater(tiles[ny]?.[nx])) {
        visited[nIdx] = 1;
        stepDist[nIdx] = curSteps + 1;
        queue.push(nIdx);
      }
    }
  }

  foreignPorts.sort((a, b) => a.dist - b.dist);
  borderSeaExits.sort((a, b) => a.dist - b.dist);

  const results: Coord[] = [];
  const seenKey = new Set<string>();
  for (const item of [...foreignPorts, ...borderSeaExits]) {
    const key = `${item.coord.x},${item.coord.y}`;
    if (!seenKey.has(key)) {
      seenKey.add(key);
      results.push(item.coord);
    }
  }
  return results;
}

/**
 * True when `(x, y)` is open deep harbor water (`elevation === 0`, navigable, and all in-bounds
 * orthogonal neighbors are also navigable water — clear of the sloping shoreline beach apron).
 */
export function isDeepHarborWater(tiles: Tile[][], x: number, y: number): boolean {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const t = tiles[y]?.[x];
  if (!t || t.elevation !== 0 || !isNavigableWater(t)) return false;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    if (!isNavigableWater(tiles[ny]?.[nx])) return false;
  }
  return true;
}

/**
 * Collects candidate berthing water tiles for a `cruise_terminal` footprint `[ox..ox+pw-1, oy..oy+ph-1]`.
 * `deep` contains navigable water tiles 2 tiles outward from the shoreline where all orthogonal
 * neighbors are navigable water (clear of the beach shelf); `shallow` contains the 1-tile adjacent
 * navigable water ring for narrow channels. Both lists are ordered to prefer tiles centered off the
 * terminal's waterward `+v` face when `rot` is known.
 */
export function collectCruiseBerthCandidates(
  tiles: Tile[][],
  ox: number,
  oy: number,
  pw: number,
  ph: number,
  rot?: 0 | 1 | 2 | 3
): { deep: Tile[]; shallow: Tile[] } {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const inB = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  const shallow: Tile[] = [];
  const deep: Tile[] = [];
  const seenDeep = new Set<number>();

  for (let dy = -1; dy <= ph; dy++) {
    for (let dx = -1; dx <= pw; dx++) {
      if (dx >= 0 && dx < pw && dy >= 0 && dy < ph) continue;
      const nx = ox + dx;
      const ny = oy + dy;
      if (!inB(nx, ny)) continue;
      const nt = tiles[ny][nx];
      if (!isNavigableWater(nt)) continue;
      shallow.push(nt);

      // Project one more tile outward orthogonally (2 tiles off the shoreline)
      const outX = dx < 0 ? -1 : dx >= pw ? 1 : 0;
      const outY = dy < 0 ? -1 : dy >= ph ? 1 : 0;
      if ((outX !== 0) !== (outY !== 0)) {
        const bx = nx + outX;
        const by = ny + outY;
        if (inB(bx, by) && isDeepHarborWater(tiles, bx, by)) {
          const key = by * w + bx;
          if (!seenDeep.has(key)) {
            seenDeep.add(key);
            deep.push(tiles[by][bx]);
          }
        }
      }
    }
  }

  const cx = ox + (pw - 1) * 0.5;
  const cy = oy + (ph - 1) * 0.5;
  const frontDir: [number, number] | null =
    rot === 0 ? [0, 1] : rot === 1 ? [1, 0] : rot === 2 ? [0, -1] : rot === 3 ? [-1, 0] : null;
  const scoreBerth = (t: Tile): number => {
    let s = 0;
    if (frontDir) {
      const vx = t.x - cx;
      const vy = t.y - cy;
      const dot = vx * frontDir[0] + vy * frontDir[1];
      if (dot > 0) s += 100;
      const cross = Math.abs(vx * frontDir[1] - vy * frontDir[0]);
      s -= cross * 5;
    }
    return s;
  };
  deep.sort((a, b) => scoreBerth(b) - scoreBerth(a));
  shallow.sort((a, b) => scoreBerth(b) - scoreBerth(a));
  return { deep, shallow };
}
