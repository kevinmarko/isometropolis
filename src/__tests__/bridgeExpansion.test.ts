import { describe, expect, it } from 'vitest';
// @ts-ignore - Vite raw import used by node test runner
import indexHtml from '../../index.html?raw';
import { WorldState } from '../sim/engine.ts';
import { BRIDGE_KIND_DEFS, BRIDGE_KIND_ORDER } from '../sim/constants.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import type { BridgeKind } from '../types.ts';
import { firstNonFiniteIndex } from './helpers/vertexChecks.ts';

const NEW_BRIDGES: BridgeKind[] = ['covered_bridge', 'steel_arch', 'cantilever_truss', 'cable_stayed'];

describe('Expanded 3D Bridge Archetypes', () => {
  it('registers all 4 new bridge kinds in BRIDGE_KIND_ORDER, BRIDGE_KIND_DEFS, and index.html toolbar', () => {
    expect(BRIDGE_KIND_ORDER.length).toBe(11); // [feat-infra-lighting] tied_arch makes 11 (see bridgeTiedArch.test.ts)
    for (const kind of NEW_BRIDGES) {
      expect(BRIDGE_KIND_ORDER).toContain(kind);
      expect(BRIDGE_KIND_DEFS[kind]).toBeDefined();
      expect(indexHtml).toContain(`data-bridge-kind="${kind}"`);
    }
    expect(BRIDGE_KIND_DEFS.covered_bridge.allowRail).toBe(false);
    expect(BRIDGE_KIND_DEFS.covered_bridge.shipClearance).toBe('none');
    expect(BRIDGE_KIND_DEFS.steel_arch.allowRail).toBe(true);
    expect(BRIDGE_KIND_DEFS.cantilever_truss.allowRail).toBe(true);
    expect(BRIDGE_KIND_DEFS.cable_stayed.allowRail).toBe(true);
    expect(BRIDGE_KIND_DEFS.cable_stayed.allowDeepWater).toBe(true);
  });

  it('enforces shipClearance and round-trips all 4 new bridge kinds through save/load', () => {
    const world = new WorldState('living_pantheon', 2026);
    for (let i = 0; i < NEW_BRIDGES.length; i++) {
      const kind = NEW_BRIDGES[i];
      const y = 30 + i * 2;
      const t = world.tiles[y][30];
      t.terrain = kind === 'covered_bridge' ? 'water' : 'deep_water';
      t.elevation = 0;
      t.structure = 'bridge';
      t.bridgeKind = kind;
      t.buildProgress = 100;
      expect(isNavigableWater(t)).toBe(kind !== 'covered_bridge');
    }
    const restored = WorldState.deserialize(world.serialize());
    for (let i = 0; i < NEW_BRIDGES.length; i++) {
      expect(restored.tiles[30 + i * 2][30].bridgeKind).toBe(NEW_BRIDGES[i]);
    }
  });

  it('builds finite, distinct 3D road and rail chunk meshes for all 4 new bridge archetypes', () => {
    const triCounts = new Map<string, number>();

    for (const kind of NEW_BRIDGES) {
      for (const isRail of kind === 'covered_bridge' ? [false] : [false, true]) {
        const world = new WorldState('living_pantheon', 2026);
        const y = 40;
        for (let x = 32; x <= 44; x++) {
          const t = world.tiles[y][x];
          t.resourceNode = 'none';
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          if (x === 32 || x === 44) {
            t.terrain = 'grass';
            t.elevation = 1;
            t.structure = isRail ? 'rail_track' : 'road';
            t.bridgeKind = undefined;
          } else {
            t.terrain = kind === 'covered_bridge' ? 'water' : 'deep_water';
            t.elevation = 0;
            t.structure = isRail ? 'rail_bridge' : 'bridge';
            t.bridgeKind = kind;
          }
          t.buildProgress = 100;
        }
        const mesh = new TerrainMeshCache();
        mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
        const batches = {
          ground: new GeoBatch(),
          solid: new GeoBatch(),
          metal: new GeoBatch(),
          emissive: new GeoBatch(),
          glass: new GeoBatch(),
        };
        buildRoadsChunk({
          state: world,
          tiles: world.tiles,
          mesh,
          cx: 2,
          cy: 2,
          x0: 32,
          y0: 32,
          x1: 48,
          y1: 48,
          batches,
          lodFar: false,
        } as never);
        const totalVerts =
          batches.ground.vertexCount +
          batches.solid.vertexCount +
          batches.metal.vertexCount +
          batches.emissive.vertexCount +
          batches.glass.vertexCount;
        expect(totalVerts, `${kind} (rail=${isRail}) emits 3D geometry`).toBeGreaterThan(200);
        for (const b of [batches.ground, batches.solid, batches.metal, batches.emissive, batches.glass]) {
          expect(firstNonFiniteIndex(b.pos), `${kind} finite pos (first bad coordinate index)`).toBe(-1);
        }
        triCounts.set(`${kind}_${isRail ? 'rail' : 'road'}`, totalVerts);
      }
    }
    const roadCounts = NEW_BRIDGES.map((k) => triCounts.get(`${k}_road`));
    expect(new Set(roadCounts).size).toBe(NEW_BRIDGES.length);
  });
});
