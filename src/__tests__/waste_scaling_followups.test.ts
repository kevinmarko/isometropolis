import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { placeAiStructure, stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  MAX_UPGRADE_LEVEL,
  STRUCTURE_DEFS,
  getAiDefaultMultiTileDims,
  getStructureServiceRadius,
  lotCapacityMult,
} from '../sim/constants.ts';
import {
  corridorUpgradeCost,
  getStationLoad,
  isUpgradeableWasteFacility,
  roadUpgradeCost,
  serviceCapacityOf,
} from '../sim/serviceCapacity.ts';
import { MAX_TRANSIT_FLEET } from '../sim/transitEconomics.ts';
import {
  INCINERATOR_RECLAIM_EFFICIENCY,
  LANDFILL_CAPACITY_TONS,
  LANDFILL_DECAY_PCT_PER_TICK,
  disposalCapacityPerTick,
  landfillCapacityTons,
  settleWaste,
} from '../sim/utilities/waste.ts';
import type { Coord, StructureType } from '../types.ts';

function arena(era: 1 | 2 | 3 = 3): WorldState {
  const w = new WorldState('archipelago_realms', 91);
  w.infiniteMana = false;
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.autoBuild = false;
  civ.gold = 80_000;
  civ.wood = 80_000;
  civ.stone = 80_000;
  civ.food = 80_000;
  civ.population = 1500;
  for (let y = 18; y < 78; y++) {
    for (let x = 18; x < 78; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.subwayTunnel = false;
      t.landfillFill = undefined;
      t.wasteLoad = 0;
      t.watered = true;
      t.powered = true;
      t.roadConnected = true;
    }
  }
  w.tiles[40][40].structure = 'town_hall';
  w.tiles[40][40].buildProgress = 100;
  w.tiles[40][40].hp = w.tiles[40][40].maxHp = STRUCTURE_DEFS.town_hall.maxHp;
  civ.capital = { x: 40, y: 40 };
  return w;
}

function rect(ox: number, oy: number, w: number, h: number): Coord[] {
  const out: Coord[] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: ox + dx, y: oy + dy });
  return out;
}

function finish(w: WorldState, ...sts: StructureType[]): void {
  for (let y = 18; y < 78; y++) {
    for (let x = 18; x < 78; x++) {
      const t = w.tiles[y][x];
      if (sts.includes(t.structure)) t.buildProgress = 100;
    }
  }
  evaluateCitySystems(w);
}


const tonsToPct = (tons: number, cap = LANDFILL_CAPACITY_TONS): number => (tons / cap) * 100;

/** Compost (280) + recycling centre (350) = 630 t/tick of tier-1 capacity; incinerator adds 1,200. */
function wasteArena(withIncinerator: boolean): WorldState {
  const w = arena(3);
  w.infiniteMana = true;
  expect(w.applyToolToTiles('civ_landfill', rect(25, 25, 3, 3)).appliedCount).toBe(1);
  expect(w.applyToolToTiles('civ_compost', [{ x: 32, y: 25 }]).appliedCount).toBe(1);
  expect(w.applyToolToTiles('civ_sanitation', [{ x: 34, y: 25 }]).appliedCount).toBe(1);
  if (withIncinerator) expect(w.applyToolToTiles('civ_incinerator', rect(36, 25, 2, 2)).appliedCount).toBe(1);
  finish(w, 'landfill', 'compost_yard', 'recycling_center', 'incinerator');
  w.getChosenCiv().wasteGenAcc = 0;
  return w;
}

function settleWith(w: WorldState, collectedTons: number): void {
  const civ = w.getChosenCiv();
  civ.wasteColAcc = collectedTons;
  civ.wasteGenAcc = collectedTons;
  settleWaste(w);
}

