/**
 * "Who is waiting for goods?": turns the buildings that `businessEcosystem.ts` could not supply into a short list of
 * causes, each with a building to jump to and something the player can do about it. Every suggestion is checked
 * against the city's age, the hub reaches, the deposits placement would accept, the capacity left and the makers that
 * are unfinished or out of action, so that following it works. Only the player's civ gets a list.
 *
 * Whether two buildings are joined is asked of `FreightComponents`, the same answer the matching itself used.
 */
import type {
  Civilization,
  CommodityKind,
  ResourceNode,
  StructureType,
  SupplyShortage,
  Tile,
} from '../types.ts';
import { ERA_DEFS, STRUCTURE_DEFS, isMultiTilePrimary } from './constants.ts';
import { PORT_IMPORT_CHANNEL_META, getPortImportTariffPerTick, type PortImportChannel } from './exportContracts.ts';
import type { FreightComponents } from './freightComponents.ts';
import { canDigDeposit } from './placementRules.ts';
import { isVacant, vacantBuildingNotice } from './vacancy.ts';

/** How far, in tiles, each kind of warehouse takes goods in and passes them on. */
export const HUB_REACH = {
  warehouse: 18,
  freight_depot: 24,
  rail_transfer_yard: 30,
  logistics_hub: 34,
} as const;

/** How many causes the list holds. */
export const MAX_SHORTAGES = 8;

export interface HubNode {
  tile: Tile;
  reach: number;
  remainingCap: number;
}

/** One good a waiting building did not get. */
export interface SupplyMiss {
  kind: CommodityKind;
  /** How far a supplier delivers to it with no warehouse in between. */
  range: number;
  reason: SupplyShortage['reason'];
}

/** A building that receives none of the goods it looks for. */
export interface WaitingBuilding {
  buyer: Tile;
  misses: SupplyMiss[];
}

/** The city as the matching left it. */
export interface SupplyMarket {
  tiles: Tile[][];
  civ: Pick<Civilization, 'id' | 'era' | 'portImports'> &
    Partial<Pick<Civilization, 'gold' | 'coal' | 'coalTradePolicy' | 'oil' | 'oilTradePolicy'>>;
  civTiles: readonly Tile[];
  freight: FreightComponents;
  suppliers: ReadonlyMap<CommodityKind, readonly Tile[]>;
  capacityLeft: ReadonlyMap<Tile, number>;
  hubs: readonly HubNode[];
  /** Working ports, which port imports arrive through. */
  ports: readonly Tile[];
  /** Optional pre-collected bare deposit tiles in row-major order (skips full 65k-tile scan). */
  depositCandidates?: readonly Tile[];
  /** Where each reserved stockpile would enter the city, and whether it is doing so now. */
  stock: Partial<Record<CommodityKind, { tile: Tile | undefined; feeding: boolean }>>;
  /** What a building would supply were it finished, open and clear of any blockade. */
  makes: (t: Tile) => readonly CommodityKind[];
}

/** A building of the city's that would make some goods and does not yet, or no longer, and why. */
interface IdleMaker {
  tile: Tile;
  kinds: readonly CommodityKind[];
  why: 'building' | 'closed' | 'blockaded' | 'dug_out';
}

/** The market, with what the advice has to look up. Both are gathered once, the first time they are asked for. */
interface Search extends SupplyMarket {
  /** Deposits of `node` that placement would take a mine or derrick on, in map order. */
  deposits(node: ResourceNode): readonly Tile[];
  idle(): readonly IdleMaker[];
}

/** What is built on each deposit. */
const DIGGER: Partial<Record<ResourceNode, StructureType>> = {
  coal: 'coal_mine',
  oil: 'oil_derrick',
  stone: 'mine',
  gold_ore: 'mine',
};

/** What stops coming when the ground under one of these is used up. */
const DUG: Partial<Record<StructureType, CommodityKind>> = { coal_mine: 'coal_fuel', oil_derrick: 'crude_oil' };

