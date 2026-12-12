/**
 * District name labels: pure layout logic (fade with zoom, no overlaps, Photo Mode hides, picking) and the saved rename.
 */
import { describe, expect, it } from 'vitest';
import {
  LABEL_GAP_PX,
  LABEL_INCIDENT_ALPHA,
  LABEL_MIN_ALPHA,
  LABEL_ZOOM_FULL,
  LABEL_ZOOM_GONE,
  boxesOverlap,
  candidateBoxes,
  computeDistrictSites,
  declutterLabels,
  incidentAdjustedAlpha,
  labelFade,
  labelOverlapsIncident,
  labelTargetAlpha,
  pickLabel,
  stepLabelAlpha,
  type IncidentSpot,
  type LabelBox,
  type LabelCandidate,
} from '../render3d/districtLabelLogic.ts';
import { DISTRICT_NAME_MAX, cleanDistrictName } from '../sim/districtIdentity.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';

/** Small deterministic generator for the dense layout (no Math.random in tests that must replay). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('label fade', () => {
  it('is full when zoomed out, gone when zoomed in, and never rises as you zoom in', () => {
    expect(labelFade(0.13)).toBe(1);
    expect(labelFade(LABEL_ZOOM_FULL)).toBe(1);
    expect(labelFade(LABEL_ZOOM_GONE)).toBe(0);
    expect(labelFade(12)).toBe(0);
    let prev = 1;
    for (let z = 0.13; z <= 12; z += 0.01) {
      const f = labelFade(z);
      expect(f).toBeLessThanOrEqual(prev + 1e-12);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
      prev = f;
    }
    const mid = labelFade((LABEL_ZOOM_FULL + LABEL_ZOOM_GONE) / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });

  it('treats a non-finite zoom as hidden', () => {
    expect(labelFade(Number.NaN)).toBe(0);
  });

  it('hides in Photo Mode and while the camera swings, at every zoom', () => {
    for (let z = 0.13; z <= 12; z += 0.25) {
      expect(labelTargetAlpha({ photoMode: true, swinging: false, zoom: z })).toBe(0);
      expect(labelTargetAlpha({ photoMode: false, swinging: true, zoom: z })).toBe(0);
      expect(labelTargetAlpha({ photoMode: false, swinging: false, zoom: z })).toBe(labelFade(z));
    }
  });

  it('steps toward the target without overshooting, in either direction', () => {
    expect(stepLabelAlpha(0, 1, 0.1)).toBeGreaterThan(0);
    expect(stepLabelAlpha(0, 1, 0.1)).toBeLessThan(1);
    expect(stepLabelAlpha(0, 1, 10)).toBe(1);
    expect(stepLabelAlpha(1, 0, 10)).toBe(0);
    expect(stepLabelAlpha(0.5, 0.5, 1)).toBe(0.5);
    expect(stepLabelAlpha(0.3, 1, -5)).toBe(0.3);
  });
});

describe('declutter', () => {
  function dense(n: number, seed: number): LabelBox[] {
    const r = lcg(seed);
    const out: LabelBox[] = [];
    for (let i = 0; i < n; i++) {
      out.push({ id: i + 1, cx: 400 + r() * 300, cy: 300 + r() * 200, w: 70 + r() * 90, h: 20 + r() * 8, priority: Math.floor(r() * 40) });
    }
    return out;
  }

  it('never leaves two labels overlapping across a dense layout', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const kept = declutterLabels(dense(60, seed));
      expect(kept.length).toBeGreaterThan(0);
      expect(kept.length).toBeLessThan(60);
      for (let i = 0; i < kept.length; i++) {
        for (let j = i + 1; j < kept.length; j++) expect(boxesOverlap(kept[i], kept[j], LABEL_GAP_PX)).toBe(false);
      }
    }
  });

  it('keeps every label when they are all apart', () => {
    const boxes: LabelBox[] = [];
    for (let i = 0; i < 10; i++) boxes.push({ id: i + 1, cx: 100 + i * 200, cy: 100, w: 100, h: 24, priority: 1 });
    expect(declutterLabels(boxes)).toHaveLength(10);
  });

  it('the most important label wins a clash, and ties go to the lower id', () => {
    const a: LabelBox = { id: 5, cx: 100, cy: 100, w: 100, h: 24, priority: 10 };
    const b: LabelBox = { id: 2, cx: 110, cy: 100, w: 100, h: 24, priority: 50 };
    expect(declutterLabels([a, b]).map((x) => x.id)).toEqual([2]);
    const c: LabelBox = { ...a, id: 9, priority: 10 };
    expect(declutterLabels([c, a]).map((x) => x.id)).toEqual([5]);
    expect(declutterLabels([a, c]).map((x) => x.id)).toEqual([5]);
  });

  it('gives the same answer whatever order the labels arrive in', () => {
    const boxes = dense(40, 11);
    const fwd = declutterLabels(boxes).map((x) => x.id);
    const rev = declutterLabels([...boxes].reverse()).map((x) => x.id);
    expect(rev).toEqual(fwd);
  });

  it('lifts labels above their anchor and drops those outside the screen', () => {
    const cands: LabelCandidate[] = [
      { id: 1, sx: 500, sy: 400, w: 100, h: 24, priority: 1 },
      { id: 2, sx: -400, sy: 400, w: 100, h: 24, priority: 1 },
      { id: 3, sx: 500, sy: -200, w: 100, h: 24, priority: 1 },
    ];
    const boxes = candidateBoxes(cands, 1000, 800);
    expect(boxes.map((b) => b.id)).toEqual([1]);
    expect(boxes[0].cy).toBeLessThan(400);
  });

  it('picks the label under the pointer, skipping faded ones', () => {
    const shown = [
      { id: 1, cx: 200, cy: 100, w: 100, h: 24, priority: 5, alpha: 1 },
      { id: 2, cx: 200, cy: 100, w: 100, h: 24, priority: 4, alpha: 1 },
      { id: 3, cx: 500, cy: 100, w: 100, h: 24, priority: 3, alpha: LABEL_MIN_ALPHA / 2 },
    ];
    expect(pickLabel(shown, 210, 105)).toBe(1);
    expect(pickLabel(shown, 500, 100)).toBeNull();
    expect(pickLabel(shown, 20, 20)).toBeNull();
  });
});

describe('district sites', () => {
  it('puts each label on a tile that belongs to its district, bigger districts first', () => {
    const w = createShowcaseMetropolis();
    const civ = w.chosenCivId;
    const d1 = w.createDistrict(civ);
    const d2 = w.createDistrict(civ);
    for (const row of w.tiles) for (const t of row) if (t.districtId === d1.id || t.districtId === d2.id) t.districtId = null;
    // A ring-shaped district: its mean is empty, so the centre must still be one of its own tiles.
    for (let y = 20; y < 30; y++) for (let x = 20; x < 30; x++) if (x < 22 || x > 27 || y < 22 || y > 27) w.tiles[y][x].districtId = d1.id;
    for (let y = 60; y < 62; y++) for (let x = 60; x < 62; x++) w.tiles[y][x].districtId = d2.id;
    const sites = computeDistrictSites(w.tiles, w.districts, civ);
    const s1 = sites.find((s) => s.id === d1.id)!;
    const s2 = sites.find((s) => s.id === d2.id)!;
    expect(w.tiles[s1.ty][s1.tx].districtId).toBe(d1.id);
    expect(w.tiles[s2.ty][s2.tx].districtId).toBe(d2.id);
    expect(s1.tiles).toBeGreaterThan(s2.tiles);
    expect(sites.indexOf(s1)).toBeLessThan(sites.indexOf(s2));
    expect(computeDistrictSites(w.tiles, w.districts, civ + 99)).toEqual([]);
  });
});

describe('rename', () => {
  it('cleans names: trims, collapses spaces, caps the length, rejects empty', () => {
    expect(cleanDistrictName('  Old   Town  ')).toBe('Old Town');
    expect(cleanDistrictName('')).toBeNull();
    expect(cleanDistrictName('   ')).toBeNull();
    expect(cleanDistrictName(42 as unknown as string)).toBeNull();
    const long = cleanDistrictName('x'.repeat(100))!;
    expect(long.length).toBe(DISTRICT_NAME_MAX);
    expect(cleanDistrictName('Tab\there')).not.toMatch(/\t/);
  });

  it('renames through the same path, rejects bad names, and keeps the old name on a bad one', () => {
    const w = new WorldState();
    const d = w.createDistrict(w.chosenCivId);
    const before = d.name;
    expect(w.renameDistrict(d.id, '   ')).toBe(false);
    expect(w.renameDistrict(d.id, '')).toBe(false);
    expect(w.renameDistrict(9999, 'Nowhere')).toBe(false);
    expect(d.name).toBe(before);
    expect(d.customName).toBeUndefined();
    expect(w.renameDistrict(d.id, '  Harbour   Row ')).toBe(true);
    expect(d.name).toBe('Harbour Row');
    expect(d.customName).toBe(true);
    expect(w.renameDistrict(d.id, 'y'.repeat(80))).toBe(true);
    expect(d.name.length).toBe(DISTRICT_NAME_MAX);
  });

  it('survives a save and reload (serialize round trip)', () => {
    const w = new WorldState();
    const d = w.createDistrict(w.chosenCivId);
    const other = w.createDistrict(w.chosenCivId);
    expect(w.renameDistrict(d.id, 'Lantern Quay')).toBe(true);
    const back = WorldState.deserialize(w.serialize());
    const d2 = back.districts.find((x) => x.id === d.id)!;
    expect(d2.name).toBe('Lantern Quay');
    expect(d2.customName).toBe(true);
    const o2 = back.districts.find((x) => x.id === other.id)!;
    expect(o2.name).toBe(other.name);
    expect(o2.customName).toBeUndefined();
  });

  it('survives a snapshot round trip through JSON (undo / autosave path)', () => {
    const w = new WorldState();
    const d = w.createDistrict(w.chosenCivId);
    w.renameDistrict(d.id, 'The Cut');
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const back = new WorldState();
    back.restoreFromSnapshot(snap, true);
    const d2 = back.districts.find((x) => x.id === d.id)!;
    expect(d2.name).toBe('The Cut');
    expect(d2.customName).toBe(true);
  });

  it('loads an old save that has no customName flag, and the name stays as saved', () => {
    const w = new WorldState();
    const d = w.createDistrict(w.chosenCivId);
    w.renameDistrict(d.id, 'Old Save Row');
    const saved = JSON.parse(w.serialize());
    expect(saved.districts.some((dd: { customName?: boolean }) => dd.customName === true)).toBe(true);
    for (const dd of saved.districts) delete dd.customName; // what a save from before this feature looks like
    const back = WorldState.deserialize(JSON.stringify(saved));
    const d2 = back.districts.find((x) => x.id === d.id)!;
    expect(d2.name).toBe('Old Save Row');
    expect(d2.customName).toBeUndefined();
    expect(back.renameDistrict(d2.id, 'Fresh Name')).toBe(true);
  });
});

// [review-fix] L1: a label over a burning building is ghosted so the fire stays readable.
describe('district labels over an active incident', () => {
  const box = { cx: 300, cy: 200, w: 160, h: 20 };
  const spot = (sx: number, sy: number): IncidentSpot => ({ sx, sy, rx: 40, up: 60, down: 10 });

  it('detects an incident under, beside and far from the label', () => {
    expect(labelOverlapsIncident(box, [spot(300, 230)])).toBe(true); // flames rise into the label
    expect(labelOverlapsIncident(box, [spot(300 + 80 + 39, 205)])).toBe(true); // just inside the side reach
    expect(labelOverlapsIncident(box, [spot(300 + 80 + 41, 205)])).toBe(false); // just outside
    expect(labelOverlapsIncident(box, [spot(300, 400)])).toBe(false); // far below
    expect(labelOverlapsIncident(box, [spot(300, 40)])).toBe(false); // far above
    expect(labelOverlapsIncident(box, [])).toBe(false);
  });

  it('caps the opacity at LABEL_INCIDENT_ALPHA (about 0.25) only while it overlaps, and never raises a lower target', () => {
    expect(LABEL_INCIDENT_ALPHA).toBeCloseTo(0.25, 5);
    expect(incidentAdjustedAlpha(1, true)).toBe(LABEL_INCIDENT_ALPHA);
    expect(incidentAdjustedAlpha(1, false)).toBe(1);
    expect(incidentAdjustedAlpha(0.1, true)).toBe(0.1);
    expect(incidentAdjustedAlpha(0, true)).toBe(0);
    expect(LABEL_INCIDENT_ALPHA).toBeGreaterThan(LABEL_MIN_ALPHA); // still faintly there, so the name is not lost
  });
});
