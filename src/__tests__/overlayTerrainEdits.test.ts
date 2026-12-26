/**
 * Terrain edits near roads, against the whole-map reference builders.
 *
 * The Traffic and Gaps layers decide whether a due rebuild can be skipped partly from the terrain mesh's per-block
 * height stamps (`mesh.blockStamp`): a layer rebuilds when any block holding its tiles, or the ring of blocks around
 * them, was stamped since it was built. That check is deliberately coarse (see docs/perf/sim_tick_and_frame_audit.md,
 * "Round 2" lead 4: a finer per-tile check was investigated and not shipped). What these tests pin down is that it is
 * EXACT: after every kind of terrain edit next to every kind of road (plain street, bridge, highway deck, interchange,
 * ramp, tunnel, highway overpass), at one, two and three tiles away, the geometry on show equals the whole-map build
 * element for element, and an edit far from every road is skipped without touching the geometry.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache, GEO_BLOCK_SHIFT } from '../render/terrainMesh.ts';
import { MAP_SIZE, type Tile } from '../types.ts';
import {
  DataOverlays3D,
  OVERLAY_REFRESH_SEC,
  OVERLAY_VERSION_MIN_SEC,
  buildNetworkGapsGeometry,
  buildTrafficGeometry,
  type OverlayGeometryData,
} from '../render3d/overlays3d.ts';
import { CLASS_ROAD, CLASS_TRAVEL, OverlayTileIndex } from '../render3d/overlayTileIndex.ts';

let world: WorldState;
let mesh: TerrainMeshCache;
let ovT: DataOverlays3D;
let ovG: DataOverlays3D;
let meshT: THREE.Mesh;
let meshG: THREE.Mesh;
let now = 1000;

const FLAGS_T = { traffic: true, landValue: false, pollution: false };
const FLAGS_G = { traffic: false, landValue: false, pollution: false, network_gaps: true };

function geometryOf(m: THREE.Mesh): OverlayGeometryData {
  const g = m.geometry;
  return {
    positions: g.getAttribute('position').array as Float32Array,
    colors: g.getAttribute('color').array as Float32Array,
    indices: (g.index?.array ?? new Uint32Array(0)) as Uint32Array,
    tileCount: 0,
  };
}

/** Both layers equal the whole-map reference built from the same live world and terrain mesh. */
function expectBothMatchReference(label: string): void {
  for (const [name, m, ref] of [
    ['traffic', meshT, buildTrafficGeometry(world.tiles, mesh)],
    ['gaps', meshG, buildNetworkGapsGeometry(world.tiles, mesh)],
  ] as const) {
    const g = geometryOf(m);
    const where = `${label} (${name})`;
    expect(g.positions.length, where).toBe(ref.positions.length);
    expect(g.indices.length, where).toBe(ref.indices.length);
    expect(g.positions, where).toEqual(ref.positions);
    expect(g.colors, where).toEqual(ref.colors);
    expect(g.indices, where).toEqual(ref.indices);
  }
}

/** One renderer frame: the terrain mesh follows the edit, both overlays update on the dirty stream, then the trim. */
function frame(advanceSec = OVERLAY_VERSION_MIN_SEC + 0.05): void {
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  now += advanceSec;
  ovT.update(world.tiles, mesh, world.renderDirtyVersion, FLAGS_T, now, 0.016, 128, 128, world);
  ovG.update(world.tiles, mesh, world.renderDirtyVersion, FLAGS_G, now, 0.016, 128, 128, world);
  world.trimRenderDirtyTiles();
}

const tileAt = (p: number): Tile => world.tiles[Math.floor(p / MAP_SIZE)][p % MAP_SIZE];

/** A land tile whose ground may be edited: not a road or travel tile, no deck or tunnel on it, not water. */
function isEditableLand(ix: OverlayTileIndex, t: Tile | undefined): t is Tile {
  return (
    !!t &&
    !t.elevatedDeck &&
    !t.isTunnel &&
    !t.tunnelTube &&
    t.terrain !== 'water' &&
    t.terrain !== 'deep_water' &&
    (ix.mask[t.y * MAP_SIZE + t.x] & (CLASS_ROAD | CLASS_TRAVEL)) === 0
  );
}

