/**
 * Follow-cam (U7): "Next" and "Prev" stay among the player's own vehicles and citizens unless "All cities" is on, the
 * filter chips narrow what they visit, and Street zoom and Photo work without letting go of the target. A rival's
 * vehicle can always be followed by clicking it.
 */
import { describe, expect, it } from 'vitest';
import {
  FOLLOW_FILTERS,
  FollowCamController,
  STREET_ZOOM,
  type FollowFilter,
  emptyRosterMessage,
  followRoster,
} from '../render/followCam.ts';
import { MAX_ZOOM, setCloseZoomAllowed } from '../render/isoMath.ts';
import type { CameraState, UnitAgent, WorldContext } from '../types.ts';

const { readFileSync } = (await import('node:fs' as string)) as { readFileSync(path: URL, encoding: string): string };

const unit = (id: number, civId: number | null, role: UnitAgent['role'], over: Partial<UnitAgent> = {}): UnitAgent =>
  ({ id, civId, role, hp: 10, x: id, y: id, ...over }) as UnitAgent;

/** Civ 1 is the player. Rival and ownerless units sort ahead of and between the player's in role order. */
const city = (units: UnitAgent[]): WorldContext =>
  ({ chosenCivId: 1, units, transitLines: [] }) as unknown as WorldContext;

const mixed = (): WorldContext =>
  city([
    unit(1, 2, 'train'),
    unit(2, 1, 'bus'),
    unit(3, 2, 'bus'),
    unit(4, 1, 'freight_truck'),
    unit(5, null, 'trader'),
    unit(6, 1, 'villager'),
    unit(7, 1, 'villager', { hp: 0 }),
    unit(8, 2, 'villager'),
  ]);

const followed = (fc: FollowCamController): number | undefined =>
  fc.target?.kind === 'unit' ? fc.target.unitId : undefined;

describe('follow-cam Next', () => {
  it('Next stays in your city', () => {
    const state = mixed();
    const fc = new FollowCamController();
    fc.pickTarget(state);
    const visited = new Set<number>([followed(fc)!]);
    for (let i = 0; i < 12; i++) {
      expect(fc.cycleTarget(state, 1)).not.toBeNull();
      visited.add(followed(fc)!);
    }
    expect([...visited].sort()).toEqual([2, 4, 6]);
  });

  it('a clicked rival vehicle is still followed, and Next goes back to your own city', () => {
    const state = mixed();
    const fc = new FollowCamController();
    fc.followUnit(3); // what clicking it with Inspect does
    expect(fc.resolveTargetUnit(state)?.civId).toBe(2);
    expect(fc.getWorldCoord(state)).toEqual({ x: 3, y: 3 });

    fc.cycleTarget(state, 1);
    expect(followed(fc)).toBe(2);
  });

  it('with nothing of yours on the move, Next leaves the camera where it is', () => {
    const state = city([unit(1, 2, 'train'), unit(3, 2, 'bus'), unit(5, null, 'trader')]);
    const fc = new FollowCamController();
    fc.followUnit(3);
    expect(fc.cycleTarget(state, 1)).toBeNull();
    expect(followed(fc)).toBe(3);

    fc.followProcedural({ kind: 'car', x: 4, y: 0, z: 4 });
    expect(fc.cycleTarget(state, 1)).toBeNull();
    expect(fc.procedural?.kind).toBe('car');
    expect(fc.isActive).toBe(true);
  });

  it('Next from a clicked car or pedestrian picks one of your units', () => {
    const state = mixed();
    const fc = new FollowCamController();
    fc.followProcedural({ kind: 'car', x: 4, y: 0, z: 4 });
    fc.cycleTarget(state, 1);
    expect(fc.procedural).toBeNull();
    expect(followed(fc)).toBe(2);
  });
});

