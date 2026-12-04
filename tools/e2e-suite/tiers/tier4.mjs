import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createIsolatedContext } from '../lib/browser.mjs';
import {
  assertNoRuntimeErrors,
  blurActiveElement,
  capture3DBuffer,
  captureAndVerify3D,
  clickDom,
  clickTile,
  decodePngRgba,
  diffRgbaBuffers,
  dragTiles,
  measureRoadCommitLatencyMs,
  readAdvisorText,
  readInspectorText,
  sampleCanvasPatch,
  sampleOverlay2DPatch,
  selectTool,
  tileClientXY,
  waitDebugReady,
  waitFor3DChunksReady,
} from '../lib/pageHelpers.mjs';

async function prepareCleanArena(page, ox = 112, oy = 112, w = 32, h = 32) {
  await page.evaluate(
    ({ ox, oy, w, h }) => {
      const d = window.__isoDebug;
      const st = d.getState();
      const chosen = st.getChosenCiv();
      chosen.era = 3;
      chosen.gold = 50000;
      chosen.wood = 50000;
      chosen.stone = 50000;
      chosen.food = 50000;
      st.infiniteMana = true;
      st.autoCycleDay = false;
      st.dayTime = 0.38;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const tx = ox + dx;
          const ty = oy + dy;
          const t = st.tiles[ty]?.[tx];
          if (!t || t.structure === 'town_hall') continue;
          t.elevation = 1;
          t.terrain = 'grass';
          t.structure = 'none';
          t.zone = 'none';
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          t.ownerCivId = st.chosenCivId;
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          t.buildingRot = undefined;
          t.elevatedDeck = undefined;
          t.tunnelTube = undefined;
          t.isTunnel = false;
          t.curveGeom = undefined;
          t.railCurveGeom = undefined;
          t.diagEdges = undefined;
          t.roadStyle = undefined;
          t.roadDir = undefined;
          t.hasOverpass = false;
          t.hasRailCrossing = false;
          t.subwayTunnel = false;
          t.hasSubwayStation = false;
          st.markTileDirty(tx, ty);
        }
      }
      d.focusTile(ox + Math.floor(w / 2), oy + Math.floor(h / 2), 1.6);
      d.shotMode(false);
    },
    { ox, oy, w, h }
  );
  // Ensure mana switch in DOM reflects infiniteMana or click it if needed
  const manaChecked = await page.isChecked('#mana-switch');
  if (!manaChecked) await page.click('#mana-switch');
  await page.click('#speed-toolbar button[data-speed="0"]');
  await waitFor3DChunksReady(page, 30_000);
}

async function openWorldDialogAndClick(page, btnSelector) {
  await clickDom(page, '#btn-world');
  await page.waitForSelector(btnSelector, { state: 'visible', timeout: 10_000 });
  await page.click(btnSelector);
  await page.waitForTimeout(250);
  const isOpen = await page.evaluate(() => Boolean(document.getElementById('world-dialog')?.hasAttribute('open')));
  if (isOpen) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
  }
}

async function runWithContext(browser, baseUrl, id, fn) {
  const { context, page, errors } = await createIsolatedContext(browser);
  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await waitDebugReady(page, 60_000);
    await page.evaluate(() => window.__isoDebug.ux?.endTour?.());
    const meta = await fn(page);
    assertNoRuntimeErrors(errors, id);
    return meta;
  } finally {
    await context.close();
  }
}

