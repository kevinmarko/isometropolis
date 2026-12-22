import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, isCombatUnitRole, isMunicipalVehicleRole } from '../sim/constants.ts';
import {
  CEMETERY_CAPACITY_PER_LOT,
  DEATHCARE_MIN_POP,
  deathcareHappinessPenalty,
  deathcareHealthPenalty,
  stepDeathcareTick,
} from '../sim/deathcare.ts';
import { WorldState } from '../sim/engine.ts';
import { build, countDegenerate, findCoplanarOverlaps, maxEmis, OX, OY, place, resetPatch, resetTile } from './helpers/render3dProbe.ts';

describe('Deathcare: Cemeteries, Crematoria & Hearses', () => {
  it('defines cemetery, crematorium, tools, and hearse classification', () => {
    expect(STRUCTURE_DEFS.cemetery.minEra).toBe(1);
    expect(STRUCTURE_DEFS.crematorium.minEra).toBe(3);
    expect(TOOL_DEFS.civ_cemetery.goldCost).toBeGreaterThan(0);
    expect(TOOL_DEFS.civ_crematorium.goldCost).toBeGreaterThan(0);
    expect(isMunicipalVehicleRole('hearse')).toBe(true);
    expect(isCombatUnitRole('hearse')).toBe(false);
  });

  it('accumulates mortality above DEATHCARE_MIN_POP and relieves load via Cemetery & Crematorium', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = DEATHCARE_MIN_POP + 340;
    civ.health = 80;

    // No facilities: pendingDeceased climbs and penalties kick in once > 4
    const owned: typeof w.tiles[0] = [];
    for (let i = 0; i < 12; i++) {
      stepDeathcareTick(w, civ, owned, true);
    }
    expect(civ.pendingDeceased ?? 0).toBeGreaterThan(4);
    expect(deathcareHealthPenalty(civ)).toBeGreaterThan(0);
    expect(deathcareHappinessPenalty(civ)).toBeGreaterThan(0);
    expect(civ.deathcareReport?.status).not.toBe('healthy');

    // Add a completed cemetery and powered crematorium
    const cem = w.tiles[20][20];
    cem.ownerCivId = civ.id;
    cem.structure = 'cemetery';
    cem.buildProgress = 100;
    cem.level = 1;
    cem.roadConnected = true;
    cem.cemeteryUsed = 0;
    owned.push(cem);

    const crem = w.tiles[20][23];
    crem.ownerCivId = civ.id;
    crem.structure = 'crematorium';
    crem.buildProgress = 100;
    crem.level = 1;
    crem.roadConnected = true;
    crem.powered = true;
    crem.watered = true;
    owned.push(crem);

    for (let i = 0; i < 10; i++) {
      stepDeathcareTick(w, civ, owned, true);
    }
    expect(civ.pendingDeceased ?? 0).toBeLessThanOrEqual(4);
    expect(deathcareHealthPenalty(civ)).toBe(0);
    expect(civ.deathcareReport?.status).toBe('healthy');
    expect(civ.deathcareReport?.cemeteryCapacity).toBe(CEMETERY_CAPACITY_PER_LOT);
  });

  it('caps cemetery burials at capacity and stops absorbing when full', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 450;
    const cem = w.tiles[20][20];
    cem.ownerCivId = civ.id;
    cem.structure = 'cemetery';
    cem.buildProgress = 100;
    cem.level = 1;
    cem.roadConnected = true;
    cem.cemeteryUsed = CEMETERY_CAPACITY_PER_LOT - 2;
    civ.pendingDeceased = 10;

    stepDeathcareTick(w, civ, [cem], true);
    expect(cem.cemeteryUsed).toBe(CEMETERY_CAPACITY_PER_LOT);
    expect(civ.pendingDeceased).toBeGreaterThan(5);
  });

  it('spawns and moves hearse units from cemeteries and survives compact + snapshot save round-trip', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.gold = 5000;
    civ.wood = 500;
    civ.stone = 500;
    for (let x = 20; x <= 26; x++) {
      w.tiles[20][x].terrain = 'grass';
      w.tiles[20][x].elevation = 1;
      w.tiles[20][x].ownerCivId = civ.id;
      w.tiles[21][x].terrain = 'grass';
      w.tiles[21][x].elevation = 1;
      w.tiles[21][x].ownerCivId = civ.id;
    }
    w.tiles[20][20].structure = 'cemetery';
    w.tiles[20][20].buildProgress = 100;
    w.tiles[20][20].cemeteryUsed = 0; // edge value 0 must survive compact save
    w.tiles[20][22].structure = 'road';
    w.tiles[20][22].buildProgress = 100;
    w.tiles[20][23].structure = 'house';
    w.tiles[20][23].buildProgress = 100;
    civ.pendingDeceased = 7;

    const hearse = w.spawnUnit({
      role: 'hearse',
      civId: civ.id,
      x: 20.5,
      y: 20.5,
      tx: 23.5,
      ty: 20.5,
      homeX: 20,
      homeY: 20,
      hp: 80,
      maxHp: 80,
      attack: 0,
      state: 'idle',
      carryType: 'none',
      carryAmount: 0,
      cooldown: 0,
      era: 1,
      animPhase: 0,
      stateTimer: 0,
    });
    expect(hearse.role).toBe('hearse');
    w.stepRealtime(0.25);

    const compact = w.serialize();
    const loaded = WorldState.deserialize(compact);
    expect(loaded.tiles[20][20].structure).toBe('cemetery');
    expect(loaded.tiles[20][20].cemeteryUsed).toBe(0);
    expect(loaded.getCiv(civ.id)?.pendingDeceased).toBe(7);
    expect(loaded.units.some((u) => u.role === 'hearse')).toBe(true);

    // Snapshot round-trip + old-save default (no cemeteryUsed/pendingDeceased)
    const snap = JSON.parse(JSON.stringify(loaded.toSnapshot()));
    const restored = new WorldState();
    restored.restoreFromSnapshot(snap);
    expect(restored.tiles[20][20].cemeteryUsed).toBe(0);

    const legacyRaw = JSON.parse(compact);
    delete legacyRaw.civs[0].pendingDeceased;
    const legacyLoaded = WorldState.deserialize(JSON.stringify(legacyRaw));
    expect(legacyLoaded.getCiv(civ.id)?.pendingDeceased).toBe(0);
  });

  it('builds overlap-free, finite, power-respecting 3D geometry for cemetery and crematorium', () => {
    const w = new WorldState();
    for (const row of w.tiles) for (const t of row) resetTile(t);
    w.districts = [];
    const mesh = new TerrainMeshCache();

    for (const st of ['cemetery', 'crematorium'] as const) {
      resetPatch(w);
      const t = place(w, OX, OY, st, 3, true, 1);
      if (st === 'cemetery') {
        t.multiTileOrigin = { x: OX, y: OY };
        t.multiTileSize = { w: 2, h: 2 };
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]] as const) {
          const sub = place(w, OX + dx, OY + dy, st, 3, true, 1);
          sub.multiTileOrigin = { x: OX, y: OY };
          sub.multiTileSize = { w: 2, h: 2 };
        }
      }
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
      const litBatches = build(w, mesh);
      const litList = [litBatches.solid, litBatches.emissive, litBatches.glass, litBatches.metal];
      expect(litBatches.solid.pos.length, `${st} solid tris`).toBeGreaterThan(0);
      for (const bat of litList) expect(countDegenerate(bat), `${st} degenerate tris`).toBe(0);
      expect(findCoplanarOverlaps(litList), `${st} coplanar overlaps`).toEqual([]);
      expect(maxEmis(litBatches), `${st} lit emissive`).toBeGreaterThan(0);

      // Unpowered must emit zero emissive
      resetPatch(w);
      const u = place(w, OX, OY, st, 3, false, 1);
      if (st === 'cemetery') {
        u.multiTileOrigin = { x: OX, y: OY };
        u.multiTileSize = { w: 2, h: 2 };
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]] as const) {
          const sub = place(w, OX + dx, OY + dy, st, 3, false, 1);
          sub.multiTileOrigin = { x: OX, y: OY };
          sub.multiTileSize = { w: 2, h: 2 };
        }
      }
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 2);
      const darkBatches = build(w, mesh);
      expect(maxEmis(darkBatches), `${st} unpowered emissive`).toBe(0);
    }
  });

  it('preserves fractional cemetery burials below 0.5/tick and drops coverage when full', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = DEATHCARE_MIN_POP + 20; // ~0.175 deaths/tick (< 0.5)
    const cem = w.tiles[20][20];
    cem.ownerCivId = civ.id;
    cem.structure = 'cemetery';
    cem.buildProgress = 100;
    cem.level = 1;
    cem.roadConnected = true;
    cem.cemeteryUsed = 0;

    let prev = 0;
    for (let i = 0; i < 10; i++) {
      stepDeathcareTick(w, civ, [cem], true);
      expect(cem.cemeteryUsed ?? 0).toBeGreaterThan(prev);
      prev = cem.cemeteryUsed ?? 0;
    }
    expect(cem.cemeteryUsed ?? 0).toBeGreaterThan(1);

    // Filling the last fraction of a cemetery drops open rate / coverage to 0
    civ.population = 450;
    cem.cemeteryUsed = CEMETERY_CAPACITY_PER_LOT - 0.25;
    civ.pendingDeceased = 5;
    const filledRep = stepDeathcareTick(w, civ, [cem], true);
    expect(cem.cemeteryUsed).toBe(CEMETERY_CAPACITY_PER_LOT);
    expect(filledRep.coveragePct).toBe(0);
  });
});
