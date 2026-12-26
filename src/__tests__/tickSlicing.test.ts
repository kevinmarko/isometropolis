import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';

/**
 * The live game runs the macro tick in phases, one per frame (`stepWorldTickSlice`). These tests pin the two promises
 * that makes: phases drained in a row give exactly the world `stepWorldTick()` gives, and anything that records or
 * edits the world while a tick is half done completes it first.
 */

/** FNV-1a over many strings: whole worlds are too big to compare (or to print a diff of) as one string. */
function hashOf(parts: Iterable<string>): string {
  let h = 0x811c9dc5;
  let n = 0;
  for (const s of parts) {
    n += s.length;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  return `${n}:${h >>> 0}`;
}

function fingerprint(w: WorldState): string {
  return hashOf(
    (function* () {
      for (const row of w.tiles) for (const t of row) yield JSON.stringify(t);
      yield JSON.stringify(w.units);
      yield JSON.stringify(w.incidents);
      yield JSON.stringify(w.civs);
      yield w.serialize();
    })()
  );
}

/** A small living world, a few ticks old, so there is construction, traffic and AI building going on. */
function world(): WorldState {
  const w = new WorldState('living_pantheon', 2026);
  for (let i = 0; i < 3; i++) w.stepWorldTick();
  return w;
}

/** Runs one tick by phases, calling `between` while the tick is half done. */
function slicedTick(w: WorldState, between?: (phase: string) => void): string[] {
  const phases: string[] = [];
  for (;;) {
    const r = w.stepWorldTickSlice();
    phases.push(r.phase);
    if (r.done) return phases;
    between?.(r.phase);
  }
}

/** Leaves `w` with a tick half done (after the first whole-map city pass). */
function halfTick(w: WorldState): void {
  runTo(w, 'cityBefore');
  expect(w.worldTickInProgress).toBe(true);
}

/** Runs phases up to and including `phase`. */
function runTo(w: WorldState, phase: string): void {
  for (let i = 0; i < 50; i++) if (w.stepWorldTickSlice().phase === phase) return;
  throw new Error(`the tick has no phase '${phase}'`);
}

/** Tile fields the city evaluation resets and sets again, and that something draws or reads every frame. */
const REBUILT_FIELDS = [
  'powered', 'watered', 'missingUtility', 'roadConnected', 'roadWithin4', 'transitCoverage', 'educationAccess',
  'transferHub', 'hasBusStop', 'hasTourBusStop', 'fireCoverage', 'safetyCoverage', 'sanitationCoverage', 'landValue',
] as const;

function rebuiltFields(w: WorldState): unknown[][] {
  return REBUILT_FIELDS.map((f) => w.tiles.flatMap((row) => row.map((t) => t[f])));
}

/** The first empty, buildable tile next to a road of the chosen civ. */
function emptyLot(w: WorldState): { x: number; y: number } {
  for (let y = 1; y < w.tiles.length - 1; y++) {
    for (let x = 1; x < w.tiles.length - 1; x++) {
      const t = w.tiles[y][x];
      if (
        t.ownerCivId === w.chosenCivId &&
        t.structure === 'none' &&
        t.elevation > 0 &&
        w.tiles[y][x - 1].structure === 'road'
      ) {
        return { x, y };
      }
    }
  }
  throw new Error('no empty lot in the test world');
}

describe('sliced macro tick', () => {
  it('gives the same world as stepWorldTick, tick after tick, with realtime steps between ticks', () => {
    const drained = new WorldState('living_pantheon', 7);
    const sliced = new WorldState('living_pantheon', 7);
    for (let i = 0; i < 12; i++) {
      drained.stepRealtime(0.25);
      sliced.stepRealtime(0.25);
      drained.stepWorldTick();
      const phases = slicedTick(sliced);
      expect(phases.length).toBeGreaterThanOrEqual(4);
    }
    expect(sliced.totalTicks).toBe(drained.totalTicks);
    expect(fingerprint(sliced)).toBe(fingerprint(drained));
  }, 60_000);

  it('gives the same world on the showcase metropolis', () => {
    const drained = createShowcaseMetropolis();
    const sliced = createShowcaseMetropolis();
    for (let i = 0; i < 3; i++) {
      drained.stepWorldTick();
      slicedTick(sliced);
    }
    expect(fingerprint(sliced)).toBe(fingerprint(drained));
  }, 60_000);

  it('runs each whole-map city pass in a phase of its own', () => {
    const phases = slicedTick(world());
    expect(phases).toContain('cityBefore');
    expect(phases).toContain('cityAfter');
    expect(phases[phases.length - 1]).toBe('end');
  });

  it('cuts each city pass in five and the end of the tick in four', () => {
    const phases = slicedTick(world());
    const city = (last: string): string[] => phases.slice(phases.indexOf(last) - 4, phases.indexOf(last) + 1);
    expect(city('cityBefore')).toEqual(['cityEmitters', 'cityUtilities', 'cityFields', 'cityTraffic', 'cityBefore']);
    expect(city('cityAfter')).toEqual(['cityEmitters', 'cityUtilities', 'cityFields', 'cityTraffic', 'cityAfter']);
    expect(phases.slice(-4)).toEqual(['civReports', 'council', 'seaAndFeed', 'end']);
  });

  it('shows every tile either as it was or as it will be while a city pass is half done', () => {
    const w = createShowcaseMetropolis();
    // Until some home has the 'no jobs' icon, which is decided in the last part of the pass.
    const jobless = (): boolean => w.tiles.some((row) => row.some((t) => t.missingUtility === 'job'));
    for (let i = 0; i < 12 && !(i > 1 && jobless()); i++) w.stepWorldTick();
    expect(jobless()).toBe(true);
    for (const [start, end] of [['tally', 'cityBefore'], ['territory', 'cityAfter']]) {
      runTo(w, start);
      const before = rebuiltFields(w);
      runTo(w, 'cityEmitters');
      const mid0 = rebuiltFields(w);
      runTo(w, 'cityUtilities');
      const midU = rebuiltFields(w);
      runTo(w, 'cityFields');
      const mid1 = rebuiltFields(w);
      runTo(w, 'cityTraffic');
      const mid2 = rebuiltFields(w);
      runTo(w, end);
      const after = rebuiltFields(w);
      REBUILT_FIELDS.forEach((field, f) => {
        for (const mid of [mid0, midU, mid1, mid2]) {
          // land value settles in steps of a few points; everything else is a yes / no or a level that must not dip
          const near = (a: unknown, b: unknown): boolean => a === b || (field === 'landValue' && Math.abs(Number(a) - Number(b)) <= 20);
          const odd = mid[f].filter((v, i) => !near(v, before[f][i]) && !near(v, after[f][i])).length;
          expect(odd, `${field} is half-reset during ${end}`).toBe(0);
        }
      });
    }
    w.finishWorldTick();
  }, 60_000);

  it('survives buildings burning down and land changing hands between any two phases', () => {
    const w = world();
    for (let tick = 0; tick < 3; tick++) {
      let n = tick;
      slicedTick(w, () => {
        w.stepRealtime(0.1);
        for (const row of w.tiles) {
          for (const t of row) {
            if (t.ownerCivId === null || t.structure === 'none' || ++n % 97 !== 0) continue;
            if (n % 2 === 0) t.structure = 'none';
            else t.ownerCivId = null;
          }
        }
      });
    }
    expect(w.worldTickInProgress).toBe(false);
  });

  it('is not disturbed by another evaluation while a city pass is half done', () => {
    const a = world();
    const b = world();
    const other = new WorldState('living_pantheon', 99);
    a.stepWorldTick();
    slicedTick(b, (phase) => {
      if (phase === 'cityEmitters' || phase === 'cityUtilities' || phase === 'cityFields' || phase === 'cityTraffic') {
        evaluateCitySystems(other);
      }
    });
    expect(fingerprint(b)).toBe(fingerprint(a));
  });

  it('never shows buildings losing power or water between phases', () => {
    const w = createShowcaseMetropolis();
    w.stepWorldTick();
    const served = (): [number, number] => {
      let powered = 0;
      let watered = 0;
      for (const row of w.tiles) {
        for (const t of row) {
          if (t.structure === 'none' || t.ownerCivId === null) continue;
          if (t.powered) powered++;
          if (t.watered) watered++;
        }
      }
      return [powered, watered];
    };
    const [p0, w0] = served();
    expect(p0).toBeGreaterThan(100);
    slicedTick(w, () => {
      const [p, wa] = served();
      expect(p).toBeGreaterThan(p0 * 0.95);
      expect(wa).toBeGreaterThan(w0 * 0.95);
    });
  });

  it('completes a half-done tick before saving', () => {
    const a = world();
    const b = world();
    a.stepWorldTick();
    halfTick(b);
    expect(hashOf([b.serialize()])).toBe(hashOf([a.serialize()]));
    expect(b.worldTickInProgress).toBe(false);
  });

  it('completes a half-done tick before a snapshot', () => {
    const a = world();
    const b = world();
    a.stepWorldTick();
    halfTick(b);
    expect(hashOf([JSON.stringify(b.toSnapshot())])).toBe(hashOf([JSON.stringify(a.toSnapshot())]));
    expect(b.worldTickInProgress).toBe(false);
  });

  it('completes a half-done tick before a tool is applied, and before undo and redo', () => {
    const a = world();
    const b = world();
    a.stepWorldTick();
    halfTick(b);
    const lot = emptyLot(a);
    const ra = a.applyToolToTiles('civ_park', [lot]);
    const rb = b.applyToolToTiles('civ_park', [lot]);
    expect(rb).toEqual(ra);
    expect(b.worldTickInProgress).toBe(false);
    expect(fingerprint(b)).toBe(fingerprint(a));

    a.stepWorldTick();
    halfTick(b);
    expect(b.undo()).toEqual(a.undo());
    expect(b.worldTickInProgress).toBe(false);
    expect(fingerprint(b)).toBe(fingerprint(a));

    a.stepWorldTick();
    halfTick(b);
    expect(b.redo()).toEqual(a.redo());
    expect(b.worldTickInProgress).toBe(false);
    expect(fingerprint(b)).toBe(fingerprint(a));
  });

  it('completes a half-done tick before loading a snapshot or starting a scenario', () => {
    const w = world();
    const snap = w.toSnapshot();
    halfTick(w);
    w.restoreFromSnapshot(snap);
    expect(w.worldTickInProgress).toBe(false);
    halfTick(w);
    w.startScenario('gridlock_bay');
    expect(w.worldTickInProgress).toBe(false);
  });

  it('completes a half-done tick before stepWorldTick runs the next one', () => {
    const a = world();
    const b = world();
    a.stepWorldTick();
    a.stepWorldTick();
    halfTick(b);
    b.stepWorldTick();
    expect(b.totalTicks).toBe(a.totalTicks);
    expect(fingerprint(b)).toBe(fingerprint(a));
  });

  it('reports each finished sliced tick once, however it was finished', () => {
    const w = world();
    expect(w.takeFinishedWorldTick()).toBeNull();
    expect(w.finishWorldTick()).toBeNull();
    w.stepWorldTick();
    expect(w.takeFinishedWorldTick()).toBeNull(); // the caller of stepWorldTick already has the result
    slicedTick(w);
    expect(w.takeFinishedWorldTick()).toEqual({ eraAdvanced: false });
    expect(w.takeFinishedWorldTick()).toBeNull();
    halfTick(w);
    w.serialize();
    expect(w.takeFinishedWorldTick()).toEqual({ eraAdvanced: false });
    expect(w.takeFinishedWorldTick()).toBeNull();
  });
});
