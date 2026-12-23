import { describe, expect, it } from 'vitest';
import { HudView } from '../ui/hud';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { CHUNK, tileBaseY } from '../render3d/coords3d.ts';
import { emitSunkenHighwayTile } from '../render3d/roads/sunkenHighway.ts';
import { TUFT_CHUNK_TRI_CAP, TUFT_TRIS, planGrassTufts } from '../render3d/vegetation3d.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { acceptExportContract, refreshExportContracts } from '../sim/exportContracts.ts';
import { buildingCardRows, UxHud } from '../ui/uxTooling.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

describe('Wave A critical & high regression checks', () => {
  it('mints unique export contract IDs within the same epoch and refuses non-available accepts', () => {
    const w = new WorldState('living_pantheon', 111, false, { rivals: false });
    const civ = w.getChosenCiv()!;
    civ.era = 2;
    const batch1 = refreshExportContracts(civ, 0);
    expect(batch1.length).toBeGreaterThan(0);
    const completed = batch1[0];
    completed.status = 'completed';
    // Drop non-completed entries so refresh mints replacements inside the same epoch 0
    civ.exportContracts = [completed];
    const batch2 = refreshExportContracts(civ, 5);
    const ids = batch2.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const dupFail = acceptExportContract(civ, completed.id, 6);
    expect(dupFail).toBe(false);
  });

  it('stamps gondola_station transitCoverage after Pass 2C power propagation', () => {
    const w = new WorldState('living_pantheon', 222, false, { rivals: false });
    const civ = w.getChosenCiv()!;
    civ.era = 2;
    w.infiniteMana = true;
    const tPow = w.tiles[20][20];
    const tGond = w.tiles[20][22];
    for (const t of [tPow, tGond, w.tiles[20][21]]) {
      resetTile(t);
      t.ownerCivId = civ.id;
    }
    tPow.structure = 'power_plant';
    tPow.powered = true;
    tGond.structure = 'gondola_station';
    tGond.powered = false; // simulate reset before evaluateCitySystems
    // A station only serves riders once a line links it to a second terminal
    const tFar = w.tiles[20][28];
    resetTile(tFar);
    tFar.ownerCivId = civ.id;
    tFar.structure = 'gondola_station';
    const tFarPow = w.tiles[20][29];
    resetTile(tFarPow);
    tFarPow.ownerCivId = civ.id;
    tFarPow.structure = 'power_plant';
    tFarPow.powered = true;
    w.aerialLines = [
      {
        id: 'aerial-test',
        ownerCivId: civ.id,
        kind: 'gondola',
        name: 'Test Gondola',
        color: '#ea580c',
        from: { x: 22, y: 20 },
        to: { x: 28, y: 20 },
        pylons: [{ x: 25, y: 20 }],
        cabins: 4,
        fareTier: 'standard',
      },
    ];
    evaluateCitySystems(w);
    expect(tGond.powered).toBe(true);
    expect(tGond.transitCoverage).toBeGreaterThan(0);
  });

  it.each([
    ['gondola_station', 'Gondola Line'],
    ['funicular_station', 'Funicular'],
  ] as const)('tells the player a lone %s needs a line to a second terminal', (structure, tool) => {
    const w = new WorldState('living_pantheon', 223, false, { rivals: false });
    const tile = w.tiles[20][22];
    resetTile(tile);
    tile.ownerCivId = w.getChosenCiv()!.id;
    tile.structure = structure;
    const el = { innerHTML: '', textContent: '', querySelector: () => null };
    const hud = Object.assign(Object.create(HudView.prototype), { inspectorEl: el }) as HudView;
    hud.updateInspector(tile, w, false);
    expect(el.innerHTML).toContain('Not connected');
    expect(el.innerHTML).toContain(tool);
    expect(el.innerHTML).toContain('second terminal');
  });

  it.each([
    ['the far terminal has no power', { far: { powered: false } }, 'the terminal at (28, 20) has no power'],
    ['this terminal has no power', { near: { powered: false } }, 'this terminal has no power'],
    ['the far terminal is unfinished', { far: { buildProgress: 40 } }, 'the terminal at (28, 20) is still being built'],
    ['this terminal is unfinished', { near: { buildProgress: 40 } }, 'this terminal is still being built'],
    ['both terminals are ready', {}, null],
  ] as const)('says why a gondola line is stopped when %s', (_name, change, reason) => {
    const w = new WorldState('living_pantheon', 224, false, { rivals: false });
    const owner = w.getChosenCiv()!.id;
    const [near, far] = [w.tiles[20][22], w.tiles[20][28]];
    for (const t of [near, far]) {
      resetTile(t);
      Object.assign(t, { ownerCivId: owner, structure: 'gondola_station', buildProgress: 100, powered: true });
    }
    Object.assign(near, 'near' in change ? change.near : {});
    Object.assign(far, 'far' in change ? change.far : {});
    w.aerialLines = [
      {
        id: 'aerial-test',
        ownerCivId: owner,
        kind: 'gondola',
        name: 'Test Gondola',
        color: '#ea580c',
        from: { x: 22, y: 20 },
        to: { x: 28, y: 20 },
        pylons: [{ x: 25, y: 20 }],
        cabins: 4,
        fareTier: 'standard',
      },
    ];
    const el = { innerHTML: '', textContent: '', querySelector: () => null };
    const hud = Object.assign(Object.create(HudView.prototype), { inspectorEl: el }) as HudView;
    hud.updateInspector(near, w, false);
    expect(el.innerHTML).toContain('Test Gondola');
    if (reason === null) expect(el.innerHTML).not.toContain('Not running:');
    else expect(el.innerHTML).toContain(`Not running: ${reason}`);
    if (reason?.endsWith('no power')) expect(el.innerHTML).toContain('connect it by road to a power plant');
  });

  it('grounds seawall in local Frame Y without doubling elevation', () => {
    const w = new WorldState('living_pantheon', 333, false, { rivals: false });
    for (let y = 18; y <= 24; y++) {
      for (let x = 18; x <= 24; x++) {
        resetTile(w.tiles[y][x]);
      }
    }
    w.tiles[20][20].elevation = 2;
    w.tiles[20][20].structure = 'seawall';
    w.tiles[20][21].terrain = 'water';
    w.tiles[20][21].elevation = 0;

    const mesh = new TerrainMeshCache();
    const ctx = ctxFor(w, mesh, 1, 1);
    buildBuildingsChunk(ctx);
    const y0 = tileBaseY(w.tiles[20][20]);
    let maxY = -Infinity;
    for (let i = 1; i < ctx.batches.solid.pos.length; i += 3) {
      if (ctx.batches.solid.pos[i] > maxY) maxY = ctx.batches.solid.pos[i];
    }
    expect(maxY).toBeGreaterThan(y0 + 0.1);
    // Double elevation bug previously placed seawall vertices near 2 * y0
    expect(maxY).toBeLessThan(y0 + 0.6);
  });

  it('emits sloped upward-facing sunken highway end ramp aprons', () => {
    const w = new WorldState('living_pantheon', 444, false, { rivals: false });
    for (let y = 19; y <= 21; y++) {
      for (let x = 19; x <= 21; x++) resetTile(w.tiles[y][x]);
    }
    w.tiles[20][20].structure = 'road';
    w.tiles[20][20].roadStyle = 'highway';
    w.tiles[20][20].sunkenHighway = true;
    w.tiles[20][19].structure = 'road';
    w.tiles[20][19].roadStyle = 'highway';
    w.tiles[20][19].sunkenHighway = false;

    const mesh = new TerrainMeshCache();
    const ctx = ctxFor(w, mesh, 1, 1);
    emitSunkenHighwayTile(ctx, 20, 20, w.tiles[20][20]);
    const pos = ctx.batches.ground.pos;
    let upwardTris = 0;
    for (let i = 0; i < pos.length; i += 9) {
      const ax = pos[i + 3] - pos[i];
      const ay = pos[i + 4] - pos[i + 1];
      const az = pos[i + 5] - pos[i + 2];
      const bx = pos[i + 6] - pos[i];
      const by = pos[i + 7] - pos[i + 1];
      const bz = pos[i + 8] - pos[i + 2];
      const ny = az * bx - ax * bz;
      // Ramp tris span vertically (ay != 0 or by != 0) with upward normal (ny > 0)
      if ((Math.abs(ay) > 0.05 || Math.abs(by) > 0.05) && ny > 0) upwardTris++;
    }
    expect(upwardTris).toBeGreaterThan(0);
  });

  it('caps time-sliced planGrassTufts proportionally so 8 slices do not exceed one chunk cap', () => {
    const w = new WorldState('living_pantheon', 555, false, { rivals: false });
    for (let y = 16; y < 32; y++) {
      for (let x = 16; x < 32; x++) {
        resetTile(w.tiles[y][x]);
        w.tiles[y][x].terrain = 'fertile';
      }
    }
    const mesh = new TerrainMeshCache();
    const baseCtx = ctxFor(w, mesh, 1, 1);
    let totalSliced = 0;
    for (let r = 0; r < CHUNK; r += 2) {
      const sliceCtx = { ...baseCtx, y0: baseCtx.y0 + r, y1: baseCtx.y0 + r + 2 };
      totalSliced += planGrassTufts(sliceCtx).length;
    }
    expect(totalSliced).toBeLessThanOrEqual(Math.floor(TUFT_CHUNK_TRI_CAP / TUFT_TRIS));
  });

  it('HTML-escapes structure labels and formats zone tiers in buildingCardRows / showBuildingCard', () => {
    const w = new WorldState('living_pantheon', 666, false, { rivals: false });
    const t = w.tiles[20][20];
    resetTile(t);
    t.zone = 'residential';
    t.zoneDensity = 3;
    const rows = buildingCardRows(t);
    const zRow = rows.find(([k]) => k === 'Zone');
    expect(zRow?.[1]).toBe('Residential · Tier 3');

    const leaf = {
      style: {} as CSSStyleDeclaration,
      hidden: true,
      dataset: {} as Record<string, string>,
      setAttribute() {},
      addEventListener() {},
      appendChild() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
    };
    const fakeEl = () => ({
      id: '',
      className: '',
      innerHTML: '',
      textContent: '',
      style: {} as CSSStyleDeclaration,
      hidden: true,
      dataset: {} as Record<string, string>,
      children: [],
      setAttribute() {},
      addEventListener() {},
      appendChild() {},
      insertAdjacentElement() {},
      contains: () => false,
      querySelector: () => leaf,
      querySelectorAll: () => [],
      closest: () => null,
      focus() {},
      get offsetWidth() { return 200; },
      get offsetHeight() { return 140; },
    });
    const fakeDoc = {
      createElement: () => fakeEl(),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      head: { appendChild() {} },
      body: { appendChild() {} },
    } as unknown as Document;
    const ux = new UxHud(
      {
        getDayTime: () => 0.5,
        setDayTime: () => {},
        setDaySpeed: () => {},
        onOverlays: () => {},
        onReplayTour: () => {},
        onTourNext: () => {},
        onTourBack: () => {},
        onTourSkip: () => {},
        onCardClose: () => {},
      },
      fakeDoc
    );
    ux.showBuildingCard({
      tile: t,
      x: 20,
      y: 20,
      architectureLabel: '<img src=x onerror=alert(1)>',
      canRedesign: false,
      pinned: false,
    });
    const html = (ux as unknown as { card: { innerHTML: string } }).card.innerHTML;
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});