/** Editable land tiles at exactly Chebyshev distance `d` from `(x, y)`. */
function ring(ix: OverlayTileIndex, x: number, y: number, d: number): Tile[] {
  const out: Tile[] = [];
  for (let dy = -d; dy <= d; dy++) {
    for (let dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
      const t = world.tiles[y + dy]?.[x + dx];
      if (isEditableLand(ix, t)) out.push(t);
    }
  }
  return out;
}

const CLASSES: Record<string, (t: Tile) => boolean> = {
  street: (t) => t.structure === 'road' && t.roadStyle !== 'highway' && !t.elevatedDeck && !t.isTunnel && !t.tunnelTube,
  bridge: (t) => t.structure === 'bridge' || t.structure === 'drawbridge',
  deck: (t) => t.elevatedDeck?.kind === 'highway' && t.structure !== 'highway_interchange',
  interchange: (t) => t.structure === 'highway_interchange',
  ramp: (t) => t.structure === 'highway_ramp',
  tunnel: (t) => Boolean(t.isTunnel || t.tunnelTube),
  overpass: (t) => t.structure === 'road' && t.roadStyle === 'highway' && !t.elevatedDeck && !t.isTunnel,
};

/** Up to `n` (road tile, free tile at distance d) pairs for a road class, spread over the class's tiles. */
function pairsFor(cls: string, d: number, n: number): Array<{ road: Tile; edit: Tile }> {
  const ix = ovT.index;
  const roads = Array.from(ix.roads).map(tileAt).filter(CLASSES[cls]);
  const all: Array<{ road: Tile; edit: Tile }> = [];
  const seen = new Set<Tile>();
  for (const road of roads) {
    for (const edit of ring(ix, road.x, road.y, d)) {
      if (seen.has(edit)) continue;
      seen.add(edit);
      all.push({ road, edit });
      break;
    }
  }
  // n pairs spread over the whole class (first, middle, last ...), not the first n
  const out: Array<{ road: Tile; edit: Tile }> = [];
  for (let k = 0; k < Math.min(n, all.length); k++) out.push(all[Math.floor((k * all.length) / Math.min(n, all.length))]);
  return out;
}

function markTile(t: Tile): void {
  world.markTileDirty(t.x, t.y);
}

beforeAll(() => {
  world = createShowcaseMetropolis();
  mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  world.trimRenderDirtyTiles();
  const scene = new THREE.Scene();
  ovT = new DataOverlays3D(scene);
  ovG = new DataOverlays3D(scene);
  meshT = ovT.group.children.find((c) => c.name === 'overlay-traffic') as THREE.Mesh;
  meshG = ovG.group.children.find((c) => c.name === 'overlay-network_gaps') as THREE.Mesh;
  frame();
  expectBothMatchReference('first build');
});

