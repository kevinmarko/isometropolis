/**
 * PR #3 review F3 + F4: 3D empty zoned lots keep the zone pad's signals (orange "no road nearby" outline, density
 * pips) outside the zoning overlay, and the lot follows the terrain instead of staying flat.
 */
import { describe, expect, it } from 'vitest';
import { renderWorld } from '../render/sprites.ts';
import { centerCameraOnTile } from '../render/isoMath.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type CameraState, type Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { ELEV_UNIT, tileBaseY } from '../render3d/coords3d.ts';
import { Frame, Lot, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { buildEmptyLot } from '../render3d/buildings/archetypes.ts';

function trackingCtx() {
  const strokeStyles: string[] = [];
  let arcs = 0, fills = 0;
  const state: Record<string, unknown> = { canvas: { width: 1440, height: 900 }, globalAlpha: 1, lineWidth: 1 };
  const ctx = new Proxy(state, {
    get(t, k: string) {
      if (k === 'arc') return () => { arcs++; };
      if (k === 'fill') return () => { fills++; };
      if (k === 'measureText') return (s: string) => ({ width: (s?.length ?? 0) * 6.5 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop: () => {} });
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k: string, v) {
      t[k] = v;
      if (k === 'strokeStyle' && typeof v === 'string') strokeStyles.push(v);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, strokeStyles, get arcs() { return arcs; }, get fills() { return fills; } };
}

function flatWorld(): WorldState {
  const w = new WorldState('living_pantheon', 2026);
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.elevation = 1; t.terrain = 'grass'; t.structure = 'none'; t.zone = 'none'; t.zoneDensity = 1;
      t.multiTileOrigin = null; t.multiTileSize = null; t.roadConnected = false; t.roadWithin4 = undefined;
      t.isTunnel = false; t.elevatedDeck = undefined; t.tunnelTube = undefined; t.subwayTunnel = false;
    }
  }
  w.units = []; w.effects = []; w.weather = []; w.markAllRenderDirty();
  return w;
}

describe('3D empty lot pad signals', () => {
  it('keeps the orange no-road outline and density pips without the zoning overlay', () => {
    const world = flatWorld();
    const t = world.tiles[50][52];
    t.zone = 'residential'; t.zoneDensity = 3; t.roadWithin4 = false;
    const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: 0 };
    centerCameraOnTile(cam, 50, 52);
    const m = trackingCtx();
    renderWorld(m.ctx, world, cam, 1440, 900, {
      hoverTile: null, selectedTile: null, previewTiles: [], previewCostFaith: 0, previewLabel: '',
      activeTool: 'raise_land', overlay: 'none', timeSec: 2, gridMode: 'off', showProblemBadges: false,
      overlayOnly: true, viewLayer: 'surface',
    });
    expect(m.arcs, 'three density pips').toBe(3);
    expect(m.strokeStyles).toContain('#f97316');

    // a connected lot still shows its pips but no warning colour
    t.roadWithin4 = true;
    const m2 = trackingCtx();
    renderWorld(m2.ctx, world, cam, 1440, 900, {
      hoverTile: null, selectedTile: null, previewTiles: [], previewCostFaith: 0, previewLabel: '',
      activeTool: 'raise_land', overlay: 'none', timeSec: 2, gridMode: 'off', showProblemBadges: false,
      overlayOnly: true, viewLayer: 'surface',
    });
    expect(m2.arcs).toBe(3);
    expect(m2.strokeStyles).not.toContain('#f97316');
  }, 60_000);
});

describe('3D empty lot follows the terrain', () => {
  function lotOn(corners: [number, number, number, number], elev: number): GeoBatch {
    const N = 14;
    const tiles: Tile[][] = [];
    for (let y = 0; y < N; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < N; x++) row.push({ x, y, structure: 'none', zone: x === 5 && y === 5 ? 'residential' : 'none', level: 1, elevation: elev, multiTileOrigin: null } as unknown as Tile);
      tiles.push(row);
    }
    const S = N + 1;
    const vertexH = new Float32Array(S * S);
    vertexH[5 * S + 5] = corners[0]; vertexH[5 * S + 6] = corners[1]; vertexH[6 * S + 6] = corners[2]; vertexH[6 * S + 5] = corners[3];
    const mesh = { isPad: new Uint8Array(1 << 16), stride: S, vertexH } as unknown as Lot['mesh'];
    const rot = frontRot(tiles, 5, 5, 1, 1);
    const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
    const y0 = tileBaseY(tiles[5][5]);
    const f = new Frame(b, 5.5, 5.5, y0, rot);
    const none = [false, false, false, false];
    buildEmptyLot({
      t: tiles[5][5], st: 'none', tx: 5, ty: 5, w: 1, h: 1, y0, f, hu: 0.5, hv: 0.5, style: 'brick', theme: 'auto_era', level: 1, density: 1, era: 4,
      r: (salt: number) => hash01(5, 5, salt), tiles, state: undefined as never, mesh, waterSides: localSides(none, rot), waterWorld: none,
      railSides: localSides(none, rot), railWorld: none, lit: 0, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer',
    } as Lot);
    return b.s;
  }
  const yRange = (bat: GeoBatch): [number, number] => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < bat.pos.length; i += 3) { lo = Math.min(lo, bat.pos[i]); hi = Math.max(hi, bat.pos[i]); }
    return [lo, hi];
  };

  it('sits at the highest terrain corner and reaches down to the lowest one on a slope; unchanged when flat', () => {
    // flat terrain at the tile's own height: pad stays at the base
    const base = 2 * ELEV_UNIT;
    const flat = yRange(lotOn([2, 2, 2, 2], 2));
    expect(flat[0]).toBeCloseTo(base, 5);

    // sloped: corners 2.0 .. 3.0 elevation units
    const slope = yRange(lotOn([2, 2.4, 3, 2.6], 2));
    const hi = 3 * ELEV_UNIT, lo = 2 * ELEV_UNIT;
    expect(slope[0], 'pad skirt reaches the lowest corner').toBeLessThanOrEqual(lo);
    // pad top is above the highest corner (fence, sign poke higher still), never sunk below the slope
    expect(slope[1]).toBeGreaterThanOrEqual(hi + 0.006 - 1e-6);
    // a pad top surface exists above the highest corner and within 1 cm of it
    const bat = lotOn([2, 2.4, 3, 2.6], 2);
    let padTop = -Infinity;
    for (let i = 0; i < bat.pos.length; i += 9) {
      if (bat.nor[i + 1] > 0.99) {
        const y = bat.pos[i + 1];
        if (y >= hi && y < hi + 0.0075) padTop = Math.max(padTop, y);
      }
    }
    expect(padTop).toBeGreaterThan(hi);
  });
});