/** What a blockade shuts. */
const BLOCKADABLE: ReadonlySet<StructureType> = new Set<StructureType>([
  'dock',
  'cargo_seaport',
  'cargo_quay',
  'poseidon_harbor',
  'rail_transfer_yard',
]);

const GOODS: Record<CommodityKind, string> = {
  grain_food: 'grain',
  raw_timber: 'timber',
  raw_stone: 'stone',
  raw_ore: 'ore',
  coal_fuel: 'coal',
  crude_oil: 'crude oil',
  refined_fuel: 'refined fuel',
  fresh_seafood_game: 'fresh fish and game',
  manufactured_goods: 'manufactured goods',
  processed_food: 'bread and canned food',
  brewed_goods: 'beer and spirits',
  furniture_goods: 'furniture',
  apparel_goods: 'clothing',
  tech_goods: 'tech goods',
  steel_alloys: 'steel',
  automobiles: 'cars',
  semiconductors: 'chips',
  planed_timber: 'planed timber',
  paper_pulp: 'paper pulp',
  gourmet_exports: 'gourmet food exports',
  publishing_exports: 'publishing exports',
  industrial_exports: 'industrial exports',
};

interface Maker {
  st: StructureType;
  /** The deposit it has to stand on. */
  node?: ResourceNode;
}

/** What to build to make each good: the first the city's age allows is suggested. */
const MAKERS: Record<CommodityKind, readonly Maker[]> = {
  grain_food: [{ st: 'farm' }],
  raw_timber: [{ st: 'lumber_camp' }],
  raw_stone: [{ st: 'mine', node: 'stone' }],
  raw_ore: [{ st: 'ore_extractor' }, { st: 'mine', node: 'gold_ore' }],
  coal_fuel: [{ st: 'coal_mine', node: 'coal' }],
  crude_oil: [{ st: 'oil_derrick', node: 'oil' }],
  refined_fuel: [{ st: 'refinery' }],
  fresh_seafood_game: [{ st: 'hunting_lodge' }],
  manufactured_goods: [{ st: 'warehouse' }],
  processed_food: [{ st: 'food_plant' }, { st: 'cannery' }],
  brewed_goods: [{ st: 'brewery' }],
  furniture_goods: [{ st: 'furniture_mill' }],
  apparel_goods: [{ st: 'textile_plant' }],
  tech_goods: [{ st: 'electronics_plant' }, { st: 'auto_plant' }],
  steel_alloys: [{ st: 'steel_mill' }],
  automobiles: [{ st: 'auto_plant' }],
  semiconductors: [{ st: 'semiconductor_fab' }],
  planed_timber: [{ st: 'sawmill' }],
  paper_pulp: [{ st: 'paper_mill' }],
  gourmet_exports: [{ st: 'grand_bakery' }],
  publishing_exports: [{ st: 'printing_press_works' }],
  industrial_exports: [{ st: 'mega_gigafactory' }],
};

const DEPOSIT_NAME: Partial<Record<ResourceNode, string>> = {
  coal: 'coal seam',
  oil: 'oil field',
  stone: 'stone deposit',
  gold_ore: 'gold-ore deposit',
};

/** The goods the city can hold in a stockpile, what the panel calls them, and what digs or pumps them. */
const STOCKPILES: Partial<Record<CommodityKind, { res: 'coal' | 'oil'; button: string; makers: string }>> = {
  coal_fuel: { res: 'coal', button: 'Coal', makers: 'Coal Mines' },
  crude_oil: { res: 'oil', button: 'Oil', makers: 'Oil Derricks' },
};

/** Most actionable first: a road is quicker than a new building. */
const REASON_ORDER: readonly SupplyShortage['reason'][] = ['not_connected', 'supplier_full', 'too_far', 'no_supplier'];

const distance = (a: Tile, b: Tile): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const earlier = (a: Tile, b: Tile): boolean => a.y < b.y || (a.y === b.y && a.x < b.x);
const label = (st: StructureType): string => STRUCTURE_DEFS[st].label;
const aLabel = (st: StructureType): string => `${/^[AEIOU]/.test(label(st)) ? 'an' : 'a'} ${label(st)}`;
/** The two buildings whose button carries another name. */
const button = (st: StructureType): string => (st === 'mine' || st === 'lumber_camp' ? ' (the Mill/Mine button)' : '');
const at = (t: Tile): string => `(${t.x},${t.y})`;
const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

