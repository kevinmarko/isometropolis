import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ORBIT,
  MAX_PITCH,
  MIN_PITCH,
  nameAfterArchetypeSwitch,
  orbitByDrag,
  orbitByKey,
  previewBackingSize,
} from '../ui/coasterPreviewCamera.ts';

describe('coaster preview camera', () => {
  it('dragging tilts the view and stops at the limits', () => {
    const turned = orbitByDrag(DEFAULT_ORBIT, 50, 0);
    expect(turned.yaw).toBeGreaterThan(DEFAULT_ORBIT.yaw);
    expect(turned.pitch).toBe(DEFAULT_ORBIT.pitch);

    // Dragging down looks from higher up, as turning a model on a table would.
    expect(orbitByDrag(DEFAULT_ORBIT, 0, 40).pitch).toBeGreaterThan(DEFAULT_ORBIT.pitch);
    expect(orbitByDrag(DEFAULT_ORBIT, 0, -10).pitch).toBeLessThan(DEFAULT_ORBIT.pitch);
    expect(orbitByDrag(DEFAULT_ORBIT, 0, 5000).pitch).toBe(MAX_PITCH);
    expect(orbitByDrag(DEFAULT_ORBIT, 0, -5000).pitch).toBe(MIN_PITCH);
  });

  it('arrow keys turn and tilt', () => {
    expect(orbitByKey(DEFAULT_ORBIT, 'ArrowRight')!.yaw).toBeGreaterThan(DEFAULT_ORBIT.yaw);
    expect(orbitByKey(DEFAULT_ORBIT, 'ArrowLeft')!.yaw).toBeLessThan(DEFAULT_ORBIT.yaw);
    expect(orbitByKey(DEFAULT_ORBIT, 'ArrowUp')!.pitch).toBeGreaterThan(DEFAULT_ORBIT.pitch);
    expect(orbitByKey(DEFAULT_ORBIT, 'ArrowDown')!.pitch).toBeLessThan(DEFAULT_ORBIT.pitch);
    expect(orbitByKey({ yaw: 3, pitch: 0.2 }, 'Home')).toEqual(DEFAULT_ORBIT);
    let view = DEFAULT_ORBIT;
    for (let i = 0; i < 40; i++) view = orbitByKey(view, 'ArrowUp')!;
    expect(view.pitch).toBe(MAX_PITCH);
    for (const key of ['Tab', 'Escape', 'Enter', 'a']) expect(orbitByKey(DEFAULT_ORBIT, key), key).toBeNull();
  });

  it('a typed name survives a type change', () => {
    expect(nameAfterArchetypeSwitch('Sea Serpent', 'steel_looper', 'wooden_cyclone')).toBe('Sea Serpent');
    // A name the designer filled in follows the type.
    expect(nameAfterArchetypeSwitch('Cyclone Hyper', 'steel_looper', 'wooden_cyclone')).toBe('Boardwalk Cyclone');
    expect(nameAfterArchetypeSwitch('Boardwalk Cyclone', 'wooden_cyclone', 'dive_drop')).toBe('Abyss Vertical Dive');
    expect(nameAfterArchetypeSwitch('Cyclone Hyper', 'dive_drop', 'lsm_launch')).toBe('Strata Launch Spire');
    expect(nameAfterArchetypeSwitch('Boardwalk Cyclone', 'steel_looper', 'dive_drop')).toBe('Boardwalk Cyclone');
    expect(nameAfterArchetypeSwitch('   ', 'dive_drop', 'steel_looper')).toBe('Cyclone Hyper');
  });

  it('the canvas matches the screen density', () => {
    expect(previewBackingSize(440, 300, 1)).toEqual({ width: 440, height: 300, scale: 1 });
    expect(previewBackingSize(417, 284, 2)).toEqual({ width: 834, height: 568, scale: 834 / 440 });
    expect(previewBackingSize(300, 204.5, 1.5)).toEqual({ width: 450, height: 307, scale: 450 / 440 });
    // Very dense phones are capped, and a canvas that is not laid out yet keeps its drawing size.
    expect(previewBackingSize(400, 272, 3.5).width).toBe(800);
    expect(previewBackingSize(0, 0, 2)).toEqual({ width: 880, height: 600, scale: 2 });
    expect(previewBackingSize(440, 300, Number.NaN).width).toBe(440);
  });
});
