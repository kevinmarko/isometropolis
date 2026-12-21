import type { AaMode } from './antialias.ts';

/**
 * Light sharpening after MSAA, run inside the final grade pass (renderer3d.ts GradeShader).
 *
 * Why: on `high` the scene composes at 1x (getTierComposerDpr), where a lit window or a lane dash is one or two pixels
 * and every detail is its own small vertex-coloured triangle. MSAA averages every triangle edge, so it softens that
 * detail along with the long diagonals it is meant to smooth (showcase, SwiftShader: the edge-gradient measure fell
 * 14-19% against no AA). SMAA only blends long stair-stepped edges, so it keeps the detail and is not sharpened.
 *
 * How: contrast-adaptive sharpening after AMD FidelityFX CAS, 5-tap cross, per channel. The centre is pushed away
 * from its four neighbours by a negative weight, scaled down where the neighbourhood has little headroom to black or
 * white (`amp`), so flat areas are untouched and bright lamps grow no halos. It runs on the tone-mapped sRGB image,
 * before the grade's colour work and dither. Cost: four extra texture reads per pixel, no extra pass.
 */

/** Strength on `high` with MSAA (0 = off, 1 = the strongest CAS weight). Tuned on the showcase captures. */
export const AA_SHARPEN_MSAA = 0.4;

/** Weight on the neighbours at strength 1 (CAS's sharpest setting, -1/5). Keep in step with CAS_GLSL. */
const PEAK = 0.2;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Sharpening strength for the grade pass. A finite number override (`window.__isoAaSharpen`, for tuning and A/B
 * captures) wins, clamped to 0..1; otherwise only MSAA is sharpened.
 */
export function aaSharpenAmount(mode: AaMode, override?: unknown): number {
  if (typeof override === 'number' && Number.isFinite(override)) return clamp01(override);
  return mode === 'msaa' ? AA_SHARPEN_MSAA : 0;
}

/**
 * One channel of the sharpen, the JS mirror of `casSharpen` in CAS_GLSL (tests run on this). `c` is the centre,
 * `n s e w` its four neighbours, `k` the strength; all in 0..1.
 */
export function casSharpen(c: number, n: number, s: number, e: number, w: number, k: number): number {
  const kk = clamp01(k);
  if (!(kk > 0)) return c;
  const mn = Math.min(c, n, s, e, w);
  const mx = Math.max(c, n, s, e, w);
  const amp = Math.sqrt(clamp01(Math.min(mn, 1 - mx) / Math.max(mx, 1e-5)));
  const wt = -amp * PEAK * kk; // >= -0.2, so the divisor stays >= 0.2
  return clamp01((c + wt * (n + s + e + w)) / (1 + 4 * wt));
}

/** GLSL for the grade pass; must match `casSharpen` above, channel by channel. */
export const CAS_GLSL = `
vec3 casSharpen(sampler2D tex, vec2 uv, vec2 texel, float k) {
  vec3 c = texture2D(tex, uv).rgb;
  vec3 n = texture2D(tex, uv + vec2(0.0, texel.y)).rgb;
  vec3 s = texture2D(tex, uv - vec2(0.0, texel.y)).rgb;
  vec3 e = texture2D(tex, uv + vec2(texel.x, 0.0)).rgb;
  vec3 w = texture2D(tex, uv - vec2(texel.x, 0.0)).rgb;
  vec3 mn = min(c, min(min(n, s), min(e, w)));
  vec3 mx = max(c, max(max(n, s), max(e, w)));
  vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-5)), 0.0, 1.0));
  vec3 wt = -amp * (0.2 * clamp(k, 0.0, 1.0));
  return clamp((c + wt * (n + s + e + w)) / (1.0 + 4.0 * wt), 0.0, 1.0);
}
`;
