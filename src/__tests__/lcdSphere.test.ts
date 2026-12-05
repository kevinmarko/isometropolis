/**
 * The Sphere casino's LCD skin: sprite data, cell tagging, the GLSL built from it, and the powered / unpowered builds.
 */
import { describe, expect, it } from 'vitest';
import {
  LCD_COLS,
  LCD_EMIS_BASE,
  LCD_EMOJI_ROW,
  LCD_ROWS,
  LCD_SPRITES,
  LCD_SPRITE_H,
  LCD_SPRITE_PITCH,
  LCD_SPRITE_W,
  lcdDecodeEmis,
  lcdEmisTag,
  lcdGlslSource,
  lcdSpritePixel,
} from '../render3d/lcdSphere.ts';

describe('Sphere LCD: sprite strip', () => {
  it('has 8 emoji that exactly fill the 64 columns, each a clean 7 x 7 bitmap', () => {
    expect(LCD_SPRITES.length * LCD_SPRITE_PITCH).toBe(LCD_COLS);
    for (const s of LCD_SPRITES) {
      expect(s.rows, s.name).toHaveLength(LCD_SPRITE_H);
      for (const r of s.rows) {
        expect(r, s.name).toHaveLength(LCD_SPRITE_W);
        expect(r, s.name).toMatch(/^[#o.]+$/);
      }
      expect(s.rows.join('').includes('#'), `${s.name} lights some pixels`).toBe(true);
    }
  });

  it('keeps the strip on the sphere and between the marquee rows', () => {
    expect(LCD_EMOJI_ROW).toBeGreaterThan(0);
    expect(LCD_EMOJI_ROW + LCD_SPRITE_H).toBeLessThanOrEqual(LCD_ROWS);
  });

  it('scrolls: the same screen cell shows the next pixel column after one step of travel', () => {
    // the smiley's top row is "..###..": its first lit column is x = 2
    const row = LCD_EMOJI_ROW;
    expect(lcdSpritePixel(row, 2, 0)).toBe(1);
    expect(lcdSpritePixel(row, 1, 0)).toBe(0);
    expect(lcdSpritePixel(row, 1, 1)).toBe(1);
    // wraps around the whole sphere
    expect(lcdSpritePixel(row, 2, LCD_COLS)).toBe(1);
    // the blank gap column between emoji and rows outside the strip stay dark
    expect(lcdSpritePixel(row, LCD_SPRITE_W, 0)).toBe(0);
    expect(lcdSpritePixel(LCD_EMOJI_ROW - 1, 3, 0)).toBe(0);
    expect(lcdSpritePixel(LCD_EMOJI_ROW + LCD_SPRITE_H, 3, 0)).toBe(0);
  });
});

describe('Sphere LCD: emissive cell tags', () => {
  it('round-trips every cell through the tag the shader decodes, inside the reserved band', () => {
    for (let row = 0; row < LCD_ROWS; row++) {
      for (let col = 0; col < LCD_COLS; col++) {
        const e = lcdEmisTag(row, col);
        expect(e).toBeGreaterThanOrEqual(LCD_EMIS_BASE);
        expect(e).toBeLessThan(LCD_EMIS_BASE + 1);
        // through float32, like the vertex attribute
        expect(lcdDecodeEmis(Math.fround(e))).toEqual({ row, col });
      }
    }
  });
});

describe('Sphere LCD: GLSL', () => {
  const glsl = lcdGlslSource();
  it('embeds every sprite row and colour and exposes lcdPixel', () => {
    expect(glsl).toContain('float lcdPixel(float row, float col, float t, out vec3 outCol)');
    expect(glsl).toContain(`LCD_PRI[${LCD_SPRITES.length * LCD_SPRITE_H}]`);
    expect(glsl).toContain(`LCD_PCOL[${LCD_SPRITES.length}]`);
  });
  it('packs the smiley top row ("..###..") as 0b0011100 = 28', () => {
    expect(glsl).toMatch(/LCD_PRI\[\d+\] = int\[\d+\]\(28, /);
  });
});
