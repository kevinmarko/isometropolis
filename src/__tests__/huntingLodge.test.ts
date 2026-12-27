/**
 * [feat-resource-deposits-fish-game] The Hunting Lodge can be placed. It is a normal 1x1 Age I structure (14 wood, 4 stone,
 * no gold) with its own toolbar button, jobs and census count. This file covers placement only (the herd is in
 * huntingHerd.test.ts, the hunter in hunterUnit.test.ts). It is never allowed to erase a coal seam or an oil field:
 * `isReservedDeposit` does not guard every building, so the lodge is refused on a seam or a field by every path that
 * can place a structure.
 *
 * The lot paths (a dragged lot, and its preview) are covered by huntingLodgeLotPaths.test.ts, which forces the tool into
 * them. Small hand-made arenas on a `living_pantheon` world, as in oilRefinery.test.ts.
 */
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import hudSrc from '../ui/hud.ts?raw';
// @ts-ignore vite ?raw imports
import indexHtml from '../../index.html?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { MULTI_TICK_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { resolvePreviewStructure } from '../render/sprites.ts';
import { accumulateStructureCount, createEmptyCounts, stepCivilizationsTick } from '../sim/civAi.ts';
import { jobsProvidedBy } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getFixedMultiTileDims, getStructureZoneCategory, isMultiTile2x2, isSizableDecreeTool } from '../sim/constants.ts';
import { PACKED_TILE_BYTES, WorldState } from '../sim/engine.ts';
import { HUNTING_LODGE_ON_COAL_SEAM_MESSAGE, HUNTING_LODGE_ON_OIL_FIELD_MESSAGE } from '../sim/mineSites.ts';
import { captureBlueprint, isCopyableStructure } from '../sim/blueprints.ts';
import { ALL_SMART_TOOLS, getSmartCategoryForTool, getToolMinEra, searchTools } from '../sim/smartTools.ts';
import type { Civilization, Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const SEED = 2026;
const A0 = 30;
const A1 = 70;
const HALL = 50;
const TOOL = 'civ_hunting_lodge' as const;

/** A flat, empty, owned arena for the player in Age I with a finished town hall, paying real costs (no Sandbox). */
function arena(rivals = false): { w: WorldState; me: Civilization } {
  const w = cachedWorldFromKey(`lp:${SEED}:r=${rivals}`, () => new WorldState('living_pantheon', SEED, false, { rivals }));
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = me.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.districtId = null;
    }
  }
  const hall = w.tiles[HALL][HALL];
  hall.structure = 'town_hall';
  hall.hp = hall.maxHp = 500;
  me.capital = { x: HALL, y: HALL };
  me.cities = [{ x: HALL, y: HALL }];
  me.era = 1;
  me.wood = 200;
  me.stone = 200;
  me.gold = 50;
  return { w, me };
}

/** Place a lodge with the decree at (x, y) and return its tile; `finished` completes the build. */
function lodge(w: WorldState, x: number, y: number, finished = true): Tile {
  expect(w.applyToolToTiles(TOOL, [{ x, y }]).appliedCount).toBe(1);
  const t = w.tiles[y][x];
  expect(t.structure).toBe('hunting_lodge');
  if (finished) t.buildProgress = 100;
  return t;
}

const stock = (me: Civilization): { wood: number; stone: number; gold: number } => ({ wood: me.wood, stone: me.stone, gold: me.gold });

