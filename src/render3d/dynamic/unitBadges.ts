import type * as THREE from 'three';
import type { BattleFxFrame, BattleFxLayer } from '../fx/battleLayers.ts';

/** Stub: the contract is in place, nothing is drawn yet. */
export class UnitBadges implements BattleFxLayer {
  constructor(_root: THREE.Object3D, _scene: THREE.Scene) {}
  update(_frame: BattleFxFrame): void {}
  invalidate(): void {}
  dispose(): void {}
}
