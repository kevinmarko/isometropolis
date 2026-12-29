/**
 * The price on a palette row is what placing really charges. Each tool is placed for real on flat land (with water,
 * a deposit or a road where it needs one) and the treasury is compared with the badge.
 */
import { describe, expect, it } from 'vitest';
import { ROAD_STYLE_DEFS, STRUCTURE_DEFS, TOOL_DEFS, isSizableDecreeTool } from '../sim/constants.ts';
import { SKYBRIDGE_COST_PER_TILE } from '../sim/cleanTech/skybridge.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { formatToolCost, isPricedPerTile, priceBadge, toolCost, toolCostForState } from '../ui/toolCost.ts';
import type { Coord, Tile, ToolId } from '../types.ts';

const STOCK = 100_000;

/** A world that is all flat, dry, owned grass, with a full treasury. One is shared per test: each tool gets its own spot. */
function flatWorld(): WorldState {
  const w = cachedWorldFromKey('toolCost:living_pantheon:4242', () => new WorldState('living_pantheon', 4242));
  w.autoZoneGridRoads = false;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 2; y < w.tiles.length - 2; y++) {
    for (let x = 2; x < w.tiles.length - 2; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.sunkenHighway = undefined;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.buildProgress = 100;
    }
  }
  return w;
}

let nextSpot = 0;
/** Sites far enough apart that one tool's footprint never touches the next one's. */
function spot(): Coord {
  const perRow = 20;
  const k = nextSpot++;
  return { x: 12 + (k % perRow) * 11, y: 12 + Math.floor(k / perRow) * 11 };
}

interface Spent {
  wood: number;
  stone: number;
  gold: number;
  faith: number;
  food: number;
}
const NOTHING: Spent = { wood: 0, stone: 0, gold: 0, faith: 0, food: 0 };

function place(w: WorldState, tool: ToolId, coords: Coord[]): { spent: Spent; applied: number } {
  const civ = w.getChosenCiv();
  civ.wood = civ.stone = civ.gold = civ.food = STOCK;
  w.faith = STOCK;
  const res = w.applyToolToTiles(tool, coords);
  return {
    applied: res.appliedCount,
    spent: {
      wood: STOCK - civ.wood,
      stone: STOCK - civ.stone,
      gold: STOCK - civ.gold,
      faith: STOCK - w.faith,
      food: STOCK - civ.food,
    },
  };
}

/** The badge as amounts spent, `units` times over. */
function priced(w: WorldState, tool: ToolId, units = 1): Spent {
  const c = toolCostForState(tool, w) ?? NOTHING;
  return { wood: c.wood * units, stone: c.stone * units, gold: c.gold * units, faith: c.faith * units, food: c.food * units };
}

function water(w: WorldState, x0: number, y0: number, width: number, height: number): void {
  for (let y = y0; y < y0 + height; y++) {
    for (let x = x0; x < x0 + width; x++) {
      const t = w.tiles[y]?.[x];
      if (!t) continue;
      t.terrain = 'water';
      t.elevation = 0;
    }
  }
}

/** Ways to make a site suit a tool; each returns where to click. Tried in order on a fresh spot until one builds. */
const SITES: ReadonlyArray<(w: WorldState, at: Coord) => Coord> = [
  (_w, at) => at,
  (w, at) => {
    w.tiles[at.y][at.x].resourceNode = 'coal';
    w.tiles[at.y][at.x].resourceAmount = 500;
    return at;
  },
  (w, at) => {
    w.tiles[at.y][at.x].resourceNode = 'oil';
    w.tiles[at.y][at.x].resourceAmount = 500;
    return at;
  },
  (w, at) => {
    w.tiles[at.y][at.x].resourceNode = 'gold_ore';
    w.tiles[at.y][at.x].resourceAmount = 500;
    return at;
  },
  (w, at) => {
    w.tiles[at.y][at.x].structure = 'road';
    return at;
  },
  (w, at) => {
    water(w, at.x + 1, at.y - 3, 5, 8);
    return at;
  },
  (w, at) => {
    water(w, at.x + 2, at.y - 3, 5, 8);
    return at;
  },
  (w, at) => {
    water(w, at.x + 3, at.y - 3, 5, 8);
    return at;
  },
  (w, at) => {
    water(w, at.x - 3, at.y - 3, 8, 8);
    return at;
  },
];

