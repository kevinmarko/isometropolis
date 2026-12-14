/**
 * The real draw path of the floating district names (render3d/districtLabels3d.ts) over a crowded city: the quads that
 * end up on screen never overlap, the biggest district keeps its name, and Photo Mode draws nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { centerCameraOnTile } from '../render/isoMath.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { DistrictLabels3D } from '../render3d/districtLabels3d.ts';
import { syncIsoCamera } from '../render3d/isoCamera.ts';
import { WorldState } from '../sim/engine.ts';
import type { CameraState } from '../types.ts';

const VW = 1440;
const VH = 900;
const prevDocument = (globalThis as { document?: unknown }).document;

beforeAll(() => {
  const g2d = new Proxy({ measureText: (s: string) => ({ width: s.length * 14 }) } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : () => {}),
    set: () => true,
  });
  (globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) };
});
afterAll(() => {
  (globalThis as { document?: unknown }).document = prevDocument;
});

/** 24 small districts packed side by side around (60, 60); the first one is made clearly the biggest. */
function crowdedCity(): { world: WorldState; biggest: number } {
  const world = new WorldState();
  for (const row of world.tiles) for (const t of row) t.districtId = null;
  world.districts = [];
  const ids: number[] = [];
  for (let i = 0; i < 24; i++) ids.push(world.createDistrict(world.chosenCivId).id);
  ids.forEach((id, i) => {
    const x0 = 52 + (i % 6) * 3;
    const y0 = 54 + Math.floor(i / 6) * 3;
    const size = i === 8 ? 3 : 2;
    for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) world.tiles[y][x].districtId = id;
  });
  return { world, biggest: ids[8] };
}

function setup(zoom: number) {
  const { world, biggest } = crowdedCity();
  const cam: CameraState = { x: 0, y: 0, zoom, rotation: 0 };
  centerCameraOnTile(cam, 60, 60);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  syncIsoCamera(camera, cam, VW, VH);
  camera.updateMatrixWorld(true);
  const scene = new THREE.Scene();
  const labels = new DistrictLabels3D(scene);
  let time = 0;
  const run = (photoMode: boolean): void => {
    for (let i = 0; i < 8; i++) {
      time += 0.1;
      labels.update({
        districts: world.districts,
        tiles: world.tiles,
        mesh: getTerrainMeshCache(),
        civId: world.chosenCivId,
        version: world.renderDirtyVersion,
        camera,
        zoom,
        vw: VW,
        vh: VH,
        timeSec: time,
        photoMode,
        swinging: false,
      });
    }
  };
  /** Screen rectangles of the quads actually in the geometry. */
  const quads = (): Array<{ x0: number; x1: number; y0: number; y1: number }> => {
    const geo = (scene.getObjectByName('district-labels') as THREE.Mesh).geometry;
    const pos = geo.getAttribute('position');
    const out = [];
    const v = new THREE.Vector3();
    for (let q = 0; q < labels.drawnCount; q++) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let c = 0; c < 4; c++) {
        v.fromBufferAttribute(pos, q * 4 + c).project(camera);
        xs.push(((v.x + 1) / 2) * VW);
        ys.push(((1 - v.y) / 2) * VH);
      }
      out.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
    }
    return out;
  };
  return { world, biggest, labels, run, quads };
}

describe('district labels in a crowded city (draw path)', () => {
  it.each([0.3, 0.6, 1.2])('never draws two names on top of each other at zoom %s', (zoom) => {
    const s = setup(zoom);
    s.run(false);
    const q = s.quads();
    expect(q.length).toBeGreaterThan(0);
    expect(q.length).toBeLessThan(24); // some had to give way
    for (let i = 0; i < q.length; i++) {
      for (let j = i + 1; j < q.length; j++) {
        const clash = q[i].x0 < q[j].x1 && q[j].x0 < q[i].x1 && q[i].y0 < q[j].y1 && q[j].y0 < q[i].y1;
        expect(clash, `labels ${i} and ${j} overlap`).toBe(false);
      }
    }
    expect(s.labels.labelRect(s.biggest)).not.toBeNull();
  });

  it('draws and picks nothing in Photo Mode, and comes back afterwards', () => {
    const s = setup(0.6);
    s.run(false);
    const r = s.labels.labelRect(s.biggest)!;
    expect(s.labels.pick(r.cx, r.cy)).toBe(s.biggest);
    s.run(true);
    expect(s.labels.group.visible).toBe(false);
    expect(s.labels.drawnCount).toBe(0);
    expect(s.labels.pick(r.cx, r.cy)).toBeNull();
    s.run(false);
    expect(s.labels.pick(r.cx, r.cy)).toBe(s.biggest);
  });
});
