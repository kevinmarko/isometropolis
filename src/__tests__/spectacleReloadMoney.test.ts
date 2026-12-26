/**
 * Money and hosted spectacles (PR 218 review): saving and loading part way through a show must never pay, and the
 * fee on the button must be the fee charged, whatever the time of day.
 */
import { describe, expect, it } from 'vitest';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { spectacleCost, triggerSpectacle, type SpectacleKind } from '../sim/spectacles.ts';
import { evaluateCivTourism } from '../sim/tourism.ts';
import { hostSpectacleFromButton, spectacleRowHtml } from '../ui/eventsView.ts';
import { MAP_SIZE, type CityEvent, type StructureType } from '../types.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';

function set(world: WorldState, x: number, y: number, st: StructureType): void {
  const { maxHp } = STRUCTURE_DEFS[st];
  const t = world.tiles[y][x];
  Object.assign(t, { ownerCivId: world.chosenCivId, structure: st, structureEra: 3, level: 1, maxHp, hp: maxHp });
  Object.assign(t, { buildProgress: 100, powered: true, watered: true, roadConnected: true, missingUtility: 'none' });
}

/** A lone city on bare grass that earns from visitors: stations, markets, taverns, a town hall and streets. */
function town(): WorldState {
  const world = new WorldState('living_pantheon', 4242, false, { rivals: false });
  world.infiniteMana = false;
  for (const c of world.civs) if (c.id !== world.chosenCivId) c.isAlive = false;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      Object.assign(world.tiles[y][x], { elevation: 1, terrain: 'grass', ownerCivId: null, zone: 'none', structure: 'none' });
      Object.assign(world.tiles[y][x], { multiTileOrigin: null, multiTileSize: null, buildProgress: 100, onFire: 0 });
    }
  }
  world.units = [];
  world.transitLines = [];
  world.districts = [];
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.gold = 20_000;
  civ.food = civ.wood = civ.stone = 5000;
  civ.residents = 180;
  civ.capital = { x: 66, y: 59 };
  civ.cities = [{ x: 66, y: 59 }];
  civ.tourism = undefined;
  for (let y = 45; y <= 70; y++) for (let x = 44; x <= 84; x++) world.tiles[y][x].ownerCivId = civ.id;
  set(world, 66, 59, 'town_hall');
  set(world, 62, 61, 'power_plant');
  set(world, 63, 61, 'aqueduct');
  for (let x = 46; x <= 78; x++) set(world, x, 58, 'road');
  for (let y = 47; y <= 68; y++) {
    if (y === 58) continue;
    set(world, 58, y, 'road');
    set(world, 64, y, 'road');
  }
  for (let x = 47; x <= 56; x++) set(world, x, 57, 'train_station');
  for (let x = 66; x <= 76; x++) set(world, x, 57, 'tavern');
  for (let x = 66; x <= 76; x++) set(world, x, 61, 'market');
  return world;
}

async function ticks(w: WorldState, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    w.stepWorldTick();
    await yieldToEventLoop();
  }
}

interface Run {
  /** Treasury after playing on to the save point (and, for the host, after loading that save). */
  gold: number;
  /** Visitor gold a tick, summed over the ticks played. */
  visitorGold: number;
  fee: number;
  refund: number;
}

/**
 * Plays `before` ticks, hosts `kind` (or not), then plays ticks until the show is `phase` and `inPhase` ticks more. The
 * host then saves and loads. Announcements and the live show are cut short so the test does not play them out.
 */
async function run(kind: SpectacleKind | null, phase: 'arriving' | 'live' | 'egress', inPhase: number, played: number[]): Promise<Run> {
  const w = town();
  await ticks(w, 2);
  let fee = 0;
  let show: CityEvent | undefined;
  if (kind) {
    const gold = w.getChosenCiv().gold;
    const res = triggerSpectacle(w, w.chosenCivId, kind, 50, 58);
    if (!res.ok) throw new Error(res.reason);
    show = res.event;
    fee = gold - w.getChosenCiv().gold;
  }
  let visitorGold = 0;
  let count = 0;
  const step = async (): Promise<void> => {
    await ticks(w, 1);
    count++;
    visitorGold += w.getChosenCiv().tourism!.totalTourismGold;
  };
  if (show) {
    let after = 0;
    while (after < inPhase) {
      if (show.phase === phase) after++;
      else if (show.phase !== 'arriving' || phase !== 'arriving') show.phaseTicksLeft = 1; // on to the next phase
      await step();
      if (count > 80) throw new Error(`never reached ${phase}`);
    }
    played.push(count);
  } else {
    for (let i = 0; i < played[0]; i++) await step();
  }
  if (!show) return { gold: w.getChosenCiv().gold, visitorGold, fee, refund: 0 };
  const beforeLoad = w.getChosenCiv().gold;
  const loaded = WorldState.deserialize(w.serialize());
  const gold = loaded.getChosenCiv().gold;
  return { gold, visitorGold, fee, refund: gold - beforeLoad };
}

