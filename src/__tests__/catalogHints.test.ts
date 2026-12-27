/**
 * Architecture Catalog build hints (U9): every design says how to get it at the player's age - what to build, whether
 * a district style or a bigger lot is needed, or that the game has stopped drawing it - and Arm Tool picks the tool.
 * No DOM library here, so the dialog is a stub.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { getLandmarkUnlockStatus, STRUCTURE_DEFS } from '../sim/constants.ts';
import { DISTRICT_THEME_DEFS } from '../sim/districts.ts';
import { WorldState } from '../sim/engine.ts';
import { getToolMinEra, getToolStructureType } from '../sim/smartTools.ts';
import { REUSE_TARGETS } from '../sim/cleanTech/adaptiveReuse.ts';
import { styleEraFor, tileStyleEra } from '../render/styleEra.ts';
import { buildDesignCatalog, canLotRedesign, describeLotDesign, lotNeededFor, scanSeenDesignCoords, type DesignEntry } from '../render3d/buildings/designCatalog.ts';
import { describeExplicitWorldStyleBuilding } from '../render3d/buildings/worldStyles.ts';
import { openArchitectureCatalog } from '../ui/architectureCatalog.ts';
import { ageForStyleEra, buildHintFor, firstAgeOf, toolForStructure } from '../ui/catalogHints.ts';
import type { Coord, StructureType, Tile, ToolId } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const at = (age: number) => ({ age, toolFor: toolForStructure });
const entry = (p: Partial<DesignEntry>): DesignEntry => ({ label: 'Test Design', detail: '', group: 'Homes & housing', structures: ['house'], minEra: 1, ...p });
const reuse = new Set<StructureType>(REUSE_TARGETS);

const readIndexHtml = async (): Promise<string> => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  return fsMod.readFileSync(`${decodeURIComponent(new URL('../../', import.meta.url).pathname)}index.html`, 'utf8');
};

/** The 22 pack buildings (docs/features/endgame-and-building-packs.md) and the naturist campground. */
const PACK_BUILDINGS: StructureType[] = [
  'neighborhood_clinic', 'medical_research_center', 'emergency_ops_center', 'fire_aviation_base', 'police_hq',
  'ski_resort', 'thermal_spa', 'hilltop_observatory', 'broadcast_tower', 'embassy', 'convention_center',
  'vineyard', 'orchard', 'fishery_cannery', 'vertical_farm', 'desalination_plant', 'tidal_surge_barrier', 'fusion_reactor',
  'cinema', 'aquatics_center', 'public_bathhouse', 'botanical_conservatory', 'naturist_camp',
];