describe('follow-cam Prev, filters and All cities', () => {
  const fleet = (): WorldContext =>
    city([
      unit(10, 1, 'villager'),
      unit(11, 1, 'train'),
      unit(12, 1, 'freight_truck'),
      unit(13, 1, 'bus'),
      unit(14, 1, 'fire_engine'),
      unit(15, 2, 'tram'),
      unit(16, 2, 'police_car'),
      unit(17, 1, 'bus'),
      unit(18, null, 'trader'),
      unit(19, 1, 'water_taxi'),
      unit(20, 1, 'soldier'),
    ]);

  it('Prev undoes Next', () => {
    const state = fleet();
    const fc = new FollowCamController();
    fc.pickTarget(state);
    const seen: number[] = [];
    for (let i = 0; i < 11; i++) {
      seen.push(followed(fc)!);
      fc.cycleTarget(state, 1);
    }
    for (let i = seen.length - 1; i >= 0; i--) {
      fc.cycleTarget(state, -1);
      expect(followed(fc)).toBe(seen[i]);
    }
  });

  it('Prev from a clicked car starts at the end of the list, Next at the start', () => {
    const state = fleet();
    const roster = followRoster(state, 'all', 1);
    const fc = new FollowCamController();
    fc.followProcedural({ kind: 'car', x: 4, y: 0, z: 4 });
    fc.cycleTarget(state, -1);
    expect(followed(fc)).toBe(roster[roster.length - 1]);
    fc.followProcedural({ kind: 'car', x: 4, y: 0, z: 4 });
    fc.cycleTarget(state, 1);
    expect(followed(fc)).toBe(roster[0]);
  });

  it('the transit filter returns only transit roles', () => {
    const state = fleet();
    expect(followRoster(state, 'transit', 1)).toEqual([11, 13, 17, 19]);
    expect(followRoster(state, 'transit', null)).toEqual([11, 15, 13, 17, 19]);
    expect(followRoster(state, 'freight', 1)).toEqual([12]);
    expect(followRoster(state, 'emergency', 1)).toEqual([14]);
    expect(followRoster(state, 'people', 1)).toEqual([10]);
    expect(followRoster(state, 'all', 1)).toHaveLength(8);

    const fc = new FollowCamController();
    fc.pickTarget(state);
    for (let i = 0; i < 9; i++) {
      fc.cycleTarget(state, 1, { filter: 'transit' });
      expect([11, 13, 17, 19]).toContain(followed(fc));
    }
  });

  it('a filter chip moves to the first match, but stays put when the target already matches', () => {
    const state = fleet();
    const fc = new FollowCamController();
    fc.followUnit(17);
    expect(fc.selectFilter(state, 'transit')).toBe('kept');
    expect(followed(fc)).toBe(17);
    expect(fc.selectFilter(state, 'emergency')).toBe('moved');
    expect(followed(fc)).toBe(14);
    expect(fc.filter).toBe('emergency');
    // Back to everything never pulls the camera away
    expect(fc.selectFilter(state, 'all')).toBe('kept');
    expect(followed(fc)).toBe(14);
  });

  it('an empty filter keeps the current target and says so', () => {
    const state = city([unit(2, 1, 'bus'), unit(3, 2, 'fire_engine')]);
    const fc = new FollowCamController();
    fc.followUnit(2);
    expect(fc.cycleTarget(state, 1, { filter: 'emergency' })).toBeNull();
    expect(followed(fc)).toBe(2);
    expect(fc.selectFilter(state, 'emergency')).toBe('empty');
    expect(followed(fc)).toBe(2);
    expect(fc.filter).toBe('all');

    const seen = new Set<string>();
    for (const f of FOLLOW_FILTERS) {
      for (const all of [false, true]) {
        const msg = emptyRosterMessage(f, all);
        expect(msg.length).toBeGreaterThan(20);
        expect(msg).toMatch(/right now\.$/);
        seen.add(msg);
      }
    }
    expect(seen.size).toBe(FOLLOW_FILTERS.length * 2);
    expect(emptyRosterMessage('emergency', false)).toMatch(/fire engines/);
  });

  it('All cities lets Next visit other cities, and switching it off comes home', () => {
    const state = fleet();
    const fc = new FollowCamController();
    fc.pickTarget(state);
    fc.allCities = true;
    const visited = new Set<number>();
    for (let i = 0; i < 11; i++) {
      fc.cycleTarget(state, 1);
      visited.add(followed(fc)!);
    }
    expect(visited.size).toBe(11);

    fc.followUnit(15);
    fc.allCities = false;
    for (let i = 0; i < 10; i++) {
      fc.cycleTarget(state, 1);
      expect(state.units.find((u) => u.id === followed(fc))!.civId).toBe(1);
    }
  });

  it('when a vehicle finishes its trip the camera moves to the nearest one the filter allows', () => {
    const state = city([
      unit(1, 1, 'train', { x: 200, y: 200 }),
      unit(2, 1, 'fire_engine', { x: 20, y: 20 }),
      unit(3, 1, 'police_car', { x: 90, y: 90 }),
      unit(4, 1, 'medic_cart', { x: 26, y: 20 }),
      unit(5, 2, 'fire_engine', { x: 21, y: 20 }),
    ]);
    const fc = new FollowCamController();
    fc.followUnit(2);
    fc.selectFilter(state, 'emergency');
    const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
    fc.updateCamera(cam, state, 1 / 60);
    state.units[1].hp = 0;
    fc.updateCamera(cam, state, 1 / 60);
    expect(followed(fc)).toBe(4);
  });

  it('letting go clears the filter, so the next follow starts with everything', () => {
    const state = fleet();
    const fc = new FollowCamController();
    fc.selectFilter(state, 'freight');
    fc.stop();
    expect(fc.filter).toBe('all');
  });
});

