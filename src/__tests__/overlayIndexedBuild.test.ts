/**
 * The Traffic and Gaps overlays walk cached tile lists (overlayTileIndex.ts) instead of scanning the whole map, and
 * skip or recolour instead of rebuilding when nothing that shapes the geometry changed. The output must be exactly
 * what the whole-map scan produces: these tests compare vertex / colour / index arrays element for element on the
 * showcase city, after road edits, and through `DataOverlays3D.update`.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { MAP_SIZE, type Tile } from '../types.ts';
import {
  DataOverlays3D,
  OVERLAY_BACKSTOP_SEC,
  OVERLAY_VERSION_MIN_SEC,
  buildGapsGeometryFrom,
  buildNetworkGapsGeometry,
  buildTrafficGeometry,
  buildTrafficGeometryFromList,
  isOverlayRoadTile,
  needsTransit,
  recolorTrafficGeometry,
  type OverlayGeometryData,
  type TrafficRecolorMap,
} from '../render3d/overlays3d.ts';
import {
  CLASS_BUILDING,
  CLASS_ROAD,
  CLASS_TRAVEL,
  OverlayTileIndex,
  classifyOverlayTile,
  findNetworkGapsIndexed,
} from '../render3d/overlayTileIndex.ts';
import { findDeadEnds, findDisconnectedBuildings, findNetworkGaps } from '../sim/networkDiagnostics.ts';

let world: WorldState;
let mesh: TerrainMeshCache;

const at = (p: number): Tile => world.tiles[Math.floor(p / MAP_SIZE)][p % MAP_SIZE];
const pack = (x: number, y: number): number => y * MAP_SIZE + x;

/** Marks tile (x, y) the way the game does and refreshes the terrain cache like the renderer's frame does. */
function mark(x: number, y: number): void {
  world.markTileDirty(x, y);
}
function endFrame(): void {
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  world.trimRenderDirtyTiles(); // the renderer's trim at the end of a frame
}

function expectSameGeometry(a: OverlayGeometryData, b: OverlayGeometryData): void {
  expect(a.tileCount).toBe(b.tileCount);
  expect(a.indices.length).toBe(b.indices.length);
  expect(a.positions.length).toBe(b.positions.length);
  expect(a.colors.length).toBe(b.colors.length);
  expect(a.positions).toEqual(b.positions);
  expect(a.colors).toEqual(b.colors);
  expect(a.indices).toEqual(b.indices);
}

function geometryOf(m: THREE.Mesh): OverlayGeometryData {
  const g = m.geometry;
  return {
    positions: g.getAttribute('position').array as Float32Array,
    colors: g.getAttribute('color').array as Float32Array,
    indices: (g.index?.array ?? new Uint32Array(0)) as Uint32Array,
    tileCount: 0,
  };
}
function expectMeshMatchesScan(m: THREE.Mesh, ref: OverlayGeometryData): void {
  const g = geometryOf(m);
  expect(g.indices.length).toBe(ref.indices.length);
  expect(g.positions).toEqual(ref.positions);
  expect(g.colors).toEqual(ref.colors);
  expect(g.indices).toEqual(ref.indices);
}

/** Road tiles the traffic overlay paints, in scan order. */
function paintedRoads(): number[] {
  const out: number[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.structure === 'road' && isOverlayRoadTile(t) && t.trafficLoad !== undefined && !t.elevatedDeck && !t.isTunnel) out.push(pack(x, y));
    }
  }
  return out;
}

/** Lays a new painted road tile on a free tile next to one of the existing roads (not marked); returns it. */
function layRoadNextToExisting(): Tile {
  for (const p of paintedRoads()) {
    const base = at(p);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = world.tiles[base.y + dy]?.[base.x + dx];
      if (n && n.structure === 'none' && n.zone === 'none' && n.elevation === base.elevation && !n.elevatedDeck && !n.isTunnel && n.terrain !== 'water') {
        n.structure = 'road';
        n.trafficLoad = 55;
        n.buildProgress = 100;
        return n;
      }
    }
  }
  throw new Error('no free tile next to a road');
}