describe('catalog build hints', () => {
  beforeAll(async () => {
    await preloadAllCatalogPacks();
  });
  it('age label matches the styles each age draws', () => {
    const looks = [1, 2, 3].map((age) => {
      const out = new Set<number>();
      for (let a = 0; a < 40; a++) for (let b = 0; b < 40; b++) out.add(styleEraFor(age, a, b));
      return [...out];
    });
    for (const e of buildDesignCatalog()) {
      const first = [1, 2, 3].find(
        (age) => looks[age - 1].some((l) => l >= e.minEra && l <= (e.maxEra ?? 5)) && e.structures.some((st) => STRUCTURE_DEFS[st].minEra <= age)
      );
      expect(firstAgeOf(e), e.label).toBe(first);
    }
    expect([1, 2, 3, 4, 5].map(ageForStyleEra)).toEqual([1, 2, 2, 3, 3]);
  });

  it('an unlocked unseen design offers a tool that places it', async () => {
    const html = await readIndexHtml();
    const beyondReach = new Set<string>();
    for (const e of buildDesignCatalog()) {
      for (const age of [1, 2, 3]) {
        const hint = buildHintFor(e, at(age));
        const where = `${e.label} at age ${age}: ${hint.text}`;
        const stopped = age > ageForStyleEra(e.maxEra ?? 5);
        const locked = age < firstAgeOf(e);
        if (hint.text.startsWith('Nothing you can place')) {
          expect(hint.tool, where).toBeNull();
          beyondReach.add(e.label);
          continue;
        }
        if (stopped || locked) {
          expect(hint.tool, where).toBeNull();
          continue;
        }
        const tool = hint.tool!;
        expect(tool, where).toBeTruthy();
        expect(getToolMinEra(tool), where).toBeLessThanOrEqual(age);
        expect(html, where).toContain(`data-tool="${tool}"`);
        if (e.structures.every((st) => reuse.has(st))) {
          expect(tool, where).toBe('civ_adapt_reuse');
          expect(hint.text, where).toContain('Adapt Old Building');
        } else {
          expect(e.structures, where).toContain(getToolStructureType(tool));
          expect(hint.text, where).toContain(STRUCTURE_DEFS[getToolStructureType(tool)!].label);
        }
      }
    }
    // one look needs a 2x2 town hall, and town halls are always one tile: it says so rather than send the player to build
    expect([...beyondReach]).toEqual(['Gothic five-tower town hall']);
  });

  it('city-style designs name the district style', () => {
    const themed = buildDesignCatalog().filter((e) => e.group === 'City styles');
    expect(themed.length).toBeGreaterThan(500);
    const unreachable: string[] = [];
    const needs = { any: 0, big: 0, level3: 0 };
    for (const e of themed) {
      const hint = buildHintFor(e, at(3));
      expect(hint.text, e.label).toContain(`“${DISTRICT_THEME_DEFS[e.theme!].label}”`);
      expect(hint.text, e.label).toContain('City Hall > Civic & Social');
      // every building the hint can name really draws this design inside such a district, on the lot the hint asks for
      const need = lotNeededFor(e);
      needs[need]++;
      expect(hint.text.includes('2×2'), e.label).toBe(need === 'big');
      expect(hint.text.includes('level 3'), e.label).toBe(need === 'level3');
      const [size, level] = need === 'big' ? [2, 1] : need === 'level3' ? [1, 3] : [1, 1];
      for (const st of e.structures) {
        let found = false;
        for (let y = 0; y < 90 && !found; y++) {
          for (let x = 0; x < 90 && !found; x++) {
            found = describeExplicitWorldStyleBuilding(st, x, y, size, size, level, e.theme!, 0)?.label === e.label;
          }
        }
        if (!found) unreachable.push(`${e.label} on ${st} (${need})`);
      }
    }
    expect(unreachable).toEqual([]);
    // most are drawn on any new building; some towers only on tall ones
    expect(needs.any).toBeGreaterThan(400);
    expect(needs.big).toBeGreaterThan(0);
    expect(needs.level3).toBeGreaterThan(0);
  });

  it('designs that stop appearing say so', () => {
    const old = entry({ maxEra: 3 });
    expect(buildHintFor(old, at(3))).toEqual({ text: 'Buildings put up now no longer take this look: it stopped after Age II.', tool: null });
    expect(buildHintFor(old, at(2)).text).toContain('before Age III');
    expect(buildHintFor(old, at(2)).tool).toBe('civ_house');
    expect(buildDesignCatalog().some((e) => e.maxEra !== undefined && e.maxEra < 4)).toBe(true);

    // a look only some quarters of an age draw
    expect(buildHintFor(entry({ minEra: 3, maxEra: 3 }), at(2)).text).toContain('Only some neighbourhoods');
    expect(buildHintFor(entry({ minEra: 5 }), at(3)).text).toContain('Only some neighbourhoods');
    expect(buildHintFor(entry({}), at(2)).text).not.toContain('Only some neighbourhoods');

    // not there yet
    const late = buildHintFor(entry({ minEra: 5 }), at(1));
    expect(late).toMatchObject({ tool: null, lockedUntilAge: 3 });
    expect(late.text).toBe(`Reach Age III, then build a ${STRUCTURE_DEFS.house.label}. Only some neighbourhoods get this look, so try more than one spot.`);
    const loft = buildHintFor(entry({ structures: ['loft_apartments'] }), at(1));
    expect(loft).toMatchObject({ tool: null, lockedUntilAge: 2 });
    expect(loft.text).toContain('Adapt Old Building');

    // sandbox: a later building can go up now
    expect(buildHintFor(entry({ structures: ['opera_house'], minEra: 1 }), { ...at(1), freeBuild: true }).tool).toBe('civ_opera');
    // a landmark whose condition is not met says what it is
    const blocked = buildHintFor(entry({ structures: ['mayors_manor'] }), { ...at(2), blockedFor: () => 'Requires 80+ Population (now 12/80)' });
    expect(blocked.tool).toBeNull();
    expect(blocked.text).toContain('Requires 80+ Population (now 12/80)');
    // wide designs need a bigger lot
    expect(buildHintFor(entry({ structures: ['warehouse'], minArea: 4 }), at(3)).text).toContain('at least 2×2 tiles');
    expect(buildHintFor(entry({ structures: ['museum'], minArea: 4 }), at(3)).text).not.toContain('2×2');
  });

  it('pack buildings are in the catalog, grouped and hinted', () => {
    const catalog = buildDesignCatalog();
    for (const st of PACK_BUILDINGS) {
      const e = catalog.find((d) => d.structures.includes(st));
      expect(e, st).toBeDefined();
      expect(e!.label).toBe(STRUCTURE_DEFS[st].label);
      expect(e!.detail, st).not.toBe('');
      expect(buildHintFor(e!, at(3)).tool, st).toBe(`civ_${st}`);
    }
  });

  it('a finished pack building counts as seen', () => {
    const w = new WorldState('living_pantheon', 8101);
    const t: Tile = w.tiles[20][20];
    Object.assign(t, { structure: 'cinema', ownerCivId: w.chosenCivId, buildProgress: 100, multiTileOrigin: null, multiTileSize: null });
    expect(scanSeenDesignCoords(w.tiles, w.chosenCivId, () => 'auto_era', 2).get('Cinema Multiplex')).toContainEqual({ x: 20, y: 20 });
  });
});

