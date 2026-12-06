import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import {
  MAX_FLAMES,
  RESOLVED_FADE_SEC,
  chooseFrontage,
  crimeFade,
  emberCount,
  fireIntensity,
  flameCount,
  flameSize,
  fxHash,
  isSpraying,
  maxFlamesFor,
  nearestFootprintPoint,
  pingPong,
  planIncidentFx,
  smokeCount,
  sprayArcHeight,
  sprayPoint,
  steamCount,
  suspectPose,
  type FxIncident,
  type SuspectPose,
} from '../render3d/dynamic/incidentFxLogic.ts';
import { ARCHETYPE_ANIMATED, ARCHETYPE_IDS, ARCHETYPE_TINTABLE, POOL_CAPS } from '../render3d/dynamic/types.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { VEHICLE_LIGHTS } from '../render3d/dynamic/vehicleLights.ts';
import { incidentMinimapMark } from '../render/minimap.ts';

const inc = (over: Partial<FxIncident> = {}): FxIncident => ({
  id: 7,
  kind: 'fire',
  x: 10,
  y: 20,
  w: 1,
  h: 1,
  severity: 2,
  phase: 'active',
  progress: 0,
  ...over,
});

describe('fire strength by phase', () => {
  it('grows with severity while unattended', () => {
    const a = fireIntensity(inc({ severity: 1 }));
    const b = fireIntensity(inc({ severity: 2 }));
    const c = fireIntensity(inc({ severity: 3 }));
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
    expect(c).toBe(1);
  });

  it('shrinks monotonically as the crew makes progress, and is out when resolved', () => {
    let prev = Infinity;
    for (let p = 0; p <= 1.0001; p += 0.1) {
      const f = fireIntensity(inc({ phase: 'on_scene', progress: p, severity: 3 }));
      expect(f).toBeLessThanOrEqual(prev);
      prev = f;
    }
    expect(fireIntensity(inc({ phase: 'on_scene', progress: 1, severity: 3 }))).toBeLessThan(0.06);
    expect(flameCount(inc({ phase: 'resolved', progress: 1, resolvedSec: 1.2, severity: 3 }))).toBe(0);
    expect(fireIntensity(inc({ kind: 'crime' }))).toBe(0);
  });

  it('leaves steam that fades over the resolved window', () => {
    expect(steamCount(inc({ phase: 'active' }))).toBe(0);
    expect(steamCount(inc({ phase: 'on_scene', progress: 0.6 }))).toBeGreaterThan(0);
    const early = steamCount(inc({ phase: 'resolved', progress: 1, resolvedSec: 0.2 }));
    const late = steamCount(inc({ phase: 'resolved', progress: 1, resolvedSec: RESOLVED_FADE_SEC - 0.3 }));
    expect(early).toBeGreaterThan(late);
    expect(steamCount(inc({ phase: 'resolved', progress: 1, resolvedSec: RESOLVED_FADE_SEC }))).toBe(0);
  });

  it('smoke is densest while the fire burns and thins out after', () => {
    const burning = smokeCount(inc({ severity: 3 }));
    const out = smokeCount(inc({ severity: 3, phase: 'resolved', progress: 1, resolvedSec: 1 }));
    expect(burning).toBeGreaterThan(out);
    expect(smokeCount(inc({ phase: 'resolved', resolvedSec: 3.5 }))).toBe(0);
  });
});

