import type {
  BorderEdgeConnection,
  CivicDilemma,
  Civilization,
  CrossCivLaborSummary,
  NeighborContract,
  RelationState,
  Season,
  Tile,
  WorldContext,
} from '../types.ts';
import { getEffectiveRoadStyle, eraWeight } from './constants.ts';
import { isNavigableWater, isRoadPassable } from './maritime.ts';

export type OffMapSpecialty =
  | 'industrial_corridor'
  | 'agricultural_basin'
  | 'coastal_entrepot'
  | 'metro_suburb';

export interface OffMapNeighbor {
  side: 'N' | 'E' | 'S' | 'W';
  name: string;
  specialty: OffMapSpecialty;
  tagline: string;
}

export interface RegionalPriceItem {
  mult: number;
  trend: 'up' | 'down' | 'flat';
}

export interface RegionalPriceSnapshot {
  goods: RegionalPriceItem;
  food: RegionalPriceItem;
  wood: RegionalPriceItem;
  stone: RegionalPriceItem;
  energy: RegionalPriceItem;
  water: RegionalPriceItem;
}

export interface OffMapCommuterSummary {
  railCommuters: number;
  hsrCommuters: number;
  highwayCommuters: number;
  seaCommuters: number;
  totalCommuters: number;
  fareGoldPerTick: number;
  workforceBonus: number;
  targetRegionalTrains: number;
}

const NEIGHBOR_POOL: Record<'N' | 'E' | 'S' | 'W', ReadonlyArray<{ name: string; specialty: OffMapSpecialty; tagline: string }>> = {
  N: [
    { name: 'Alder Valley', specialty: 'agricultural_basin', tagline: 'Grain silos & upland reservoirs' },
    { name: 'Northridge Works', specialty: 'industrial_corridor', tagline: 'Steel mills & rail freight yards' },
  ],
  E: [
    { name: 'Solstice Harbor', specialty: 'coastal_entrepot', tagline: 'Deepwater piers & bulk trade' },
    { name: 'Eastgate Metro', specialty: 'metro_suburb', tagline: 'Commuter suburbs & tech parks' },
  ],
  S: [
    { name: 'Suncrest Basin', specialty: 'agricultural_basin', tagline: 'Citrus groves & solar arrays' },
    { name: 'Port Meridian', specialty: 'coastal_entrepot', tagline: 'Container routes & coastal power' },
  ],
  W: [
    { name: 'Ironbark Line', specialty: 'industrial_corridor', tagline: 'Quarries, timber & express freight' },
    { name: 'Westwind Boroughs', specialty: 'metro_suburb', tagline: 'University towns & commuter rail' },
  ],
};