describe('the Hunting Lodge building', () => {
  it('is an Age I building with a tool that costs 14 wood and 4 stone and no gold', () => {
    const def = STRUCTURE_DEFS.hunting_lodge;
    expect(def.label).toBe('Hunting Lodge');
    expect([def.woodCost, def.stoneCost, def.goldCost, def.maxHp, def.housing]).toEqual([14, 4, 0, 120, 0]);
    expect(def.minEra).toBe(1);
    expect(def.territoryRadius).toBe(3);
    expect(def.summary).toBe('Sends a hunter after deer nearby and keeps a small herd around it. The more open woods and meadow around it, the more game.');
    // 1x1: not a lot tool, no fixed footprint
    expect(getFixedMultiTileDims('hunting_lodge')).toBeNull();
    expect(isMultiTile2x2('hunting_lodge')).toBe(false);
    expect(isSizableDecreeTool(TOOL)).toBe(false);

    const tool = TOOL_DEFS[TOOL];
    expect(tool.category).toBe('decree');
    expect(tool.label).toBe('Decree: Hunting Lodge');
    expect([tool.woodCost, tool.stoneCost, tool.goldCost, tool.faithCost]).toEqual([14, 4, 0, 0]);
    expect(getToolMinEra(TOOL)).toBe(1);
    expect(ALL_SMART_TOOLS).toContain(TOOL);
    expect(getSmartCategoryForTool(TOOL)).toBe('zones');
    // found by the words a player would type
    for (const word of ['hunt', 'deer', 'game', 'meat', 'lodge', 'cabin']) {
      expect(searchTools(word).map((h) => h.tool), word).toContain(TOOL);
    }
  });

  it('works like a small timber building: same zone category and jobs as a lumber mill', () => {
    expect(getStructureZoneCategory('hunting_lodge')).toBe(getStructureZoneCategory('lumber_camp'));
    expect(getStructureZoneCategory('hunting_lodge')).toBe('industrial');
    expect(jobsProvidedBy('hunting_lodge', 1)).toBe(jobsProvidedBy('lumber_camp', 1));
    expect(jobsProvidedBy('hunting_lodge', 1)).toBeGreaterThan(0);
  });

  it('is placed in Age I for 14 wood and 4 stone, and a poor city is told what it lacks', () => {
    const { w, me } = arena();
    const before = stock(me);
    const out = w.applyToolToTiles(TOOL, [{ x: 40, y: 40 }]);
    expect(out.appliedCount).toBe(1);
    const t = w.tiles[40][40];
    expect(t.structure).toBe('hunting_lodge');
    expect(t.ownerCivId).toBe(me.id);
    expect(t.maxHp).toBe(120);
    expect(t.zone).toBe('industrial');
    expect({ wood: before.wood - me.wood, stone: before.stone - me.stone, gold: before.gold - me.gold }).toEqual({ wood: 14, stone: 4, gold: 0 });

    const poor = arena();
    poor.me.wood = 13;
    const refused = poor.w.applyToolToTiles(TOOL, [{ x: 40, y: 40 }]);
    expect(refused.appliedCount).toBe(0);
    expect(refused.reason).toMatch(/14🪵 4🪨 0🪙/);
    expect(poor.w.tiles[40][40].structure).toBe('none');
  });

  it('the preview prices a lodge on open ground and counts its jobs', () => {
    const { w } = arena();
    const p = w.previewToolDetails(TOOL, [{ x: 40, y: 40 }]);
    expect(p.validTiles).toBe(1);
    expect([p.woodCost, p.stoneCost, p.goldCost]).toEqual([14, 4, 0]);
    expect(p.jobsDelta).toBe(jobsProvidedBy('hunting_lodge', 1));
    expect(p.label).toBe('Hunting Lodge');
  });

  it('can be placed on bare grass and on forest', () => {
    const { w } = arena();
    expect(w.tiles[40][40].terrain).toBe('grass');
    w.tiles[42][40].terrain = 'forest';
    expect(lodge(w, 40, 40).structure).toBe('hunting_lodge');
    expect(lodge(w, 40, 42).structure).toBe('hunting_lodge');
    // the preview ghost agrees on both
    expect(resolvePreviewStructure(w, TOOL, w.tiles[40][44])).toBe('hunting_lodge');
    expect(resolvePreviewStructure(w, TOOL, w.tiles[42][40])).toBe('hunting_lodge');
  });
});

