/**
 * Calmer water (3D polish, design section 5): the water palette's HSL saturation is capped per depth band while hue and
 * lightness stay put, the shader's reef boosts are trimmed, and `__perfAB.waterSatCap = false` brings the old look back.
 * Foam, the sand -> shallow ramp breakpoints and the night tint must not move.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WORLD_CLIMATE_ORDER } from '../sim/climates.ts';
import type { MapPreset, WorldClimate } from '../types.ts';
import {
  WATER_SAT_CAP,
  WATER_SAT_CAP_TROPICAL_BONUS,
  capSaturation,
  getClimatePalette,
  getClimateWaterPalette,
  type ClimateWaterPalette,
} from '../render3d/climatePalettes.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import { getWaterClimateState, getWaterMaterial, setWaterClimate } from '../render3d/water3d.ts';

type RGB3 = readonly [number, number, number];
const BANDS = ['shallow', 'lagoon', 'shelf', 'mid', 'deep', 'abyss'] as const;
type Band = (typeof BANDS)[number];
const PRESETS: readonly (MapPreset | undefined)[] = [undefined, 'atoll_lagoon', 'archipelago_realms'];

function hsl(c: RGB3): { h: number; s: number; l: number } {
  const [r, g, b] = c;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h6 = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h6 * 60 + 360) % 360, s, l };
}
const luma = (c: RGB3): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const hueGap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

function setFlag(on: boolean): void {
  (globalThis as { __perfAB?: PerfAB }).__perfAB = { waterSatCap: on };
}
function withFlag<T>(on: boolean, fn: () => T): T {
  setFlag(on);
  try {
    return fn();
  } finally {
    delete (globalThis as { __perfAB?: PerfAB }).__perfAB;
  }
}
afterEach(() => {
  delete (globalThis as { __perfAB?: PerfAB }).__perfAB;
});

/** The pre-change palette, rebuilt from the raw per-climate constants and the two preset overrides. */
function rawPalette(climate: WorldClimate, preset: MapPreset | undefined): ClimateWaterPalette {
  const base = getClimatePalette(climate).water;
  if (preset === 'atoll_lagoon') {
    return {
      ...base,
      shallow: [Math.max(base.shallow[0], 0.36), Math.max(base.shallow[1], 0.97), Math.max(base.shallow[2], 0.91)],
      lagoon: [base.lagoon[0], Math.max(base.lagoon[1], 0.93), Math.max(base.lagoon[2], 0.88)],
      reefStrength: Math.max(base.reefStrength, 1.0),
    };
  }
  if (preset === 'archipelago_realms') return { ...base, reefStrength: Math.max(base.reefStrength, 0.65) };
  return base;
}
const bonusApplies = (climate: WorldClimate, preset: MapPreset | undefined): boolean =>
  climate === 'tropical' || preset === 'atoll_lagoon';

