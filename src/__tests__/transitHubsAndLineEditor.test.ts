import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { recalculateTerritories } from '../sim/civAi.ts';
import {
  getFixedMultiTileDims,
  hubSupportsMode,
  isCoastalTransitHub,
  isMultiModalHub,
  isUrbanTransitHub,
} from '../sim/constants.ts';
import { routeTransitPathDetailedInWorld, previewTransitLineRouteInWorld } from '../sim/world/transitLines.ts';
import { findLegIndexNearTile, isStationForBuilderMode } from '../app/lineBuilderController.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { TRANSIT_HUB_BUILDERS } from '../render3d/buildings/transitHubBuildings.ts';
import { buildLineBuilderPreviewGeometry } from '../render3d/transitOverlay3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { countDegenerate, findCoplanarOverlaps } from './helpers/render3dProbe.ts';
import type { StructureType, Tile } from '../types.ts';

function makeWorld(seed = 94): { w: WorldState; cid: number } {
  const w = new WorldState('archipelago_realms', seed);
  const cid = w.chosenCivId;
  const civ = w.civs.find((c) => c.id === cid)!;
  for (const c of w.civs) c.autoBuild = false;
  civ.era = 3;
  civ.wood = 5000;
  civ.stone = 5000;
  civ.gold = 5000;
  for (let y = 40; y < 90; y++) {
    for (let x = 40; x < 90; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = cid;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.subwayTunnel = undefined;
      t.hasSubwayStation = undefined;
      t.elevatedDeck = undefined;
      t.buildProgress = 100;
      t.onFire = 0;
    }
  }
  const hall = w.tiles[45][45];
  hall.structure = 'town_hall';
  hall.ownerCivId = cid;
  civ.capital = { x: 45, y: 45 };
  civ.cities = [{ x: 45, y: 45 }];
  recalculateTerritories(w);
  for (let y = 40; y < 90; y++) {
    for (let x = 40; x < 90; x++) {
      w.tiles[y][x].ownerCivId = cid;
      w.tiles[y][x].watered = true;
      w.tiles[y][x].powered = true;
      w.tiles[y][x].roadConnected = true;
    }
  }
  return { w, cid };
}

function buildHubGeo(
  st: 'transit_hub' | 'ferry_transit_hub',
  w: number,
  h: number,
  rot: 0 | 1 | 2 | 3,
  lit: number,
  waterSouth = false,
) {
  const mk = (): GeoBatch => {
    const x = new GeoBatch();
    x.lodNear = new GeoBatch();
    x.lodFar = new GeoBatch();
    return x;
  };
  const tx = 10;
  const ty = 10;
  const tiles: Tile[][] = Array.from({ length: 24 }, (_, y) =>
    Array.from({ length: 24 }, (_, x) => ({
      x,
      y,
      elevation: waterSouth && y >= ty + h ? 0 : 1,
      terrain: waterSouth && y >= ty + h ? 'water' : 'grass',
      structure: 'none',
      zone: 'none',
      level: 1,
      multiTileOrigin: null,
    }) as unknown as Tile),
  );
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const waterWorld = [waterSouth, false, false, false];
  const none = [false, false, false, false];
  const lot = {
    t: tiles[ty][tx],
    st,
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: (f.odd ? h : w) / 2,
    hv: (f.odd ? w : h) / 2,
    style: 'glass',
    theme: 'auto_era',
    level: 1,
    density: 1,
    era: 3,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(waterWorld, rot),
    waterWorld,
    railSides: localSides(none, rot),
    railWorld: none,
    lit,
    abandoned: false,
    damaged: false,
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
    district: 'mixed',
  } as Lot;
  TRANSIT_HUB_BUILDERS[st](lot);
  return { batches: [b.s, b.e, b.g, b.m], glass: b.g };
}