export function registerTier4(reg, runtimeCtx) {
  const { getBrowser, getBaseUrl, getOutDir } = runtimeCtx;

  reg.add({
    id: 'T4-001',
    tier: 4,
    feature: 'FEAT-01+FEAT-05+FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Founding a Curved Garden Suburb (curved tree_avenue, rotated houses, pixel diff, <100ms)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-001', async (page) => {
        await prepareCleanArena(page, 110, 110, 32, 32);
        const beforeImg = await capture3DBuffer(page);

        await selectTool(page, 'civ_road');
        await clickDom(page, '[popovertarget="flyout-roads"]');
        await clickDom(page, '#road-style-toolbar button[data-road-style="tree_avenue"]');

        // Verify curve mode UI toggle exists (R6)
        const curveBtn = await page.$('[data-drag-mode="curve"], #btn-road-curve-mode, button[data-road-mode="curve"]');
        assert.ok(curveBtn, 'R6 UI violation: curve road mode toggle button not found in #flyout-roads');
        await curveBtn.click();
        await page.evaluate(() => document.getElementById('flyout-roads')?.hidePopover?.());
        await blurActiveElement(page);

        const lat = await measureRoadCommitLatencyMs(page, { x: 118, y: 120 }, { x: 128, y: 128 });
        assert.ok(
          lat.settledMs < 100,
          `R2 latency violation in browser: settledMs=${lat.settledMs}ms (totalMs=${lat.totalMs}ms)`
        );

        // Rotate and place houses
        await selectTool(page, 'civ_house');
        await page.keyboard.press('r');
        await clickTile(page, 120, 119);
        await page.keyboard.press('r');
        await clickTile(page, 122, 119);

        const houseRots = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          return {
            h1: st.tiles[119]?.[120]?.buildingRot,
            h2: st.tiles[119]?.[122]?.buildingRot,
          };
        });
        assert.equal(houseRots.h1, 1, `Expected first house buildingRot=1 after pressing R, got ${houseRots.h1}`);
        assert.equal(houseRots.h2, 2, `Expected second house buildingRot=2 after pressing R twice, got ${houseRots.h2}`);

        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-001.png'));
        const afterImg = decodePngRgba(fs.readFileSync(shot.path));
        const diff = diffRgbaBuffers(beforeImg, afterImg, 8);
        assert.ok(
          diff.changedPct > 0.5,
          `Expected curved suburb placement to visibly change #city-canvas-3d (changedPct=${diff.changedPct.toFixed(2)}%)`
        );
        return {
          shot: shot.path,
          settledMs: lat.settledMs,
          totalMs: lat.totalMs,
          diffPct: Math.round(diff.changedPct * 100) / 100,
        };
      }),
  });

  reg.add({
    id: 'T4-002',
    tier: 4,
    feature: 'FEAT-07+FEAT-08+FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'Coastal Freight & Seaport Logistics Hub (parallel rail, rotated depots, cargo_seaport)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-002', async (page) => {
        await prepareCleanArena(page, 110, 110, 36, 32);
        await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          for (let y = 115; y <= 135; y++) {
            for (let x = 132; x <= 142; x++) {
              const t = st.tiles[y][x];
              t.elevation = 0;
              t.terrain = 'deep_water';
              t.structure = 'none';
              st.markTileDirty(x, y);
            }
          }
          window.__isoDebug.focusTile(124, 124, 1.7);
        });
        await waitFor3DChunksReady(page);

        await selectTool(page, 'civ_rail');
        await dragTiles(page, { x: 114, y: 123 }, { x: 130, y: 123 }, { shift: true });
        await dragTiles(page, { x: 114, y: 124 }, { x: 130, y: 124 }, { shift: true });

        await selectTool(page, 'civ_freight_depot');
        await page.keyboard.press('r');
        await clickTile(page, 116, 121);

        await selectTool(page, 'civ_cargo_seaport');
        await clickTile(page, 130, 122);

        const stateCheck = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          st.stepWorldTick();
          st.stepWorldTick();
          return {
            depotRot: st.tiles[121]?.[116]?.buildingRot,
            depotSize: st.tiles[121]?.[116]?.multiTileSize,
            seaportStructure: st.tiles[122]?.[130]?.structure,
            freightLines: st.transitLines.filter((l) => l.mode === 'freight_rail').length,
          };
        });
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-002.png'));
        assert.equal(stateCheck.depotRot, 1, `R4 violation: expected freight_depot buildingRot=1, got ${stateCheck.depotRot}`);
        assert.deepEqual(
          stateCheck.depotSize,
          { w: 1, h: 2 },
          `R4 violation: expected rotated 1x2 freight_depot footprint, got ${JSON.stringify(stateCheck.depotSize)}`
        );
        assert.equal(stateCheck.seaportStructure, 'cargo_seaport');
        assert.ok(stateCheck.freightLines >= 1, 'R5 violation: expected active freight_rail line to cargo_seaport in live world');
        return { shot: shot.path, freightLines: stateCheck.freightLines };
      }),
  });

  reg.add({
    id: 'T4-003',
    tier: 4,
    feature: 'FEAT-04+FEAT-10+FEAT-16',
    req: 'R3',
    baseline: false,
    title: 'Cross-Strait Curved Railway & Multi-Bridge Corridor (rail bridge + road overpass + curve)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-003', async (page) => {
        await prepareCleanArena(page, 110, 110, 36, 32);
        await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          for (let y = 115; y <= 135; y++) {
            for (let x = 122; x <= 126; x++) {
              const t = st.tiles[y][x];
              t.elevation = 0;
              t.terrain = 'deep_water';
              t.structure = 'none';
              st.markTileDirty(x, y);
            }
          }
          window.__isoDebug.focusTile(124, 122, 1.5);
        });
        await waitFor3DChunksReady(page);

        await selectTool(page, 'civ_road');
        await dragTiles(page, { x: 130, y: 116 }, { x: 130, y: 128 }, { shift: true });

        await selectTool(page, 'civ_rail');
        await dragTiles(page, { x: 118, y: 122 }, { x: 133, y: 122 }, { shift: true });
        // Handle bridge picker dialog if opened
        const bridgeDlg = await page.$('#bridge-picker-dialog[open]');
        if (bridgeDlg) {
          await page.click('#bridge-picker-options button[data-bridge-kind="steel_truss"]');
          await page.waitForTimeout(260);
        }

        const check = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          return {
            waterBridge: st.tiles[122]?.[124]?.structure,
            roadCross: st.tiles[122]?.[130]?.structure,
            hasOverpass: Boolean(st.tiles[122]?.[130]?.hasOverpass),
          };
        });
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-003.png'));
        assert.equal(check.waterBridge, 'rail_bridge');
        assert.ok(check.hasOverpass || check.roadCross === 'rail_bridge', 'R3 violation: expected rail_bridge overpass over road');
        return { shot: shot.path };
      }),
  });

  reg.add({
    id: 'T4-004',
    tier: 4,
    feature: 'FEAT-02+FEAT-03+FEAT-19',
    req: 'R3',
    baseline: false,
    title: '50k Showcase Metropolis Utility Sustainability (power, waste, health, zero blackout/plague)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-004', async (page) => {
        await openWorldDialogAndClick(page, '#btn-load-sc3k-showcase');
        await waitFor3DChunksReady(page, 60_000);

        await clickDom(page, '#btn-utilities');
        await clickDom(page, '#util-tab-power');
        const powerText = await page.textContent('#util-panel-power');
        await clickDom(page, '#util-tab-trash');
        const trashText = await page.textContent('#util-panel-trash');
        await page.keyboard.press('Escape');

        const metrics = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          for (let i = 0; i < 10; i++) st.stepWorldTick();
          const c = st.getChosenCiv();
          return {
            pop: c.population,
            health: c.health,
            gridStatus: c.utilityPeakReport?.gridStatus,
            wasteRatio: c.wasteDisposalRatio ?? 0,
            effectivePowerCap: c.utilityPeakReport?.effectivePowerCap ?? 0,
            powerDemand: c.utilityLedger?.power.demandMw ?? 0,
          };
        });
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-004.png'));
        assert.ok(powerText && trashText, 'Utilities modal panels must populate');
        assert.equal(metrics.gridStatus, 'nominal', `R3 power imbalance on showcase: gridStatus=${metrics.gridStatus} (cap=${metrics.effectivePowerCap}, demand=${metrics.powerDemand})`);
        assert.ok(metrics.wasteRatio >= 0.9, `R3 waste imbalance on showcase: wasteDisposalRatio=${metrics.wasteRatio}`);
        assert.ok(metrics.health >= 60, `Expected healthy city (>=60), got ${metrics.health}`);
        return { shot: shot.path, ...metrics };
      }),
  });

  reg.add({
    id: 'T4-005',
    tier: 4,
    feature: 'FEAT-12+FEAT-13+FEAT-17',
    req: 'R7',
    baseline: false,
    title: 'Residential-Only Civic Audit Across All Zones (Living Inspector, Overlays & Oracles)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-005', async (page) => {
        await prepareCleanArena(page, 110, 110, 32, 32);
        await selectTool(page, 'civ_road');
        await dragTiles(page, { x: 118, y: 122 }, { x: 128, y: 122 }, { shift: true });

        await selectTool(page, 'civ_house');
        await clickTile(page, 119, 121);
        await selectTool(page, 'civ_market');
        await clickTile(page, 121, 121);
        await selectTool(page, 'civ_farm');
        await clickTile(page, 123, 121);
        await selectTool(page, 'civ_factory');
        await clickTile(page, 125, 121);
        await selectTool(page, 'civ_power');
        await clickTile(page, 127, 121);

        await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          for (let i = 0; i < 4; i++) st.stepWorldTick();
        });

        await selectTool(page, 'inspect');
        await clickTile(page, 121, 121); // market
        const marketInsp = await readInspectorText(page);
        await clickTile(page, 123, 121); // farm
        const farmInsp = await readInspectorText(page);
        await clickTile(page, 125, 121); // factory
        const factoryInsp = await readInspectorText(page);
        await clickTile(page, 127, 121); // power
        const powerInsp = await readInspectorText(page);
        await clickTile(page, 119, 121); // residential house
        const houseInsp = await readInspectorText(page);

        for (const [name, insp] of [
          ['market', marketInsp],
          ['farm', farmInsp],
          ['factory', factoryInsp],
          ['power_plant', powerInsp],
        ]) {
          assert.equal(
            /🎓Far|🏥Far|School|Hospital/i.test(insp.text),
            false,
            `R7 UI violation: ${name} #tile-inspector showed School/Hospital requirement: ${insp.text}`
          );
          assert.equal(
            /🎓Far|🏥Far|School|Hospital/i.test(insp.floatingText),
            false,
            `R7 UI violation: ${name} #ux-building-card showed School/Hospital requirement: ${insp.floatingText}`
          );
        }
        assert.ok(/🎓|🏥|School|Hospital/i.test(houseInsp.text), `Expected residential house inspector to include School/Hospital status: ${houseInsp.text}`);

        // Toggle services overlay (8) and check education/health overlay 2D canvas
        await clickDom(page, '#overlay-toolbar button[data-overlay="services"]');
        await clickDom(page, '#service-kind-picker [data-service-kind="education"]');
        await page.waitForTimeout(150);
        const farmOv = await sampleOverlay2DPatch(page, 123, 121, 10);
        const houseOv = await sampleOverlay2DPatch(page, 119, 121, 10);
        assert.equal(farmOv.redDominant, 0, 'R7 overlay violation: farm should not show red education deficit tint');
        assert.equal(farmOv.violetDominant, 0, 'R7 overlay violation: farm should not show violet education far tint');
        assert.equal(farmOv.nonZeroAlpha, 0, `R7 overlay violation: farm education overlay should be untinted (nonZeroAlpha=${farmOv.nonZeroAlpha})`);
        assert.ok(
          houseOv.redDominant > 0 || houseOv.violetDominant > 0,
          `Expected uncovered residential house (119,121) to display red/violet education overlay tint, got ${JSON.stringify(houseOv)}`
        );

        const advisor = await readAdvisorText(page);
        assert.ok(advisor.growthText.length > 0);
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-005.png'));
        return { shot: shot.path };
      }),
  });

  reg.add({
    id: 'T4-006',
    tier: 4,
    feature: 'FEAT-01+FEAT-14+FEAT-17',
    req: 'R2',
    baseline: false,
    title: 'High-Speed Urban Expansion Under Showcase Load (<100ms road commit-to-frame latency)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-006', async (page) => {
        await openWorldDialogAndClick(page, '#btn-load-sc3k-showcase');
        await waitFor3DChunksReady(page, 60_000);
        await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          st.infiniteMana = true;
          for (let x = 90; x <= 102; x++) {
            const t = st.tiles[85][x];
            t.elevation = 1;
            t.terrain = 'grass';
            t.structure = 'none';
            t.ownerCivId = st.chosenCivId;
            st.markTileDirty(x, 85);
          }
          window.__isoDebug.focusTile(96, 85, 1.5);
        });
        await waitFor3DChunksReady(page);
        await selectTool(page, 'civ_road');
        await clickDom(page, '[popovertarget="flyout-roads"]');
        await page.click('#road-style-toolbar button[data-road-style="avenue_4lane"]');
        await page.evaluate(() => document.getElementById('flyout-roads')?.hidePopover?.());
        const beforePatch = await sampleCanvasPatch(page, 96, 85, 42);
        const latency = await measureRoadCommitLatencyMs(page, { x: 90, y: 85 }, { x: 100, y: 85 }, { shift: true });
        await waitFor3DChunksReady(page);
        const afterPatch = await sampleCanvasPatch(page, 96, 85, 42);
        const diff = diffRgbaBuffers(beforePatch, afterPatch, 8);
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-006.png'));

        assert.ok(diff.changedPixels > 20, 'Newly placed avenue_4lane road must visibly change #city-canvas-3d pixels');
        assert.ok(
          latency.settledMs < 100,
          `R2 latency violation on live showcase city: settledMs=${latency.settledMs}ms (firstRaf=${latency.firstRafMs}ms, totalMs=${latency.totalMs}ms)`
        );
        return { shot: shot.path, latency, diffPct: Math.round(diff.changedPct * 100) / 100 };
      }),
  });

  reg.add({
    id: 'T4-007',
    tier: 4,
    feature: 'FEAT-05+FEAT-06+FEAT-10+FEAT-19+FEAT-20',
    req: 'R6',
    baseline: false,
    title: "Architect's Edit-Undo-Redo-Save-Reload Workflow with curve + rotated buildings",
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-007', async (page) => {
        await prepareCleanArena(page, 110, 110, 32, 32);
        await selectTool(page, 'civ_road');
        const curveBtn = await page.$('[data-drag-mode="curve"], #btn-road-curve-mode, button[data-road-mode="curve"]');
        assert.ok(curveBtn, 'R6 UI violation: curve mode toggle not yet implemented');
        await curveBtn.click();
        await blurActiveElement(page);
        await dragTiles(page, { x: 116, y: 120 }, { x: 124, y: 126 });

        await selectTool(page, 'civ_freight_depot');
        await page.keyboard.press('r');
        await page.keyboard.press('r');
        await page.keyboard.press('r');
        await clickTile(page, 120, 117);
        const rotPlaced = await page.evaluate(() => window.__isoDebug.getState().tiles[117]?.[120]?.buildingRot);
        assert.equal(rotPlaced, 3, `Expected placed freight_depot buildingRot=3, got ${rotPlaced}`);

        await clickDom(page, '#btn-undo');
        await clickDom(page, '#btn-redo');

        await openWorldDialogAndClick(page, '#btn-save-local');
        await openWorldDialogAndClick(page, 'button[data-preset="living_pantheon"]');
        await openWorldDialogAndClick(page, '#btn-load-local');
        await waitFor3DChunksReady(page);

        const afterReload = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          let curvedRoadCount = 0;
          for (let y = 115; y <= 130; y++) {
            for (let x = 114; x <= 128; x++) {
              const t = st.tiles[y]?.[x];
              if (t?.structure === 'road' && t?.curveGeom) curvedRoadCount++;
            }
          }
          return {
            rot: st.tiles[117]?.[120]?.buildingRot,
            curvedRoadCount,
          };
        });
        assert.equal(afterReload.rot, 3);
        assert.ok(
          afterReload.curvedRoadCount >= 3,
          `R6 save/reload violation: expected curved road curveGeom to persist, got ${afterReload.curvedRoadCount}`
        );
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-007.png'));
        return { shot: shot.path };
      }),
  });

  reg.add({
    id: 'T4-008',
    tier: 4,
    feature: 'FEAT-02+FEAT-03+FEAT-20',
    req: 'core',
    baseline: false,
    title: 'Disaster Recovery & Clean Rebuild Response (meteor strike, clear ruins, solar + recycling)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-008', async (page) => {
        await prepareCleanArena(page, 110, 110, 32, 32);
        await selectTool(page, 'civ_factory');
        await clickTile(page, 122, 122);
        await clickTile(page, 123, 122);
        await selectTool(page, 'meteor_strike');
        await clickTile(page, 122, 122);
        await clickDom(page, '[popovertarget="flyout-miracles"]');
        await page.click('#brush-size-toolbar button[data-brush-size="3"]');
        await page.evaluate(() => document.getElementById('flyout-miracles')?.hidePopover?.());
        await selectTool(page, 'smite_clear');
        await clickTile(page, 122, 122);

        await selectTool(page, 'civ_solar_farm');
        await clickTile(page, 120, 120);
        await selectTool(page, 'civ_sanitation');
        await clickTile(page, 124, 120);

        await clickDom(page, '#btn-utilities');
        const bodyText = await page.textContent('#utilities-dialog-body');
        await page.keyboard.press('Escape');
        assert.ok(bodyText && bodyText.length > 20);
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-008.png'));
        return { shot: shot.path };
      }),
  });

  reg.add({
    id: 'T4-009',
    tier: 4,
    feature: 'FEAT-10+FEAT-15+FEAT-16',
    req: 'R6',
    baseline: false,
    title: 'Multimodal Transit, Underground X-Ray & Route Query Metropolis',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-009', async (page) => {
        await prepareCleanArena(page, 110, 110, 36, 32);
        await page.evaluate(() => window.__isoDebug.focusTile(121, 123, 1.4));
        await waitFor3DChunksReady(page);
        await selectTool(page, 'civ_road');
        const curveBtn = await page.$('[data-drag-mode="curve"], #btn-road-curve-mode, button[data-road-mode="curve"]');
        assert.ok(curveBtn, 'R6 UI violation: curve mode toggle not yet implemented');
        await curveBtn.click();
        await blurActiveElement(page);
        await dragTiles(page, { x: 115, y: 120 }, { x: 127, y: 126 });

        await selectTool(page, 'civ_metro');
        await clickTile(page, 116, 121);
        await clickTile(page, 126, 125);
        await selectTool(page, 'civ_subway');
        await dragTiles(page, { x: 116, y: 121 }, { x: 126, y: 125 });

        const committed = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          let curvedRoadCount = 0;
          let subwayTunnelCount = 0;
          for (let y = 116; y <= 130; y++) {
            for (let x = 113; x <= 130; x++) {
              const t = st.tiles[y]?.[x];
              if (t?.structure === 'road' && t?.curveGeom) curvedRoadCount++;
              if (t?.subwayTunnel) subwayTunnelCount++;
            }
          }
          return {
            curvedRoadCount,
            subwayTunnelCount,
            metro1: st.tiles[121]?.[116]?.structure,
            metro2: st.tiles[125]?.[126]?.structure,
          };
        });
        assert.ok(
          committed.curvedRoadCount >= 3,
          `R6 violation: expected curved road tiles with curveGeom to commit, got ${committed.curvedRoadCount}`
        );
        assert.equal(committed.metro1, 'metro_station', `Expected metro_station at (116,121), got ${committed.metro1}`);
        assert.equal(committed.metro2, 'metro_station', `Expected metro_station at (126,125), got ${committed.metro2}`);
        assert.ok(
          committed.subwayTunnelCount >= 5,
          `Expected subwayTunnel tiles between (116,121) and (126,125), got ${committed.subwayTunnelCount}`
        );

        await clickDom(page, '#btn-underground-toggle');
        await waitFor3DChunksReady(page);
        const ugLayout = await page.evaluate(() => {
          const bar = document.getElementById('underground-bar');
          if (!bar) return { open: false, overlaps: [] };
          const br = bar.getBoundingClientRect();
          const targets = ['#btn-oracles', '#btn-miracles', '#btn-world', '#active-tool-banner', '.ticker-bar', '.zoom-controls'];
          const overlaps = [];
          for (const sel of targets) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            const iw = Math.max(0, Math.min(br.right, r.right) - Math.max(br.left, r.left));
            const ih = Math.max(0, Math.min(br.bottom, r.bottom) - Math.max(br.top, r.top));
            const area = Math.round(iw * ih);
            if (area > 0) overlaps.push({ sel, area, bar: { top: br.top, bottom: br.bottom, left: br.left, right: br.right }, el: { top: r.top, bottom: r.bottom, left: r.left, right: r.right } });
          }
          return { open: br.width > 0 && br.height > 0, overlaps };
        });
        assert.equal(ugLayout.open, true, '#underground-bar must have non-zero bounding rect when opened');
        assert.deepEqual(ugLayout.overlaps, [], `Underground bar must not overlap HUD elements, got ${JSON.stringify(ugLayout.overlaps)}`);
        const ugShot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-009-underground.png'));
        await clickDom(page, '#btn-ug-close');
        await page.waitForTimeout(260);
        const surfaceShot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-009.png'));

        const ugImg = decodePngRgba(fs.readFileSync(ugShot.path));
        const surfImg = decodePngRgba(fs.readFileSync(surfaceShot.path));
        const ugDiff = diffRgbaBuffers(ugImg, surfImg, 8);
        assert.ok(
          ugDiff.changedPct > 1,
          `Expected Underground X-Ray view to visibly change canvas vs surface view (changedPct=${ugDiff.changedPct.toFixed(2)}%)`
        );
        return { shot: surfaceShot.path, undergroundShot: ugShot.path, diffPct: Math.round(ugDiff.changedPct * 100) / 100 };
      }),
  });

  reg.add({
    id: 'T4-010',
    tier: 4,
    feature: 'FEAT-04+FEAT-07+FEAT-19',
    req: 'R5',
    baseline: false,
    title: 'Twin Peaks Mountain Tunnel & Valley Rail Viaduct (parallel rail tunnels & stone_arch)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-010', async (page) => {
        await openWorldDialogAndClick(page, 'button[data-scenario-id="twin_peaks_pass"]');
        await waitFor3DChunksReady(page, 45_000);
        const pillText = await page.textContent('#scenario-objectives-pill');
        assert.ok(pillText && pillText.length > 5, 'Scenario objectives pill must populate');

        await prepareCleanArena(page, 110, 110, 32, 32);
        await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          for (let y = 115; y <= 130; y++) {
            for (let x = 121; x <= 123; x++) {
              const t = st.tiles[y][x];
              t.elevation = 3;
              t.terrain = 'mountain';
              st.markTileDirty(x, y);
            }
          }
          st.autoApproveTunnels = true;
          window.__isoDebug.focusTile(122, 122, 1.7);
        });
        await waitFor3DChunksReady(page);

        await selectTool(page, 'civ_rail');
        await dragTiles(page, { x: 117, y: 122 }, { x: 127, y: 122 }, { shift: true });
        await dragTiles(page, { x: 117, y: 123 }, { x: 127, y: 123 }, { shift: true });

        const topo = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          return {
            t1: st.tiles[122][121].tunnelTube?.kind,
            t2: st.tiles[123][121].tunnelTube?.kind,
            sameGroup: st.tiles[122][121].tunnelTube?.groupId === st.tiles[123][121].tunnelTube?.groupId,
          };
        });
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-010.png'));
        assert.equal(topo.t1, 'rail');
        assert.equal(topo.t2, 'rail');
        assert.equal(topo.sameGroup, false, 'Twin parallel rail tunnels must have distinct groupIds');
        return { shot: shot.path };
      }),
  });

  reg.add({
    id: 'T4-011',
    tier: 4,
    feature: 'FEAT-09+FEAT-13+FEAT-18',
    req: 'R5',
    baseline: false,
    title: 'Maritime Export Empire on Gridlock Bay Scenario (cargo_seaport rail & export income)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-011', async (page) => {
        await openWorldDialogAndClick(page, 'button[data-scenario-id="gridlock_bay"]');
        await waitFor3DChunksReady(page, 45_000);
        await prepareCleanArena(page, 110, 110, 32, 32);
        await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          for (let y = 115; y <= 130; y++) {
            for (let x = 128; x <= 138; x++) {
              const t = st.tiles[y][x];
              t.elevation = 0;
              t.terrain = 'deep_water';
              t.structure = 'none';
              st.markTileDirty(x, y);
            }
          }
          window.__isoDebug.focusTile(118, 124, 1.4);
        });
        await waitFor3DChunksReady(page);

        await selectTool(page, 'civ_road');
        await dragTiles(page, { x: 114, y: 120 }, { x: 127, y: 120 }, { shift: true });
        await selectTool(page, 'civ_rail');
        await dragTiles(page, { x: 114, y: 122 }, { x: 125, y: 122 }, { shift: true });
        await selectTool(page, 'civ_factory');
        await clickTile(page, 116, 119);
        await clickTile(page, 118, 119);
        await clickTile(page, 120, 119);
        await selectTool(page, 'civ_freight_depot');
        await clickTile(page, 114, 121);
        await selectTool(page, 'civ_cargo_seaport');
        await clickTile(page, 126, 121);

        const res = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          for (let i = 0; i < 6; i++) st.stepWorldTick();
          return {
            freightToPort: st.transitLines.some((l) => l.mode === 'freight_rail' && (l.to.x >= 126 || l.from.x >= 126)),
          };
        });
        const shot = await captureAndVerify3D(page, path.join(getOutDir(), 'T4-011.png'));
        assert.equal(res.freightToPort, true, 'R5 violation: expected freight_rail connection into cargo_seaport');
        return { shot: shot.path };
      }),
  });

  reg.add({
    id: 'T4-012',
    tier: 4,
    feature: 'FEAT-06+FEAT-17',
    req: 'R4',
    baseline: false,
    title: 'Photo Mode & 4-Angle Camera Inspection Tour on rotated buildings (distinct renders + HUD hide)',
    fn: async () =>
      await runWithContext(getBrowser(), getBaseUrl(), 'T4-012', async (page) => {
        await prepareCleanArena(page, 110, 110, 32, 32);
        // Place 4 rotated freight_depots in cardinal orientations
        await selectTool(page, 'civ_freight_depot');
        await clickTile(page, 118, 120); // rot 0
        await page.keyboard.press('r');
        await clickTile(page, 122, 120); // rot 1
        await page.keyboard.press('r');
        await clickTile(page, 126, 120); // rot 2
        await page.keyboard.press('r');
        await clickTile(page, 130, 120); // rot 3

        await clickDom(page, '#btn-photo-mode');
        const photoHudState = await page.evaluate(() => {
          const checkHidden = (sel) => {
            const el = document.querySelector(sel);
            if (!el) return { exists: false };
            const st = getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            return {
              exists: true,
              opacity: st.opacity,
              display: st.display,
              pointerEvents: st.pointerEvents,
              w: rect.width,
              h: rect.height,
            };
          };
          const bar = document.getElementById('photo-mode-bar');
          return {
            bodyClass: document.body.classList.contains('photo-mode'),
            barHidden: bar ? bar.hidden : true,
            topBar: checkHidden('.top-bar'),
            leftDock: checkHidden('.left-dock'),
            rightDock: checkHidden('.right-dock'),
          };
        });
        assert.equal(photoHudState.bodyClass, true, 'Photo mode body class should activate');
        assert.equal(photoHudState.barHidden, false, '#photo-mode-bar should be visible in Photo Mode');
        for (const [label, info] of [
          ['.top-bar', photoHudState.topBar],
          ['.left-dock', photoHudState.leftDock],
          ['.right-dock', photoHudState.rightDock],
        ]) {
          assert.ok(info.exists, `${label} must exist`);
          assert.ok(
            info.display === 'none' || (info.opacity === '0' && info.pointerEvents === 'none'),
            `HUD ${label} should be hidden in Photo Mode, got ${JSON.stringify(info)}`
          );
        }

        await page.waitForFunction(() => !window.__isoDebug?.ux?.rotating?.(), null, { timeout: 10_000 });
        const angleShots = [];
        const observedRots = [];
        for (let rot = 0; rot < 4; rot++) {
          await page.waitForFunction(() => !window.__isoDebug?.ux?.rotating?.(), null, { timeout: 10_000 });
          await waitFor3DChunksReady(page);
          const camRot = await page.evaluate(() => window.__isoDebug.cam.rotation);
          observedRots.push(camRot);
          const shot = await captureAndVerify3D(page, path.join(getOutDir(), `T4-012-angle${rot}.png`));
          angleShots.push(shot.path);
          await page.keyboard.press('e');
          await page.waitForFunction(() => !window.__isoDebug?.ux?.rotating?.(), null, { timeout: 10_000 });
          await waitFor3DChunksReady(page);
        }

        assert.deepEqual(observedRots, [0, 1, 2, 3], `Expected camera rotation to cycle [0,1,2,3], got ${JSON.stringify(observedRots)}`);
        const wrappedRot = await page.evaluate(() => window.__isoDebug.cam.rotation);
        assert.equal(wrappedRot, 0, `Expected 4th E press to wrap cam.rotation back to 0, got ${wrappedRot}`);

        const decodedAngles = angleShots.map((p) => decodePngRgba(fs.readFileSync(p)));
        const angleDiffPcts = [];
        for (let i = 0; i < 4; i++) {
          const nextIdx = (i + 1) % 4;
          const d = diffRgbaBuffers(decodedAngles[i], decodedAngles[nextIdx], 8);
          angleDiffPcts.push(Math.round(d.changedPct * 100) / 100);
          assert.ok(
            d.changedPct > 5,
            `Expected distinct camera render between angle${i} and angle${nextIdx} (changedPct=${d.changedPct.toFixed(2)}%)`
          );
        }

        await page.keyboard.press('Escape');
        await page.waitForTimeout(100);
        const restoredHudState = await page.evaluate(() => {
          const checkVisible = (sel) => {
            const el = document.querySelector(sel);
            if (!el) return { exists: false };
            const st = getComputedStyle(el);
            return { exists: true, opacity: st.opacity, display: st.display, pointerEvents: st.pointerEvents };
          };
          const bar = document.getElementById('photo-mode-bar');
          return {
            photoExited: !document.body.classList.contains('photo-mode'),
            barHidden: bar ? bar.hidden : true,
            topBar: checkVisible('.top-bar'),
            leftDock: checkVisible('.left-dock'),
            rightDock: checkVisible('.right-dock'),
          };
        });
        assert.equal(restoredHudState.photoExited, true, 'Escape should exit Photo Mode cleanly');
        assert.equal(restoredHudState.barHidden, true, '#photo-mode-bar should hide after exiting Photo Mode');
        for (const [label, info] of [
          ['.top-bar', restoredHudState.topBar],
          ['.left-dock', restoredHudState.leftDock],
          ['.right-dock', restoredHudState.rightDock],
        ]) {
          assert.ok(
            info.display !== 'none' && info.opacity === '1' && info.pointerEvents !== 'none',
            `HUD ${label} should restore after Escape, got ${JSON.stringify(info)}`
          );
        }

        // Also assert buildingRot values were committed distinctly
        const rots = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          return [118, 122, 126, 130].map((x) => st.tiles[120][x]?.buildingRot);
        });
        assert.deepEqual(rots, [0, 1, 2, 3]);
        return { shots: angleShots, observedRots, angleDiffPcts };
      }),
  });
}