describe('the lodge never erases a deposit, by any path that can place a structure', () => {
  const TONS = 500;
  const KINDS = [
    { node: 'coal', message: HUNTING_LODGE_ON_COAL_SEAM_MESSAGE, what: 'a coal seam' },
    { node: 'oil', message: HUNTING_LODGE_ON_OIL_FIELD_MESSAGE, what: 'an oil field' },
  ] as const;

  /** Lay a deposit on the bare arena tile at (x, y). */
  function deposit(w: WorldState, x: number, y: number, node: 'oil' | 'coal'): Tile {
    const t = w.tiles[y][x];
    t.resourceNode = node;
    t.resourceAmount = TONS;
    return t;
  }

  const untouched = (t: Tile, node: 'oil' | 'coal'): void => {
    expect(t.structure).toBe('none');
    expect(t.zone).toBe('none');
    expect(t.resourceNode).toBe(node);
    expect(t.resourceAmount).toBe(TONS);
  };

  it('the two messages are plain: they say what it is and where the lodge goes', () => {
    for (const m of [HUNTING_LODGE_ON_COAL_SEAM_MESSAGE, HUNTING_LODGE_ON_OIL_FIELD_MESSAGE]) {
      expect(m).toContain('Hunting Lodge');
      expect(m).toContain('beside it');
      expect(m).not.toMatch(/_|undefined|NaN|civ_|Refinery/);
    }
    expect(HUNTING_LODGE_ON_COAL_SEAM_MESSAGE).toMatch(/coal seam/);
    expect(HUNTING_LODGE_ON_OIL_FIELD_MESSAGE).toMatch(/oil field/);
  });

  for (const k of KINDS) {
    describe(`on ${k.what}`, () => {
      it('the decree tool refuses it: the message says why, the deposit stays and nothing is spent', () => {
        const { w, me } = arena();
        const d = deposit(w, 40, 40, k.node);
        const before = stock(me);
        const out = w.applyToolToTiles(TOOL, [{ x: 40, y: 40 }]);
        expect(out.appliedCount).toBe(0);
        expect(out.reason).toBe(k.message);
        untouched(d, k.node);
        expect(stock(me)).toEqual(before);
      });

      it('the decree tool refuses it in the Sandbox too', () => {
        const { w } = arena();
        w.infiniteMana = true;
        const d = deposit(w, 40, 40, k.node);
        const out = w.applyToolToTiles(TOOL, [{ x: 40, y: 40 }]);
        expect(out.appliedCount).toBe(0);
        expect(out.reason).toBe(k.message);
        untouched(d, k.node);
      });

      it('the preview tells the player before they click, and the ghost shows nothing to place', () => {
        const { w } = arena();
        const d = deposit(w, 40, 40, k.node);
        const preview = w.previewToolDetails(TOOL, [{ x: 40, y: 40 }]);
        expect(preview.validTiles).toBe(0);
        expect(preview.label).toBe(k.message);
        expect(preview.woodCost + preview.stoneCost + preview.goldCost).toBe(0);
        expect(resolvePreviewStructure(w, TOOL, d)).toBe('none');
        untouched(d, k.node);
      });

      it('a drag across it builds nothing at all, not even on the bare tiles around the deposit', () => {
        const { w, me } = arena();
        const d = deposit(w, 41, 40, k.node);
        const before = stock(me);
        const drag = [{ x: 40, y: 40 }, { x: 41, y: 40 }, { x: 42, y: 40 }];
        const out = w.applyToolToTiles(TOOL, drag);
        expect(out.appliedCount).toBe(0);
        expect(out.reason).toBe(k.message);
        expect(w.tiles[40][40].structure).toBe('none');
        expect(w.tiles[40][42].structure).toBe('none');
        untouched(d, k.node);
        expect(stock(me)).toEqual(before);
        // the drag preview says the same
        expect(w.previewToolDetails(TOOL, drag).label).toBe(k.message);
      });

      it('a block-shaped drag with the deposit in a corner builds nothing either', () => {
        const { w } = arena();
        const d = deposit(w, 41, 41, k.node);
        const block = [{ x: 40, y: 40 }, { x: 41, y: 40 }, { x: 40, y: 41 }, { x: 41, y: 41 }];
        const out = w.applyToolToTiles(TOOL, block);
        expect(out.appliedCount).toBe(0);
        expect(out.reason).toBe(k.message);
        for (const c of block) expect(w.tiles[c.y][c.x].structure).toBe('none');
        untouched(d, k.node);
      });

      it('stands on bare ground beside it, and the deposit can still be worked afterwards', () => {
        const { w } = arena();
        const d = deposit(w, 40, 40, k.node);
        const t = lodge(w, 41, 40);
        expect(t.resourceNode).toBe('none');
        untouched(d, k.node);
        w.getChosenCiv().era = 2; // the Oil Derrick is an Age II building
        const work = k.node === 'coal' ? 'civ_coal_mine' : 'civ_oil_derrick';
        expect(w.applyToolToTiles(work, [{ x: 40, y: 40 }]).appliedCount).toBe(1);
        expect(d.resourceNode).toBe(k.node);
      });
    });
  }

  it('a blueprint never stamps a lodge (stamps place through the build tools), and never turns one into a zone', () => {
    const { w, me } = arena();
    const t = lodge(w, 40, 40);
    expect(t.zone).toBe('industrial');
    expect(isCopyableStructure('hunting_lodge')).toBe(false);
    const road = w.tiles[40][41];
    road.structure = 'road';
    road.roadStyle = 'cobble';
    const res = captureBlueprint(w, { x: 40, y: 40, w: 2, h: 1 }, me.id, { id: 'bp', name: 'bp' });
    expect(res.ok).toBe(true);
    const cells = res.blueprint?.cells ?? [];
    expect(cells.some((c) => c.building?.id === 'hunting_lodge')).toBe(false);
    // not quietly turned into an industrial zone that would grow something else either
    expect(cells.some((c) => c.zone !== undefined)).toBe(false);
    expect(res.skipped.some((n) => /resource camps/.test(n.reason))).toBe(true);
  });

  it('the two deposit helpers the placement code reads (depositRefusal, resolveDecreeStructure) refuse a lodge on a coal seam and allow bare ground', () => {
    // Only what those two helpers answer is pinned here. That the single-tile decree, the drag and the preview paths act
    // on the answer is the tests above; the lot paths, which a real drag of this 1x1 tool never takes, are in
    // huntingLodgeLotPaths.test.ts.
    const { w } = arena();
    const d = deposit(w, 40, 40, 'coal');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const refusal = (w as any).depositRefusal(TOOL, [{ x: 40, y: 40 }]) as string | null;
    expect(refusal).toBe(HUNTING_LODGE_ON_COAL_SEAM_MESSAGE);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((w as any).depositRefusal(TOOL, [{ x: 41, y: 40 }])).toBeNull();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((w as any).resolveDecreeStructure(TOOL, d)).toBe('none');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((w as any).resolveDecreeStructure(TOOL, w.tiles[40][41])).toBe('hunting_lodge');
  });
});