beforeAll(() => {
  world = createShowcaseMetropolis();
  mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  world.trimRenderDirtyTiles();
});

describe('overlay tile index: same output as the whole-map scans', () => {
  it('traffic geometry from the cached road list is identical on the showcase city', () => {
    const ix = new OverlayTileIndex();
    ix.rescan(world.tiles);
    expect(ix.roads.length).toBeGreaterThan(200);
    expect(ix.roads.length).toBeLessThan(2000); // a short list, not the 65k map
    const ref = buildTrafficGeometry(world.tiles, mesh);
    expect(ref.tileCount).toBeGreaterThan(200);
    expectSameGeometry(buildTrafficGeometryFromList(world.tiles, mesh, null, ix.roads), ref);
    // lists are row-major, which is the order the scan emits in
    for (const list of [ix.roads, ix.travel, ix.buildings]) for (let i = 1; i < list.length; i++) expect(list[i]).toBeGreaterThan(list[i - 1]);
  });

  it('gaps from the cached lists equal the whole-map finders, markers and geometry included', () => {
    const ix = new OverlayTileIndex();
    ix.rescan(world.tiles);
    const full = findNetworkGaps(world.tiles);
    const fast = findNetworkGapsIndexed(world.tiles, ix);
    expect(fast.deadEnds).toEqual(full.deadEnds);
    expect(fast.disconnected).toEqual(full.disconnected);
    expect(full.deadEnds.length + full.disconnected.length).toBeGreaterThan(0);
    expectSameGeometry(buildGapsGeometryFrom(world.tiles, mesh, fast), buildNetworkGapsGeometry(world.tiles, mesh));
  });

  it('class mask matches the finders: dead ends and disconnected buildings are found from the same tiles', () => {
    const ix = new OverlayTileIndex();
    ix.rescan(world.tiles);
    for (const d of findDeadEnds(world.tiles)) expect(ix.mask[pack(d.x, d.y)] & CLASS_TRAVEL).toBeTruthy();
    for (const d of findDisconnectedBuildings(world.tiles)) expect(ix.mask[pack(d.x, d.y)] & CLASS_BUILDING).toBeTruthy();
    for (let p = 0; p < MAP_SIZE * MAP_SIZE; p++) if (isOverlayRoadTile(at(p))) expect(ix.mask[p] & CLASS_ROAD).toBeTruthy();
  });

  it('follows road edits from the dirty stream without a rescan and still matches the scan', () => {
    const ix = new OverlayTileIndex();
    ix.sync(world.tiles, world); // first sync: full path
    endFrame();
    expect(ix.fullRescans).toBe(1);
    const roads = paintedRoads();
    expect(roads.length).toBeGreaterThan(20);

    // Frame 1: remove two road tiles, turn one into a bridge-style tile, lay a new road next to an old one.
    const victims = [roads[3], roads[roads.length >> 1]];
    for (const p of victims) {
      const t = at(p);
      t.structure = 'none';
      t.trafficLoad = undefined;
      mark(p % MAP_SIZE, Math.floor(p / MAP_SIZE));
    }
    const laid = layRoadNextToExisting();
    mark(laid.x, laid.y);
    ix.sync(world.tiles, world);
    endFrame();
    expect(ix.fullRescans).toBe(1); // incremental
    expect(ix.incrementalSyncs).toBe(1);

    const fresh = new OverlayTileIndex();
    fresh.rescan(world.tiles);
    expect(Array.from(ix.mask)).toEqual(Array.from(fresh.mask));
    expect(Array.from(ix.roads)).toEqual(Array.from(fresh.roads));
    expect(Array.from(ix.travel)).toEqual(Array.from(fresh.travel));
    expect(Array.from(ix.buildings)).toEqual(Array.from(fresh.buildings));
    expectSameGeometry(buildTrafficGeometryFromList(world.tiles, mesh, null, ix.roads), buildTrafficGeometry(world.tiles, mesh));
    const g1 = findNetworkGapsIndexed(world.tiles, ix);
    const g2 = findNetworkGaps(world.tiles);
    expect(g1.deadEnds).toEqual(g2.deadEnds);
    expect(g1.disconnected).toEqual(g2.disconnected);
  });

  it('takes the full path whenever the dirty stream cannot be trusted, and the result is still exact', () => {
    const ix = new OverlayTileIndex();
    ix.sync(world.tiles, world);
    endFrame();
    const base = ix.fullRescans;

    // The renderer did not trim after our read: a re-mark of a listed tile would be absorbed, so we must not trust it.
    const victim = paintedRoads()[5];
    at(victim).roadStyle = at(victim).roadStyle === 'dirt' ? 'street' : 'dirt';
    mark(victim % MAP_SIZE, Math.floor(victim / MAP_SIZE));
    ix.sync(world.tiles, world); // incremental, no trim afterwards
    expect(ix.fullRescans).toBe(base);
    at(victim).structure = 'none';
    mark(victim % MAP_SIZE, Math.floor(victim / MAP_SIZE)); // absorbed: the tile is still listed
    ix.sync(world.tiles, world);
    expect(ix.fullRescans).toBe(base + 1);
    endFrame();
    expect(ix.mask[victim] & CLASS_ROAD).toBe(0);

    // Someone else trimmed the stream between our reads: entries were missed.
    const v2 = paintedRoads()[6];
    at(v2).structure = 'none';
    mark(v2 % MAP_SIZE, Math.floor(v2 / MAP_SIZE));
    world.trimRenderDirtyTiles();
    mark(0, 0); // a bump with the list now holding only an unrelated tile
    ix.sync(world.tiles, world);
    expect(ix.fullRescans).toBe(base + 2);
    endFrame();
    expect(ix.mask[v2] & CLASS_ROAD).toBe(0);

    // A full-dirty mark, and a stale index (overlay was hidden) also rescan.
    world.markAllRenderDirty();
    ix.sync(world.tiles, world);
    expect(ix.fullRescans).toBe(base + 3);
    endFrame();
    ix.markStale();
    ix.sync(world.tiles, world);
    expect(ix.fullRescans).toBe(base + 4);
    endFrame();
    const fresh = new OverlayTileIndex();
    fresh.rescan(world.tiles);
    expect(Array.from(ix.roads)).toEqual(Array.from(fresh.roads));
  });

  it('classifies tiles that only churn (wear, power, pollution) as unchanged geometry', () => {
    const ix = new OverlayTileIndex();
    ix.sync(world.tiles, world);
    endFrame();
    const e0 = ix.epoch;
    const p = paintedRoads()[8];
    const t = at(p);
    t.hp = Math.max(0, (t.hp ?? 10) - 1);
    t.powered = !t.powered;
    t.pollution = (t.pollution ?? 0) + 3;
    t.noiseLevel = (t.noiseLevel ?? 0) + 1;
    t.trafficLoad = 33;
    mark(t.x, t.y);
    ix.sync(world.tiles, world);
    endFrame();
    expect(ix.epoch).toBe(e0);
    t.roadStyle = t.roadStyle === 'dirt' ? 'street' : 'dirt'; // a drawn field: this one does bump
    mark(t.x, t.y);
    ix.sync(world.tiles, world);
    endFrame();
    expect(ix.epoch).toBeGreaterThan(e0);
  });
});