function regHash(seed: number, salt: number): number {
  let h = (Math.imul(seed | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0);
}

/** Deterministic set of 4 cardinal off-map neighbors for solo and multiplayer worlds. */
export function getOffMapNeighbors(worldSeed = 1): OffMapNeighbor[] {
  const sides: Array<'N' | 'E' | 'S' | 'W'> = ['N', 'E', 'S', 'W'];
  return sides.map((side, idx) => {
    const pool = NEIGHBOR_POOL[side];
    const pick = pool[regHash(worldSeed, idx + 11) % pool.length];
    return { side, ...pick };
  });
}

function priceWave(seed: number, salt: number, t: number, seasonBias: number): RegionalPriceItem {
  const phase = (regHash(seed, salt) % 628) / 100;
  const freq = 0.08 + ((regHash(seed, salt + 3) % 7) * 0.01);
  const nowRaw = 1 + Math.sin(t * freq + phase) * 0.22 + seasonBias;
  const prevRaw = 1 + Math.sin((t - 6) * freq + phase) * 0.22 + seasonBias;
  const clampP = (v: number): number => Math.max(0.72, Math.min(1.38, v));
  const mult = Number(clampP(nowRaw).toFixed(2));
  const delta = clampP(nowRaw) - clampP(prevRaw);
  const trend: 'up' | 'down' | 'flat' = delta > 0.015 ? 'up' : delta < -0.015 ? 'down' : 'flat';
  return { mult, trend };
}

/** Fluctuating deterministic regional commodity prices (uses `paceYear` + `totalTicks`, never `ctx.year`). */
export function computeRegionalPrices(
  worldSeed = 1,
  paceYear = 1,
  totalTicks = 0,
  season: Season = 'Summer'
): RegionalPriceSnapshot {
  const t = paceYear * 2 + totalTicks * 0.05;
  return {
    goods: priceWave(worldSeed, 101, t, season === 'Summer' ? 0.08 : season === 'Autumn' ? 0.04 : -0.02),
    food: priceWave(worldSeed, 202, t, season === 'Winter' ? 0.12 : season === 'Autumn' ? -0.08 : 0),
    wood: priceWave(worldSeed, 303, t, season === 'Spring' ? 0.06 : 0),
    stone: priceWave(worldSeed, 404, t, season === 'Summer' ? 0.05 : -0.03),
    energy: priceWave(worldSeed, 505, t, season === 'Winter' ? 0.14 : season === 'Summer' ? 0.08 : -0.04),
    water: priceWave(worldSeed, 606, t, season === 'Summer' ? 0.12 : season === 'Spring' ? -0.06 : 0),
  };
}

/** Off-map commuter inflow across highway, rail, HSR, and sea border links (works in solo games!). */
export function evaluateOffMapCommuters(
  connections: readonly BorderEdgeConnection[],
  civ: Pick<Civilization, 'id' | 'era' | 'population'>,
  stats?: { stations?: number; ports?: number; airports?: number }
): OffMapCommuterSummary {
  const mine = connections.filter((c) => c.civId === civ.id);
  const railLinks = mine.filter((c) => c.kind === 'rail').length;
  const hsrLinks = mine.filter((c) => c.kind === 'hsr').length;
  const hwyLinks = mine.filter((c) => c.kind === 'highway').length;
  const seaLinks = mine.filter((c) => c.kind === 'sea').length;
  const popScale = Math.max(0.25, Math.min(4.5, (civ.population || 0) / 300));
  const stationBoost = 1 + Math.min(0.8, (stats?.stations ?? 0) * 0.2);
  const hubBoost = 1 + Math.min(0.5, (stats?.ports ?? 0) * 0.15 + (stats?.airports ?? 0) * 0.25);

  const railCommuters = Math.round(railLinks * 18 * popScale * stationBoost);
  const hsrCommuters = Math.round(hsrLinks * 34 * popScale * stationBoost);
  const highwayCommuters = Math.round(hwyLinks * 14 * popScale);
  const seaCommuters = Math.round(seaLinks * 10 * popScale * hubBoost);
  const totalCommuters = railCommuters + hsrCommuters + highwayCommuters + seaCommuters;
  const fareGoldPerTick = Number(((railCommuters + hsrCommuters) * 0.08 + seaCommuters * 0.05 + highwayCommuters * 0.02).toFixed(2));
  const workforceBonus = Math.round(totalCommuters * 0.35);
  const targetRegionalTrains = railLinks + hsrLinks > 0 && (stats?.stations ?? 1) > 0 ? Math.min(2, railLinks + hsrLinks) : 0;

  return {
    railCommuters,
    hsrCommuters,
    highwayCommuters,
    seaCommuters,
    totalCommuters,
    fareGoldPerTick,
    workforceBonus,
    targetRegionalTrains,
  };
}

/** MW credit provided when a civ holds an active cross-border power import contract. */
export function importedBorderPowerMw(contracts: readonly NeighborContract[] | undefined): number {
  const c = contracts?.find((x) => x.kind === 'import_power' && x.active);
  return c ? c.ratePerTick : 0;
}

/** Water-coverage bonus (percentage points) when a civ holds an active cross-border water import contract. */
export function importedBorderWaterBonus(contracts: readonly NeighborContract[] | undefined): number {
  const c = contracts?.find((x) => x.kind === 'import_water' && x.active);
  return c ? c.ratePerTick : 0;
}

function isRailPassable(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.buildProgress >= 100 &&
      (t.structure === 'rail_track' ||
        t.structure === 'rail_bridge' ||
        t.structure === 'train_station' ||
        t.structure === 'grand_central' ||
        t.structure === 'grand_central_hall' ||
        t.structure === 'transit_hub' ||
        t.structure === 'freight_depot' ||
        t.structure === 'cargo_seaport' ||
        t.tunnelTube?.kind === 'rail' ||
        Boolean(t.hasRailCrossing))
  );
}

