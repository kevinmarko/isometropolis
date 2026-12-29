import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  STRUCTURE_DEFS,
  getFixedMultiTileDims,
  getStructureServiceRadius,
} from '../sim/constants.ts';
import {
  evaluateCivTelecom,
  getTileTelecomSignal,
  stampTelecomGrid,
  telecomOutputMultipliers,
} from '../sim/telecom.ts';
import {
  correctionsHappinessPenalty,
  prisonLotCapacity,
  recordCrimeArrest,
  rehabLotCapacity,
  stepCorrectionsTick,
} from '../sim/corrections.ts';
import { resolveIncident } from '../sim/incidents.ts';
import { HEATMAP_LENS_DEFS, telecomSignalColor, tileTelecomSignalScore } from '../sim/heatmapMetrics.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import { Frame as FrameCls, type Batches, type Frame, type Lot } from '../render3d/buildings/kit.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { isUpgradeableSocialFacility } from '../sim/serviceCapacity.ts';
import { canPlaceDecreeAtInWorld, type PlacementValidationHost } from '../sim/world/placementValidation.ts';
import type { CityIncident, Tile } from '../types.ts';

function makeTestLot(
  st: 'cell_tower' | 'fiber_hub' | 'prison' | 'rehab_center',
  opts: { lit?: number; level?: number; rot?: 0 | 1 } = {}
): { lot: Lot; batches: Batches } {
  const dims = getFixedMultiTileDims(st, opts.rot ?? 0) ?? { w: 1, h: 1 };
  const batches: Batches = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  const f: Frame = new FrameCls(batches, 0, 0, 0, 0);
  const lot: Lot = {
    f,
    hu: dims.w * 0.5,
    hv: dims.h * 0.5,
    y0: 0,
    tx: 120,
    ty: 120,
    w: dims.w,
    h: dims.h,
    era: 3,
    level: (opts.level ?? 2) as Tile['level'],
    density: 3,
    style: 'brick',
    theme: 'auto_era',
    district: null,
    lit: opts.lit ?? 1,
    abandoned: false,
    damaged: false,
    scorched: false,
    waterSides: [false, false, false, false],
    railSides: [false, false, false, false],
    waterWorld: [false, false, false, false],
    railWorld: [false, false, false, false],
    r: (salt: number) => {
      const s = Math.sin(salt * 12.9898 + 78.233) * 43758.5453;
      return s - Math.floor(s);
    },
    civCol: [0.2, 0.4, 0.8],
  } as unknown as Lot;
  return { lot, batches };
}

