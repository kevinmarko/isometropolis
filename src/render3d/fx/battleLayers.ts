/**
 * The 3D battle effect layers. `DynamicLayer3D` creates them with `createBattleLayers`, calls `update` on each once
 * per frame with one shared (reused) `BattleFxFrame`, `invalidate` when the map is replaced, and `dispose` on teardown.
 *
 *  - `ProjectileFx` (fx/projectileFx.ts)  arrows, stones, shells, cannonballs, bolts and spells in flight
 *  - `ImpactFx`     (fx/impactFx.ts)      dust, sparks, ground rings, banner glow, fire cones, steam, muzzle smoke
 *  - `UnitBadges`   (dynamic/unitBadges.ts) health bars, rank chevrons and selection rings over combat units
 *  - `BattleLight`  (fx/battleLight.ts)   short ground light pools from flashes and siege impacts at night
 *
 * Every layer is cheap when nothing is happening: with no battle effects `update` must return before touching GPU
 * buffers, and hide its meshes.
 */
import type * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { ProjectileFx } from './projectileFx.ts';
import { ImpactFx } from './impactFx.ts';
import { BattleLight } from './battleLight.ts';
import { UnitBadges } from '../dynamic/unitBadges.ts';

/** Everything a layer needs for one frame. One object is reused every frame, so do not keep a reference to it. */
export interface BattleFxFrame {
  state: WorldState;
  mesh: TerrainMeshCache;
  timeSec: number;
  /** 0 = full day, 1 = full night. */
  nightFactor: number;
  /** Camera target, world x and z (the same numbers as sim tile coordinates). */
  camX: number;
  camZ: number;
  /** Cull radius in tiles around the camera target. */
  cullR: number;
  /** True when the camera is far out and fine detail should be skipped (`farOnly()` range in `buildings/kit.ts`). */
  farLod: boolean;
  /** Units the player has selected. Never null. */
  selectedUnitIds: ReadonlySet<number>;
}

export interface BattleFxLayer {
  update(frame: BattleFxFrame): void;
  /** The map or the world was replaced: drop anything cached per tile or per unit. */
  invalidate(): void;
  dispose(): void;
}

export function createBattleLayers(root: THREE.Object3D, scene: THREE.Scene): BattleFxLayer[] {
  return [new ProjectileFx(root, scene), new ImpactFx(root, scene), new UnitBadges(root, scene), new BattleLight(root, scene)];
}