function makerFor(m: SupplyMarket, kind: CommodityKind): Maker {
  const options = MAKERS[kind];
  return (
    options.find((o) => STRUCTURE_DEFS[o.st].minEra <= m.civ.era) ??
    options.reduce((a, b) => (STRUCTURE_DEFS[b.st].minEra < STRUCTURE_DEFS[a.st].minEra ? b : a))
  );
}

function buildableDeposits(m: SupplyMarket): Map<ResourceNode, Tile[]> {
  const found = new Map<ResourceNode, Tile[]>();
  const addTile = (t: Tile): void => {
    const node = t.resourceNode;
    if (node === 'none' || t.structure !== 'none') return;
    const st = DIGGER[node];
    if (!st || !canDigDeposit(m.tiles, t, st, m.civ.id)) return;
    const list = found.get(node);
    if (list) list.push(t);
    else found.set(node, [t]);
  };
  if (m.depositCandidates) {
    for (let i = 0; i < m.depositCandidates.length; i++) addTile(m.depositCandidates[i]);
  } else {
    for (const row of m.tiles) {
      for (const t of row) addTile(t);
    }
  }
  return found;
}

function idleMakers(m: SupplyMarket): IdleMaker[] {
  const idle: IdleMaker[] = [];
  for (const tile of m.civTiles) {
    if (tile.structure === 'none' || !isMultiTilePrimary(tile)) continue;
    let why: IdleMaker['why'] | null = null;
    if (tile.buildProgress < 100) why = 'building';
    else if (isVacant(tile)) why = 'closed';
    else if (tile.blockaded && BLOCKADABLE.has(tile.structure)) why = 'blockaded';
    const dug = DUG[tile.structure];
    if (!why && !dug) continue;
    const kinds = m.makes(tile);
    if (why) {
      if (kinds.length > 0) idle.push({ tile, kinds, why });
    } else if (kinds.length === 0) idle.push({ tile, kinds: [dug!], why: 'dug_out' });
  }
  return idle;
}

function search(m: SupplyMarket): Search {
  let deposits: Map<ResourceNode, Tile[]> | undefined;
  let idle: IdleMaker[] | undefined;
  return {
    ...m,
    deposits: (node) => (deposits ??= buildableDeposits(m)).get(node) ?? [],
    idle: () => (idle ??= idleMakers(m)),
  };
}

/** A maker of `kind` going up close enough to deliver to `buyer` once it is finished. */
function risingMaker(m: Search, buyer: Tile, kind: CommodityKind, range: number): Tile | undefined {
  return m
    .idle()
    .find((i) => i.why === 'building' && i.tile !== buyer && i.kinds.includes(kind) && distance(i.tile, buyer) <= range)
    ?.tile;
}

function supplierName(m: SupplyMarket, t: Tile, kind: CommodityKind): string {
  const stock = m.stock[kind];
  if (stock?.feeding && t === stock.tile) return `your ${STOCKPILES[kind]!.res} stockpile at ${at(t)}`;
  return `the ${label(t.structure)} at ${at(t)}`;
}

const hasRoom = (m: SupplyMarket, t: Tile): boolean => (m.capacityLeft.get(t) ?? 0) > 0;

/** The warehouse that covers `gap` tiles when put halfway, if this age has one that does. */
function hubAcross(m: SupplyMarket, gap: number): 'warehouse' | 'logistics_hub' | null {
  for (const st of ['warehouse', 'logistics_hub'] as const) {
    // two reaches end to end, with a tile to spare each side of halfway
    if (gap <= 2 * HUB_REACH[st] - 2 && STRUCTURE_DEFS[st].minEra <= m.civ.era) return st;
  }
  return null;
}