describe('terrain edits next to roads: the geometry on show always equals the whole-map build', () => {
  it('the showcase city has every road class the tests need', () => {
    const roads = Array.from(ovT.index.roads).map(tileAt);
    for (const cls of Object.keys(CLASSES)) expect(roads.filter(CLASSES[cls]).length, cls).toBeGreaterThan(0);
  });

  for (const cls of Object.keys(CLASSES)) {
    for (const d of [1, 2, 3]) {
      it(`${cls}: raising, lowering and padding ground ${d} tile(s) away`, () => {
        const pairs = pairsFor(cls, d, 3);
        expect(pairs.length, `no free tile ${d} away from a ${cls}`).toBeGreaterThan(0);
        for (const { road, edit } of pairs) {
          const label = `${cls} (${road.x},${road.y}) edit (${edit.x},${edit.y}) d=${d}`;
          // raise the ground, then lower it again below where it started when there is room
          edit.elevation += 1;
          markTile(edit);
          frame();
          expectBothMatchReference(`${label} raised`);
          edit.elevation = Math.max(0, edit.elevation - 2) as Tile["elevation"];
          markTile(edit);
          frame();
          expectBothMatchReference(`${label} lowered`);
          if (edit.structure === 'none' && edit.zone === 'none') {
            // put a building on bare ground (a pad: the terrain flattens under it), then clear it again
            edit.structure = 'house';
            edit.buildProgress = 100;
            edit.ownerCivId = road.ownerCivId;
            markTile(edit);
            frame();
            expectBothMatchReference(`${label} built on`);
            edit.structure = 'none';
            edit.ownerCivId = null;
            markTile(edit);
            frame();
            expectBothMatchReference(`${label} cleared`);
          }
        }
      });
    }
  }

  it('an edit the overlay saw only after the terrain mesh caught up is still picked up on the next refresh', () => {
    const { edit } = pairsFor('bridge', 1, 1)[0];
    // The overlay frame runs BEFORE the mesh rebuild (main.ts order): it builds against the old height field.
    edit.elevation += 2;
    markTile(edit);
    now += OVERLAY_VERSION_MIN_SEC + 0.05;
    ovT.update(world.tiles, mesh, world.renderDirtyVersion, FLAGS_T, now, 0.016, 128, 128, world);
    ovG.update(world.tiles, mesh, world.renderDirtyVersion, FLAGS_G, now, 0.016, 128, 128, world);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    world.trimRenderDirtyTiles();
    // the next due check (the periodic refresh) sees the moved height stamps
    frame(OVERLAY_REFRESH_SEC + 0.1);
    expectBothMatchReference('bridge neighbour raised, mesh one frame late');
    edit.elevation -= 2;
    markTile(edit);
    frame();
    expectBothMatchReference('bridge neighbour restored');
  });

  it('several edits in one frame (a building site next to a deck and a street) stay exact', () => {
    const picks = [pairsFor('deck', 1, 1)[0], pairsFor('street', 1, 1)[0], pairsFor('interchange', 2, 1)[0], pairsFor('ramp', 1, 1)[0]];
    for (const { edit } of picks) {
      edit.elevation += 1;
      markTile(edit);
    }
    frame();
    expectBothMatchReference('four edits at once');
    for (const { edit } of picks) {
      edit.elevation -= 1;
      markTile(edit);
    }
    frame();
    expectBothMatchReference('four edits undone');
  });
});

