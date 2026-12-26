/**
 * Focused regression tests for bugs and polish fixes across Batches A-D
 * (Art Director + Game Developer review on review/art-and-dev-polish).
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { FollowCamController } from '../render/followCam.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, type Lot } from '../render3d/buildings/kit.ts';
import { marinaPontoons } from '../render3d/buildings/archetypes.ts';
import { PARK_ATTRACTION_BUILDERS } from '../render3d/buildings/parksAndAttractions.ts';
import { SEAPORT_BUILDERS } from '../render3d/buildings/seaportBuildings.ts';
import { CHUNK, WATER_Y } from '../render3d/coords3d.ts';
import { AVIATION_BEACON_EMIS } from '../render3d/materials3d.ts';
import { GradeShader } from '../render3d/renderer3d.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { WorldState } from '../sim/engine.ts';
import { stepCityMarket, createCityMarket, foodStoreCap } from '../sim/cityMarket.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { recordFreightDeliveryProfit, refreshExportContracts } from '../sim/exportContracts.ts';
import { stepSeaLevelTick } from '../sim/seaLevel.ts';
import { cachedSpectacleAvailability } from '../sim/spectacles.ts';
import { BLUEPRINT_VERSION, type Blueprint, type BlueprintCell } from '../sim/blueprints.ts';
import { blueprintThumbnailSvg } from '../ui/blueprintThumbnail.ts';
import type { CameraState, Tile } from '../types.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

function mkEmptyTiles(n = 16): Tile[][] {
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => ({
      x,
      y,
      elevation: 1,
      terrain: 'grass',
      structure: 'none',
      zone: 'none',
      level: 1,
      multiTileOrigin: null,
    }) as unknown as Tile)
  );
}

function mkLot(opts: { st?: Lot['st']; w?: number; h?: number; lit?: number; y0?: number; waterSides?: boolean[]; rot?: number } = {}) {
  const mk = (): GeoBatch => new GeoBatch().enableLod();
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const w = opts.w ?? 1;
  const h = opts.h ?? 1;
  const rot = opts.rot ?? 0;
  const tx = 6;
  const ty = 6;
  const tiles = mkEmptyTiles(16);
  const ww = opts.waterSides ?? [true, false, false, false];
  const f = new Frame(b, tx + w / 2, ty + h / 2, opts.y0 ?? WATER_Y + 0.26, rot);
  const lot: Lot = {
    t: tiles[ty][tx],
    st: opts.st ?? 'campsite',
    tx,
    ty,
    w,
    h,
    y0: opts.y0 ?? WATER_Y + 0.26,
    f,
    hu: (f.odd ? h : w) / 2,
    hv: (f.odd ? w : h) / 2,
    style: 'brick',
    theme: 'auto_era',
    level: 2,
    density: 2,
    era: 3,
    r: (salt: number) => ((salt * 37) % 97) / 97,
    tiles,
    state: undefined as never,
    waterSides: ww,
    waterWorld: ww,
    railSides: [false, false, false, false],
    railWorld: [false, false, false, false],
    lit: opts.lit ?? 0.8,
    abandoned: false,
    damaged: false,
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
  };
  return { lot, b };
}

describe('Art Director + Dev Review regressions (Batches A & B)', () => {
  it('GradeShader clamps negative channels immediately after contrast pivot', () => {
    const idxContrast = GradeShader.fragmentShader.indexOf('col = (col - 0.5) * (1.0 + uContrast) + 0.5;');
    const idxClamp = GradeShader.fragmentShader.indexOf('col = max(col, vec3(0.0));');
    expect(idxContrast).toBeGreaterThan(-1);
    expect(idxClamp).toBeGreaterThan(idxContrast);
    expect(idxClamp - idxContrast).toBeLessThan(80);
  });

  it('campsite waterfront dock emits submerged pilings below y=0 and marinaPontoons emits lit bollards in steady band', () => {
    const { lot: campLot, b: campB } = mkLot({ st: 'campsite', w: 2, h: 2, y0: 0, waterSides: [true, false, false, false] });
    PARK_ATTRACTION_BUILDERS.campsite(campLot);
    let minY = Infinity;
    for (let i = 1; i < campB.s.pos.length; i += 3) minY = Math.min(minY, campB.s.pos[i]);
    expect(minY).toBeLessThan(-0.1);

    const { lot: marinaLot, b: marinaB } = mkLot({ st: 'quay', w: 1, h: 1, lit: 0.8 });
    marinaPontoons(marinaLot, 0);
    expect(marinaB.e.emis.some((e) => e >= 2.7 && e <= 2.8)).toBe(true);

    const { lot: seaportLot, b: seaportB } = mkLot({ st: 'cruise_pier', w: 2, h: 1, lit: 0.8 });
    SEAPORT_BUILDERS.cruise_pier(seaportLot);
    const activeEmis = [...seaportB.e.emis];
    expect(activeEmis.every((e) => e >= 2.4)).toBe(true);
  });

  it('unpowered suspension bridges omit aviation beacons, powered bridges use AVIATION_BEACON_EMIS', () => {
    const row = 96;
    const x0 = 60;
    const paintBridge = (w: WorldState, powered: boolean): GeoBatch => {
      for (let y = row - 2; y <= row + 2; y++) {
        for (let x = x0 - 2; x <= x0 + 12; x++) {
          const t = w.tiles[y][x];
          resetTile(t);
          t.elevation = 0;
          t.terrain = 'water';
        }
      }
      for (const x of [x0 - 1, x0 + 8]) {
        const t = w.tiles[row][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'road';
        t.roadDir = 2;
        t.powered = powered;
      }
      for (let i = 0; i < 8; i++) {
        const t = w.tiles[row][x0 + i];
        t.structure = 'bridge';
        t.bridgeKind = 'suspension';
        t.bridgeGroupId = 3;
        t.roadDir = 2;
        t.powered = powered;
      }
      w.markAllRenderDirty();
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
      const ctx = ctxFor(w, mesh, Math.floor(x0 / CHUNK), Math.floor(row / CHUNK));
      buildRoadsChunk(ctx);
      return ctx.batches.emissive;
    };

    const w = new WorldState('living_pantheon', 123);
    const unlitEmis = paintBridge(w, false);
    expect(unlitEmis.emis.some((e) => e >= AVIATION_BEACON_EMIS - 0.1)).toBe(false);

    const litEmis = paintBridge(w, true);
    expect(litEmis.emis.some((e) => Math.abs(e - AVIATION_BEACON_EMIS) < 0.1)).toBe(true);
  });
});

describe('Game Dev Review regressions (Batches C & D)', () => {
  it('exportContracts guards NaN profits and keeps the newest 2 completed contracts', () => {
    const w = new WorldState('living_pantheon', 5);
    const civ = w.getChosenCiv();
    civ.gold = 1000;
    const contracts = refreshExportContracts(civ, 0);
    const tpl = contracts[0];
    contracts.push(
      { ...tpl, id: 'c-old', targetUnits: 1, deliveredUnits: 1, rewardGold: 10, tariffPerUnit: 0, status: 'completed' },
      { ...tpl, id: 'c-mid', targetUnits: 1, deliveredUnits: 1, rewardGold: 10, tariffPerUnit: 0, status: 'completed' },
      { ...tpl, id: 'c-new', targetUnits: 1, deliveredUnits: 1, rewardGold: 10, tariffPerUnit: 0, status: 'completed' }
    );
    const after = refreshExportContracts(civ, 1);
    const doneIds = after.filter((c) => c.status === 'completed').map((c) => c.id);
    expect(doneIds).toEqual(['c-mid', 'c-new']);

    recordFreightDeliveryProfit(civ, 'food', Number.NaN, Number.NaN);
    expect(Number.isFinite(civ.gold)).toBe(true);
    expect(Number.isFinite(civ.supplyProfits!.food)).toBe(true);
    expect(Number.isFinite(civ.supplyProfits!.totalDeliveredCount)).toBe(true);
  });

  it('demolishing the last modular seaport clears civ.seaport cleanly', () => {
    const w = new WorldState('living_pantheon', 9);
    const civ = w.getChosenCiv();
    civ.seaport = {
      tier: 1,
      complexCount: 1,
      cargoQuays: 1,
      gantryCranes: 0,
      railTransferYards: 0,
      containerYards: 0,
      cruisePiers: 0,
      exportCapacityBonus: 10,
      cruiseArrivalWeight: 0,
    };
    evaluateCitySystems(w);
    expect(civ.seaport.cargoQuays).toBe(0);
    expect(civ.seaport.complexCount).toBe(0);
  });

  it('seaLevel handles paceYearTicks = 0 without Infinity and cityMarket caps negative pop & storage', () => {
    const w = new WorldState('living_pantheon', 11);
    w.seaLevelCm = 20;
    const savedPace = w.paceYearTicks;
    (w as { paceYearTicks: number }).paceYearTicks = 0;
    const rep = stepSeaLevelTick(w, false);
    expect(Number.isFinite(rep.cmPerPaceYear)).toBe(true);
    expect(rep.yearsToNextStage === undefined || Number.isFinite(rep.yearsToNextStage)).toBe(true);
    (w as { paceYearTicks: number }).paceYearTicks = savedPace;

    const civ = w.getChosenCiv();
    civ.population = -50;
    civ.food = 10_000;
    civ.cityMarket = createCityMarket(-100);
    stepCityMarket({ chosenCivId: civ.id, infiniteMana: false, totalTicks: 0 }, civ, { granaries: 0, warehouses: 0, eaten: 5, linked: true, billPerTick: 0 });
    expect(civ.cityMarket.foodSold).toBeGreaterThanOrEqual(0);

    civ.population = 10;
    civ.food = 0;
    civ.gold = 5000;
    const cap = foodStoreCap(civ.population, 0, 0);
    stepCityMarket({ chosenCivId: civ.id, infiniteMana: false, totalTicks: 0 }, civ, { granaries: 0, warehouses: 0, eaten: 1000, linked: true, billPerTick: 0 });
    expect(civ.food).toBeLessThanOrEqual(cap);
  });

  it('cachedSpectacleAvailability reflects dayTime changes within the same tick', () => {
    const w = new WorldState('living_pantheon', 14);
    const civ = w.getChosenCiv();
    civ.gold = 1000;
    const cap = civ.capital ?? { x: 40, y: 40 };
    w.dayTime = 0.45;
    const dayRes = cachedSpectacleAvailability(w, civ.id, 'drone_show', cap.x, cap.y);
    w.dayTime = 0.92;
    const nightRes = cachedSpectacleAvailability(w, civ.id, 'drone_show', cap.x, cap.y);
    expect(dayRes.ok).toBe(false);
    if (!dayRes.ok && !nightRes.ok) {
      expect(nightRes.reason).not.toBe(dayRes.reason);
    }
  });

  it('blueprintThumbnailSvg preserves majority green zone cells on dense 64x64 coarse blocks', () => {
    const cells: BlueprintCell[] = [];
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        cells.push(
          x % 2 === 0 && y % 2 === 0
            ? { dx: x, dy: y, road: { style: 'street', level: 1 } }
            : { dx: x, dy: y, zone: { category: 'residential', density: 1 } }
        );
      }
    }
    const bp: Blueprint = { version: BLUEPRINT_VERSION, id: 'dense64', name: 'Dense', width: 64, height: 64, cells };
    const svg = blueprintThumbnailSvg(bp);
    expect(svg).toContain('#3d7a4a');
  });

  it('FollowCamController freezes procedural tracking when rideDt === 0 (paused / photo mode)', () => {
    const fc = new FollowCamController();
    let trackerCalls = 0;
    fc.setProceduralTracker(() => {
      trackerCalls++;
      return { x: 12, y: 0, z: 12 };
    });
    fc.followProcedural({ kind: 'car', x: 10, y: 0, z: 10 });
    const cam: CameraState = { x: 10, y: 10, zoom: 1.5, rotation: 0 };
    const state = { chosenCivId: 1, units: [], transitLines: [] } as never;
    fc.updateCamera(cam, state, 0.05, 0);
    expect(trackerCalls).toBe(0);
    expect(fc.procedural!.ageSec).toBe(0);
  });
});