describe('capSaturation', () => {
  it('keeps hue and HSL lightness and lowers saturation to the cap', () => {
    const c: RGB3 = [0.32, 0.93, 0.86];
    const out = capSaturation(c, 0.58);
    const a = hsl(c);
    const b = hsl(out);
    expect(b.s).toBeCloseTo(0.58, 9);
    expect(b.l).toBeCloseTo(a.l, 9);
    expect(hueGap(a.h, b.h)).toBeLessThan(1e-6);
    for (const v of out) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('returns colours already at or below the cap unchanged, and never mutates its input', () => {
    const calm: RGB3 = [0.5, 0.6, 0.55];
    expect(capSaturation(calm, 0.9)).toEqual([0.5, 0.6, 0.55]);
    const grey: RGB3 = [0.4, 0.4, 0.4];
    expect(capSaturation(grey, 0.1)).toEqual([0.4, 0.4, 0.4]);
    const input: RGB3 = [0.1, 0.9, 0.8];
    capSaturation(input, 0.3);
    expect(input).toEqual([0.1, 0.9, 0.8]);
  });

  it('a cap of zero turns a colour into its lightness grey', () => {
    const out = capSaturation([0.2, 0.8, 0.6], 0);
    expect(out[0]).toBeCloseTo(0.5, 9);
    expect(out[1]).toBeCloseTo(0.5, 9);
    expect(out[2]).toBeCloseTo(0.5, 9);
  });
});

describe('calmer water palette: every climate x preset', () => {
  for (const climate of WORLD_CLIMATE_ORDER) {
    for (const preset of PRESETS) {
      const label = `${climate} / ${preset ?? 'no preset'}`;

      it(`${label}: saturation is capped, hue and lightness stay, sand and reef strength are untouched`, () => {
        const raw = withFlag(false, () => getClimateWaterPalette(climate, preset));
        const capped = withFlag(true, () => getClimateWaterPalette(climate, preset));
        const bonus = bonusApplies(climate, preset) ? WATER_SAT_CAP_TROPICAL_BONUS : 0;
        for (const band of BANDS) {
          const before = hsl(raw[band]);
          const after = hsl(capped[band]);
          expect(after.s, `${band} saturation`).toBeLessThanOrEqual(WATER_SAT_CAP[band] + bonus + 1e-6);
          expect(after.s, `${band} never gains saturation`).toBeLessThanOrEqual(before.s + 1e-9);
          expect(after.l, `${band} lightness`).toBeCloseTo(before.l, 6);
          expect(hueGap(before.h, after.h), `${band} hue`).toBeLessThan(1);
        }
        expect(capped.sand).toEqual(raw.sand);
        expect(capped.reefStrength).toBe(raw.reefStrength);
      });

      it(`${label}: depth gradient still falls shallow > lagoon > shelf > mid > deep > abyss`, () => {
        const pal = withFlag(true, () => getClimateWaterPalette(climate, preset));
        for (let i = 1; i < BANDS.length; i++) {
          const lighter = luma(pal[BANDS[i - 1]]);
          const darker = luma(pal[BANDS[i]]);
          expect(lighter, `${BANDS[i - 1]} vs ${BANDS[i]}`).toBeGreaterThan(darker);
        }
      });

      it(`${label}: flag off returns the raw constants`, () => {
        const off = withFlag(false, () => getClimateWaterPalette(climate, preset));
        expect(off).toEqual(rawPalette(climate, preset));
      });
    }
  }

  it('flag off keeps the historical temperate triples byte for byte', () => {
    const off = withFlag(false, () => getClimateWaterPalette('temperate'));
    expect(off.shallow).toEqual([0.32, 0.93, 0.86]);
    expect(off.lagoon).toEqual([0.12, 0.86, 0.84]);
    expect(off.shelf).toEqual([0.09, 0.69, 0.8]);
    expect(off.mid).toEqual([0.085, 0.48, 0.74]);
    expect(off.deep).toEqual([0.075, 0.35, 0.6]);
    expect(off.abyss).toEqual([0.052, 0.24, 0.46]);
    expect(off.sand).toEqual([0.93, 0.85, 0.58]);
    expect(off.reefStrength).toBe(0.35);
  });

  it('reef strength is the same with the cap on and off (naturalSetpieces asserts these)', () => {
    const cases: [WorldClimate, MapPreset | undefined, number][] = [
      ['temperate', 'atoll_lagoon', 1.0],
      ['tropical', 'living_pantheon', 1.0],
      ['nordic', 'alpine_fjord', 0],
      ['temperate', undefined, 0.35],
      ['mediterranean', undefined, 0.65],
      ['temperate', 'archipelago_realms', 0.65],
    ];
    for (const [climate, preset, expected] of cases) {
      expect(withFlag(true, () => getClimateWaterPalette(climate, preset)).reefStrength).toBe(expected);
      expect(withFlag(false, () => getClimateWaterPalette(climate, preset)).reefStrength).toBe(expected);
    }
  });

  it('temperate lands on the design values', () => {
    const pal = withFlag(true, () => getClimateWaterPalette('temperate'));
    const want: Record<Band, RGB3> = {
      shallow: [0.407, 0.843, 0.793],
      lagoon: [0.221, 0.759, 0.745],
      shelf: [0.187, 0.623, 0.703],
      mid: [0.165, 0.464, 0.66],
      deep: [0.135, 0.347, 0.54],
      abyss: [0.097, 0.244, 0.415],
    };
    // The design quotes three decimals (0.4075 is written 0.407), so compare within 0.001.
    for (const band of BANDS) {
      for (let i = 0; i < 3; i++) {
        expect(Math.abs(pal[band][i] - want[band][i]), `${band}[${i}] ${pal[band][i]}`).toBeLessThanOrEqual(0.001);
      }
    }
  });

  it('tropical and the atoll preset keep a little more colour than temperate', () => {
    const temperate = withFlag(true, () => hsl(getClimateWaterPalette('temperate').shallow).s);
    const tropical = withFlag(true, () => hsl(getClimateWaterPalette('tropical').shallow).s);
    const atoll = withFlag(true, () => hsl(getClimateWaterPalette('temperate', 'atoll_lagoon').shallow).s);
    expect(tropical).toBeCloseTo(WATER_SAT_CAP.shallow + WATER_SAT_CAP_TROPICAL_BONUS, 6);
    expect(atoll).toBeCloseTo(WATER_SAT_CAP.shallow + WATER_SAT_CAP_TROPICAL_BONUS, 6);
    expect(tropical).toBeGreaterThan(temperate);
  });

  it('is memoised: setWaterClimate asks for the palette every frame, so repeated calls share one object', () => {
    setFlag(true);
    expect(getClimateWaterPalette('tropical', 'atoll_lagoon')).toBe(getClimateWaterPalette('tropical', 'atoll_lagoon'));
    // ...and flipping the flag switches at once, without a stale cached palette.
    const on = getClimateWaterPalette('temperate');
    setFlag(false);
    const off = getClimateWaterPalette('temperate');
    setFlag(true);
    expect(off.shallow).toEqual([0.32, 0.93, 0.86]);
    expect(on.shallow).not.toEqual(off.shallow);
    expect(getClimateWaterPalette('temperate').shallow).toEqual(on.shallow);
  });
});

describe('water shader wiring', () => {
  const toSrgb = (lin: readonly [number, number, number]): RGB3 =>
    [Math.pow(lin[0], 1 / 2.2), Math.pow(lin[1], 1 / 2.2), Math.pow(lin[2], 1 / 2.2)];

  it('setWaterClimate feeds the capped palette to the lagoon uniform and flips the calm switch with the flag', () => {
    setFlag(true);
    setWaterClimate('temperate', undefined, 2026);
    const on = getWaterClimateState();
    expect(on.calm).toBe(1);
    expect(hsl(toSrgb(on.lagoon)).s).toBeLessThanOrEqual(WATER_SAT_CAP.lagoon + 1e-6);

    setFlag(false);
    setWaterClimate('temperate', undefined, 2026);
    const off = getWaterClimateState();
    expect(off.calm).toBe(0);
    const s = toSrgb(off.lagoon);
    expect(s[0]).toBeCloseTo(0.12, 6);
    expect(s[1]).toBeCloseTo(0.86, 6);
    expect(s[2]).toBeCloseTo(0.84, 6);
    expect(hsl(s).s).toBeGreaterThan(0.7);
  });

  /** Runs the material's onBeforeCompile on a stub shader that only has the anchors the patch replaces. */
  function patchedFragment(): string {
    const stub = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: '#include <common>\n#include <begin_vertex>\n',
      fragmentShader: [
        '#include <color_fragment>',
        '#include <common>',
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        '#include <roughnessmap_fragment>',
        '#include <emissivemap_fragment>',
        '#include <normal_fragment_maps>',
      ].join('\n'),
    };
    (getWaterMaterial().onBeforeCompile as unknown as (s: typeof stub, r: unknown) => void)(stub, null);
    expect(stub.uniforms.uWCalm).toBeDefined();
    return stub.fragmentShader;
  }

  it('trims the reef boosts (flag-gated) as the design lists them', () => {
    const f = patchedFragment();
    expect(f).toContain('uniform float uWCalm;');
    // reef lip: 1.18 -> 1.08 and weight 0.34 -> 0.28
    expect(f).toContain('wc = mix(wc, cShallow * mix(1.18, 1.08, uWCalm), lip * mix(0.34, 0.28, uWCalm) * (1.0 - uNight * 0.65));');
    // reef halo: 1.18 -> 1.08 (weight 0.36 unchanged)
    expect(f).toContain('wc = mix(wc, cShallow * mix(1.18, 1.08, uWCalm), haloMask * 0.36 * (1.0 - uNight * 0.55));');
    // coral mix and glow amount
    expect(f).toContain('reefMask * (mix(0.48, 0.40, uWCalm) + mix(0.26, 0.22, uWCalm) * clearT)');
    expect(f).toContain('reefGlowAmt = reefMask * (mix(0.28, 0.22, uWCalm) + mix(0.42, 0.34, uWCalm) * clearT);');
  });

  it('leaves foam, the sand -> shallow ramp breakpoints and the night tint untouched', () => {
    const f = patchedFragment();
    // foam
    expect(f).toContain('vec3 cFoam = pow(vec3(0.975, 0.996, 0.994), vec3(2.2));');
    expect(f).toContain('float foamAmt = clamp(max(foamCore * 0.92, foamRim * (0.76 + 0.24 * laceBreak)) + wash * 0.72 + surfCrests + stormWhitecaps, 0.0, 0.96);');
    expect(f).toContain('vec3 cFoamLit = mix(cFoamDay, cFoam * vec3(0.44, 0.56, 0.80), uNight);');
    expect(f).toContain('wc = mix(wc, cFoamLit, foamVis);');
    // depth ramp breakpoints
    expect(f).toContain('vec3 wc = mix(cSand, cShallow, smoothstep(0.04, 0.44, depW));');
    expect(f).toContain('wc = mix(wc, cLagoon, smoothstep(0.36, 0.98, depW));');
    expect(f).toContain('wc = mix(wc, cShelf, smoothstep(0.90, 1.66, depW));');
    expect(f).toContain('wc = mix(wc, cMid, smoothstep(1.56, 2.36, depW));');
    expect(f).toContain('wc = mix(wc, cDeep, smoothstep(2.60, 3.78, depW));');
    expect(f).toContain('wc = mix(wc, cAbyss, smoothstep(5.4, 9.4, depW));');
    // night tint
    expect(f).toContain('wc = mix(wc, wc * vec3(0.50, 0.64, 1.04), uNight);');
    // reefStrength driven thresholds
    expect(f).toContain('float patchTh = mix(0.66, 0.54, smoothstep(0.35, 1.0, uReefBoost));');
  });
});
