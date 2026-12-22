import { beforeAll, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { centerCameraOnTile } from '../render/isoMath.ts';
import { renderWorld } from '../render/sprites.ts';
import { computeFloodTileLayout } from '../render3d/floodWater.ts';
import { landValueColor, pollutionColor } from '../render3d/overlays3d.ts';
import { getMinimapColor, setLandValueSubMode } from '../render/minimap.ts';
import { isRotatableBuildingTool } from '../sim/constants.ts';
import { evaluateThemeParkSynergy, themeParkSynergyInspectorText, type ThemeParkLotInfo } from '../sim/themeParkSynergy.ts';
import { createMiniParkRuntime, createPresetGrid, exportMiniParkData, stepMiniParkRuntime } from '../sim/themeParkMinigame.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { emergentTraitEffects, evaluateEmergentDistrictTraits, isKnownTraitId } from '../sim/emergentTraits.ts';
import { computeHappiness, invalidateHappinessCache } from '../sim/happiness.ts';
import { evaluateNeighborhoods } from '../sim/neighborhoods.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { planGrassTufts } from '../render3d/vegetation3d.ts';
import { clearRightDock } from '../ui/menuPlacement.ts';
import { compositeTiltShift, effectivePhotoViewYaw, formatPhotoSunTime } from '../ui/photoPostcard.ts';
import { MAP_SIZE, type AdaptiveReuseChoice, type CameraState, type Tile } from '../types.ts';

let styleCss = '';
let indexHtml = '';

beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(p: string, enc: string): string };
  const root = decodeURIComponent(new URL('../../', import.meta.url).pathname);
  styleCss = fsMod.readFileSync(`${root}src/style.css`, 'utf8');
  indexHtml = fsMod.readFileSync(`${root}index.html`, 'utf8');
});

function createSpyCanvas2d() {
  const fillStyles: string[] = [];
  const strokeStyles: string[] = [];
  let fillCount = 0;
  let strokeCount = 0;
  let ellipseCount = 0;
  const ctx = {
    canvas: { width: 1280, height: 720 },
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    filter: 'none',
    globalCompositeOperation: 'source-over',
    save() {},
    restore() {},
    setTransform() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {
      ellipseCount++;
    },
    roundRect() {},
    fill() {
      fillCount++;
      if (typeof ctx.fillStyle === 'string') fillStyles.push(ctx.fillStyle);
    },
    stroke() {
      strokeCount++;
      if (typeof ctx.strokeStyle === 'string') strokeStyles.push(ctx.strokeStyle);
    },
    fillText() {},
    strokeText() {},
    measureText: (txt: string) => ({ width: txt.length * 7 }),
    setLineDash() {},
    lineDashOffset: 0,
    drawImage() {},
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    fillStyles,
    strokeStyles,
    counts: () => ({ fillCount, strokeCount, ellipseCount }),
  };
}

