import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { computeRegionalCompetition } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { cloneWorkforceTiers, createDefaultDemographics, createDefaultWorkforce } from '../sim/workforce.ts';
import { EraId, MAP_SIZE, StructureType, Tile } from '../types.ts';
import { HudView } from '../ui/hud.ts';
import { ModalsController } from '../ui/modals.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

class FakeDomElement {
  public id: string;
  public innerHTML = '';
  public textContent = '';
  public value = '';
  public checked = false;
  public disabled = false;
  public hidden = false;
  public open = false;
  public className = '';
  public childElementCount = 0;
  public returnValue = '';
  public dataset: Record<string, string> = {};
  public attrs = new Map<string, string>();
  public children: FakeDomElement[] = [];
  public parentElement: FakeDomElement | null = null;
  public listeners = new Map<string, Array<(e: unknown) => void>>();
  public style = {
    width: '',
    background: '',
    borderColor: '',
    marginTop: '',
    flexWrap: '',
    gap: '',
    setProperty: () => {},
  };
  public classList = {
    contains: () => false,
    toggle: () => {},
    add: () => {},
    remove: () => {},
  };

  constructor(id: string) {
    this.id = id;
  }

  public showModal(): void {
    this.open = true;
  }
  public close(val?: string): void {
    this.open = false;
    if (val !== undefined) this.returnValue = val;
  }
  public setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  public getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  public hasAttribute(k: string): boolean {
    return this.attrs.has(k);
  }
  public removeAttribute(k: string): void {
    this.attrs.delete(k);
  }
  public appendChild(child: FakeDomElement): FakeDomElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  public insertBefore(child: FakeDomElement, _ref: FakeDomElement | null): FakeDomElement {
    return this.appendChild(child);
  }
  public addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  public dispatchEvent(type: string, eventObj: Record<string, unknown> = {}): void {
    const evt = { target: this, ...eventObj };
    let cur: FakeDomElement | null = this;
    while (cur) {
      const fns = cur.listeners.get(type) ?? [];
      for (const fn of fns) fn(evt);
      cur = cur.parentElement;
    }
  }
  public querySelectorAll(): FakeDomElement[] {
    return [];
  }
  public querySelector(): FakeDomElement | null {
    return null;
  }
  public closest(sel: string): FakeDomElement | null {
    if (sel === 'section' && this.id.endsWith('-section')) return this;
    return null;
  }
}

function withFakeDom<T>(fn: (getEl: (id: string) => FakeDomElement, elements: Map<string, FakeDomElement>) => T): T {
  const elements = new Map<string, FakeDomElement>();
  const getEl = (id: string): FakeDomElement => {
    let el = elements.get(id);
    if (!el) {
      el = new FakeDomElement(id);
      elements.set(id, el);
    }
    return el;
  };
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document: unknown }).document = {
    getElementById: (id: string) => getEl(id),
    createElement: (tag: string) => new FakeDomElement(`created-${tag}-${elements.size}`),
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  try {
    return fn(getEl, elements);
  } finally {
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document: unknown }).document = prevDoc;
  }
}

function clearArena(world: WorldState, civId: number | null = null): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 40;
      t.fertility = 65;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = civId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 1;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.isTunnel = false;
      t.historic = false;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.districtId = null;
      t.pollution = 0;
      t.crimeRisk = 0;
      t.wasteLoad = 0;
      t.plagueTimer = 0;
      t.transitCoverage = 0;
      t.landValue = 45;
      t.builtYear = world.paceYear;
      t.ruinArtifactSeed = undefined;
      t.excavated = undefined;
      t.eventSurgeLoad = undefined;
      t.roadConnected = true;
      t.watered = true;
      t.powered = true;
      t.missingUtility = 'none';
    }
  }
  world.units = [];
  world.transitLines = [];
  world.tradeRoutes = [];
  world.districts = [];
}