describe('the census', () => {
  it('a finished lodge is counted by the census; a half-built one is not', () => {
    expect(createEmptyCounts().huntingLodges).toBe(0);
    const { w } = arena();
    const done = lodge(w, 40, 40, false);
    expect(done.buildProgress).toBeLessThan(100); // a fresh decree starts a build
    const stat = createEmptyCounts();
    accumulateStructureCount(w, stat, done);
    expect(stat.huntingLodges).toBe(0);

    done.buildProgress = 99;
    accumulateStructureCount(w, stat, done);
    expect(stat.huntingLodges).toBe(0);

    done.buildProgress = 100;
    accumulateStructureCount(w, stat, done);
    expect(stat.huntingLodges).toBe(1);

    const second = lodge(w, 44, 40);
    accumulateStructureCount(w, stat, second);
    expect(stat.huntingLodges).toBe(2);

    // other buildings leave it alone
    const farm = w.tiles[44][44];
    farm.structure = 'farm';
    const other = createEmptyCounts();
    accumulateStructureCount(w, other, farm);
    expect(other.huntingLodges).toBe(0);
  });
});

/* ------------------------------------------------------------------------------------------ */
/* Who builds a lodge: the source scan                                                          */
/* ------------------------------------------------------------------------------------------ */
const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
interface FsLike {
  readFileSync(p: string, enc: string): string;
  readdirSync(p: string, opts: { recursive: boolean }): string[];
}

/** The lodge as it is written in source: its structure id, and its decree tool id (which contains the first). */
const LODGE_IDS = /civ_hunting_lodge|hunting_lodge/;
const LODGE_TOOL_ID = /civ_hunting_lodge/;
/** A wider net for the AI's own pick tables, which may also key a lodge by a camel-case name such as `huntingLodge`. */
const LODGE_ANY_SPELLING = /hunting[_ ]?lodge/i;

/**
 * Where a lodge may be named in the sim, and why. Since Phase 4, computer rival civs also build and operate Hunting
 * Lodges (parity with the player), while the player's decree tool id `civ_hunting_lodge` remains strictly in toolbar /
 * engine placement files.
 */
