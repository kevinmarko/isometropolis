/**
 * S3: goods only travel where freight can go. Commodity links used to be drawn in a straight line, so a farm stocked a
 * food plant across a channel with no bridge while the freight report, on the same panel, called that plant cut off.
 */
import { describe, expect, it } from 'vitest';
import type { CardinalDir8, Civilization, StructureType, Tile } from '../types.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { buildFreightComponents } from '../sim/freightComponents.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { copyTileInto } from '../sim/tileStore.ts';
import { renderSupplyChain } from '../ui/supplyChainView.ts';

const CIV = { id: 1, era: 3, population: 400 } as unknown as Civilization;

/** A small bare map, all grass and all owned by the test civ. */
function land(w: number, h: number): Tile[][] {
  return Array.from({ length: h }, (_, y) =>
    Array.from(
      { length: w },
      (_, x) =>
        ({
          x,
          y,
          elevation: 1,
          terrain: 'grass',
          structure: 'none',
          zone: 'none',
          level: 1,
          buildProgress: 100,
          ownerCivId: CIV.id,
          resourceNode: 'none',
          districtId: null,
          multiTileOrigin: null,
          multiTileSize: null,
        }) as unknown as Tile
    )
  );
}

function put(m: Tile[][], x: number, y: number, st: StructureType): Tile {
  m[y][x].structure = st;
  return m[y][x];
}

function row(m: Tile[][], y: number, x0: number, x1: number, st: StructureType): void {
  for (let x = x0; x <= x1; x++) put(m, x, y, st);
}

function sea(m: Tile[][], x0: number, x1: number): void {
  for (const r of m) {
    for (let x = x0; x <= x1; x++) {
      r[x].terrain = 'water';
      r[x].elevation = 0;
      r[x].ownerCivId = null;
    }
  }
}

const evaluate = (m: Tile[][]) => evaluateBusinessEcosystem(m, CIV);
const linked = (m: Tile[][], t: Tile): boolean => evaluate(m).tileBonuses.get(t)!.note.startsWith('B2B Linked');

/** A lumber camp west of a 5-tile channel, a furniture mill east of it, and a street on each bank. */
function channel() {
  const m = land(24, 9);
  sea(m, 9, 13);
  const camp = put(m, 5, 3, 'lumber_camp');
  const mill = put(m, 17, 3, 'furniture_mill');
  row(m, 4, 4, 8, 'road');
  row(m, 4, 14, 18, 'road');
  return { m, camp, mill };
}

