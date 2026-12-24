/**
 * ux-tooling: rotation tween maths (incl. picking mid-swing), 3D data-overlay colour ramps and layer behaviour,
 * click-picking of cars/people, the follow camera's ground correction and the tour's show-once logic.
 * Pure / light-weight only (one small WorldState, for the building card), so it runs in the `fast` project.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MIN_PICK_STEP,
  ROTATION_TWEEN_MS,
  RotationTween,
  applyViewYaw,
  compassDegreesForView,
  easeInOutCubic,
  pickGroundAtScreen,
  scaleDurationForYaw,
  shortestRotationSteps,
  tweenedCamera,
  visualTowardCameraDir,
  visualTowardCameraDirInto,
  yawDeltaForRotation,
} from '../render3d/cameraTween.ts';
import { computeEnvironmentLighting } from '../render3d/renderer3d.ts';
import { HudView } from '../ui/hud.ts';
import { cameraLookTarget, syncIsoCamera } from '../render3d/isoCamera.ts';
import {
  DataOverlays3D,
  OVERLAY_REFRESH_SEC,
  OVERLAY_VERSION_MIN_SEC,
  TINT_RADIUS,
  TileHeightCache,
  buildTintGeometry,
  buildTrafficGeometry,
  isOverlayRoadTile,
  landValueColor,
  needsTransit,
  pollutionColor,
  tintValue,
  trafficColor,
} from '../render3d/overlays3d.ts';
import { isPickablePool, pickDynamicAt, trackDynamic, worldToScreen } from '../render3d/dynamicPicker.ts';
import { FollowCamController, groundPointUnder } from '../render/followCam.ts';
import { maxSurfaceHeight, surfaceHeightSampler, terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import { TOUR_SEEN_KEY, TOUR_STEPS, TourController, hasSeenTour, markTourSeen, tourEscapeAction, tourDayOverrideFor, type StorageLike, type TourStep } from '../ui/tour.ts';
import { UxHud, formatDayTime, type UxDeps } from '../ui/uxTooling.ts';
import { centerCameraOnTile, screenToTileElevated } from '../render/isoMath.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CameraState, MAP_SIZE, Tile } from '../types.ts';
import { WorldState } from '../sim/engine.ts';
import { cardActionTile, cardActionsFor, pressInspectorAction, shownUpgrade } from '../ui/inspectActions.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const VW = 1280;
const VH = 800;

function camAt(tx: number, ty: number, rotation: 0 | 1 | 2 | 3, zoom = 1.2): CameraState {
  const cam: CameraState = { x: 0, y: 0, zoom, rotation };
  centerCameraOnTile(cam, tx, ty);
  return cam;
}

function project(camera: THREE.Camera, p: THREE.Vector3): { x: number; y: number } {
  return worldToScreen(camera, p, VW, VH);
}

/** Flat MAP_SIZE² grass grid (a few fields only; enough for the terrain cache and the overlays). */
function flatTiles(elevation = 0): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      row.push({ x, y, elevation, terrain: 'grass', structure: 'none', level: 0, hp: 0, maxHp: 0 } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
}