describe('terrain edits that reach a long way', () => {
  it('shore edits within the coastline field reach of a bridge keep both layers exact', () => {
    const ix = ovT.index;
    const bridges = Array.from(ix.roads).map(tileAt).filter(CLASSES.bridge);
    expect(bridges.length).toBeGreaterThan(0);
    const flips: Tile[] = [];
    for (const b of bridges) {
      // a water tile 2..9 tiles from this bridge tile (the shore field reaches 9 tiles), one per distance
      for (let d = 2; d <= 9; d++) {
        for (const dy of [-d, d]) {
          for (let dx = -d; dx <= d; dx++) {
            const t = world.tiles[b.y + dy]?.[b.x + dx];
            if (t && (t.terrain === 'water' || t.terrain === 'deep_water') && t.elevation === 0 && !t.structure.startsWith('b') && ix.mask[t.y * MAP_SIZE + t.x] === 0 && !flips.includes(t)) {
              flips.push(t);
              break;
            }
          }
          if (flips.length >= 12) break;
        }
        if (flips.length >= 12) break;
      }
      if (flips.length >= 12) break;
    }
    expect(flips.length).toBeGreaterThan(3);
    for (const t of flips) {
      const was = { terrain: t.terrain, elevation: t.elevation };
      t.terrain = 'grass';
      t.elevation = 1;
      markTile(t);
      frame();
      expectBothMatchReference(`water (${t.x},${t.y}) became land`);
      t.terrain = was.terrain;
      t.elevation = was.elevation;
      markTile(t);
      frame();
      expectBothMatchReference(`water (${t.x},${t.y}) restored`);
    }
  });

  it('a lone building far from every road (its Gaps ring reads terrain around it) follows terrain edits beside it', () => {
    const ix = ovG.index;
    const B = MAP_SIZE >> GEO_BLOCK_SHIFT;
    const busy = new Uint8Array(B * B);
    for (const list of [ix.roads, ix.travel]) {
      for (let k = 0; k < list.length; k++) busy[((Math.floor(list[k] / MAP_SIZE) >> GEO_BLOCK_SHIFT) * B) + ((list[k] % MAP_SIZE) >> GEO_BLOCK_SHIFT)] = 1;
    }
    // a land tile whose block and the ring of blocks around it hold no road or travel tile, on flat open ground
    let site: Tile | null = null;
    for (let y = 8; y < MAP_SIZE - 8 && !site; y++) {
      for (let x = 8; x < MAP_SIZE - 8 && !site; x++) {
        const bx = x >> GEO_BLOCK_SHIFT;
        const by = y >> GEO_BLOCK_SHIFT;
        let clear = true;
        for (let yy = Math.max(0, by - 2); yy <= Math.min(B - 1, by + 2); yy++) for (let xx = Math.max(0, bx - 2); xx <= Math.min(B - 1, bx + 2); xx++) if (busy[yy * B + xx]) clear = false;
        if (!clear) continue;
        let ok = true;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const t = world.tiles[y + dy][x + dx];
          if (t.structure !== 'none' || t.zone !== 'none' || t.terrain === 'water' || t.terrain === 'deep_water' || t.elevation < 1 || t.elevatedDeck) ok = false;
        }
        if (ok) site = world.tiles[y][x];
      }
    }
    expect(site, 'an empty patch of land away from the city').not.toBeNull();
    const t = site!;
    const owner = Array.from(ix.buildings).map(tileAt)[0]?.ownerCivId ?? 0;
    const refBefore = buildNetworkGapsGeometry(world.tiles, mesh).tileCount;
    t.structure = 'house';
    t.buildProgress = 100;
    t.ownerCivId = owner;
    markTile(t);
    frame();
    expect(buildNetworkGapsGeometry(world.tiles, mesh).tileCount).toBeGreaterThan(refBefore); // it is a marker now
    expectBothMatchReference('lone house placed');
    // Beside the footprint, and 3-4 tiles out (a tall step there still moves the ring's smoothed ground height, and
    // no marked tile is near enough for the index's own proximity rule to bump the epoch).
    for (const [dx, dy, tall] of [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0], [2, 2, 1], [-3, 1, 1], [1, 3, 1], [3, -3, 1], [-4, 0, 1], [0, 4, 1]]) {
      const n = world.tiles[t.y + dy][t.x + dx];
      const was = n.elevation;
      n.elevation = tall ? 4 : ((was + 1) as Tile['elevation']);
      markTile(n);
      frame();
      expectBothMatchReference(`lone house, ground at (${dx},${dy}) raised to ${n.elevation}`);
      n.elevation = was;
      markTile(n);
      frame();
      expectBothMatchReference(`lone house, ground at (${dx},${dy}) restored`);
    }
    const own = t.elevation;
    t.elevation = (own + 1) as Tile['elevation']; // under the footprint itself
    markTile(t);
    frame();
    expectBothMatchReference('lone house, own tile raised');
    t.elevation = own;
    t.structure = 'none';
    t.ownerCivId = null;
    markTile(t);
    frame();
    expectBothMatchReference('lone house removed');
  });
});