describe('catalog cards', () => {
  afterEach(() => vi.unstubAllGlobals());

  function openCatalog(w: WorldState, onArm?: (tool: ToolId) => void) {
    const parts: Record<string, { innerHTML: string; value: string }> = {
      '#ac-grid': { innerHTML: '', value: '' },
      '#ac-note': { innerHTML: '', value: '' },
      '#ac-search-input': { innerHTML: '', value: '' },
    };
    const log: string[] = [];
    const dlg = {
      open: false,
      innerHTML: '',
      onclick: null as ((e: unknown) => void) | null,
      setAttribute() {},
      getAttribute: () => null,
      addEventListener() {},
      querySelector: (sel: string) => parts[sel] ?? null,
      querySelectorAll: () => [],
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
        log.push('close');
      },
    };
    vi.stubGlobal('HTMLDialogElement', class {});
    vi.stubGlobal('document', { createElement: () => dlg, body: { appendChild() {}, contains: () => false }, activeElement: { blur: () => log.push('blur') } });
    openArchitectureCatalog(w, undefined, onArm);
    const cards = () => parts['#ac-grid'].innerHTML.split('</li>').filter(Boolean);
    return { dlg, log, cards, shell: () => dlg.innerHTML, note: () => parts['#ac-note'].innerHTML };
  }

  it('every card is in a filter group, and unseen cards say how to get the design', () => {
    const w = new WorldState('living_pantheon', 8101);
    const c = openCatalog(w, () => {});
    const chips = [...c.shell().matchAll(/data-ac-group="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    for (const e of buildDesignCatalog()) expect(chips, e.label).toContain(e.group);
    const cards = c.cards();
    expect(cards).toHaveLength(buildDesignCatalog().length);
    for (const card of cards) {
      if (card.includes('ac-card locked')) expect(card).toMatch(/<p class="ac-hint">[^<]+<\/p>/);
      else expect(card).not.toContain('ac-hint');
    }
    expect(c.note()).toContain('Reroll');
    expect(c.note()).not.toContain('themed district');
  });

  it('Arm Tool arms and closes the catalog', () => {
    const w = new WorldState('living_pantheon', 8101);
    const armed: ToolId[] = [];
    let log: string[] = [];
    const c = openCatalog(w, (tool) => {
      armed.push(tool);
      log.push(`arm:${tool}`);
    });
    log = c.log;
    expect(c.dlg.open).toBe(true);
    const button = /<button type="button" class="ac-arm" data-ac-arm="([^"]+)">([^<]+)<\/button>/.exec(c.cards().join(''))!;
    expect(button[2]).toContain('Arm Tool: ');
    c.dlg.onclick!({ target: { closest: (sel: string) => (sel === '[data-ac-arm]' ? { dataset: { acArm: button[1] } } : null) } });
    expect(armed).toEqual([button[1]]);
    expect(c.dlg.open).toBe(false);
    // closed first, focus dropped (so a key press is not taken by the button that opened the catalog), then armed
    expect(c.log).toEqual(['close', 'blur', `arm:${button[1]}`]);

    // without a way to arm, no button is offered
    expect(openCatalog(w).cards().join('')).not.toContain('data-ac-arm');
  });
});