const MAY_NAME_THE_LODGE: Readonly<Record<string, string>> = {
  'src/sim/constants.ts': 'defines it: the structure and tool definitions, and its zone category',
  'src/sim/engine.ts': "the player's placement (decree, drag, preview, deposit refusal, lot paths) and its slot in the save format",
  'src/sim/world/toolApply.ts': "the player's decree application delegated from WorldState.applyToolInner",
  'src/sim/world/toolPreview.ts': 'decree preview, drag tiles, deposit refusal and lot paths delegated from WorldState',
  'src/sim/world/placementValidation.ts': 'decree and multi-tile placement checks delegated from WorldState',
  'src/sim/citySystems.ts': 'counts the jobs it gives',
  'src/sim/smartTools.ts': "the player's toolbar: its category, age gate and search words",
  'src/sim/blueprints.ts': 'refuses to copy it into a blueprint',
  'src/sim/civAi.ts': 'counts finished lodges and lets living civs build hunting lodges in woodland sites',
  'src/sim/ai/aiSpendingAndMilitary.ts': 'AI build wishlist extracted from civAi.ts',
  'src/sim/ai/aiLeisureBuilds.ts': 'AI leisure builds extracted from civAi.ts',
  'src/sim/ai/civEconomy.ts': 'counts finished lodges for civ economy breakdowns',
  'src/sim/ai/siteScoring.ts': 'evaluates woodland site suitability for rival hunting lodges',
  'src/sim/hunting.ts': 'manages wildlife herds around finished hunting lodges for living civs',
  'src/sim/units.ts': 'steps hunters from finished lodges to nearby wildlife and back',
  'src/sim/foodSources.ts': 'folds hunting and fishing rates and makes room for boats/hunters on living civs',
};
/** Of those, only these may spell out the decree tool id: a tool is something the player presses. */
const MAY_NAME_THE_LODGE_TOOL: readonly string[] = [
  'src/sim/constants.ts',
  'src/sim/constants/tools.ts',
  'src/sim/engine.ts',
  'src/sim/world/toolApply.ts',
  'src/sim/world/toolPreview.ts',
  'src/sim/smartTools.ts',
];

/**
 * What an AI civ builds is chosen in civAi.ts by these functions and tables.
 */
const AI_PICK_CODE = [
  'pickArchetypeForZone', 'isArchetypeValidForZoneTier', 'diversifyZoneOptions', 'weightedPick', 'processZonesForCiv',
  'runBusinessTurnover', 'rebuildClosedLot', 'chooseAiBuild', 'pickAiWasteBuild', 'pickAiWaterBuild',
  'findBuildSiteForCiv', 'siteSharedScore', 'placeAiStructure', 'stepAiLeisureBuild', 'chooseReservePiece',
  'chooseWaterfrontPiece', 'AI_GROWTH_CFG', 'AI_HOME_KINDS', 'AI_LEISURE_KINDS', 'AI_LEISURE_SET', 'UPGRADABLE_STRUCTURES',
] as const;

/** The paths (`src/sim/...`) of the files in `files` whose text matches `re`. */
function filesMatching(files: ReadonlyMap<string, string>, re: RegExp): string[] {
  return [...files].filter(([, src]) => re.test(src)).map(([rel]) => rel).sort();
}

/** The text of the top-level function or const `name` in `src` (to its closing brace or bracket in column 0), or null. */
function topLevelDeclaration(src: string, name: string): string | null {
  const lines = src.split('\n');
  const head = new RegExp(`^(?:export )?(?:async )?(?:function\\*? |const |let )${name}\\b`);
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return null;
  const isFunction = /\bfunction\b/.test(lines[start]);
  if (!isFunction && lines[start].trimEnd().endsWith(';')) return lines[start];
  const close = isFunction ? /^}/ : /^[\]}]/;
  const end = lines.findIndex((l, i) => i > start && close.test(l));
  return lines.slice(start, end < 0 ? lines.length : end + 1).join('\n');
}

/** Which of the named AI pick declarations in `civAiSrc` are missing, and which of the rest name a lodge. */
function scanPickCode(civAiSrc: string, names: readonly string[]): { missing: string[]; naming: string[] } {
  const missing: string[] = [];
  const naming: string[] = [];
  for (const name of names) {
    const body = topLevelDeclaration(civAiSrc, name);
    if (body === null) missing.push(name);
    else if (LODGE_ANY_SPELLING.test(body)) naming.push(name);
  }
  return { missing, naming };
}