describe('Fast High-Impact Wins', () => {
  it('gates 2D land_value/network_gaps overlays and 2D sky clipart (birds, rain clouds) off in 3D mode while preserving 2D mode', () => {
    const w = new WorldState('living_pantheon', 4401);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;
    for (let y = cap.y - 4; y <= cap.y + 4; y++) {
      for (let x = cap.x - 4; x <= cap.x + 4; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.zone = 'none';
        t.landValue = 82;
        t.pollution = 0;
      }
    }
    w.tiles[cap.y][cap.x].structure = 'road';
    w.tiles[cap.y][cap.x].roadStyle = 'street';
    w.tiles[cap.y][cap.x].roadConnected = true;
    w.tiles[cap.y][cap.x + 2].structure = 'house';
    w.tiles[cap.y][cap.x + 2].roadConnected = false;
    w.weather = [{ id: 1, type: 'storm', x: cap.x, y: cap.y, vx: 0, vy: 0, radius: 3, duration: 10, maxDuration: 10 }];

    const cam: CameraState = { x: 0, y: 0, zoom: 1, rotation: 0 };
    centerCameraOnTile(cam, cap.x, cap.y);

    // 2D mode (draw3D = false) draws land_value diamonds, 2D birds, and 2D rain clouds
    const spy2D = createSpyCanvas2d();
    renderWorld(spy2D.ctx, w, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'land_value',
      timeSec: 1.5,
      routeQueryActive: false,
      gridMode: 'off',
      showProblemBadges: false,
      draw3D: false,
    });
    expect(spy2D.fillStyles.some((s) => s.includes('168, 85, 247'))).toBe(true);
    expect(spy2D.strokeStyles.some((s) => s.includes('248, 250, 252') || s.includes('226, 232, 240'))).toBe(true);
    expect(spy2D.fillStyles.some((s) => s.includes('51, 65, 85'))).toBe(true);
    expect(spy2D.counts().ellipseCount).toBeGreaterThan(0);

    // 3D mode (draw3D = true) suppresses 2D land_value diamonds, 2D birds, and 2D rain clouds
    const spy3DLand = createSpyCanvas2d();
    renderWorld(spy3DLand.ctx, w, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'land_value',
      timeSec: 1.5,
      routeQueryActive: false,
      gridMode: 'off',
      showProblemBadges: false,
      draw3D: true,
    });
    expect(spy3DLand.fillStyles.some((s) => s.includes('168, 85, 247'))).toBe(false);
    expect(spy3DLand.strokeStyles.some((s) => s.includes('248, 250, 252'))).toBe(false);
    expect(spy3DLand.fillStyles.some((s) => s.includes('51, 65, 85'))).toBe(false);
    expect(spy3DLand.counts().ellipseCount).toBe(0);

    // 3D mode also suppresses 2D network_gaps diamonds
    const spy3DGaps = createSpyCanvas2d();
    renderWorld(spy3DGaps.ctx, w, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'network_gaps',
      timeSec: 1.5,
      routeQueryActive: false,
      gridMode: 'off',
      showProblemBadges: false,
      draw3D: true,
    });
    expect(spy3DGaps.fillStyles.some((s) => s.includes('245, 158, 11') || s.includes('239, 68, 68'))).toBe(false);
  });

  it('wires Photo Mode season picker, sun scrubber, orbit yaw retention, and tilt-shift compositing', () => {
    expect(indexHtml).toContain('id="photo-season-select"');
    expect(indexHtml).toContain('id="photo-sun-slider"');
    expect(indexHtml).toContain('id="btn-photo-yaw-reset"');
    expect(indexHtml).toContain('id="land-value-layer-picker"');
    expect(indexHtml).toContain('id="reuse-target-toolbar"');

    // Orbit pause retains yaw in Photo Mode and resets to 0 outside Photo Mode
    expect(effectivePhotoViewYaw(true, 1.35)).toBeCloseTo(1.35, 5);
    expect(effectivePhotoViewYaw(false, 1.35)).toBe(0);

    expect(formatPhotoSunTime(null)).toBe('Live');
    expect(formatPhotoSunTime(0.42)).toBe('☀️ 12:00');
    expect(formatPhotoSunTime(0.92)).toBe('🌃 00:00');

    // Tilt-Shift compositing uses a 1:1 edge-clamped padded source (no scale ghosting) + destination-in mask
    const ops: string[] = [];
    const mockGradStops: Array<[number, string]> = [];
    const canvases: Array<{ width: number; height: number }> = [];
    const padDraws: Array<number[]> = [];
    const blurDraws: Array<number[]> = [];
    const padCtx = {
      drawImage: (_img: unknown, ...args: number[]) => padDraws.push(args),
    };
    const blurCtx = {
      filter: 'none',
      globalCompositeOperation: 'source-over',
      fillStyle: null as unknown,
      save: () => ops.push('b:save'),
      restore: () => ops.push('b:restore'),
      drawImage: (_img: unknown, ...args: number[]) => blurDraws.push(args),
      createLinearGradient: () => ({
        addColorStop(offset: number, color: string) {
          mockGradStops.push([offset, color]);
        },
      }),
      fillRect: (_x: number, _y: number, w: number, h: number) => ops.push(`b:rect:${w}x${h}:${blurCtx.globalCompositeOperation}`),
    };
    const origDoc = globalThis.document;
    let createIdx = 0;
    (globalThis as { document: unknown }).document = {
      createElement: () => {
        const c = { width: 0, height: 0, getContext: () => (createIdx++ === 0 ? blurCtx : padCtx) };
        canvases.push(c);
        return c;
      },
    };
    try {
      const targetDraws: Array<[number, number, number, number]> = [];
      const targetCtx = {
        drawImage: (_src: unknown, dx: number, dy: number, w: number, h: number) => targetDraws.push([dx, dy, w, h]),
      } as unknown as CanvasRenderingContext2D;
      compositeTiltShift(targetCtx, {} as HTMLCanvasElement, 24, 24, 800, 600, 2);
      expect(blurCtx.filter).toBe('blur(8px)');
      expect(canvases[1].width).toBe(800 + 32);
      expect(canvases[1].height).toBe(600 + 32);
      expect(padDraws[0]).toEqual([16, 16, 800, 600]); // 1:1 center alignment
      expect(blurDraws[0]).toEqual([-16, -16, 832, 632]); // 1:1 back onto blurCanvas
      expect(mockGradStops).toEqual([
        [0, 'rgba(0, 0, 0, 1)'],
        [0.3, 'rgba(0, 0, 0, 0)'],
        [0.7, 'rgba(0, 0, 0, 0)'],
        [1, 'rgba(0, 0, 0, 1)'],
      ]);
      expect(ops.some((o) => o === 'b:rect:800x600:destination-in')).toBe(true);
      expect(targetDraws).toEqual([[24, 24, 800, 600]]);
    } finally {
      (globalThis as { document: unknown }).document = origDoc;
    }

    // Chunk snowyWinter override forces snowy Winter rendering even on mild-winter years
    const wSnow = new WorldState('living_pantheon', 4405);
    const mildState = Object.assign(Object.create(Object.getPrototypeOf(wSnow)), wSnow, {
      getSnowyWinter: () => false,
    }) as WorldState;
    expect(
      planGrassTufts({
        state: mildState,
        tiles: wSnow.tiles,
        mesh: { stride: MAP_SIZE + 1, isPad: new Uint8Array(MAP_SIZE * MAP_SIZE), vertexH: new Float32Array((MAP_SIZE + 1) * (MAP_SIZE + 1)), blockStamp: new Uint32Array(256) } as never,
        x0: 0,
        y0: 0,
        x1: 16,
        y1: 16,
        season: 'Winter',
        batches: {} as never,
        snowyWinter: true,
      })
    ).toEqual([]);
  });

  it('computes neighbor-blended edges and slope-tilted layout for 3D floodwater tiles', () => {
    const mkTile = (x: number, y: number, opts?: Partial<Tile>): Tile =>
      ({ x, y, terrain: 'grass', elevation: 1, floodTimer: 0, ...opts }) as Tile;
    const grid: Tile[][] = Array.from({ length: 5 }, (_, y) =>
      Array.from({ length: 5 }, (_, x) => mkTile(x, y))
    );
    // Flooded tile at (2,2), flooded neighbor to West (1,2), open water neighbor to South (2,3), and SW corner (1,3)
    grid[2][2].floodTimer = 12;
    grid[2][1].floodTimer = 8;
    grid[3][2].terrain = 'water';
    grid[3][2].elevation = 0;
    grid[3][1].floodTimer = 5;

    const flat = computeFloodTileLayout(grid, 2, 2, () => 0.35);
    expect(flat.neighbors).toEqual([1, 0, 0, 1]); // W & S connected; E & N dry shorelines
    expect(flat.waterNeighbors).toEqual([0, 0, 0, 1]); // S is open ocean/river water for coastal feathering
    expect(flat.corners).toEqual([0, 0, 1, 0]); // SW diagonal connected
    expect(flat.nx).toBeCloseTo(0, 5);
    expect(flat.ny).toBeCloseTo(1, 5);
    expect(flat.nz).toBeCloseTo(0, 5);
    expect(flat.sx).toBeCloseTo(1, 5);
    expect(flat.sz).toBeCloseTo(1, 5);
    expect(flat.y).toBeCloseTo(0.376, 3);

    // Road tile receives extra vertical clearance so floodwater never z-fights road paint
    grid[2][2].structure = 'road';
    const roadFlat = computeFloodTileLayout(grid, 2, 2, () => 0.35);
    expect(roadFlat.y).toBeCloseTo(0.38, 3);

    // Sloped terrain tilts the normal and widens scale along slope
    const sloped = computeFloodTileLayout(grid, 2, 2, (x, z) => 0.35 + (x - 2) * 0.4 - (z - 2) * 0.2);
    expect(sloped.nx).toBeLessThan(0);
    expect(sloped.nz).toBeGreaterThan(0);
    expect(sloped.ny).toBeLessThan(1);
    expect(Math.hypot(sloped.nx, sloped.ny, sloped.nz)).toBeCloseTo(1, 5);
    expect(sloped.sx).toBeGreaterThan(1.05);
    expect(sloped.sz).toBeGreaterThan(1.01);
  });

  it('activates seasonal Theme Park synergy in citySystems and requires built rides for Mini-Park Studio bonuses', () => {
    const rt = createMiniParkRuntime();
    rt.grid = createPresetGrid('pro_loop');
    for (let i = 0; i < 60; i++) stepMiniParkRuntime(rt, 0.1);
    const design = exportMiniParkData(rt);
    expect(design.stars).toBeGreaterThanOrEqual(4);

    // With 0 built rides on the map, Studio design gives 0 gameplay bonuses (only UI metadata)
    const zeroLots = evaluateThemeParkSynergy([], design, 'Summer');
    expect(zeroLots.summary.tourismGoldBonus).toBe(0);
    expect(zeroLots.summary.attendanceMult).toBe(1);
    expect(zeroLots.summary.happinessBonus).toBe(0);
    expect(zeroLots.summary.commercialSpilloverPct).toBe(0);
    expect(zeroLots.summary.miniParkStars).toBe(design.stars);
    expect(themeParkSynergyInspectorText(zeroLots.summary)).toContain('build a Theme Park ride on the map to activate bonuses');

    // Live world evaluation passes ctx.season into evaluateThemeParkSynergy
    const w = new WorldState('living_pantheon', 4409);
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 3;
    for (let y = 14; y < 30; y++) {
      for (let x = 14; x < 30; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.powered = true;
        t.watered = true;
        t.roadConnected = true;
      }
    }
    w.applyToolToTiles('civ_roller_coaster', [{ x: 16, y: 16 }]);
    w.applyToolToTiles('civ_water_park', [{ x: 21, y: 16 }]);
    w.season = 'Summer';
    evaluateCitySystems(w);
    const summerGold = civ.themeParkSynergy!.tourismGoldBonus;
    const summerAtt = civ.themeParkSynergy!.attendanceMult;

    w.season = 'Winter';
    evaluateCitySystems(w);
    const winterGold = civ.themeParkSynergy!.tourismGoldBonus;
    const winterAtt = civ.themeParkSynergy!.attendanceMult;

    expect(summerGold).toBeGreaterThan(winterGold);
    expect(summerAtt).toBeGreaterThan(winterAtt);

    // Pure lot check sanity
    const dummyLots: ThemeParkLotInfo[] = [{ t: w.tiles[16][16], x0: 16, y0: 16, x1: 19, y1: 19, st: 'roller_coaster' }];
    expect(evaluateThemeParkSynergy(dummyLots, design, 'Summer').summary.tourismGoldBonus).toBeGreaterThan(0);
  });

  it('lets players choose the target building during manual Adaptive Reuse', () => {
    const w = new WorldState('living_pantheon', 4412);
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.gold = 1000;
    const t = w.tiles[Math.floor(MAP_SIZE / 2)][Math.floor(MAP_SIZE / 2)];
    t.terrain = 'grass';
    t.elevation = 1;
    t.ownerCivId = civ.id;
    t.structure = 'warehouse';
    t.buildProgress = 100;
    t.onFire = 0;
    t.multiTileOrigin = null;
    t.multiTileSize = null;

    // Without water or heritage nearby, 'auto' would pick loft_apartments, but manual override picks gallery_loft
    w.setReuseTarget('gallery_loft');
    const preview = w.previewToolDetails('civ_adapt_reuse', [{ x: t.x, y: t.y }]);
    expect(preview.goldCost).toBe(60);
    expect(preview.label).toContain('Gallery');

    const res = w.applyToolToTiles('civ_adapt_reuse', [{ x: t.x, y: t.y }]);
    expect(res.appliedCount).toBe(1);
    expect(t.structure).toBe('gallery_loft');
    expect(t.adaptedFrom).toBe('warehouse');
    expect(civ.gold).toBe(1000 - 60);

    // Craft market override on a second warehouse
    const t2 = w.tiles[t.y + 2][t.x];
    t2.terrain = 'grass';
    t2.elevation = 1;
    t2.ownerCivId = civ.id;
    t2.structure = 'warehouse';
    t2.buildProgress = 100;
    t2.onFire = 0;
    t2.multiTileOrigin = null;
    t2.multiTileSize = null;
    w.setReuseTarget('craft_market');
    const res2 = w.applyToolToTiles('civ_adapt_reuse', [{ x: t2.x, y: t2.y }]);
    expect(res2.appliedCount).toBe(1);
    expect(t2.structure).toBe('craft_market');
    expect(civ.gold).toBe(1000 - 60 - 50);

    // Invalid target falls back to 'auto', and multi-tile 2x2 warehouse preview scales housing delta
    w.setReuseTarget('invalid_target' as unknown as AdaptiveReuseChoice);
    expect(w.activeReuseTarget).toBe('auto');
    w.setReuseTarget('loft_apartments');
    const ox = t.x + 4;
    const oy = t.y;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const cell = w.tiles[oy + dy][ox + dx];
        cell.terrain = 'grass';
        cell.elevation = 1;
        cell.ownerCivId = civ.id;
        cell.structure = 'warehouse';
        cell.buildProgress = 100;
        cell.onFire = 0;
        cell.multiTileOrigin = { x: ox, y: oy };
        cell.multiTileSize = { w: 2, h: 2 };
      }
    }
    const multiPrev = w.previewToolDetails('civ_adapt_reuse', [{ x: ox + 1, y: oy + 1 }]);
    expect(multiPrev.housingDelta).toBe(112); // matches recalculatePopAndCap() tileHousingCapacity (28 * 4 cells)
    expect(isRotatableBuildingTool('civ_adapt_reuse')).toBe(false);
    expect(isRotatableBuildingTool('civ_skybridge')).toBe(false);
  });

  it('aligns Emergent District Trait descriptions with exact bonuses and supports Nightlife Strip and College Town', () => {
    const nightlifeAndCollege = evaluateEmergentDistrictTraits({
      buildingCount: 8,
      heritageScore: 10,
      historicLotCount: 0,
      blightPct: 0,
      avgLandValue: 55,
      avgTransit: 40,
      multiFamilyShare: 0.25,
      inclusionaryZoning: false,
      techCount: 0,
      portCount: 0,
      resortCount: 0,
      nightlifeCount: 4,
      collegeCount: 3,
    });
    const ids = nightlifeAndCollege.traits.map((tr) => tr.id);
    expect(ids).toContain('nightlife_strip');
    expect(ids).toContain('college_town');
    expect(isKnownTraitId('nightlife_strip')).toBe(true);
    expect(isKnownTraitId('college_town')).toBe(true);

    const eff = emergentTraitEffects(nightlifeAndCollege.traits);
    expect(eff.landValueDelta).toBe(2 + 3);
    expect(eff.tourismMultBonus).toBeCloseTo(0.1, 4);
    expect(eff.nightlifeGoldBonus).toBeCloseTo(0.12, 4);
    expect(eff.staffingBonus).toBeCloseTo(0.06, 4);
    expect(eff.cultureMood).toBe(4);
    expect(eff.funMood).toBe(8);

    // Every trait's proSummary / conSummary numbers match emergentTraitEffects & housing/commuter math
    const allCases = evaluateEmergentDistrictTraits({
      buildingCount: 12,
      heritageScore: 70,
      historicLotCount: 4,
      blightPct: 0,
      avgLandValue: 60,
      avgTransit: 50,
      multiFamilyShare: 0.2,
      inclusionaryZoning: false,
      techCount: 4,
      portCount: 3,
      resortCount: 4,
      nightlifeCount: 3,
      collegeCount: 3,
    });
    for (const tr of allCases.traits) {
      const fx = emergentTraitEffects([tr]);
      expect(tr.proSummary).toContain(`${fx.landValueDelta >= 0 ? `+${fx.landValueDelta}` : fx.landValueDelta} Land Value`.replace('+-', '-'));
    }

    // Check individual summaries directly
    const hq = evaluateEmergentDistrictTraits({
      buildingCount: 4, heritageScore: 60, historicLotCount: 3, blightPct: 0, avgLandValue: 50,
      avgTransit: 0, multiFamilyShare: 0, inclusionaryZoning: false, techCount: 0, portCount: 0, resortCount: 0,
    }).traits[0];
    expect(hq.proSummary).toContain('+4 Land Value');
    expect(hq.proSummary).toContain('+12% Tourism');
    expect(hq.conSummary).toContain('+14 Housing Pressure');

    const port = evaluateEmergentDistrictTraits({
      buildingCount: 4, heritageScore: 0, historicLotCount: 0, blightPct: 0, avgLandValue: 50,
      avgTransit: 0, multiFamilyShare: 0, inclusionaryZoning: false, techCount: 0, portCount: 3, resortCount: 0,
    }).traits[0];
    expect(port.proSummary).toContain('Seaport & Dock');
    expect(port.conSummary).toContain('-2 Land Value');
    expect(port.conSummary).toContain('-2 Air Mood');

    // Residential suburbs with 3 elementary schools or 3 medieval taverns must NOT earn College Town / Nightlife Strip
    const wSuburb = new WorldState('living_pantheon', 4419);
    const civSub = wSuburb.getChosenCiv();
    const capSub = civSub.capital!;
    const subDist = wSuburb.createDistrict(civSub.id, 'Quiet Suburb');
    const subStructs = ['school', 'school', 'school', 'tavern', 'tavern', 'tavern', 'house', 'house'] as const;
    for (let i = 0; i < subStructs.length; i++) {
      const t = wSuburb.tiles[capSub.y + 1 + Math.floor(i / 4)][capSub.x + 1 + (i % 4)];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civSub.id;
      t.districtId = subDist.id;
      t.structure = subStructs[i];
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
    }
    const subRep = evaluateNeighborhoods(wSuburb, civSub);
    const subDr = subRep.districtReports.find((r) => r.districtId === subDist.id)!;
    expect(subDr.emergentTraits ?? []).toEqual([]);

    // Share threshold blocks large sprawling districts with only 3 venues from earning Nightlife/College traits
    const dilute = evaluateEmergentDistrictTraits({
      buildingCount: 30, heritageScore: 0, historicLotCount: 0, blightPct: 0, avgLandValue: 50,
      avgTransit: 0, multiFamilyShare: 0, inclusionaryZoning: false, techCount: 0, portCount: 0, resortCount: 0,
      nightlifeCount: 3, collegeCount: 3,
    });
    expect(dilute.traits).toEqual([]);

    // Live district evaluation wires nightlifeBuildings + collegeBuildings and boosts nightlife gold
    const w = new WorldState('living_pantheon', 4421);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;
    const dist = w.createDistrict(civ.id, 'Soho Campus');
    const structs = ['jazz_club', 'nightclub', 'rooftop_bar', 'university', 'library', 'science_hall'] as const;
    for (let i = 0; i < structs.length; i++) {
      const t = w.tiles[cap.y + 1 + Math.floor(i / 3)][cap.x + 1 + (i % 3)];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.districtId = dist.id;
      t.structure = structs[i];
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
    }
    const rep = evaluateNeighborhoods(w, civ);
    const dr = rep.districtReports.find((r) => r.districtId === dist.id)!;
    expect(dr.emergentTraits?.map((t) => t.id)).toEqual(expect.arrayContaining(['nightlife_strip', 'college_town']));

    const sys = evaluateCitySystems(w).get(civ.id);
    civ.neighborhoodReport = rep;
    const withTrait = computeEconomyBreakdown(w, civ, sys);
    civ.neighborhoodReport = { ...rep, districtReports: [] };
    const withoutTrait = computeEconomyBreakdown(w, civ, sys);
    expect(withTrait.goldPerTick).toBeGreaterThan(withoutTrait.goldPerTick);

    // Citywide happiness caps stacked emergent-trait fun mood bonuses across many districts
    invalidateHappinessCache();
    civ.neighborhoodReport = {
      ...rep,
      districtReports: Array.from({ length: 8 }, (_, idx) => ({
        ...dr,
        districtId: idx + 1,
      })),
    };
    const cappedHappy = computeHappiness(w, civ, sys);
    const funNeedCapped = cappedHappy.needs.find((n) => n.id === 'fun')!.score;
    invalidateHappinessCache();
    civ.neighborhoodReport = { ...rep, districtReports: [dr] };
    const singleHappy = computeHappiness(w, civ, sys);
    const funNeedSingle = singleHappy.needs.find((n) => n.id === 'fun')!.score;
    expect(funNeedCapped - funNeedSingle).toBeLessThanOrEqual(4);
  });

  it('tightens .atmosphere-popover backdrop opacity and applies director fixes cleanly', () => {
    const match = /\.atmosphere-popover\s*\{([^}]*)\}/.exec(styleCss);
    expect(match).not.toBeNull();
    expect(match![1]).toContain('rgba(12, 17, 26, 0.99)');
    expect(match![1]).toContain('backdrop-filter: blur(12px)');

    // Menu placement clears right dock without shifting out of bounds
    const shifted = clearRightDock({ top: 52, right: 120 }, { width: 240, height: 700, left: 1040 }, 1280, 340);
    expect(shifted.right).toBe(1280 - 1040 + 6);

    // High-contrast Smog hazard ramp + minimap sub-mode switch
    const smogLow = pollutionColor(0.05);
    const smogHigh = pollutionColor(0.95);
    expect(smogLow[0]).toBeGreaterThan(0.9); // bright amber warning
    expect(smogHigh[2]).toBeGreaterThan(smogHigh[1]); // shifts into magenta-crimson
    const lvNeutral = landValueColor(0.38);
    expect(lvNeutral[2]).toBeLessThan(0.3); // keeps rural neutral land muted rather than cyan

    const wMap = new WorldState('living_pantheon', 4431);
    const mt = wMap.tiles[20][20];
    mt.terrain = 'grass';
    mt.elevation = 1;
    mt.landValue = 85;
    mt.pollution = 72;
    setLandValueSubMode('landValue');
    expect(getMinimapColor(wMap, 20, 20, 'land_value')).toBe('#b45309');
    setLandValueSubMode('pollution');
    expect(getMinimapColor(wMap, 20, 20, 'land_value')).toBe('#eb2e8f');
    setLandValueSubMode('landValue');

    // Inland warehouse cluster without any dock/seaport does not trigger Port District
    const inlandPort = evaluateEmergentDistrictTraits({
      buildingCount: 6,
      heritageScore: 0,
      historicLotCount: 0,
      blightPct: 0,
      avgLandValue: 45,
      avgTransit: 20,
      multiFamilyShare: 0,
      inclusionaryZoning: false,
      techCount: 0,
      portCount: 4,
      maritimeCount: 0,
      resortCount: 0,
    });
    expect(inlandPort.traits.map((t) => t.id)).not.toContain('port_district');

    // Theme Park summary exposes seasonMult cleanly
    const tpDummy: ThemeParkLotInfo[] = [
      { t: wMap.tiles[20][20], x0: 20, y0: 20, x1: 21, y1: 21, st: 'roller_coaster' },
      { t: wMap.tiles[20][22], x0: 22, y0: 20, x1: 23, y1: 21, st: 'ferris_wheel' },
    ];
    const tpWinter = evaluateThemeParkSynergy(tpDummy, undefined, 'Winter').summary;
    expect(tpWinter.seasonMult).toBeLessThan(1);
    expect(themeParkSynergyInspectorText(tpWinter)).toContain('season');

    // Tilt-Shift compositing falls back cleanly when Canvas2D filter is unavailable
    const noFilterTargetDraws: number[][] = [];
    const noFilterCtx = {
      globalCompositeOperation: 'source-over',
      fillStyle: null as unknown,
      imageSmoothingEnabled: false,
      save() {},
      restore() {},
      drawImage() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {},
    };
    const origDoc2 = globalThis.document;
    (globalThis as { document: unknown }).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ ...noFilterCtx }) }),
    };
    try {
      const targetCtx = {
        drawImage: (_img: unknown, dx: number, dy: number, w: number, h: number) => noFilterTargetDraws.push([dx, dy, w, h]),
      } as unknown as CanvasRenderingContext2D;
      compositeTiltShift(targetCtx, {} as HTMLCanvasElement, 10, 12, 400, 300, 1);
      expect(noFilterTargetDraws).toEqual([[10, 12, 400, 300]]);
    } finally {
      (globalThis as { document: unknown }).document = origDoc2;
    }
  });
});