function isPortStructure(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.ownerCivId !== null &&
      t.buildProgress >= 100 &&
      (t.structure === 'dock' ||
        t.structure === 'cargo_seaport' ||
        t.structure === 'ferry_terminal' ||
        t.structure === 'ferry_transit_hub' ||
        t.structure === 'cruise_terminal')
  );
}

export function scanBorderConnections(
  grid: Tile[][],
  /** Every owned tile of the grid in row-major order, when the caller has it: saves a whole-map scan for ports. */
  ownedTiles?: readonly Tile[]
): BorderEdgeConnection[] {
  const h = grid.length;
  const w = grid[0]?.length ?? 0;
  if (h === 0 || w === 0) return [];

  const connections: BorderEdgeConnection[] = [];
  const seen = new Set<string>();

  const register = (
    side: 'N' | 'S' | 'E' | 'W',
    x: number,
    y: number,
    kind: 'highway' | 'rail' | 'sea' | 'hsr',
    civId: number
  ): boolean => {
    const key = `${civId}:${side}:${kind}`;
    if (seen.has(key)) return false;
    seen.add(key);
    connections.push({
      id: `${side.toLowerCase()}_${kind}_civ${civId}`,
      side,
      x,
      y,
      kind,
      civId,
    });
    return true;
  };

  const inspectBorderTile = (side: 'N' | 'S' | 'E' | 'W', t: Tile | undefined) => {
    if (!t || t.ownerCivId === null) return;
    const civId = t.ownerCivId;
    // An elevated highway deck is live as soon as it is laid (its ground tile may be empty land), so a 2-tile
    // El-Hwy that runs off the map edge opens a regional motorway link just like a surface expressway.
    if (t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp) {
      register(side, t.x, t.y, 'highway', civId);
    }
    if (t.elevatedDeck?.kind === 'hsr' && !t.elevatedDeck.isRamp) {
      register(side, t.x, t.y, 'hsr', civId);
    }
    if (t.buildProgress < 100) return;
    if (
      (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'drawbridge') &&
      getEffectiveRoadStyle(t) === 'highway'
    ) {
      register(side, t.x, t.y, 'highway', civId);
    }
    // Ports (including cargo_seaport) are maritime facilities handled by the sea-lane BFS below, not border rail lines.
    if (isRailPassable(t) && t.structure !== 'cargo_seaport') {
      register(side, t.x, t.y, 'rail', civId);
    }
    if (
      t.structure === 'canal' ||
      t.structure === 'drawbridge' ||
      (t.structure === 'rail_bridge' && Boolean(t.underCanal))
    ) {
      register(side, t.x, t.y, 'sea', civId);
    }
  };

  for (let x = 0; x < w; x++) {
    inspectBorderTile('N', grid[0]?.[x]);
    if (h > 1) inspectBorderTile('S', grid[h - 1]?.[x]);
  }
  for (let y = 0; y < h; y++) {
    const row = grid[y];
    if (!row) continue;
    inspectBorderTile('W', row[0]);
    if (w > 1) inspectBorderTile('E', row[w - 1]);
  }

  // Port-connected sea lanes: BFS from each civ's completed ports over navigable water to border edges.
  // Prevents unowned ocean edges from falsely counting as sea border connections.
  const portSeedsByCiv = new Map<number, number[]>();
  // Neighbour order (E, W, S, N) is part of the result: it decides which border tile a lane is first registered at.
  const DIR_X = [1, -1, 0, 0];
  const DIR_Y = [0, 0, 1, -1];

  const seedFromPort = (t: Tile | undefined, x: number, y: number): void => {
    if (!t || !isPortStructure(t) || t.ownerCivId === null) return;
    let list = portSeedsByCiv.get(t.ownerCivId);
    if (!list) {
      list = [];
      portSeedsByCiv.set(t.ownerCivId, list);
    }
    if (isNavigableWater(t)) {
      list.push(y * w + x);
    }
    for (let d = 0; d < 4; d++) {
      const nx = x + DIR_X[d];
      const ny = y + DIR_Y[d];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && isNavigableWater(grid[ny]?.[nx])) {
        list.push(ny * w + nx);
      }
    }
  };
  if (ownedTiles) {
    for (const t of ownedTiles) seedFromPort(t, t.x, t.y);
  } else {
    for (let y = 0; y < h; y++) {
      const row = grid[y];
      if (!row) continue;
      for (let x = 0; x < w; x++) seedFromPort(row[x], x, y);
    }
  }

  let visited: Uint8Array | null = null;
  let queue: Int32Array | null = null;
  for (const [civId, seeds] of portSeedsByCiv.entries()) {
    if (seeds.length === 0) continue;
    // The BFS only ever registers this civ's four sea lanes. Once all four are registered (here or by the edge scan
    // above) the rest of the flood cannot change the result, so it stops there instead of flooding the whole ocean.
    let seaSidesLeft =
      (seen.has(`${civId}:N:sea`) ? 0 : 1) +
      (seen.has(`${civId}:S:sea`) ? 0 : 1) +
      (seen.has(`${civId}:W:sea`) ? 0 : 1) +
      (seen.has(`${civId}:E:sea`) ? 0 : 1);
    if (seaSidesLeft === 0) continue;
    if (!visited || !queue) {
      visited = new Uint8Array(w * h);
      queue = new Int32Array(w * h);
    } else {
      visited.fill(0);
    }
    let qLen = 0;
    for (const idx of seeds) {
      if (!visited[idx]) {
        visited[idx] = 1;
        queue[qLen++] = idx;
      }
    }
    let head = 0;
    while (head < qLen) {
      const idx = queue[head++];
      const cx = idx % w;
      const cy = Math.floor(idx / w);

      if (cy === 0 && register('N', cx, cy, 'sea', civId)) seaSidesLeft--;
      if (cy === h - 1 && register('S', cx, cy, 'sea', civId)) seaSidesLeft--;
      if (cx === 0 && register('W', cx, cy, 'sea', civId)) seaSidesLeft--;
      if (cx === w - 1 && register('E', cx, cy, 'sea', civId)) seaSidesLeft--;
      if (seaSidesLeft === 0) break;

      for (let d = 0; d < 4; d++) {
        const nx = cx + DIR_X[d];
        const ny = cy + DIR_Y[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (visited[nIdx]) continue;
        if (isNavigableWater(grid[ny]?.[nx])) {
          visited[nIdx] = 1;
          queue[qLen++] = nIdx;
        }
      }
    }
  }

  return connections;
}

