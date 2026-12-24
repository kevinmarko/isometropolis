/**
 * AER3: gondola, cable car and funicular cars cross the map at the same speed whatever the length of their line
 * (`render3d/dynamic/aerialCabins3d.ts`).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AerialCabins3D, aerialCabinProgress } from '../render3d/dynamic/aerialCabins3d.ts';
import { WorldState } from '../sim/engine.ts';
import type { AerialLineKind, AerialTransitLine } from '../types.ts';

const KINDS: readonly AerialLineKind[] = ['gondola', 'cable_car', 'funicular'];
const carsFor = (kind: AerialLineKind): number[] => (kind === 'gondola' ? [2, 8, 16] : [2, 3, 4]);

/** Average tiles per second of one cabin over ten minutes. */
function tilesPerSecond(kind: AerialLineKind, cabin: number, cabins: number, length: number): number {
  const dt = 0.05;
  const seconds = 600;
  let last = aerialCabinProgress(kind, 0, cabin, cabins, length).t;
  let travelled = 0;
  for (let i = 1; i <= seconds / dt; i++) {
    const { t } = aerialCabinProgress(kind, i * dt, cabin, cabins, length);
    travelled += Math.abs(t - last) * length;
    last = t;
  }
  return travelled / seconds;
}

describe('aerial cabin motion', () => {
  it('long and short lines move at the same speed (within 10%)', () => {
    for (const kind of KINDS) {
      const longest = kind === 'funicular' ? 18 : 36;
      for (const cabins of carsFor(kind)) {
        const short = tilesPerSecond(kind, 0, cabins, 4);
        const long = tilesPerSecond(kind, 0, cabins, longest);
        expect(short, `${kind} ${cabins}`).toBeGreaterThan(0.1);
        expect(short, `${kind} ${cabins}`).toBeLessThan(1);
        expect(Math.abs(long / short - 1), `${kind} ${cabins}`).toBeLessThan(0.1);
      }
    }
  });

  it('cabins stay on the line and never jump along it', () => {
    for (const kind of KINDS) {
      for (const cabins of carsFor(kind)) {
        for (let c = 0; c < cabins; c++) {
          let last = aerialCabinProgress(kind, 0, c, cabins, 6).t;
          let low = last;
          let high = last;
          let jump = 0;
          for (let i = 1; i <= 2000; i++) {
            const { t } = aerialCabinProgress(kind, i * 0.1, c, cabins, 6);
            low = Math.min(low, t);
            high = Math.max(high, t);
            jump = Math.max(jump, Math.abs(t - last));
            last = t;
          }
          expect(low, `${kind} ${c}/${cabins}`).toBeGreaterThanOrEqual(0);
          expect(high, `${kind} ${c}/${cabins}`).toBeLessThanOrEqual(1);
          expect(jump, `${kind} ${c}/${cabins}`).toBeLessThan(0.03);
        }
      }
    }
  });

  it('funicular cars stay mirrored', () => {
    for (const cabins of [2, 4]) {
      for (let i = 0; i <= 500; i++) {
        const car = (c: number) => aerialCabinProgress('funicular', i * 0.7, c, cabins, 11);
        for (let pair = 0; pair < cabins / 2; pair++) {
          expect(car(pair * 2).t + car(pair * 2 + 1).t).toBeCloseTo(1, 6);
          expect(car(pair * 2).heading).toBe(-car(pair * 2 + 1).heading);
        }
      }
    }
  });

  it('gondolas are spread evenly round the loop, some going each way', () => {
    const at = Array.from({ length: 8 }, (_, c) => aerialCabinProgress('gondola', 3.3, c, 8, 20));
    expect(at.filter((p) => p.heading === 1)).toHaveLength(4);
    expect(at.filter((p) => p.heading === -1)).toHaveLength(4);
  });

  it('on the map, cars on a long and a short line cover the same ground', () => {
    const state = new WorldState();
    const line = (id: string, y: number, length: number): AerialTransitLine => {
      for (const x of [100, 100 + length]) {
        state.tiles[y][x] = { ...state.tiles[y][x], terrain: 'grass', elevation: 1, structure: 'gondola_station', buildProgress: 100, powered: true };
      }
      return { id, ownerCivId: 1, kind: 'gondola', name: id, from: { x: 100, y }, to: { x: 100 + length, y }, pylons: [], cabins: 4 };
    };
    state.aerialLines = [line('short', 100, 6), line('long', 110, 36)];
    const root = new THREE.Group();
    const cabins = new AerialCabins3D(root);
    const positions = (timeSec: number): THREE.Vector3[] => {
      cabins.update(state, timeSec, 110, 105, 80);
      const mesh = root.getObjectByName('dynamic-aerial-gondola') as THREE.InstancedMesh;
      const m = new THREE.Matrix4();
      return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, m);
        return new THREE.Vector3().setFromMatrixPosition(m);
      });
    };
    const before = positions(1);
    const after = positions(1.2);
    expect(before).toHaveLength(8);
    // The first four instances are the short line's cars; the middle value ignores one turning round a station.
    const moved = (from: number): number =>
      [0, 1, 2, 3].map((i) => Math.abs(after[from + i].x - before[from + i].x)).sort((a, b) => a - b)[1];
    expect(moved(0)).toBeGreaterThan(0.02);
    expect(Math.abs(moved(4) / moved(0) - 1)).toBeLessThan(0.1);
    cabins.dispose();
  });
});