describe('who builds a lodge', () => {
  const RIVAL_TICKS = 60;
  let sim = new Map<string, string>();

  beforeAll(async () => {
    const fs = (await import('node:fs' as string)) as FsLike;
    const dir = `${REPO_ROOT}src/sim`;
    sim = new Map(
      fs
        .readdirSync(dir, { recursive: true })
        .map((f) => String(f))
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts'))
        .map((f): [string, string] => [`src/sim/${f}`, fs.readFileSync(`${dir}/${f}`, 'utf8')])
    );
  });

  it('the scan reads the whole sim and sees the lodge where it is defined and placed', () => {
    expect(sim.size).toBeGreaterThan(80);
    const named = filesMatching(sim, LODGE_IDS);
    expect(named).toEqual(expect.arrayContaining(['src/sim/constants.ts', 'src/sim/world/toolApply.ts', 'src/sim/ai/aiSpendingAndMilitary.ts', 'src/sim/hunting.ts']));
  });

  it('only the toolbar files name the player tool id civ_hunting_lodge', () => {
    const strayTools = filesMatching(sim, LODGE_TOOL_ID).filter((f) => !MAY_NAME_THE_LODGE_TOOL.includes(f));
    expect(strayTools).toEqual([]);
  });

  it('AI pick lists include hunting_lodge in chooseAiBuild & siteSharedScore while keeping all AI pick declarations intact', () => {
    const civAi = [
      sim.get('src/sim/civAi.ts') ?? '',
      sim.get('src/sim/ai/aiSpendingAndMilitary.ts') ?? '',
      sim.get('src/sim/ai/aiLeisureBuilds.ts') ?? '',
      sim.get('src/sim/ai/aiGrowthConfig.ts') ?? '',
      sim.get('src/sim/ai/zoneDemand.ts') ?? '',
      sim.get('src/sim/ai/zoneGrowth.ts') ?? '',
      sim.get('src/sim/ai/siteScoring.ts') ?? '',
      sim.get('src/sim/ai/civEconomy.ts') ?? '',
    ].join('\n');
    const { missing, naming } = scanPickCode(civAi, AI_PICK_CODE);
    expect(missing).toEqual([]);
    expect(naming).toEqual(expect.arrayContaining(['chooseAiBuild', 'siteSharedScore']));
    expect(civAi).not.toMatch(LODGE_TOOL_ID);
    expect(Object.keys(MAY_NAME_THE_LODGE).length).toBeGreaterThan(0);
  });

  it('the scan catches what it is meant to catch (self-check on made-up sources)', () => {
    const files = new Map([
      ['src/sim/constants.ts', "hunting_lodge: { type: 'hunting_lodge' }, civ_hunting_lodge: {}"],
      ['src/sim/aiNaval.ts', "const roll = pickInd(r, [['dock', 0.4], ['hunting_lodge', 0.1]]);"],
      ['src/sim/units.ts', 'for (const u of units) step(u);'],
    ]);
    expect(filesMatching(files, LODGE_IDS)).toEqual(['src/sim/aiNaval.ts', 'src/sim/constants.ts']);
    expect(filesMatching(files, LODGE_TOOL_ID)).toEqual(['src/sim/constants.ts']);

    const civAi = [
      'const AI_TARGETS = {',
      '  huntingLodge: { popPer: 600, max: 2 },',
      '};',
      "const AI_HOME_KINDS: readonly StructureType[] = ['house', 'townhouse'];",
      'export function chooseAiBuild(',
      '  ctx: WorldContext',
      '): StructureType | null {',
      "  pick('lumber_camp', have('lumber_camp', stat.mills) < 3);",
      '  return null;',
      '}',
      'export function weightedPick(roll: number): StructureType {',
      "  return roll < 0.5 ? 'farm' : 'hunting_lodge';",
      '}',
      'export function accumulateStructureCount(c: CivStructureCounts, t: Tile): void {',
      "  if (t.structure === 'hunting_lodge') c.huntingLodges++;",
      '}',
    ].join('\n');
    const names = ['AI_TARGETS', 'AI_HOME_KINDS', 'chooseAiBuild', 'weightedPick', 'noSuchThing'];
    expect(scanPickCode(civAi, names)).toEqual({ missing: ['noSuchThing'], naming: ['AI_TARGETS', 'weightedPick'] });
  });

  it('computer civs can build rival hunting lodges alongside other buildings', async () => {
    const w = cachedWorldFromKey(`lp:${SEED}:r=true`, () => new WorldState('living_pantheon', SEED, false, { rivals: true }));
    const rivals = w.civs.filter((c) => c.id !== w.chosenCivId);
    expect(rivals.length).toBeGreaterThan(0);
    for (const c of rivals) {
      c.gold = 5000;
      c.wood = 5000;
      c.stone = 5000;
      c.food = 500;
    }
    const scan = (): { rivalBuildings: number } => {
      let rivalBuildings = 0;
      for (const row of w.tiles) {
        for (const t of row) {
          if (t.ownerCivId !== null && t.ownerCivId !== w.chosenCivId && t.structure !== 'none') rivalBuildings++;
        }
      }
      return { rivalBuildings };
    };
    const before = scan();
    for (let i = 0; i < RIVAL_TICKS; i++) {
      stepCivilizationsTick(w);
      await yieldToEventLoop(); // keep worker RPC alive through 60-tick rival run (support/eventLoop.ts)
    }
    const after = scan();
    expect(after.rivalBuildings).toBeGreaterThan(before.rivalBuildings);
  }, MULTI_TICK_SIM_TIMEOUT_MS);
});

