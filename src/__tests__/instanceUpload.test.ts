import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { markUsedRange } from '../render3d/instanceUpload.ts';

describe('markUsedRange', () => {
  it('limits the upload to the used prefix and bumps the version', () => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(96 * 16), 16);
    const v = a.version;
    markUsedRange(a, 5);
    expect(a.updateRanges).toEqual([{ start: 0, count: 80 }]);
    expect(a.version).toBe(v + 1);
  });
  it('replaces the previous frame range instead of accumulating', () => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(30), 3);
    markUsedRange(a, 8);
    markUsedRange(a, 2);
    expect(a.updateRanges).toEqual([{ start: 0, count: 6 }]);
  });
  it('clamps to the array length', () => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(4), 1);
    markUsedRange(a, 99);
    expect(a.updateRanges).toEqual([{ start: 0, count: 4 }]);
  });
});
