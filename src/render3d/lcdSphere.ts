/**
 * The Sphere casino's LCD skin: a 64 x 28 pixel screen wrapped around the orb, scrolling a strip of pixel-art emoji
 * around its equator (think the real Las Vegas Sphere). Pure data and a GLSL generator, no three.js import.
 *
 * How it reaches the screen
 *  - The builder tags every cell of the orb with an emissive value `LCD_EMIS_BASE + (row * LCD_COLS + col) / LCD_EMIS_STEPS`.
 *  - The chunk emissive shader (materials3d.ts patchEmissive) decodes that back to (row, col) and runs `lcdPixel`
 *    with the shared clock, so the picture animates on the GPU without ever rebuilding the chunk mesh.
 *  - `lcdSpritePixel` is the CPU mirror of that lookup, used by the tests.
 */

export const LCD_COLS = 64;
export const LCD_ROWS = 28;
/** Emissive value band reserved for LCD cells (buildings use < 1, infrastructure +2, night-only light +4). */
export const LCD_EMIS_BASE = 8;
/** Cell index resolution: 2048 > 64 * 28 = 1792, and 1 / 2048 is far above float32 resolution near 8. */
export const LCD_EMIS_STEPS = 2048;
/** Sprite cell: 7 x 7 pixels plus one blank column, so 8 emoji exactly fill the 64 columns. */
export const LCD_SPRITE_W = 7;
export const LCD_SPRITE_H = 7;
export const LCD_SPRITE_PITCH = 8;
/** First row of the emoji strip (rows 10..16 straddle the equator of the 28-row sphere). */
export const LCD_EMOJI_ROW = 10;
/** Marquee chase-light rows above and below the strip. */
export const LCD_MARQUEE_ROWS: readonly [number, number] = [8, 18];
/** Columns scrolled per second (the picture advances in whole pixels like a real LED wall). */
export const LCD_SCROLL_PER_SEC = 8;

/** `#` = primary colour, `o` = secondary colour, `.` = dark. */
export interface LcdSprite {
  name: string;
  rows: readonly string[];
  primary: string;
  secondary: string;
}

export const LCD_SPRITES: readonly LcdSprite[] = [
  {
    name: 'smiley',
    primary: '#ffd23a',
    secondary: '#ffd23a',
    rows: ['..###..', '.#####.', '##.#.##', '#######', '#.###.#', '.#...#.', '..###..'],
  },
  {
    name: 'heart',
    primary: '#ff2d55',
    secondary: '#ffa0b4',
    rows: ['.##.##.', '#o#####', '#######', '#######', '.#####.', '..###..', '...#...'],
  },
  {
    name: 'star',
    primary: '#ffe14d',
    secondary: '#ffe14d',
    rows: ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '.#...#.'],
  },
  {
    name: 'dice',
    primary: '#c4d4ff',
    secondary: '#c4d4ff',
    rows: ['#######', '##.#.##', '#######', '###.###', '#######', '##.#.##', '#######'],
  },
  {
    name: 'seven',
    primary: '#ff2a2a',
    secondary: '#ffcf4a',
    rows: ['ooooooo', '#####.o', '....#o.', '...#o..', '..#o...', '..#o...', '..#o...'],
  },
  {
    name: 'diamond',
    primary: '#35e6ff',
    secondary: '#a8f4ff',
    rows: ['...#...', '..#o#..', '.#####.', '#######', '.#####.', '..###..', '...#...'],
  },
  {
    name: 'cocktail',
    primary: '#ff4fd8',
    secondary: '#7dff6a',
    rows: ['#######', '.##o##.', '..###..', '...#...', '...#...', '...#...', '..###..'],
  },
  {
    name: 'note',
    primary: '#5cff8a',
    secondary: '#5cff8a',
    rows: ['...####', '...#..#', '...#...', '...#...', '.###...', '####...', '.##....'],
  },
];

/** Emissive tag for the cell at (row, col). */
export function lcdEmisTag(row: number, col: number): number {
  return LCD_EMIS_BASE + (row * LCD_COLS + col) / LCD_EMIS_STEPS;
}

/** Inverse of `lcdEmisTag` (the shader does the same arithmetic). */
export function lcdDecodeEmis(e: number): { row: number; col: number } {
  const q = Math.floor((e - LCD_EMIS_BASE) * LCD_EMIS_STEPS + 0.5);
  const row = Math.floor(q / LCD_COLS);
  return { row, col: q - row * LCD_COLS };
}