// --------------------------------------------------------------------------------------------- rotation tween
describe('ux-tooling: rotation tween maths', () => {
  it('each 90 degree step is a quarter turn, and opposite steps cancel', () => {
    for (let r = 0; r < 4; r++) {
      expect(Math.abs(yawDeltaForRotation(r, (r + 1) % 4))).toBeCloseTo(Math.PI / 2, 9);
      expect(yawDeltaForRotation(r, (r + 1) % 4)).toBeCloseTo(-yawDeltaForRotation((r + 1) % 4, r), 9);
      expect(yawDeltaForRotation(r, r)).toBe(0);
    }
  });

  it('applying the full yaw (and target offset) to the new heading reproduces the old heading camera exactly', () => {
    for (let from = 0; from < 4; from++) {
      for (const d of [1, -1]) {
        const to = (from + d + 4) % 4;
        const oldCam = new THREE.OrthographicCamera();
        const newCam = new THREE.OrthographicCamera();
        // cam.x/y are view-grid coordinates, so the same tile centred at two headings gives slightly different
        // look targets: the offset carries the difference (as in main.ts rotateCamera).
        const c0 = camAt(120, 120, from as 0);
        const c1 = camAt(120, 120, to as 0);
        const t0 = syncIsoCamera(oldCam, c0, VW, VH);
        const t1 = syncIsoCamera(newCam, c1, VW, VH);
        applyViewYaw(newCam, t1, yawDeltaForRotation(from, to), { x: t0.x - t1.x, z: t0.z - t1.z });
        const p = new THREE.Vector3(117.3, 0.4, 125.8);
        const a = project(oldCam, p);
        const b = project(newCam, p);
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6 * VW + 1e-3);
      }
    }
  });

  it('shortestRotationSteps picks the short way round', () => {
    expect(shortestRotationSteps(0, 0)).toBe(0);
    expect(shortestRotationSteps(0, 1)).toBe(1);
    expect(shortestRotationSteps(0, 3)).toBe(-1);
    expect(shortestRotationSteps(1, 0)).toBe(-1);
    expect(shortestRotationSteps(3, 1)).toBe(2);
    expect(shortestRotationSteps(3, 0)).toBe(1);
  });

  it('easeInOutCubic is clamped, monotonic and symmetric', () => {
    expect(easeInOutCubic(-1)).toBe(0);
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 12);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(2)).toBe(1);
    let prev = 0;
    for (let i = 1; i <= 100; i++) {
      const v = easeInOutCubic(i / 100);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v + easeInOutCubic(1 - i / 100)).toBeCloseTo(1, 12);
      prev = v;
    }
  });

  it('decays the yaw and look-target offset to zero over the tween duration', () => {
    const tw = new RotationTween();
    expect(tw.active(0)).toBe(false);
    tw.start(0, 1, 1000, ROTATION_TWEEN_MS, { x: 10, z: 20 }, { x: 11, z: 19.5 });
    expect(tw.active(1000)).toBe(true);
    expect(tw.yawAt(1000)).toBeCloseTo(yawDeltaForRotation(0, 1), 12);
    expect(tw.offsetAt(1000)).toEqual({ x: -1, z: 0.5 });
    const mid = tw.yawAt(1000 + ROTATION_TWEEN_MS / 2);
    expect(Math.abs(mid)).toBeCloseTo(Math.PI / 4, 9);
    expect(tw.yawAt(1000 + ROTATION_TWEEN_MS)).toBe(0);
    expect(tw.offsetAt(1000 + ROTATION_TWEEN_MS)).toEqual({ x: 0, z: 0 });
    expect(tw.active(1000 + ROTATION_TWEEN_MS + 1)).toBe(false);
  });

  it('retargeting mid-flight keeps the drawn view continuous (no jump on a second key press)', () => {
    const tw = new RotationTween();
    const c0 = camAt(110, 130, 0);
    const c1 = { ...c0, rotation: 1 as const };
    centerCameraOnTile(c1, 111, 129);
    const c2 = { ...c1, rotation: 2 as const };
    centerCameraOnTile(c2, 112, 128);
    tw.start(0, 1, 0, 300, cameraLookTarget(c0), cameraLookTarget(c1));
    const t = 120;
    const before = tweenedCamera(new THREE.OrthographicCamera(), c1, VW, VH, tw.yawAt(t), tw.offsetAt(t));
    tw.start(1, 2, t, 300, cameraLookTarget(c1), cameraLookTarget(c2));
    const after = tweenedCamera(new THREE.OrthographicCamera(), c2, VW, VH, tw.yawAt(t), tw.offsetAt(t));
    for (const p of [new THREE.Vector3(110, 0, 130), new THREE.Vector3(118, 1.2, 124)]) {
      const a = project(before, p);
      const b = project(after, p);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-3);
    }
  });

  it('the first tween frame shows the old view, even though rotateCameraBy moved the look target', () => {
    const c0 = camAt(120, 120, 0);
    c0.x += 7; // look target off a tile centre, as after panning
    const c1 = { ...c0, rotation: 1 as const };
    centerCameraOnTile(c1, 120, 120); // what rotateCameraBy does: re-centre on the tile
    const tw = new RotationTween();
    tw.start(0, 1, 0, 300, cameraLookTarget(c0), cameraLookTarget(c1));
    const oldView = new THREE.OrthographicCamera();
    syncIsoCamera(oldView, c0, VW, VH);
    const first = tweenedCamera(new THREE.OrthographicCamera(), c1, VW, VH, tw.yawAt(0), tw.offsetAt(0));
    const yawOnly = tweenedCamera(new THREE.OrthographicCamera(), c1, VW, VH, tw.yawAt(0));
    const p = new THREE.Vector3(123, 0, 117);
    const a = project(oldView, p);
    const b = project(first, p);
    const c = project(yawOnly, p);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-3);
    expect(Math.hypot(a.x - c.x, a.y - c.y)).toBeGreaterThan(5); // without the offset the picture would jump
  });

  it('scales duration smoothly for partial reversals (<90°) and stacked >90° retargets while keeping single 90° turns exact', () => {
    expect(scaleDurationForYaw(Math.PI / 2, 340)).toBe(340);
    expect(scaleDurationForYaw(-Math.PI / 2, 340)).toBe(340);
    // Partial turns / mid-flight reversals scale down gently with a 0.45x floor so reversals stay snappy
    expect(scaleDurationForYaw(Math.PI / 4, 340)).toBe(Math.round(340 * Math.sqrt(0.5))); // 45° -> ~240 ms
    expect(scaleDurationForYaw(Math.PI / 8, 340)).toBe(Math.round(340 * 0.5)); // 22.5° -> 170 ms
    expect(scaleDurationForYaw(-Math.PI / 36, 340)).toBe(Math.round(340 * 0.45)); // 5° -> floored at 153 ms
    expect(scaleDurationForYaw(0, 340)).toBe(Math.round(340 * 0.45));
    // Monotonically non-decreasing across [0, 2π]
    let prev = 0;
    for (let deg = 0; deg <= 360; deg += 5) {
      const d = scaleDurationForYaw((deg * Math.PI) / 180, 340);
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
    const dur180 = scaleDurationForYaw(Math.PI, 340);
    expect(dur180).toBeGreaterThan(450);
    expect(dur180).toBeLessThanOrEqual(Math.round(340 * 1.55) + 1);
    // Non-finite inputs never produce NaN
    expect(scaleDurationForYaw(Number.NaN, 340)).toBe(340);
    expect(scaleDurationForYaw(Number.POSITIVE_INFINITY, 340)).toBe(340);
  });

  it('rapid mid-flight reversal preserves visual continuity and settles snappier than a full 90° turn', () => {
    const c0 = camAt(120, 120, 0);
    const c1 = camAt(120, 120, 1);
    const t0 = cameraLookTarget(c0);
    const t1 = cameraLookTarget(c1);

    for (const frac of [0.25, 0.5]) {
      const tw = new RotationTween();
      tw.start(0, 1, 0, ROTATION_TWEEN_MS, t0, t1);
      const tRev = ROTATION_TWEEN_MS * frac;
      const before = tweenedCamera(new THREE.OrthographicCamera(), c1, VW, VH, tw.yawAt(tRev), tw.offsetAt(tRev));
      // Reverse back to heading 0 mid-swing
      tw.start(1, 0, tRev, ROTATION_TWEEN_MS, t1, t0);
      const after = tweenedCamera(new THREE.OrthographicCamera(), c0, VW, VH, tw.yawAt(tRev), tw.offsetAt(tRev));
      for (const p of [new THREE.Vector3(120, 0, 120), new THREE.Vector3(114.5, 0.9, 126.2)]) {
        const a = project(before, p);
        const b = project(after, p);
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-3);
      }
      // Partial reversal settles strictly faster than a full 340 ms 90° turn
      const expectedDur = scaleDurationForYaw(tw.yawAt(tRev), ROTATION_TWEEN_MS);
      expect(expectedDur).toBeLessThan(ROTATION_TWEEN_MS);
      expect(tw.active(tRev + expectedDur - 1)).toBe(true);
      expect(tw.active(tRev + expectedDur + 1)).toBe(false);
      expect(tw.yawAt(tRev + expectedDur + 1)).toBe(0);
    }

    // Instant opposite tap at the same timestamp cancels cleanly with no phantom micro-swing
    const instant = new RotationTween();
    instant.start(0, 1, 500, ROTATION_TWEEN_MS, t0, t1);
    instant.start(1, 0, 500, ROTATION_TWEEN_MS, t1, t0);
    expect(instant.active(500)).toBe(false);
    expect(instant.yawAt(500)).toBe(0);
    const scratch = { x: 99, z: 99 };
    instant.offsetAtInto(500, scratch);
    expect(scratch).toEqual({ x: 0, z: 0 });
  });

  it('visualTowardCameraDirInto matches visualTowardCameraDir and guards non-finite inputs', () => {
    const out = new THREE.Vector2();
    for (let rot = 0; rot < 4; rot++) {
      for (const yaw of [0, -Math.PI / 4, Math.PI / 2, -Math.PI]) {
        const [x, z] = visualTowardCameraDir(rot, yaw);
        visualTowardCameraDirInto(rot, yaw, out);
        expect(out.x).toBeCloseTo(x, 12);
        expect(out.y).toBeCloseTo(z, 12);
      }
    }
    visualTowardCameraDirInto(Number.NaN, Number.NaN, out);
    expect(Number.isFinite(out.x) && Number.isFinite(out.y)).toBe(true);
    expect(Number.isFinite(compassDegreesForView(Number.NaN, Number.NaN))).toBe(true);
    const cam3 = new THREE.OrthographicCamera();
    const target = syncIsoCamera(cam3, camAt(120, 120, 0), VW, VH);
    const beforePos = cam3.position.clone();
    applyViewYaw(cam3, target, Number.NaN, { x: Number.NaN, z: Number.POSITIVE_INFINITY });
    expect(cam3.position.distanceTo(beforePos)).toBe(0);
  });

  it('HUD compass snaps to exact cardinal degrees on settle (never stuck at -89.98deg) and updates interactive attributes', () => {
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const attrs = new Map<string, string>();
    const needle = { style: { transform: '' } };
    const label = { textContent: 'N' };
    const roseClasses = new Set<string>();
    const rose = {
      classList: {
        add: (c: string) => roseClasses.add(c),
        remove: (c: string) => roseClasses.delete(c),
      },
      getBoundingClientRect: () => ({}),
      addEventListener: () => {},
    };
    const compassEl = {
      id: 'compass-readout',
      title: '',
      textContent: '',
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      querySelector: (sel: string) => (sel === '.compass-rose' ? rose : null),
    };
    const stubEl = () => ({
      hidden: false,
      textContent: '',
      innerHTML: '',
      value: '',
      title: '',
      checked: false,
      style: { setProperty: () => {} },
      dataset: {},
      setAttribute: () => {},
      addEventListener: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
    });
    (globalThis as Record<string, unknown>).document = {
      getElementById: (id: string) => (id === 'compass-readout' ? compassEl : stubEl()),
      querySelector: (sel: string) => {
        if (sel === '#compass-readout .compass-needle') return needle;
        if (sel === '#compass-readout .compass-label') return label;
        return null;
      },
      querySelectorAll: () => [],
    };
    (globalThis as Record<string, unknown>).window = { addEventListener: () => {} };
    try {
      const hud = new HudView();
      // Settled North uses exact 0deg (never -0.00deg) and marks off-north=false
      hud.syncCompassAndGrid(0, 'build', 0);
      expect(needle.style.transform).toBe('rotate(0deg)');
      expect(label.textContent).toBe('N');
      expect(attrs.get('data-off-north')).toBe('false');
      expect(attrs.get('aria-label')).toContain('N');

      // Regression: penultimate swing frame at -89.98deg followed by settled viewYaw=0 MUST snap to exact -90deg
      const nearEndYaw = -(0.02 * Math.PI) / 180; // rot=1 -> deg = -(90 - 0.02) = -89.98
      hud.syncCompassYaw(1, nearEndYaw);
      expect(needle.style.transform).toBe('rotate(-89.98deg)');
      hud.syncCompassYaw(1, 0);
      expect(needle.style.transform).toBe('rotate(-90deg)');

      // Off-North heading exposes reset affordance in attributes and tooltip
      hud.syncCompassAndGrid(2, 'full', 0);
      expect(needle.style.transform).toBe('rotate(-180deg)');
      expect(label.textContent).toBe('S');
      expect(attrs.get('data-off-north')).toBe('true');
      expect(attrs.get('aria-label')).toContain('S');
      expect(compassEl.title).toContain('Click to face North');

      // Already-North nudge toggles animation class cleanly
      hud.nudgeCompass();
      expect(roseClasses.has('compass-nudge')).toBe(true);
    } finally {
      (globalThis as Record<string, unknown>).document = origDoc;
      (globalThis as Record<string, unknown>).window = origWin;
    }
  });

  it('continuous sun direction and compass heading stay seamless at frame 0 of every 90° turn', () => {
    for (let from = 0; from < 4; from++) {
      for (const d of [1, -1]) {
        const to = (from + d + 4) % 4;
        const yaw0 = yawDeltaForRotation(from, to);
        // Sun direction with (to, yaw0) must match (from, 0) identically -> zero shadow snap on frame 0
        const prevEnv = computeEnvironmentLighting(0.38, 'Summer', 'high', from, 26, 0);
        const startEnv = computeEnvironmentLighting(0.38, 'Summer', 'high', to, 26, yaw0);
        expect(startEnv.sunDirection[0]).toBeCloseTo(prevEnv.sunDirection[0], 6);
        expect(startEnv.sunDirection[1]).toBeCloseTo(prevEnv.sunDirection[1], 6);
        expect(startEnv.sunDirection[2]).toBeCloseTo(prevEnv.sunDirection[2], 6);
        // visualTowardCameraDir at frame 0 matches previous heading
        const [px, pz] = visualTowardCameraDir(from, 0);
        const [sx, sz] = visualTowardCameraDir(to, yaw0);
        expect(sx).toBeCloseTo(px, 6);
        expect(sz).toBeCloseTo(pz, 6);
        // Compass angle wraps cleanly mod 360 without discontinuity
        const prevDeg = ((compassDegreesForView(from, 0) % 360) + 360) % 360;
        const startDeg = ((compassDegreesForView(to, yaw0) % 360) + 360) % 360;
        expect(Math.abs(((startDeg - prevDeg + 540) % 360) - 180)).toBeLessThan(1e-6);
      }
    }
  });
});

