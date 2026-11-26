import type { BufferAttribute, InterleavedBufferAttribute } from 'three';

/**
 * Flag an instance buffer for upload, limited to its first `count` items. Without an update range three r170 uploads
 * the whole array (the pool's full capacity) whenever `needsUpdate` is set.
 */
export function markUsedRange(attr: BufferAttribute | InterleavedBufferAttribute, count: number): void {
  if (!('clearUpdateRanges' in attr)) {
    attr.needsUpdate = true;
    return;
  }
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, Math.min(count * attr.itemSize, attr.array.length));
  attr.needsUpdate = true;
}
