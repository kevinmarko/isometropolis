/** The catalog draw on a plain 1x1 lot in an unpainted, mixed district, unless told otherwise. */
import { catalogLook, type LookQuery } from '../../render3d/buildings/cityMix.ts';
import type { StructureType } from '../../types.ts';

export function drawAt(st: StructureType, tx: number, ty: number, era: number, extra: Partial<LookQuery> = {}): ReturnType<typeof catalogLook> {
  return catalogLook({ st, tx, ty, w: 1, h: 1, era, level: 2, district: 'mixed', theme: 'auto_era', designSeed: 0, ...extra });
}