export function evaluateNeighborContracts(
  connections: BorderEdgeConnection[],
  civ: Pick<Civilization, 'id' | 'era' | 'food' | 'stone' | 'gold' | 'population' | 'tariffExportMult' | 'edgeTradePolicy'>,
  sys?: { goodsProduced?: number; goodsDemanded?: number; poweredPct?: number; wateredPct?: number; hasPort?: boolean; hasAirport?: boolean },
  prices?: RegionalPriceSnapshot
): NeighborContract[] {
  const civConns = connections.filter((c) => c.civId === civ.id);
  if (civConns.length === 0) return [];

  const hasHighway = civConns.some((c) => c.kind === 'highway');
  const hasHsr = civConns.some((c) => c.kind === 'hsr');
  const hasRail = civConns.some((c) => c.kind === 'rail') || hasHsr;
  const hasSea = civConns.some((c) => c.kind === 'sea');

  const landMode: 'highway' | 'rail' | 'sea' | 'hsr' = hasHsr ? 'hsr' : hasHighway ? 'highway' : hasRail ? 'rail' : 'sea';
  const tradeMode: 'highway' | 'rail' | 'sea' | 'hsr' = hasSea ? 'sea' : hasHsr ? 'hsr' : hasRail ? 'rail' : 'highway';

  const goodsProduced = sys?.goodsProduced ?? 0;
  const goodsDemanded = sys?.goodsDemanded ?? 0;
  const goodsSurplus = Math.max(0, goodsProduced - goodsDemanded);
  const poweredPct = sys?.poweredPct ?? 100;
  const wateredPct = sys?.wateredPct ?? 100;
  const policy = civ.edgeTradePolicy ?? { power: 'auto', water: 'auto' };

  const hubBonus = 1 + Math.min(0.3, (sys?.hasPort ? 0.15 : 0) + (sys?.hasAirport ? 0.15 : 0));
  const pGoods = prices?.goods.mult ?? 1;
  const pFood = prices?.food.mult ?? 1;
  const pStone = prices?.stone.mult ?? 1;
  const pEnergy = prices?.energy.mult ?? 1;
  const pWater = prices?.water.mult ?? 1;

  const contracts: NeighborContract[] = [];

  if (hasHighway || hasRail) {
    const canExport = policy.power === 'export' || (policy.power === 'auto' && poweredPct >= 60);
    const active = policy.power !== 'off' && canExport && civ.population >= 6;
    const rate = Math.round(8 + eraWeight(civ.era) * 3);
    contracts.push({
      id: `contract_power_${civ.id}`,
      kind: 'export_power',
      kindLabel: 'Grid Power Export',
      active,
      ratePerTick: active ? rate : 0,
      goldDeltaPerTick: active ? Number(((1.2 + eraWeight(civ.era) * 0.45) * pEnergy * hubBonus).toFixed(2)) : 0,
      connectedBy: landMode,
    });

    const wantImport = policy.power === 'import' || (policy.power === 'auto' && poweredPct > 0 && poweredPct < 85 && civ.population >= 40);
    if (policy.power !== 'off' && wantImport && civ.gold >= 2) {
      const impMw = Math.round(Math.min(40, 18 + eraWeight(civ.era) * 8));
      contracts.push({
        id: `contract_power_in_${civ.id}`,
        kind: 'import_power',
        kindLabel: 'Cross-Border Power Import',
        active: true,
        ratePerTick: impMw,
        goldDeltaPerTick: -Number(((1.4 + eraWeight(civ.era) * 0.5) * pEnergy).toFixed(2)),
        connectedBy: landMode,
      });
    }
  }

  if (hasHighway || hasRail || hasSea) {
    const canExportW = policy.water === 'export' || (policy.water === 'auto' && wateredPct >= 85 && civ.population >= 20);
    if (policy.water !== 'off' && canExportW) {
      contracts.push({
        id: `contract_water_${civ.id}`,
        kind: 'export_water',
        kindLabel: 'Aqueduct Water Export',
        active: true,
        ratePerTick: Math.round(6 + eraWeight(civ.era) * 2),
        goldDeltaPerTick: Number(((0.9 + eraWeight(civ.era) * 0.35) * pWater * hubBonus).toFixed(2)),
        connectedBy: hasSea ? 'sea' : landMode,
      });
    }
    const wantImportW = policy.water === 'import' || (policy.water === 'auto' && wateredPct > 0 && wateredPct < 80 && civ.population >= 40);
    if (policy.water !== 'off' && wantImportW && civ.gold >= 2) {
      contracts.push({
        id: `contract_water_in_${civ.id}`,
        kind: 'import_water',
        kindLabel: 'Cross-Border Water Import',
        active: true,
        ratePerTick: 15,
        goldDeltaPerTick: -Number(((1.0 + eraWeight(civ.era) * 0.35) * pWater).toFixed(2)),
        connectedBy: hasSea ? 'sea' : landMode,
      });
    }
  }

  {
    const active = goodsSurplus > 0;
    const rate = active ? Number(Math.min(40, Math.max(4, goodsSurplus * 0.35)).toFixed(2)) : 0;
    const pricePerUnit = tradeMode === 'sea' ? 0.32 : tradeMode === 'rail' ? 0.28 : 0.24;
    contracts.push({
      id: `contract_goods_${civ.id}`,
      kind: 'export_goods',
      kindLabel: 'Regional Goods Export',
      active,
      ratePerTick: rate,
      goldDeltaPerTick: active ? Number((rate * pricePerUnit * pGoods * hubBonus).toFixed(2)) : 0,
      connectedBy: tradeMode,
    });
  }

  {
    const active = civ.food < 65 && civ.gold >= 2;
    const rate = Number((2.5 + eraWeight(civ.era) * 0.5).toFixed(2));
    contracts.push({
      id: `contract_food_${civ.id}`,
      kind: 'import_food',
      kindLabel: 'Neighbor Food Import',
      active,
      ratePerTick: active ? rate : 0,
      goldDeltaPerTick: active ? -Number(((1.0 + eraWeight(civ.era) * 0.25) * pFood).toFixed(2)) : 0,
      connectedBy: tradeMode,
    });
  }

  {
    const active = civ.stone < 55 && civ.gold >= 2;
    const rate = Number((1.8 + eraWeight(civ.era) * 0.4).toFixed(2));
    contracts.push({
      id: `contract_stone_${civ.id}`,
      kind: 'import_stone',
      kindLabel: 'Quarry Stone Import',
      active,
      ratePerTick: active ? rate : 0,
      goldDeltaPerTick: active ? -Number(((1.1 + eraWeight(civ.era) * 0.25) * pStone).toFixed(2)) : 0,
      connectedBy: hasRail ? 'rail' : tradeMode,
    });
  }

  // Single source of truth for the Trade Expo tariff boost: export income (positive deltas) only.
  const tariffMult = civ.tariffExportMult ?? 1;
  if (tariffMult === 1) return contracts;
  return contracts.map((nc) =>
    nc.goldDeltaPerTick > 0
      ? { ...nc, goldDeltaPerTick: Number((nc.goldDeltaPerTick * tariffMult).toFixed(2)) }
      : nc
  );
}