describe('saves and the toolbar', () => {
  it('save round trip keeps a lodge', () => {
    const { w } = arena();
    const t = lodge(w, 40, 40);
    t.hp = 90;
    const refinery = w.tiles[44][40];
    refinery.structure = 'refinery';

    const loaded = WorldState.deserialize(w.serialize());
    const back = loaded.tiles[40][40];
    expect(back.structure).toBe('hunting_lodge');
    expect(back.buildProgress).toBe(100);
    expect(back.hp).toBe(90);
    expect(back.zone).toBe('industrial');
    expect(loaded.tiles[44][40].structure).toBe('refinery');

    const snapCopy = cachedWorldFromKey(`lp:${SEED}:r=false`, () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
    snapCopy.restoreFromSnapshot(w.toSnapshot());
    expect(snapCopy.tiles[40][40].structure).toBe('hunting_lodge');
  });

  it('is saved in a new slot after the Refinery, so every older save loads as before', () => {
    const { w } = arena();
    lodge(w, 40, 40);
    w.tiles[44][40].structure = 'refinery';
    const payload = JSON.parse(w.serialize()) as {
      mapSize: number;
      packedTiles: string;
      tileExtras: Array<[number, Record<string, unknown>]>;
    };
    const raw = atob(payload.packedTiles);
    const slot = (x: number, y: number): number => raw.charCodeAt((y * payload.mapSize + x) * PACKED_TILE_BYTES + 6);
    // The on-disk numbers stay as literals: the list is append-only, so a reorder or an insert must fail here.
    expect(slot(40, 44)).toBe(184); // refinery, the last structure before the lodge
    expect(slot(40, 40)).toBe(185); // hunting_lodge, appended
    const extras = payload.tileExtras.find(([i]) => i === 40 * payload.mapSize + 40)?.[1];
    expect(extras?.su).toBeUndefined(); // packed, not spelled out
  });

  it('the lodge button sits with the other food buildings in index.html and is never hidden', () => {
    const buttons = [...(indexHtml as string).matchAll(/<button[^>]*data-tool="civ_hunting_lodge"[^>]*>/g)];
    expect(buttons).toHaveLength(1);
    expect(buttons[0][0]).not.toMatch(/\bhidden\b/);
    // right beside the Farm, in the same toolbar group (no group or drawer ends between them)
    const farm = (indexHtml as string).indexOf('data-tool="civ_farm"');
    const lodgeAt = (indexHtml as string).indexOf('data-tool="civ_hunting_lodge"');
    expect(farm).toBeGreaterThan(0);
    expect(lodgeAt).toBeGreaterThan(farm);
    expect((indexHtml as string).slice(farm, lodgeAt)).not.toMatch(/<\/div>|<details|<\/details>/);
    // the title says what it does, in plain words
    expect(buttons[0][0]).toMatch(/title="Hunting Lodge: /);
    // nothing in the HUD hides or locks it: it is an Age I building for every city
    expect(hudSrc).not.toMatch(/civ_hunting_lodge/);
  });
});