describe('flame budget', () => {
  it('never exceeds the per-incident cap, and bigger lots hold more flames', () => {
    expect(maxFlamesFor(1, 1)).toBeLessThan(maxFlamesFor(2, 2));
    for (const [w, h] of [[1, 1], [2, 1], [2, 2], [3, 3], [5, 5]]) {
      expect(maxFlamesFor(w, h)).toBeLessThanOrEqual(MAX_FLAMES);
      expect(flameCount(inc({ w, h, severity: 3 }))).toBeLessThanOrEqual(MAX_FLAMES);
      expect(emberCount(inc({ w, h, severity: 3 }))).toBeLessThanOrEqual(10);
    }
  });

  it('scales flame count and size with severity and footprint', () => {
    expect(flameCount(inc({ severity: 1 }))).toBeLessThanOrEqual(flameCount(inc({ severity: 3 })));
    expect(flameSize(inc({ severity: 3 }))).toBeGreaterThan(flameSize(inc({ severity: 1 })));
    expect(flameSize(inc({ w: 3, h: 3 }))).toBeGreaterThan(flameSize(inc({ w: 1, h: 1 })));
  });

  it('24 incidents of the largest size stay inside the particle capacity', () => {
    // flames draw 2 instances each (outer + core), plus ~2 glow quads, embers (additive batch)
    const perIncident = MAX_FLAMES * 2 + 2 + 10;
    expect(perIncident * 24).toBeLessThanOrEqual(1300);
  });

  it('hash is deterministic and in [0,1)', () => {
    expect(fxHash(3, 4, 5)).toBe(fxHash(3, 4, 5));
    for (let i = 0; i < 50; i++) {
      const h = fxHash(i, i * 3, 2);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
  });
});

describe('incident to fx mapping', () => {
  it('fire: flames while active, spray + steam on scene, steam only once resolved', () => {
    const active = planIncidentFx(inc({ severity: 3 }));
    expect(active.flames).toBeGreaterThan(0);
    expect(active.spray).toBe(false);
    expect(active.suspect).toBe('none');
    const work = planIncidentFx(inc({ phase: 'on_scene', progress: 0.5, severity: 3 }));
    expect(work.spray).toBe(true);
    expect(work.steam).toBeGreaterThan(0);
    expect(work.flames).toBeLessThan(active.flames);
    const done = planIncidentFx(inc({ phase: 'resolved', progress: 1, resolvedSec: 1.5, severity: 3 }));
    expect(done.flames).toBe(0);
    expect(done.spray).toBe(false);
    expect(done.steam).toBeGreaterThan(0);
  });

  it('crime: beacon + tape + running suspect, then held, then taken away', () => {
    const a = planIncidentFx(inc({ kind: 'crime' }));
    expect(a).toMatchObject({ beacon: true, tape: true, suspect: 'running', flames: 0, spray: false });
    expect(planIncidentFx(inc({ kind: 'crime', phase: 'on_scene', progress: 0.3 })).suspect).toBe('held');
    const r = planIncidentFx(inc({ kind: 'crime', phase: 'resolved', progress: 1, resolvedSec: 1 }));
    expect(r).toMatchObject({ beacon: false, suspect: 'taken' });
    expect(crimeFade(inc({ kind: 'crime', phase: 'resolved', resolvedSec: RESOLVED_FADE_SEC }))).toBe(0);
    expect(crimeFade(inc({ kind: 'crime' }))).toBe(1);
  });

  it('only a fire on scene sprays', () => {
    expect(isSpraying(inc({ phase: 'on_scene', progress: 0.2 }))).toBe(true);
    expect(isSpraying(inc({ phase: 'active' }))).toBe(false);
    expect(isSpraying(inc({ kind: 'crime', phase: 'on_scene' }))).toBe(false);
  });
});

describe('water jet', () => {
  it('arcs from the truck to the target and peaks in the middle', () => {
    const from = { x: 0, y: 0.1, z: 0 };
    const to = { x: 2, y: 0.4, z: 0 };
    const out = { x: 0, y: 0, z: 0 };
    const arc = sprayArcHeight(2);
    sprayPoint(from, to, 0, arc, out);
    expect(out).toEqual(from);
    sprayPoint(from, to, 1, arc, out);
    expect(out.x).toBeCloseTo(2);
    expect(out.y).toBeCloseTo(0.4);
    sprayPoint(from, to, 0.5, arc, out);
    expect(out.y).toBeCloseTo(0.25 + arc);
    expect(arc).toBeGreaterThan(sprayArcHeight(0.5));
  });

  it('aims at the footprint edge nearest the truck, slightly inside', () => {
    const p = nearestFootprintPoint({ x: 10, y: 10, w: 2, h: 2 }, 9, 11);
    expect(p.x).toBeGreaterThan(10);
    expect(p.x).toBeLessThan(10.5);
    expect(p.z).toBeCloseTo(11, 1);
  });
});

describe('crime suspect', () => {
  const crime = (over: Partial<FxIncident> = {}) => inc({ kind: 'crime', w: 2, h: 1, ...over });
  const fr = chooseFrontage(undefined, crime());
  const pose = (i: FxIncident, t: number, r: { x: number; z: number } | null): SuspectPose =>
    suspectPose(i, fr, t, r, { x: 0, z: 0, hx: 0, hz: 1, swing: 0, scale: 1 });

  it('prefers the street side and otherwise the south face', () => {
    expect(fr.nz).toBe(1);
    const tiles = [] as any[][];
    for (let y = 0; y < 30; y++) {
      tiles.push([]);
      for (let x = 0; x < 30; x++) tiles[y].push({ structure: x === 9 && y === 20 ? 'road' : 'none' });
    }
    const west = chooseFrontage(tiles, { x: 10, y: 20, w: 2, h: 1 });
    expect(west.nx).toBe(-1);
  });

  it('runs back and forth along the frontage while active', () => {
    const xs: number[] = [];
    for (let t = 0; t < 6; t += 0.1) {
      const p = pose(crime(), t, null);
      expect(p.x).toBeGreaterThanOrEqual(Math.min(fr.x0, fr.x1) - 1e-6);
      expect(p.x).toBeLessThanOrEqual(Math.max(fr.x0, fr.x1) + 1e-6);
      expect(p.z).toBeCloseTo(fr.z0);
      expect(p.scale).toBe(1);
      xs.push(p.x);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.5);
    expect(Math.abs(pose(crime(), 1, null).swing)).toBeLessThanOrEqual(1);
  });

  it('stands still on scene, then is walked to the car and vanishes when resolved', () => {
    const car = { x: 10, z: 22 };
    const a = pose(crime({ phase: 'on_scene' }), 1, car);
    const b = pose(crime({ phase: 'on_scene' }), 4, car);
    expect(b.x).toBeCloseTo(a.x);
    expect(a.swing).toBe(0);
    const start = pose(crime({ phase: 'resolved', resolvedSec: 0 }), 5, car);
    const mid = pose(crime({ phase: 'resolved', resolvedSec: 0.6 }), 5, car);
    expect(Math.hypot(mid.x - car.x, mid.z - car.z)).toBeLessThan(Math.hypot(start.x - car.x, start.z - car.z));
    expect(pose(crime({ phase: 'resolved', resolvedSec: 3 }), 5, car).scale).toBe(0);
    expect(pose(crime({ phase: 'resolved', resolvedSec: 1.5 }), 5, null).scale).toBe(0);
  });

  it('pingPong is a triangle wave', () => {
    expect(pingPong(0)).toBe(0);
    expect(pingPong(0.5)).toBe(1);
    expect(pingPong(1)).toBe(0);
    expect(pingPong(0.25)).toBeCloseTo(0.5);
  });
});

describe('police car wiring', () => {
  const geos = createArchetypeGeometries();

  it('every archetype has a model, a pool cap and tint/animation flags', () => {
    for (const id of ARCHETYPE_IDS) {
      expect(geos[id], id).toBeDefined();
      expect(geos[id].getAttribute('position').count, id).toBeGreaterThan(0);
      expect(POOL_CAPS[id], id).toBeGreaterThan(0);
      expect(typeof ARCHETYPE_TINTABLE[id], id).toBe('boolean');
      expect(typeof ARCHETYPE_ANIMATED[id], id).toBe('boolean');
    }
    for (const id of Object.keys(geos)) expect(ARCHETYPE_IDS as readonly string[]).toContain(id);
  });

  it('police_car is a real, lit, untinted cruiser with both strobe colours', () => {
    expect(ARCHETYPE_IDS).toContain('police_car');
    expect(VEHICLE_LIGHTS.police_car).toBeDefined();
    expect(ARCHETYPE_TINTABLE.police_car).toBe(false);
    const count = (id: 'police_car' | 'police_car_code3'): [number, number] => {
      const emis = geos[id].getAttribute('aEmis') as THREE_Attr;
      let normal = 0;
      let anti = 0;
      for (let i = 0; i < emis.count; i++) {
        const e = emis.getX(i);
        if (e > 2.85 && e <= 3.7) normal++;
        else if (e > 3.7 && e <= 4.5) anti++;
      }
      return [normal, anti];
    };
    // Responding (code 3): both strobe colours. On patrol the light bar is dark.
    const [n3, a3] = count('police_car_code3');
    expect(n3).toBeGreaterThan(0);
    expect(a3).toBeGreaterThan(0);
    expect(count('police_car')).toEqual([0, 0]);
    expect(ARCHETYPE_IDS).toContain('police_car_code3');
    const g = geos.police_car;
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new Vector3());
    expect(size.z).toBeGreaterThan(size.x);
  });
});

type THREE_Attr = { count: number; getX(i: number): number };

describe('minimap marks', () => {
  it('fires are orange, crimes alternate red / blue, resolved incidents vanish', () => {
    const f = incidentMinimapMark({ kind: 'fire', phase: 'active', severity: 2 }, 100);
    expect(f?.color).toBe('#f97316');
    const colours = new Set<string>();
    for (let t = 0; t < 500; t += 10) colours.add(incidentMinimapMark({ kind: 'crime', phase: 'active', severity: 1 }, t)!.color);
    expect(colours).toEqual(new Set(['#ef4444', '#3b82f6']));
    expect(incidentMinimapMark({ kind: 'fire', phase: 'resolved', severity: 3 }, 0)).toBeNull();
    const big = incidentMinimapMark({ kind: 'fire', phase: 'active', severity: 3 }, 0)!;
    const small = incidentMinimapMark({ kind: 'fire', phase: 'active', severity: 1 }, 0)!;
    expect(big.radius).toBeGreaterThan(small.radius);
  });
});
