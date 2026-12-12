/**
 * Night identity for bridges and harbours: GPU-animated LED shows on bridge light lines and blinking channel buoys.
 * Pure data and a GLSL generator, no three.js import (same pattern as lcdSphere.ts / smoke.ts).
 *
 * How it reaches the screen
 *  - A builder tags the emissive vertices it wants animated with `ledTag(mode, idx)` or `buoyTag(pattern, phase)`.
 *    Both live in one band of the `aEmis` channel: INFRA_LIGHT_BASE (10) up to INFRA_LIGHT_END (12).
 *  - The chunk emissive shader (materials3d.ts `patchEmissive`) decodes the tag and animates from the shared clock
 *    `uLcdTime`, so a show or a blink costs no per-frame JavaScript, never touches geometry or attributes, and never
 *    rebuilds a chunk. It is dark by day because the glow is multiplied by `uNight`, and a builder simply does not
 *    emit lit vertices for an unpowered tile (buoys are solar and always lit).
 *  - `ledShowAt` / `buoyLightAt` are the CPU mirrors of the GLSL, used by the tests.
 *
 * Emissive bands in one `aEmis` channel: < 1 windows / neon, +2 infra, +3 coloured wash, +4 night-only light,
 * 8..10 LCD cells (lcdSphere.ts), 10..12 this file, >= 16 smoke (smoke.ts).
 */

export const INFRA_LIGHT_BASE = 10;
export const INFRA_LIGHT_END = 12;
/** Code resolution: 1 / 2048 is far above float32 resolution near 10..12 (about 1e-6). */
export const INFRA_LIGHT_STEPS = 2048;

/** LED shows take the first half of the band (10..11), buoys the second (11..12). */
export const LED_BAND_END = INFRA_LIGHT_BASE + 1;
export const LED_MODES = 4;
/** Light index within one show mode (running cell number along the bridge, wraps at this value). */
export const LED_IDX_COUNT = 512;
export const BUOY_PATTERN_COUNT = 8;
export const BUOY_PHASE_COUNT = 256;

export type LedMode = 0 | 1 | 2 | 3;
export const LED_MODE_NAMES = ['colour chase', 'slow pulse', 'marquee', 'reverse chase'] as const;

/** Emissive tag of LED cell `idx` (0..511) running show `mode` (0..3). */
export function ledTag(mode: number, idx: number): number {
  const m = Math.max(0, Math.min(LED_MODES - 1, Math.floor(mode)));
  const i = ((Math.floor(idx) % LED_IDX_COUNT) + LED_IDX_COUNT) % LED_IDX_COUNT;
  return INFRA_LIGHT_BASE + (m * LED_IDX_COUNT + i) / INFRA_LIGHT_STEPS;
}

/** Emissive tag of a buoy light with blink `pattern` (0..7) and start offset `phase` (0..255). */
export function buoyTag(pattern: number, phase: number): number {
  const p = Math.max(0, Math.min(BUOY_PATTERN_COUNT - 1, Math.floor(pattern)));
  const f = ((Math.floor(phase) % BUOY_PHASE_COUNT) + BUOY_PHASE_COUNT) % BUOY_PHASE_COUNT;
  return LED_BAND_END + (p * BUOY_PHASE_COUNT + f) / INFRA_LIGHT_STEPS;
}

export function isInfraLightEmis(e: number): boolean {
  return e >= INFRA_LIGHT_BASE && e < INFRA_LIGHT_END;
}
export function isLedEmis(e: number): boolean {
  return e >= INFRA_LIGHT_BASE && e < LED_BAND_END;
}
export function isBuoyEmis(e: number): boolean {
  return e >= LED_BAND_END && e < INFRA_LIGHT_END;
}

/** Inverse of `ledTag` (the shader does the same arithmetic). */
export function decodeLedTag(e: number): { mode: number; idx: number } {
  const q = Math.floor((e - INFRA_LIGHT_BASE) * INFRA_LIGHT_STEPS + 0.5);
  const mode = Math.floor(q / LED_IDX_COUNT);
  return { mode, idx: q - mode * LED_IDX_COUNT };
}

/** Inverse of `buoyTag`. */
export function decodeBuoyTag(e: number): { pattern: number; phase: number } {
  const q = Math.floor((e - INFRA_LIGHT_BASE) * INFRA_LIGHT_STEPS + 0.5) - INFRA_LIGHT_STEPS;
  const pattern = Math.floor(q / BUOY_PHASE_COUNT);
  return { pattern, phase: q - pattern * BUOY_PHASE_COUNT };
}

