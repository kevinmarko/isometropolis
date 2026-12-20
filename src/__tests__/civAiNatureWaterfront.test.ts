/**
 * Computer civs build small Nature Reserves beside natural wonders and seaside fronts along their shore, slowly,
 * legally and never below a gold reserve (civAi.ts `stepAiLeisureBuild`).
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  AI_LEISURE_CFG,
  AI_LEISURE_KINDS,
  aiLeisureReserveGold,
  aiLeisureTurn,
  stepAiLeisureBuild,
  stepCivilizationsTick,
  type AiLeisureBuild,
} from '../sim/civAi.ts';
import { ROAD_LINK_MAX_REACH, connectSiteToRoadNetwork } from '../sim/citySystems.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { RESERVE_SETPIECE_RANGE, findReserveComplexAt } from '../sim/natureReserve.ts';
import { collectWaterfrontComplexes, waterfrontPlacementVeto } from '../sim/waterfront.ts';
import type { Civilization, StructureType, Tile } from '../types.ts';

// wide enough that nothing of the real map (its own sea, its own rivers) is within the civ's search radius
const ARENA = { x0: 2, y0: 2, x1: 56, y1: 56 };

type Kind = 'land' | 'water' | 'slope';

function setTile(w: WorldState, civ: Civilization, x: number, y: number, kind: Kind): void {
  const t = w.tiles[y][x];
  t.structure = 'none';
  t.zone = 'none';
  t.ownerCivId = civ.id;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.elevatedDeck = undefined;
  t.underCanal = undefined;
  t.hasWaterfall = undefined;
  t.historic = false;
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.buildProgress = 100;
  t.powered = true;
  t.watered = true;
  if (kind === 'water') {
    t.terrain = 'water';
    t.elevation = 0;
  } else {
    t.terrain = 'grass';
    // a "slope" arena alternates the height so no footprint is flat
    t.elevation = kind === 'slope' && (x + y) % 2 === 1 ? 2 : 1;
  }
}

/**
 * A solo world whose only civ is a computer civ (the chosen id points at nobody): rich, old enough, with a town at
 * (26, 20). The arena (x/y 2..56) is carved by `kindAt` and owned by the civ.
 */
function aiWorld(
  kindAt: (x: number, y: number) => Kind,
  tweak: (civ: Civilization) => void = () => {},
  seed = 4242
): { w: WorldState; civ: Civilization } {
  const w = new WorldState('living_pantheon', seed, false, { rivals: false });
  w.chosenCivId = 999;
  const civ = w.civs[0];
  civ.isAlive = true;
  civ.era = 3;
  civ.population = 400;
  civ.gold = 6000;
  civ.wood = 600;
  civ.stone = 600;
  civ.cities = [{ x: 26, y: 20 }];
  civ.capital = { x: 26, y: 20 };
  for (let y = ARENA.y0; y <= ARENA.y1; y++) for (let x = ARENA.x0; x <= ARENA.x1; x++) setTile(w, civ, x, y, kindAt(x, y));
  tweak(civ);
  return { w, civ };
}

/** Flat land with a waterfall at (30, 28). */
function waterfallWorld(tweak?: (civ: Civilization) => void, seed?: number): { w: WorldState; civ: Civilization } {
  const s = aiWorld(() => 'land', tweak, seed);
  s.w.tiles[28][30].hasWaterfall = true;
  return s;
}

/** Land for y < 24, shallow sea for y >= 24, the town on the shore. */
function shoreWorld(tweak?: (civ: Civilization) => void, seed?: number): { w: WorldState; civ: Civilization } {
  return aiWorld((_x, y) => (y < 24 ? 'land' : 'water'), tweak, seed);
}

function structTiles(w: WorldState, civ: Civilization): Tile[] {
  const out: Tile[] = [];
  for (let y = ARENA.y0; y <= ARENA.y1; y++) {
    for (let x = ARENA.x0; x <= ARENA.x1; x++) {
      const t = w.tiles[y][x];
      if (t.ownerCivId === civ.id && t.structure !== 'none' && t.structure !== 'ruins') out.push(t);
    }
  }
  return out;
}

