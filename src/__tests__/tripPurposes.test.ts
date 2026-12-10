/**
 * Trip purposes (traffic overhaul): people do not only commute. The solver sends each neighbourhood's residents to
 * jobs (work), nearby shops (errands), clubs and parks (going out) and the far side of the city (long trips); each
 * purpose has its own reach and its own time of day. The diagnosis reads the same volumes to name hard spots and
 * their causes; the lens paints one purpose on the heatmap.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { runMultiModalTrafficSolver } from '../sim/trafficSolver.ts';
import {
  PHASE_LABELS,
  RUSH_PHASES,
  TRIP_PURPOSES,
  TRIP_PURPOSE_DEFS,
  dailyTripsFor,
  dominantPurpose,
  phaseTripVolume,
  purposeIntensity,
} from '../sim/tripPurposes.ts';
import { DIAG_CSS, renderTrafficDiagnosis, stackedBar } from '../ui/trafficDiagnosisView.ts';
import { diagnoseTraffic, buildPhaseProfile, delayForVc, HOT_VC } from '../sim/trafficDiagnosis.ts';
import { ALL_TRAFFIC, lensKey, lensLoadAt, type LensData } from '../sim/trafficLens.ts';
import { roadSpec } from '../sim/roadSpec.ts';
import { CONGESTED_TRAFFIC_LOAD } from '../sim/constants.ts';
import { MAP_SIZE } from '../types.ts';
import { buildTrafficGeometry } from '../render3d/overlays3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { CommuteStats, StructureType, Tile, TripPurpose } from '../types.ts';

const MORNING = 0.28;
const MIDDAY = 0.5;
const EVENING = 0.7;
const NIGHT = 0.95;

function blankWorld(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  w.getChosenCiv().era = 3;
  w.transitLines = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.districtId = null;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.roadCondition = 100;
      t.trafficLoad = 0;
      t.transitCoverage = 0;
    }
  }
  return w;
}

function place(w: WorldState, x: number, y: number, st: StructureType, zone: Tile['zone'], level = 3): void {
  const t = w.tiles[y][x];
  t.ownerCivId = w.getChosenCiv().id;
  t.structure = st;
  t.level = level as Tile['level'];
  t.zoneDensity = 3;
  t.zone = zone;
  t.powered = true;
}

/** One long street (y=64): homes in the middle, shops close by, offices a bit further, a factory and a club far away. */
function city(): WorldState {
  const w = blankWorld();
  const me = w.getChosenCiv().id;
  for (let x = 8; x <= 120; x++) {
    const t = w.tiles[64][x];
    t.ownerCivId = me;
    t.structure = 'road';
    t.roadStyle = 'street';
  }
  for (let i = 0; i < 6; i++) place(w, 60 + i, 63, 'apartment', 'residential');
  for (let i = 0; i < 2; i++) place(w, 68 + i, 63, 'market', 'commercial');
  for (let i = 0; i < 3; i++) place(w, 80 + i, 63, 'office_tower', 'commercial');
  for (let i = 0; i < 3; i++) place(w, 116 + i, 63, 'factory', 'industrial');
  place(w, 14, 63, 'nightclub', 'commercial');
  return w;
}

function solveAt(w: WorldState, dayTime: number): CommuteStats {
  w.dayTime = dayTime;
  runMultiModalTrafficSolver(w);
  return w.getChosenCiv().commuteStats!;
}