/** Tools that need more than a site: a city milestone, a drag, or a building to work on. Priced in their own tests. */
const NEEDS_MORE: ReadonlySet<ToolId> = new Set<ToolId>([
  'civ_manor',
  'civ_mayors_statue',
  'civ_grand_central',
  'civ_eco_arcology',
  'civ_viaduct_station',
  'civ_drawbridge',
  'civ_skybridge',
  'civ_adapt_reuse',
  'civ_gondola_line',
  'civ_cable_car_line',
  'civ_funicular_line',
  'civ_road_tunnel',
  'civ_rail_tunnel',
  'civ_park_cap',
  'civ_service_plaza',
  'civ_offshore_wind',
  'civ_arcade_pier',
  'civ_hydro_dam',
  'civ_hospital_ambulance_bay',
  'civ_hospital_research_wing',
  'civ_hospital_helipad',
  'civ_school_sports_field',
  'civ_school_library_annex',
  'civ_fire_extra_bay',
  'civ_fire_hazmat_unit',
  'civ_landfill_sorting_plant',
  'civ_ferry_transit_hub',
  'zone_dezone',
  'erase_district',
  'paint_beach',
]);

describe('toolCost', () => {
  it('badge matches what placing charges, for every build tool, landfill included', { timeout: 240_000 }, () => {
    const w = flatWorld();
    nextSpot = 0;
    const wrong: string[] = [];
    const unbuilt: ToolId[] = [];
    const built = new Set<ToolId>();
    for (const def of Object.values(TOOL_DEFS)) {
      if (def.category !== 'decree' || NEEDS_MORE.has(def.id)) continue;
      let ok = false;
      for (const site of SITES) {
        const { spent, applied } = place(w, def.id, [site(w, spot())]);
        if (applied === 0) {
          expect(spent, `${def.id} charged for nothing`).toEqual(NOTHING);
          continue;
        }
        // One click on a sunken highway digs both lanes, and each tile has the price
        const want = priced(w, def.id, def.id === 'civ_sunken_highway' ? applied : 1);
        if (JSON.stringify(want) !== JSON.stringify(spent)) {
          wrong.push(`${def.id}: badge ${JSON.stringify(want)} charged ${JSON.stringify(spent)}`);
        }
        built.add(def.id);
        ok = true;
        break;
      }
      if (!ok) unbuilt.push(def.id);
      // The map only has room for so many spots; start over on a fresh patch of rows
      if (nextSpot > 420) break;
    }
    expect(wrong).toEqual([]);
    expect(unbuilt).toEqual([]);
    expect(built.has('civ_landfill')).toBe(true);
    expect(built.has('civ_outpost')).toBe(true);
    expect(built.has('civ_interchange_stack')).toBe(true);
    expect(built.has('civ_interchange_ddi')).toBe(true);
    expect(built.size).toBeGreaterThan(200);
  });

  it('badge matches what placing charges for all 8 modular service extensions', () => {
    const w = flatWorld();
    const cases: ReadonlyArray<[ToolId, ToolId, Coord, Coord]> = [
      ['civ_hospital', 'civ_hospital_ambulance_bay', { x: 20, y: 20 }, { x: 21, y: 20 }],
      ['civ_hospital', 'civ_hospital_research_wing', { x: 20, y: 20 }, { x: 20, y: 21 }],
      ['civ_hospital', 'civ_hospital_helipad', { x: 20, y: 20 }, { x: 19, y: 20 }],
      ['civ_school', 'civ_school_sports_field', { x: 40, y: 20 }, { x: 41, y: 20 }],
      ['civ_school', 'civ_school_library_annex', { x: 40, y: 20 }, { x: 39, y: 20 }],
      ['civ_fire', 'civ_fire_extra_bay', { x: 60, y: 20 }, { x: 61, y: 20 }],
      ['civ_fire', 'civ_fire_hazmat_unit', { x: 60, y: 20 }, { x: 59, y: 20 }],
      ['civ_landfill', 'civ_landfill_sorting_plant', { x: 80, y: 20 }, { x: 81, y: 20 }],
    ];
    for (const [parentTool, extTool, parentAt, extAt] of cases) {
      if (w.tiles[parentAt.y][parentAt.x].structure === 'none') {
        expect(place(w, parentTool, [parentAt]).applied, parentTool).toBeGreaterThan(0);
      }
      const { spent, applied } = place(w, extTool, [extAt]);
      expect(applied, extTool).toBeGreaterThan(0);
      expect(spent, extTool).toEqual(priced(w, extTool));
    }
  });

  it('badge matches what placing charges for coastal civ_ferry_transit_hub', () => {
    const w = flatWorld();
    water(w, 60, 62, 10, 6);
    const { spent, applied } = place(w, 'civ_ferry_transit_hub', [{ x: 60, y: 60 }]);
    expect(applied).toBeGreaterThan(0);
    expect(spent).toEqual(priced(w, 'civ_ferry_transit_hub'));
  });

  it('badge matches what placing charges beside a highway, on open sea and over a shore', () => {
    const w = flatWorld();
    w.tiles[30][31].structure = 'road';
    w.tiles[30][31].roadStyle = 'highway';
    // Sea next to a substation on the shore, for the turbine's grid link
    water(w, 62, 24, 12, 12);
    place(w, 'civ_substation', [{ x: 59, y: 30 }]);
    water(w, 101, 24, 12, 12);
    w.tiles[29][100].structure = 'road';
    w.tiles[29][99].structure = 'road';
    for (const [tool, at] of [
      ['civ_service_plaza', { x: 30, y: 30 }],
      ['civ_offshore_wind', { x: 63, y: 30 }],
      ['civ_arcade_pier', { x: 100, y: 30 }],
    ] as const) {
      const { spent, applied } = place(w, tool, [at]);
      expect(applied, tool).toBeGreaterThan(0);
      expect(spent, tool).toEqual(priced(w, tool));
    }
  });

  it('badge matches what placing charges for civ_hydro_dam on an upland valley', () => {
    const w = flatWorld();
    for (let y = 23; y <= 34; y++) {
      for (let x = 126; x <= 135; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    for (let y = 25; y <= 29; y++) {
      for (let x = 129; x <= 132; x++) {
        w.tiles[y][x].elevation = 2;
        w.tiles[y][x].terrain = 'grass';
      }
    }
    for (let y = 30; y <= 31; y++) {
      for (let x = 130; x <= 131; x++) {
        w.tiles[y][x].elevation = 2;
        w.tiles[y][x].terrain = 'grass';
      }
    }
    for (let y = 32; y <= 34; y++) {
      for (let x = 129; x <= 132; x++) {
        w.tiles[y][x].elevation = 1;
        w.tiles[y][x].terrain = 'grass';
      }
    }
    w.activeDecreeRotation = 0;
    w.activeDecreeRotationManual = true;
    const { spent, applied } = place(w, 'civ_hydro_dam', [
      { x: 130, y: 30 },
      { x: 131, y: 30 },
      { x: 130, y: 31 },
      { x: 131, y: 31 },
    ]);
    expect(applied, 'civ_hydro_dam').toBeGreaterThan(0);
    expect(spent, 'civ_hydro_dam').toEqual(priced(w, 'civ_hydro_dam'));
  });

  it('badge is the charged price where TOOL_DEFS says something else', () => {
    const cost = (t: ToolId) => toolCost(t, 'street')!;
    expect(cost('civ_landfill')).toMatchObject({ wood: 10, stone: 8, gold: 14 });
    expect(cost('civ_outpost')).toMatchObject({ wood: 30, stone: 20, gold: 0 });
    expect(cost('civ_interchange_t')).toMatchObject({ wood: 24, stone: 42, gold: 36 });
    expect(cost('civ_interchange_clover')).toMatchObject({ wood: 36, stone: 63, gold: 54 });
    expect(cost('civ_grand_central_4x4')).toMatchObject({ wood: 48, stone: 72, gold: 68 });
  });

  it('drag-strung lines and tunnels are priced per tile, plus the two stations of a new line', () => {
    const w = flatWorld();
    // A hill at the far end gives the funicular its climb
    w.tiles[60][40].elevation = 2;
    for (const [tool, station, from, to] of [
      ['civ_gondola_line', 'gondola_station', { x: 40, y: 20 }, { x: 40, y: 30 }],
      ['civ_cable_car_line', 'gondola_station', { x: 50, y: 20 }, { x: 50, y: 30 }],
      ['civ_funicular_line', 'funicular_station', { x: 40, y: 50 }, { x: 40, y: 60 }],
    ] as const) {
      const { spent, applied } = place(w, tool, [from, to]);
      expect(applied, tool).toBeGreaterThan(0);
      const per = toolCost(tool, 'street')!;
      const st = STRUCTURE_DEFS[station];
      expect(spent.wood, tool).toBe(2 * st.woodCost + 10 * per.wood);
      expect(spent.stone, tool).toBe(2 * st.stoneCost + 10 * per.stone);
      expect(spent.gold, tool).toBe(2 * st.goldCost + 10 * per.gold);
      expect(isPricedPerTile(tool)).toBe(true);
    }
    for (let y = 70; y <= 72; y++) w.tiles[y][71].elevation = 3;
    const tunnel = place(w, 'civ_road_tunnel', [
      { x: 68, y: 71 },
      { x: 69, y: 71 },
      { x: 70, y: 71 },
      { x: 71, y: 71 },
      { x: 72, y: 71 },
    ]);
    expect(tunnel.applied).toBeGreaterThan(0);
    const per = toolCost('civ_road_tunnel', 'street')!;
    expect(tunnel.spent.stone).toBe(5 * per.stone);
    expect(SKYBRIDGE_COST_PER_TILE).toBe(toolCost('civ_skybridge', 'street')!.gold);
  });

  it('adapting an old building shows the fee of the chosen target, or the spread on Auto', () => {
    expect(toolCost('civ_adapt_reuse', 'street', { reuseTarget: 'loft_apartments' })).toMatchObject({ gold: 40 });
    expect(toolCost('civ_adapt_reuse', 'street', { reuseTarget: 'gallery_loft' })).toMatchObject({ gold: 60 });
    const auto = toolCost('civ_adapt_reuse', 'street')!;
    expect(auto).toMatchObject({ gold: 40, goldMax: 60 });
    expect(formatToolCost(auto, false)).toBe('40–60🪙');

    const w = flatWorld();
    const at = { x: 30, y: 30 };
    place(w, 'civ_warehouse', [at]);
    w.tiles[at.y][at.x].buildProgress = 100;
    w.setReuseTarget('gallery_loft');
    const res = place(w, 'civ_adapt_reuse', [at]);
    expect(res.applied).toBe(1);
    expect(res.spent).toEqual(priced(w, 'civ_adapt_reuse'));
  });

  it('roads use the chosen style’s price, per tile', () => {
    const w = flatWorld();
    let row = 20;
    for (const style of ['street', 'avenue_4lane'] as const) {
      w.setRoadStyle(style);
      const coords = [0, 1, 2, 3, 4].map((i) => ({ x: 20 + i, y: row }));
      row += 6;
      const { spent, applied } = place(w, 'civ_road', coords);
      expect(applied).toBe(5);
      expect(toolCost('civ_road', style)).toMatchObject({
        wood: ROAD_STYLE_DEFS[style].woodCost,
        stone: ROAD_STYLE_DEFS[style].stoneCost,
        gold: ROAD_STYLE_DEFS[style].goldCost,
      });
      expect(spent).toEqual(priced(w, 'civ_road', 5));
    }
    expect(toolCost('civ_road', 'street')).not.toEqual(toolCost('civ_road', 'avenue_4lane'));
    expect(isPricedPerTile('civ_road')).toBe(true);
    expect(isPricedPerTile('civ_house')).toBe(false);
  });

  it('powers charge Faith, at the patron discount, and a Grand Wonder’s patron gets it cheaper', () => {
    const w = flatWorld();
    const civ = w.getChosenCiv();
    civ.deityAspect = 'sun_architect';
    civ.deityPerkTier = 3;
    nextSpot = 0;
    for (const tool of ['rally_banner', 'raise_land', 'sun_inspire', 'heal_shield', 'rain_cloud', 'civ_solar_colossus'] as const) {
      const { spent, applied } = place(w, tool, [spot()]);
      expect(applied, tool).toBeGreaterThan(0);
      // Solar Inspiration pays gold back to the city; only what is taken has to match
      const taken = Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, Math.max(0, v)]));
      expect(taken, tool).toEqual(priced(w, tool));
      expect(spent.faith, tool).toBeGreaterThan(0);
    }
    expect(toolCostForState('civ_solar_colossus', w)!.gold).toBeLessThan(toolCost('civ_solar_colossus', 'street')!.gold);
  });

  it('mustering charges food and gold for the chosen troop', () => {
    const w = flatWorld();
    w.getChosenCiv().housingCap = 10_000;
    w.setMusterRole('archer');
    const { spent, applied } = place(w, 'civ_muster', [{ x: 40, y: 40 }]);
    expect(applied).toBeGreaterThan(0);
    expect(spent).toEqual(priced(w, 'civ_muster'));
    expect(spent.food).toBeGreaterThan(0);
  });

  it('no badge for a free tool', () => {
    for (const t of ['inspect', 'pan', 'command_units', 'zone_res', 'zone_dezone', 'paint_district'] as const) {
      expect(toolCost(t, 'street'), t).toBeNull();
    }
    // Clear / Demolish lists a Faith cost in TOOL_DEFS but never charges it
    const w = flatWorld();
    w.tiles[30][30].structure = 'road';
    const { spent, applied } = place(w, 'smite_clear', [{ x: 30, y: 30 }]);
    expect(applied).toBe(1);
    expect(spent).toEqual(NOTHING);
    expect(toolCost('smite_clear', 'street')).toBeNull();
    // Sandbox: nothing is charged, so nothing is shown
    w.infiniteMana = true;
    expect(toolCostForState('civ_house', w)).toBeNull();
  });

  it('writes a price the way the rest of the game does', () => {
    expect(formatToolCost(toolCost('civ_house', 'street')!, false)).toBe('10🪵 2🪨');
    expect(formatToolCost(toolCost('rally_banner', 'street')!, false)).toBe('5⚡');
    expect(formatToolCost(toolCost('civ_road', 'street')!, true)).toMatch(/\/tile$/);
  });
});