describe('waste waterfall with real overflow', () => {
  it('clean tier (compost + recycling) absorbs first; the landfill gets nothing while they keep up', () => {
    const w = wasteArena(false);
    const lf = w.tiles[25][25];
    expect(disposalCapacityPerTick(w.tiles[25][32])).toBe(280);
    expect(disposalCapacityPerTick(w.tiles[25][34])).toBe(350);
    lf.landfillFill = 10;
    settleWith(w, 600); // < 630 t of clean capacity
    expect(lf.landfillFill).toBeCloseTo(10 - LANDFILL_DECAY_PCT_PER_TICK, 6);
    expect(w.getChosenCiv().wasteDisposalRatio).toBe(1);
  });

  it('without an incinerator the landfill takes only what compost + recycling cannot', () => {
    const w = wasteArena(false);
    const lf = w.tiles[25][25];
    lf.landfillFill = 10;
    settleWith(w, 1000); // 630 clean + 370 overflow
    // a dump taking overflow this tick does not also decay (its intake is below the decay rate)
    expect(lf.landfillFill).toBeCloseTo(10 + tonsToPct(370), 6);
  });

  it('incinerator is tier 2: the landfill only receives the remainder past clean + incinerator capacity', () => {
    const w = wasteArena(true);
    const lf = w.tiles[25][25];
    lf.landfillFill = 10;
    // 630 clean + 1,200 incinerated + 500 overflow = 2,330
    settleWith(w, 2330);
    expect(lf.landfillFill).toBeCloseTo(10 + tonsToPct(500), 6);

    // Burn demand that the clean tier + incinerator can handle: landfill gets zero overflow, and the spare incinerator
    // capacity (1,830 - 1,430 = ... here 1,200 - 800 = 400 t) mines stored waste at 65% efficiency.
    const w2 = wasteArena(true);
    const lf2 = w2.tiles[25][25];
    lf2.landfillFill = 10;
    settleWith(w2, 630 + 800);
    const spare = 1200 - 800;
    expect(lf2.landfillFill).toBeCloseTo(
      10 - LANDFILL_DECAY_PCT_PER_TICK - tonsToPct(spare * INCINERATOR_RECLAIM_EFFICIENCY),
      6
    );
  });

  it('actively mines a choked landfill down when a plasma gasifier has spare capacity', () => {
    const w = arena(3);
    w.infiniteMana = true;
    expect(w.applyToolToTiles('civ_landfill', rect(25, 25, 3, 3)).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_plasma_waste', rect(32, 25, 2, 2)).appliedCount).toBe(1);
    finish(w, 'landfill', 'plasma_gasifier');
    const lf = w.tiles[25][25];
    lf.landfillFill = 100;
    settleWith(w, 0);
    // 2,400 t/tick of idle plasma capacity at 100% efficiency removes 2,400 t from the dump
    expect(lf.landfillFill).toBeCloseTo(100 - LANDFILL_DECAY_PCT_PER_TICK - tonsToPct(2400), 4);
  });
});

describe('zero_waste ordinance and AI landfill footprint', () => {
  it('zero_waste generates exactly 0.75x the trash', () => {
    const gen = (zero: boolean): number => {
      const w = arena(1);
      const civ = w.getChosenCiv();
      civ.ordinances.zero_waste = zero;
      for (let i = 0; i < 30; i++) {
        const t = w.tiles[35 + Math.floor(i / 10)][35 + (i % 10)];
        t.structure = 'house';
        t.buildProgress = 100;
        t.hp = t.maxHp = 100;
      }
      stepCivilizationsTick(w);
      return civ.wasteGeneratedPerTick ?? 0;
    };
    const base = gen(false);
    const zero = gen(true);
    expect(base).toBeGreaterThan(60);
    expect(zero / base).toBeCloseTo(0.75, 2);
  });

  it('AI cities still place a 3x3 landfill by default (and it holds 3x3 capacity)', () => {
    const w = arena(1);
    const civ = w.getChosenCiv();
    expect(getAiDefaultMultiTileDims('landfill')).toEqual({ w: 3, h: 3 });
    placeAiStructure(w, civ, w.tiles[30][30], 'landfill');
    const origin = w.tiles[30][30];
    expect(origin.multiTileSize).toEqual({ w: 3, h: 3 });
    expect(w.tiles[32][32].multiTileOrigin).toEqual({ x: 30, y: 30 });
    expect(landfillCapacityTons(origin)).toBe(LANDFILL_CAPACITY_TONS);
  });
});

describe('lot scaling for civic, transit and waste buildings', () => {
  it('service radius grows with lot size for several civic / transit kinds (including airdock)', () => {
    const civ = arena(3).getChosenCiv();
    const kinds: StructureType[] = [
      'hospital',
      'fire_station',
      'police_station',
      'school',
      'train_station',
      'ferry_terminal',
      'freight_depot',
      'parking_garage',
      'airdock',
    ];
    for (const k of kinds) {
      const r1 = getStructureServiceRadius(k, civ, 1, 1, 1);
      const r3 = getStructureServiceRadius(k, civ, 1, 3, 3);
      const r4 = getStructureServiceRadius(k, civ, 1, 4, 4);
      expect(r1, k).not.toBeNull();
      expect(r3!, k).toBeGreaterThan(r1!);
      expect(r4!, k).toBeGreaterThanOrEqual(r3!);
    }
    expect(lotCapacityMult('airdock', 3, 3)).toBeGreaterThan(7);
  });

  it('a larger Sky Harbor lot stamps transit coverage further than a 1x1 one', () => {
    const farTransit = (size: number): number => {
      const w = arena(3);
      const ox = 40;
      const oy = 55;
      expect(w.applyToolToTiles('civ_airdock', rect(ox, oy, size, size)).appliedCount).toBe(1);
      finish(w, 'airdock');
      // a 1x1 stamp (radius 5) stops short of this tile; a 4x4 lot's scaled radius reaches it
      return w.tiles[oy][ox + size - 1 + 6].transitCoverage ?? 0;
    };
    expect(farTransit(1)).toBe(0);
    expect(farTransit(4)).toBeGreaterThan(farTransit(1));
  });

  it('getStationLoad resolves a 2x2 station from any of its cells (multiTileOrigin)', () => {
    const w = arena(3);
    expect(w.applyToolToTiles('civ_police', rect(30, 30, 2, 2)).appliedCount).toBe(1);
    finish(w, 'police_station');
    const origin = getStationLoad(w, 30, 30);
    expect(origin).toBeDefined();
    for (const c of rect(30, 30, 2, 2)) {
      expect(getStationLoad(w, c.x, c.y)).toBe(origin);
    }
    expect(origin!.capacity).toBeCloseTo(serviceCapacityOf(w.tiles[30][30], 1), 1);
    expect(origin!.capacity).toBeGreaterThan(serviceCapacityOf({ structure: 'police_station', level: 1 }, 1) * 3);
  });

  it('drag previews show lot-scaled radius and capacity for civic, transit and waste lots', () => {
    const w = arena(3);
    const civicSmall = w.previewToolDetails('civ_hospital', rect(30, 30, 2, 2)).label;
    const civicBig = w.previewToolDetails('civ_hospital', rect(30, 30, 4, 4)).label;
    expect(civicSmall).toMatch(/ · r\d+ · [\d,]+ residents/);
    const radiusOf = (s: string): number => Number(/ · r(\d+)/.exec(s)![1]);
    expect(radiusOf(civicBig)).toBeGreaterThan(radiusOf(civicSmall));

    const transit = w.previewToolDetails('civ_train_station', rect(30, 30, 3, 3)).label;
    expect(transit).toMatch(/ · r\d+ · ×[\d.]+ capacity/);

    const landfill = w.previewToolDetails('civ_landfill', rect(30, 30, 3, 3)).label;
    expect(landfill).toMatch(/ · r\d+ · 900 t\/tick/);
    const compost = w.previewToolDetails('civ_compost', rect(30, 30, 3, 3)).label;
    expect(compost).toMatch(/ t\/tick/);

    // A single hut-like building with no radius keeps its plain label
    const plain = w.previewToolDetails('civ_hospital', rect(30, 30, 1, 1)).label;
    expect(plain).not.toMatch(/ · r\d+ · .* t\/tick/);
  });

  it('compost yard fertility aura widens and strengthens with the lot', () => {
    const fertilityAt = (size: number | null, dist: number): number => {
      const w = arena(1);
      const civ = w.getChosenCiv();
      for (let y = 18; y < 78; y++) for (let x = 18; x < 78; x++) w.tiles[y][x].fertility = 10;
      if (size !== null) {
        expect(w.applyToolToTiles('civ_compost', rect(50, 30, size, size)).appliedCount).toBe(1);
        for (const c of rect(50, 30, size, size)) w.tiles[c.y][c.x].buildProgress = 100;
      }
      void civ;
      stepCivilizationsTick(w);
      const cx = 50 + Math.round((((size ?? 1) - 1) / 2));
      return w.tiles[30 + Math.round((((size ?? 1) - 1) / 2))][cx + dist].fertility;
    };
    const none = fertilityAt(null, 2);
    const small = fertilityAt(1, 2);
    const big = fertilityAt(4, 2);
    expect(small).toBeGreaterThan(none);
    expect(big - none).toBeGreaterThan(small - none);
    // 4x4 reaches 5 tiles; the 1x1 aura stops at 3
    expect(fertilityAt(4, 5)).toBeGreaterThan(fertilityAt(null, 5));
    expect(fertilityAt(1, 5)).toBe(fertilityAt(null, 5));
  });
});

describe('corridor upgrades with stacked kinds', () => {
  it('preferredKind upgrades only the chosen layer, road upgrades charge gold AND stone', () => {
    const w = arena(3);
    const civ = w.getChosenCiv();
    w.setRoadStyle('street');
    expect(w.applyToolToTiles('civ_road', [{ x: 30, y: 45 }]).appliedCount).toBe(1);
    const t = w.tiles[45][30];
    t.elevatedDeck = { kind: 'el_rail', level: 1 } as typeof t.elevatedDeck;

    const goldBefore = civ.gold;
    const stoneBefore = civ.stone;
    const cost = roadUpgradeCost(1);
    expect(cost.gold).toBeGreaterThan(0);
    expect(cost.stone).toBeGreaterThan(0);
    const road = w.upgradeCorridorCapacity(30, 45, 'road');
    expect(road.ok && road.kind).toBe('road');
    expect(t.level).toBe(2);
    expect(t.elevatedDeck?.level).toBe(1);
    expect(goldBefore - civ.gold).toBe(cost.gold);
    expect(stoneBefore - civ.stone).toBe(cost.stone);

    const el = w.upgradeCorridorCapacity(30, 45, 'el_rail');
    expect(el.ok && el.kind).toBe('el_rail');
    expect(t.elevatedDeck?.level).toBe(2);
    expect(t.level).toBe(2);
    expect(MAX_UPGRADE_LEVEL).toBe(4);
  });

  it('segment-wide rail upgrade floods the connected line, charges per tile, and is all-or-nothing', () => {
    const w = arena(3);
    const civ = w.getChosenCiv();
    const line = rect(30, 50, 8, 1);
    expect(w.applyToolToTiles('civ_rail', line).appliedCount).toBeGreaterThan(0);
    // a detached piece must stay untouched
    expect(w.applyToolToTiles('civ_rail', [{ x: 45, y: 50 }]).appliedCount).toBe(1);
    const goldBefore = civ.gold;
    const res = w.upgradeCorridorSegment(33, 50, 'rail_track');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.tiles).toBe(8);
      expect(res.cost).toBe(8 * corridorUpgradeCost('rail_track', 1));
      expect(goldBefore - civ.gold).toBe(res.cost);
    }
    for (const c of line) expect(w.tiles[c.y][c.x].level).toBe(2);
    expect(w.tiles[50][45].level).toBe(1);

    civ.gold = 1;
    const broke = w.upgradeCorridorSegment(33, 50, 'rail_track');
    expect(broke.ok).toBe(false);
    for (const c of line) expect(w.tiles[c.y][c.x].level).toBe(2);
    expect(civ.gold).toBe(1);
  });
});