/** Every unfinished piece of the leisure kinds is finished (and powered), as a few ticks of construction would. */
function finishAll(w: WorldState, civ: Civilization): void {
  for (const t of structTiles(w, civ)) {
    if (AI_LEISURE_KINDS.includes(t.structure as never)) {
      t.buildProgress = 100;
      t.powered = true;
      t.hp = t.maxHp;
    }
  }
}

interface RunOpts {
  powerReady?: boolean;
  savingFor?: number;
  /** Leave pieces unfinished (a world where nothing advances construction). */
  keepUnfinished?: boolean;
}

interface Placed extends AiLeisureBuild {
  tick: number;
}

function run(w: WorldState, civ: Civilization, ticks: number, opts: RunOpts = {}): Placed[] {
  const placed: Placed[] = [];
  for (let i = 0; i < ticks; i++) {
    w.totalTicks++;
    const b = stepAiLeisureBuild(w, civ, structTiles(w, civ), { powerReady: opts.powerReady ?? true, savingFor: opts.savingFor });
    if (b) placed.push({ ...b, tick: w.totalTicks });
    if (!opts.keepUnfinished) finishAll(w, civ);
  }
  return placed;
}

function count(w: WorldState, civ: Civilization, kind: StructureType): number {
  return structTiles(w, civ).filter((t) => t.structure === kind && isMultiTilePrimary(t)).length;
}

function lots(w: WorldState, civ: Civilization, kind: StructureType): Tile[] {
  return structTiles(w, civ).filter((t) => t.structure === kind && isMultiTilePrimary(t));
}

/** A string that changes if any tile of the arena differs (structure, size, owner, progress). */
function arenaSignature(w: WorldState): string {
  const parts: string[] = [];
  for (let y = ARENA.y0; y <= ARENA.y1; y++) {
    for (let x = ARENA.x0; x <= ARENA.x1; x++) {
      const t = w.tiles[y][x];
      if (t.structure !== 'none') {
        parts.push(`${x},${y}:${t.structure}:${t.multiTileSize?.w ?? 1}x${t.multiTileSize?.h ?? 1}:${t.buildingRot ?? '-'}:${t.buildProgress}`);
      }
    }
  }
  return parts.join('|');
}

describe('AI link roads stay inside the guarded box', () => {
  it('a link road to a capital 20 tiles away runs past the old 18-tile guard, but never past ROAD_LINK_MAX_REACH', () => {
    const { w, civ } = aiWorld(() => 'land');
    // no road anywhere: the only way to link the site is the capital fallback, 20 tiles east
    const site = { x: 6, y: 20 };
    const before = new Set<Tile>();
    for (const row of w.tiles) for (const t of row) if (t.structure === 'road') before.add(t);
    connectSiteToRoadNetwork(w, civ, w.tiles[site.y][site.x]);
    let far = 0;
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.structure !== 'road' || before.has(t)) continue;
        far = Math.max(far, Math.abs(t.x - site.x), Math.abs(t.y - site.y));
      }
    }
    expect(far).toBeGreaterThan(AI_LEISURE_CFG.searchRadius + 2); // the old guard box was too small
    expect(far).toBeLessThanOrEqual(ROAD_LINK_MAX_REACH); // the guard box now covers it
  });
});

