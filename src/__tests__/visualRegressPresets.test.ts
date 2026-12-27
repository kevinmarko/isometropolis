import { describe, expect, it } from 'vitest';
// @ts-expect-error ESM tool script without .d.ts
import { VISUAL_PRESETS, parseShots, resolvePresetShots } from '../../tools/captureLib.mjs';
// @ts-expect-error ESM tool script without .d.ts
import { parseVisualRegressArgs, summarizeVisualRegressRun } from '../../tools/visual-regress.mjs';

describe('visual-regress multi-season presets', () => {
  it('parses legacy shots unchanged and supports season/climate/wx key=value modifiers', () => {
    const legacy = parseShots('coast:116,126,1.2,0.38,0');
    expect(legacy).toEqual([{ name: 'coast', x: 116, y: 126, zoom: 1.2, day: 0.38, rot: 0 }]);

    const extended = parseShots(
      'w:116,126,1.2,0.4,0,season=Winter,climate=nordic,snow=0.6,winter=1,rain=0.1,fog=0.2,wet=0.3,cloud=0.4'
    );
    expect(extended).toEqual([
      {
        name: 'w',
        x: 116,
        y: 126,
        zoom: 1.2,
        day: 0.4,
        rot: 0,
        season: 'Winter',
        climate: 'nordic',
        wx: { snow: 0.6, winter: 1, rain: 0.1, fog: 0.2, wet: 0.3, cloud: 0.4 },
      },
    ]);
  });

  it('resolves default, winter, autumn, night, climate, and deduplicated all presets', () => {
    expect(Object.keys(VISUAL_PRESETS)).toEqual(['default', 'winter', 'autumn', 'night', 'climate']);
    expect(resolvePresetShots('default')).toHaveLength(7);
    expect(resolvePresetShots('winter').every((s: { season?: string }) => s.season === 'Winter')).toBe(true);
    expect(resolvePresetShots('autumn').every((s: { season?: string }) => s.season === 'Autumn')).toBe(true);
    expect(resolvePresetShots('night').every((s: { day: number }) => s.day >= 0.85)).toBe(true);
    const climates = new Set(resolvePresetShots('climate').map((s: { climate?: string }) => s.climate));
    expect(climates).toEqual(new Set(['arid', 'tropical', 'nordic', 'mediterranean']));

    const combo = resolvePresetShots('winter,autumn,winter');
    expect(combo).toHaveLength(7);
    const all = resolvePresetShots('all');
    const names = all.map((s: { name: string }) => s.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBe(22);
  });

  it('validates --preset CLI flag and includes preset metadata in summary reports', () => {
    const ok = parseVisualRegressArgs(['--preset=winter,night', '--ci']);
    expect(ok.ok).toBe(true);
    expect(ok.config.preset).toBe('winter,night');

    const bad = parseVisualRegressArgs(['--preset=invalid_season']);
    expect(bad.ok).toBe(false);
    expect(bad.exitCode).toBe(2);

    const summary = summarizeVisualRegressRun({
      threshold: 0.01,
      pixelTol: 16,
      maxMean: 3,
      preset: 'climate',
      shotReports: [{ name: 'climate_arid', status: 'ok', season: 'Summer', climate: 'arid', day: 0.4 }],
    });
    expect(summary.preset).toBe('climate');
    expect(summary.pass).toBe(true);
  });
});