/** The nearest deposit of `node` the city could build on, within anything a warehouse could span. */
function freeDeposit(m: Search, buyer: Tile, node: ResourceNode): Tile | null {
  let limit = 2 * HUB_REACH[STRUCTURE_DEFS.logistics_hub.minEra <= m.civ.era ? 'logistics_hub' : 'warehouse'] - 2;
  let best: Tile | null = null;
  // In map order, so of two equally near the one higher up, then further left, is named
  for (const t of m.deposits(node)) {
    if (t.y - buyer.y > limit) break;
    const d = distance(t, buyer);
    if (d > limit || (best && d === limit)) continue;
    best = t;
    limit = d;
  }
  return best;
}

/**
 * A button on the supply panel that would bring this good to the building without building anything: reserved coal or
 * oil, or a port import. Null when neither would reach it.
 */
function panelSwitch(m: SupplyMarket, buyer: Tile, kind: CommodityKind, range: number): string | null {
  const reaches = (t: Tile): boolean => distance(t, buyer) <= range && m.freight.connected(t, buyer);
  const reachesThroughHub = (t: Tile): boolean =>
    m.hubs.some(
      (hub) =>
        hub.remainingCap > 0 &&
        distance(hub.tile, buyer) <= hub.reach &&
        distance(t, hub.tile) <= hub.reach &&
        m.freight.connected(hub.tile, buyer) &&
        m.freight.connected(t, hub.tile)
    );
  const pile = STOCKPILES[kind];
  if (pile) {
    const policy = m.civ[`${pile.res}TradePolicy`];
    const feed = m.stock[kind]?.tile;
    if (
      policy !== 'reserve' &&
      policy !== 'balanced' &&
      (m.civ[pile.res] ?? 0) >= 1 &&
      !m.suppliers.get(kind)?.length &&
      feed &&
      (m.capacityLeft.get(feed) ?? 1) > 0 &&
      (reaches(feed) || reachesThroughHub(feed))
    ) {
      return `switch ${pile.button} to Reserve below, so your stockpiled ${pile.res} feeds it`;
    }
  }
  const channel = (Object.keys(PORT_IMPORT_CHANNEL_META) as PortImportChannel[]).find(
    (ch) => PORT_IMPORT_CHANNEL_META[ch].commodity === kind
  );
  if (!channel || m.civ.portImports?.[channel] || !m.ports.some(reaches)) return null;
  const tariff = getPortImportTariffPerTick({
    portImports: { ...m.civ.portImports, enabled: true, [channel]: true } as Civilization['portImports'],
  });
  if ((m.civ.gold ?? Infinity) < tariff) return null;
  return `switch on ${PORT_IMPORT_CHANNEL_META[channel].label} below`;
}

/** "Build a Granary Farm within 22 tiles of it…", or what stands in the way of building one. */
function buildMaker(m: Search, buyer: Tile, kind: CommodityKind, range: number, another = false): string {
  const maker = makerFor(m, kind);
  const what = `${another ? `another ${label(maker.st)}` : aLabel(maker.st)}${button(maker.st)}`;
  const age = STRUCTURE_DEFS[maker.st].minEra;
  if (age > m.civ.era) return `Reach ${ERA_DEFS[age].name} to build ${aLabel(maker.st)}, which makes ${GOODS[kind]}.`;
  if (!maker.node) {
    const crude = maker.st === 'refinery' ? ' A refinery also needs crude oil, so get oil to it too.' : '';
    return another
      ? `Build ${what} close to it (within ${range} tiles) and join the two by road. The nearest buyers are served first.${crude}`
      : `Build ${what} within ${range} tiles of it and join the two by road.${crude}`;
  }
  const spot = freeDeposit(m, buyer, maker.node);
  const hub = spot && distance(spot, buyer) > range ? hubAcross(m, distance(spot, buyer)) : null;
  if (!spot || (distance(spot, buyer) > range && !hub)) {
    return `There is no free ${DEPOSIT_NAME[maker.node]} close enough to it: move this building nearer to one (the Resources map layer shows them).`;
  }
  const where = `Build ${what} on the free ${DEPOSIT_NAME[maker.node]} at ${at(spot)}`;
  return hub ? `${where}, join it by road, and put ${aLabel(hub)} about halfway.` : `${where} and join it by road.`;
}