function setStruct(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  civId: number,
  era: EraId = 3,
  opts?: { districtId?: number | null; historic?: boolean }
): Tile {
  const fixed = getFixedMultiTileDims(st);
  const is2x2 = st === 'stadium' || st === 'opera_house' || st === 'botanical_dome';
  const w = fixed ? fixed.w : is2x2 ? 2 : 1;
  const h = fixed ? fixed.h : is2x2 ? 2 : 1;
  const def = STRUCTURE_DEFS[st];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.structureEra = era;
      t.level = 1;
      t.maxHp = def.maxHp;
      t.hp = def.maxHp;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.missingUtility = 'none';
      t.builtYear = world.paceYear;
      t.historic = opts?.historic ?? false;
      if (opts?.districtId !== undefined) t.districtId = opts.districtId;
      if (w > 1 || h > 1) {
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w, h };
      } else {
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
  }
  return world.tiles[oy][ox];
}

function makeButtonTarget(attrs: Record<string, string>, dataset: Record<string, string>) {
  return {
    dataset,
    closest(selector: string) {
      for (const attr of Object.keys(attrs)) {
        if (selector.includes(attr)) {
          return { dataset };
        }
      }
      return null;
    },
  };
}

describe('Wave 4 M3 UI Exposure, Advisors & Cross-System Integration', () => {
  it('HudView metricsKey reacts to R1/R2 mutations without advancing ticks and surfaces Census, Regional, and Inspector details', () => {
    withFakeDom((getEl) => {
      const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
      const civ = world.getChosenCiv();
      clearArena(world, civ.id);
      civ.era = 3;
      civ.population = 90;
      civ.residents = 90;
      civ.housingCap = 120;
      civ.capital = { x: 20, y: 20 };
      setStruct(world, 20, 20, 'town_hall', civ.id, 3);
      setStruct(world, 22, 20, 'road', civ.id, 3);
      setStruct(world, 23, 20, 'office_tower', civ.id, 3);
      setStruct(world, 25, 20, 'museum', civ.id, 3);
      setStruct(world, 28, 20, 'stadium', civ.id, 3);
      setStruct(world, 20, 24, 'ruins', civ.id, 1);
      setStruct(world, 18, 20, 'school', civ.id, 3);
      setStruct(world, 17, 20, 'academy', civ.id, 3);

      const dist = world.createDistrict(civ.id, 'Old Quarter');
      const houseTile = setStruct(world, 21, 22, 'house', civ.id, 3, { districtId: dist.id });
      world.tiles[22][20].eventSurgeLoad = 42;
      world.markAllRenderDirty();
      evaluateCitySystems(world);

      civ.workforce = {
        ...createDefaultWorkforce(90, 54),
        laborers: 34,
        artisans: 14,
        scholarsEngineers: 6,
        migratedArtisans: 6,
        migratedScholars: 2,
        highEraStaffingMult: 0.62,
        staffingBottlenecks: [
          {
            structure: 'office_tower',
            buildingCount: 1,
            requiredScholars: 10,
            assignedScholars: 6,
            requiredArtisans: 8,
            assignedArtisans: 6,
            staffingRatio: 0.62,
            bottlenecked: true,
          },
        ],
      };
      civ.demographics = {
        ...createDefaultDemographics(90),
        youth: 18,
        workingAge: 54,
        seniors: 18,
        youthSharePct: 20,
        workingSharePct: 60,
        seniorSharePct: 20,
        avgCohortAgeYears: 44.5,
        schoolDemandFactor: 0.82,
        seniorCareDemandFactor: 1.35,
        hospitalAccessPct: 48,
        parkAccessPct: 52,
        transitAccessPct: 40,
        pensionCostGold: 5.4,
        netPensionBalanceGold: -1.8,
        districtCohorts: [
          {
            districtId: dist.id,
            districtName: dist.name,
            population: 30,
            cohorts: { youth: 5, workingAge: 17, seniors: 8 },
            seniorSharePct: 27,
            avgCohortAgeYears: 47.2,
            schoolDemandFactor: 0.78,
            seniorCareDemandFactor: 1.42,
            hospitalAccessPct: 42,
            parkAccessPct: 50,
            transitAccessPct: 35,
          },
        ],
      };
      civ.migration = {
        brainDrainOut: 3,
        talentInflow: 1,
        netSkilledDelta: -2,
        pushScore: 52,
        pullScore: 28,
        drivers: ['high_tax', 'smog'],
      };
      civ.archaeology = {
        artifacts: [
          {
            id: 'art-s1',
            name: 'Solar Sundial Disc',
            theme: 'ancient_solar',
            source: 'ruins',
            discoveredTick: 1,
            slottedAt: { x: 25, y: 20, structure: 'museum' },
          },
          {
            id: 'art-s2',
            name: 'Aureate Astrolabe',
            theme: 'ancient_solar',
            source: 'tunnel',
            discoveredTick: 2,
            slottedAt: { x: 25, y: 20, structure: 'museum' },
          },
        ],
        slots: [
          {
            x: 25,
            y: 20,
            structure: 'museum',
            capacity: 3,
            slottedArtifactIds: ['art-s1', 'art-s2'],
            activeThemeSet: 'ancient_solar',
            setBonusActive: true,
            tourismBonus: 20,
            loreBonus: 6,
            faithBonus: 0,
            lvBonus: 12,
          },
        ],
        activeSetCount: 1,
        totalTourismBonus: 20,
        totalLoreBonus: 6,
        totalFaithBonus: 0,
      };
      civ.tourism = {
        visitorsTotal: 48,
        arrivalsByGateway: { ferry: 12, grandCentral: 18, highway: 10, airdock: 8 },
        culturalAppealScore: 68,
        curationSetCount: 1,
        heritageBoostMult: 1.25,
        leisureDistrictGold: 11.4,
        nightlifeGold: 6.2,
        totalTourismGold: 17.6,
        isNightlifeActive: true,
        crimeNightlifeDamping: 0.95,
        activeEventSurges: [
          {
            x: 28,
            y: 20,
            structure: 'stadium',
            phase: 'post_event_surge',
            ticksRemaining: 3,
            roadSurgeLoad: 42,
            transitRidershipBoost: 19,
          },
        ],
        eventTransitRidershipBoost: 19,
        eventSurgeCongestionTiles: 2,
      };

      const hud = new HudView();
      const savedTicks = world.totalTicks;
      const savedDirty = world.renderDirtyVersion;
      hud.updateMetrics(world);
      expect(getEl('city-census-panel').innerHTML).toContain('34L/14A/6S');
      expect(getEl('city-census-panel').innerHTML).toContain('48 (+17.6');
      expect(getEl('city-census-panel').innerHTML).toContain('2 (1 sets)');
      expect(getEl('city-census-panel').innerHTML).toContain(`Tax: <strong>${civ.taxRate ?? 9}%</strong>`);
      expect(getEl('regional-telemetry-mini').innerHTML).toContain('-2 drain');
      expect(getEl('regional-telemetry-mini').innerHTML).toContain('Tourism Gateways (48)');

      // Mutate R1/R2 state without advancing totalTicks or renderDirtyVersion -> metricsKey must refresh DOM
      civ.taxRate = 14;
      civ.archaeology.artifacts.push({
        id: 'art-s3',
        name: 'Helios Diadem',
        theme: 'ancient_solar',
        source: 'ruins',
        discoveredTick: 3,
      });
      civ.workforce.migratedScholars = 6;
      hud.updateMetrics(world);
      expect(world.totalTicks).toBe(savedTicks);
      expect(world.renderDirtyVersion).toBe(savedDirty);
      expect(getEl('city-census-panel').innerHTML).toContain('14%');
      expect(getEl('city-census-panel').innerHTML).toContain('3 (1 sets)');

      // Re-restore inspector fixtures (since getOracles in updateMetrics ran evaluateCitySystems on tiles)
      civ.workforce.staffingBottlenecks = [
        {
          structure: 'office_tower',
          buildingCount: 1,
          requiredScholars: 10,
          assignedScholars: 6,
          requiredArtisans: 8,
          assignedArtisans: 6,
          staffingRatio: 0.62,
          bottlenecked: true,
        },
      ];
      civ.demographics.districtCohorts = [
        {
          districtId: dist.id,
          districtName: dist.name,
          population: 30,
          cohorts: { youth: 5, workingAge: 17, seniors: 8 },
          seniorSharePct: 27,
          avgCohortAgeYears: 47.2,
          schoolDemandFactor: 0.78,
          seniorCareDemandFactor: 1.42,
          hospitalAccessPct: 42,
          parkAccessPct: 50,
          transitAccessPct: 35,
        },
      ];
      civ.tourism.activeEventSurges = [
        {
          x: 28,
          y: 20,
          structure: 'stadium',
          phase: 'post_event_surge',
          ticksRemaining: 3,
          roadSurgeLoad: 42,
          transitRidershipBoost: 19,
        },
      ];
      world.tiles[20][22].eventSurgeLoad = 42;

      // Test inspectorEl-only partial mock contract (spatialSupplyChain pattern)
      const partialInspectorEl = { innerHTML: '', textContent: '' };
      const partialHud = Object.assign(Object.create(HudView.prototype), {
        inspectorEl: partialInspectorEl,
      }) as HudView;

      partialHud.updateInspector(world.tiles[20][23], world, false);
      expect(partialInspectorEl.innerHTML).toContain('Skilled Staffing (62%)');
      expect(partialInspectorEl.innerHTML).toContain('Staffing Bottleneck');

      partialHud.updateInspector(houseTile, world, false);
      expect(partialInspectorEl.innerHTML).toContain('Cohort / Care');
      expect(partialInspectorEl.innerHTML).toContain('47.2y');

      // Secondary tile of 2x2 museum should resolve anchor curation slot
      partialHud.updateInspector(world.tiles[21][26], world, false);
      expect(partialInspectorEl.innerHTML).toContain('Curation (2/3)');
      expect(partialInspectorEl.innerHTML).toContain('Ancient Solar Set Bonus Active');

      partialHud.updateInspector(world.tiles[20][28], world, false);
      expect(partialInspectorEl.innerHTML).toContain('Post-Event Egress Surge');
      expect(partialInspectorEl.innerHTML).toContain('+19 riders');

      partialHud.updateInspector(world.tiles[20][22], world, false);
      expect(partialInspectorEl.innerHTML).toContain('+42% Event Surge');

      partialHud.updateInspector(world.tiles[24][20], world, false);
      expect(partialInspectorEl.innerHTML).toContain('Unexcavated Ancient Ruins');
      expect(partialInspectorEl.innerHTML).not.toContain('Road · Water · Power OK');
    });
  });

  it('ModalsController tolerates minimal stubs and supports interactive Museum/Cathedral curation clicks', () => {
    // 1) Minimal crisisToggles-style stub (no createElement, no closest)
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ = world.getChosenCiv();
    clearArena(world, civ.id);
    civ.era = 3;
    civ.capital = { x: 20, y: 20 };
    setStruct(world, 20, 20, 'town_hall', civ.id, 3);
    setStruct(world, 24, 20, 'museum', civ.id, 3);

    const minEls = new Map<string, Record<string, unknown>>();
    const makeMinEl = (id: string) => {
      let html = '';
      const el: Record<string, unknown> = {
        id,
        open: false,
        value: '',
        showModal() {
          el.open = true;
        },
        close() {
          el.open = false;
        },
        addEventListener() {},
        get innerHTML() {
          return html;
        },
        set innerHTML(v: string) {
          html = v;
        },
        querySelectorAll: () => [],
      };
      minEls.set(id, el);
      return el;
    };
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document: unknown }).document = {
      getElementById: (id: string) => minEls.get(id) ?? makeMinEl(id),
    };
    try {
      const minModals = new ModalsController({
        getState: () => world,
        replaceState: () => {},
        focusTile: () => {},
        onStateMutated: () => {},
        saveToLocalStorage: () => {},
        loadFromLocalStorage: () => false,
      });
      expect(() => minModals.openWorld()).not.toThrow();
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document: unknown }).document = prevDoc;
    }

    // 2) Full FakeDomElement test with interactive curation actions & bubbling dedup
    withFakeDom((getEl) => {
      for (let x = 20; x <= 24; x++) {
        setStruct(world, x, 21, 'road', civ.id, 3);
        world.tiles[21][x].hasBusStop = true;
      }
      setStruct(world, 20, 22, 'transit_depot', civ.id, 3);
      setStruct(world, 24, 22, 'transit_depot', civ.id, 3);
      setStruct(world, 22, 18, 'stadium', civ.id, 3);
      world.dayTime = 0.88;
      world.createTransitLine({
        civId: civ.id,
        mode: 'bus',
        from: { x: 20, y: 21 },
        to: { x: 24, y: 21 },
      });
      civ.archaeology = {
        artifacts: [
          {
            id: 'art-1',
            name: 'Solar Sundial Disc',
            theme: 'ancient_solar',
            source: 'ruins',
            discoveredTick: 1,
          },
          {
            id: 'art-2',
            name: 'Aureate Astrolabe',
            theme: 'ancient_solar',
            source: 'tunnel',
            discoveredTick: 2,
          },
          {
            id: 'art-3',
            name: 'Helios Diadem',
            theme: 'ancient_solar',
            source: 'ruins',
            discoveredTick: 3,
          },
        ],
        slots: [],
        activeSetCount: 0,
        totalTourismBonus: 0,
        totalLoreBonus: 0,
        totalFaithBonus: 0,
      };
      for (let t = 0; t < 8; t++) {
        world.stepWorldTick();
        if (world.transitLines.some((l) => (l.eventSurgeRiders ?? 0) > 0)) break;
      }

      const cityDialog = getEl('city-dialog');
      const tourismBody = getEl('city-tourism-curation-body');
      cityDialog.appendChild(tourismBody);

      let mutNotifications = 0;
      const modals = new ModalsController({
        getState: () => world,
        replaceState: () => {},
        focusTile: () => {},
        onStateMutated: () => {
          mutNotifications++;
        },
        saveToLocalStorage: () => {},
        loadFromLocalStorage: () => false,
      });

      modals.renderCityHall();
      modals.openPantheon();

      expect(getEl('city-workforce-body').innerHTML).toContain('3-Tier Workforce Pipeline');
      expect(getEl('city-workforce-body').innerHTML).toContain('Generational Cohorts &amp; Pensions');
      expect(getEl('city-transit-manager-body').innerHTML).toContain('surge');
      expect(getEl('pantheon-dialog-body').innerHTML).toContain('tourists');
      expect(tourismBody.innerHTML).toContain('Solar Sundial Disc');
      expect(tourismBody.innerHTML).toContain('data-curation-slot="art-1"');

      // Slot 1 & Slot 2 via bubbling click on city-tourism-curation-body (must only fire once per event)
      const slot1Target = makeButtonTarget(
        { 'data-curation-slot': 'art-1' },
        { curationSlot: 'art-1', slotX: '24', slotY: '20' }
      );
      tourismBody.dispatchEvent('click', { target: slot1Target });
      expect(mutNotifications).toBe(1);
      expect(civ.archaeology.artifacts.find((a) => a.id === 'art-1')?.slottedAt).toEqual({
        x: 24,
        y: 20,
        structure: 'museum',
      });

      const slot2Target = makeButtonTarget(
        { 'data-curation-slot': 'art-2' },
        { curationSlot: 'art-2', slotX: '24', slotY: '20' }
      );
      cityDialog.dispatchEvent('click', { target: slot2Target });
      expect(mutNotifications).toBe(2);
      expect(civ.archaeology.activeSetCount).toBe(1);
      expect(tourismBody.innerHTML).toContain('Ancient Solar Set Bonus');

      // Unslot art-1 via data-curation-unslot
      const unslotTarget = makeButtonTarget(
        { 'data-curation-unslot': 'art-1' },
        { curationUnslot: 'art-1' }
      );
      cityDialog.dispatchEvent('click', { target: unslotTarget });
      expect(mutNotifications).toBe(3);
      expect(civ.archaeology.artifacts.find((a) => a.id === 'art-1')?.slottedAt).toBeUndefined();

      // Auto-curate remaining artifacts via data-curation-auto
      const autoTarget = makeButtonTarget({ 'data-curation-auto': '1' }, { curationAuto: '1' });
      tourismBody.dispatchEvent('click', { target: autoTarget });
      expect(mutNotifications).toBe(4);
      expect(civ.archaeology.artifacts.every((a) => Boolean(a.slottedAt))).toBe(true);
    });
  });

  it('Advisors emit healthy reports on clean cities and actionable Wave 4 diagnostics under R1/R2 stress', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ = world.getChosenCiv();
    clearArena(world, civ.id);
    civ.era = 3;
    civ.population = 40;
    civ.residents = 40;
    civ.housingCap = 80;
    civ.capital = { x: 20, y: 20 };
    setStruct(world, 20, 20, 'town_hall', civ.id, 3);
    for (let x = 18; x <= 26; x++) setStruct(world, x, 21, 'road', civ.id, 3);
    setStruct(world, 18, 22, 'house', civ.id, 3);
    setStruct(world, 19, 22, 'house', civ.id, 3);
    setStruct(world, 22, 20, 'hospital', civ.id, 3);
    setStruct(world, 23, 20, 'park', civ.id, 3);
    world.markAllRenderDirty();
    evaluateCitySystems(world);

    const healthyReports = world.getOracles();
    expect(healthyReports.some((r) => r.id === 'marshal')).toBe(true);
    const healthyDemo = healthyReports.find((r) => r.id === 'demographics')!;
    const healthyTourism = healthyReports.find((r) => r.id === 'tourism')!;
    expect(healthyDemo.status).toBe('good');
    expect(healthyTourism.status).toBe('good');

    // Inject genuine R1+R2 stress via high taxRate, industrial smog, bottlenecked office_tower, aged Silverhaven district, uncurated artifact, and night crime
    world.paceYear = 55;
    world.autoCycleDay = false;
    world.dayTime = 0.92;
    const dist = world.createDistrict(civ.id, 'Silverhaven');
    civ.population = 85;
    civ.residents = 85;
    civ.housingCap = 100;
    civ.taxRate = 16;
    civ.budget = {
      ...(civ.budget ?? { roadsTransit: 100, firePolice: 100, educationHealth: 100, utilities: 100 }),
      firePolice: 50,
    };
    civ.ordinances.night_markets = true;
    civ.activeDeals = [{ id: 'grand_casino_strip', active: true, acceptedYear: world.paceYear }];
    setStruct(world, 25, 22, 'office_tower', civ.id, 3);
    setStruct(world, 26, 20, 'museum', civ.id, 3);
    setStruct(world, 24, 22, 'factory', civ.id, 3);
    setStruct(world, 25, 20, 'factory', civ.id, 3);
    for (let x = 26; x <= 42; x++) {
      setStruct(world, x, 21, 'road', civ.id, 3);
      if (x >= 33) {
        setStruct(world, x, 22, 'tavern', civ.id, 3);
        setStruct(world, x, 20, 'emporium', civ.id, 3);
      }
    }
    for (let dx = 0; dx < 4; dx++) {
      const agedHouse = setStruct(world, 50 + dx, 50, 'house', civ.id, 3, { districtId: dist.id });
      agedHouse.builtYear = 10;
    }
    civ.archaeology = {
      artifacts: [
        {
          id: 'art-uncurated',
          name: 'Dawn Obelisk Shard',
          theme: 'ancient_solar',
          source: 'ruins',
          discoveredTick: 4,
          originTile: { x: 26, y: 20 },
        },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };
    for (let i = 0; i < 4; i++) world.stepWorldTick();

    const stressedReports = world.getOracles();
    const stressedDemo = stressedReports.find((r) => r.id === 'demographics')!;
    const stressedTourism = stressedReports.find((r) => r.id === 'tourism')!;
    expect(stressedDemo.status).toBe('urgent');
    expect(stressedDemo.summary).toContain('Office Tower');
    expect(stressedDemo.details.join(' ')).toContain('Academy/University');
    expect(stressedDemo.details.join(' ')).toContain('lower Tax Rate');
    expect(stressedDemo.details.join(' ')).toContain('Silverhaven');
    expect(stressedDemo.focusTile).toEqual({ x: 25, y: 22 });

    expect(['warn', 'urgent']).toContain(stressedTourism.status);
    expect(stressedTourism.details.join(' ')).toContain('1 unslotted');
    expect(stressedTourism.details.join(' ')).toContain('Precinct Watch');
    expect(stressedTourism.focusTile).toEqual({ x: 26, y: 20 });
  });

  it('Workforce NaN/Infinity guard protects migratedScholars & migratedArtisans across evaluation and cloning', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ = world.getChosenCiv();
    clearArena(world, civ.id);
    civ.era = 3;
    civ.population = 45;
    civ.residents = 45;
    civ.housingCap = 70;
    civ.capital = { x: 20, y: 20 };
    setStruct(world, 20, 20, 'town_hall', civ.id, 3);
    setStruct(world, 21, 20, 'school', civ.id, 3);
    setStruct(world, 22, 20, 'university', civ.id, 3);

    civ.workforce = {
      ...createDefaultWorkforce(45, 27),
      migratedScholars: Number.NaN,
      migratedArtisans: Number.POSITIVE_INFINITY,
    };

    const cloned = cloneWorkforceTiers(civ.workforce)!;
    expect(cloned.migratedScholars).toBe(0);
    expect(cloned.migratedArtisans).toBe(0);
    const undefinedPreserved = cloneWorkforceTiers({ ...createDefaultWorkforce(20), migratedScholars: undefined, migratedArtisans: undefined })!;
    expect(undefinedPreserved.migratedScholars).toBeUndefined();
    expect(undefinedPreserved.migratedArtisans).toBeUndefined();

    world.markAllRenderDirty();
    const sys = evaluateCitySystems(world).get(civ.id)!;
    expect(Number.isFinite(sys.workforceTiers!.laborers)).toBe(true);
    expect(Number.isFinite(sys.workforceTiers!.artisans)).toBe(true);
    expect(Number.isFinite(sys.workforceTiers!.scholarsEngineers)).toBe(true);
    expect(civ.workforce.migratedScholars).toBe(0);
    expect(civ.workforce.migratedArtisans).toBe(0);
  });

  it('R1+R2 Cross-System Integration: curation + heritage quarter + nightlife + surges + snapshot/packed persistence', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ = world.getChosenCiv();
    clearArena(world, civ.id);
    civ.era = 3;
    civ.population = 80;
    civ.residents = 80;
    civ.housingCap = 120;
    civ.capital = { x: 20, y: 20 };
    world.autoCycleDay = false;
    world.dayTime = 0.92; // Nightlife active

    const dist = world.createDistrict(civ.id, 'Grand Promenade');
    dist.specialization = 'tourism_leisure';
    dist.policies.historicPreservation = true;
    civ.ordinances.night_markets = true;
    civ.activeDeals = [{ id: 'grand_casino_strip', active: true, acceptedYear: world.paceYear }];

    setStruct(world, 20, 20, 'town_hall', civ.id, 3, { districtId: dist.id });
    for (let x = 18; x <= 28; x++) setStruct(world, x, 21, 'road', civ.id, 3, { districtId: dist.id });
    for (let x = 18; x <= 24; x++) {
      setStruct(world, x, 22, 'house', civ.id, 3, { districtId: dist.id, historic: true });
    }
    setStruct(world, 22, 20, 'museum', civ.id, 3, { districtId: dist.id });
    setStruct(world, 25, 20, 'tavern', civ.id, 3, { districtId: dist.id });
    setStruct(world, 26, 20, 'emporium', civ.id, 3, { districtId: dist.id });
    setStruct(world, 27, 20, 'ferry_terminal', civ.id, 3, { districtId: dist.id });
    setStruct(world, 29, 20, 'stadium', civ.id, 3, { districtId: dist.id });
    setStruct(world, 28, 22, 'transit_depot', civ.id, 3, { districtId: dist.id });
    world.createTransitLine({
      civId: civ.id,
      mode: 'bus',
      from: { x: 28, y: 21 },
      to: { x: 18, y: 21 },
      schedule: 'night_owl',
    });

    // Give aging cohorts with pensions
    civ.demographics = {
      ...createDefaultDemographics(80),
      youth: 12,
      workingAge: 46,
      seniors: 22,
      youthSharePct: 15,
      workingSharePct: 58,
      seniorSharePct: 27,
      avgCohortAgeYears: 46,
    };

    civ.archaeology = {
      artifacts: [
        { id: 'c1', name: 'Solar Sundial Disc', theme: 'ancient_solar', source: 'ruins', discoveredTick: 1 },
        { id: 'c2', name: 'Aureate Astrolabe', theme: 'ancient_solar', source: 'ruins', discoveredTick: 2 },
        { id: 'c3', name: 'Helios Diadem', theme: 'ancient_solar', source: 'tunnel', discoveredTick: 3 },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };

    for (let i = 0; i < 4; i++) world.stepWorldTick();
    const beforeCurate = evaluateCitySystems(world).get(civ.id)!;
    const baseLv = world.tiles[20][23].landValue ?? 45;
    const baseGold = beforeCurate.tourism!.totalTourismGold;
    const baseDampedNightlife = beforeCurate.tourism!.nightlifeGold;
    const baseDamping = beforeCurate.tourism!.crimeNightlifeDamping;
    expect(baseDamping).toBeLessThan(1);

    // Curate 3 themed artifacts + clean up crime with police_station
    expect(world.autoCurateArtifacts(civ.id)).toBe(3);
    setStruct(world, 24, 20, 'police_station', civ.id, 3, { districtId: dist.id });
    setStruct(world, 27, 22, 'police_station', civ.id, 3, { districtId: dist.id });

    for (let i = 0; i < 6; i++) world.stepWorldTick();
    const afterSys = evaluateCitySystems(world).get(civ.id)!;
    expect(afterSys.archaeology!.activeSetCount).toBe(1);
    expect(afterSys.tourism!.totalTourismGold).toBeGreaterThan(baseGold);
    expect(afterSys.tourism!.crimeNightlifeDamping).toBeGreaterThan(baseDamping);
    expect(afterSys.tourism!.nightlifeGold).toBeGreaterThan(baseDampedNightlife);
    expect(afterSys.demographics!.pensionCostGold).toBeGreaterThan(0);
    expect(afterSys.tourism!.totalTourismGold).toBeGreaterThan(afterSys.demographics!.pensionCostGold);
    expect(world.tiles[20][23].landValue).toBeGreaterThan(baseLv);

    const comp = computeRegionalCompetition(world).get(civ.id)!;
    expect(comp.tourismSharePct).toBeGreaterThan(0);

    // Snapshot & packed serialization round-trip preserves R1+R2 + tile fields
    const snap = world.toSnapshot();
    const restored = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    restored.restoreFromSnapshot(snap);
    const rCiv = restored.getChosenCiv();
    expect(rCiv.archaeology?.activeSetCount).toBe(1);
    expect(rCiv.tourism?.totalTourismGold).toBeCloseTo(afterSys.tourism!.totalTourismGold, 2);
    expect(rCiv.demographics?.seniors).toBe(civ.demographics.seniors);
  });
});