describe('recolouring in place', () => {
  it('rewrites only the colours and equals a rebuild after loads change', () => {
    const ix = new OverlayTileIndex();
    ix.rescan(world.tiles);
    const out: { map: TrafficRecolorMap | null } = { map: null };
    const data = buildTrafficGeometryFromList(world.tiles, mesh, null, ix.roads, out);
    const positions = data.positions.slice();
    const indices = data.indices.slice();
    expect(out.map).not.toBeNull();
    // Loads move but stay below the jam level, so no street gains or loses its transit stripes (the layout is fixed).
    for (const p of paintedRoads()) at(p).trafficLoad = Math.min(59, ((at(p).trafficLoad ?? 0) + 23) % 60);
    expect(recolorTrafficGeometry(world.tiles, null, data, out.map!)).toBe(true);
    expect(data.positions).toEqual(positions);
    expect(data.indices).toEqual(indices);
    const ref = buildTrafficGeometry(world.tiles, mesh);
    expect(ref.positions.length).toBe(positions.length);
    expect(data.colors).toEqual(ref.colors);
  });
});

describe('DataOverlays3D with a dirty source', () => {
  const FLAGS_T = { traffic: true, landValue: false, pollution: false };
  const FLAGS_G = { traffic: false, landValue: false, pollution: false, network_gaps: true };

  function run(flags: typeof FLAGS_T | typeof FLAGS_G) {
    const ov = new DataOverlays3D(new THREE.Scene());
    const m = ov.group.children.find((c) => c.name === (flags.traffic ? 'overlay-traffic' : 'overlay-network_gaps')) as THREE.Mesh;
    let now = 1000;
    const frame = (): void => {
      now += OVERLAY_VERSION_MIN_SEC + 0.05;
      ov.update(world.tiles, mesh, world.renderDirtyVersion, flags, now, 0.016, 128, 128, world);
      endFrame();
    };
    return { ov, m, frame, time: () => now, advance: (s: number) => (now += s) };
  }

  it('traffic: builds once, skips when nothing changed, recolours on a load change, rebuilds on a road edit - always equal to the scan', () => {
    endFrame();
    const { ov, m, frame } = run(FLAGS_T);
    frame();
    expect(ov.stats.rebuilds).toBe(1);
    expectMeshMatchesScan(m, buildTrafficGeometry(world.tiles, mesh));
    const geo = m.geometry;

    // an unrelated tile far from every road is marked (a tick bumps the version all the time)
    const far = (() => {
      for (let y = 250; y > 200; y--) for (let x = 250; x > 200; x--) if (world.tiles[y][x].structure === 'none' && !isOverlayRoadTile(world.tiles[y][x])) return [x, y];
      throw new Error('no free tile');
    })();
    mark(far[0], far[1]);
    frame();
    expect(ov.stats.skips).toBe(1);
    expect(m.geometry).toBe(geo);

    // loads move on streets that are not striped before or after: colours only
    const flip = paintedRoads().filter((p) => (at(p).transitCoverage ?? 0) >= 30 || (at(p).trafficLoad ?? 0) < 60).slice(0, 40);
    for (const p of flip) at(p).trafficLoad = Math.min(59, ((at(p).trafficLoad ?? 0) + 17) % 60);
    mark(far[0], far[1]);
    frame();
    expect(ov.stats.recolors).toBe(1);
    expect(m.geometry).toBe(geo); // same BufferGeometry: only the colour attribute was rewritten
    expectMeshMatchesScan(m, buildTrafficGeometry(world.tiles, mesh));

    // a road is removed and another laid: topology changed, full rebuild
    const roads = paintedRoads();
    const gone = at(roads[roads.length - 4]);
    gone.structure = 'none';
    gone.trafficLoad = undefined;
    mark(gone.x, gone.y);
    frame();
    expect(ov.stats.rebuilds).toBe(2);
    expect(m.geometry).not.toBe(geo);
    expectMeshMatchesScan(m, buildTrafficGeometry(world.tiles, mesh));

    // a street turns jammed and unserved: stripes appear (vertex layout changes) -> rebuild
    const jam = at(paintedRoads().find((p) => !needsTransit(at(p)) && at(p).roadStyle !== 'highway' && !at(p).isTunnel && !at(p).elevatedDeck && at(p).structure === 'road')!);
    jam.trafficLoad = 98;
    jam.transitCoverage = 0;
    mark(far[0], far[1]);
    frame();
    expect(ov.stats.rebuilds).toBe(3);
    expectMeshMatchesScan(m, buildTrafficGeometry(world.tiles, mesh));
    ov.dispose();
  });

  it('traffic: a change nobody marked is picked up by the periodic safety net', () => {
    endFrame();
    const { ov, m, frame, advance } = run(FLAGS_T);
    frame();
    layRoadNextToExisting(); // no markTileDirty: a writer that skipped the stream
    mark(255, 255);
    frame();
    const stale = geometryOf(m).indices.length;
    expect(stale).toBeLessThan(buildTrafficGeometry(world.tiles, mesh).indices.length); // not seen yet
    advance(OVERLAY_BACKSTOP_SEC + 1);
    mark(255, 255);
    frame();
    expectMeshMatchesScan(m, buildTrafficGeometry(world.tiles, mesh));
    ov.dispose();
  });

  it('traffic: without a source it rescans like before and also matches', () => {
    endFrame();
    const ov = new DataOverlays3D(new THREE.Scene());
    const m = ov.group.children.find((c) => c.name === 'overlay-traffic') as THREE.Mesh;
    ov.update(world.tiles, mesh, world.renderDirtyVersion, FLAGS_T, 5000, 0.016, 128, 128);
    expectMeshMatchesScan(m, buildTrafficGeometry(world.tiles, mesh));
    expect(ov.stats.rebuilds).toBe(0); // the indexed path was not used
    ov.dispose();
  });

  it('gaps: markers follow road and building edits, and equal the whole-map build', () => {
    endFrame();
    const { ov, m, frame } = run(FLAGS_G);
    frame();
    expect(ov.stats.rebuilds).toBe(1);
    expectMeshMatchesScan(m, buildNetworkGapsGeometry(world.tiles, mesh));
    const geo = m.geometry;
    mark(255, 255);
    frame();
    expect(ov.stats.skips).toBe(1);
    expect(m.geometry).toBe(geo);

    // Cut a road next to a connected building so it (and the road end) show up as gaps.
    const before = findNetworkGaps(world.tiles);
    const roads = paintedRoads();
    for (let i = 0; i < 6; i++) {
      const t = at(roads[(i * 37) % roads.length]);
      if (t.structure !== 'road') continue;
      t.structure = 'none';
      t.trafficLoad = undefined;
      mark(t.x, t.y);
    }
    frame();
    const after = findNetworkGaps(world.tiles);
    expect(after.deadEnds.length + after.disconnected.length).not.toBe(before.deadEnds.length + before.disconnected.length);
    expect(ov.stats.rebuilds).toBe(2);
    expectMeshMatchesScan(m, buildNetworkGapsGeometry(world.tiles, mesh));
    ov.dispose();
  });
});

describe('classifier', () => {
  it('gives plain grass, a house and a road their classes', () => {
    expect(classifyOverlayTile(undefined)).toBe(0);
    const grass = { structure: 'none' } as Tile;
    expect(classifyOverlayTile(grass)).toBe(0);
    const road = { structure: 'road', ownerCivId: 0 } as Tile;
    expect(classifyOverlayTile(road)).toBe(CLASS_ROAD | CLASS_TRAVEL);
    const house = { structure: 'house', ownerCivId: 0 } as Tile;
    expect(classifyOverlayTile(house)).toBe(CLASS_BUILDING);
    expect(classifyOverlayTile({ structure: 'house', ownerCivId: null } as Tile)).toBe(0);
    expect(classifyOverlayTile({ structure: 'pedestrian_street', ownerCivId: 0 } as Tile)).toBe(CLASS_TRAVEL);
    expect(classifyOverlayTile({ structure: 'none', elevatedDeck: { kind: 'highway' } } as unknown as Tile)).toBe(CLASS_ROAD | CLASS_TRAVEL);
  });
});