/** Adds the panel's own switch to a building suggestion, in place of "there is no deposit" when that was all. */
function withSwitch(m: Search, buyer: Tile, kind: CommodityKind, range: number, text: string): string {
  const option = panelSwitch(m, buyer, kind, range);
  if (!option) return text;
  const node = makerFor(m, kind).node;
  if (node && text.includes(`There is no free ${DEPOSIT_NAME[node]}`)) {
    return text.replace(
      /There is no free .*$/,
      `There is no free ${DEPOSIT_NAME[node]} close enough to it, but you can ${option}.`
    );
  }
  return `${text} Or ${option}.`;
}

/** A supplier or warehouse near enough, with room, that only a missing road keeps away. */
function joinFix(m: Search, buyer: Tile, kind: CommodityKind, range: number): string {
  let direct: Tile | null = null;
  let relay: { src: Tile; hub: Tile; toHub: boolean; toSrc: boolean; cost: number; gaps: number } | null = null;
  let bookedUp = false;
  for (const src of m.suppliers.get(kind) ?? []) {
    if (src === buyer) continue;
    const gap = distance(src, buyer);
    if (gap <= range && !m.freight.connected(src, buyer)) {
      if (!hasRoom(m, src)) bookedUp = true;
      else if (!direct || gap < distance(direct, buyer) || (gap === distance(direct, buyer) && earlier(src, direct))) {
        direct = src;
      }
    }
    for (const hub of m.hubs) {
      const onward = distance(hub.tile, buyer);
      const inward = distance(src, hub.tile);
      if (onward > hub.reach || inward > hub.reach) continue;
      const toHub = m.freight.connected(hub.tile, buyer);
      const toSrc = m.freight.connected(src, hub.tile);
      if (toHub && toSrc) continue;
      if (!hasRoom(m, src) || hub.remainingCap <= 0) {
        bookedUp = true;
        continue;
      }
      const gaps = Number(!toHub) + Number(!toSrc);
      const cost = onward + inward;
      if (!relay || gaps < relay.gaps || (gaps === relay.gaps && cost < relay.cost)) {
        relay = { src, hub: hub.tile, toHub, toSrc, cost, gaps };
      }
    }
  }
  const stranded = m.freight.groupsOf(buyer).length === 0;
  const bridge = 'drag the road over water to make a bridge';
  if (direct) {
    return stranded
      ? `No road, rail or canal reaches it. Run a road from it to ${supplierName(m, direct, kind)}; ${bridge}.`
      : `No road, rail or canal joins it to ${supplierName(m, direct, kind)}. Build a road between them; ${bridge}.`;
  }
  if (relay) {
    const hub = `the ${label(relay.hub.structure)} at ${at(relay.hub)}`;
    const src = supplierName(m, relay.src, kind);
    if (relay.toHub) {
      return `Build a road from ${hub} to ${src}, so the goods can come through that ${label(relay.hub.structure)}.`;
    }
    if (relay.toSrc) return `Build a road from it to ${hub}, which can pass on goods from ${src}.`;
    return `Build a road linking it, ${hub} and ${src}; the ${label(relay.hub.structure)} passes the goods on.`;
  }
  const build = withSwitch(m, buyer, kind, range, buildMaker(m, buyer, kind, range));
  return bookedUp
    ? `The nearest maker of ${GOODS[kind]} is cut off and already fully booked. ${build}`
    : `No road, rail or canal reaches it. Run a road to it first. ${build}`;
}