describe('ux-tooling: picking stays correct during the rotation tween', () => {
  const hills = (x: number, z: number) => 0.6 + 0.8 * Math.sin(x * 0.3) * Math.cos(z * 0.21);

  it('a click on the drawn position of a ground point picks that point, at any tween phase', () => {
    const c1 = camAt(120, 120, 1);
    const tw = new RotationTween();
    tw.start(0, 1, 0, 300, { x: 119.4, z: 121.2 }, cameraLookTarget(c1));
    const cam3 = new THREE.OrthographicCamera();
    for (const t of [0, 40, 150, 260, 300]) {
      tweenedCamera(cam3, c1, VW, VH, tw.yawAt(t), tw.offsetAt(t));
      for (const [x, z] of [[120.5, 120.5], [114.2, 126.7], [127.9, 113.1]]) {
        const p = new THREE.Vector3(x, hills(x, z), z);
        const s = project(cam3, p);
        const hit = pickGroundAtScreen(cam3, s.x, s.y, VW, VH, hills);
        expect(Math.hypot(hit.x - x, hit.z - z)).toBeLessThan(0.02);
      }
    }
  });

  it('at rest, the ray picker agrees with the legacy screen->tile picker on flat ground', () => {
    const tiles = flatTiles(0);
    for (const rot of [0, 1, 2, 3] as const) {
      const cam = camAt(128, 124, rot, 1.4);
      const cam3 = new THREE.OrthographicCamera();
      syncIsoCamera(cam3, cam, VW, VH);
      const edge = (v: number) => Math.abs(v - Math.round(v)) < 0.01;
      let agree = 0;
      let n = 0;
      for (let sy = 60; sy < VH; sy += 97) {
        for (let sx = 40; sx < VW; sx += 113) {
          const legacy = screenToTileElevated(sx, sy, tiles, cam, VW, VH);
          const hit = pickGroundAtScreen(cam3, sx, sy, VW, VH, () => 0);
          n++;
          if (legacy.tx === Math.floor(hit.x) && legacy.ty === Math.floor(hit.z)) agree++;
          // the sample grid lands a few clicks exactly on a tile border, where either answer is right
          else expect(edge(hit.x) || edge(hit.z)).toBe(true);
        }
      }
      expect(agree / n).toBeGreaterThan(0.9);
    }
  });
});

// --------------------------------------------------------------------------------------------- overlays
describe('ux-tooling: 3D data overlay colour mapping', () => {
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

  it('ramps hit their end stops and clamp out-of-range input', () => {
    expect(near(trafficColor(0), [0.13, 0.77, 0.37])).toBe(true);
    expect(near(trafficColor(1), [0.62, 0.05, 0.2])).toBe(true);
    expect(near(trafficColor(-3), trafficColor(0))).toBe(true);
    expect(near(trafficColor(7), trafficColor(1))).toBe(true);
    expect(near(landValueColor(1.5), landValueColor(1))).toBe(true);
    expect(near(pollutionColor(-1), pollutionColor(0))).toBe(true);
  });

  it('traffic goes green -> amber -> red as load rises', () => {
    const free = trafficColor(0.05);
    const busy = trafficColor(0.38);
    const jam = trafficColor(0.7);
    expect(free[1]).toBeGreaterThan(free[0]); // green dominant
    expect(busy[0]).toBeGreaterThan(0.8); // amber: high red and green
    expect(busy[1]).toBeGreaterThan(0.6);
    expect(jam[0]).toBeGreaterThan(jam[1] * 2); // red dominant
  });

  it('interpolates continuously (no seams between stops) and stays in 0..1', () => {
    for (const f of [trafficColor, landValueColor, pollutionColor]) {
      let prev = f(0);
      for (let i = 1; i <= 200; i++) {
        const c = f(i / 200);
        for (let k = 0; k < 3; k++) {
          expect(c[k]).toBeGreaterThanOrEqual(0);
          expect(c[k]).toBeLessThanOrEqual(1);
          expect(Math.abs(c[k] - prev[k])).toBeLessThan(0.06);
        }
        prev = c;
      }
    }
  });

  it('only land tiles carry a tint; land value defaults to a neutral 40', () => {
    const land = { elevation: 1, terrain: 'grass' } as unknown as Tile;
    expect(tintValue(land, 'landValue')).toBeCloseTo(0.4, 9);
    expect(tintValue({ ...land, landValue: 90 } as Tile, 'landValue')).toBeCloseTo(0.9, 9);
    expect(tintValue({ ...land, pollution: 25 } as Tile, 'pollution')).toBeCloseTo(0.25, 9);
    expect(tintValue({ elevation: 0, terrain: 'water' } as unknown as Tile, 'landValue')).toBeNaN();
    expect(tintValue(undefined, 'pollution')).toBeNaN();
  });

  it('road detection covers bridges, highway decks and tunnel cells (drawn dimmer)', () => {
    expect(isOverlayRoadTile({ structure: 'road' } as Tile)).toBe(true);
    expect(isOverlayRoadTile({ structure: 'bridge' } as Tile)).toBe(true);
    expect(isOverlayRoadTile({ structure: 'none', elevatedDeck: { kind: 'highway' } } as unknown as Tile)).toBe(true);
    expect(isOverlayRoadTile({ structure: 'road', isTunnel: true } as Tile)).toBe(true);
    expect(isOverlayRoadTile({ structure: 'villa' } as unknown as Tile)).toBe(false);
  });
});