describe('follow-cam Street zoom', () => {
  const run = (fc: FollowCamController, cam: CameraState, state: WorldContext, frames: number): void => {
    for (let i = 0; i < frames; i++) fc.updateCamera(cam, state, 1 / 60);
  };

  it('eases down to the street and back to the zoom you had', () => {
    setCloseZoomAllowed(true);
    try {
      const state = city([unit(2, 1, 'bus')]);
      const fc = new FollowCamController();
      fc.followUnit(2);
      const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: 0 };
      expect(fc.toggleStreetZoom(cam)).toBe(true);
      expect(fc.streetZoom).toBe(true);
      let last = cam.zoom;
      for (let i = 0; i < 120; i++) {
        run(fc, cam, state, 1);
        expect(cam.zoom).toBeGreaterThanOrEqual(last);
        expect(cam.zoom / last).toBeLessThan(1.2); // a glide, not a cut
        last = cam.zoom;
      }
      expect(cam.zoom).toBeCloseTo(STREET_ZOOM, 6);
      expect(followed(fc)).toBe(2);
      expect(fc.toggleStreetZoom(cam)).toBe(false);
      run(fc, cam, state, 120);
      expect(cam.zoom).toBeCloseTo(1.2, 6);
    } finally {
      setCloseZoomAllowed(false);
    }
  });

  it('never goes closer than the view allows', () => {
    const state = city([unit(2, 1, 'bus')]);
    const fc = new FollowCamController();
    fc.followUnit(2);
    const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: 0 };
    fc.toggleStreetZoom(cam);
    run(fc, cam, state, 200);
    expect(cam.zoom).toBeCloseTo(MAX_ZOOM, 6);
  });

  it('zooming by hand takes over at once', () => {
    setCloseZoomAllowed(true);
    try {
      const state = city([unit(2, 1, 'bus')]);
      const fc = new FollowCamController();
      fc.followUnit(2);
      const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: 0 };
      fc.toggleStreetZoom(cam);
      run(fc, cam, state, 5);
      cam.zoom = 2; // the wheel
      run(fc, cam, state, 60);
      expect(cam.zoom).toBe(2);
      expect(fc.streetZoom).toBe(false);
    } finally {
      setCloseZoomAllowed(false);
    }
  });

  it('off and straight on again still comes back to the zoom you had, not one from half-way', () => {
    setCloseZoomAllowed(true);
    try {
      const state = city([unit(2, 1, 'bus')]);
      const fc = new FollowCamController();
      fc.followUnit(2);
      const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: 0 };
      fc.toggleStreetZoom(cam);
      run(fc, cam, state, 200);
      fc.toggleStreetZoom(cam); // off
      run(fc, cam, state, 20); // still on the way out
      expect(cam.zoom).toBeGreaterThan(1.3);
      expect(cam.zoom).toBeLessThan(STREET_ZOOM * 0.8);
      fc.toggleStreetZoom(cam); // on
      run(fc, cam, state, 5);
      fc.toggleStreetZoom(cam); // and off
      run(fc, cam, state, 200);
      expect(cam.zoom).toBeCloseTo(1.2, 6);

      // Zooming by hand during the glide out is still the zoom to come back to
      fc.toggleStreetZoom(cam);
      run(fc, cam, state, 200);
      fc.toggleStreetZoom(cam);
      run(fc, cam, state, 20);
      cam.zoom = 2; // the wheel, and the switch before the next frame
      fc.toggleStreetZoom(cam);
      run(fc, cam, state, 200);
      fc.toggleStreetZoom(cam);
      run(fc, cam, state, 200);
      expect(cam.zoom).toBeCloseTo(2, 6);
    } finally {
      setCloseZoomAllowed(false);
    }
  });

  it('works on a clicked car, and instantly when motion is reduced', () => {
    setCloseZoomAllowed(true);
    try {
      const fc = new FollowCamController();
      fc.setProceduralTracker(() => ({ x: 4, y: 0, z: 4 }));
      fc.followProcedural({ kind: 'car', x: 4, y: 0, z: 4 });
      const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: 0 };
      fc.toggleStreetZoom(cam, true);
      expect(cam.zoom).toBe(STREET_ZOOM);
      fc.toggleStreetZoom(cam);
      run(fc, cam, city([]), 120);
      expect(cam.zoom).toBeCloseTo(1.2, 6);
    } finally {
      setCloseZoomAllowed(false);
    }
  });
});

