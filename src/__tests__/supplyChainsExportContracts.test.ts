import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK, WATER_Y } from '../render3d/coords3d.ts';
import { FreightVehicles3D, buildFreightTruckGeometry } from '../render3d/dynamic/freightVehicles3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import {
  acceptExportContract,
  cancelExportContract,
  ensureCivSupplyEconomy,
  refreshExportContracts,
  setPortImportEnabled,
  SUPPLY_CHAIN_ORDER,
} from '../sim/exportContracts.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { renderSupplyChain } from '../ui/supplyChainView.ts';
import { ARCHETYPE_IDS } from '../render3d/dynamic/types.ts';

function makeIndustryWorld(): WorldState {
  const w = new WorldState('living_pantheon', 707, false, { rivals: false });
  w.infiniteMana = true;
  const civ = w.getChosenCiv()!;
  civ.era = 3;
  for (let y = 14; y <= 30; y++) {
    for (let x = 14; x <= 30; x++) {
      const t = w.tiles[y][x];
      t.terrain = y >= 26 ? 'water' : 'grass';
      t.elevation = y >= 26 ? 0 : 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
      t.powered = true;
      t.watered = true;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
    }
  }
  w.tiles[16][16].structure = 'nuclear_plant';
  w.tiles[16][16].buildProgress = 100;
  w.tiles[16][16].powered = true;
  return w;
}

function makeBatches(): ChunkBatches {
  return {
    ground: new GeoBatch(),
    solid: new GeoBatch(),
    metal: new GeoBatch(),
    glass: new GeoBatch(),
    emissive: new GeoBatch(),
    water: new GeoBatch(),
  };
}