/** Blink characters, loosely after IALA light rhythms. Times in seconds; up to two "on" windows per period. */
export interface BuoyPattern {
  name: string;
  period: number;
  /** [start, end] of each lit window inside the period; an unused second window is [0, 0]. */
  on: readonly [readonly [number, number], readonly [number, number]];
}

export const BUOY_PATTERNS: readonly BuoyPattern[] = [
  { name: 'Fl 4s', period: 4, on: [[0, 0.7], [0, 0]] },
  { name: 'Fl(2) 6s', period: 6, on: [[0, 0.5], [1.2, 1.7]] },
  { name: 'Q', period: 1, on: [[0, 0.3], [0, 0]] },
  { name: 'Iso 4s', period: 4, on: [[0, 2], [0, 0]] },
  { name: 'Oc 4s', period: 4, on: [[0, 3], [0, 0]] },
  { name: 'LFl 8s', period: 8, on: [[0, 2], [0, 0]] },
  { name: 'Fl 3s', period: 3, on: [[0, 0.6], [0, 0]] },
  { name: 'F (steady)', period: 4, on: [[-1, 5], [0, 0]] },
];
/** Pattern ids the harbour builder uses. */
export const BUOY_PATTERN_RED = 0;
export const BUOY_PATTERN_GREEN = 6;
export const BUOY_PATTERN_FAIRWAY = 5;

/** Soft edge (seconds) on a blink so it never aliases to a hard pop. */
const BLINK_EDGE = 0.06;

const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const fract = (x: number): number => x - Math.floor(x);

function blinkWindow(ph: number, a0: number, a1: number): number {
  return sstep(a0, a0 + BLINK_EDGE, ph) * (1 - sstep(a1 - BLINK_EDGE, a1, ph));
}

/** Brightness 0..1 of a buoy light at clock `t` seconds. Mirror of the GLSL `ilBuoy`. */
export function buoyLightAt(pattern: number, phase: number, t: number): number {
  const p = BUOY_PATTERNS[Math.max(0, Math.min(BUOY_PATTERN_COUNT - 1, Math.floor(pattern)))];
  const x = t + (phase / BUOY_PHASE_COUNT) * p.period;
  const ph = x - Math.floor(x / p.period) * p.period;
  return Math.max(blinkWindow(ph, p.on[0][0], p.on[0][1]), blinkWindow(ph, p.on[1][0], p.on[1][1]));
}

const pal = (h: number): [number, number, number] => [
  0.5 + 0.5 * Math.cos(6.2831853 * (h + 0.0)),
  0.5 + 0.5 * Math.cos(6.2831853 * (h + 0.33)),
  0.5 + 0.5 * Math.cos(6.2831853 * (h + 0.67)),
];

/** Level 0..1 and colour of LED cell `idx` in show `mode` at clock `t`. Mirror of the GLSL `ilLed`. */
export function ledShowAt(mode: number, idx: number, t: number): { level: number; rgb: [number, number, number] } {
  if (mode < 0.5) {
    const w = 0.5 + 0.5 * Math.sin(idx * 0.55 - t * 3.0);
    return { level: 0.3 + 0.7 * w * w, rgb: pal(idx * 0.011 - t * 0.04) };
  }
  if (mode < 1.5) {
    const p = 0.5 + 0.5 * Math.sin(t * 0.8 + idx * 0.02);
    const k = 0.5 + 0.5 * Math.sin(t * 0.1);
    return {
      level: 0.35 + 0.65 * p,
      rgb: [0.45 + (1.0 - 0.45) * k, 0.8 + (0.5 - 0.8) * k, 1.0 + (0.9 - 1.0) * k],
    };
  }
  if (mode < 2.5) {
    const d = fract(idx * 0.25 - t * 2.0);
    return { level: 0.12 + 0.88 * (0.25 >= d ? 1 : 0), rgb: [1.0, 0.82, 0.55] };
  }
  const w = 0.5 + 0.5 * Math.sin(idx * 0.55 + t * 3.0);
  return { level: 0.3 + 0.7 * w * w, rgb: pal(0.5 - idx * 0.011 + t * 0.04) };
}

const f1 = (n: number): string => n.toFixed(3);