/** Tiles a test drag covers. */
const DRAG = 7;

/** Ways to make a whole drag line suit a tool, tried in order until the drag builds. */
const DRAG_SITES: ReadonlyArray<(w: WorldState, at: Coord) => void> = [
  () => {},
  // Beside the sea, then on it
  (w, at) => water(w, at.x - 1, at.y + 1, DRAG + 2, 5),
  (w, at) => water(w, at.x, at.y, DRAG, 4),
  (w, at) => line(w, at, (t) => (t.structure = 'road')),
  (w, at) => line(w, at, (t) => Object.assign(t, { structure: 'road', roadStyle: 'highway', roadDir: 2 })),
  (w, at) => line(w, at, (t) => Object.assign(t, { resourceNode: 'coal', resourceAmount: 500 })),
  (w, at) => line(w, at, (t) => Object.assign(t, { resourceNode: 'oil', resourceAmount: 500 })),
  (w, at) => line(w, at, (t) => (t.zone = 'residential')),
  // A climb, for the funicular
  (w, at) => {
    for (let i = 4; i < DRAG; i++) w.tiles[at.y][at.x + i].elevation = 3;
  },
];

function line(w: WorldState, at: Coord, set: (t: Tile) => unknown): void {
  for (let i = 0; i < DRAG; i++) set(w.tiles[at.y][at.x + i]);
}

