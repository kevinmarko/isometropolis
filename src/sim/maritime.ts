import type {
  Civilization,
  Coord,
  SeaportExportReport,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';
import { BRIDGE_KIND_DEFS, isMultiTilePrimary, eraWeight } from './constants.ts';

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
  civ: Pick<Civilization, 'id' | 'era'>,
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
        t.structure === 'cargo_seaport' &&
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
          t.structure === 'cargo_seaport' &&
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
  const maxCapacity = activeSeaports * capPerPort * shipBoost;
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
    const fw = startTile.structure === 'cargo_seaport' ? (startTile.multiTileSize?.w ?? 2) : 1;
    const fh = startTile.structure === 'cargo_seaport' ? (startTile.multiTileSize?.h ?? 2) : 1;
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
          nt.structure === 'ferry_terminal')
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
