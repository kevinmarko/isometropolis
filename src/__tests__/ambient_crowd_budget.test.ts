import { describe, expect, it } from 'vitest';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { PedestrianManager, ambientBudgetFor } from '../render3d/dynamic/pedestrians.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { SHOWCASE_OFFSET, createShowcaseMetropolis } from '../sim/showcaseCity.ts';

// people layer view radius = cullR - PEOPLE_MARGIN_TRIM (CHUNK * 1.5 - 2); cullR bookmarks from people.md
const TRIM = CHUNK * 1.5 - 2;
const CLOSE_CULL = 33.9;
const WIDE_CULL = 73.5;

interface Harness {
  draw(tx: number, tz: number, cullR: number, timeSec?: number): number;
  sitters(): number;
  inView(): number;
  seatedDrawn(): number;
}

function makeHarness(): Harness {
  const state: any = createShowcaseMetropolis();
  state.units = []; // ambient crowd only
  const mesh = getTerrainMeshCache();
  mesh.invalidate();
  mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
  const pm: any = new PedestrianManager();
  let n = 0;
  let seated = 0;
  const emitter: any = {
    emitVehicle() {
      n++;
    },
    emitWake() {},
    emitTrailFromPoints() {}, emitLight() {},
  };
  return {
    draw(tx, tz, cullR, timeSec = 3) {
      n = 0;
      pm.update(state, mesh, 0, timeSec, 0.4, tx, tz, cullR, emitter);
      seated = pm.ambient.filter((w: any) => w.kind === 'seated').length;
      return n;
    },
    sitters: () => seated,
    inView: () => pm.lastAmbientInView,
    seatedDrawn: () => pm.lastAmbientSeated,
  };
}

function sweep(h: Harness, cullR: number, inView?: number[]): number[] {
  const counts: number[] = [];
  const z = 56 + SHOWCASE_OFFSET;
  for (let x = 30 + SHOWCASE_OFFSET; x <= 110 + SHOWCASE_OFFSET; x += 0.5) {
    counts.push(h.draw(x, z, cullR));
    inView?.push(h.inView());
  }
  return counts;
}

describe('ambient crowd budget (PR #6 review findings 1 and 2)', () => {
  it('panning in small steps only changes the drawn crowd by a few walkers per step', () => {
    const h = makeHarness();
    for (const cullR of [CLOSE_CULL, 40.5, 46.7, WIDE_CULL]) {
      const inView: number[] = [];
      const counts = sweep(h, cullR, inView);
      const budget = ambientBudgetFor(Math.max(8, cullR - TRIM));
      // Real walkers entering or leaving the view move the drawn count (the in-view count moves with them);
      // what thinning adds on top must stay small. The old stride cliff halved the crowd in one step.
      let maxStep = 0;
      let thinnedSteps = 0;
      for (let i = 1; i < counts.length; i++) {
        if (inView[i] > budget || inView[i - 1] > budget) thinnedSteps++;
        const extra = Math.abs(counts[i] - counts[i - 1]) - Math.abs(inView[i] - inView[i - 1]);
        maxStep = Math.max(maxStep, extra);
      }
      expect(thinnedSteps, `cullR ${cullR}: sweep never reached the thinning regime`).toBeGreaterThan(5);
      expect(maxStep, `cullR ${cullR}: counts ${counts.join(',')}`).toBeLessThanOrEqual(10);
    }
  }, 120000);

  it('never draws more than the budget (close and wide zoom), sitters included', () => {
    const h = makeHarness();
    for (const cullR of [CLOSE_CULL, WIDE_CULL]) {
      const budget = ambientBudgetFor(Math.max(8, cullR - TRIM));
      const counts = sweep(h, cullR);
      expect(Math.max(...counts), `cullR ${cullR}`).toBeLessThanOrEqual(budget * 1.05);
      expect(Math.max(...counts)).toBeGreaterThan(0);
    }
  }, 120000);

  it('sitters are thinned with everyone else: close zoom keeps them, wide zoom hides them (no benches at that LOD)', () => {
    const h = makeHarness();
    const x = 56 + SHOWCASE_OFFSET;
    h.draw(x, x, CLOSE_CULL);
    expect(h.sitters()).toBeGreaterThan(20); // the showcase has plenty of sitters
    let closeSeated = 0;
    for (let dx = -20; dx <= 20; dx += 4) {
      h.draw(x + dx, x, CLOSE_CULL);
      closeSeated = Math.max(closeSeated, h.seatedDrawn());
    }
    expect(closeSeated).toBeGreaterThan(0);
    for (const cullR of [WIDE_CULL, 300]) {
      const total = h.draw(x, x, cullR);
      expect(h.seatedDrawn(), `cullR ${cullR}`).toBe(0);
      expect(total).toBeLessThanOrEqual(ambientBudgetFor(Math.max(8, cullR - TRIM)) * 1.05);
    }
  }, 120000);

  it('the budget is a continuous function of the view radius', () => {
    let prev = ambientBudgetFor(8);
    for (let r = 8; r <= 90; r += 0.25) {
      const b = ambientBudgetFor(r);
      expect(Math.abs(b - prev)).toBeLessThanOrEqual(8);
      prev = b;
    }
  });
});
