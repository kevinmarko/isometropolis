import { describe, expect, it } from 'vitest';
import {
  COASTER_MPH_PER_UNIT,
  CUSTOM_COASTER_PRESETS,
  coasterMph,
  compileCustomCoasterSpec,
  computeCoasterTelemetry,
  type CoasterTrackSpec,
} from '../render3d/buildings/ridePaths.ts';
import { createPresetGrid, encodeMiniParkGrid } from '../sim/themeParkMinigame.ts';
import type { CustomCoasterDesign, CustomCoasterPresetId } from '../types.ts';

const HEIGHTS = [0.75, 1, 1.35];

interface Track {
  name: string;
  preset: CustomCoasterPresetId;
  design: Partial<CustomCoasterDesign>;
  spec: CoasterTrackSpec;
}

function everyTrack(): Track[] {
  const layouts: Array<{ name: string; design: Partial<CustomCoasterDesign> }> = (
    Object.keys(CUSTOM_COASTER_PRESETS) as CustomCoasterPresetId[]
  )
    .filter((p) => p !== 'mini_park_custom')
    .map((preset) => ({ name: preset, design: { preset, archetype: CUSTOM_COASTER_PRESETS[preset].recommendedArchetype } }));
  for (const g of ['starter', 'pro_loop'] as const) {
    layouts.push({
      name: `mini-park ${g}`,
      design: { preset: 'mini_park_custom', gridCode: encodeMiniParkGrid(createPresetGrid(g)) },
    });
  }
  return layouts.flatMap(({ name, design }) =>
    HEIGHTS.map((heightScale) => ({
      name: `${name} at height ${heightScale}`,
      preset: design.preset!,
      design: { ...design, heightScale },
      spec: compileCustomCoasterSpec({ ...design, heightScale }, 1),
    }))
  );
}

describe('custom coaster speed', () => {
  const tracks = everyTrack();
  const lifted = tracks.filter((t) => t.spec.isLiftPt.some(Boolean) && t.preset !== 'mini_park_custom');
  const launched = tracks.filter((t) => t.spec.isLaunchPt.some(Boolean));

  it('turns track speed into miles per hour', () => {
    expect(coasterMph(2)).toBeCloseTo(2 * COASTER_MPH_PER_UNIT);
  });

  it('the train crawls from the station to the top of the lift', () => {
    expect(lifted.length).toBeGreaterThanOrEqual(12);
    for (const { name, spec } of lifted) {
      const first = spec.isLiftPt.indexOf(true);
      let top = first;
      while (spec.isLiftPt[top + 1]) top++;
      for (let i = 0; i <= top; i++) expect(coasterMph(spec.samples[i].speed), `${name}, point ${i}`).toBeLessThan(22);
    }
  });

  it('a launch coaster is fastest at the end of its launch or after it', () => {
    expect(launched.length).toBeGreaterThanOrEqual(3);
    for (const { name, spec } of launched) {
      const speeds = spec.samples.map((s) => s.speed);
      const first = spec.isLaunchPt.indexOf(true);
      const last = spec.isLaunchPt.lastIndexOf(true);
      expect(Math.max(...speeds.slice(0, last)), name).toBeLessThan(Math.max(...speeds.slice(last)));
      for (let i = 0; i < first; i++) expect(coasterMph(speeds[i]), `${name}, point ${i}`).toBeLessThan(22);
      for (let i = first + 1; i <= last; i++) expect(speeds[i], `${name}, point ${i}`).toBeGreaterThan(speeds[i - 1]);
    }
  });

  it('top speed shown equals the fastest point on the track', () => {
    for (const { name, spec, design } of tracks) {
      const fastest = Math.max(...spec.samples.map((s) => s.speed));
      expect(computeCoasterTelemetry(spec, design).topSpeedMph, name).toBe(Math.round(coasterMph(fastest)));
    }
  });

  it('speed never jumps more than 0.6 between points outside a launch', () => {
    for (const { name, spec } of tracks) {
      const n = spec.samples.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (spec.isLaunchPt[i] || spec.isLaunchPt[j]) continue;
        expect(Math.abs(spec.samples[j].speed - spec.samples[i].speed), `${name}, points ${i} and ${j}`).toBeLessThanOrEqual(0.6);
      }
    }
  });

  it('a drawn circuit whose loops come before its lift still has the speed to get round them', () => {
    for (const { name, spec } of tracks.filter((t) => t.preset === 'mini_park_custom')) {
      const loops = spec.samples.filter((s) => s.isLoop);
      expect(loops.length, name).toBeGreaterThan(0);
      for (const s of loops) expect(coasterMph(s.speed), name).toBeGreaterThan(18);
      expect(coasterMph(Math.max(...loops.map((s) => s.speed))), name).toBeGreaterThan(40);
    }
  });

  it('the train never stands still on the way round', () => {
    for (const { name, spec } of tracks) {
      for (const s of spec.samples) expect(s.speed, name).toBeGreaterThan(0.2);
      expect(spec.cycleDurationSec, name).toBeLessThan(60);
    }
  });
});