export function evaluateMilestoneDilemma(
  ctx: Pick<WorldContext, 'paceYear' | 'tiles'>,
  civ: Pick<Civilization, 'id' | 'era' | 'population' | 'health' | 'gold'>,
  connections: BorderEdgeConnection[],
  resolvedIds: ReadonlySet<string> | readonly string[]
): CivicDilemma | null {
  const resolved = resolvedIds instanceof Set ? resolvedIds : new Set(resolvedIds);
  const civConns = connections.filter((c) => c.civId === civ.id);

  if (!resolved.has('worlds_fair') && civ.era >= 2 && civ.population >= 45) {
    return {
      id: 'worlds_fair',
      kind: 'worlds_fair',
      title: "World's Fair Invitation",
      description: `In Year ${ctx.paceYear}, delegations from neighboring realms seek to showcase wonders in your metropolis.`,
      choices: [
        {
          id: 'host_grand_pavilion',
          label: 'Host Grand Pavilion',
          goldCost: 35,
          summary: 'Spend 35 Gold for +45 Knowledge, +25 Faith & visitor boom.',
        },
        {
          id: 'trade_expo',
          label: 'Commercial Trade Expo',
          summary: 'Gain +60 Gold & boost neighbor export tariffs.',
        },
        {
          id: 'civic_scholarship',
          label: 'Public Science Grants',
          summary: 'Gain +30 Knowledge & +8 Education across districts.',
        },
      ],
    };
  }

  if (!resolved.has('grand_festival') && civ.population >= 28 && civ.health >= 65) {
    return {
      id: 'grand_festival',
      kind: 'grand_festival',
      title: 'Grand Civic Festival',
      description: 'Thriving neighborhoods petition the Mayor and Pantheon to declare a realm-wide jubilee.',
      choices: [
        {
          id: 'lavish_parade',
          label: 'Sponsor Lavish Parade',
          goldCost: 20,
          summary: 'Spend 20 Gold for +30 Faith, +8 Health & spark a Street Festival.',
        },
        {
          id: 'guild_bazaar',
          label: 'Open Guild Bazaar',
          summary: 'Gain +35 Gold & +18 Food from visiting merchants.',
        },
      ],
    };
  }

  let hasCompletedPort = false;
  for (const row of ctx.tiles) {
    if (!row) continue;
    for (const t of row) {
      if (!t) continue;
      if (
        t.ownerCivId === civ.id &&
        t.buildProgress >= 100 &&
        (t.structure === 'cargo_seaport' || t.structure === 'dock' || t.structure === 'cruise_terminal')
      ) {
        hasCompletedPort = true;
        break;
      }
    }
    if (hasCompletedPort) break;
  }

  if (
    !resolved.has('merchant_armada') &&
    civ.era >= 2 &&
    (civConns.some((c) => c.kind === 'sea') || hasCompletedPort)
  ) {
    return {
      id: 'merchant_armada',
      kind: 'merchant_armada',
      title: 'Merchant Armada Charter',
      description: 'Foreign shipping syndicates propose an ocean trade charter along your sea lanes and harbors.',
      choices: [
        {
          id: 'charter_fleet',
          label: 'Charter Merchant Fleet',
          goldCost: 25,
          summary: 'Spend 25 Gold to gain +40 Stone/Wood cargo & spur Seaport exports.',
        },
        {
          id: 'free_port_tariff',
          label: 'Declare Free Port',
          summary: 'Gain +45 Gold & +15 Knowledge from foreign captains.',
        },
      ],
    };
  }

  return null;
}