const times = (p: Spent, n: number): Spent => ({
  wood: Math.round(p.wood * n),
  stone: Math.round(p.stone * n),
  gold: Math.round(p.gold * n),
  faith: Math.round(p.faith * n),
  food: Math.round(p.food * n),
});
const plus = (a: Spent, b: Partial<Spent>): Spent => ({
  wood: a.wood + (b.wood ?? 0),
  stone: a.stone + (b.stone ?? 0),
  gold: a.gold + (b.gold ?? 0),
  faith: a.faith + (b.faith ?? 0),
  food: a.food + (b.food ?? 0),
});
const RESOURCES = ['wood', 'stone', 'gold', 'faith', 'food'] as const;
const atLeast = (a: Spent, b: Spent): boolean => RESOURCES.every((k) => a[k] >= b[k]);

/** Whether `spent` is what the badge's words say a drag of `coords` tiles, building `applied` things, costs. */
function fitsBadge(tool: ToolId, badge: string, price: Spent, spent: Spent, coords: number, applied: number): boolean {
  let counts = [1];
  if (badge.includes('/tile')) counts = [coords, applied];
  else if (badge.includes('/6 tiles')) counts = [Math.max(1, coords / 6)];
  else if (badge.includes('/ramp')) counts = [applied];
  const station = STRUCTURE_DEFS[tool === 'civ_funicular_line' ? 'funicular_station' : 'gondola_station'];
  const extra = badge.includes('+ stations')
    ? { wood: 2 * station.woodCost, stone: 2 * station.stoneCost, gold: 2 * station.goldCost }
    : {};
  return counts.some((n) => {
    const want = plus(times(price, n), extra);
    return badge.startsWith('from ') ? atLeast(spent, want) : JSON.stringify(spent) === JSON.stringify(want);
  });
}