/** GLSL helper functions for the fragment shader (declared once, after the uniforms). */
export function infraLightGlslFunctions(): string {
  const arr = (name: string, vals: number[]): string => `const float ${name}[${vals.length}] = float[${vals.length}](${vals.map(f1).join(', ')});`;
  return [
    arr('IL_PERIOD', BUOY_PATTERNS.map((p) => p.period)),
    arr('IL_A0', BUOY_PATTERNS.map((p) => p.on[0][0])),
    arr('IL_A1', BUOY_PATTERNS.map((p) => p.on[0][1])),
    arr('IL_B0', BUOY_PATTERNS.map((p) => p.on[1][0])),
    arr('IL_B1', BUOY_PATTERNS.map((p) => p.on[1][1])),
    'float ilWin(float ph, float a0, float a1) {',
    `  return smoothstep(a0, a0 + ${f1(BLINK_EDGE)}, ph) * (1.0 - smoothstep(a1 - ${f1(BLINK_EDGE)}, a1, ph));`,
    '}',
    'float ilBuoy(float pat, float phase, float t) {',
    '  int p = int(pat);',
    '  float per = IL_PERIOD[p];',
    `  float ph = mod(t + phase / ${f1(BUOY_PHASE_COUNT)} * per, per);`,
    '  return max(ilWin(ph, IL_A0[p], IL_A1[p]), ilWin(ph, IL_B0[p], IL_B1[p]));',
    '}',
    'vec3 ilPal(float h) { return 0.5 + 0.5 * cos(6.2831853 * (h + vec3(0.0, 0.33, 0.67))); }',
    'void ilLed(float mode, float idx, float t, out float lvl, out vec3 col) {',
    '  if (mode < 0.5) {',
    '    float w = 0.5 + 0.5 * sin(idx * 0.55 - t * 3.0);',
    '    lvl = 0.3 + 0.7 * w * w;',
    '    col = ilPal(idx * 0.011 - t * 0.04);',
    '  } else if (mode < 1.5) {',
    '    float p = 0.5 + 0.5 * sin(t * 0.8 + idx * 0.02);',
    '    lvl = 0.35 + 0.65 * p;',
    '    col = mix(vec3(0.45, 0.8, 1.0), vec3(1.0, 0.5, 0.9), 0.5 + 0.5 * sin(t * 0.1));',
    '  } else if (mode < 2.5) {',
    '    float d = fract(idx * 0.25 - t * 2.0);',
    '    lvl = 0.12 + 0.88 * step(d, 0.25);',
    '    col = vec3(1.0, 0.82, 0.55);',
    '  } else {',
    '    float w = 0.5 + 0.5 * sin(idx * 0.55 + t * 3.0);',
    '    lvl = 0.3 + 0.7 * w * w;',
    '    col = ilPal(0.5 - idx * 0.011 + t * 0.04);',
    '  }',
    '}',
  ].join('\n');
}

/**
 * Fragment-shader statements for patchEmissive. Needs `vEmis`, `hue`, `vE`, `glowCol`, `diffuseColor` and
 * `uLcdTime` in scope. LED cells show their housing colour by day and glow only through `vE * uNight`.
 */
export function infraLightGlslBlock(): string {
  const base = INFRA_LIGHT_BASE.toFixed(1);
  const end = INFRA_LIGHT_END.toFixed(1);
  const steps = INFRA_LIGHT_STEPS.toFixed(1);
  return [
    `  if (vEmis >= ${base} && vEmis < ${end}) {`,
    `    float ilQ = floor((vEmis - ${base}) * ${steps} + 0.5);`,
    `    if (ilQ < ${steps}) {`,
    `      float ilMode = floor(ilQ / ${LED_IDX_COUNT.toFixed(1)});`,
    `      float ilIdx = ilQ - ilMode * ${LED_IDX_COUNT.toFixed(1)};`,
    '      float ilLvl;',
    '      vec3 ilCol;',
    '      ilLed(ilMode, ilIdx, uLcdTime, ilLvl, ilCol);',
    '      vE = ilLvl;',
    '      glowCol = ilCol;',
    '      diffuseColor.rgb = vec3(0.12, 0.14, 0.17);',
    '    } else {',
    `      float ilB = ilQ - ${steps};`,
    `      float ilPat = floor(ilB / ${BUOY_PHASE_COUNT.toFixed(1)});`,
    `      float ilPh = ilB - ilPat * ${BUOY_PHASE_COUNT.toFixed(1)};`,
    '      vE = ilBuoy(ilPat, ilPh, uLcdTime);',
    '      glowCol = hue;',
    '    }',
    '  }',
  ].join('\n');
}