describe('waste facility level upgrades', () => {
  it('compost / recycling / plasma are upgradeable, sync every footprint cell and scale throughput', () => {
    expect(isUpgradeableWasteFacility('compost_yard')).toBe(true);
    expect(isUpgradeableWasteFacility('recycling_center')).toBe(true);
    expect(isUpgradeableWasteFacility('plasma_gasifier')).toBe(true);
    expect(isUpgradeableWasteFacility('landfill')).toBe(false);

    const w = arena(3);
    const civ = w.getChosenCiv();
    expect(w.applyToolToTiles('civ_compost', rect(30, 30, 2, 2)).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_plasma_waste', rect(40, 30, 2, 2)).appliedCount).toBe(1);
    finish(w, 'compost_yard', 'plasma_gasifier');
    const baseCompost = disposalCapacityPerTick(w.tiles[30][30]);
    const basePlasma = disposalCapacityPerTick(w.tiles[30][40]);

    const gold0 = civ.gold;
    // upgrade by clicking a secondary cell
    for (const lv of [2, 3, 4]) {
      const r = w.upgradeServiceBuilding(31, 31);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.level).toBe(lv);
    }
    expect(civ.gold).toBeLessThan(gold0);
    for (const c of rect(30, 30, 2, 2)) expect(w.tiles[c.y][c.x].level).toBe(4);
    expect(w.upgradeServiceBuilding(30, 30).ok).toBe(false);
    expect(disposalCapacityPerTick(w.tiles[30][30])).toBe(Math.round(baseCompost * 1.75));

    expect(w.upgradeServiceBuilding(40, 30).ok).toBe(true);
    for (const c of rect(40, 30, 2, 2)) expect(w.tiles[c.y][c.x].level).toBe(2);
    expect(disposalCapacityPerTick(w.tiles[30][40])).toBe(Math.round(basePlasma * 1.25));

    // landfills are not level-upgradeable
    expect(w.applyToolToTiles('civ_landfill', rect(50, 30, 2, 2)).appliedCount).toBe(1);
    finish(w, 'landfill');
    expect(w.upgradeServiceBuilding(50, 30).ok).toBe(false);

    const loaded = WorldState.deserialize(w.serialize());
    for (const c of rect(30, 30, 2, 2)) expect(loaded.tiles[c.y][c.x].level).toBe(4);
  });
});

