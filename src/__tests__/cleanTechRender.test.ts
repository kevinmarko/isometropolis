/**
 * Clean-tech plant visuals (docs/plans/2026-12-19-clean-tech-megaprojects.md, Task A2): the offshore wind farm, the
 * heliostat solar tower and the grid battery park, plus the spinning offshore rotors in KineticInfra3D.
 * Covers the 3D rules (finite, inside the lot, overlap-free, dark when unpowered / abandoned / damaged, glows when
 * powered, under the triangle budget, each design its own) and the rotor pool (no rotors when idle or cullR 0).
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK, ELEV_UNIT, hash01 } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { CLEAN_TECH_BUILDERS } from '../render3d/buildings/cleanTech/index.ts';
import {
  buildBatteryPark,
  buildHeliostatTower,
  buildOffshoreWind,
  heliostatMirrorSites,
  offshoreTurbineSites,
} from '../render3d/buildings/cleanTech/plants.ts';
import { lotLocalToWorld, resolveRideLotFrame } from '../render3d/buildings/ridePaths.ts';
import { KineticInfra3D } from '../render3d/dynamic/kineticInfra.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type StructureType, type Tile } from '../types.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  ctxFor,
  findCoplanarOverlaps,
  maxEmis,
  resetPatch,
  resetTile,
} from './helpers/render3dProbe.ts';

type Design = 'offshore_wind' | 'heliostat_tower' | 'battery_park';
const DESIGNS: Design[] = ['offshore_wind', 'heliostat_tower', 'battery_park'];

function sizeOf(st: Design): { w: number; h: number } {
  const dims = getFixedMultiTileDims(st);
  if (!dims) throw new Error(`${st} has no fixed footprint`);
  return dims;
}

interface SetupOpts {
  /** Lot origin (defaults to the probe origin). */
  x?: number;
  y?: number;
  powered?: boolean;
  /** Cardinal facing set on the tile (0..3); undefined lets the street decide. */
  rot?: number;
  hp?: number;
  vacant?: boolean;
  /** false puts an offshore lot on dry grass (the generic building harness does that). */
  water?: boolean;
}

