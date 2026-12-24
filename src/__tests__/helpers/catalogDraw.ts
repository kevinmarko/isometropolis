/** The catalog draw on a plain 1x1 lot in an unpainted, mixed district, unless told otherwise. */
import { catalogLook, type LookQuery } from '../../render3d/buildings/cityMix.ts';
import type { VisualDistrict } from '../../render3d/buildings/districtStyle.ts';
import { resolveStyle, type Lot, type Style } from '../../render3d/buildings/kit.ts';
import { pickVariant } from '../../render3d/buildings/registry.ts';
import { hash01 } from '../../render3d/coords3d.ts';
import type { StructureType, Tile } from '../../types.ts';

export function drawAt(st: StructureType, tx: number, ty: number, era: number, extra: Partial<LookQuery> = {}): ReturnType<typeof catalogLook> {
  return catalogLook({ st, tx, ty, w: 1, h: 1, era, level: 2, district: 'mixed', theme: 'auto_era', designSeed: 0, ...extra });
}

/**
 * What the registry picks on every lot of a 60x60 block, and on how many lots each pick lands (null is the base design).
 * A design is chosen by where a lot stands, so reaching the rarer ones takes many positions rather than many dice.
 */
export function sweepPicks(
  st: StructureType,
  era: number,
  district: VisualDistrict,
  o: { style?: Style; water?: boolean; loneAqueduct?: boolean } = {}
): Map<unknown, number> {
  const N = 64;
  const tiles = Array.from({ length: N }, (_, y) =>
    Array.from({ length: N }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 2, elevation: 1, multiTileOrigin: null, height: 0 }) as unknown as Tile)
  );
  const none = [false, false, false, false];
  const water = o.water ? [true, false, false, false] : none;
  const picks = new Map<unknown, number>();
  for (let tx = 2; tx < 62; tx++) {
    for (let ty = 2; ty < 62; ty++) {
      const t = tiles[ty][tx];
      if (o.loneAqueduct) t.structure = 'aqueduct';
      const lot = {
        t, st, tx, ty, w: 1, h: 1, hu: 0.5, hv: 0.5, era, level: 2, density: 2, theme: 'auto_era',
        style: o.style ?? resolveStyle('auto_era', era), tiles, f: { rot: 0 }, r: (salt: number) => hash01(tx, ty, salt), y0: 0,
        railSides: none, railWorld: none, waterSides: water, waterWorld: water, lit: 0.7, abandoned: false, damaged: false,
        scorched: false, season: 'Summer',
      } as unknown as Lot;
      const fn = pickVariant(st as Parameters<typeof pickVariant>[0], lot, district);
      picks.set(fn, (picks.get(fn) ?? 0) + 1);
      t.structure = 'none';
    }
  }
  return picks;
}