describe('terrain edits far from every road are skipped', () => {
  /** Land tile whose 16x16 block is at least 3 blocks from every block that holds a road, travel or building tile. */
  function farTile(): Tile {
    const ix = ovT.index;
    const B = MAP_SIZE >> GEO_BLOCK_SHIFT;
    const busy = new Uint8Array(B * B);
    for (const list of [ix.roads, ix.travel, ix.buildings]) {
      for (let k = 0; k < list.length; k++) {
        busy[((Math.floor(list[k] / MAP_SIZE) >> GEO_BLOCK_SHIFT) * B) + ((list[k] % MAP_SIZE) >> GEO_BLOCK_SHIFT)] = 1;
      }
    }
    for (let by = 0; by < B; by++) {
      for (let bx = 0; bx < B; bx++) {
        let clear = true;
        for (let y = Math.max(0, by - 3); y <= Math.min(B - 1, by + 3) && clear; y++) {
          for (let x = Math.max(0, bx - 3); x <= Math.min(B - 1, bx + 3); x++) if (busy[y * B + x]) { clear = false; break; }
        }
        if (!clear) continue;
        for (let y = by << GEO_BLOCK_SHIFT; y < (by + 1) << GEO_BLOCK_SHIFT; y++) {
          for (let x = bx << GEO_BLOCK_SHIFT; x < (bx + 1) << GEO_BLOCK_SHIFT; x++) {
            const t = world.tiles[y][x];
            if (isEditableLand(ix, t) && t.elevation > 0) return t;
          }
        }
      }
    }
    throw new Error('no land far from every road');
  }

  it('moves the terrain stamps but neither layer rebuilds, and the result still equals the reference', () => {
    frame();
    const far = farTile();
    const geoT = meshT.geometry;
    const geoG = meshG.geometry;
    const stamps = mesh.blockStamp.slice();
    const rT = ovT.stats.rebuilds;
    const rG = ovG.stats.rebuilds;
    const sT = ovT.stats.skips;
    const sG = ovG.stats.skips;
    far.elevation += 1;
    markTile(far);
    frame();
    // the height field really moved (somewhere), so this is not a vacuous "nothing happened"
    expect(Array.from(mesh.blockStamp)).not.toEqual(Array.from(stamps));
    expect(ovT.stats.rebuilds).toBe(rT);
    expect(ovG.stats.rebuilds).toBe(rG);
    expect(ovT.stats.skips).toBe(sT + 1);
    expect(ovG.stats.skips).toBe(sG + 1);
    expect(meshT.geometry).toBe(geoT);
    expect(meshG.geometry).toBe(geoG);
    expectBothMatchReference('far terrain edit');
    far.elevation -= 1;
    markTile(far);
    frame();
    expectBothMatchReference('far terrain edit undone');
  });
});

describe('tunnel-interior natural-flag neighbour changes', () => {
  it('rebuilds when a neighbour natural flag flips without an isPad/elevation change, and catches unmarked flips on backstop', () => {
    const ix = ovT.index;
    const tunnels = Array.from(ix.roads)
      .map(tileAt)
      .filter((t) => (t.isTunnel || t.tunnelTube) && !t.tunnelTube?.isPortal && !t.elevatedDeck && t.zone === 'none');
    let chosenRoad: Tile | null = null;
    let chosenNbr: Tile | null = null;
    for (const road of tunnels) {
      for (const n of ring(ix, road.x, road.y, 1)) {
        if (n.structure === 'none' && n.zone === 'none' && n.terrain === 'grass') {
          chosenRoad = road;
          chosenNbr = n;
          break;
        }
      }
      if (chosenRoad) break;
    }
    if (!chosenRoad || !chosenNbr) return; // safety if map has no bare grass tunnel neighbour
    frame();
    const r0 = ovT.stats.rebuilds;
    const prevStruct = chosenNbr.structure;
    const prevZone = chosenNbr.zone;

    // grass -> park flips natural flag from 1 to 0 without changing elevation
    chosenNbr.structure = 'park';
    markTile(chosenNbr);
    frame();
    expect(ovT.stats.rebuilds).toBeGreaterThan(r0);
    expectBothMatchReference('tunnel neighbour grass->park');

    chosenNbr.structure = prevStruct;
    markTile(chosenNbr);
    frame();
    expectBothMatchReference('tunnel neighbour park->grass');

    // Unmarked flip: zone='residential' without markTileDirty must be caught by OVERLAY_BACKSTOP_SEC
    const r1 = ovT.stats.rebuilds;
    chosenNbr.zone = 'residential';
    frame(9.0);
    expect(ovT.stats.rebuilds).toBeGreaterThan(r1);
    expectBothMatchReference('tunnel neighbour unmarked zone flip on backstop');

    chosenNbr.zone = prevZone;
    markTile(chosenNbr);
    frame();
    expectBothMatchReference('tunnel neighbour restored');
  });
});