describe('save / load: Level 4 and transit line fields', () => {
  it('round-trips level-4 buildings and capacityLevel, clamping a corrupt fleetSize / capacityLevel', () => {
    const w = arena(3);
    expect(w.applyToolToTiles('civ_hospital', rect(30, 30, 2, 2)).appliedCount).toBe(1);
    finish(w, 'hospital');
    for (let i = 0; i < 3; i++) expect(w.upgradeServiceBuilding(30, 30).ok).toBe(true);
    expect(w.applyToolToTiles('civ_train_station', rect(34, 30, 2, 2)).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_train_station', rect(34, 40, 2, 2)).appliedCount).toBe(1);
    finish(w, 'train_station');
    const line = w.createTransitLine({ mode: 'rail', from: { x: 34, y: 30 }, to: { x: 34, y: 40 }, fleetSize: 12 })!;
    for (let i = 0; i < 3; i++) expect(w.upgradeTransitLineCapacity(line.id).ok).toBe(true);

    const loaded = WorldState.deserialize(w.serialize());
    for (const c of rect(30, 30, 2, 2)) expect(loaded.tiles[c.y][c.x].level).toBe(4);
    const ll = loaded.transitLines.find((l) => l.id === line.id)!;
    expect(ll.capacityLevel).toBe(4);
    expect(ll.fleetSize).toBe(12);

    const snap = JSON.parse(w.serialize()) as { transitLines: Array<{ id: string; fleetSize?: number; capacityLevel?: number }> };
    const row = snap.transitLines.find((l) => l.id === line.id)!;
    row.fleetSize = 99;
    row.capacityLevel = 9;
    const clamped = WorldState.deserialize(JSON.stringify(snap)).transitLines.find((l) => l.id === line.id)!;
    expect(clamped.fleetSize).toBe(MAX_TRANSIT_FLEET);
    expect(clamped.capacityLevel).toBe(4);
    row.capacityLevel = -3;
    row.fleetSize = 0;
    const low = WorldState.deserialize(JSON.stringify(snap)).transitLines.find((l) => l.id === line.id)!;
    expect(low.capacityLevel).toBe(1);
    expect(low.fleetSize).toBe(1);
  });
});

describe('fleet size above 6 spawns more line-bound units', () => {
  it('spawns up to MAX_TRANSIT_FLEET (12) vehicles for a long rail line', () => {
    const w = arena(3);
    expect(w.applyToolToTiles('civ_train_station', rect(25, 50, 2, 2)).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_train_station', rect(60, 50, 2, 2)).appliedCount).toBe(1);
    const rail: Coord[] = [];
    for (let x = 27; x < 60; x++) rail.push({ x, y: 50 });
    w.applyToolToTiles('civ_rail', rail);
    finish(w, 'train_station', 'rail_track');
    const line = w.createTransitLine({ mode: 'rail', from: { x: 25, y: 50 }, to: { x: 60, y: 50 }, fleetSize: 12 })!;
    expect(line.fleetSize).toBe(12);
    for (let i = 0; i < 6; i++) stepCivilizationsTick(w);
    const bound = w.units.filter((u) => u.lineId === line.id).length;
    expect(bound).toBeGreaterThan(6);
    expect(bound).toBeLessThanOrEqual(MAX_TRANSIT_FLEET);
  });
});