function badgeFor(w: WorldState, tool: ToolId): string {
  const c = toolCostForState(tool, w);
  return c ? priceBadge(tool, c) : '';
}

describe('what the badge counts in', () => {
  it('every dragged build or terraform tool is charged in the unit its badge shows', { timeout: 240_000 }, () => {
    let w = flatWorld();
    nextSpot = 0;
    const wrong: string[] = [];
    const unbuilt: ToolId[] = [];
    const dragged = new Set<ToolId>();
    for (const def of Object.values(TOOL_DEFS)) {
      if (def.category !== 'decree' && def.category !== 'terraform') continue;
      // One building on several tiles is priced as a building. The beach brush and the Tram Avenue are drags.
      const oneClick = w.computeDragTiles(def.id, { x: 5, y: 5 }, { x: 5, y: 5 }).length;
      const building = def.category === 'decree' && (isSizableDecreeTool(def.id) || oneClick > 1);
      if (building && def.id !== 'paint_beach' && def.id !== 'civ_avenue_tram_corridor') continue;
      if (w.computeDragTiles(def.id, { x: 5, y: 5 }, { x: 5 + DRAG - 1, y: 5 }).length < 2) continue;

      let ok = false;
      for (const site of DRAG_SITES) {
        // The map only has room for so many spots: start a fresh one
        if (nextSpot > 380) {
          w = flatWorld();
          nextSpot = 0;
        }
        const at = spot();
        site(w, at);
        const coords = w.computeDragTiles(def.id, at, { x: at.x + DRAG - 1, y: at.y });
        const badge = badgeFor(w, def.id);
        const price = priced(w, def.id);
        const { spent, applied } = place(w, def.id, coords);
        // One tile alone cannot tell a price per tile from a price per drag
        if (applied < 2) continue;
        if (!fitsBadge(def.id, badge, price, spent, coords.length, applied)) {
          wrong.push(`${def.id}: badge "${badge}" but ${applied} built on ${coords.length} tiles took ${JSON.stringify(spent)}`);
        }
        dragged.add(def.id);
        ok = true;
        break;
      }
      if (!ok) unbuilt.push(def.id);
    }
    expect(wrong).toEqual([]);
    expect(unbuilt).toEqual([]);
    for (const t of ['civ_road', 'civ_wall', 'civ_gondola_line', 'civ_avenue_tram_corridor', 'paint_beach', 'raise_land']) {
      expect(dragged, t).toContain(t);
    }
    expect(dragged.size).toBeGreaterThan(30);
  });

  it('a Highway Ramp is priced per ramp: one click at a lane end builds two', () => {
    const w = flatWorld();
    const civ = w.getChosenCiv();
    civ.wood = civ.stone = civ.gold = STOCK;
    const plan = w.planCorridor({ tool: 'civ_highway', start: { x: 40, y: 44 }, end: { x: 50, y: 44 } });
    expect(w.applyCorridorPlan(plan, { tool: 'civ_highway' }).appliedCount).toBeGreaterThan(0);
    const badge = badgeFor(w, 'civ_highway_ramp');
    const price = priced(w, 'civ_highway_ramp');
    const { spent, applied } = place(w, 'civ_highway_ramp', [{ x: 39, y: 44 }]);
    expect(applied).toBe(2);
    expect(spent).toEqual(times(price, 2));
    expect(badge).toMatch(/\/ramp$/);
  });

  it('a Tram Avenue drag is priced per 6 tiles', () => {
    const w = flatWorld();
    const badge = badgeFor(w, 'civ_avenue_tram_corridor');
    const price = priced(w, 'civ_avenue_tram_corridor');
    const coords = w.computeDragTiles('civ_avenue_tram_corridor', { x: 30, y: 30 }, { x: 41, y: 30 });
    expect(coords).toHaveLength(12);
    expect(place(w, 'civ_avenue_tram_corridor', coords).spent).toEqual(times(price, 2));
    expect(badge).toMatch(/\/6 tiles$/);
  });

  it('a Big Dig Park Cap shows a starting price: digging the trench under a surface expressway is extra', () => {
    const w = flatWorld();
    const badge = badgeFor(w, 'civ_park_cap');
    const price = priced(w, 'civ_park_cap');
    for (let x = 30; x < 35; x++) {
      Object.assign(w.tiles[30][x], { structure: 'road', roadStyle: 'highway' });
      Object.assign(w.tiles[40][x], { structure: 'road', roadStyle: 'highway', sunkenHighway: true });
    }
    const along = (y: number): Coord[] => [30, 31, 32, 33, 34].map((x) => ({ x, y }));
    expect(place(w, 'civ_park_cap', along(40)).spent).toEqual(times(price, 5));
    const surface = place(w, 'civ_park_cap', along(30)).spent;
    expect(surface.gold).toBeGreaterThan(price.gold * 5);
    expect(badge).toMatch(/^from .*\/tile$/);
  });

  it('a gondola, cable car or funicular badge says the stations are on top', () => {
    const w = flatWorld();
    for (const tool of ['civ_gondola_line', 'civ_cable_car_line', 'civ_funicular_line'] as const) {
      expect(badgeFor(w, tool), tool).toMatch(/\/tile \+ stations$/);
    }
  });
});