function fullFix(m: Search, buyer: Tile, kind: CommodityKind, range: number): string {
  // A maker with room that only a booked-up warehouse could pass on: the warehouse is the limit
  for (const src of m.suppliers.get(kind) ?? []) {
    if (src === buyer || !hasRoom(m, src)) continue;
    for (const hub of m.hubs) {
      if (
        hub.remainingCap > 0 ||
        distance(hub.tile, buyer) > hub.reach ||
        distance(src, hub.tile) > hub.reach ||
        !m.freight.connected(hub.tile, buyer) ||
        !m.freight.connected(src, hub.tile)
      ) {
        continue;
      }
      const gap = distance(src, buyer);
      const second = gap > range ? hubAcross(m, gap) : null;
      const build = withSwitch(m, buyer, kind, range, buildMaker(m, buyer, kind, range));
      const extra = second ? ` Or put another ${label(second)} about halfway to ${supplierName(m, src, kind)}.` : '';
      return `The ${label(hub.tile.structure)} that would pass it ${GOODS[kind]} is fully booked. ${build}${extra}`;
    }
  }
  const build = withSwitch(m, buyer, kind, range, buildMaker(m, buyer, kind, range, true));
  const pile = STOCKPILES[kind];
  if (pile && m.stock[kind]?.feeding) {
    // One mine or derrick replaces the stockpile feed and carries less than it did
    return `Your stockpiled ${pile.res} only stretches to a few buildings. Build at least two ${pile.makers}. ${build}`;
  }
  return `Every maker of ${GOODS[kind]} that can reach it is already fully booked. ${build}`;
}

function farFix(m: Search, buyer: Tile, kind: CommodityKind, range: number): string {
  let nearest: Tile | null = null;
  for (const src of m.suppliers.get(kind) ?? []) {
    if (src === buyer || !hasRoom(m, src) || !m.freight.connected(src, buyer)) continue;
    const gap = distance(src, buyer);
    if (!nearest || gap < distance(nearest, buyer) || (gap === distance(nearest, buyer) && earlier(src, nearest))) {
      nearest = src;
    }
  }
  const build = withSwitch(m, buyer, kind, range, buildMaker(m, buyer, kind, range));
  if (!nearest) return `No maker of ${GOODS[kind]} is near enough. ${build}`;
  const gap = distance(nearest, buyer);
  const head = `The nearest maker of ${GOODS[kind]} that reaches it is ${gap} tiles away, and a direct delivery goes ${range}.`;
  const hub = hubAcross(m, gap);
  if (!hub) return `${head} ${build}`;
  const halfway = `Put ${aLabel(hub)} about halfway to ${supplierName(m, nearest, kind)}`;
  return build.startsWith('There is no free') ? `${head} ${halfway}.` : `${head} ${halfway}, or ${lowerFirst(build)}`;
}

/** What is wrong with a maker the city has that is out of action. */
function outOfAction(maker: IdleMaker, kind: CommodityKind): string {
  const t = maker.tile;
  const name = `${label(t.structure)} at ${at(t)}`;
  if (maker.why === 'dug_out') {
    return `The ${name} has ${kind === 'crude_oil' ? 'pumped its field dry' : 'dug out its seam'}.`;
  }
  if (maker.why === 'blockaded') {
    return `Your ${name} would bring in ${GOODS[kind]}, but it is blockaded: clear the enemy ships or units around it.`;
  }
  const why = vacantBuildingNotice(t)!.replace(/^Closed: /, '');
  return `Your ${name} would make ${GOODS[kind]}, but it is closed: ${why}`;
}