describe('follow card controls', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const mainSrc =
    readFileSync(new URL('../main.ts', import.meta.url), 'utf8') +
    '\n' +
    readFileSync(new URL('../app/cameraAndInspect.ts', import.meta.url), 'utf8');
  const card = html.slice(html.indexOf('id="follow-cam-card"'), html.indexOf('</dialog>', html.indexOf('id="follow-cam-card"')));

  it('has Prev, Next, every filter, All cities, Street zoom and Photo', () => {
    for (const id of ['btn-follow-prev', 'btn-follow-next', 'btn-follow-exit', 'btn-follow-cities', 'btn-follow-zoom', 'btn-follow-photo']) {
      expect(card, id).toContain(`id="${id}"`);
      expect(mainSrc, id).toContain(`getElementById('${id}')`);
    }
    const chips = [...card.matchAll(/data-follow-filter="(\w+)"/g)].map((m) => m[1] as FollowFilter);
    expect(chips).toEqual([...FOLLOW_FILTERS]);
  });

  it('Photo keeps following, and says how to get back', () => {
    const at = mainSrc.indexOf("getElementById('btn-follow-photo')");
    const handler = mainSrc.slice(at, mainSrc.indexOf('\n});', at));
    expect(handler).toContain('photoModeCtrl.toggle(true)');
    expect(handler).not.toContain('followCam.stop()');
    expect(handler).toMatch(/showToast\([^)]*Esc/);
    // The hint also stays on the photo bar, since the notice fades
    expect(mainSrc).toMatch(/Back to Follow-Cam \(Esc\)/);
  });
});