describe('saving and loading during a hosted show', () => {
  for (const [kind, phase] of [
    ['parade', 'arriving'],
    ['harbor_fireworks', 'live'],
    ['parade', 'egress'],
  ] as const) {
    it(`${kind} saved while ${phase}: never richer than not hosting, and only the visitor gold it added is kept back`, async () => {
      const played: number[] = [];
      const host = await run(kind, phase, 6, played);
      const stay = await run(null, phase, 6, played);
      const added = host.visitorGold - stay.visitorGold;
      expect(added).toBeGreaterThan(1); // the show really did bring visitors
      if (kind === 'parade') {
        // Active parades now persist across save/load, so they carry on with zero duplicate refund.
        expect(host.refund).toBe(0);
        expect(host.gold).toBeLessThanOrEqual(stay.gold);
      } else {
        // Non-parade transient shows refund the fee less the added visitor gold.
        expect(host.gold).toBeLessThanOrEqual(stay.gold);
        expect(host.fee - host.refund).toBeGreaterThanOrEqual(added);
        expect(host.fee - host.refund).toBeLessThanOrEqual(added * 1.5 + 2);
      }
    });
  }
});

describe('the fee on the button', () => {
  it('does not depend on the time of day', async () => {
    const w = town();
    w.dayTime = 0.5;
    await ticks(w, 1);
    const noon = spectacleCost(w.getChosenCiv(), 'drone_show');
    const noonGold = w.getChosenCiv().tourism!.totalTourismGold;
    w.dayTime = 0.95;
    await ticks(w, 1);
    expect(w.getChosenCiv().tourism!.totalTourismGold).toBeGreaterThan(noonGold * 1.3); // taverns fill at night
    expect(spectacleCost(w.getChosenCiv(), 'drone_show')).toBe(noon);
  });

  it('does not move with tour bus line takings, which follow the rush hours', async () => {
    const w = town();
    await ticks(w, 1);
    const civ = w.getChosenCiv();
    const ownedTiles = w.tiles.flat().filter((t) => t.ownerCivId === civ.id);
    const priceWithFares = (fareRevenue: number): number => {
      const line = { id: 'tour', civId: civ.id, mode: 'tour_bus' as const, from: { x: 47, y: 58 }, to: { x: 76, y: 58 }, riders: 40, fareRevenue };
      const report = evaluateCivTourism(w, civ, { ownedTiles, borderConnections: [], transitLines: [line], ferryLinesCount: 0, avgCrime: 0 });
      expect(report.totalTourismGold).toBeGreaterThanOrEqual(fareRevenue);
      return spectacleCost(civ, 'drone_show');
    };
    expect(priceWithFares(80)).toBe(priceWithFares(4));
  });

  it('is what pressing it charges, even if the city has changed since it was drawn', async () => {
    const w = town();
    await ticks(w, 1);
    const civ = w.getChosenCiv();
    const html = spectacleRowHtml(w, w.chosenCivId);
    const button = /<button[^>]*data-spectacle="parade"[^>]*>[^<]*· (\d+) gold<\/button>/.exec(html)!;
    const shown = Number(button[1]);
    const data: Record<string, string> = {};
    for (const m of button[0].matchAll(/data-spectacle(-[a-z]+)?="([^"]*)"/g)) {
      data[`spectacle${(m[1] ?? '').replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`] = m[2];
    }
    civ.tourism = { ...civ.tourism!, totalTourismGold: 500, showPricingGold: 500 };
    const gold = civ.gold;
    const res = hostSpectacleFromButton(w, w.chosenCivId, data)!;
    expect(res.ok).toBe(false);
    expect(civ.gold).toBe(gold);
    const price = spectacleCost(civ, 'parade');
    expect(price).toBeGreaterThan(shown);
    expect(res.message).toContain(`${price} gold`);
    expect(spectacleRowHtml(w, w.chosenCivId)).toContain(`data-spectacle="parade" data-spectacle-cost="${price}"`);
  });
});