describe('commodity links follow the freight network', () => {
  it('no link across water without a bridge; a link once the bridge is built', () => {
    const { m, mill } = channel();
    const cut = evaluate(m);
    expect(cut.tileBonuses.get(mill)!.outputMult).toBe(1);
    expect(cut.tileBonuses.get(mill)!.note).toMatch(/no road, rail or canal joins it .* build a bridge/);
    expect(cut.report.notConnectedCount).toBe(1);
    expect(cut.report.outOfReachCount).toBe(0);
    // the freight half of the panel says the same
    expect(evaluateSpatialSupplyChain({ tiles: m, districts: [] }, CIV).rawToFactoryReachPct).toBe(0);

    row(m, 4, 9, 13, 'bridge');
    expect(linked(m, mill)).toBe(true);
    expect(evaluate(m).report.notConnectedCount).toBe(0);
    expect(evaluateSpatialSupplyChain({ tiles: m, districts: [] }, CIV).rawToFactoryReachPct).toBe(100);
  });

  it('a railway alone links', () => {
    const { m, mill } = channel();
    for (const r of m) for (const t of r) if (t.structure === 'road') t.structure = 'none';
    row(m, 4, 5, 8, 'rail_track');
    row(m, 4, 14, 17, 'rail_track');
    expect(linked(m, mill)).toBe(false);
    row(m, 4, 9, 13, 'rail_bridge');
    expect(linked(m, mill)).toBe(true);
  });

  it('two ports link the banks, and a blockade cuts them again', () => {
    const { m, mill } = channel();
    put(m, 8, 5, 'dock');
    expect(linked(m, mill)).toBe(false);
    const east = put(m, 14, 5, 'dock');
    expect(linked(m, mill)).toBe(true);
    east.blockaded = true;
    expect(linked(m, mill)).toBe(false);
  });

  it('buildings side by side link with no road', () => {
    const m = land(12, 6);
    put(m, 4, 3, 'lumber_camp');
    const mill = put(m, 5, 3, 'furniture_mill');
    expect(linked(m, mill)).toBe(true);
  });

  it('a hub relays only when it is joined to both sides', () => {
    const m = land(60, 9);
    const mill = put(m, 45, 3, 'furniture_mill');
    put(m, 5, 3, 'lumber_camp'); // 40 tiles away, too far to deliver direct
    row(m, 4, 5, 24, 'road');
    put(m, 25, 3, 'freight_depot');
    row(m, 4, 40, 46, 'road');
    const half = evaluate(m).report;
    expect(half.hubRelayedCount).toBe(0);
    expect(half.notConnectedCount).toBe(1);

    row(m, 4, 25, 39, 'road');
    expect(evaluate(m).report.hubRelayedCount).toBe(1);
    expect(linked(m, mill)).toBe(true);

    m[4][15].structure = 'none'; // now cut on the supplier's side
    expect(evaluate(m).report.hubRelayedCount).toBe(0);
  });

  it('the nearest joined supplier delivers when a nearer one is cut off', () => {
    const { m, mill } = channel();
    row(m, 4, 19, 23, 'road');
    const far = put(m, 23, 3, 'lumber_camp');
    far.level = 1;
    m[3][5].structure = 'none';
    put(m, 13, 3, 'lumber_camp').terrain = 'grass'; // on an islet with no street, nearer than `far`
    expect(linked(m, mill)).toBe(true);
    far.structure = 'none';
    expect(linked(m, mill)).toBe(false);
  });

  it('a shop that is stocked out because nothing reaches it is counted, and takes nothing from the supplier', () => {
    const { m } = channel();
    const shop = put(m, 15, 3, 'grocer');
    put(m, 6, 3, 'farm');
    shop.stockout = true;
    const r = evaluate(m).report;
    expect(r.notConnectedCount).toBe(2); // the mill's timber and the grocer's grain
    expect(r.shortages!.map((s) => [s.structure, s.reason])).toEqual([
      ['grocer', 'not_connected'], // grain
      ['furniture_mill', 'not_connected'], // timber
    ]);
    const html = renderSupplyChain(evaluateSpatialSupplyChain({ tiles: m, districts: [] }, CIV), r);
    expect(html).toContain('Who is waiting for goods? 2 buildings');
    expect(html).toContain('Not joined up');
  });

  it('groups are read-only and stay right when another city is read in between', () => {
    const { m, camp, mill } = channel();
    camp.stockout = true;
    const a = buildFreightComponents(m, CIV);
    expect(a.connected(camp, mill)).toBe(false);
    const other = channel();
    row(other.m, 4, 9, 13, 'bridge');
    expect(buildFreightComponents(other.m, CIV).connected(other.camp, other.mill)).toBe(true);
    expect(a.connected(camp, mill)).toBe(false);
    expect(a.groupsOf(camp)).toHaveLength(1);
    expect(camp.stockout).toBe(true);
  });

  it('gives the same result after save and load', () => {
    const w = new WorldState('living_pantheon', 2026);
    const civ = w.getChosenCiv();
    for (const r of w.tiles) {
      for (const t of r) {
        t.structure = 'none';
        t.resourceNode = 'none';
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = null;
        t.multiTileOrigin = null;
      }
    }
    const { m } = channel();
    put(m, 6, 3, 'farm');
    put(m, 7, 3, 'food_plant');
    for (const r of m) {
      for (const t of r) {
        const { terrain, elevation, structure } = t;
        Object.assign(w.tiles[60 + t.y][60 + t.x], { terrain, elevation, structure, buildProgress: 100, ownerCivId: civ.id });
      }
    }
    evaluateCitySystems(w);
    expect(civ.businessEcosystem!.notConnectedCount).toBe(1);
    expect(civ.businessEcosystem!.b2bMatchedProcessors).toBe(1);

    const back = WorldState.deserialize(w.serialize());
    evaluateCitySystems(back);
    const now = back.getChosenCiv().businessEcosystem!;
    expect(now.notConnectedCount).toBe(1);
    expect(now.commodityFlows).toEqual(civ.businessEcosystem!.commodityFlows);
    expect(now.buildingNotes).toEqual(civ.businessEcosystem!.buildingNotes);
  });

  it('a closed gap counts at once when a paused-game action reuses the freight report', () => {
    const { m } = channel();
    const w = new WorldState('living_pantheon', 2026);
    const civ = w.getChosenCiv();
    for (const r of m) for (const t of r) copyTileInto(w.tiles[60 + t.y][60 + t.x], { ...t, x: 60 + t.x, y: 60 + t.y, ownerCivId: civ.id });
    evaluateCitySystems(w);
    expect(civ.businessEcosystem!.buildingNotes['77,63']).not.toMatch(/^B2B Linked/);
    for (let x = 69; x <= 73; x++) w.tiles[64][x].structure = 'bridge';
    evaluateCitySystems(w, { reuseBorders: true, reuseSupplyChain: true });
    expect(civ.businessEcosystem!.buildingNotes['77,63']).toMatch(/^B2B Linked/);
  });
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const N = 34;
const DIAG: ReadonlyArray<readonly [number, number, number, number]> = [
  [1, -1, 1, 4],
  [1, 1, 2, 8],
];

/**
 * A seeded layout using every freight layer: broken streets, bridges, rail with stations and crossings, viaducts and
 * ramps, a river, a canal, harbours, elevated highways, jams, and neutral or foreign tiles. With `directional`, also
 * what makes freight pass one way only: one-way streets, one-sided diagonal links, and jams beside barge landings.
 */
function randomLayout(seed: number, directional: boolean): { m: Tile[][]; sites: Tile[]; rng: () => number } {
  const rng = mulberry32(seed);
  const int = (n: number): number => Math.floor(rng() * n);
  const m = land(N, N);
  const river = 10 + int(12);
  if (rng() < 0.8) sea(m, river, river + 2 + int(2));
  const free = (x: number, y: number): boolean => m[y]?.[x]?.structure === 'none' && m[y][x].elevation > 0;

  const streets = 2 + int(5);
  for (let s = 0; s < streets; s++) {
    const across = rng() < 0.6;
    const at = 1 + int(N - 2);
    const bridged = rng() < 0.3;
    const type: StructureType = rng() < 0.15 ? 'pedestrian_street' : 'road';
    for (let i = int(8); i < N - int(8); i++) {
      const [x, y] = across ? [i, at] : [at, i];
      if (rng() < 0.04) continue;
      if (free(x, y)) put(m, x, y, type);
      else if (bridged && m[y][x].elevation === 0) put(m, x, y, 'bridge');
    }
  }
  if (rng() < 0.6) {
    const y = 2 + int(N - 4);
    const x0 = int(10);
    const x1 = N - 1 - int(10);
    const deck = rng() < 0.35 ? x0 + 4 + int(6) : N;
    const bridged = rng() < 0.7;
    for (let x = x0; x <= x1; x++) {
      const t = m[y][x];
      if (rng() < 0.02) continue;
      if (t.elevation === 0) {
        if (bridged) put(m, x, y, 'rail_bridge');
      } else if (t.structure === 'road') t.hasRailCrossing = true;
      else if (x < deck) put(m, x, y, 'rail_track');
      else if (x === deck && rng() < 0.7) {
        t.elevatedDeck = { kind: 'el_rail', isRamp: true, rampConnectDir: 6 } as Tile['elevatedDeck'];
      } else t.elevatedDeck = { kind: 'el_rail' } as Tile['elevatedDeck'];
    }
    for (const x of [x0, x1, x0 + int(x1 - x0)]) {
      if (rng() < 0.5 && m[y][x].elevation > 0) {
        m[y][x].elevatedDeck = undefined;
        put(m, x, y, rng() < 0.7 ? 'train_station' : 'transit_portal');
      }
    }
  }
  if (rng() < 0.6) {
    const y = 2 + int(N - 4);
    const x0 = int(8);
    const x1 = N - 1 - int(8);
    for (let x = x0; x <= x1; x++) {
      const t = m[y][x];
      t.elevatedDeck = { kind: 'highway' } as Tile['elevatedDeck'];
      if (directional && rng() < 0.1) (t.elevatedDeck as { roadDir?: number }).roadDir = rng() < 0.5 ? 2 : 6;
    }
    for (const x of [x0, x1]) {
      if (m[y][x].elevation === 0 || rng() < 0.15) continue;
      m[y][x].elevatedDeck = undefined;
      put(m, x, y, rng() < 0.7 ? 'highway_ramp' : 'highway_interchange');
      const reach = 2 + int(8); // the street its ramp comes down to
      for (let k = -reach; k <= reach; k++) if (free(x, y + k)) put(m, x, y + k, 'road');
    }
  }
  if (rng() < 0.5) {
    const y = 2 + int(N - 4);
    for (let x = river - 1; x > river - 2 - int(9) && x > 0; x--) {
      if (m[y][x].structure === 'none' || m[y][x].structure === 'road') put(m, x, y, 'canal').elevation = 0;
    }
  }
  for (let y = 1; y < N - 1; y++) {
    for (const x of [river - 1, river + 4]) if (free(x, y) && rng() < 0.12) put(m, x, y, 'poseidon_harbor');
  }
  for (const r of m) {
    for (const t of r) {
      const p = rng();
      if (p < 0.02) t.ownerCivId = null;
      else if (p < 0.03) t.ownerCivId = 2;
      else if (p < 0.035 && t.structure !== 'none') t.buildProgress = 50;
      if (t.structure === 'road' && directional && rng() < 0.1) {
        t.roadStyle = 'one_way';
        t.roadDir = int(8) as CardinalDir8;
      }
      if (t.structure === 'none' || rng() > 0.15) continue;
      if (directional) t.diagEdges = int(16);
      else {
        for (const [dx, dy, bit, back] of DIAG) {
          const o = m[t.y + dy]?.[t.x + dx];
          if (!o || rng() < 0.5) continue;
          t.diagEdges = (t.diagEdges ?? 0) | bit;
          o.diagEdges = (o.diagEdges ?? 0) | back;
        }
      }
    }
  }
  const touchesWater = (t: Tile): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const s = m[t.y + dy]?.[t.x + dx];
        if (s && (s.elevation === 0 || s.structure === 'poseidon_harbor')) return true;
      }
    }
    return false;
  };
  for (const r of m) {
    for (const t of r) if (t.structure === 'road' && rng() < 0.1 && (directional || !touchesWater(t))) t.trafficLoad = 95;
  }
  const sites: Tile[] = [];
  for (let k = 0; k < 400 && sites.length < 7; k++) {
    const t = m[1 + int(N - 3)][1 + int(N - 3)];
    if (free(t.x, t.y) && t.ownerCivId === CIV.id && !t.elevatedDeck && !sites.includes(t)) sites.push(t);
  }
  return { m, sites, rng };
}