describe('Multi-Modal Transit Hubs & 3D Line Editor (Wave 4)', () => {
  it('exposes unified hub predicates and fixed multi-tile footprints', () => {
    expect(isMultiModalHub('grand_central_hall')).toBe(true);
    expect(isMultiModalHub('transit_hub')).toBe(true);
    expect(isMultiModalHub('ferry_transit_hub')).toBe(true);
    expect(isMultiModalHub('train_station')).toBe(false);
    expect(isUrbanTransitHub('transit_hub')).toBe(true);
    expect(isUrbanTransitHub('ferry_transit_hub')).toBe(false);
    expect(isCoastalTransitHub('ferry_transit_hub')).toBe(true);
    expect(hubSupportsMode('transit_hub', 'hsr')).toBe(true);
    expect(hubSupportsMode('transit_hub', 'ferry')).toBe(false);
    expect(hubSupportsMode('ferry_transit_hub', 'ferry')).toBe(true);
    expect(hubSupportsMode('ferry_transit_hub', 'metro')).toBe(true);
    expect(hubSupportsMode('ferry_transit_hub', 'rail')).toBe(false);
    expect(getFixedMultiTileDims('transit_hub')).toEqual({ w: 2, h: 2 });
    expect(getFixedMultiTileDims('ferry_transit_hub', 0)).toEqual({ w: 3, h: 2 });
    expect(getFixedMultiTileDims('ferry_transit_hub', 1)).toEqual({ w: 2, h: 3 });
  });

  it('places hubs, enforces coastal requirement, stamps subway infrastructure, and survives save round-trip', () => {
    const { w, cid } = makeWorld();
    // transit_hub places on flat land & auto-stamps subwayTunnel + hasSubwayStation
    const urbanRes = w.applyToolToTiles('civ_transit_hub', [{ x: 52, y: 52 }]);
    expect(urbanRes.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[52][52].structure).toBe('transit_hub');
    expect(w.tiles[52][52].subwayTunnel).toBe(true);
    expect(w.tiles[52][52].hasSubwayStation).toBe(true);
    expect(w.tiles[53][53].subwayTunnel).toBe(true);

    // ferry_transit_hub rejected inland
    const inlandRes = w.applyToolToTiles('civ_ferry_transit_hub', [{ x: 60, y: 52 }]);
    expect(inlandRes.appliedCount).toBe(0);

    // Create shoreline water along row 62..66
    for (let y = 62; y <= 66; y++) {
      for (let x = 58; x <= 74; x++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    const coastRes = w.applyToolToTiles('civ_ferry_transit_hub', [{ x: 60, y: 60 }]);
    expect(coastRes.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[60][60].structure).toBe('ferry_transit_hub');
    expect(w.tiles[60][60].subwayTunnel).toBe(true);
    expect(w.tiles[60][60].hasSubwayStation).toBe(true);

    // Round-trip save/load preserves both hubs
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[52][52].structure).toBe('transit_hub');
    expect(loaded.tiles[52][52].subwayTunnel).toBe(true);
    expect(loaded.tiles[60][60].structure).toBe('ferry_transit_hub');
    expect(loaded.tiles[60][60].ownerCivId).toBe(cid);
  });

  it('routes rail/HSR through transit_hub & grand_central_hall, and ferry/metro through ferry_transit_hub', () => {
    const { w, cid } = makeWorld();
    const stamp = (st: StructureType, x: number, y: number, mw = 1, mh = 1) => {
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const t = w.tiles[y + dy][x + dx];
          t.structure = st;
          t.ownerCivId = cid;
          t.buildProgress = 100;
          t.multiTileOrigin = mw > 1 || mh > 1 ? { x, y } : null;
          t.multiTileSize = mw > 1 || mh > 1 ? { w: mw, h: mh } : null;
        }
      }
    };

    // HSR corridor across a grand_central_hall and transit_hub
    stamp('train_station', 50, 50, 1, 1);
    for (let x = 51; x <= 62; x++) {
      w.tiles[50][x].elevatedDeck = { kind: 'hsr', level: 1 } as never;
      w.tiles[50][x].structure = 'none';
    }
    stamp('grand_central_hall', 54, 50, 3, 3);
    stamp('transit_hub', 59, 50, 2, 2);
    stamp('train_station', 63, 50, 1, 1);

    const hsr = routeTransitPathDetailedInWorld(w, 'hsr', [{ x: 50, y: 50 }, { x: 63, y: 50 }], false);
    expect(hsr.failedLeg).toBe(-1);
    expect(hsr.path.length).toBeGreaterThanOrEqual(14);

    // Metro passing through ferry_transit_hub
    for (let x = 50; x <= 60; x++) w.tiles[60][x].subwayTunnel = true;
    stamp('metro_station', 50, 60, 1, 1);
    stamp('ferry_transit_hub', 54, 60, 3, 2);
    stamp('metro_station', 60, 60, 1, 1);
    const metro = previewTransitLineRouteInWorld(w, 'metro', [{ x: 50, y: 60 }, { x: 60, y: 60 }], false);
    expect(metro.valid).toBe(true);

    // Ferry corridor between ferry_transit_hub and ferry_terminal
    for (let y = 62; y <= 65; y++) {
      for (let x = 54; x <= 66; x++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    stamp('ferry_terminal', 64, 62, 1, 1);
    const ferry = previewTransitLineRouteInWorld(w, 'ferry', [{ x: 54, y: 60 }, { x: 64, y: 62 }], false);
    expect(ferry.valid).toBe(true);
    expect(isStationForBuilderMode(w.tiles[54 + 0][54 + 0], 'ferry', cid)).toBe(false);
    expect(isStationForBuilderMode(w.tiles[60][54], 'ferry', cid)).toBe(true);
    expect(isStationForBuilderMode(w.tiles[50][59], 'hsr', cid)).toBe(true);
    expect(isStationForBuilderMode(w.tiles[50][54], 'hsr', cid)).toBe(true);
  });

  it('finds clicked route legs and builds finite 3D LineBuilderPreview geometry', () => {
    const legPaths = [
      [{ x: 10, y: 10 }, { x: 11, y: 10 }, { x: 12, y: 10 }],
      [{ x: 12, y: 10 }, { x: 12, y: 11 }, { x: 12, y: 12 }],
    ];
    expect(findLegIndexNearTile(legPaths, { x: 11, y: 10 })).toBe(0);
    expect(findLegIndexNearTile(legPaths, { x: 12, y: 11 })).toBe(1);
    expect(findLegIndexNearTile(legPaths, { x: 30, y: 30 })).toBe(-1);

    const { w } = makeWorld();
    for (let x = 50; x <= 55; x++) {
      w.tiles[50][x].structure = 'road';
      w.tiles[50][x].roadStyle = 'street';
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, 0);
    const data = buildLineBuilderPreviewGeometry(
      {
        mode: 'bus',
        color: '#2563eb',
        stops: [{ x: 50, y: 50 }, { x: 55, y: 50 }],
        loop: false,
        previewPath: [{ x: 50, y: 50 }, { x: 51, y: 50 }, { x: 52, y: 50 }, { x: 53, y: 50 }, { x: 54, y: 50 }, { x: 55, y: 50 }],
        legPaths: [[{ x: 50, y: 50 }, { x: 51, y: 50 }, { x: 52, y: 50 }, { x: 53, y: 50 }, { x: 54, y: 50 }, { x: 55, y: 50 }]],
        failedLeg: -1,
        hoverStation: { x: 55, y: 50 },
        hoverPreviewPath: [{ x: 52, y: 50 }, { x: 53, y: 50 }, { x: 54, y: 50 }],
        candidateStations: [{ x: 50, y: 50 }, { x: 55, y: 50 }],
      },
      w.tiles,
      mesh,
    );
    expect(data.positions.length).toBeGreaterThan(0);
    expect(data.indices.length).toBeGreaterThan(0);
    for (let i = 0; i < data.positions.length; i++) {
      expect(Number.isFinite(data.positions[i])).toBe(true);
    }
  });

  it('builds finite, zero-coplanar, shader-compliant 3D geometry for both transit hubs', () => {
    const cases: Array<['transit_hub' | 'ferry_transit_hub', number, number, boolean]> = [
      ['transit_hub', 2, 2, false],
      ['ferry_transit_hub', 3, 2, true],
      ['ferry_transit_hub', 2, 3, false],
    ];
    for (const [st, w, h, waterSouth] of cases) {
      for (const rot of [0, 1, 2, 3] as const) {
        const r = buildHubGeo(st, w, h, rot, 0.75, waterSouth);
        expect(findCoplanarOverlaps(r.batches).slice(0, 3), `${st} ${w}x${h} rot ${rot}`).toEqual([]);
        expect(coplanarHits(r.batches, COPLANAR_STRICT), `${st} ${w}x${h} rot ${rot} strict`).toBe(0);
        expect(r.batches.reduce((n, x) => n + countDegenerate(x), 0), `${st} deg tris`).toBe(0);
        for (const e of r.glass.emis) {
          expect(e, `${st} glass emissive < 0.90`).toBeLessThan(0.9);
        }
        const dark = buildHubGeo(st, w, h, rot, 0, waterSouth);
        const darkMax = dark.batches.reduce((m, x) => x.emis.reduce((a, e) => Math.max(a, e), m), 0);
        expect(darkMax, `${st} dark lot zero emissive`).toBe(0);
      }
    }
  });
});