describe('ux-tooling: 3D data overlays are a separate layer', () => {
  const tiles = flatTiles(1);
  for (let x = 100; x < 110; x++) {
    tiles[120][x].structure = 'road';
    tiles[120][x].trafficLoad = (x - 100) * 10;
    tiles[120][x].transitCoverage = 50; // served by transit: no "needs transit" stripes here
  }
  tiles[125][105].pollution = 60;
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(tiles, 1);

  it('builds one traffic quad per road tile with load-coloured vertices', () => {
    const g = buildTrafficGeometry(tiles, mesh);
    expect(g.tileCount).toBe(10);
    expect(g.indices.length).toBe(10 * 6);
    expect(g.positions.every(Number.isFinite)).toBe(true);
    // first road tile (load 0) is green, last (load 90) is red
    const first = Array.from(g.colors.slice(0, 3));
    const last = Array.from(g.colors.slice(g.colors.length - 4, g.colors.length - 1));
    expect(first[1]).toBeGreaterThan(first[0]);
    expect(last[0]).toBeGreaterThan(last[1]);
  });

  it('stripes jammed streets with no transit nearby, and only those', () => {
    const t2 = flatTiles(1);
    const road = (x: number, y: number, load: number, cov: number, style?: Tile['roadStyle']) => {
      const t = t2[y][x];
      t.structure = 'road';
      t.trafficLoad = load;
      t.transitCoverage = cov;
      if (style) t.roadStyle = style;
    };
    road(100, 120, 95, 0); // jammed, unserved: stripes
    road(101, 120, 95, 80); // jammed but served
    road(102, 120, 20, 0); // free-flowing
    road(110, 130, 95, 0, 'highway'); // highways never get transit stripes
    const m2 = new TerrainMeshCache();
    m2.rebuildIfNeeded(t2, 1);
    const g = buildTrafficGeometry(t2, m2);
    expect(g.tileCount).toBe(4);
    expect(g.indices.length).toBeGreaterThan(4 * 6);
    // Every stripe vertex is white and lies on the one unserved tile, just above its heat quad
    let stripeVerts = 0;
    for (let v = 0; v < g.colors.length / 4; v++) {
      if (g.colors[v * 4] === 1 && g.colors[v * 4 + 1] === 1 && g.colors[v * 4 + 2] === 1) {
        stripeVerts++;
        expect(g.positions[v * 3]).toBeGreaterThanOrEqual(100);
        expect(g.positions[v * 3]).toBeLessThanOrEqual(101);
        expect(g.positions[v * 3 + 2]).toBeGreaterThanOrEqual(120);
        expect(g.positions[v * 3 + 2]).toBeLessThanOrEqual(121);
      }
    }
    expect(stripeVerts).toBeGreaterThanOrEqual(9);
    expect(needsTransit(t2[120][100])).toBe(true);
    expect(needsTransit(t2[120][101])).toBe(false);
    expect(needsTransit(t2[120][102])).toBe(false);
    expect(needsTransit(t2[130][110])).toBe(false);
  });

  it('pollution tint skips clean land and stays inside the view window', () => {
    const g = buildTintGeometry(tiles, mesh, 'pollution', { x0: 95, y0: 115, x1: 115, y1: 135 });
    expect(g.tileCount).toBeGreaterThan(0);
    expect(g.tileCount).toBeLessThanOrEqual(9); // the polluted tile and the neighbours its corners bleed into
    for (let i = 0; i < g.positions.length; i += 3) {
      expect(g.positions[i]).toBeGreaterThanOrEqual(95);
      expect(g.positions[i]).toBeLessThanOrEqual(116);
    }
  });

  it('lives in its own scene group, never touches the tiles, fades in and rate-limits version-driven rebuilds', () => {
    const scene = new THREE.Scene();
    const ov = new DataOverlays3D(scene);
    const group = scene.getObjectByName('data-overlays-3d')!;
    expect(group).toBe(ov.group);
    expect(group.children.every((m) => (m as THREE.Mesh).material && !(m as THREE.Mesh).castShadow)).toBe(true);
    const snapshot = JSON.stringify(tiles[120].slice(100, 110));
    const traffic = group.children.find((m) => m.name === 'overlay-traffic') as THREE.Mesh;
    const off = { traffic: false, landValue: false, pollution: false };
    const on = { ...off, traffic: true };

    ov.update(tiles, mesh, 1, off, 10, 0.016, 105, 120);
    expect(traffic.visible).toBe(false);
    expect(ov.triangleCount('traffic')).toBe(0);

    ov.update(tiles, mesh, 1, on, 10.0, 0.016, 105, 120);
    const geo1 = traffic.geometry;
    expect(ov.triangleCount('traffic')).toBe(20);
    for (let t = 10.016; t < 10.5; t += 0.016) ov.update(tiles, mesh, 1, on, t, 0.016, 105, 120);
    expect((traffic.material as THREE.MeshBasicMaterial).opacity).toBe(1);
    expect(traffic.visible).toBe(true);

    // a version bump right after a build waits for OVERLAY_VERSION_MIN_SEC; then rebuilds
    ov.update(tiles, mesh, 2, on, 10.1, 0.016, 105, 120);
    expect(traffic.geometry).toBe(geo1);
    ov.update(tiles, mesh, 2, on, 10 + OVERLAY_VERSION_MIN_SEC + 0.01, 0.016, 105, 120);
    const geo2 = traffic.geometry;
    expect(geo2).not.toBe(geo1);
    // steady version: only the periodic refresh rebuilds
    ov.update(tiles, mesh, 2, on, 10 + OVERLAY_VERSION_MIN_SEC + 0.5, 0.016, 105, 120);
    expect(traffic.geometry).toBe(geo2);
    ov.update(tiles, mesh, 2, on, 10 + OVERLAY_VERSION_MIN_SEC + OVERLAY_REFRESH_SEC + 0.02, 0.016, 105, 120);
    expect(traffic.geometry).not.toBe(geo2);

    expect(JSON.stringify(tiles[120].slice(100, 110))).toBe(snapshot);
    ov.dispose();
    expect(scene.getObjectByName('data-overlays-3d')).toBeUndefined();
  });

  it('builds tints a few rows per frame (no one-frame hitch) and only shows them once complete', () => {
    const scene = new THREE.Scene();
    const ov = new DataOverlays3D(scene);
    ov.tintSliceMs = 0; // worst case: exactly one tile row per update
    const lv = ov.group.children.find((m) => m.name === 'overlay-landValue') as THREE.Mesh;
    const flags = { traffic: false, landValue: true, pollution: false };
    const cx = 128;
    const cz = 124;
    let frames = 0;
    let t = 20;
    ov.update(tiles, mesh, 1, flags, t, 0.016, cx, cz);
    frames++;
    expect(ov.triangleCount('landValue')).toBe(0); // first frame: one row built, nothing swapped in yet
    expect(lv.visible).toBe(false); // no fading in of an empty mesh
    while (ov.triangleCount('landValue') === 0 && frames < 500) {
      t += 0.016;
      ov.update(tiles, mesh, 1, flags, t, 0.016, cx, cz);
      frames++;
    }
    const rows = 2 * TINT_RADIUS + 1;
    expect(frames).toBeGreaterThanOrEqual(rows); // spread over (at least) one update per row ...
    expect(frames).toBeLessThanOrEqual(rows + 2); // ... and never restarted while in progress
    const sync = buildTintGeometry(tiles, mesh, 'landValue', { x0: cx - TINT_RADIUS, x1: cx + TINT_RADIUS, y0: cz - TINT_RADIUS, y1: cz + TINT_RADIUS });
    expect(ov.triangleCount('landValue')).toBe(sync.indices.length / 3); // identical result to the one-shot build
    for (let k = 0; k < 40; k++) ov.update(tiles, mesh, 1, flags, (t += 0.016), 0.016, cx, cz); // ~120 ms ease to full
    expect(lv.visible).toBe(true);
    expect((lv.material as THREE.MeshBasicMaterial).opacity).toBe(1);
    ov.dispose();
  });
});

