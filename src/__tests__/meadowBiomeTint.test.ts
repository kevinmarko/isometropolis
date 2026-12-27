import { describe, expect, it } from 'vitest';
import { getClimateTerrainPalette } from '../render3d/climatePalettes.ts';
import { applyMeadowTint } from '../render3d/terrain3d.ts';
import { rgb, type RGB } from '../render3d/geoKit.ts';

const dist = (a: RGB, b: RGB): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('Meadow moisture & elevation biome tinting', () => {
  const base = rgb('#66983a');
  const pal = getClimateTerrainPalette('temperate');

  it('tints damp plains deeper/richer and dry plains paler than neutral moisture', () => {
    const neutral = applyMeadowTint(base, 12, 18, pal, 'Summer', false, 50, 1);
    const damp = applyMeadowTint(base, 12, 18, pal, 'Summer', false, 90, 1);
    const dry = applyMeadowTint(base, 12, 18, pal, 'Summer', false, 12, 1);

    expect(dist(damp, neutral)).toBeGreaterThan(0.01);
    expect(dist(dry, neutral)).toBeGreaterThan(0.01);
    // Dry grass should be brighter (higher luminance) than damp meadow
    const lum = (c: RGB) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    expect(lum(dry)).toBeGreaterThan(lum(damp));
  });

  it('gently shifts upland plains relative to lowland basins', () => {
    const low = applyMeadowTint(base, 24, 24, pal, 'Summer', false, 50, 1.0);
    const high = applyMeadowTint(base, 24, 24, pal, 'Summer', false, 50, 2.2);
    expect(dist(high, low)).toBeGreaterThan(0.005);
  });

  it('suppresses meadow tinting completely during snowy Winter', () => {
    const snowy = applyMeadowTint(base, 12, 18, pal, 'Winter', true, 95, 2.2);
    expect(snowy).toEqual(base);
    const mild = applyMeadowTint(base, 12, 18, pal, 'Winter', false, 95, 2.2);
    expect(dist(mild, base)).toBeGreaterThan(0.005);
  });
});