/** Which sprite pixel shows at (row, col) after `scroll` columns of travel: 0 dark, 1 primary, 2 secondary. */
export function lcdSpritePixel(row: number, col: number, scroll: number): 0 | 1 | 2 {
  const sy = row - LCD_EMOJI_ROW;
  if (sy < 0 || sy >= LCD_SPRITE_H) return 0;
  const c = (((col + scroll) % LCD_COLS) + LCD_COLS) % LCD_COLS;
  const si = Math.floor(c / LCD_SPRITE_PITCH);
  const sx = c - si * LCD_SPRITE_PITCH;
  if (sx >= LCD_SPRITE_W) return 0;
  const ch = LCD_SPRITES[si].rows[sy][sx];
  return ch === '#' ? 1 : ch === 'o' ? 2 : 0;
}

const maskOf = (row: string, ch: string): number => {
  let m = 0;
  for (let x = 0; x < LCD_SPRITE_W; x++) if (row[x] === ch) m |= 1 << (LCD_SPRITE_W - 1 - x);
  return m;
};

const glslVec3 = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number): string => (v / 255).toFixed(3);
  return `vec3(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
};

/**
 * GLSL helpers for the fragment shader: `float lcdPixel(float row, float col, float t, out vec3 colour)` returns the
 * cell brightness (0..1) and its colour. Built from the same data as the CPU mirror above.
 */
export function lcdGlslSource(): string {
  const n = LCD_SPRITES.length;
  const pri: number[] = [];
  const sec: number[] = [];
  for (const s of LCD_SPRITES) {
    for (const r of s.rows) {
      pri.push(maskOf(r, '#'));
      sec.push(maskOf(r, 'o'));
    }
  }
  return [
    `const int LCD_PRI[${pri.length}] = int[${pri.length}](${pri.join(', ')});`,
    `const int LCD_SEC[${sec.length}] = int[${sec.length}](${sec.join(', ')});`,
    `const vec3 LCD_PCOL[${n}] = vec3[${n}](${LCD_SPRITES.map((s) => glslVec3(s.primary)).join(', ')});`,
    `const vec3 LCD_SCOL[${n}] = vec3[${n}](${LCD_SPRITES.map((s) => glslVec3(s.secondary)).join(', ')});`,
    'float lcdPixel(float row, float col, float t, out vec3 outCol) {',
    `  float scroll = floor(t * ${LCD_SCROLL_PER_SEC.toFixed(1)});`,
    // background: a slow blue-violet colour wash, dim like an LCD showing "black"
    '  float wash = 0.5 + 0.5 * sin(col * 0.25 + row * 0.55 - t * 2.6);',
    '  outCol = mix(vec3(0.04, 0.16, 1.0), vec3(0.05, 0.75, 0.85), wash);',
    '  float lit = 0.16;',
    // a ripple sweeping up the orb and random sparkle pixels, so the whole skin is alive, not only the emoji strip
    '  float ripple = smoothstep(0.82, 1.0, sin(row * 0.55 - t * 3.2));',
    '  float spark = step(0.962, fract(sin(dot(vec2(row, col) + floor(t * 5.0), vec2(12.9898, 78.233))) * 43758.5453));',
    '  lit += 0.16 * ripple + 0.5 * spark;',
    `  float sy = row - ${LCD_EMOJI_ROW.toFixed(1)};`,
    `  if (sy >= 0.0 && sy < ${LCD_SPRITE_H.toFixed(1)}) {`,
    // the strip itself sits on a darker panel so the emoji pop
    '    lit = 0.02;',
    `    float c = mod(col + scroll, ${LCD_COLS.toFixed(1)});`,
    `    float s = floor(c / ${LCD_SPRITE_PITCH.toFixed(1)});`,
    `    float sx = c - s * ${LCD_SPRITE_PITCH.toFixed(1)};`,
    `    if (sx < ${LCD_SPRITE_W.toFixed(1)}) {`,
    `      int k = int(s) * ${LCD_SPRITE_H} + int(sy);`,
    `      int sh = ${LCD_SPRITE_W - 1} - int(sx);`,
    '      if (((LCD_PRI[k] >> sh) & 1) == 1) { outCol = LCD_PCOL[int(s)]; lit = 0.55; }',
    '      else if (((LCD_SEC[k] >> sh) & 1) == 1) { outCol = LCD_SCOL[int(s)]; lit = 0.55; }',
    '    }',
    `  } else if (row == ${LCD_MARQUEE_ROWS[0].toFixed(1)} || row == ${LCD_MARQUEE_ROWS[1].toFixed(1)}) {`,
    // chase lights running opposite ways above and below the strip
    `    float dir = row == ${LCD_MARQUEE_ROWS[0].toFixed(1)} ? -1.0 : 1.0;`,
    '    if (mod(col + dir * scroll * 2.0, 4.0) < 1.0) { outCol = vec3(1.0, 0.72, 0.18); lit = 0.5; }',
    '  }',
    '  return lit * (0.92 + 0.08 * sin(t * 3.0));',
    '}',
  ].join('\n');
}