// --------------------------------------------------------------------------------------------- click-follow
describe('ux-tooling: picking cars and people', () => {
  const makePool = (name: string, positions: Array<[number, number, number]>) => {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial(), 8);
    im.name = name;
    im.count = positions.length;
    positions.forEach(([x, y, z], i) => im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z)));
    return im;
  };

  it('returns the WORLD position of the clicked car (regression: projection used to clobber it)', () => {
    const root = new THREE.Group();
    root.add(makePool('dynamic-sedan', [[116.3, 0.35, 128.6], [119, 0.35, 124]]));
    const camera = new THREE.OrthographicCamera();
    syncIsoCamera(camera, camAt(117, 127, 0, 2.4), VW, VH);
    const s = project(camera, new THREE.Vector3(116.3, 0.39, 128.6));
    const hit = pickDynamicAt(root, camera, s.x, s.y, VW, VH);
    expect(hit).not.toBeNull();
    expect(hit!.kind).toBe('sedan');
    expect(hit!.x).toBeCloseTo(116.3, 4);
    expect(hit!.y).toBeCloseTo(0.35, 4);
    expect(hit!.z).toBeCloseTo(128.6, 4);
    expect(trackDynamic(root, 'sedan', hit!.x + 0.2, hit!.z)).toEqual({ x: expect.closeTo(116.3, 4), y: expect.closeTo(0.35, 4), z: expect.closeTo(128.6, 4) });
  });

  it('ignores ambient pools (wakes, trails, birds, boats) that have nothing to follow', () => {
    for (const n of ['dynamic-wakes', 'dynamic-night-trails', 'dynamic-birds-0', 'dynamic-sailboats', 'dynamic-kayaks']) {
      expect(isPickablePool(n)).toBe(false);
    }
    for (const n of ['dynamic-sedan', 'dynamic-bus', 'dynamic-pedestrian', 'dynamic-tram']) expect(isPickablePool(n)).toBe(true);
    const root = new THREE.Group();
    root.add(makePool('dynamic-wakes', [[116.3, 0.0, 128.6]]));
    const camera = new THREE.OrthographicCamera();
    syncIsoCamera(camera, camAt(117, 127, 0, 2.4), VW, VH);
    const s = project(camera, new THREE.Vector3(116.3, 0.04, 128.6));
    expect(pickDynamicAt(root, camera, s.x, s.y, VW, VH)).toBeNull();
  });

  it('the follow camera centres an elevated car where it is drawn, not on the ground below it', () => {
    for (const rot of [0, 1, 2, 3]) {
      const camera = new THREE.OrthographicCamera();
      syncIsoCamera(camera, camAt(120, 120, rot as 0), VW, VH);
      const car = new THREE.Vector3(121.2, 1.6, 118.4);
      const [gx, gz] = groundPointUnder(car.x, car.y, car.z, rot);
      const a = project(camera, car);
      const b = project(camera, new THREE.Vector3(gx, 0, gz));
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-3);
    }
  });
});

// --------------------------------------------------------------------------------------------- tour
class MemStorage implements StorageLike {
  public readonly data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
}

describe('ux-tooling: onboarding tour shows once', () => {
  const run = (storage: StorageLike | null) => {
    const seen: string[] = [];
    let ended: boolean | null = null;
    const tc = new TourController({ onStep: (s: TourStep) => seen.push(s.id), onEnd: (c) => (ended = c) }, TOUR_STEPS, storage);
    return { tc, seen, ended: () => ended };
  };

  it('is unseen on a fresh profile and remembered after finishing', () => {
    const st = new MemStorage();
    expect(hasSeenTour(st)).toBe(false);
    const { tc, seen, ended } = run(st);
    tc.start();
    for (let i = 0; i < TOUR_STEPS.length; i++) tc.next();
    expect(seen).toEqual(TOUR_STEPS.map((s) => s.id));
    expect(ended()).toBe(true);
    expect(tc.active).toBe(false);
    expect(st.getItem(TOUR_SEEN_KEY)).toBe('1');
    expect(hasSeenTour(st)).toBe(true);
  });

  it('skipping also counts as seen (never nag twice)', () => {
    const st = new MemStorage();
    const { tc, ended } = run(st);
    tc.start();
    tc.next();
    tc.skip();
    expect(ended()).toBe(false);
    expect(hasSeenTour(st)).toBe(true);
  });

  it('nothing is marked seen while the tour is still running, and back stops at the first step', () => {
    const st = new MemStorage();
    const { tc, seen } = run(st);
    tc.start();
    tc.back();
    expect(tc.index).toBe(0);
    tc.next();
    tc.back();
    expect(seen).toEqual([TOUR_STEPS[0].id, TOUR_STEPS[1].id, TOUR_STEPS[0].id]);
    expect(hasSeenTour(st)).toBe(false);
  });

  it('survives missing or throwing storage (private mode)', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(hasSeenTour(null)).toBe(false);
    expect(hasSeenTour(throwing)).toBe(false);
    expect(() => markTourSeen(throwing)).not.toThrow();
    const { tc, ended } = run(throwing);
    tc.start();
    tc.skip();
    expect(ended()).toBe(false);
  });

  it('every step targets a tile on the map, a valid heading and a sane zoom', () => {
    for (const s of TOUR_STEPS) {
      expect(s.focus.x).toBeGreaterThanOrEqual(0);
      expect(s.focus.x).toBeLessThan(MAP_SIZE);
      expect(s.focus.y).toBeGreaterThanOrEqual(0);
      expect(s.focus.y).toBeLessThan(MAP_SIZE);
      expect(s.focus.zoom).toBeGreaterThan(0.3);
      if (s.rot !== undefined) expect([0, 1, 2, 3]).toContain(s.rot);
    }
  });

  it('formats the time-of-day readout', () => {
    expect(formatDayTime(0)).toBe('00:00');
    expect(formatDayTime(0.5)).toBe('12:00');
    expect(formatDayTime(0.75)).toBe('18:00');
    expect(formatDayTime(1.25)).toBe('06:00');
    expect(formatDayTime(-0.25)).toBe('18:00');
  });
});

describe('ux-tooling: tour vs follow camera and time slider', () => {
  it('Esc releases a live follow first and only skips the tour when nothing is followed', () => {
    expect(tourEscapeAction(true, true)).toBe('release-follow');
    expect(tourEscapeAction(true, false)).toBe('skip-tour');
    expect(tourEscapeAction(false, true)).toBe('none');
  });
  it('the time step pins the sun, other steps do not, and no step means no pin', () => {
    const time = TOUR_STEPS.find((s) => s.id === 'time')!;
    expect(tourDayOverrideFor(time)).toBe(0.78);
    expect(tourDayOverrideFor(TOUR_STEPS.find((s) => s.id === 'overlays')!)).toBeNull();
    expect(tourDayOverrideFor(null)).toBeNull();
  });
});

// --------------------------------------------------------------------------------------------- review fixes
/** Hilly MAP_SIZE² grid with a zoned block and a sand strip, so the terrain surface is terraced and varied. */
function hillyTiles(): Tile[][] {
  const rows = flatTiles(0);
  for (const row of rows) {
    for (const t of row) {
      t.zone = 'none'; // natural (terraced) ground: isNaturalTile needs an explicit 'none'
      t.elevation = Math.max(0, Math.round(2 + 2 * Math.sin(t.x * 0.2) * Math.cos(t.y * 0.15))) as Tile['elevation'];
      if (t.x >= 100 && t.x < 104) t.terrain = 'sand';
    }
  }
  for (let y = 120; y < 124; y++) for (let x = 110; x < 114; x++) rows[y][x].zone = 'residential';
  return rows;
}