describe('hints the player can follow', () => {
  beforeAll(async () => {
    await preloadAllCatalogPacks();
  });
  afterEach(() => vi.unstubAllGlobals());

  /** A sandbox (Inf. Mana) city at Age I on flat, dry, empty ground. */
  function sandbox(): WorldState {
    const w = new WorldState('living_pantheon', 8101);
    w.infiniteMana = true;
    w.units = [];
    w.getChosenCiv().era = 1;
    for (let y = 20; y < 70; y++) {
      for (let x = 20; x < 70; x++) {
        resetTile(w.tiles[y][x]);
        w.tiles[y][x].ownerCivId = w.chosenCivId;
      }
    }
    return w;
  }

  const design = (label: string): DesignEntry => buildDesignCatalog().find((e) => e.label === label)!;
  const ctxOf = (w: WorldState) => ({ age: w.getChosenCiv().era, toolFor: toolForStructure, freeBuild: w.infiniteMana });

  /**
   * The first empty spot where a `size`×`size` `st` of `age` is drawn as `label` (null: its plain look). A named design
   * only goes on some lots, so a test has to look for one.
   */
  function spotDrawing(w: WorldState, st: StructureType, label: string | null, age: number, size = 1): Coord {
    // every third tile first; then every tile, since a draw over a pool of three repeats every third tile
    for (const step of [3, 1]) {
      for (let y = 24; y < 64; y += step) {
        for (let x = 24; x < 64; x += step) {
          if (w.tiles[y][x].structure !== 'none') continue;
          const d = describeLotDesign(st, w.tiles, x, y, size, size, tileStyleEra(age, x, y), 1, 'auto_era', 0);
          if ((d?.label ?? null) === label) return { x, y };
        }
      }
    }
    throw new Error(`no spot draws ${st} as ${label} in age ${age}`);
  }

  function build(w: WorldState, tool: ToolId, at: Coord): Tile {
    const res = w.applyToolToTiles(tool, w.computeDragTiles(tool, at, at));
    expect(res.appliedCount, res.reason).toBeGreaterThan(0);
    return w.tiles[at.y][at.x];
  }

  const shows = (w: WorldState, label: string): boolean =>
    scanSeenDesignCoords(w.tiles, w.chosenCivId, () => 'auto_era', w.getChosenCiv().era).has(label);

  it('in a sandbox at Age I, a later-age look asks for the age first: a building is drawn in the age it went up', () => {
    const w = sandbox();
    const dome = design('Domed gilded opera house');
    expect(ageForStyleEra(dome.minEra)).toBe(2);
    // put up now, it takes the city's Age I however late opera houses normally come: no dome, even on a spot for one
    expect(build(w, 'civ_opera', spotDrawing(w, 'opera_house', dome.label, 2, 2)).structureEra).toBe(1);
    expect(shows(w, dome.label)).toBe(false);
    const now = buildHintFor(dome, ctxOf(w));
    expect(now).toMatchObject({ tool: null, lockedUntilAge: 2 });
    expect(now.text).toMatch(/^Reach Age II, then build a Grand Opera House\./);

    // followed, it gives the look
    w.getChosenCiv().era = 2;
    const then = buildHintFor(dome, ctxOf(w));
    expect(then.tool).toBe('civ_opera');
    expect(build(w, then.tool!, spotDrawing(w, 'opera_house', dome.label, 2, 2)).structureEra).toBe(2);
    expect(shows(w, dome.label)).toBe(true);
  });

  it('adapting an old building takes the new building’s age, so a sandbox can get its looks at Age I', () => {
    const w = sandbox();
    const at = { x: 30, y: 30 };
    build(w, 'civ_warehouse', at).buildProgress = 100;
    w.activeReuseTarget = 'loft_apartments';
    expect(build(w, 'civ_adapt_reuse', at).structureEra).toBe(2);
  });

  it('no armed hint would put its building up too early for the look', () => {
    const wrong: string[] = [];
    for (const age of [1, 2, 3]) {
      for (const e of buildDesignCatalog()) {
        const hint = buildHintFor(e, { age, toolFor: toolForStructure, freeBuild: true });
        if (!hint.tool) continue;
        // as the two tests above show: the city's age, or at least the new building's for an adapted one
        const stamp = hint.tool === 'civ_adapt_reuse' ? Math.max(age, STRUCTURE_DEFS[e.structures[0]].minEra) : age;
        const drawn = [1, 2, 3, 4, 5].some((l) => ageForStyleEra(l) === stamp && l >= e.minEra && l <= (e.maxEra ?? 5));
        if (!drawn) wrong.push(`${e.label} at Age ${age}: ${hint.text}`);
      }
    }
    expect(wrong.length, wrong.slice(0, 3).join('\n')).toBe(0);
  });

  /** The hint and Arm Tool button on a design's card, or null when the card shows the design as seen. */
  function cardHint(w: WorldState, label: string): { text: string; armed: boolean } | null {
    const parts: Record<string, { innerHTML: string; value: string }> = { '#ac-grid': { innerHTML: '', value: '' } };
    const dlg = { open: false, innerHTML: '', setAttribute() {}, getAttribute: () => null, addEventListener() {}, querySelector: (sel: string) => parts[sel] ?? null, querySelectorAll: () => [], showModal() {}, close() {} };
    vi.stubGlobal('HTMLDialogElement', class {});
    vi.stubGlobal('document', { createElement: () => dlg, body: { appendChild() {}, contains: () => false } });
    openArchitectureCatalog(w, undefined, () => {});
    const card = parts['#ac-grid'].innerHTML.split('</li>').find((c) => c.includes(`${label}</strong>`))!;
    const text = /<p class="ac-hint">([^<]*)<\/p>/.exec(card)?.[1];
    return text === undefined ? null : { text, armed: card.includes('data-ac-arm') };
  }

  /** Whether the building card offers Pick on this lot (main.ts's rule). */
  const hasPick = (w: WorldState, t: Tile): boolean =>
    canLotRedesign(t.structure, w.tiles, t.x, t.y, t.multiTileSize?.w ?? 1, t.multiTileSize?.h ?? 1, tileStyleEra(t.structureEra, t.x, t.y), t.level, 'auto_era', 0);

  const TEMPLE = 'Temple exchange ringed by columns';
  const BRICK = 'Brick exchange with a clock tower';
  const MANOR = 'Clapboard porch manor';

  function demolish(w: WorldState, t: Tile): void {
    expect(w.applyToolToTiles('smite_clear', [{ x: t.x, y: t.y }]).appliedCount).toBeGreaterThan(0);
  }

  it('a landmark with no Pick button is not told to use it, and the advice works', () => {
    const w = sandbox();
    w.getChosenCiv().era = 2;
    const first = build(w, 'civ_exchange', spotDrawing(w, 'stock_exchange', TEMPLE, 2));
    expect(shows(w, TEMPLE)).toBe(true);
    expect(hasPick(w, first)).toBe(false);
    const hint = cardHint(w, BRICK)!;
    expect(hint.text).not.toContain('Pick');
    expect(hint.text).toContain('demolish it first, then build it again on another spot');
    expect(hint.armed).toBe(false);

    demolish(w, first);
    expect(cardHint(w, BRICK)!.armed).toBe(true);
    build(w, 'civ_exchange', spotDrawing(w, 'stock_exchange', BRICK, 2));
    expect(shows(w, BRICK)).toBe(true);
  });

  it('before saying to demolish a landmark, it says what building it again would take', () => {
    const w = sandbox();
    w.getChosenCiv().era = 2;
    build(w, 'civ_exchange', spotDrawing(w, 'stock_exchange', TEMPLE, 2));
    // out of the sandbox and short of gold: a new exchange could not be built now
    w.infiniteMana = false;
    w.getChosenCiv().gold = 0;
    const gate = getLandmarkUnlockStatus(w, w.getChosenCiv(), 'stock_exchange');
    expect(gate.unlocked).toBe(false);
    const hint = cardHint(w, BRICK)!;
    expect(hint.text).toContain('demolish it first');
    expect(hint.text).toContain(gate.reason);
  });

  it('a manor, which only ever has one look, is never told to use Pick', () => {
    const w = sandbox();
    w.getChosenCiv().era = 2;
    // most spots give a manor its plain look, and there is no Pick button to change that
    const plain = build(w, 'civ_manor', spotDrawing(w, 'mayors_manor', null, 2));
    expect(hasPick(w, plain)).toBe(false);
    const hint = cardHint(w, MANOR)!;
    expect(hint.text).not.toContain('Pick');
    expect(hint.text).toContain('demolish it first, then build it again on another spot');

    demolish(w, plain);
    const porch = build(w, 'civ_manor', spotDrawing(w, 'mayors_manor', MANOR, 2));
    expect(cardHint(w, MANOR)).toBeNull();

    // one still going up shows the look when it is done: nothing to demolish
    porch.buildProgress = 40;
    w.renderDirtyVersion++;
    const building = cardHint(w, MANOR)!;
    expect(building.text).toContain('takes this look when it is finished');
    expect(building.text).not.toContain('demolish');
  });

  it('a landmark that does have the look under Pick says to use it', () => {
    const w = sandbox();
    w.getChosenCiv().era = 3;
    const bourse = build(w, 'civ_exchange', spotDrawing(w, 'stock_exchange', 'Columned stock exchange', 3));
    expect(hasPick(w, bourse)).toBe(true);
    for (const label of [BRICK, TEMPLE]) expect(cardHint(w, label)!.text, label).toContain('select it and use 📋 Pick');
  });

  it('buildings that have to stand by water say so', () => {
    const coastal: StructureType[] = ['desalination_plant', 'ferry_terminal', 'fishery_cannery', 'lighthouse', 'tidal_surge_barrier'];
    for (const st of coastal) {
      const w = sandbox();
      w.getChosenCiv().era = 3;
      const hint = buildHintFor(buildDesignCatalog().find((e) => e.structures.includes(st))!, ctxOf(w));
      expect(hint.text, st).toMatch(/beside .*water/);
      // the rule the text stands for: refused inland, accepted on the bank
      const at = { x: 40, y: 40 };
      expect(w.applyToolToTiles(hint.tool!, w.computeDragTiles(hint.tool!, at, at)).appliedCount, `${st} inland`).toBe(0);
      for (let y = 30; y < 55; y++) Object.assign(w.tiles[y][39], { elevation: 0, terrain: 'water' });
      build(w, hint.tool!, at);
    }
    expect(buildHintFor(design('Domed gilded opera house'), at(3)).text).not.toContain('water');
  });
});