describe('trip purpose definitions', () => {
  it('every purpose peaks at >= 1 in some phase and stays within valid intensity bounds', () => {
    for (const p of TRIP_PURPOSES) {
      const vals = RUSH_PHASES.map((ph) => purposeIntensity(p, ph));
      if (p === 'tourism') {
        expect(Math.max(...vals)).toBe(1.25);
        expect(purposeIntensity('tourism', 'midday_freight')).toBe(1.25);
        for (const v of vals) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1.5);
        }
      } else {
        expect(Math.max(...vals)).toBe(1);
        for (const v of vals) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('each phase is about something different: commute at rush, errands at midday, going out at night', () => {
    const w = (ph: Parameters<typeof phaseTripVolume>[1]) => dominantPurpose(phaseTripVolume(1000, ph));
    expect(w('morning_rush')).toBe('work');
    expect(w('evening_rush')).toBe('work');
    expect(w('midday_freight')).toBe('errand');
    expect(w('quiet_night')).toBe('leisure');
  });

  it('errands reach the shortest, long trips the furthest', () => {
    const decay = (p: TripPurpose) => TRIP_PURPOSE_DEFS[p].decayTiles;
    expect(decay('errand')).toBeLessThan(decay('leisure'));
    expect(decay('leisure')).toBeLessThan(decay('longhaul'));
    expect(decay('work')).toBeGreaterThan(decay('errand'));
    expect(dailyTripsFor('work', 100)).toBe(100);
    expect(dailyTripsFor('longhaul', 100)).toBeLessThan(dailyTripsFor('errand', 100));
  });
});

describe('solver: why people travel', () => {
  it('reports each purpose with its own distance, and keeps the commute as the headline', () => {
    const w = city();
    const s = solveAt(w, MORNING);
    const bp = s.byPurpose!;
    expect(bp).toBeDefined();
    for (const p of TRIP_PURPOSES) expect(bp[p].dailyTrips, p).toBeGreaterThan(0);
    // The headline numbers are still the commute's
    expect(s.totalDailyTrips).toBe(bp.work.dailyTrips);
    // Errands stay close to home, long trips go far
    expect(bp.errand.avgDistTiles).toBeLessThan(bp.work.avgDistTiles);
    expect(bp.longhaul.avgDistTiles).toBeGreaterThan(bp.work.avgDistTiles);
    expect(bp.longhaul.avgDistTiles).toBeGreaterThanOrEqual(10);
    // A mix of short and long trips, as people really travel
    expect(s.shortTripSharePct).toBeGreaterThan(0);
    expect(s.longTripSharePct).toBeGreaterThan(0);
  });

  it('daily trip counts do not depend on the hour; the road load does', () => {
    const w = city();
    const m = solveAt(w, MORNING);
    const trips = TRIP_PURPOSES.map((p) => m.byPurpose![p].dailyTrips);
    const mVol = w.roadVolumeByPurpose!.map((a) => a.reduce((x, y) => x + y, 0));
    const n = solveAt(w, NIGHT);
    // (the venues' night pull shifts which zones are chosen, so a purpose may differ by a rounded trip or two)
    TRIP_PURPOSES.forEach((p, i) => expect(Math.abs(n.byPurpose![p].dailyTrips - trips[i]), p).toBeLessThanOrEqual(2));
    expect(n.totalDailyTrips).toBe(m.totalDailyTrips);
    const nVol = w.roadVolumeByPurpose!.map((a) => a.reduce((x, y) => x + y, 0));
    const [work, , leisure] = [0, 1, 2];
    expect(mVol[work]).toBeGreaterThan(nVol[work] * 5);
    expect(nVol[leisure]).toBeGreaterThan(mVol[leisure]);
  });

  it('the purposes add up to the road volume the load pass reads', () => {
    const w = city();
    solveAt(w, EVENING);
    const veh = w.roadVolumeVeh!;
    const deck = w.roadVolumeVehDeck!;
    const parts = w.roadVolumeByPurpose!;
    expect(parts).toHaveLength(TRIP_PURPOSES.length);
    let checked = 0;
    for (let i = 0; i < veh.length; i++) {
      const sum = parts.reduce((a, arr) => a + arr[i], 0);
      expect(Math.abs(sum - (veh[i] + deck[i]))).toBeLessThan(1e-3);
      if (sum > 0) checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('flows carry their purpose; commutes keep the commute category', () => {
    const w = city();
    solveAt(w, MORNING);
    const flows: Array<NonNullable<ReturnType<typeof w.odFlowIndex.get>>[number]> = [];
    w.odFlowIndex.forEach((b) => flows.push(...b));
    const cat = (p: TripPurpose) => flows.filter((f) => f.purpose === p).map((f) => f.category);
    expect(cat('work').length).toBeGreaterThan(0);
    expect(new Set(cat('work'))).toEqual(new Set(['commute']));
    expect(new Set(cat('errand'))).toEqual(new Set(['retail']));
    expect(new Set(cat('leisure'))).toEqual(new Set(['leisure']));
    expect(new Set(cat('longhaul'))).toEqual(new Set(['longhaul']));
    expect(flows.filter((f) => f.category === 'commute').every((f) => f.purpose === 'work')).toBe(true);
  });

  it('a city with no shops or clubs has only commutes and no errand trips', () => {
    const w = blankWorld();
    const me = w.getChosenCiv().id;
    for (let x = 20; x <= 70; x++) {
      const t = w.tiles[64][x];
      t.ownerCivId = me;
      t.structure = 'road';
      t.roadStyle = 'street';
    }
    for (let i = 0; i < 4; i++) place(w, 22 + i, 63, 'apartment', 'residential');
    for (let i = 0; i < 3; i++) place(w, 60 + i, 63, 'office_tower', 'commercial');
    const s = solveAt(w, MIDDAY);
    expect(s.byPurpose!.work.dailyTrips).toBeGreaterThan(0);
    expect(s.byPurpose!.errand.dailyTrips).toBe(0);
    expect(s.byPurpose!.leisure.dailyTrips).toBe(0);
    expect(s.byPurpose!.tourism.dailyTrips).toBe(0);
  });
});

describe('traffic diagnosis', () => {
  /** A street with synthetic volumes (index = TRIP_PURPOSES order) so causes are exact. */
  function jammedStreet(
    mix: [number, number, number, number, number?],
    overCap = 1.4
  ): { w: WorldState; civId: number } {
    const w = city();
    solveAt(w, MORNING);
    const cap = roadSpec(w.tiles[64][70]).capacity;
    const total = cap * overCap;
    const veh = new Float32Array(MAP_SIZE * MAP_SIZE);
    const parts = TRIP_PURPOSES.map(() => new Float32Array(MAP_SIZE * MAP_SIZE));
    const vals = TRIP_PURPOSES.map((_, idx) => mix[idx] ?? 0);
    const sum = vals.reduce((a, b) => a + b, 0);
    for (let x = 66; x <= 74; x++) {
      const i = 64 * MAP_SIZE + x;
      veh[i] = total;
      for (let p = 0; p < TRIP_PURPOSES.length; p++) parts[p][i] = (total * vals[p]) / sum;
    }
    w.roadVolumeVeh = veh;
    w.roadVolumeVehDeck = new Float32Array(MAP_SIZE * MAP_SIZE);
    w.roadVolumeByPurpose = parts;
    w.roadVcRatio = undefined; // the solver's v/c belongs to the solved volumes, not these synthetic ones
    return { w, civId: w.getChosenCiv().id };
  }

  it('finds the jammed stretch and names the commuters as the cause', () => {
    const { w, civId } = jammedStreet([85, 5, 5, 5]);
    const d = diagnoseTraffic(w, civId, w.getChosenCiv().commuteStats);
    expect(d.empty).toBe(false);
    expect(d.hotspots).toHaveLength(1);
    const h = d.hotspots[0];
    expect(h.cause).toBe('commute_crunch');
    expect(h.dominant).toBe('work');
    expect(h.level).toBe('jam');
    expect(h.tiles).toBe(9);
    expect(h.mix.work).toBeGreaterThanOrEqual(80);
    expect(h.y).toBe(64);
    expect(h.x).toBeGreaterThanOrEqual(66);
    expect(h.x).toBeLessThanOrEqual(74);
    expect(h.fixes.map((f) => f.kind)).toContain('transit');
    expect(h.fixes.length).toBeGreaterThan(0);
    expect(d.headline).toMatch(/jammed/);
  });

  it('gives different advice for a different crowd', () => {
    const cause = (mix: [number, number, number, number, number?]) => {
      const { w, civId } = jammedStreet(mix);
      return diagnoseTraffic(w, civId, w.getChosenCiv().commuteStats).hotspots[0];
    };
    const shop = cause([10, 80, 5, 5]);
    expect(shop.cause).toBe('shopping_crowd');
    expect(shop.fixes.map((f) => f.kind)).toContain('walkbike');
    const night = cause([5, 5, 85, 5]);
    expect(night.cause).toBe('night_out');
    expect(night.fixes.map((f) => f.kind)).toContain('garage');
    const through = cause([30, 10, 10, 50]);
    expect(through.cause).toBe('through_traffic');
    expect(through.fixes.map((f) => f.kind)).toContain('bypass');
    const tourism = cause([5, 5, 5, 5, 80]);
    expect(tourism.cause).toBe('tourism_crowd');
    expect(tourism.dominant).toBe('tourism');
    expect(tourism.fixes.map((f) => f.kind)).toContain('transit');
    const mixed = cause([30, 30, 20, 20]);
    expect(mixed.cause).toBe('mixed');
  });

  it('lists the busiest stretches as watch spots when nothing is hot, and nothing for an empty road', () => {
    const { w, civId } = jammedStreet([60, 20, 10, 10], 0.5);
    const d = diagnoseTraffic(w, civId, w.getChosenCiv().commuteStats);
    expect(0.5).toBeLessThan(HOT_VC);
    expect(d.hotspots.length).toBeGreaterThan(0);
    expect(d.hotspots.every((h) => h.level === 'watch')).toBe(true);
    expect(d.hotspots[0].fixes.length).toBe(1);
    // an owner with no roads gets no spots
    const none = diagnoseTraffic(w, civId + 999, w.getChosenCiv().commuteStats);
    expect(none.hotspots).toHaveLength(0);
  });

  it('is empty (and says so) before the solver has run', () => {
    const w = blankWorld();
    const d = diagnoseTraffic({ tiles: w.tiles, dayTime: MORNING }, w.getChosenCiv().id, undefined);
    expect(d.empty).toBe(true);
    expect(d.hotspots).toHaveLength(0);
    expect(d.headline).toMatch(/No traffic data/);
  });

  it('shows the day as four phases with the current one first-class', () => {
    const w = city();
    const stats = solveAt(w, MIDDAY);
    const profile = buildPhaseProfile(stats);
    expect(profile.map((p) => p.phase)).toEqual([...RUSH_PHASES]);
    expect(profile.find((p) => p.phase === 'morning_rush')!.dominant).toBe('work');
    expect(profile.find((p) => p.phase === 'quiet_night')!.dominant).toBe('leisure');
    const d = diagnoseTraffic(w, w.getChosenCiv().id, stats);
    expect(d.phase).toBe('midday_freight');
    expect(d.phaseLabel).toBe(PHASE_LABELS.midday_freight);
    expect(d.purposes).toHaveLength(TRIP_PURPOSES.length);
    expect(d.purposes.reduce((a, r) => a + r.tripSharePct, 0)).toBeGreaterThanOrEqual(98);
    expect(d.purposes.reduce((a, r) => a + r.tripSharePct, 0)).toBeLessThanOrEqual(102);
  });

  it('the same junction changes cause through the day on a real solve', () => {
    const w = city();
    const civ = w.getChosenCiv();
    const dom = (t: number) => {
      const s = solveAt(w, t);
      const d = diagnoseTraffic(w, civ.id, s);
      return d.purposes.reduce((a, b) => (b.loadSharePct > a.loadSharePct ? b : a)).purpose;
    };
    expect(dom(MORNING)).toBe('work');
    expect(dom(NIGHT)).toBe('leisure');
  });

  it('delay matches the solver curve, softer on roundabouts', () => {
    expect(delayForVc(0.5)).toBe(0);
    expect(delayForVc(1.5)).toBeGreaterThan(delayForVc(1.0));
    expect(delayForVc(1.5, { structure: 'roundabout' } as Tile)).toBeLessThan(delayForVc(1.5));
  });
});

describe('traffic lens', () => {
  const t = { structure: 'road', roadStyle: 'street', level: 1, roadCondition: 100 } as Tile;
  const cap = roadSpec(t).capacity;
  const vols = TRIP_PURPOSES.map(() => new Float32Array(MAP_SIZE * MAP_SIZE));
  vols[0][5] = cap; // commuters fill the road at tile 5
  vols[2][5] = cap / 2;

  it('"all traffic" defers to the tile', () => {
    expect(lensLoadAt({ lens: ALL_TRAFFIC, volumes: vols, phase: 'morning_rush' }, t, 5)).toBeUndefined();
    expect(lensLoadAt(null, t, 5)).toBeUndefined();
  });

  it('a purpose lens paints that purpose against the road capacity', () => {
    const d = (purpose: TripPurpose): LensData => ({ lens: { purpose, atPeak: false }, volumes: vols, phase: 'morning_rush' });
    expect(lensLoadAt(d('work'), t, 5)).toBe(Math.min(100, CONGESTED_TRAFFIC_LOAD));
    expect(lensLoadAt(d('leisure'), t, 5)).toBe(Math.round(CONGESTED_TRAFFIC_LOAD / 2));
    expect(lensLoadAt(d('errand'), t, 5)).toBe(0);
    expect(lensLoadAt({ lens: { purpose: 'work', atPeak: false }, volumes: undefined, phase: 'morning_rush' }, t, 5)).toBe(0);
  });

  it('"at peak" scales a purpose up to its busiest hour', () => {
    const now: LensData = { lens: { purpose: 'leisure', atPeak: false }, volumes: vols, phase: 'midday_freight' };
    const peak: LensData = { lens: { purpose: 'leisure', atPeak: true }, volumes: vols, phase: 'midday_freight' };
    expect(lensLoadAt(peak, t, 5)!).toBeGreaterThan(lensLoadAt(now, t, 5)!);
    // a purpose that is off at this hour has no peak to scale from
    const off: LensData = { lens: { purpose: 'leisure', atPeak: true }, volumes: vols, phase: 'morning_rush' };
    expect(lensLoadAt(off, t, 5)).toBe(0);
  });

  it('keys change with purpose, peak mode and phase, but not for "all"', () => {
    const a = lensKey({ lens: { purpose: 'work', atPeak: false }, volumes: vols, phase: 'morning_rush' });
    const b = lensKey({ lens: { purpose: 'work', atPeak: false }, volumes: vols, phase: 'quiet_night' });
    const c = lensKey({ lens: { purpose: 'work', atPeak: true }, volumes: vols, phase: 'morning_rush' });
    const d = lensKey({ lens: { purpose: 'work', atPeak: true }, volumes: vols, phase: 'quiet_night' });
    expect(new Set([a, b, c]).size).toBe(3);
    expect(c).toBe(d);
    expect(lensKey({ lens: ALL_TRAFFIC, volumes: vols, phase: 'morning_rush' })).toBe('all');
    expect(lensKey(null)).toBe('all');
  });
});

describe('diagnosis card html', () => {
  it('renders spots with jump and lens buttons, the day profile and the purpose rows', () => {
    const w = city();
    const stats = solveAt(w, EVENING);
    const d = diagnoseTraffic(w, w.getChosenCiv().id, stats);
    const html = renderTrafficDiagnosis(d);
    expect(html).toContain('Why people travel');
    expect(html).toContain('Through the day');
    expect(html).toContain('Hard spots');
    for (const p of TRIP_PURPOSES) {
      expect(html).toContain(`data-diag-lens="${p}"`);
      expect(html).toContain(TRIP_PURPOSE_DEFS[p].label);
    }
    for (const label of Object.values(PHASE_LABELS)) expect(html).toContain(label);
    if (d.hotspots.length > 0) expect(html).toMatch(/data-diag-jump="\d+,\d+"/);
    expect(html).not.toContain('undefined');
    expect(html).not.toContain('NaN');
  });

  it('says what to do when there is no data yet', () => {
    const w = blankWorld();
    const d = diagnoseTraffic({ tiles: w.tiles, dayTime: MORNING }, w.getChosenCiv().id, undefined);
    expect(renderTrafficDiagnosis(d)).toContain('No traffic data yet');
  });

  it('stacked bars drop empty segments and survive all-zero values', () => {
    const bar = stackedBar({ work: 3, errand: 0, leisure: 1, longhaul: 0, tourism: 0 });
    expect((bar.match(/<span/g) ?? []).length).toBe(2);
    expect(stackedBar({ work: 0, errand: 0, leisure: 0, longhaul: 0, tourism: 0 })).not.toContain('<span');
    expect(DIAG_CSS).toContain('#ux-traffic-diag');
  });
});

describe('traffic lens on the 3D heatmap', () => {
  it('paints a road red for the purpose that fills it and green for one that does not', () => {
    const w = blankWorld();
    const row = 120;
    for (let x = 100; x < 108; x++) {
      const t = w.tiles[row][x];
      t.ownerCivId = w.getChosenCiv().id;
      t.structure = 'road';
      t.roadStyle = 'street';
      t.trafficLoad = 90; // all traffic: jammed
      t.transitCoverage = 50;
    }
    const cap = roadSpec(w.tiles[row][100]).capacity;
    const vols = TRIP_PURPOSES.map(() => new Float32Array(MAP_SIZE * MAP_SIZE));
    for (let x = 100; x < 108; x++) vols[0][row * MAP_SIZE + x] = cap * 1.2; // commuters
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, 1);
    const colorOf = (lens?: LensData) => {
      const g = buildTrafficGeometry(w.tiles, mesh, lens);
      expect(g.tileCount).toBe(8);
      return Array.from(g.colors.slice(0, 3)); // first vertex r,g,b
    };
    const all = colorOf();
    const work = colorOf({ lens: { purpose: 'work', atPeak: false }, volumes: vols, phase: 'morning_rush' });
    const night = colorOf({ lens: { purpose: 'leisure', atPeak: false }, volumes: vols, phase: 'morning_rush' });
    expect(all[0]).toBeGreaterThan(all[1]); // red-ish
    expect(work[0]).toBeGreaterThan(work[1]); // commuters fill it
    expect(night[1]).toBeGreaterThan(night[0]); // the going-out crowd does not: green
    expect(colorOf({ lens: ALL_TRAFFIC, volumes: vols, phase: 'morning_rush' })).toEqual(all);
  });
});

describe('solver speed shortcuts', () => {
  it('the diagnosis reads the solver v/c and finds the same spots as recomputing capacities', () => {
    const w = city();
    const civ = w.getChosenCiv();
    const s = solveAt(w, MORNING);
    expect(w.roadVcRatio).toBeDefined();
    const fast = diagnoseTraffic(w, civ.id, s);
    const slow = diagnoseTraffic({ ...w, tiles: w.tiles, dayTime: w.dayTime, roadVolumeVeh: w.roadVolumeVeh, roadVolumeVehDeck: w.roadVolumeVehDeck, roadVolumeByPurpose: w.roadVolumeByPurpose, roadVcRatio: undefined }, civ.id, s);
    expect(fast.hotspots.map((h) => [h.x, h.y, h.tiles, h.level, h.cause])).toEqual(slow.hotspots.map((h) => [h.x, h.y, h.tiles, h.level, h.cause]));
    expect(fast.headline).toBe(slow.headline);
  });

  it('an idle purpose reuses its cached route: the same figures as a fresh search, and a road change re-searches', () => {
    const a = city();
    solveAt(a, MORNING); // leisure is idle at the morning rush: its routes are searched and cached
    const cached = solveAt(a, MORNING).byPurpose!;
    const b = city(); // a new map: nothing cached
    const fresh = solveAt(b, MORNING).byPurpose!;
    for (const p of TRIP_PURPOSES) {
      expect(cached[p].dailyTrips).toBe(fresh[p].dailyTrips);
      expect(cached[p].avgMin).toBe(fresh[p].avgMin);
      expect(cached[p].carSharePct).toBe(fresh[p].carSharePct);
    }
    // Cut the road between the homes and the shops: the cached routes are dropped, so no flow drives through the gap
    const crosses = (w: WorldState): boolean =>
      [...w.odFlowIndex.values()].some((fl) => fl.some((f) => f.purpose === 'leisure' && f.path?.some((c) => c.x === 66 && c.y === 64)));
    expect(crosses(a)).toBe(true);
    const t = a.tiles[64][66];
    t.structure = 'none';
    t.roadStyle = undefined;
    const after = solveAt(a, MORNING).byPurpose!;
    expect(Number.isFinite(after.leisure.avgMin)).toBe(true);
    expect(crosses(a)).toBe(false);
  });
});