describe('ux-tooling: review fixes', () => {
  it('a mid-swing pick uses the camera of the frame on screen (markDrawn), not the event time', () => {
    const c1 = camAt(120, 120, 1);
    const tw = new RotationTween();
    tw.start(0, 1, 1000, 300, cameraLookTarget(c1), cameraLookTarget(c1));
    // a frame drawn before the rotation started still shows the OLD heading: picking must see that too
    tw.markDrawn(990);
    expect(tw.active(tw.drawnMs)).toBe(true);
    expect(tw.yawAt(tw.drawnMs)).toBeCloseTo(yawDeltaForRotation(0, 1), 12);

    const flat = () => 0;
    const drawn = new THREE.OrthographicCamera();
    const late = new THREE.OrthographicCamera();
    tw.markDrawn(1150); // fastest point of the swing
    tweenedCamera(drawn, c1, VW, VH, tw.yawAt(tw.drawnMs), tw.offsetAt(tw.drawnMs));
    const eventMs = tw.drawnMs + 16.7; // a click handled one 60 fps frame later
    tweenedCamera(late, c1, VW, VH, tw.yawAt(eventMs), tw.offsetAt(eventMs));
    const ground = new THREE.Vector3(108.5, 0, 131.5); // near a screen corner
    const s = project(drawn, ground);
    const good = pickGroundAtScreen(drawn, s.x, s.y, VW, VH, flat);
    const bad = pickGroundAtScreen(late, s.x, s.y, VW, VH, flat);
    expect(Math.hypot(good.x - ground.x, good.z - ground.z)).toBeLessThan(0.02);
    expect(Math.hypot(bad.x - ground.x, bad.z - ground.z)).toBeGreaterThan(1); // the old behaviour: tiles off
  });

  it('a zero, negative or NaN march step cannot hang the ray picker', () => {
    const camera = new THREE.OrthographicCamera();
    syncIsoCamera(camera, camAt(120, 120, 0), VW, VH);
    for (const step of [0, -1, Number.NaN]) {
      const hit = pickGroundAtScreen(camera, VW / 2, VH / 2, VW, VH, () => 0, { step });
      expect(Number.isFinite(hit.x) && Number.isFinite(hit.z)).toBe(true);
    }
    expect(MIN_PICK_STEP).toBeGreaterThan(0);
  });

  it('the memoised surface sampler matches terrainSurfaceHeightAt, and maxSurfaceHeight bounds the ground', () => {
    const tiles = hillyTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const hAt = surfaceHeightSampler(mesh, tiles);
    const top = maxSurfaceHeight(mesh, tiles);
    let peak = -Infinity;
    for (let i = 0; i < 4000; i++) {
      const x = 90 + (i % 211) * 0.173;
      const z = 95 + Math.floor(i / 211) * 1.37 + (i % 7) * 0.09;
      const h = terrainSurfaceHeightAt(mesh, tiles, x, z);
      expect(hAt(x, z)).toBe(h);
      peak = Math.max(peak, h);
    }
    expect(top).toBeGreaterThanOrEqual(peak);
    expect(top).toBeLessThan(4); // tighter than the old fixed ceiling: fewer wasted ray samples
    // and the picker started from that bound still finds hills exactly
    const camera = new THREE.OrthographicCamera();
    syncIsoCamera(camera, camAt(120, 120, 2), VW, VH);
    for (const [x, z] of [[118.3, 121.6], [124.7, 115.2]]) {
      const p = new THREE.Vector3(x, terrainSurfaceHeightAt(mesh, tiles, x, z), z);
      const s = project(camera, p);
      const hit = pickGroundAtScreen(camera, s.x, s.y, VW, VH, surfaceHeightSampler(mesh, tiles), { maxY: top });
      expect(Math.hypot(hit.x - x, hit.z - z)).toBeLessThan(0.02);
    }
  });

  it('tint height cache: reused between builds, refreshed by zoning and by terrain edits, same output as fresh', () => {
    const tiles = hillyTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const win = { x0: 96, x1: 130, y0: 104, y1: 138 };
    const cache = new TileHeightCache();
    const same = (a: { positions: Float32Array }, b: { positions: Float32Array }) =>
      a.positions.length === b.positions.length && a.positions.every((v, i) => v === b.positions[i]);

    buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    const firstMisses = cache.misses;
    expect(firstMisses).toBeGreaterThan(1000);
    const warm = buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    expect(cache.misses).toBe(firstMisses); // second build: every tile from the cache
    expect(same(warm, buildTintGeometry(tiles, mesh, 'landValue', win, new TileHeightCache()))).toBe(true);

    // zoning a tile makes it (and its neighbours' terraces) non-natural without touching the height field
    tiles[110][112].zone = 'commercial';
    tiles[111][112].structure = 'road';
    mesh.rebuildIfNeeded(tiles, 2);
    const zoned = buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    expect(cache.misses - firstMisses).toBeGreaterThan(0);
    expect(cache.misses - firstMisses).toBeLessThan(40); // only the touched neighbourhoods
    expect(same(zoned, buildTintGeometry(tiles, mesh, 'landValue', win, new TileHeightCache()))).toBe(true);

    // raising a hill changes the height field: everything is recomputed
    const geo = mesh.geoVersion;
    tiles[115][115].elevation = (tiles[115][115].elevation + 2) as Tile['elevation'];
    mesh.rebuildIfNeeded(tiles, 3);
    expect(mesh.geoVersion).toBe(geo + 1);
    const raised = buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    expect(same(raised, buildTintGeometry(tiles, mesh, 'landValue', win, new TileHeightCache()))).toBe(true);
    expect(same(raised, zoned)).toBe(false);
  });

  it('steady panning no longer starves the tint: a running build finishes before the next one starts', () => {
    const tiles = hillyTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const ov = new DataOverlays3D(new THREE.Scene());
    ov.tintSliceMs = 0; // one row per frame: a build takes 2*TINT_RADIUS+1 frames
    const lv = ov.group.children.find((m) => m.name === 'overlay-landValue') as THREE.Mesh;
    const flags = { traffic: false, landValue: true, pollution: false };
    let geo = lv.geometry;
    let swaps = 0;
    let cx = 20;
    let t = 0;
    // half a tile per frame: TINT_RECENTRE is crossed every ~29 frames, far sooner than a build (~90) completes
    for (let f = 0; f < 5 * (2 * TINT_RADIUS + 1); f++) {
      ov.update(tiles, mesh, 1, flags, (t += 1 / 60), 1 / 60, (cx += 0.5), 128);
      if (lv.geometry !== geo) {
        swaps++;
        geo = lv.geometry;
      }
    }
    expect(swaps).toBeGreaterThanOrEqual(3);
    ov.dispose();
  });

  it('a tint window entirely off the map builds nothing (and does not throw)', () => {
    const tiles = hillyTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    for (const win of [
      { x0: MAP_SIZE + 10, x1: MAP_SIZE + 50, y0: 10, y1: 40 },
      { x0: 10, x1: 40, y0: -80, y1: -20 },
    ]) {
      expect(buildTintGeometry(tiles, mesh, 'landValue', win).indices.length).toBe(0);
    }
  });

  it('re-enabling a tint does not fade in the old one: it waits for the fresh build', () => {
    const tiles = hillyTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const ov = new DataOverlays3D(new THREE.Scene());
    ov.tintSliceMs = 0;
    const lv = ov.group.children.find((m) => m.name === 'overlay-landValue') as THREE.Mesh;
    const on = { traffic: false, landValue: true, pollution: false };
    const off = { ...on, landValue: false };
    let t = 0;
    const run = (flags: typeof on, frames: number) => {
      for (let i = 0; i < frames; i++) ov.update(tiles, mesh, 1, flags, (t += 1 / 60), 1 / 60, 120, 120);
    };
    run(on, 2 * TINT_RADIUS + 40);
    expect(lv.visible).toBe(true);
    const old = lv.geometry;
    run(off, 30);
    expect(lv.visible).toBe(false);
    run(on, 10); // the new build is still in progress
    expect(lv.geometry).toBe(old);
    expect(lv.visible).toBe(false);
    expect((lv.material as THREE.MeshBasicMaterial).opacity).toBe(0);
    run(on, 2 * TINT_RADIUS + 40);
    expect(lv.geometry).not.toBe(old);
    expect(lv.visible).toBe(true);
    ov.dispose();
  });

  it('follow cam stays on the same train carriage across a frame-time hitch', () => {
    // carriages 1 tile apart moving +x at 10 tiles/s; like the renderer, positions advance AFTER the camera step
    let base = 100;
    const fc = new FollowCamController();
    fc.setProceduralTracker((_kind, x, z) => {
      let best: { x: number; y: number; z: number } | null = null;
      let bestD = 1.4; // trackDynamic's radius
      for (let i = 0; i < 12; i++) {
        const d = Math.hypot(base + i - x, z);
        if (d < bestD) {
          bestD = d;
          best = { x: base + i, y: 0, z: 0 };
        }
      }
      return best;
    });
    fc.followProcedural({ kind: 'train_coach', x: base + 5, y: 0, z: 0 });
    const cam = camAt(105, 0, 0);
    const dts = [...Array(40).fill(1 / 60), 0.1, ...Array(20).fill(1 / 60), 0.1, 0.1, ...Array(10).fill(1 / 60)];
    for (const dt of dts) {
      expect(fc.updateCamera(cam, {} as never, dt)).toBe(true);
      expect(fc.procedural!.x - base).toBeCloseTo(5, 6); // still carriage #5
      base += 10 * dt; // the render that follows moves every carriage
    }
  });
});