function makeTown(): WorldState {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.population = 400;
  civ.gold = 5000;
  civ.wood = 5000;
  civ.stone = 5000;
  for (let y = 110; y <= 130; y++) {
    for (let x = 110; x <= 130; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  return w;
}

describe('Wave 3: Telecom/Internet & Prison/Rehabilitation', () => {
  it('registers all 4 structures with correct eras, footprints, upgradeability, and hilltop rule', () => {
    expect(STRUCTURE_DEFS.cell_tower.minEra).toBe(2);
    expect(STRUCTURE_DEFS.fiber_hub.minEra).toBe(3);
    expect(STRUCTURE_DEFS.prison.minEra).toBe(2);
    expect(STRUCTURE_DEFS.rehab_center.minEra).toBe(3);
    expect(getFixedMultiTileDims('fiber_hub')).toEqual({ w: 2, h: 1 });
    expect(getFixedMultiTileDims('prison')).toEqual({ w: 2, h: 2 });
    expect(getFixedMultiTileDims('rehab_center')).toEqual({ w: 2, h: 1 });
    expect(isUpgradeableSocialFacility('prison')).toBe(true);
    expect(isUpgradeableSocialFacility('rehab_center')).toBe(true);
    expect(getStructureServiceRadius('cell_tower')).toBeGreaterThanOrEqual(9);
    expect(getStructureServiceRadius('fiber_hub')).toBeGreaterThanOrEqual(12);

    const w = makeTown();
    const hill = w.tiles[115][115];
    hill.elevation = 3;
    const host = w as unknown as PlacementValidationHost;
    expect(canPlaceDecreeAtInWorld(host, hill, 'cell_tower')).toBe(true);
    expect(canPlaceDecreeAtInWorld(host, hill, 'fiber_hub')).toBe(false);
  });

  it('stamps telecom signal with hilltop bonus, boosts offices/tech, and registers Signal lens', () => {
    const w = makeTown();
    const civ = w.getChosenCiv();
    const civMap = new Map([[civ.id, civ]]);
    const office = w.tiles[120][120];
    office.structure = 'office_tower';
    office.zone = 'commercial';
    const dc = w.tiles[120][122];
    dc.structure = 'data_center';
    dc.zone = 'commercial';

    const tower = w.tiles[120][112];
    tower.structure = 'cell_tower';
    tower.elevation = 1;
    stampTelecomGrid(w, [tower], civMap);
    const flatSig = getTileTelecomSignal(w, 125, 120);

    tower.elevation = 2; // hilltop +4 range & +12 peak!
    stampTelecomGrid(w, [tower], civMap);
    const hillSig = getTileTelecomSignal(w, 125, 120);
    expect(hillSig).toBeGreaterThan(flatSig);

    const hub = w.tiles[121][120];
    hub.structure = 'fiber_hub';
    hub.multiTileOrigin = { x: 120, y: 121 };
    hub.multiTileSize = { w: 2, h: 1 };
    stampTelecomGrid(w, [tower, hub, dc], civMap);
    const rep = evaluateCivTelecom(w, civ, [tower, hub, office, dc]);
    expect(rep.coveragePct).toBe(100);
    expect(rep.officeBoostPct).toBeGreaterThan(0);
    expect(rep.techBoostPct).toBeGreaterThan(0);
    const mults = telecomOutputMultipliers(civ);
    expect(mults.officeMult).toBeGreaterThan(1);
    expect(mults.techMult).toBeGreaterThan(1);

    expect(HEATMAP_LENS_DEFS.some((d) => d.id === 'telecom')).toBe(true);
    expect(telecomSignalColor(0.8).every((c) => c >= 0 && c <= 1)).toBe(true);
    expect(tileTelecomSignalScore(office, w)).toBeGreaterThan(0.5);
  });

  it('tracks police arrests -> prison/rehab custody, overcrowding recidivism, and save round-trips', () => {
    const w = makeTown();
    const civ = w.getChosenCiv();
    const inc: CityIncident = {
      id: 99,
      civId: civ.id,
      kind: 'crime',
      x: 120,
      y: 120,
      w: 1,
      h: 1,
      structure: 'market',
      severity: 3,
      phase: 'on_scene',
      progress: 1,
      startedAtTick: 0,
      covered: true,
    };
    resolveIncident(w, inc);
    expect(civ.totalArrests).toBeGreaterThan(0);
    expect(civ.inmateCount).toBeGreaterThan(0);

    // Overcrowd without a prison -> recidivism crime delta + happiness penalty
    civ.inmateCount = 120;
    const overRep = stepCorrectionsTick(w, civ, [w.tiles[120][120]], false);
    expect(overRep.status).toBe('overcrowded');
    expect(overRep.recidivismCrimeDelta).toBeGreaterThan(0);
    expect(correctionsHappinessPenalty(civ)).toBeGreaterThan(0);

    // Add serviced prison (Lv 2 = 160 inmates) + rehab center (Lv 1 = 40 beds)
    const p = w.tiles[122][120];
    p.structure = 'prison';
    p.level = 2;
    p.multiTileOrigin = { x: 120, y: 122 };
    p.multiTileSize = { w: 2, h: 2 };
    const r = w.tiles[122][124];
    r.structure = 'rehab_center';
    r.level = 1;
    r.multiTileOrigin = { x: 124, y: 122 };
    r.multiTileSize = { w: 2, h: 1 };
    expect(prisonLotCapacity(p)).toBe(160);
    expect(rehabLotCapacity(r)).toBe(40);

    const balancedRep = stepCorrectionsTick(w, civ, [p, r], true);
    expect(balancedRep.status).toBe('stable');
    expect(balancedRep.recidivismCrimeDelta).toBe(0);
    expect(correctionsHappinessPenalty(civ)).toBe(0);

    // Arrest with active rehab diverts share into rehabCount
    const prevRehab = civ.rehabCount ?? 0;
    recordCrimeArrest(w, civ, 3);
    expect(civ.rehabCount ?? 0).toBeGreaterThan(prevRehab);

    // Compact save round-trip
    const raw = w.serialize();
    const loaded = WorldState.deserialize(raw);
    expect(loaded.tiles[122][120].structure).toBe('prison');
    expect(loaded.tiles[122][124].structure).toBe('rehab_center');
    expect(loaded.getChosenCiv().inmateCount).toBe(civ.inmateCount);
    expect(loaded.getChosenCiv().rehabCount).toBe(civ.rehabCount);
    expect(loaded.getChosenCiv().totalArrests).toBe(civ.totalArrests);
  });

  it('builds finite, dark-when-unpowered 3D geometry for all 4 structures across rotations', () => {
    for (const st of ['cell_tower', 'fiber_hub', 'prison', 'rehab_center'] as const) {
      for (const rot of [0, 1] as const) {
        const litCase = makeTestLot(st, { lit: 1, rot });
        BUILDING_BUILDERS[st](litCase.lot);
        const litSolidVerts = litCase.batches.s.pos.length + litCase.batches.m.pos.length;
        expect(litSolidVerts).toBeGreaterThan(0);
        expect(litCase.batches.e.pos.length).toBeGreaterThan(0);

        const darkCase = makeTestLot(st, { lit: 0, rot });
        BUILDING_BUILDERS[st](darkCase.lot);
        expect(darkCase.batches.e.pos.length).toBe(0);
      }
    }
  });
});