/** Nothing delivers `kind` anywhere: the city may still have a maker, unfinished, out of action or the buyer itself. */
function emptyFix(m: Search, buyer: Tile, kind: CommodityKind, range: number): string {
  const rising = risingMaker(m, buyer, kind, range);
  if (rising) {
    const site = aLabel(rising.structure);
    const head = `${site.charAt(0).toUpperCase()}${site.slice(1)} at ${at(rising)} is still being built.`;
    const joined = m.freight.connected(rising, buyer);
    if (rising.structure === 'refinery') {
      const road = joined ? '' : ' Join it to this building by road as well.';
      return `${head} It also needs crude oil: it makes fuel once it is finished and oil reaches it by road, rail or canal.${road}`;
    }
    return `${head} It will supply this once it is finished.${joined ? '' : ' Join the two by road.'}`;
  }
  const build = withSwitch(m, buyer, kind, range, buildMaker(m, buyer, kind, range));
  let broken: IdleMaker | undefined;
  for (const i of m.idle()) {
    if (i.why === 'building' || i.tile === buyer || !i.kinds.includes(kind)) continue;
    if (!broken || distance(i.tile, buyer) < distance(broken.tile, buyer)) broken = i;
  }
  if (broken) {
    return `${outOfAction(broken, kind)} ${build.startsWith('Build ') ? `Or ${lowerFirst(build)}` : build}`;
  }
  if (kind === 'refined_fuel') {
    const dry = m.civTiles.find((t) => t.structure === 'refinery' && isMultiTilePrimary(t) && t.buildProgress >= 100);
    if (dry) {
      const option = panelSwitch(m, dry, 'crude_oil', range);
      const or = option ? ` You can ${option.replace(/feeds it$/, 'runs the refinery')}.` : '';
      return `Your Oil Refinery at ${at(dry)} has no crude oil. Get oil to it first, and it will make fuel.${or}`;
    }
  }
  if (m.suppliers.get(kind)?.includes(buyer)) {
    return `This ${label(buyer.structure)} is the only maker of ${GOODS[kind]} in your city, and a building cannot supply itself. ${build}`;
  }
  return `Nothing in your city makes ${GOODS[kind]} yet. ${build}`;
}

const FIX: Record<SupplyShortage['reason'], (m: Search, b: Tile, k: CommodityKind, r: number) => string> = {
  not_connected: joinFix,
  supplier_full: fullFix,
  too_far: farFix,
  no_supplier: emptyFix,
};

/** How hard a good is to get: 0 wait, build or switch on, 1 needs a deposit, 2 no deposit near, 3 needs a later age. */
function effort(m: Search, buyer: Tile, miss: SupplyMiss): number {
  if (miss.reason === 'not_connected' || panelSwitch(m, buyer, miss.kind, miss.range)) return 0;
  if (miss.reason === 'no_supplier' && risingMaker(m, buyer, miss.kind, miss.range)) return 0;
  const maker = makerFor(m, miss.kind);
  if (STRUCTURE_DEFS[maker.st].minEra > m.civ.era) return 3;
  if (!maker.node) return 0;
  return freeDeposit(m, buyer, maker.node) ? 1 : 2;
}

/**
 * Groups the waiting buildings by the one thing each should do first (so a shop short of three goods counts once),
 * worst first.
 */
export function listSupplyShortages(
  market: SupplyMarket,
  waiting: readonly WaitingBuilding[]
): { shortages: SupplyShortage[]; waitingBuildingCount: number } {
  const m = search(market);
  const groups = new Map<string, { buyer: Tile; miss: SupplyMiss; count: number }>();
  let waitingBuildingCount = 0;
  for (const { buyer, misses } of waiting) {
    let best: SupplyMiss | undefined;
    let bestRank = Infinity;
    for (const miss of misses) {
      const reason = REASON_ORDER.indexOf(miss.reason) * 4;
      if (reason >= bestRank) continue;
      const rank = reason + effort(m, buyer, miss);
      if (rank < bestRank) {
        best = miss;
        bestRank = rank;
      }
    }
    if (!best) continue;
    waitingBuildingCount++;
    const key = `${best.reason}:${best.kind}`;
    const group = groups.get(key);
    if (!group) groups.set(key, { buyer, miss: best, count: 1 });
    else {
      group.count++;
      if (earlier(buyer, group.buyer)) {
        group.buyer = buyer;
        group.miss = best;
      }
    }
  }
  const shortages = [...groups.values()]
    .sort(
      (a, b) =>
        b.count - a.count ||
        REASON_ORDER.indexOf(a.miss.reason) - REASON_ORDER.indexOf(b.miss.reason) ||
        (a.miss.kind < b.miss.kind ? -1 : 1)
    )
    .slice(0, MAX_SHORTAGES)
    .map(({ buyer, miss, count }) => ({
      x: buyer.x,
      y: buyer.y,
      structure: buyer.structure,
      commodity: miss.kind,
      reason: miss.reason,
      fix: FIX[miss.reason](m, buyer, miss.kind, miss.range),
      count,
    }));
  return { shortages, waitingBuildingCount };
}