/** Whether the delivery search gets goods from `from` to `to`, jammed or not, when they are the only two businesses. */
function searchReaches(m: Tile[][], from: Tile, to: Tile): boolean {
  from.structure = 'farm';
  to.structure = 'market';
  const { problems, stockoutBuildingCount } = evaluateSpatialSupplyChain({ tiles: m, districts: [] }, CIV);
  from.structure = 'none';
  to.structure = 'none';
  return stockoutBuildingCount === 0 || problems![0].cause === 'jammed_road';
}

function groupsJoin(m: Tile[][], a: Tile, b: Tile): boolean {
  a.structure = 'farm';
  b.structure = 'market';
  const joined = buildFreightComponents(m, CIV).connected(a, b);
  a.structure = 'none';
  b.structure = 'none';
  return joined;
}

describe('the groups agree with the freight search', () => {
  it('on 80 seeded layouts where every step can be made both ways: exactly', () => {
    const wrong: string[] = [];
    const seen = { joined: 0, apart: 0, rail: 0, water: 0, highway: 0 };
    for (let seed = 1; seed <= 80; seed++) {
      const { m, sites } = randomLayout(seed, false);
      for (let i = 0; i < sites.length; i++) {
        for (let j = i + 1; j < sites.length; j++) {
          const [a, b] = [sites[i], sites[j]];
          const joined = groupsJoin(m, a, b);
          if (joined) seen.joined++;
          else seen.apart++;
          if (searchReaches(m, a, b) !== joined || searchReaches(m, b, a) !== joined) {
            wrong.push(`seed ${seed}: (${a.x},${a.y}) and (${b.x},${b.y}), groups say ${joined}`);
          }
        }
      }
      // Count the pairs that only one layer joins, to prove each layer is really exercised
      const without = (strip: (t: Tile) => void): number => {
        const copy = m.map((r) => r.map((t) => ({ ...t })));
        for (const r of copy) r.forEach(strip);
        let lost = 0;
        for (const a of sites) for (const b of sites) if (a.x < b.x && groupsJoin(m, a, b) && !groupsJoin(copy, copy[a.y][a.x], copy[b.y][b.x])) lost++;
        return lost;
      };
      seen.rail += without((t) => {
        t.hasRailCrossing = false;
        if (/rail|station|portal/.test(t.structure)) t.structure = 'none';
        if (t.elevatedDeck?.kind === 'el_rail') t.elevatedDeck = undefined;
      });
      seen.water += without((t) => {
        if (t.elevation === 0 && t.structure !== 'bridge') t.terrain = 'lava';
      });
      seen.highway += without((t) => {
        if (t.elevatedDeck?.kind === 'highway') t.elevatedDeck = undefined;
      });
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    for (const [k, n] of Object.entries(seen)) expect(n, k).toBeGreaterThan(3);
  });

  it('on 60 more with one-way streets and jammed landings: joined wherever the search gets through', () => {
    const wrong: string[] = [];
    let oneWayOnly = 0;
    for (let seed = 1001; seed <= 1060; seed++) {
      const { m, sites } = randomLayout(seed, true);
      for (let i = 0; i < sites.length; i++) {
        for (let j = i + 1; j < sites.length; j++) {
          const [a, b] = [sites[i], sites[j]];
          const there = searchReaches(m, a, b);
          const back = searchReaches(m, b, a);
          if (there !== back) oneWayOnly++;
          if ((there || back) && !groupsJoin(m, a, b)) wrong.push(`seed ${seed}: (${a.x},${a.y}) and (${b.x},${b.y})`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(oneWayOnly).toBeGreaterThan(3);
  });
});