export function isNonHostileRelation(rel: RelationState | undefined): boolean {
  return rel !== 'war';
}

export interface CivLaborInput {
  civ: Pick<Civilization, 'id' | 'population' | 'taxRate' | 'relations' | 'diplomacyStandings'>;
  workforce: number;
  jobsAvailable: number;
}

function buildComponentMap(
  grid: Tile[][],
  passable: (t: Tile) => boolean
): Int32Array {
  const h = grid.length;
  const w = grid[0]?.length ?? 0;
  const comp = new Int32Array(w * h).fill(0);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let nextComp = 1;
  const queue: number[] = [];

  for (let y = 0; y < h; y++) {
    const row = grid[y];
    if (!row) continue;
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const t = row[x];
      if (comp[idx] !== 0 || !t || !passable(t)) continue;
      const cid = nextComp++;
      comp[idx] = cid;
      queue.length = 0;
      queue.push(idx);
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = Math.floor(cur / w);
        for (const [dx, dy] of dirs) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          const nt = grid[ny]?.[nx];
          if (comp[nIdx] !== 0 || !nt || !passable(nt)) continue;
          comp[nIdx] = cid;
          queue.push(nIdx);
        }
      }
    }
  }
  return comp;
}

export function evaluateCrossCivLabor(
  ctx: Pick<WorldContext, 'tiles'>,
  civInputs: CivLaborInput[]
): Record<number, CrossCivLaborSummary> {
  const sanitizeCount = (v: number): number =>
    Math.max(0, Math.floor(Number.isFinite(v) ? v : 0));

  const summaries: Record<number, CrossCivLaborSummary> = {};
  const sanitizedInputs = civInputs.map((item) => ({
    civ: item.civ,
    workforce: sanitizeCount(item.workforce),
    jobsAvailable: sanitizeCount(item.jobsAvailable),
  }));

  for (const item of sanitizedInputs) {
    summaries[item.civ.id] = {
      residentsWorkingAbroad: 0,
      foreignWorkersIn: 0,
      roadCommuters: 0,
      railCommuters: 0,
      ferryCommuters: 0,
      netWageTaxGold: 0,
      sharedLaborPool: item.workforce,
    };
  }

  const grid = ctx.tiles;
  const h = grid.length;
  const w = grid[0]?.length ?? 0;
  if (h === 0 || w === 0 || sanitizedInputs.length < 2) return summaries;

  const roadComp = buildComponentMap(grid, (t) => isRoadPassable(t));
  const railComp = buildComponentMap(grid, (t) => isRailPassable(t));
  const waterComp = buildComponentMap(grid, (t) => isNavigableWater(t));

  const civRoadComps = new Map<number, Set<number>>();
  const civRailComps = new Map<number, Set<number>>();
  const civFerryWaterComps = new Map<number, Set<number>>();

  const addToSet = (map: Map<number, Set<number>>, civId: number, val: number) => {
    if (val <= 0) return;
    let s = map.get(civId);
    if (!s) {
      s = new Set<number>();
      map.set(civId, s);
    }
    s.add(val);
  };

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let y = 0; y < h; y++) {
    const row = grid[y];
    if (!row) continue;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (!t || t.ownerCivId === null) continue;
      const cid = t.ownerCivId;
      const idx = y * w + x;

      if (roadComp[idx] > 0) addToSet(civRoadComps, cid, roadComp[idx]);
      if (railComp[idx] > 0) addToSet(civRailComps, cid, railComp[idx]);
      if (isPortStructure(t)) {
        if (waterComp[idx] > 0) addToSet(civFerryWaterComps, cid, waterComp[idx]);
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
            const wId = waterComp[ny * w + nx];
            if (wId > 0) addToSet(civFerryWaterComps, cid, wId);
          }
        }
      }
      // Also detect road/rail adjacency from owned structures near shared border roads
      if (t.structure !== 'none' && t.buildProgress >= 100) {
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
            const nIdx = ny * w + nx;
            if (roadComp[nIdx] > 0) addToSet(civRoadComps, cid, roadComp[nIdx]);
            if (railComp[nIdx] > 0) addToSet(civRailComps, cid, railComp[nIdx]);
          }
        }
      }
    }
  }

  const sharesElement = (a?: Set<number>, b?: Set<number>): boolean => {
    if (!a || !b) return false;
    for (const v of a) {
      if (b.has(v)) return true;
    }
    return false;
  };

  // Track remaining surplus workers and open jobs per civ so commuters aren't double-counted
  const surplusByCiv = new Map<number, number>();
  const openByCiv = new Map<number, number>();
  for (const item of sanitizedInputs) {
    surplusByCiv.set(item.civ.id, Math.max(0, item.workforce - item.jobsAvailable));
    openByCiv.set(item.civ.id, Math.max(0, item.jobsAvailable - item.workforce));
  }

  const distributeModes = (
    total: number,
    roadOk: boolean,
    railOk: boolean,
    ferryOk: boolean
  ): { road: number; rail: number; ferry: number } => {
    if (total <= 0) return { road: 0, rail: 0, ferry: 0 };
    const wRoad = roadOk ? 2 : 0;
    const wRail = railOk ? 3 : 0;
    const wFerry = ferryOk ? 2 : 0;
    const wSum = wRoad + wRail + wFerry;
    if (wSum === 0) return { road: 0, rail: 0, ferry: 0 };

    let rail = railOk ? Math.floor((total * wRail) / wSum) : 0;
    let ferry = ferryOk ? Math.floor((total * wFerry) / wSum) : 0;
    let road = roadOk ? Math.floor((total * wRoad) / wSum) : 0;
    let rem = total - (rail + ferry + road);

    while (rem > 0) {
      if (railOk && rem > 0) {
        rail++;
        rem--;
      }
      if (ferryOk && rem > 0) {
        ferry++;
        rem--;
      }
      if (roadOk && rem > 0) {
        road++;
        rem--;
      }
    }
    return { road, rail, ferry };
  };

  for (let i = 0; i < sanitizedInputs.length; i++) {
    for (let j = i + 1; j < sanitizedInputs.length; j++) {
      const a = sanitizedInputs[i];
      const b = sanitizedInputs[j];
      const relAB = a.civ.relations[b.civ.id];
      const relBA = b.civ.relations[a.civ.id];
      if (!isNonHostileRelation(relAB) || !isNonHostileRelation(relBA)) {
        continue;
      }

      const roadOk = sharesElement(civRoadComps.get(a.civ.id), civRoadComps.get(b.civ.id));
      const railOk = sharesElement(civRailComps.get(a.civ.id), civRailComps.get(b.civ.id));
      const ferryOk = sharesElement(
        civFerryWaterComps.get(a.civ.id),
        civFerryWaterComps.get(b.civ.id)
      );
      if (!roadOk && !railOk && !ferryOk) continue;

      const applyFlow = (sender: CivLaborInput, host: CivLaborInput) => {
        const availSurplus = surplusByCiv.get(sender.civ.id) ?? 0;
        const availOpen = openByCiv.get(host.civ.id) ?? 0;
        const flow = Math.min(availSurplus, availOpen);
        if (flow <= 0) return;

        surplusByCiv.set(sender.civ.id, availSurplus - flow);
        openByCiv.set(host.civ.id, availOpen - flow);

        const modes = distributeModes(flow, roadOk, railOk, ferryOk);
        const sSum = summaries[sender.civ.id];
        const hSum = summaries[host.civ.id];

        const st =
          sender.civ.diplomacyStandings?.[host.civ.id] ??
          host.civ.diplomacyStandings?.[sender.civ.id];
        const diploWageMult =
          (st?.embargoActive ? 0.6 : 1.0) * (st?.sisterCityCompact ? 1.25 : 1.0);

        sSum.residentsWorkingAbroad += flow;
        sSum.roadCommuters += modes.road;
        sSum.railCommuters += modes.rail;
        sSum.ferryCommuters += modes.ferry;
        sSum.netWageTaxGold = Number(
          (sSum.netWageTaxGold + flow * 0.12 * (0.5 + sender.civ.taxRate / 100) * diploWageMult).toFixed(2)
        );

        hSum.foreignWorkersIn += flow;
        hSum.roadCommuters += modes.road;
        hSum.railCommuters += modes.rail;
        hSum.ferryCommuters += modes.ferry;
        hSum.netWageTaxGold = Number(
          (hSum.netWageTaxGold + flow * 0.18 * (0.5 + host.civ.taxRate / 100) * diploWageMult).toFixed(2)
        );
        hSum.sharedLaborPool += flow;
      };

      applyFlow(a, b);
      applyFlow(b, a);
    }
  }

  return summaries;
}
