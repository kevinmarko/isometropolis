/**
 * Canvas text sizing (render3d/crispText.ts) and the district-label atlas following the renderer pixel ratio.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { atlasBytes, atlasPixelSize, textAtlasScale } from '../render3d/crispText.ts';
import { DistrictLabels3D } from '../render3d/districtLabels3d.ts';

describe('textAtlasScale', () => {
  it('rounds up to a step so text is never upscaled, capped at 2', () => {
    expect(textAtlasScale(1)).toBe(1);
    expect(textAtlasScale(1.1)).toBe(1.5);
    expect(textAtlasScale(1.25)).toBe(1.5);
    expect(textAtlasScale(1.5)).toBe(1.5);
    expect(textAtlasScale(1.75)).toBe(2);
    expect(textAtlasScale(3)).toBe(2);
    expect(textAtlasScale(0.5)).toBe(1);
  });
  it('survives bad input', () => {
    expect(textAtlasScale(NaN)).toBe(1);
    expect(textAtlasScale(0)).toBe(1);
    expect(textAtlasScale(-2)).toBe(1);
  });
  it('gives whole-pixel canvas sizes and bounded memory', () => {
    for (const s of [1, 1.5, 2]) {
      const { w, h } = atlasPixelSize(256, 1104, s);
      expect(Number.isInteger(w) && Number.isInteger(h)).toBe(true);
      expect(Number.isInteger(24 * s) && Number.isInteger(20 * s) && Number.isInteger(2 * s)).toBe(true);
    }
    expect(atlasBytes(256, 1104, 2)).toBeLessThan(5 * 1024 * 1024);
    expect(atlasBytes(256, 1104, 1)).toBeLessThan(1.2 * 1024 * 1024);
    expect(atlasBytes(256, 1104, 2)).toBe(4 * atlasBytes(256, 1104, 1));
  });
});

describe('DistrictLabels3D.setPixelRatio', () => {
  const prevDocument = (globalThis as { document?: unknown }).document;
  const canvases: Array<{ width: number; height: number }> = [];
  beforeAll(() => {
    const g2d = new Proxy({ measureText: (s: string) => ({ width: s.length * 7 }) } as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : () => {}),
      set: () => true,
    });
    (globalThis as { document?: unknown }).document = {
      createElement: () => {
        const c = { width: 0, height: 0, getContext: () => g2d };
        canvases.push(c);
        return c;
      },
    };
  });
  afterAll(() => {
    (globalThis as { document?: unknown }).document = prevDocument;
  });

  it('resizes the atlas only when the rounded scale changes', () => {
    const labels = new DistrictLabels3D(new THREE.Scene());
    const c = canvases[canvases.length - 1];
    expect(c.width).toBe(512);
    expect(labels.setPixelRatio(1)).toBe(true);
    expect(labels.atlasScale).toBe(1);
    expect(c.width).toBe(256);
    expect(c.height).toBe(1104);
    expect(labels.setPixelRatio(1)).toBe(false);
    expect(labels.setPixelRatio(1.25)).toBe(true);
    expect(c.width).toBe(384);
    expect(labels.setPixelRatio(1.4)).toBe(false); // still the 1.5 step
    expect(labels.setPixelRatio(2)).toBe(true);
    expect(c.width).toBe(512);
    expect(c.height).toBe(2208);
    expect(labels.setPixelRatio(3)).toBe(false); // capped
    labels.dispose();
  });
});