describe('UxHud runtime controls land in the dock slots', () => {
  /** A tiny fake element: enough of the DOM for UxHud's constructor, recording where things are put. */
  interface FakeEl {
    id: string;
    className: string;
    hidden: boolean;
    innerHTML: string;
    textContent: string;
    style: Record<string, unknown>;
    dataset: Record<string, string>;
    children: FakeEl[];
    after: FakeEl[];
    appendChild(c: FakeEl): FakeEl;
    insertAdjacentElement(pos: string, c: FakeEl): FakeEl;
    addEventListener(): void;
    setAttribute(): void;
    focus(): void;
    querySelector(): FakeEl;
    querySelectorAll(): FakeEl[];
    closest(sel: string): FakeEl | null;
  }
  function fakeEl(id = '', closestMap: Record<string, FakeEl> = {}): FakeEl {
    const el: FakeEl = {
      id,
      className: '',
      hidden: false,
      innerHTML: '',
      textContent: '',
      style: {},
      dataset: {},
      children: [],
      after: [],
      appendChild(c) {
        el.children.push(c);
        return c;
      },
      insertAdjacentElement(pos, c) {
        if (pos === 'afterend') el.after.push(c);
        return c;
      },
      addEventListener() {},
      setAttribute() {},
      focus() {},
      querySelector: () => fakeEl(),
      querySelectorAll: () => [],
      closest: (sel) => closestMap[sel] ?? null,
    };
    return el;
  }
  function fakeDoc(byId: Record<string, FakeEl>): Document {
    const body = fakeEl('body');
    return {
      head: fakeEl('head'),
      body,
      createElement: () => fakeEl(),
      getElementById: (id: string) => byId[id] ?? null,
      querySelector: () => null,
    } as unknown as Document;
  }
  const deps = {
    getDayTime: () => 0.5,
    setDayTime: () => {},
    setDaySpeed: () => {},
    onOverlays: () => {},
    onReplayTour: () => {},
    onTourNext: () => {},
    onTourBack: () => {},
    onTourSkip: () => {},
    onCardClose: () => {},
  } satisfies UxDeps;

  it('puts Transit lines and Replay tour in #layers-extras and the Traffic card in #traffic-lens-slot', () => {
    const extrasHost = fakeEl('layers-extras');
    const lensHost = fakeEl('traffic-lens-slot');
    const card = fakeEl('card');
    const toolbar = fakeEl('overlay-toolbar', { '.panel-card': card });
    new UxHud(deps, fakeDoc({ 'layers-extras': extrasHost, 'traffic-lens-slot': lensHost, 'overlay-toolbar': toolbar }));
    expect(extrasHost.children.map((c) => c.id)).toEqual(['ux-ov-extras']);
    expect(extrasHost.children[0].innerHTML).toContain('Transit lines');
    expect(extrasHost.children[0].innerHTML).toContain('Replay tour');
    expect(lensHost.children.map((c) => c.id)).toEqual(['ux-traffic-diag']);
    expect(card.children).toEqual([]);
    expect(card.after).toEqual([]);
  });

  it('falls back to the overlay card when the slots are missing', () => {
    const card = fakeEl('card');
    const toolbar = fakeEl('overlay-toolbar', { '.panel-card': card });
    new UxHud(deps, fakeDoc({ 'overlay-toolbar': toolbar }));
    expect(card.children.map((c) => c.id)).toEqual(['ux-ov-extras']);
    expect(card.after.map((c) => c.id)).toEqual(['ux-traffic-diag']);
  });
  describe('tour anchor reveal', () => {
    afterEach(() => vi.unstubAllGlobals());
    const step: TourStep = { id: 's', title: 't', body: 'b', focus: { x: 0, y: 0, zoom: 1 }, anchor: '#x' };
    function hudWith(found: unknown, log: string[]): UxHud {
      const doc = fakeDoc({});
      // `showTourStep` looks the anchor up on the global document, as the real game does.
      vi.stubGlobal('document', { querySelector: (sel: string) => (sel === '#x' ? found : null) });
      return new UxHud({ ...deps, onRevealAnchor: (e: Element) => log.push(`reveal:${e === found}`) }, doc);
    }
    it('calls onRevealAnchor with the found element, then adds the highlight', () => {
      const log: string[] = [];
      const found = { classList: { add: (c: string) => log.push(`add:${c}`), remove: () => {} } };
      hudWith(found, log).showTourStep(step, 0, 2);
      expect(log).toEqual(['reveal:true', 'add:ux-tour-anchor']);
    });
    it('does not call it when the anchor is missing', () => {
      const log: string[] = [];
      hudWith(null, log).showTourStep(step, 0, 2);
      expect(log).toEqual([]);
    });
    it('opens the closed top-bar menu that holds the anchor, and closes it when the step moves on or the tour ends', () => {
      const log: string[] = [];
      const menu = {
        open: false,
        matches: (sel: string) => sel === ':popover-open' && menu.open,
        showPopover: () => {
          menu.open = true;
          log.push('show');
        },
        hidePopover: () => {
          menu.open = false;
          log.push('hide');
        },
      };
      const inMenu = { classList: { add: () => {}, remove: () => {} }, closest: (sel: string) => (sel === '.top-menu[popover]' ? menu : null) };
      const outside = { classList: { add: () => {}, remove: () => {} }, closest: () => null };
      const doc = fakeDoc({});
      vi.stubGlobal('document', { querySelector: (sel: string) => (sel === '#in' ? inMenu : sel === '#out' ? outside : null) });
      const hud = new UxHud(deps, doc);
      hud.showTourStep({ ...step, anchor: '#in' }, 0, 3);
      expect(menu.open).toBe(true);
      hud.showTourStep({ ...step, anchor: '#out' }, 1, 3);
      expect(menu.open).toBe(false);
      hud.showTourStep({ ...step, anchor: '#in' }, 2, 3);
      hud.hideTour();
      expect(log).toEqual(['show', 'hide', 'show', 'hide']);
      // A menu the player opened is left open by the tour.
      menu.open = true;
      log.length = 0;
      hud.showTourStep({ ...step, anchor: '#in' }, 0, 3);
      hud.hideTour();
      expect(log).toEqual([]);
      expect(menu.open).toBe(true);
    });
  });
});


