/**
 * City event visuals (render3d/dynamic/eventFx.ts + eventFxLogic.ts): the venue glow by phase, the crowd that streams
 * along the roads, the parade train and its bunting, fireworks, searchlights, and the renderer's per-frame output.
 * The pure logic is checked without a world; the renderer is driven with a small real world and a fake emitter.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { EventFx } from '../render3d/dynamic/eventFx.ts';
import {
  BUNTING_SPACING,
  CONFETTI_PER_FLOAT,
  DONE_FADE_SEC,
  EVENT_STYLE,
  FIREWORK_PERIOD,
  FIREWORK_RISE_SEC,
  FIREWORK_SLOTS,
  FIREWORK_SPARKS,
  FIREWORK_SPARK_LIFE,
  MAX_BUNTING,
  MAX_CROWD_PER_EVENT,
  MAX_EVENT_FX,
  PARADE_ITEMS,
  advanceProgress,
  announceRing,
  approachPolyline,
  buntingLayout,
  burstFor,
  confettiPiece,
  crowdProfile,
  crowdSlotWalker,
  crowdWalker,
  easeCrowdCount,
  newCrowdState,
  newFireworkShow,
  paradeProgressAfterLive,
  showLevelAt,
  updateFireworkShow,
  entrancePoint,
  eventFade,
  fallbackPolylines,
  findApproachPaths,
  fireworkLevel,
  makePolyline,
  newProgressTrack,
  paradeHead,
  paradeItem,
  paradeKind,
  paradeProgress,
  pickVisibleEvents,
  polylineAt,
  routePolyline,
  searchlightBeam,
  searchlightCount,
  slotWeight,
  sparkAt,
  venueGlow,
  type Beam,
  type Burst,
  type ConfettiPiece,
  type FxEvent,
  type ParadeItem,
  type PolyPose,
  type Spark,
  type Walker,
} from '../render3d/dynamic/eventFxLogic.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';
import type { CityEvent, CityEventKind, CityEventPhase, Coord } from '../types.ts';

const ev = (over: Partial<FxEvent> = {}): FxEvent => ({
  id: 5,
  kind: 'football_game',
  x: 100,
  y: 100,
  w: 2,
  h: 2,
  phase: 'live',
  phaseProgress: 0.5,
  fill: 0.8,
  attendance: 18000,
  ...over,
});

const PHASES: CityEventPhase[] = ['announced', 'arriving', 'live', 'egress', 'done'];
const KINDS = Object.keys(EVENT_STYLE) as CityEventKind[];

describe('venue glow and the announcement ring', () => {
  it('warms up when announced, is full while live, eases off at egress and fades once done', () => {
    const a = venueGlow(ev({ phase: 'announced', phaseProgress: 0 }));
    const arr = venueGlow(ev({ phase: 'arriving', phaseProgress: 0.5 }));
    const live = venueGlow(ev({ phase: 'live' }));
    const out0 = venueGlow(ev({ phase: 'egress', phaseProgress: 0 }));
    const out1 = venueGlow(ev({ phase: 'egress', phaseProgress: 1 }));
    expect(a).toBeLessThan(arr);
    expect(arr).toBeLessThan(live);
    expect(live).toBe(1);
    expect(out0).toBe(1);
    expect(out1).toBeLessThan(out0);
    expect(venueGlow(ev({ phase: 'done', doneSec: 0 }))).toBeGreaterThan(venueGlow(ev({ phase: 'done', doneSec: DONE_FADE_SEC - 0.5 })));
    expect(venueGlow(ev({ phase: 'done', doneSec: DONE_FADE_SEC }))).toBe(0);
  });

  it('a parade has no venue to light', () => {
    for (const p of PHASES) expect(venueGlow(ev({ kind: 'parade', phase: p }))).toBe(0);
  });

  it('the rooftop ring pulses while announced, fades while the crowd arrives, and is gone once live', () => {
    for (let t = 0; t < 5; t += 0.37) expect(announceRing(ev({ phase: 'announced' }), t)).toBeGreaterThan(0);
    expect(announceRing(ev({ phase: 'arriving', phaseProgress: 0 }), 1)).toBeGreaterThan(announceRing(ev({ phase: 'arriving', phaseProgress: 0.9 }), 1));
    expect(announceRing(ev({ phase: 'live' }), 1)).toBe(0);
    expect(announceRing(ev({ phase: 'egress' }), 1)).toBe(0);
  });

  it('every kind has its own glow colour and every event fades by doneSec', () => {
    const seen = new Set(KINDS.map((k) => JSON.stringify(EVENT_STYLE[k].glow)));
    expect(seen.size).toBe(KINDS.length);
    expect(eventFade(ev({ phase: 'live' }))).toBe(1);
    expect(eventFade(ev({ phase: 'done', doneSec: DONE_FADE_SEC / 2 }))).toBeCloseTo(0.5, 5);
  });
});

describe('the crowd', () => {
  it('streams in while arriving, out while leaving, and is only a trickle while live', () => {
    const arr = crowdProfile(ev({ phase: 'arriving', phaseProgress: 0.6 }));
    const out = crowdProfile(ev({ phase: 'egress', phaseProgress: 0.1 }));
    const live = crowdProfile(ev({ phase: 'live', phaseProgress: 0.1 }));
    expect(arr.dir).toBe(1);
    expect(out.dir).toBe(-1);
    expect(arr.count).toBeGreaterThan(20);
    expect(out.count).toBeGreaterThan(20);
    expect(live.count).toBeLessThan(arr.count * 0.2);
    expect(crowdProfile(ev({ phase: 'announced' })).count).toBe(0);
    expect(crowdProfile(ev({ phase: 'done' })).count).toBe(0);
  });

  it('is bigger for a fuller, bigger event, and never over the per-event cap', () => {
    const small = crowdProfile(ev({ phase: 'arriving', phaseProgress: 1, attendance: 800, fill: 0.2 })).count;
    const big = crowdProfile(ev({ phase: 'arriving', phaseProgress: 1, attendance: 24000, fill: 1 })).count;
    expect(big).toBeGreaterThan(small);
    for (const k of KINDS) {
      for (const p of PHASES) {
        const c = crowdProfile(ev({ kind: k, phase: p, phaseProgress: 1, attendance: 1e6, fill: 1 })).count;
        expect(c).toBeLessThanOrEqual(MAX_CROWD_PER_EVENT);
      }
    }
  });

  it('a parade draws no crowd to a venue, a museum exhibition only a small one', () => {
    expect(crowdProfile(ev({ kind: 'parade', phase: 'arriving' })).count).toBe(0);
    const ex = crowdProfile(ev({ kind: 'exhibition', phase: 'arriving', phaseProgress: 1 })).count;
    const fb = crowdProfile(ev({ kind: 'football_game', phase: 'arriving', phaseProgress: 1 })).count;
    expect(ex).toBeGreaterThan(0);
    expect(ex).toBeLessThan(fb);
  });

  it('the last walker fades in instead of popping', () => {
    expect(slotWeight(3.4, 0)).toBe(1);
    expect(slotWeight(3.4, 3)).toBeCloseTo(0.4, 5);
    expect(slotWeight(3.4, 4)).toBe(0);
  });
});

describe('road paths to the venue', () => {
  // A plus-shaped road network: a 2x2 venue at (50,50), a street along the west and the south side and arms outward
  const roads = new Set<string>();
  const put = (x: number, y: number): void => void roads.add(`${x},${y}`);
  const isRoad = (x: number, y: number): boolean => roads.has(`${x},${y}`);
  for (let x = 40; x <= 60; x++) put(x, 52); // south street, touches the venue at (50..51, 52)
  for (let y = 40; y <= 52; y++) put(49, y); // west street, touches the venue at (49, 50..51)

  it('finds roads that lead to the doors, far end first, in different directions', () => {
    const paths = findApproachPaths(isRoad, 50, 50, 2, 2, 5, 14);
    expect(paths.length).toBeGreaterThanOrEqual(2);
    for (const p of paths) {
      expect(p.length).toBeGreaterThan(3);
      const last = p[p.length - 1];
      // ends on a road tile that touches the footprint
      expect(isRoad(last.x, last.y)).toBe(true);
      const touches = last.x >= 49 && last.x <= 52 && last.y >= 49 && last.y <= 52;
      expect(touches).toBe(true);
      // every step is one tile along a road
      for (let i = 1; i < p.length; i++) {
        expect(Math.abs(p[i].x - p[i - 1].x) + Math.abs(p[i].y - p[i - 1].y)).toBe(1);
        expect(isRoad(p[i].x, p[i].y)).toBe(true);
      }
    }
    // the picked far ends are not all in one place
    const ends = new Set(paths.map((p) => `${p[0].x},${p[0].y}`));
    expect(ends.size).toBe(paths.length);
  });

  it('is deterministic and respects the search depth', () => {
    const a = findApproachPaths(isRoad, 50, 50, 2, 2, 5, 6);
    const b = findApproachPaths(isRoad, 50, 50, 2, 2, 5, 6);
    expect(a).toEqual(b);
    for (const p of a) expect(p.length).toBeLessThanOrEqual(8);
  });

  it('returns nothing without a road next to the venue, and the fallback still gives the crowd somewhere to come from', () => {
    expect(findApproachPaths(() => false, 50, 50, 2, 2)).toEqual([]);
    expect(findApproachPaths((x, y) => x === 70 && y === 70, 50, 50, 2, 2)).toEqual([]);
    const fb = fallbackPolylines(50, 50, 2, 2);
    expect(fb.length).toBe(4);
    for (const f of fb) expect(f.length).toBeGreaterThan(1);
  });

  it('ends the polyline at the venue edge, not inside it', () => {
    const p = entrancePoint(50, 50, 2, 2, 49, 50);
    expect(p.x).toBeGreaterThanOrEqual(50);
    expect(p.x).toBeLessThanOrEqual(52);
    expect(p.z).toBeGreaterThanOrEqual(50);
    expect(p.z).toBeLessThanOrEqual(52);
    const poly = approachPolyline([{ x: 49, y: 45 }, { x: 49, y: 46 }, { x: 49, y: 47 }], 50, 50, 2, 2);
    expect(poly.n).toBe(4);
    expect(poly.length).toBeGreaterThan(2);
  });

  it('walkers move toward the doors when arriving and away when leaving, and shrink at the ends', () => {
    const poly = makePolyline([
      { x: 10, z: 0 },
      { x: 10, z: 8 },
    ]);
    const w: Walker = { x: 0, z: 0, hx: 0, hz: 0, swing: 0, scale: 1 };
    const zAt = (t: number, dir: 1 | -1): number => crowdWalker(3, 0, 1, t, dir, poly, w).z;
    const dz = (dir: 1 | -1): number => {
      const a = zAt(0.5, dir);
      const b = zAt(0.6, dir);
      return b - a;
    };
    expect(dz(1)).toBeGreaterThan(0);
    expect(dz(-1)).toBeLessThan(0);
    crowdWalker(3, 0, 1, 1, 1, poly, w);
    expect(w.hz).toBeGreaterThan(0.99);
    crowdWalker(3, 0, 1, 1, -1, poly, w);
    expect(w.hz).toBeLessThan(-0.99);
    // a walker never leaves the path's bounds by more than the sidewalk offset, and always has a finite pose
    for (let t = 0; t < 60; t += 0.7) {
      crowdWalker(3, 2, 1, t, 1, poly, w);
      expect(Number.isFinite(w.x + w.z + w.scale)).toBe(true);
      expect(w.z).toBeGreaterThanOrEqual(-0.01);
      expect(w.z).toBeLessThanOrEqual(8.01);
      expect(Math.abs(w.x - 10)).toBeLessThan(0.4);
      expect(w.scale).toBeGreaterThanOrEqual(0);
    }
    // somewhere in the cycle a walker is at full size, and at the very start it is not
    let max = 0;
    let min = 1;
    for (let t = 0; t < 40; t += 0.1) {
      crowdWalker(3, 1, 1, t, 1, poly, w);
      max = Math.max(max, w.scale);
      min = Math.min(min, w.scale);
    }
    expect(max).toBeGreaterThan(0.9);
    expect(min).toBeLessThan(0.1);
  });

  it('polyline lookup interpolates and clamps', () => {
    const poly = makePolyline([
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 3 },
    ]);
    expect(poly.length).toBe(7);
    const o: PolyPose = { x: 0, z: 0, hx: 0, hz: 0 };
    polylineAt(poly, 2, o);
    expect([o.x, o.z, o.hx, o.hz]).toEqual([2, 0, 1, 0]);
    polylineAt(poly, 5.5, o);
    expect(o.x).toBe(4);
    expect(o.z).toBeCloseTo(1.5, 5);
    expect(o.hz).toBe(1);
    polylineAt(poly, -3, o);
    expect([o.x, o.z]).toEqual([0, 0]);
    polylineAt(poly, 99, o);
    expect([o.x, o.z]).toEqual([4, 3]);
  });
});

describe('smoothing the per-tick progress', () => {
  it('glides between ticks, never goes backwards, and resets on a new phase', () => {
    const e = { phase: 'live' as CityEventPhase, phaseProgress: 0, phaseTicksTotal: 4 };
    const tr = newProgressTrack(e, 0);
    let prev = -1;
    for (let t = 0; t <= 1.35; t += 0.15) {
      const v = advanceProgress(tr, e, t);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(prev).toBeGreaterThan(0.2);
    expect(prev).toBeLessThanOrEqual(0.26);
    // the sim ticks forward
    e.phaseProgress = 0.25;
    let after = advanceProgress(tr, e, 1.5);
    expect(after).toBeGreaterThanOrEqual(prev);
    for (let t = 1.6; t < 4; t += 0.2) {
      const v = advanceProgress(tr, e, t);
      expect(v).toBeGreaterThanOrEqual(after);
      expect(v).toBeLessThanOrEqual(0.5 + 1e-9);
      after = v;
    }
    // new phase starts over
    e.phase = 'egress';
    e.phaseProgress = 0;
    expect(advanceProgress(tr, e, 5)).toBe(0);
    // done is full
    e.phase = 'done';
    expect(advanceProgress(tr, e, 6)).toBe(1);
  });
});

describe('parade', () => {
  const route: Coord[] = Array.from({ length: 20 }, (_, i) => ({ x: 10 + i, y: 30 }));
  const poly = routePolyline(route);

  it('marches along the route: floats and marchers enter at the start and leave at the end', () => {
    const item: ParadeItem = { kind: 'walker', dist: 0, weight: 0 };
    expect(poly.length).toBe(19);
    // nothing on the route before it starts
    let on0 = 0;
    for (let k = 0; k < PARADE_ITEMS; k++) if (paradeItem(poly.length, 0, k, item)) on0++;
    expect(on0).toBeLessThanOrEqual(1);
    // part way: the head is ahead of the tail, spaced evenly, all inside the route
    const dists: number[] = [];
    for (let k = 0; k < PARADE_ITEMS; k++) {
      const it = paradeItem(poly.length, 0.5, k, item);
      if (it) {
        expect(it.dist).toBeGreaterThanOrEqual(0);
        expect(it.dist).toBeLessThanOrEqual(poly.length);
        dists.push(it.dist);
      }
    }
    expect(dists.length).toBeGreaterThan(8);
    for (let i = 1; i < dists.length; i++) expect(dists[i]).toBeLessThan(dists[i - 1]);
    // gone at the end
    let onEnd = 0;
    for (let k = 0; k < PARADE_ITEMS; k++) if (paradeItem(poly.length, 1, k, item)) onEnd++;
    expect(onEnd).toBeLessThanOrEqual(1);
    // the head only ever moves forward as progress rises
    let prev = -1;
    for (let p = 0; p <= 1; p += 0.1) {
      const h = paradeHead(poly.length, p);
      expect(h).toBeGreaterThan(prev);
      prev = h;
    }
  });

  it('has several floats among the marchers and fades items at the ends of the route', () => {
    let floats = 0;
    for (let k = 0; k < PARADE_ITEMS; k++) if (paradeKind(k) === 'float') floats++;
    expect(floats).toBeGreaterThanOrEqual(2);
    expect(floats).toBeLessThan(PARADE_ITEMS / 2);
    const item: ParadeItem = { kind: 'walker', dist: 0, weight: 0 };
    paradeItem(poly.length, 0.005, 0, item);
    expect(item.weight).toBeLessThan(0.5);
    paradeItem(poly.length, 0.4, 0, item);
    expect(item.weight).toBe(1);
  });

  it('only moves while the event is live', () => {
    expect(paradeProgress({ phase: 'announced' }, 0.5)).toBe(0);
    expect(paradeProgress({ phase: 'arriving' }, 0.5)).toBe(0);
    expect(paradeProgress({ phase: 'live' }, 0.5)).toBe(0.5);
    expect(paradeProgress({ phase: 'egress' }, 0.5)).toBe(1);
  });

  it('confetti is deterministic, bounded and visible part of the time', () => {
    const p: ConfettiPiece = { dx: 0, dy: 0, dz: 0, alpha: 0, colour: 0, size: 0 };
    let seen = 0;
    for (let t = 0; t < 6; t += 0.1) {
      for (let k = 0; k < CONFETTI_PER_FLOAT; k++) {
        confettiPiece(9, 1, k, t, p);
        expect(Math.abs(p.dx)).toBeLessThan(0.3);
        expect(p.dy).toBeGreaterThan(-0.1);
        expect(p.dy).toBeLessThan(0.4);
        expect(p.alpha).toBeGreaterThanOrEqual(0);
        expect(p.alpha).toBeLessThanOrEqual(1);
        if (p.alpha > 0.5) seen++;
      }
    }
    expect(seen).toBeGreaterThan(40);
    const q: ConfettiPiece = { ...p };
    confettiPiece(9, 1, 3, 2.5, p);
    confettiPiece(9, 1, 3, 2.5, q);
    expect(q).toEqual(p);
  });

  it('bunting hangs on both sides of the route, spaced evenly, capped, with a sag between poles', () => {
    const b = buntingLayout(poly);
    const n = b.length / 4;
    expect(n).toBeGreaterThan(poly.length / BUNTING_SPACING);
    expect(n).toBeLessThanOrEqual(MAX_BUNTING);
    const zs = new Set<number>();
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      zs.add(Math.round((b[i * 4 + 1] - 30.5) * 100) / 100);
      minY = Math.min(minY, b[i * 4 + 2]);
      maxY = Math.max(maxY, b[i * 4 + 2]);
      expect(b[i * 4]).toBeGreaterThanOrEqual(10);
      expect(b[i * 4]).toBeLessThanOrEqual(30);
    }
    expect([...zs].sort()).toEqual([-0.42, 0.42]);
    expect(maxY - minY).toBeGreaterThan(0.03);
    // a long route is capped
    const long = routePolyline(Array.from({ length: 200 }, (_, i) => ({ x: i, y: 5 })));
    expect(buntingLayout(long).length / 4).toBeLessThanOrEqual(MAX_BUNTING);
  });
});

describe('fireworks and searchlights', () => {
  it('a concert fires all the way through, sports at kickoff and for the last quarter, a parade for its finale', () => {
    expect(fireworkLevel(ev({ kind: 'concert', phase: 'live' }), 0.5)).toBeGreaterThan(0.5);
    expect(fireworkLevel(ev({ kind: 'concert', phase: 'arriving' }), 0.5)).toBe(0);
    expect(fireworkLevel(ev({ kind: 'football_game', phase: 'live' }), 0.02)).toBeGreaterThan(0);
    expect(fireworkLevel(ev({ kind: 'football_game', phase: 'live' }), 0.4)).toBe(0);
    expect(fireworkLevel(ev({ kind: 'football_game', phase: 'live' }), 0.9)).toBe(1);
    expect(fireworkLevel(ev({ kind: 'soccer_match', phase: 'live' }), 0.9)).toBe(1);
    expect(fireworkLevel(ev({ kind: 'parade', phase: 'live' }), 0.5)).toBe(0);
    expect(fireworkLevel(ev({ kind: 'parade', phase: 'live' }), 0.95)).toBe(1);
    expect(fireworkLevel(ev({ kind: 'exhibition', phase: 'live' }), 0.95)).toBe(0);
    expect(fireworkLevel(ev({ kind: 'football_game', phase: 'announced' }), 0.95)).toBe(0);
  });

  it('keeps rockets in the air in staggered slots, deterministically', () => {
    const b: Burst = { dx: 0, dz: 0, top: 0, age: 0, colour: 0, seed: 0 };
    const c: Burst = { ...b };
    const ages = new Set<number>();
    for (let slot = 0; slot < FIREWORK_SLOTS; slot++) {
      burstFor(4, slot, 7.3, b);
      burstFor(4, slot, 7.3, c);
      expect(c).toEqual(b);
      expect(b.age).toBeGreaterThanOrEqual(0);
      expect(b.age).toBeLessThan(FIREWORK_PERIOD);
      expect(b.top).toBeGreaterThan(1);
      expect(Math.hypot(b.dx, b.dz)).toBeLessThan(2.3);
      ages.add(Math.round(b.age * 100));
    }
    expect(ages.size).toBe(FIREWORK_SLOTS);
    // over time something is always exploding or climbing, and bursts change colour
    const colours = new Set<number>();
    let exploding = 0;
    for (let t = 0; t < 30; t += 0.25) {
      for (let slot = 0; slot < FIREWORK_SLOTS; slot++) {
        burstFor(4, slot, t, b);
        colours.add(b.colour);
        if (b.age > FIREWORK_RISE_SEC && b.age < FIREWORK_RISE_SEC + FIREWORK_SPARK_LIFE) exploding++;
      }
    }
    expect(exploding).toBeGreaterThan(20);
    expect(colours.size).toBeGreaterThan(2);
  });

  it('sparks fly out from the burst centre, fall and fade out', () => {
    const b = { seed: 0.3 };
    const s: Spark = { dx: 0, dy: 0, dz: 0, alpha: 0 };
    let farthest = 0;
    for (let k = 0; k < FIREWORK_SPARKS; k++) {
      sparkAt(b, k, 0.02, s);
      expect(Math.hypot(s.dx, s.dy, s.dz)).toBeLessThan(0.1);
      sparkAt(b, k, 0.7, s);
      farthest = Math.max(farthest, Math.hypot(s.dx, s.dy, s.dz));
      sparkAt(b, k, FIREWORK_SPARK_LIFE, s);
      expect(s.alpha).toBe(0);
    }
    expect(farthest).toBeGreaterThan(0.3);
    expect(farthest).toBeLessThan(1.2);
    // gravity: the same spark is lower later than it would be without drag from time alone
    sparkAt(b, 0, 1.2, s);
    const low = s.dy;
    sparkAt(b, 0, 0.3, s);
    expect(low).toBeLessThan(s.dy + 0.5);
  });

  it('searchlights stand around the venue and sway; only crowded phases (and a fading finish) have them', () => {
    expect(searchlightCount(ev({ kind: 'concert', phase: 'live' }))).toBe(EVENT_STYLE.concert.beams);
    expect(searchlightCount(ev({ kind: 'concert', phase: 'announced' }))).toBe(0);
    expect(searchlightCount(ev({ kind: 'parade', phase: 'live' }))).toBe(0);
    expect(searchlightCount(ev({ phase: 'done', doneSec: 0 }))).toBeGreaterThan(0);
    expect(searchlightCount(ev({ phase: 'done', doneSec: DONE_FADE_SEC }))).toBe(0);
    const bm: Beam = { dx: 0, dz: 0, sway: 0 };
    const swayed = new Set<number>();
    for (let i = 0; i < 4; i++) {
      for (let t = 0; t < 12; t += 1.5) {
        searchlightBeam(ev(), i, 4, t, bm);
        expect(Math.hypot(bm.dx, bm.dz)).toBeGreaterThan(1);
        expect(Math.hypot(bm.dx, bm.dz)).toBeLessThan(1.6);
        expect(Math.abs(bm.sway)).toBeLessThanOrEqual(0.56);
        swayed.add(Math.round(bm.sway * 100));
      }
    }
    expect(swayed.size).toBeGreaterThan(6);
  });
});

describe('review fixes: fireworks, crowd and parade continuity', () => {
  it('a rocket launched inside a short kickoff window still bursts after the window closes', () => {
    const show = newFireworkShow();
    const b: Burst = { dx: 0, dz: 0, top: 1, age: 0, colour: 0, seed: 0 };
    const spark: Spark = { dx: 0, dy: 0, dz: 0, alpha: 0 };
    let burstingAfterClose = 0;
    let launchedAfterShow = 0;
    const dt = 1 / 60;
    for (let t = 0; t < 8; t += dt) {
      // level is only above zero for the first 0.24 s (live p < 0.06 at 1x)
      updateFireworkShow(show, t < 0.24 ? 0.7 : 0, t);
      for (let slot = 0; slot < FIREWORK_SLOTS; slot++) {
        burstFor(4, slot, t, b);
        const lvl = showLevelAt(show, t - b.age);
        const bursting = b.age > FIREWORK_RISE_SEC && b.age < FIREWORK_RISE_SEC + FIREWORK_SPARK_LIFE;
        if (bursting && lvl > 0 && t > 0.4) {
          burstingAfterClose++;
          sparkAt(b, 0, b.age - FIREWORK_RISE_SEC, spark);
          expect(lvl).toBeCloseTo(0.7, 5);
        }
        if (t - b.age > 3 && lvl > 0) launchedAfterShow++;
      }
    }
    expect(burstingAfterClose).toBeGreaterThan(20);
    expect(launchedAfterShow).toBe(0);
  });

  it('draws kickoff fireworks in the renderer after the level has dropped back to zero', () => {
    const world = new WorldState();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const run = (kickoff: boolean): number => {
      const fx = new EventFx(new THREE.Group(), new THREE.Group());
      const { emitter } = fakeEmitter();
      world.events = [cityEvent({ id: 41, phase: 'live', phaseProgress: kickoff ? 0.01 : 0.4, phaseTicksTotal: 3 })];
      fx.update(world, mesh, 10, 1, 140, 140, 40, emitter);
      world.events = [cityEvent({ id: 41, phase: 'live', phaseProgress: 0.4, phaseTicksTotal: 3 })];
      let best = 0;
      for (let t = 10.25; t < 12.5; t += 0.05) {
        fx.update(world, mesh, t, 1, 140, 140, 40, emitter);
        best = Math.max(best, fx.lastParticles);
      }
      fx.dispose();
      return best;
    };
    expect(run(true)).toBeGreaterThan(run(false) + 20);
  });

  it('the crowd shrinks and grows smoothly across arriving -> live -> egress, and egress walkers start at the doors', () => {
    const poly = makePolyline([
      { x: 0, z: 0 },
      { x: 12, z: 0 },
    ]);
    const cs = newCrowdState(0);
    const w: Walker = { x: 0, z: 0, hx: 0, hz: 0, swing: 0, scale: 1 };
    const target = (t: number): { n: number; dir: 1 | -1 } => (t < 10 ? { n: 60, dir: 1 } : t < 25 ? { n: 7, dir: 1 } : { n: 60, dir: -1 });
    let prevVisible = -1;
    let prevSlots = new Set<number>();
    let maxDrop = 0;
    let maxRise = 0;
    let minLive = Infinity;
    let spawned = 0;
    let spawnedAtDoors = 0;
    for (let t = 0; t < 45; t += 1 / 30) {
      const tg = target(t);
      const count = easeCrowdCount(cs, tg.n, t);
      const now = new Set<number>();
      for (let i = 0; i < MAX_CROWD_PER_EVENT; i++) {
        if (crowdSlotWalker(cs, 5, i, 2, count, tg.dir, t, poly, w) === null || w.scale < 0.03) continue;
        now.add(i);
        if (t > 25 && !prevSlots.has(i) && prevVisible >= 0) {
          spawned++;
          if (w.x > 12 - 1.2) spawnedAtDoors++;
        }
      }
      if (t > 1 && prevVisible >= 0) {
        maxDrop = Math.max(maxDrop, prevVisible - now.size);
        maxRise = Math.max(maxRise, now.size - prevVisible);
      }
      if (t > 20 && t < 25) minLive = Math.min(minLive, now.size);
      prevVisible = now.size;
      prevSlots = now;
    }
    expect(maxDrop).toBeLessThanOrEqual(4);
    expect(maxRise).toBeLessThanOrEqual(6);
    expect(minLive).toBeLessThan(25);
    expect(spawned).toBeGreaterThan(20);
    expect(spawnedAtDoors / spawned).toBeGreaterThan(0.9);
  });

  it('a parade keeps marching early in egress instead of vanishing', () => {
    const world = new WorldState();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const fx = new EventFx(new THREE.Group(), new THREE.Group());
    const { emitter, got } = fakeEmitter();
    const route: Coord[] = Array.from({ length: 25 }, (_, i) => ({ x: 125 + i, y: 142 }));
    const mk = (phase: CityEventPhase, p: number): CityEvent[] => [
      cityEvent({ id: 51, kind: 'parade', venue: 'road', x: 125, y: 142, w: 1, h: 1, phase, phaseProgress: p, phaseTicksTotal: 10, route, attendance: 800 } as Partial<CityEvent>),
    ];
    world.events = mk('live', 0.6);
    for (let t = 8; t < 9; t += 0.1) fx.update(world, mesh, t, 0.2, 138, 142, 40, emitter);
    got.length = 0;
    world.events = mk('egress', 0);
    fx.update(world, mesh, 9.1, 0.2, 138, 142, 40, emitter);
    expect(got.length).toBeGreaterThan(0);
    // and eventually the whole train has passed the end
    for (let t = 9.2; t < 60; t += 0.5) {
      got.length = 0;
      fx.update(world, mesh, t, 0.2, 138, 142, 40, emitter);
    }
    expect(got.length).toBe(0);
    expect(paradeProgressAfterLive(0.5, 0.1, 3)).toBeCloseTo(0.8, 5);
    expect(paradeProgressAfterLive(0.9, 0.1, 30)).toBe(1);
    fx.dispose();
  });

  it('the tick estimate adapts within two ticks of a speed change and ignores a pause', () => {
    const e = { phase: 'live' as CityEventPhase, phaseProgress: 0, phaseTicksTotal: 100 };
    const tr = newProgressTrack(e, 0);
    let t = 0;
    const tick = (dt: number): void => {
      t += dt;
      e.phaseProgress += 0.01;
      advanceProgress(tr, e, t);
    };
    for (let i = 0; i < 4; i++) tick(1.35);
    expect(tr.tickSec).toBeCloseTo(1.35, 1);
    tick(0.3375);
    tick(0.3375);
    expect(Math.abs(tr.tickSec - 0.3375)).toBeLessThan(0.05);
    // a long pause nudges the estimate but the next normal tick brings it back
    tick(12);
    tick(0.3375);
    tick(0.3375);
    expect(Math.abs(tr.tickSec - 0.3375)).toBeLessThan(0.1);
  });
});

describe('which events get drawn', () => {
  const mk = (id: number, x: number, y: number, extra: Partial<FxEvent> = {}): FxEvent => ev({ id, x, y, ...extra });

  it('keeps the nearest few within range, skips far and fully faded ones', () => {
    const events = [mk(1, 100, 100), mk(2, 104, 100), mk(3, 108, 100), mk(4, 112, 100), mk(5, 300, 300), mk(6, 101, 101, { phase: 'done', doneSec: DONE_FADE_SEC + 1 })];
    const out: FxEvent[] = [];
    pickVisibleEvents(events, 100, 100, 40, out);
    expect(out.length).toBe(MAX_EVENT_FX);
    expect(out.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(out.some((e) => e.id === 5 || e.id === 6)).toBe(false);
  });

  it('counts a parade as near when any of its route is near', () => {
    const route: Coord[] = Array.from({ length: 30 }, (_, i) => ({ x: 200 + i, y: 50 }));
    const p = ev({ id: 9, kind: 'parade', x: 200, y: 50, w: 1, h: 1, route });
    const out: FxEvent[] = [];
    expect(pickVisibleEvents([p], 225, 52, 10, out).length).toBe(1);
    expect(pickVisibleEvents([p], 100, 52, 10, out).length).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The renderer, driven with a small world and a fake emitter
// ---------------------------------------------------------------------------------------------------------------------

interface Emitted {
  id: ArchetypeId;
  x: number;
  z: number;
  scale: number;
}

function fakeEmitter(): { emitter: DynamicEmitter; got: Emitted[] } {
  const got: Emitted[] = [];
  const emitter = {
    emitVehicle(id: ArchetypeId, x: number, _y: number, z: number, _dx: number, _dy: number, _dz: number, _tint: number, scale = 1) {
      got.push({ id, x, z, scale });
    },
    emitWake() {},
    emitTrailFromPoints() {},
    emitLight() {},
  } as unknown as DynamicEmitter;
  return { emitter, got };
}

function cityEvent(over: Partial<CityEvent> = {}): CityEvent {
  return {
    id: 11,
    kind: 'football_game',
    civId: 0,
    x: 140,
    y: 140,
    w: 2,
    h: 2,
    venue: 'stadium',
    title: 'Friday night football',
    startedAtTick: 0,
    phase: 'arriving',
    phaseTicksLeft: 1,
    phaseTicksTotal: 2,
    phaseProgress: 0.5,
    fill: 0.9,
    attendance: 20000,
    issues: [],
    ...over,
  };
}

describe('EventFx in a world', () => {
  const world = new WorldState();
  // Clear a patch around (140,140): open ground, one street along the south side of the lot and one going north
  for (let y = 120; y <= 160; y++) {
    for (let x = 120; x <= 160; x++) {
      const t = world.tiles[y][x];
      t.structure = 'none';
      t.terrain = 'grass';
      t.elevation = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
    }
  }
  for (let x = 125; x <= 155; x++) world.tiles[142][x].structure = 'road';
  for (let y = 125; y <= 142; y++) world.tiles[y][139].structure = 'road';
  world.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const root = new THREE.Group();

  function makeFx(): { fx: EventFx; parent: THREE.Group } {
    const parent = new THREE.Group();
    return { fx: new EventFx(parent, root), parent };
  }
  const batches = (parent: THREE.Group): THREE.Mesh[] => parent.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);

  it('draws nothing and hides its meshes when there are no events', () => {
    const { fx, parent } = makeFx();
    const { emitter, got } = fakeEmitter();
    world.events = [];
    fx.update(world, mesh, 1, 0.5, 140, 140, 40, emitter);
    expect(got.length).toBe(0);
    expect(fx.lastParticles).toBe(0);
    for (const m of batches(parent)) expect(m.visible).toBe(false);
    fx.dispose();
  });

  it('sends a crowd of pedestrians along the roads toward the venue while arriving', () => {
    const { fx, parent } = makeFx();
    const { emitter, got } = fakeEmitter();
    world.events = [cityEvent({ phase: 'arriving', phaseProgress: 0.8 })];
    fx.update(world, mesh, 3, 0.8, 140, 140, 40, emitter);
    expect(fx.lastEvents).toBe(1);
    expect(got.length).toBeGreaterThan(20);
    expect(got.every((g) => g.id === 'pedestrian')).toBe(true);
    // everyone is near a road or the doors (the north street at x=139.5 or the south street at z=142.5)
    for (const g of got) {
      const nearNorthRoad = Math.abs(g.x - 139.5) < 0.5 && g.z < 143;
      const nearSouthRoad = Math.abs(g.z - 142.5) < 0.5;
      expect(nearNorthRoad || nearSouthRoad).toBe(true);
    }
    // glow, ground pool and lamps are visible
    expect(fx.lastParticles).toBeGreaterThan(4);
    expect(batches(parent).some((m) => m.visible)).toBe(true);
    fx.dispose();
  });

  it('draws a ring and a light column when announced, with nobody walking yet', () => {
    const { fx } = makeFx();
    const { emitter, got } = fakeEmitter();
    world.events = [cityEvent({ phase: 'announced', phaseProgress: 0.2 })];
    fx.update(world, mesh, 2, 0.5, 140, 140, 40, emitter);
    expect(got.length).toBe(0);
    expect(fx.lastParticles).toBeGreaterThanOrEqual(5);
    fx.dispose();
  });

  it('adds searchlights at night and fireworks during a concert, but fewer lights by day', () => {
    const { fx } = makeFx();
    const { emitter } = fakeEmitter();
    world.events = [cityEvent({ kind: 'concert', phase: 'live', phaseProgress: 0.6, venue: 'arena' })];
    fx.update(world, mesh, 5, 0, 140, 140, 40, emitter);
    const day = fx.lastParticles;
    fx.update(world, mesh, 5, 1, 140, 140, 40, emitter);
    const night = fx.lastParticles;
    expect(night).toBeGreaterThan(day);
    expect(day).toBeGreaterThan(10);
    // all the particles fit in the batches
    expect(night).toBeLessThan(2200);
    fx.dispose();
  });

  it('marches a parade of floats and marchers along the route with bunting and confetti', () => {
    const { fx } = makeFx();
    const { emitter, got } = fakeEmitter();
    const route: Coord[] = Array.from({ length: 25 }, (_, i) => ({ x: 125 + i, y: 142 }));
    world.events = [cityEvent({ id: 21, kind: 'parade', venue: 'road', x: 125, y: 142, w: 1, h: 1, phase: 'live', phaseProgress: 0.5, phaseTicksTotal: 10, route, attendance: 800 } as Partial<CityEvent>)];
    fx.update(world, mesh, 8, 0.2, 138, 142, 40, emitter);
    const floats = got.filter((g) => g.id === 'parade_float');
    const walkers = got.filter((g) => g.id === 'pedestrian');
    expect(floats.length).toBeGreaterThanOrEqual(1);
    expect(walkers.length).toBeGreaterThan(4);
    for (const g of got) {
      expect(g.z).toBeGreaterThan(141.3);
      expect(g.z).toBeLessThan(143.7);
      expect(g.x).toBeGreaterThanOrEqual(124.9);
      expect(g.x).toBeLessThanOrEqual(150.1);
    }
    // bunting + confetti + float lamps
    expect(fx.lastParticles).toBeGreaterThan(40);
    // as time passes (and the sim moves the progress on) the train moves forward
    const xs0 = floats.map((f) => f.x).sort((a, b) => a - b);
    world.events[0].phaseProgress = 0.62;
    got.length = 0;
    for (let t = 8.1; t < 9.6; t += 0.1) {
      got.length = 0;
      fx.update(world, mesh, t, 0.2, 138, 142, 40, emitter);
    }
    const xs1 = got.filter((g) => g.id === 'parade_float').map((f) => f.x).sort((a, b) => a - b);
    expect(xs1.length).toBeGreaterThanOrEqual(1);
    expect(xs1[xs1.length - 1]).toBeGreaterThan(xs0[xs0.length - 1] - 0.001);
    fx.dispose();
  });

  it('fades out after the event is done and then costs nothing', () => {
    const { fx, parent } = makeFx();
    const { emitter } = fakeEmitter();
    world.events = [cityEvent({ phase: 'done', phaseProgress: 1, doneSec: 0.5 })];
    fx.update(world, mesh, 9, 0.5, 140, 140, 40, emitter);
    expect(fx.lastParticles).toBeGreaterThan(0);
    world.events = [cityEvent({ phase: 'done', phaseProgress: 1, doneSec: DONE_FADE_SEC })];
    fx.update(world, mesh, 10, 0.5, 140, 140, 40, emitter);
    expect(fx.lastParticles).toBe(0);
    for (const m of batches(parent)) expect(m.visible).toBe(false);
    fx.dispose();
  });

  it('ignores events far from the camera and never draws more than the crowd budget', () => {
    const { fx } = makeFx();
    const { emitter, got } = fakeEmitter();
    world.events = [cityEvent({ phase: 'arriving', phaseProgress: 1 })];
    fx.update(world, mesh, 3, 0.5, 20, 20, 30, emitter);
    expect(fx.lastEvents).toBe(0);
    expect(got.length).toBe(0);
    world.events = [
      cityEvent({ id: 31, phase: 'egress', phaseProgress: 0 }),
      cityEvent({ id: 32, x: 144, phase: 'egress', phaseProgress: 0 }),
      cityEvent({ id: 33, x: 136, phase: 'egress', phaseProgress: 0 }),
    ];
    fx.update(world, mesh, 3, 0.5, 140, 140, 40, emitter);
    expect(got.length).toBeLessThanOrEqual(150);
    expect(got.length).toBeGreaterThan(40);
    fx.dispose();
    world.events = [];
  });
});