describe('changing the number of cars on a running line', () => {
  const LENGTH = 12;

  /** One line of `kind` along x, and its cars as the renderer places them after each frame. */
  function running(kind: 'cable_car' | 'funicular') {
    const state = new WorldState();
    for (const x of [100, 100 + LENGTH]) {
      state.tiles[100][x] = { ...state.tiles[100][x], terrain: 'grass', elevation: 1, structure: 'gondola_station', buildProgress: 100, powered: true };
    }
    const line: AerialTransitLine = { id: kind, ownerCivId: 1, kind, name: kind, from: { x: 100, y: 100 }, to: { x: 100 + LENGTH, y: 100 }, pylons: [], cabins: 2 };
    state.aerialLines = [line];
    const root = new THREE.Group();
    const cabins = new AerialCabins3D(root);
    let time = 0;
    const frame = (dt: number): THREE.Vector3[] => {
      time += dt;
      cabins.update(state, time, 106, 100, 80);
      const mesh = root.getObjectByName(`dynamic-aerial-${kind === 'cable_car' ? 'cable-car' : 'funicular'}`) as THREE.InstancedMesh;
      const m = new THREE.Matrix4();
      return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, m);
        return new THREE.Vector3().setFromMatrixPosition(m);
      });
    };
    return { line, frame, cabins };
  }

  for (const kind of ['cable_car', 'funicular'] as const) {
    it(`${kind}: the cars already there never jump`, () => {
      const { line, frame, cabins } = running(kind);
      // A few minutes in, so that anything worked out afresh from the running time would land far away
      for (let i = 0; i < 1500; i++) frame(0.2);
      let last = frame(0.05);
      for (const count of [3, 2, 4, 3]) {
        line.cabins = count;
        let furthest = 0;
        // Long enough to reach both stations several times over
        for (let i = 0; i < 2400; i++) {
          const now = frame(0.05);
          expect(now).toHaveLength(count);
          for (const car of [0, 1]) furthest = Math.max(furthest, now[car].distanceTo(last[car]));
          last = now;
        }
        expect(furthest, `${count} cars`).toBeLessThan(0.1);
      }
      cabins.dispose();
    });

    it(`${kind}: the swing settles to what that many cars have room for`, () => {
      const { line, frame, cabins } = running(kind);
      /** Lowest and highest point, along the line, that the second car reaches in two minutes. */
      const reach = (): [number, number] => {
        const xs = Array.from({ length: 2400 }, () => frame(0.05)[1].x);
        return [Math.min(...xs), Math.max(...xs)];
      };
      const [low2, high2] = reach();
      line.cabins = 3;
      for (let i = 0; i < 600; i++) frame(0.05);
      const [low3, high3] = reach();
      // The second pair needs room at one end, so the first pair stops shorter
      expect(high2 - low2 - (high3 - low3)).toBeGreaterThan(0.15 * LENGTH);
      line.cabins = 2;
      for (let i = 0; i < 600; i++) frame(0.05);
      const [low, high] = reach();
      expect(low).toBeCloseTo(low2, 1);
      expect(high).toBeCloseTo(high2, 1);
      cabins.dispose();
    });
  }
});