describe('AI nature reserve beside a waterfall', () => {
  it('a rich civ opens a lodge within range of the waterfall, then grows trails and an enclosure', () => {
    const { w, civ } = waterfallWorld();
    const placed = run(w, civ, 400);

    const lodges = lots(w, civ, 'reserve_lodge');
    expect(lodges.length).toBeGreaterThanOrEqual(1);
    const lodge = lodges[0];
    const sz = getMultiTileSize(lodge);
    // legal site: whole footprint flat at elevation 1, owned, not the waterfall tile
    for (let dy = 0; dy < sz.h; dy++) {
      for (let dx = 0; dx < sz.w; dx++) {
        const c = w.tiles[lodge.y + dy][lodge.x + dx];
        expect(c.elevation).toBe(1);
        expect(c.ownerCivId).toBe(civ.id);
        expect(c.hasWaterfall).toBeFalsy();
      }
    }
    // beside the waterfall, in the reserve's own range
    const dist = Math.max(0, lodge.x - 30, 30 - (lodge.x + sz.w - 1), lodge.y - 28, 28 - (lodge.y + sz.h - 1));
    expect(dist).toBeGreaterThanOrEqual(1);
    expect(dist).toBeLessThanOrEqual(RESERVE_SETPIECE_RANGE);

    // the complex is real: trails and an enclosure link to the lodge, and it counts the waterfall
    expect(count(w, civ, 'nature_boardwalk')).toBeGreaterThanOrEqual(2);
    expect(count(w, civ, 'wildlife_enclosure')).toBeGreaterThanOrEqual(1);
    const cx = findReserveComplexAt(w.tiles, lodge, undefined);
    expect(cx).not.toBeNull();
    expect(cx!.tier).toBeGreaterThanOrEqual(2);
    expect(cx!.setpieces.some((s) => s.kind === 'waterfall')).toBe(true);

    // the waterfall itself was never built on
    expect(w.tiles[28][30].structure).toBe('none');
    expect(w.tiles[28][30].hasWaterfall).toBe(true);
    // the first piece is the lodge
    expect(placed[0].kind).toBe('reserve_lodge');
  });

  it('only builds on its own turn, one piece at a time, within the per-kind caps', () => {
    const { w, civ } = waterfallWorld((c) => {
      c.gold = 200_000;
      c.wood = 20_000;
      c.stone = 20_000;
    });
    const placed = run(w, civ, 1500);
    expect(placed.length).toBeGreaterThan(3);
    const ticks = new Set<number>();
    for (const p of placed) {
      expect(ticks.has(p.tick)).toBe(false); // never two in one tick
      ticks.add(p.tick);
      expect((p.tick + civ.id * AI_LEISURE_CFG.civStagger) % AI_LEISURE_CFG.everyTicks).toBe(0);
    }
    const caps = AI_LEISURE_CFG.caps;
    for (const k of AI_LEISURE_KINDS) expect(count(w, civ, k)).toBeLessThanOrEqual(caps[k]);
  });

  it('keeps at most two pieces unfinished at once', () => {
    const { w, civ } = waterfallWorld((c) => {
      c.gold = 200_000;
    });
    // nothing advances construction in this loop, so every placed piece stays at its starting progress
    const placed = run(w, civ, 400, { keepUnfinished: true });
    expect(placed.length).toBe(AI_LEISURE_CFG.maxUnfinished);
    const unfinished = structTiles(w, civ).filter((t) => AI_LEISURE_KINDS.includes(t.structure as never) && isMultiTilePrimary(t) && t.buildProgress < 100);
    expect(unfinished.length).toBe(AI_LEISURE_CFG.maxUnfinished);
  });

  it('builds nothing where no flat site exists beside the waterfall', () => {
    const { w, civ } = aiWorld(() => 'slope');
    w.tiles[28][30].hasWaterfall = true;
    const placed = run(w, civ, 300);
    expect(placed).toHaveLength(0);
    expect(structTiles(w, civ)).toHaveLength(0);
  });

  it('never builds on land it does not own', () => {
    const { w, civ } = waterfallWorld();
    for (let y = ARENA.y0; y <= ARENA.y1; y++) for (let x = ARENA.x0; x <= ARENA.x1; x++) w.tiles[y][x].ownerCivId = 77;
    const placed = run(w, civ, 300);
    expect(placed).toHaveLength(0);
  });
});

