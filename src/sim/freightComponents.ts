/**
 * Which buildings freight can travel between, answered from connected groups instead of a path search per pair.
 *
 * Two buildings are joined when a truck, train or barge can get from one to the other, changing between them on the
 * way, or when they stand side by side. The groups are filled in over the same steps the delivery search takes
 * (`FreightNetwork.collectSteps` in `freightNetwork.ts`), so the commodity links and the stockout report agree.
 *
 * Direction is ignored: a one-way street still joins its two ends, and so does a jammed street beside a barge landing.
 * Whether goods can make the trip that way round, and at what cost, stays with the delivery search.
 */
import type { Civilization, Tile } from '../types.ts';
import { F_DRIVE, F_OWNER_OK, F_RAMP, FreightNetwork, LAYER_COUNT, areBuildingsDirectlyAdjacent } from './freightNetwork.ts';

export interface FreightComponents {
  /** The freight groups a building can load onto: none when no road, rail or barge landing serves it. */
  groupsOf(t: Tile): readonly number[];
  connected(a: Tile, b: Tile): boolean;
  /** The group trucks on street tile `t` belong to, or null when this city's trucks cannot drive there. */
  roadGroup(t: Tile): number | null;
}

// One set of arrays for every civ. The groups that last filled them own them; older ones start over if asked again.
let network: FreightNetwork | null = null;
let labels = new Int32Array(0); // per node: its group, or a value at or below the owner's `floor` when not filled in
let queue = new Int32Array(0);
let lastGroup = 0;
let owner: LazyFreightComponents | null = null;

class LazyFreightComponents implements FreightComponents {
  private readonly tiles: Tile[][];
  private readonly civId: number;
  private readonly ownedTiles: readonly Tile[] | undefined;
  private readonly unownedRail: readonly Tile[] | undefined;
  private readonly cache = new Map<Tile, readonly number[]>();
  /** Groups at or below this number belong to an earlier owner of the arrays. */
  private floor = 0;

  constructor(
    tiles: Tile[][],
    civId: number,
    ownedTiles: readonly Tile[] | undefined,
    unownedRail: readonly Tile[] | undefined
  ) {
    this.tiles = tiles;
    this.civId = civId;
    this.ownedTiles = ownedTiles;
    this.unownedRail = unownedRail;
  }

  groupsOf(t: Tile): readonly number[] {
    const b = this.primary(t);
    const net = this.acquire();
    const known = this.cache.get(b);
    if (known) return known;

    const groups: number[] = [];
    const add = (node: number): void => {
      const g = this.groupAt(net, node);
      if (!groups.includes(g)) groups.push(g);
    };
    const { totalTiles, activeRail, scratchRoads, scratchRail, scratchWater } = net;
    net.collectBuildingRoadAccessIndices(b, scratchRoads);
    net.collectBuildingLayerAnchors(b, scratchRail, scratchWater);
    for (const idx of scratchRoads) {
      add(idx);
      if ((net.flags[idx] & F_RAMP) !== 0) add(totalTiles * 3 + idx);
    }
    for (const idx of scratchRail) {
      if ((activeRail[idx] & 1) !== 0) add(totalTiles + idx);
      if ((activeRail[idx] & 2) !== 0) add(totalTiles * 4 + idx);
    }
    if (net.enableMaritimeBargeLayer) {
      for (const idx of scratchWater) add(totalTiles * 2 + idx);
    }
    this.cache.set(b, groups);
    return groups;
  }

  connected(a: Tile, b: Tile): boolean {
    const pa = this.primary(a);
    const pb = this.primary(b);
    if (pa === pb) return true;
    const ga = this.groupsOf(pa);
    if (ga.length > 0) {
      const gb = this.groupsOf(pb);
      for (let i = 0; i < ga.length; i++) if (gb.includes(ga[i])) return true;
    }
    return areBuildingsDirectlyAdjacent(pa, pb);
  }

  roadGroup(t: Tile): number | null {
    const net = this.acquire();
    const idx = t.y * (this.tiles[0]?.length ?? 0) + t.x;
    const flags = net.fl(idx, t);
    return (flags & F_OWNER_OK) !== 0 && (flags & F_DRIVE) !== 0 ? this.groupAt(net, idx) : null;
  }

  private primary(t: Tile): Tile {
    const o = t.multiTileOrigin;
    return o ? (this.tiles[o.y]?.[o.x] ?? t) : t;
  }

  /** Reads the map on the first question, so a city with nothing to match pays nothing. */
  private acquire(): FreightNetwork {
    if (network && owner === this) return network;
    const totalTiles = this.tiles.length * (this.tiles[0]?.length ?? 0);
    if (!network || network.flags.length < totalTiles) {
      network = FreightNetwork.create(totalTiles);
      labels = new Int32Array(totalTiles * LAYER_COUNT);
      queue = new Int32Array(totalTiles * LAYER_COUNT);
      lastGroup = 0;
    }
    if (lastGroup > 0x7f000000) {
      labels.fill(0);
      lastGroup = 0;
    }
    owner = this;
    this.floor = lastGroup;
    this.cache.clear();
    const hints = this.ownedTiles ? { civOwnedTiles: this.ownedTiles, unownedRailTiles: this.unownedRail } : undefined;
    network.prepare(this.tiles, this.civId, hints, false);
    return network;
  }

  /** The group of `node`, filling in everything joined to it the first time. */
  private groupAt(net: FreightNetwork, node: number): number {
    if (labels[node] > this.floor) return labels[node];
    const group = ++lastGroup;
    const { floor } = this;
    const { stepNodes } = net;
    labels[node] = group;
    queue[0] = node;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      net.collectSteps(queue[head], true);
      for (let i = 0; i < net.stepCount; i++) {
        const next = stepNodes[i];
        if (labels[next] > floor) continue;
        labels[next] = group;
        queue[tail++] = next;
      }
    }
    return group;
  }
}

/**
 * The freight groups of `civ`'s city as the map stands now. Read the answers before the map changes: they are not
 * saved, and every city evaluation builds new ones. `ownedTiles` and `unownedRail` (finished rail nobody owns) spare a
 * scan of the whole map.
 */
export function buildFreightComponents(
  tiles: Tile[][],
  civ: Pick<Civilization, 'id'>,
  ownedTiles?: readonly Tile[],
  unownedRail?: readonly Tile[]
): FreightComponents {
  return new LazyFreightComponents(tiles, civ.id, ownedTiles, unownedRail);
}
