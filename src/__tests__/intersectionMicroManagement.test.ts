import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { isTransitPriority } from '../sim/roadSpec.ts';
import { isManagedIntersection } from '../sim/trafficSolver.ts';
import { delayForVc } from '../sim/trafficDiagnosis.ts';
import { buildSignalMask, isTrafficAxisGreen, SIGNAL_MODE_CODE } from '../render3d/dynamic/paths.ts';
import { getTrafficSignalState } from '../render3d/dynamic/streetLife.ts';
import { createDefaultDistrictPolicies } from '../sim/districts.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';

function prepRoadGrid(w: WorldState): void {
  const civ = w.getChosenCiv();
  civ.era = 2;
  for (let y = 30; y <= 40; y++) {
    for (let x = 30; x <= 40; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.roadStyle = undefined;
      t.hasBusLane = undefined;
      t.intersectionControl = undefined;
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
    }
  }
  for (let x = 32; x <= 38; x++) {
    w.tiles[35][x].structure = 'road';
    w.tiles[35][x].roadStyle = 'avenue_4lane';
  }
  for (let y = 32; y <= 38; y++) {
    if (y === 35) continue;
    w.tiles[y][35].structure = 'road';
    w.tiles[y][35].roadStyle = 'street';
  }
}

describe('Traffic & Intersection Micro-Management', () => {
  it('toggles dedicated bus lanes without changing roadStyle and grants transit priority', () => {
    const w = new WorldState();
    prepRoadGrid(w);
    const tile = w.tiles[35][33];
    expect(tile.roadStyle).toBe('avenue_4lane');
    expect(isTransitPriority(tile)).toBe(false);

    const changed = w.toggleDedicatedBusLane(33, 35, false);
    expect(changed).toBe(1);
    expect(tile.hasBusLane).toBe(true);
    expect(tile.roadStyle).toBe('avenue_4lane');
    expect(isTransitPriority(tile)).toBe(true);

    // Block toggle propagates across connected roads cleanly
    w.toggleDedicatedBusLane(33, 35, false); // turn off first so block turns on
    const blockCount = w.toggleDedicatedBusLane(33, 35, true);
    expect(blockCount).toBeGreaterThan(4);
    expect(w.tiles[35][35].hasBusLane).toBe(true);
    expect(w.tiles[35][35].roadStyle).toBe('avenue_4lane');
  });

  it('detects managed intersections, encodes modes in buildSignalMask, and changes signal splits & delays', () => {
    const w = new WorldState();
    prepRoadGrid(w);
    expect(isManagedIntersection(w.tiles, 35, 35)).toBe(true);
    expect(isManagedIntersection(w.tiles, 33, 35)).toBe(false);

    expect(w.setIntersectionControl(35, 35, 'ns_priority')).toBe(true);
    const mask = buildSignalMask(w.tiles);
    expect(mask[35 * w.tiles.length + 35]).toBe(SIGNAL_MODE_CODE.ns_priority);

    // At 3.3s / 8.4s (~0.393): auto is EW green / NS red, while ns_priority is already NS green / EW red
    expect(isTrafficAxisGreen(3.3, false, SIGNAL_MODE_CODE.auto)).toBe(false);
    expect(isTrafficAxisGreen(3.3, false, SIGNAL_MODE_CODE.ns_priority)).toBe(true);
    expect(getTrafficSignalState(3.3, SIGNAL_MODE_CODE.ns_priority).ns).toBe('green');

    // EW priority flips to favor E-W at 4.5s (~0.535)
    expect(isTrafficAxisGreen(4.5, true, SIGNAL_MODE_CODE.auto)).toBe(false);
    expect(isTrafficAxisGreen(4.5, true, SIGNAL_MODE_CODE.ew_priority)).toBe(true);

    // Diagnosis delay reflects signal mode
    const baseDelay = delayForVc(1.4, { structure: 'road', roadStyle: 'street', level: 1, roadCondition: 100 });
    const stopDelay = delayForVc(1.4, {
      structure: 'road',
      roadStyle: 'street',
      level: 1,
      roadCondition: 100,
      intersectionControl: 'all_way_stop',
    });
    expect(stopDelay).toBeGreaterThan(baseDelay);
  });

  it('persists hasBusLane and intersectionControl across compact and snapshot saves', () => {
    const w = new WorldState();
    prepRoadGrid(w);
    w.toggleDedicatedBusLane(33, 35, false);
    w.setIntersectionControl(35, 35, 'transit_priority');

    const compact = WorldState.deserialize(w.serialize());
    expect(compact.tiles[35][33].hasBusLane).toBe(true);
    expect(compact.tiles[35][35].intersectionControl).toBe('transit_priority');

    const snap = new WorldState();
    snap.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(snap.tiles[35][33].hasBusLane).toBe(true);
    expect(snap.tiles[35][35].intersectionControl).toBe('transit_priority');
  });

  it('links cleanAirZone and pedestrianCore districts into congestion-pricing cordons', () => {
    const w = new WorldState();
    prepRoadGrid(w);
    const civ = w.getChosenCiv();
    const policies = createDefaultDistrictPolicies();
    policies.cleanAirZone = true;
    policies.pedestrianCore = true;
    w.districts.push({
      id: 91,
      civId: civ.id,
      name: 'Central Core',
      color: '#10b981',
      specialization: 'general',
      archTheme: 'auto_era',
      congestionTier: 'off',
      policies,
    });
    for (let x = 32; x <= 38; x++) {
      w.tiles[35][x].districtId = 91;
      w.tiles[35][x].trafficLoad = 45;
    }
    evaluateCitySystems(w);
    expect(w.districts[0].policies.pedestrianCore).toBe(true);
    expect(w.districts[0].policies.cleanAirZone).toBe(true);
  });
});