describe('clean-tech plants: 3D models', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  function setup(st: Design, o: SetupOpts = {}): void {
    resetPatch(world);
    // the offshore sea and the lot sweep reach past the probe's own reset patch
    for (let y = OY - 3; y <= OY + 11; y++) for (let x = OX - 3; x <= OX + 11; x++) resetTile(world.tiles[y][x]);
    const x0 = o.x ?? OX;
    const y0 = o.y ?? OY;
    const { w: fw, h: fh } = sizeOf(st);
    const wantWater = st === 'offshore_wind' && o.water !== false;
    if (wantWater) {
      // open sea around the 2x2 footprint
      for (let y = y0 - 2; y <= y0 + fh + 1; y++) {
        for (let x = x0 - 2; x <= x0 + fw + 1; x++) {
          const t = world.tiles[y][x];
          t.terrain = 'water';
          t.elevation = 0;
        }
      }
    } else {
      for (let x = x0 - 1; x <= x0 + fw; x++) world.tiles[y0 + fh][x].structure = 'road';
    }
    for (let dy = 0; dy < fh; dy++) {
      for (let dx = 0; dx < fw; dx++) {
        const t = world.tiles[y0 + dy][x0 + dx];
        t.structure = st;
        t.structureEra = 3;
        t.level = 2;
        t.powered = o.powered ?? true;
        t.maxHp = STRUCTURE_DEFS[st].maxHp;
        t.hp = o.hp ?? t.maxHp;
        t.vacantSince = o.vacant ? 5 : undefined;
        t.buildingRot = o.rot as Tile['buildingRot'];
        t.multiTileOrigin = { x: x0, y: y0 };
        t.multiTileSize = { w: fw, h: fh };
      }
    }
  }

  function allBatches(b: ChunkBatches): GeoBatch[] {
    return [b.solid, b.emissive, b.glass, b.metal];
  }

  function triCount(b: ChunkBatches): number {
    return allBatches(b).reduce((n, x) => n + x.pos.length / 9, 0);
  }

  function bounds(b: ChunkBatches): { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; finite: boolean } {
    const r = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity, finite: true };
    for (const batch of [...allBatches(b), b.beam!]) {
      for (let i = 0; i < batch.pos.length; i += 3) {
        const x = batch.pos[i], y = batch.pos[i + 1], z = batch.pos[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) r.finite = false;
        r.minX = Math.min(r.minX, x);
        r.maxX = Math.max(r.maxX, x);
        r.minY = Math.min(r.minY, y);
        r.maxY = Math.max(r.maxY, y);
        r.minZ = Math.min(r.minZ, z);
        r.maxZ = Math.max(r.maxZ, z);
      }
    }
    return r;
  }

  /** Lot origins whose dice give each offshore layout (1 or 2 turbines). */
  function offshoreSpot(twin: boolean): [number, number] {
    for (let y = OY; y <= OY + 4; y++) {
      for (let x = OX; x <= OX + 4; x++) {
        const n = offshoreTurbineSites((salt) => hash01(x, y, salt)).length;
        if ((n === 2) === twin) return [x, y];
      }
    }
    throw new Error('no spot with that layout in range');
  }

  it('routes the three structure types to these builders', () => {
    expect(CLEAN_TECH_BUILDERS.offshore_wind).toBe(buildOffshoreWind);
    expect(CLEAN_TECH_BUILDERS.heliostat_tower).toBe(buildHeliostatTower);
    expect(CLEAN_TECH_BUILDERS.battery_park).toBe(buildBatteryPark);
  });

  it('emits geometry, finite and non-degenerate, for every design', () => {
    for (const st of DESIGNS) {
      setup(st);
      const b = build(world, mesh);
      expect(triCount(b), `${st} triangles`).toBeGreaterThan(300);
      expect(bounds(b).finite, `${st} finite`).toBe(true);
      for (const batch of allBatches(b)) expect(countDegenerate(batch), `${st} degenerate`).toBe(0);
    }
  });

  it('stays inside its lot at every facing (and for both offshore layouts)', () => {
    const failures: string[] = [];
    const cases: Array<[Design, number, number]> = [
      ['offshore_wind', ...offshoreSpot(false)],
      ['offshore_wind', ...offshoreSpot(true)],
      ['heliostat_tower', OX, OY],
      ['battery_park', OX, OY],
    ];
    for (const [st, x, y] of cases) {
      const { w: fw, h: fh } = sizeOf(st);
      for (const rot of [0, 1, 2, 3]) {
        setup(st, { x, y, rot });
        const bb = bounds(build(world, mesh));
        const label = `${st} @${x},${y} rot=${rot}`;
        if (!bb.finite) failures.push(`${label}: non-finite vertex`);
        if (bb.minX < x - 0.03 || bb.maxX > x + fw + 0.03 || bb.minZ < y - 0.03 || bb.maxZ > y + fh + 0.03) {
          failures.push(`${label}: outside lot x ${bb.minX.toFixed(3)}..${bb.maxX.toFixed(3)} z ${bb.minZ.toFixed(3)}..${bb.maxZ.toFixed(3)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('has no overlapping coplanar faces (powered, unpowered, every facing)', () => {
    const failures: string[] = [];
    const cases: Array<[Design, number, number]> = [
      ['offshore_wind', ...offshoreSpot(false)],
      ['offshore_wind', ...offshoreSpot(true)],
      ['heliostat_tower', OX, OY],
      ['battery_park', OX, OY],
    ];
    for (const [st, x, y] of cases) {
      for (const rot of [undefined, 0, 1, 2, 3]) {
        for (const powered of [true, false]) {
          setup(st, { x, y, rot, powered });
          const hits = findCoplanarOverlaps(allBatches(build(world, mesh)));
          if (hits.length) {
            failures.push(`${st} @${x},${y} rot=${rot} powered=${powered}: ${hits.slice(0, 4).map((h) => `n=${h.normal.map((q) => q.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('is dark when unpowered, abandoned or damaged', () => {
    for (const st of DESIGNS) {
      const states: Array<[string, SetupOpts]> = [
        ['unpowered', { powered: false }],
        ['abandoned', { vacant: true }],
        ['damaged', { hp: 10 }],
      ];
      for (const [label, o] of states) {
        setup(st, o);
        const b = build(world, mesh);
        expect(maxEmis(b), `${st} ${label} emissive`).toBe(0);
        expect(b.emissive.useEmis, `${st} ${label} useEmis`).toBe(false);
        expect(b.beam!.pos.length, `${st} ${label} beam`).toBe(0);
      }
    }
  });

  it('glows when powered: red aviation light, receiver cap and beams, status lights', () => {
    setup('offshore_wind');
    const off = build(world, mesh);
    expect(maxEmis(off), 'offshore beacon').toBeGreaterThanOrEqual(1);

    setup('heliostat_tower');
    const helio = build(world, mesh);
    const capGlow = Array.from(helio.emissive.emis).filter((e) => e >= 2.5 && e < 3);
    expect(capGlow.length, 'receiver cap in the steady accent band (2.5+)').toBeGreaterThan(0);
    expect(helio.beam!.pos.length, 'beam to the receiver').toBeGreaterThan(0);
    // the cap is the highest light in the lot: it sits at the top of the tower
    let capTop = 0;
    for (let i = 0; i < helio.emissive.emis.length; i++) {
      if (helio.emissive.emis[i] >= 2.5 && helio.emissive.emis[i] < 3) capTop = Math.max(capTop, helio.emissive.pos[i * 3 + 1]);
    }
    expect(capTop, 'cap near the top of a ~1.6 tall tower').toBeGreaterThan(1.4);

    setup('battery_park');
    const bat = build(world, mesh);
    const values = Array.from(bat.emissive.emis).filter((e) => e > 0);
    expect(values.length, 'status lights').toBeGreaterThan(0);
    // status lights sit in the window band 0.12..0.9 (never neon); only the yard lamp heads are steady accents (2.5+)
    for (const e of values) expect(e < 0.9 || e >= 2.5, `battery emissive ${e} is a window-band light or a steady lamp`).toBe(true);
    expect(values.some((e) => e >= 0.12 && e < 0.9), 'status light rows in the window band').toBe(true);
    expect(values.some((e) => e >= 2.5), 'yard lamp heads').toBe(true);
    expect(Array.from(bat.solid.emis).filter((e) => e > 0), 'no glow outside the light rows and lamps').toEqual([]);
    expect(bat.beam!.pos.length).toBe(0);
  });

  it('keeps every emissive value in a legal band: nothing dim, nothing in the discarded 2.0-2.5 gap', () => {
    for (const st of DESIGNS) {
      for (const rot of [undefined, 0, 1, 2, 3]) {
        setup(st, { rot });
        const b = build(world, mesh);
        for (const e of Array.from(b.emissive.emis)) {
          if (e === 0) continue;
          expect(e >= 0.12 && (e <= 2.0 || e >= 2.5), `${st} rot=${rot} emissive ${e}`).toBe(true);
        }
        // the solid, glass and metal batches never glow on their own (maxEmis scans all four, so swap in the solid twice)
        expect(maxEmis({ ...b, emissive: b.solid } as ChunkBatches), `${st} solid, glass and metal batches`).toBe(0);
      }
    }
  });

  it('stays under 12,000 triangles and every design has its own triangle count', () => {
    const counts = new Map<Design, number>();
    for (const st of DESIGNS) {
      const worst = Math.max(
        ...[undefined, 0, 1, 2, 3].map((rot) => {
          setup(st, { rot });
          return triCount(build(world, mesh));
        })
      );
      expect(worst, `${st} triangle budget`).toBeLessThan(12000);
      setup(st);
      counts.set(st, triCount(build(world, mesh)));
    }
    expect(new Set(counts.values()).size, JSON.stringify([...counts])).toBe(3);
  });

  it('builds the same triangles every time (no Math.random)', () => {
    for (const st of DESIGNS) {
      setup(st);
      const a = Array.from(build(world, mesh).solid.pos);
      setup(st);
      const b = Array.from(build(world, mesh).solid.pos);
      expect(b, st).toEqual(a);
    }
  });

  it('looks different from lot to lot (dice come from the lot)', () => {
    const sig = (st: Design, x: number, y: number): number => {
      setup(st, { x, y });
      return triCount(build(world, mesh));
    };
    const offshore = new Set<number>();
    for (const twin of [false, true]) offshore.add(sig('offshore_wind', ...offshoreSpot(twin)));
    expect(offshore.size, 'single and twin offshore layouts differ').toBe(2);
  });

  /** Count of vertices in the powered build whose emissive value is within `tol` of `target`. */
  function emisCount(b: ChunkBatches, target: number, tol = 0.012): number {
    let n = 0;
    for (const e of Array.from(b.emissive.emis)) if (Math.abs(e - target) < tol) n++;
    return n;
  }

  describe('offshore wind farm', () => {
    it('lights the foundation at night: amber deck glow and floodlights, red beacons, a lit tower door', () => {
      setup('offshore_wind');
      const b = build(world, mesh);
      expect(emisCount(b, 2.55), 'amber deck skirt').toBeGreaterThan(0);
      expect(emisCount(b, 2.8), 'deck floodlights').toBeGreaterThanOrEqual(3 * 8);
      expect(emisCount(b, 2.6), 'tower door').toBeGreaterThan(0);
      // red aviation beacons are neon-band (0.9-2.0), a nacelle one and a mid-tower one per turbine
      const beacon = Array.from(b.emissive.emis).filter((e) => e >= 0.9 && e <= 2.0).length;
      expect(beacon, 'aviation beacons').toBeGreaterThanOrEqual(2 * 8);
      // the deck lamps sit on the foundation, low in the lot; the beacons are the highest lights
      let lampTop = 0, beaconTop = 0;
      for (let i = 0; i < b.emissive.emis.length; i++) {
        const e = b.emissive.emis[i], y = b.emissive.pos[i * 3 + 1];
        if (e >= 2.5) lampTop = Math.max(lampTop, y);
        else if (e >= 0.9) beaconTop = Math.max(beaconTop, y);
      }
      expect(beaconTop, 'beacon above every lamp').toBeGreaterThan(lampTop);
    });

    it('floats yellow special-mark buoys only on open water, with an amber lamp that is dark unpowered', () => {
      let wet = 0;
      for (let y = OY; y <= OY + 4; y++) {
        for (let x = OX; x <= OX + 4; x++) {
          setup('offshore_wind', { x, y });
          wet += emisCount(build(world, mesh), 2.7);
          setup('offshore_wind', { x, y, water: false });
          expect(emisCount(build(world, mesh), 2.7), `land lot ${x},${y} has no buoy`).toBe(0);
          setup('offshore_wind', { x, y, powered: false });
          expect(maxEmis(build(world, mesh)), `unpowered lot ${x},${y}`).toBe(0);
        }
      }
      expect(wet, 'some lots get a buoy').toBeGreaterThan(0);
    });

    it('lays out 1 or 2 large rotors, fully inside the 2x2 lot, from the lot dice only', () => {
      const seen = new Set<number>();
      for (let i = 0; i < 400; i++) {
        const r = (salt: number): number => hash01(i * 7 + 3, i * 13 + 5, salt);
        const sites = offshoreTurbineSites(r);
        seen.add(sites.length);
        expect(sites.length).toBeGreaterThanOrEqual(1);
        expect(sites.length).toBeLessThanOrEqual(2);
        expect(offshoreTurbineSites(r)).toEqual(sites);
        for (const s of sites) {
          const blade = 0.34 * s.k;
          expect(blade, 'large rotor').toBeGreaterThan(0.45);
          // rotor disc lies in the v-y plane facing +u: it must clear the lot in v and stay above the sea
          expect(Math.abs(s.v) + blade).toBeLessThan(0.98);
          expect(s.hubY - blade).toBeGreaterThan(0.45);
          expect(Math.abs(s.u)).toBeLessThan(0.9);
          expect(s.hubU).toBeGreaterThan(s.u);
          expect(s.hubU).toBeLessThan(0.97);
        }
      }
      expect([...seen].sort()).toEqual([1, 2]);
    });

    it('stands on the sea floor: foundation reaches below the lot base on water, nothing below the base on land', () => {
      setup('offshore_wind');
      const sea = bounds(build(world, mesh));
      expect(sea.minY, 'pile goes into the water').toBeLessThan(-0.05);
      expect(sea.maxY, 'rotor hub height').toBeGreaterThan(1.0);
      // no ground pad on open water: nothing flat close to the base
      const solid = build(world, mesh).solid;
      let lowUpFacing = 0;
      for (let i = 0; i < solid.pos.length; i += 9) {
        const ny = solid.nor[i + 1];
        const top = Math.max(solid.pos[i + 1], solid.pos[i + 4], solid.pos[i + 7]);
        if (ny > 0.9 && top < 0.05) lowUpFacing++;
      }
      expect(lowUpFacing, 'no pad under the turbine').toBe(0);

      setup('offshore_wind', { water: false });
      const land = bounds(build(world, mesh));
      // the generic building harness (graphicsMeshAndCache) requires minY >= tile base - 0.005 for a plain building
      expect(land.minY).toBeGreaterThanOrEqual(ELEV_UNIT - 0.005);
    });
  });

  describe('heliostat solar tower', () => {
    it('places 40-60 mirror tiles on concentric rings inside the 4x4 lot, clear of the tower and the gate road', () => {
      for (let i = 0; i < 60; i++) {
        const r = (salt: number): number => hash01(i * 11 + 1, i * 17 + 2, salt);
        const sites = heliostatMirrorSites(r);
        expect(sites.length, `lot ${i}`).toBeGreaterThanOrEqual(40);
        expect(sites.length, `lot ${i}`).toBeLessThanOrEqual(60);
        expect(heliostatMirrorSites(r)).toEqual(sites);
        const rings = new Set(sites.map((s) => s.ring));
        expect(rings.size, 'concentric rings').toBeGreaterThanOrEqual(3);
        for (const s of sites) {
          expect(Math.hypot(s.u, s.v)).toBeGreaterThan(0.6);
          expect(Math.hypot(s.u, s.v)).toBeLessThan(1.85);
          // gate road: nothing within 0.2 of the +v axis
          if (s.v > 0) expect(Math.abs(s.u)).toBeGreaterThan(0.2);
        }
      }
    });

    it('blazes at night: warm-falloff receiver stack, perimeter lamps, a lit control cabin window', () => {
      setup('heliostat_tower');
      const b = build(world, mesh);
      for (const e of [2.62, 2.8, 2.92]) expect(emisCount(b, e), `receiver band ${e}`).toBeGreaterThan(0);
      expect(emisCount(b, 2.75), 'lamp heads').toBeGreaterThanOrEqual(8 * 10);
      expect(emisCount(b, 2.6), 'molten-salt tank band').toBeGreaterThan(0);
      const windows = Array.from(b.emissive.emis).filter((e) => e >= 0.12 && e < 0.9);
      expect(windows.length, 'cabin window in the window band').toBeGreaterThan(0);
      // the receiver is the highest steady light, lamps stay low
      let lampTop = 0;
      for (let i = 0; i < b.emissive.emis.length; i++) if (Math.abs(b.emissive.emis[i] - 2.75) < 0.012) lampTop = Math.max(lampTop, b.emissive.pos[i * 3 + 1]);
      expect(lampTop, 'lamp posts are low').toBeLessThan(0.6);
      // beams are in the beam batch and never in the opaque emissive one
      expect(b.beam!.pos.length / 9, 'receiver beams').toBeGreaterThanOrEqual(4 * 4);
    });

    it('far view keeps the mirror rings, the tower and the glowing cap while dropping the per-mirror detail', () => {
      setup('heliostat_tower');
      world.markAllRenderDirty();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const lodCtx = (): ReturnType<typeof ctxFor> => {
        const ctx = ctxFor(world, mesh, 1, 1);
        const nb = (): GeoBatch => new GeoBatch().enableLod();
        ctx.batches = { solid: nb(), emissive: nb(), glass: nb(), metal: nb(), beam: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() };
        return ctx;
      };
      const ctx = lodCtx();
      buildBuildingsChunk(ctx);
      const tri = (b: GeoBatch | null): number => (b ? b.vertexCount / 3 : 0);
      const keys = ['solid', 'emissive', 'glass', 'metal'] as const;
      let core = 0, near = 0, far = 0;
      for (const k of keys) {
        core += tri(ctx.batches[k]);
        near += tri(ctx.batches[k].lodNear);
        far += tri(ctx.batches[k].lodFar);
      }
      expect(near, 'mirror tiles are near-only detail').toBeGreaterThan(500);
      expect(far, 'ring bands stand in for them far away').toBeGreaterThan(0);
      expect(core + far, 'far view is cheaper').toBeLessThan((core + near) * 0.7);
      // the glowing cap is core geometry: still lit in the far view
      expect(Array.from(ctx.batches.emissive.emis).some((e) => e >= 2.5 && e < 3), 'cap is not in the near-only detail').toBe(true);
    });
  });

  describe('battery park', () => {
    it('only the status lights and yard lamps glow, and it is the same 3x2 yard whichever way it faces', () => {
      for (const rot of [0, 1, 2, 3]) {
        setup('battery_park', { rot });
        const b = build(world, mesh);
        const vals = Array.from(b.emissive.emis).filter((e) => e > 0);
        const windows = vals.filter((e) => e < 0.9);
        const lamps = vals.filter((e) => e >= 2.5);
        expect(windows.length + lamps.length, `rot ${rot}: nothing between the bands`).toBe(vals.length);
        expect(windows.length / 3, `rot ${rot} status light triangles`).toBeGreaterThan(60);
        expect(lamps.length / 3, `rot ${rot} lamp head triangles`).toBeGreaterThanOrEqual(6 * 10);
        expect(maxEmis(b), `rot ${rot}`).toBeLessThan(3);
      }
    });

    it('lights cool: LED edge strips are blue-white, state-of-charge cells green / amber / red', () => {
      setup('battery_park');
      const b = build(world, mesh);
      const cols = b.emissive.col;
      let cool = 0, green = 0;
      for (let i = 0; i < b.emissive.emis.length; i++) {
        const e = b.emissive.emis[i];
        if (e <= 0 || e >= 0.9) continue;
        const r = cols[i * 3], g = cols[i * 3 + 1], bl = cols[i * 3 + 2];
        if (bl > r && bl >= g * 0.9) cool++;
        else if (g > r && g > bl) green++;
      }
      expect(cool, 'cool edge strips').toBeGreaterThan(0);
      expect(green, 'green charge cells').toBeGreaterThan(0);
    });
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
/* Offshore rotors in the shared wind-turbine instance pool                                                      */
/* ------------------------------------------------------------------------------------------------------------ */

function emptyWorld(): WorldState {
  const w = new WorldState();
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.powered = true;
      t.missingUtility = 'none';
      t.buildProgress = 100;
      t.onFire = 0;
      t.blockaded = false;
    }
  }
  w.weather = [];
  w.season = 'Summer';
  w.markAllRenderDirty();
  return w;
}

function placeOffshore(world: WorldState, ox: number, oy: number, opts: Partial<Tile> = {}): Tile {
  const st: StructureType = 'offshore_wind';
  for (let y = oy - 1; y <= oy + 2; y++) {
    for (let x = ox - 1; x <= ox + 2; x++) {
      world.tiles[y][x].terrain = 'water';
      world.tiles[y][x].elevation = 0;
    }
  }
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const c = world.tiles[oy + dy][ox + dx];
      c.structure = st;
      c.ownerCivId = 1;
      c.structureEra = 3;
      c.level = 1;
      c.maxHp = STRUCTURE_DEFS[st].maxHp;
      c.hp = c.maxHp;
      c.buildProgress = 100;
      c.powered = true;
      c.multiTileOrigin = { x: ox, y: oy };
      c.multiTileSize = { w: 2, h: 2 };
      Object.assign(c, opts);
    }
  }
  world.markAllRenderDirty();
  return world.tiles[oy][ox];
}

function findPool(root: THREE.Group, name: string): THREE.InstancedMesh {
  let found: THREE.InstancedMesh | null = null;
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.name === name) found = o as THREE.InstancedMesh;
  });
  if (!found) throw new Error(`Missing pool: ${name}`);
  return found;
}

function visibleMeshes(root: THREE.Group): number {
  let n = 0;
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.visible) n++;
  });
  return n;
}

function countPools(root: THREE.Group): number {
  let n = 0;
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) n++;
  });
  return n;
}

const NO_EMITTER: DynamicEmitter = {
  emitVehicle: () => {},
  emitWake: () => {},
  emitTrailFromPoints: () => {},
  emitLight: () => {},
};

describe('offshore rotors in KineticInfra3D', () => {
  it('draws no rotor when the map is empty, and none when cullR is 0', () => {
    const world = emptyWorld();
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    kin.update(world, 0.016, 1.0, 0, 50, 50, 100, NO_EMITTER);
    expect(kin.getActiveCounts().windTurbines).toBe(0);
    expect(visibleMeshes(root)).toBe(0);

    placeOffshore(world, 50, 50);
    kin.invalidate();
    kin.update(world, 0.016, 1.5, 0, 50, 50, 50, NO_EMITTER);
    expect(kin.getActiveCounts().windTurbines, 'rotors when in range').toBeGreaterThanOrEqual(1);
    expect(visibleMeshes(root)).toBe(1);

    kin.update(world, 0.016, 1.6, 0, 50, 50, 0, NO_EMITTER);
    expect(kin.getActiveCounts().windTurbines, 'cullR 0').toBe(0);
    expect(visibleMeshes(root), 'cullR 0 meshes').toBe(0);
    kin.dispose();
  });

  it('adds no pool or draw call: offshore rotors ride the land turbine pool', () => {
    const world = emptyWorld();
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const before = countPools(root);
    placeOffshore(world, 50, 50);
    kin.update(world, 0.016, 1.0, 0, 50, 50, 50, NO_EMITTER);
    expect(countPools(root)).toBe(before);
    const sites = offshoreTurbineSites((salt) => hash01(50, 50, salt));
    const pool3 = findPool(root, 'kin-wind-turbine-rotors');
    expect(pool3.count, 'one rotor per turbine').toBe(sites.length);
    expect(visibleMeshes(root), 'one visible pool').toBe(1);
    kin.dispose();
  });

  it('puts each rotor at the hub the chunk geometry builds, scaled up to a large offshore blade', () => {
    const world = emptyWorld();
    const t = placeOffshore(world, 60, 60);
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    kin.update(world, 0, 1.0, 0, 60, 60, 50, NO_EMITTER);
    const pool3 = findPool(root, 'kin-wind-turbine-rotors');
    const fr = resolveRideLotFrame(world.tiles, t, 60, 60);
    const sites = offshoreTurbineSites((salt) => hash01(60, 60, salt));
    expect(pool3.count).toBe(sites.length);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    for (let i = 0; i < sites.length; i++) {
      pool3.getMatrixAt(i, m);
      m.decompose(pos, quat, scl);
      const hub = lotLocalToWorld(fr, sites[i].hubU, sites[i].hubY, sites[i].v);
      expect(pos.x).toBeCloseTo(hub[0], 4);
      expect(pos.y).toBeCloseTo(hub[1], 4);
      expect(pos.z).toBeCloseTo(hub[2], 4);
      expect(scl.x).toBeCloseTo(sites[i].k, 4);
      expect(scl.y).toBeCloseTo(sites[i].k, 4);
      expect(scl.z).toBeCloseTo(sites[i].k, 4);
    }
    kin.dispose();
  });

  it('spins faster in a storm, and freezes (broken rotor) when damaged', () => {
    const world = emptyWorld();
    const t = placeOffshore(world, 70, 70);
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    const pool3 = findPool(root, 'kin-wind-turbine-rotors');
    const pool2 = findPool(root, 'kin-wind-turbine-broken');
    const q0 = new THREE.Quaternion();
    const q1 = new THREE.Quaternion();
    const q2 = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const quatOf = (pool: THREE.InstancedMesh, out: THREE.Quaternion): void => {
      pool.getMatrixAt(0, m);
      m.decompose(p, out, s);
    };

    kin.update(world, 0.0, 1.0, 0, 70, 70, 40, NO_EMITTER);
    quatOf(pool3, q0);
    kin.update(world, 0.5, 1.5, 0, 70, 70, 40, NO_EMITTER);
    quatOf(pool3, q1);
    const calm = q0.angleTo(q1);
    expect(calm, 'turns in calm wind').toBeGreaterThan(0.1);

    world.weather = [{ id: 1, type: 'storm', x: 71, y: 71, vx: 0, vy: 0, radius: 12, duration: 50, maxDuration: 50 }];
    kin.update(world, 0.5, 2.0, 0, 70, 70, 40, NO_EMITTER);
    quatOf(pool3, q2);
    expect(q1.angleTo(q2), 'storm speeds it up').toBeGreaterThan(calm * 1.8);

    // damaged below 45% HP: 2-blade broken rotor, no longer turning
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) world.tiles[70 + dy][70 + dx].hp = t.maxHp * 0.2;
    kin.update(world, 0.5, 2.5, 0, 70, 70, 40, NO_EMITTER);
    expect(pool3.count).toBe(0);
    expect(pool2.count).toBeGreaterThanOrEqual(1);
    const a = new THREE.Matrix4();
    const b = new THREE.Matrix4();
    pool2.getMatrixAt(0, a);
    kin.update(world, 1.0, 3.5, 0, 70, 70, 40, NO_EMITTER);
    pool2.getMatrixAt(0, b);
    expect(a.elements).toEqual(b.elements);
    kin.dispose();
  });

  it('freezes in place when the farm is abandoned or burning, not just damaged', () => {
    for (const mutate of [(t: Tile) => { t.onFire = 1; }, (t: Tile) => { t.vacantSince = 3; }]) {
      const world = emptyWorld();
      placeOffshore(world, 80, 80);
      const root = new THREE.Group();
      const kin = new KineticInfra3D(root);
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) mutate(world.tiles[80 + dy][80 + dx]);
      kin.update(world, 0.0, 1.0, 0, 80, 80, 40, NO_EMITTER);
      const pool2 = findPool(root, 'kin-wind-turbine-broken');
      expect(pool2.count).toBeGreaterThanOrEqual(1);
      const a = new THREE.Matrix4();
      const b = new THREE.Matrix4();
      pool2.getMatrixAt(0, a);
      kin.update(world, 1.0, 2.0, 0, 80, 80, 40, NO_EMITTER);
      pool2.getMatrixAt(0, b);
      expect(a.elements).toEqual(b.elements);
      kin.dispose();
    }
  });

  it('skips a farm that is still under construction and starts once it is finished', () => {
    const world = emptyWorld();
    placeOffshore(world, 90, 90, { buildProgress: 40 });
    const root = new THREE.Group();
    const kin = new KineticInfra3D(root);
    kin.update(world, 0.016, 1.0, 0, 90, 90, 40, NO_EMITTER);
    expect(kin.getActiveCounts().windTurbines).toBe(0);
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) world.tiles[90 + dy][90 + dx].buildProgress = 100;
    world.markAllRenderDirty();
    kin.invalidate();
    kin.update(world, 0.016, 2.0, 0, 90, 90, 40, NO_EMITTER);
    expect(kin.getActiveCounts().windTurbines).toBeGreaterThanOrEqual(1);
    kin.dispose();
  });
});

// keep the chunk-size constant referenced so a future chunk resize fails loudly in this file too
describe('probe assumptions', () => {
  it('the probe lot sits inside chunk (1,1)', () => {
    expect(OX).toBeGreaterThanOrEqual(CHUNK);
    expect(OX + 4).toBeLessThan(CHUNK * 2);
    expect(OY).toBeGreaterThanOrEqual(CHUNK);
    expect(OY + 4).toBeLessThan(CHUNK * 2);
  });
});