// --------------------------------------------------------------------------------------------- building card actions
describe('ux-tooling: building card quick actions', () => {
  interface CardButton {
    action: string;
    x: number;
    y: number;
    label: string;
    html: string;
  }

  /** A UxHud on a stand-in document: enough to render the building card and press its buttons. */
  function buildingCard(onCardAction: UxDeps['onCardAction']) {
    const leaf = { style: {}, hidden: true, dataset: {}, setAttribute() {}, addEventListener() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null };
    const fakeEl = () => ({
      id: '',
      className: '',
      innerHTML: '',
      textContent: '',
      style: {},
      hidden: true,
      dataset: {},
      listeners: [] as ((e: unknown) => void)[],
      setAttribute() {},
      addEventListener(type: string, fn: (e: unknown) => void) {
        if (type === 'click') this.listeners.push(fn);
      },
      appendChild() {},
      insertAdjacentElement() {},
      contains: () => false,
      querySelector: () => leaf,
      querySelectorAll: () => [],
      closest: () => null,
      focus() {},
    });
    const doc = { createElement: fakeEl, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], head: { appendChild() {} }, body: { appendChild() {} } };
    const none = () => {};
    const ux = new UxHud(
      { getDayTime: () => 0.5, setDayTime: none, setDaySpeed: none, onOverlays: none, onReplayTour: none, onTourNext: none, onTourBack: none, onTourSkip: none, onCardClose: none, onCardAction },
      doc as unknown as Document
    );
    const el = (ux as unknown as { card: ReturnType<typeof fakeEl> }).card;
    const buttons = (): CardButton[] =>
      [...el.innerHTML.matchAll(/<button[^>]*data-ux-action="([^"]+)" data-x="(\d+)" data-y="(\d+)"[^>]*>([^<]*)<\/button>/g)].map((m) => ({ action: m[1], x: Number(m[2]), y: Number(m[3]), label: m[4], html: m[0] }));
    const press = (b: CardButton): void => {
      const target = { closest: (sel: string) => (sel === 'button[data-ux-action]' ? { dataset: { uxAction: b.action, x: String(b.x), y: String(b.y) } } : null) };
      for (const fn of el.listeners) fn({ target });
    };
    return { ux, el, buttons, press };
  }

  /** A burning, half-wrecked house of the player's. */
  function damagedHouse(): { w: WorldState; t: Tile } {
    const w = new WorldState('living_pantheon', 4242, false, { rivals: false });
    const t = w.tiles[20][20];
    resetTile(t);
    Object.assign(t, { structure: 'house', ownerCivId: w.chosenCivId, maxHp: 100, hp: 40, onFire: 3 });
    return { w, t };
  }

  /** The Inspect tab's action strip as the Inspector itself writes it for this tile. */
  function inspectorStrip(w: WorldState, t: Tile): string {
    const inspectorEl = { innerHTML: '', textContent: '', querySelector: () => null };
    const strip = { innerHTML: '' };
    const hud = Object.assign(Object.create(HudView.prototype), { inspectorEl, inspectActionsEl: strip }) as HudView;
    hud.updateInspector(t, w, false);
    return strip.innerHTML;
  }

  const actionsFor = (w: WorldState, t: Tile, upgrade?: { action: string; label: string }) =>
    cardActionsFor({ tile: t, era: w.getChosenCiv().era, playerCivId: w.chosenCivId, upgrade });

  it('a damaged building offers the same fix as the Inspector', () => {
    const { w, t } = damagedHouse();
    const stripFix = /<button[^>]*inspect-action--fix[^>]*>([^<]*)<\/button>/.exec(inspectorStrip(w, t))!;
    const stripTool = /data-smart-tool="([^"]+)"/.exec(stripFix[0])![1];
    const actions = actionsFor(w, t);
    const fix = actions.find((a) => a.kind === 'fix')!;
    expect(stripTool).toBe('civ_fire');
    expect(fix.attrs['data-smart-tool']).toBe(stripTool);
    expect(fix.label).toBe(stripFix[1]);

    const card = buildingCard(() => {});
    card.ux.showBuildingCard({ tile: t, x: 20, y: 20, actions, canRouteQuery: true });
    expect(card.buttons().map((b) => [b.action, b.label])).toEqual([
      ['fix', fix.label],
      ['demolish', 'Demolish'],
      ['route-query', '🧭 Route Query'],
    ]);
    expect(card.buttons()[1].html).toContain('title="Pick the Clear tool to remove this building"');
    expect(card.el.innerHTML).not.toContain('Follow');

    // an upgrade the Inspector is showing comes across too, in plain words
    const up = actionsFor(w, t, { action: 'upgrade-service', label: '⬆ Upgrade to Lv 2 · 40🪙' });
    expect(up.map((a) => a.kind)).toEqual(['fix', 'upgrade', 'demolish']);
    expect(up[1].label).toBe('Upgrade to Lv 2 · 40 gold');
  });

  it("a rival's building offers no upgrade or demolish", () => {
    const { w, t } = damagedHouse();
    t.ownerCivId = w.chosenCivId + 1;
    const actions = actionsFor(w, t, { action: 'upgrade-service', label: '⬆ Upgrade' });
    expect(actions).toEqual([]);
    const card = buildingCard(() => {});
    card.ux.showBuildingCard({ tile: t, x: 20, y: 20, actions, canRouteQuery: true });
    expect(card.buttons().map((b) => b.action)).toEqual(['route-query']);
  });

  it("card actions go through the Inspector's handler", async () => {
    const { w, t } = damagedHouse();
    const pressed: unknown[] = [];
    const card = buildingCard((action, x, y) => pressed.push([action, x, y]));
    card.ux.showBuildingCard({ tile: t, x: 20, y: 20, actions: actionsFor(w, t), canRouteQuery: true, routeQueryOn: true });
    for (const b of card.buttons()) card.press(b);
    expect(pressed).toEqual([['fix', 20, 20], ['demolish', 20, 20], ['route-query', 20, 20]]);
    expect(card.buttons().at(-1)!.html).toContain('aria-pressed="true"');

    // each press lands on the Inspector's own button
    const clicked: string[] = [];
    const said: string[] = [];
    const root = { querySelector: (sel: string) => ({ click: () => clicked.push(sel) }) };
    for (const a of ['fix', 'upgrade', 'demolish', 'route-query'] as const) expect(pressInspectorAction(a, root, (m) => said.push(m))).toBe(true);
    expect(clicked).toEqual([
      '#inspect-actions .inspect-action--fix',
      '#inspect-actions .inspect-action--upgrade',
      '#inspect-actions .inspect-action--demolish',
      '#tile-inspector [data-inspector-action="route-query"]',
    ]);
    expect(said).toEqual([]);
    // a button that is gone or greyed out is explained, not silently ignored
    expect(pressInspectorAction('upgrade', { querySelector: () => null }, (m) => said.push(m))).toBe(false);
    expect(pressInspectorAction('upgrade', { querySelector: () => ({ disabled: true, click: () => clicked.push('no') }) }, (m) => said.push(m))).toBe(false);
    expect(said).toHaveLength(2);
    expect(clicked).not.toContain('no');
    // the strip the Inspector writes really carries those class names
    expect(inspectorStrip(w, t)).toContain('inspect-action--fix');
    expect(inspectorStrip(w, t)).toContain('inspect-action--demolish');
    // the upgrade offered is the one the Inspector is showing
    const shown = { querySelector: () => ({ dataset: { inspectorAction: 'upgrade-service' }, textContent: '⬆ Upgrade to Lv 2' }) };
    expect(shownUpgrade(shown)).toEqual({ action: 'upgrade-service', label: '⬆ Upgrade to Lv 2' });
    expect(shownUpgrade({ querySelector: () => null })).toBeUndefined();

    const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
    const main = fsMod.readFileSync(`${decodeURIComponent(new URL('../../', import.meta.url).pathname)}src/main.ts`, 'utf8');
    // the Inspector is moved to the card's building, and redrawn, before its button is pressed
    expect(main).toMatch(/onCardAction: \(action, x, y\) => \{[\s\S]{0,300}?selectedTile = cardActionTile\(state\.tiles, selectedTile, \{ x, y \}\);\s*refreshInspector\(\);\s*pressInspectorAction\(action, document/);
  });

  it("a card action acts on the card's building, even when the Inspector has another one selected", () => {
    const { w } = damagedHouse(); // the card's building, at (20, 20)
    const other = w.tiles[40][40];
    resetTile(other);
    Object.assign(other, { structure: 'house', ownerCivId: w.chosenCivId, maxHp: 100, hp: 40, onFire: 3 });
    const card = { x: 20, y: 20 };
    const aimed = (selected: { x: number; y: number } | null): string => {
      const on = cardActionTile(w.tiles, selected, card);
      return /data-tile-x="\d+" data-tile-y="\d+"/.exec(inspectorStrip(w, w.tiles[on.y][on.x]))![0];
    };
    expect(cardActionTile(w.tiles, { x: 40, y: 40 }, card)).toEqual(card);
    expect(aimed({ x: 40, y: 40 })).toBe('data-tile-x="20" data-tile-y="20"');
    expect(cardActionTile(w.tiles, null, card)).toEqual(card);
    expect(cardActionTile(w.tiles, { x: -1, y: -1 }, card)).toEqual(card);

    // another part of the card's own building stays selected, so the Inspector still describes the part clicked
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const part = w.tiles[30 + dy][30 + dx];
      resetTile(part);
      Object.assign(part, { structure: 'opera_house', ownerCivId: w.chosenCivId, multiTileOrigin: { x: 30, y: 30 }, multiTileSize: { w: 2, h: 2 } });
    }
    expect(cardActionTile(w.tiles, { x: 31, y: 31 }, { x: 30, y: 30 })).toEqual({ x: 31, y: 31 });
    // and the building next door is not mistaken for part of it
    expect(cardActionTile(w.tiles, { x: 31, y: 31 }, card)).toEqual(card);
  });
});