describe('Supply Chains, Specialized Industry & Export Contracts', () => {
  it('links steel_mill -> auto_plant, supports zero-smog semiconductor_fab, and credits port imports', () => {
    const w = makeIndustryWorld();
    const civ = w.getChosenCiv()!;

    // Place cargo_quay at shore (18,25) + steel_mill (18,21) + auto_plant (21,21) + semiconductor_fab (24,21) connected by road y=23
    for (let x = 17; x <= 26; x++) {
      w.tiles[23][x].structure = 'road';
      w.tiles[23][x].buildProgress = 100;
    }
    w.tiles[24][18].structure = 'road';
    w.tiles[24][18].buildProgress = 100;

    w.applyToolToTiles('civ_cargo_quay', [{ x: 18, y: 25 }]);
    w.applyToolToTiles('civ_steel_mill', [{ x: 18, y: 21 }]);
    w.applyToolToTiles('civ_auto_plant', [{ x: 21, y: 22 }]);
    w.applyToolToTiles('civ_semiconductor_fab', [{ x: 24, y: 21 }]);

    for (const row of w.tiles) {
      for (const t of row) {
        if (t.structure !== 'none') {
          t.powered = true;
          t.buildProgress = 100;
        }
      }
    }

    // Without port imports and without local mines, ore input is missing; enabling port import ore+silicon supplies steel_mill & fab
    let eco = evaluateBusinessEcosystem(w.tiles, civ);
    expect(eco.tileBonuses.get(w.tiles[21][18])?.note).not.toContain('B2B Linked:');

    setPortImportEnabled(civ, 'ore', true);
    setPortImportEnabled(civ, 'silicon', true);
    eco = evaluateBusinessEcosystem(w.tiles, civ);
    expect(eco.tileBonuses.get(w.tiles[21][18])?.note).toContain('B2B Linked:');
    expect(eco.tileBonuses.get(w.tiles[22][21])?.note).toContain('Steel');
    expect(eco.tileBonuses.get(w.tiles[21][24])?.note).toContain('B2B Linked:');

    // Zero-smog check for isolated semiconductor_fab
    const cleanW = makeIndustryWorld();
    for (const row of cleanW.tiles) {
      for (const tile of row) {
        tile.structure = 'none';
        tile.zone = 'none';
        tile.multiTileOrigin = null;
        tile.multiTileSize = null;
      }
    }
    cleanW.applyToolToTiles('civ_semiconductor_fab', [{ x: 20, y: 20 }]);
    cleanW.tiles[20][20].buildProgress = 100;
    cleanW.tiles[20][20].powered = true;
    const reports = evaluateCitySystems(cleanW);
    expect(reports.get(cleanW.chosenCivId)!.avgPollution).toBe(0);
    expect(cleanW.tiles[20][20].pollution).toBe(0);
  });

  it('spawns and delivers freight_truck cargo to credit local profits and complete export contracts', () => {
    const w = makeIndustryWorld();
    const civ = w.getChosenCiv()!;
    const { exportContracts } = ensureCivSupplyEconomy(civ);
    refreshExportContracts(civ, w.totalTicks);
    expect(civ.exportContracts!.length).toBeGreaterThanOrEqual(4);

    const steelOffer = exportContracts.find((c) => c.chain === 'steel_auto' && c.status === 'available')!;
    expect(steelOffer).toBeDefined();
    expect(acceptExportContract(civ, steelOffer.id, w.totalTicks)).toBe(true);
    expect(cancelExportContract(civ, steelOffer.id)).toBe(true);
    expect(acceptExportContract(civ, steelOffer.id, w.totalTicks)).toBe(true);

    // Road corridor from (18, 22) -> (20, 22)
    for (let x = 18; x <= 20; x++) {
      w.tiles[22][x].structure = 'road';
      w.tiles[22][x].buildProgress = 100;
    }
    // A quay at each end: only a truck that drives to the port counts toward an export order
    for (const x of [17, 21]) {
      w.tiles[22][x].structure = 'cargo_quay';
      w.tiles[22][x].buildProgress = 100;
    }

    const startGold = civ.gold;
    const truck = w.spawnUnit({
      role: 'freight_truck',
      civId: civ.id,
      x: 19.8,
      y: 22.5,
      tx: 20.5,
      ty: 22.5,
      state: 'move',
      homeX: 18,
      homeY: 22,
      railDestX: 20,
      railDestY: 22,
      cargoChain: 'steel_auto',
      cargoValue: 5,
      carryType: 'none',
      carryAmount: 0,
      hp: 120,
      maxHp: 120,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
    });

    stepUnitsRealtime(w, 2.0);
    expect(truck.hp).toBeGreaterThan(0);
    expect(civ.gold).toBeGreaterThan(startGold);
    expect(civ.supplyProfits!.steel_auto).toBeGreaterThan(0);
    expect(civ.supplyProfits!.totalDeliveredCount).toBeGreaterThanOrEqual(1);
    expect(steelOffer.deliveredUnits).toBeGreaterThanOrEqual(1);

    // Delivering remaining units completes the contract and awards rewardGold
    steelOffer.deliveredUnits = steelOffer.targetUnits - 1;
    truck.berthTimer = 0;
    truck.state = 'move';
    truck.x = 18.4;
    truck.railDestX = 18;
    truck.railDestY = 22;
    truck.homeX = 20;
    truck.homeY = 22;
    truck.cachedPath = undefined;
    stepUnitsRealtime(w, 2.0);
    expect(steelOffer.status).toBe('completed');
    expect(civ.supplyProfits!.exportEarnings).toBeGreaterThanOrEqual(steelOffer.rewardGold);
  });

  it('builds finite 3D Steel Mill, Semiconductor Fab, FreightVehicles3D pools, and Export Contract HTML', () => {
    expect(ARCHETYPE_IDS).toHaveLength(91); // +pride_float, +pride_float_trans, +pride_banner [feat-pride]

    for (const ch of SUPPLY_CHAIN_ORDER) {
      const geo = buildFreightTruckGeometry(ch);
      expect(geo.getAttribute('position').count).toBeGreaterThan(20);
      geo.dispose();
    }

    const root = new THREE.Group();
    const fv = new FreightVehicles3D(root);
    const w = makeIndustryWorld();
    const civ = w.getChosenCiv()!;
    fv.update(w, 20, 20, 40);
    const poolGroup = root.children[0] as THREE.Group;
    expect(poolGroup.children).toHaveLength(4);
    expect(poolGroup.children.every((m) => (m as THREE.InstancedMesh).count === 0 && !m.visible)).toBe(true);

    w.applyToolToTiles('civ_steel_mill', [{ x: 18, y: 20 }]);
    w.applyToolToTiles('civ_semiconductor_fab', [{ x: 22, y: 20 }]);
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.structure !== 'none') {
          t.powered = true;
          t.buildProgress = 100;
        }
      }
    }

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
    const batches = makeBatches();
    const ctx: ChunkBuildContext = {
      state: w,
      tiles: w.tiles,
      mesh,
      x0: CHUNK,
      y0: CHUNK,
      x1: CHUNK * 2,
      y1: CHUNK * 2,
      season: 'Summer',
      batches,
    };
    buildBuildingsChunk(ctx);
    expect(batches.solid.pos.length).toBeGreaterThan(100);
    for (let i = 0; i < batches.solid.pos.length; i++) {
      expect(Number.isFinite(batches.solid.pos[i])).toBe(true);
    }

    evaluateCitySystems(w);
    const html = renderSupplyChain(civ.supplyChainReport!, civ.businessEcosystem, civ);
    expect(html).toContain('data-port-import="ore"');
    expect(html).toContain('data-accept-contract=');
    expect(html).toContain('Steel &amp; Auto');
    fv.dispose();
  });

  it('prevents duplicate freight spawns on return trip, lifts bridge trucks, gates contracts by chain, and gates unpaid imports', () => {
    // 1) Duplicate-route check against returning freight truck + 2) bridge height in FreightVehicles3D
    const w = makeIndustryWorld();
    const civ = w.getChosenCiv()!;
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.x < 14 || t.x > 30 || t.y < 14 || t.y > 30) {
          t.structure = 'none';
          t.zone = 'none';
          t.multiTileOrigin = null;
          t.multiTileSize = null;
        }
      }
    }
    w.units.length = 0;
    w.tiles[21][18].structure = 'farm';
    w.tiles[21][18].buildProgress = 100;
    w.tiles[21][20].structure = 'food_plant';
    w.tiles[21][20].buildProgress = 100;
    for (let x = 18; x <= 20; x++) {
      w.tiles[22][x].structure = x === 19 ? 'bridge' : 'road';
      w.tiles[22][x].roadDir = 2;
      w.tiles[22][x].buildProgress = 100;
      if (x === 19) {
        w.tiles[22][x].terrain = 'water';
        w.tiles[22][x].elevation = 0;
      }
    }

    w.spawnUnit({
      role: 'freight_truck',
      civId: civ.id,
      x: 19.5,
      y: 22.5,
      tx: 18.5,
      ty: 22.5,
      state: 'return',
      homeX: 20,
      homeY: 22,
      railDestX: 18,
      railDestY: 22,
      cargoChain: 'food',
      cargoValue: 2,
      carryType: 'none',
      carryAmount: 0,
      hp: 120,
      maxHp: 120,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
    });
    w.totalTicks = 3;
    stepCivilizationsTick(w);
    expect(w.units.filter((u) => u.civId === civ.id && u.role === 'freight_truck')).toHaveLength(1);

    const root = new THREE.Group();
    const fv = new FreightVehicles3D(root);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
    fv.update(w, 19.5, 22.5, 40, mesh);
    const foodMesh = root.children[0].children[0] as THREE.InstancedMesh;
    expect(foodMesh.count).toBe(1);
    const m = new THREE.Matrix4();
    foodMesh.getMatrixAt(0, m);
    expect(m.elements[13]).toBeGreaterThan(WATER_Y + 0.1);
    fv.dispose();

    // 3) Export contracts require real matching chain structures rather than pop/other chains
    const { exportContracts } = ensureCivSupplyEconomy(civ);
    refreshExportContracts(civ, w.totalTicks);
    const cleanOffer = exportContracts.find((c) => c.chain === 'clean_tech' && c.status === 'available')!;
    const steelOffer = exportContracts.find((c) => c.chain === 'steel_auto' && c.status === 'available')!;
    expect(acceptExportContract(civ, cleanOffer.id, w.totalTicks)).toBe(true);
    expect(acceptExportContract(civ, steelOffer.id, w.totalTicks)).toBe(true);
    evaluateCitySystems(w);
    evaluateCitySystems(w);
    expect(cleanOffer.deliveredUnits).toBe(0);
    expect(steelOffer.deliveredUnits).toBe(0);

    // 4) Port imports are not credited when civ cannot afford tariff (gold === 0)
    const iw = makeIndustryWorld();
    const iciv = iw.getChosenCiv()!;
    iw.tiles[23][18].structure = 'road';
    iw.tiles[24][18].structure = 'road';
    iw.applyToolToTiles('civ_cargo_quay', [{ x: 18, y: 25 }]);
    iw.applyToolToTiles('civ_steel_mill', [{ x: 18, y: 21 }]);
    for (const row of iw.tiles) {
      for (const t of row) {
        if (t.structure !== 'none') {
          t.powered = true;
          t.buildProgress = 100;
        }
      }
    }
    setPortImportEnabled(iciv, 'ore', true);
    iciv.gold = 0;
    const unpaidEco = evaluateBusinessEcosystem(iw.tiles, iciv);
    expect(unpaidEco.tileBonuses.get(iw.tiles[21][18])?.note ?? '').not.toContain('B2B Linked:');

    iciv.gold = 500;
    const paidEco = evaluateBusinessEcosystem(iw.tiles, iciv);
    expect(paidEco.tileBonuses.get(iw.tiles[21][18])?.note).toContain('B2B Linked:');
  });
});