describe('AI seaside front on its own shore', () => {
  it('builds shore boardwalks, then an arcade pier, a yacht club and a marina berth', () => {
    const { w, civ } = shoreWorld();
    run(w, civ, 600);

    expect(count(w, civ, 'shore_boardwalk')).toBeGreaterThanOrEqual(2);
    const piers = lots(w, civ, 'arcade_pier');
    expect(piers.length).toBeGreaterThanOrEqual(1);
    expect(count(w, civ, 'yacht_club')).toBe(1);
    expect(count(w, civ, 'marina_berth')).toBeGreaterThanOrEqual(1);

    // the pier reaches out: at least one cell over shallow water and one on land
    const pier = piers[0];
    const sz = getMultiTileSize(pier);
    const cells: Tile[] = [];
    for (let dy = 0; dy < sz.h; dy++) for (let dx = 0; dx < sz.w; dx++) cells.push(w.tiles[pier.y + dy][pier.x + dx]);
    expect(cells.some((c) => c.terrain === 'water')).toBe(true);
    expect(cells.some((c) => c.terrain !== 'water')).toBe(true);

    // they form one linked waterfront complex that the census sees as operating
    const complexes = collectWaterfrontComplexes(w.tiles, civ.id);
    expect(complexes.length).toBeGreaterThanOrEqual(1);
    const total = complexes.reduce((n, c) => n + c.linked.length, 0);
    expect(total).toBeGreaterThanOrEqual(5);
  });

  it('every pier and berth it placed would pass the waterfront veto once lifted off the map', () => {
    const { w, civ } = shoreWorld();
    run(w, civ, 600);
    const overWater = [...lots(w, civ, 'arcade_pier'), ...lots(w, civ, 'marina_berth')];
    expect(overWater.length).toBeGreaterThan(0);
    for (const t of overWater) {
      const sz = getMultiTileSize(t);
      const kind = t.structure;
      // lift it off, ask the veto, put it back
      const cells: Tile[] = [];
      for (let dy = 0; dy < sz.h; dy++) for (let dx = 0; dx < sz.w; dx++) cells.push(w.tiles[t.y + dy][t.x + dx]);
      const saved = cells.map((c) => ({ structure: c.structure, origin: c.multiTileOrigin, size: c.multiTileSize }));
      for (const c of cells) {
        c.structure = 'none';
        c.multiTileOrigin = null;
        c.multiTileSize = null;
      }
      const veto = waterfrontPlacementVeto(kind, t.x, t.y, w.tiles, sz.w, sz.h);
      cells.forEach((c, i) => {
        c.structure = saved[i].structure;
        c.multiTileOrigin = saved[i].origin;
        c.multiTileSize = saved[i].size;
      });
      expect(veto, `${kind} at ${t.x},${t.y}`).toBeNull();
    }
  });

  it('keeps clear of a dock and its water', () => {
    const { w, civ } = shoreWorld();
    const dock = w.tiles[23][27];
    dock.structure = 'dock';
    dock.buildProgress = 100;
    run(w, civ, 600);
    for (const k of ['arcade_pier', 'marina_berth'] as const) {
      for (const t of lots(w, civ, k)) {
        const sz = getMultiTileSize(t);
        const gap = Math.max(0, t.x - 27, 27 - (t.x + sz.w - 1), t.y - 23, 23 - (t.y + sz.h - 1));
        expect(gap, `${k} at ${t.x},${t.y} crowds the dock`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('waits for power before the pier and the yacht club', () => {
    const { w, civ } = shoreWorld();
    run(w, civ, 500, { powerReady: false });
    expect(count(w, civ, 'shore_boardwalk')).toBeGreaterThanOrEqual(2);
    expect(count(w, civ, 'arcade_pier')).toBe(0);
    expect(count(w, civ, 'yacht_club')).toBe(0);
    expect(count(w, civ, 'marina_berth')).toBe(0);
  });

  it('builds no yacht club or berth before the third age', () => {
    const { w, civ } = shoreWorld((c) => {
      c.era = 2;
    });
    run(w, civ, 600);
    expect(count(w, civ, 'arcade_pier')).toBeGreaterThanOrEqual(1);
    expect(count(w, civ, 'yacht_club')).toBe(0);
    expect(count(w, civ, 'marina_berth')).toBe(0);
  });
});

describe('who builds and who does not', () => {
  it('a poor civ builds nothing, however long it waits', () => {
    const { w, civ } = aiWorld((_x, y) => (y < 24 ? 'land' : 'water'), (c) => {
      c.gold = 120;
    });
    w.tiles[18][30].hasWaterfall = true;
    const placed = run(w, civ, 600);
    expect(placed).toHaveLength(0);
    expect(structTiles(w, civ)).toHaveLength(0);
    expect(civ.gold).toBe(120);
  });

  it('never spends the civ below its gold reserve (population-scaled, plus gold saved for a town)', () => {
    const { w, civ } = waterfallWorld((c) => {
      c.gold = 900;
    });
    const savingFor = 100;
    for (let i = 0; i < 600; i++) {
      w.totalTicks++;
      stepAiLeisureBuild(w, civ, structTiles(w, civ), { powerReady: true, savingFor });
      finishAll(w, civ);
      expect(civ.gold).toBeGreaterThanOrEqual(Math.min(900, aiLeisureReserveGold(civ, savingFor)));
    }
    // it did build something with the spare gold
    expect(structTiles(w, civ).length).toBeGreaterThan(0);
  });

  it('a civ short of wood and stone builds nothing (it never buys its way in)', () => {
    const { w, civ } = waterfallWorld((c) => {
      c.wood = 10;
      c.stone = 10;
    });
    expect(run(w, civ, 300)).toHaveLength(0);
  });

  it('a stone age civ, a tiny civ, a civ at war and the player never build', () => {
    const age = waterfallWorld((c) => {
      c.era = 1;
    });
    expect(run(age.w, age.civ, 300)).toHaveLength(0);

    const tiny = waterfallWorld((c) => {
      c.population = 10;
    });
    expect(run(tiny.w, tiny.civ, 300)).toHaveLength(0);

    const war = waterfallWorld();
    war.civ.relations[2] = 'war';
    war.w.civs.push({ ...war.civ, id: 2, isAlive: true, relations: { 1: 'war' } } as Civilization);
    expect(run(war.w, war.civ, 300)).toHaveLength(0);

    const player = waterfallWorld();
    player.w.chosenCivId = player.civ.id; // the player decides for itself
    expect(run(player.w, player.civ, 300)).toHaveLength(0);
  });

  it('is cheap: a turn with nothing to do draws nothing from the world rng', () => {
    const a = waterfallWorld();
    const b = waterfallWorld();
    run(a.w, a.civ, 300);
    // the same draws as a world that never ran the leisure turn
    expect(a.w.rng()).toBe(b.w.rng());
  });
});

describe('determinism', () => {
  it('two runs from the same seed end identically (waterfall and shore together)', () => {
    const make = () => {
      const s = aiWorld((_x, y) => (y < 30 ? 'land' : 'water'));
      s.w.tiles[16][36].hasWaterfall = true;
      return s;
    };
    const a = make();
    const b = make();
    const pa = run(a.w, a.civ, 700);
    const pb = run(b.w, b.civ, 700);
    expect(pa.length).toBeGreaterThan(4);
    expect(pa).toEqual(pb);
    expect(arenaSignature(a.w)).toBe(arenaSignature(b.w));
    expect([a.civ.gold, a.civ.wood, a.civ.stone]).toEqual([b.civ.gold, b.civ.wood, b.civ.stone]);
  });

  it('the turn schedule is staggered by civ id', () => {
    const w = { totalTicks: 0 };
    const hits = (id: number) => {
      const out: number[] = [];
      for (let t = 0; t < 40; t++) {
        w.totalTicks = t;
        if (aiLeisureTurn(w, { id })) out.push(t);
      }
      return out;
    };
    expect(hits(1)).toHaveLength(4);
    expect(hits(1)).not.toEqual(hits(2));
  });
});

describe('inside the civ tick', () => {
  it('a computer civ with a town beside a waterfall opens a lodge through stepCivilizationsTick', () => {
    const { w, civ } = waterfallWorld((c) => {
      c.gold = 20_000;
      c.wood = 2_000;
      c.stone = 2_000;
      c.food = 5_000;
    });
    // a town hall and a street, so the civ treats this as a living town
    const hall = w.tiles[20][26];
    hall.structure = 'town_hall';
    hall.buildProgress = 100;
    hall.ownerCivId = civ.id;
    for (let x = 22; x <= 34; x++) {
      const r = w.tiles[22][x];
      r.structure = 'road';
      r.roadStyle = 'street';
      r.buildProgress = 100;
    }
    // the leisure turn comes round every ten ticks (staggered by civ id) and the two districts take turns going first;
    // start just before a turn where the reserve goes first (tick 17 for civ 1), and allow a couple of turns of slack
    w.totalTicks = 16;
    for (let i = 0; i < 40 && count(w, civ, 'reserve_lodge') === 0; i++) {
      w.totalTicks++;
      stepCivilizationsTick(w);
      finishAll(w, civ);
    }
    const lodges = lots(w, civ, 'reserve_lodge');
    expect(lodges.length).toBeGreaterThanOrEqual(1);
    const lodge = lodges[0];
    const sz = getMultiTileSize(lodge);
    const dist = Math.max(0, lodge.x - 30, 30 - (lodge.x + sz.w - 1), lodge.y - 28, 28 - (lodge.y + sz.h - 1));
    expect(dist).toBeGreaterThanOrEqual(1);
    expect(dist).toBeLessThanOrEqual(RESERVE_SETPIECE_RANGE);
  });
});
