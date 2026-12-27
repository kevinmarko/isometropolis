/**
 * Real-world building looks (homes, offices, commerce, civic and more*.ts). Which fit a lot depends on its
 * footprint, style era and district; `../cityMix.ts` draws one beside the other catalogs.
 */
import type { DistrictArchTheme, StructureType } from '../../../types.ts';
import type { VisualDistrict } from '../districtStyle.ts';
import { CIVIC_DESIGNS } from './civicLandmarks.ts';
import { COMMERCE_DESIGNS } from './commerce.ts';
import { COMMERCIAL_INDUSTRIAL_REAL_WORLD } from './commercialIndustrial.ts';
import { HOME_DESIGNS } from './homes.ts';
import { MORE_DESIGNS } from './moreDesigns.ts';
import { MORE_HOME_DESIGNS } from './moreHomes.ts';
import { OFFICE_DESIGNS } from './offices.ts';
import { GLOBAL_HOME_DESIGNS } from './globalHomes.ts';
import { GLOBAL_COMMERCE_DESIGNS } from './globalCommerce.ts';
import { GLOBAL_CIVIC_DESIGNS } from './globalCivic.ts';
import { keepColours } from '../kit.ts';
import { registerRealWorldDesigns } from '../catalogRegistry.ts';
import type { RealWorldDesign } from './types.ts';
import { dressLot, styleForStructure } from './wallDressing.ts';

export type { RealWorldDesign } from './types.ts';

/** Looks whose bare surfaces are the design (a shell, a rock, a monument): left exactly as drawn. */
const UNDRESSED = new Set([
  'parthenon_temple', 'heaven_blue_hall', 'golden_pond_pavilion', 'rotterdam_cube_house', 'penedo_boulder_house',
  'fjord_ramp_opera', 'sail_opera_house', 'iron_lattice_tower', 'needle_saucer_tower', 'broken_stone_arena',
  'fifth_avenue_glass_cube', 'smeaton_oak_lighthouse', 'basil_onion_domes', 'many_spired_basilica',
]);

/** Looks that are famous for windowless walls: they still get pipes and yard things, but no windows or door. */
const BLANK_WALLS = new Set([
  'marrakech_courtyard_riad', 'djenne_mud_mosque', 'ennis_textile_block_house', 'barragan_courtyard_house',
  'malaparte_cliff_villa', 'siena_curved_palazzo', 'taos_adobe_house', 'trulli_cottages', 'aeg_turbine_hall',
]);

export const REAL_WORLD_DESIGNS: readonly RealWorldDesign[] = [
  ...HOME_DESIGNS,
  ...MORE_HOME_DESIGNS,
  ...OFFICE_DESIGNS,
  ...COMMERCE_DESIGNS,
  ...CIVIC_DESIGNS,
  ...MORE_DESIGNS,
  ...COMMERCIAL_INDUSTRIAL_REAL_WORLD,
  // 700-design catalog wave: 105 more real-world looks
  ...GLOBAL_HOME_DESIGNS,
  ...GLOBAL_COMMERCE_DESIGNS,
  ...GLOBAL_CIVIC_DESIGNS,
].map((d) => {
  const build = d.build;
  if (UNDRESSED.has(d.id)) return { ...d, build: keepColours(build) };
  const style = styleForStructure(d.structure);
  const opts = { blank: BLANK_WALLS.has(d.id) };
  return { ...d, build: keepColours((lot) => dressLot(build, style, opts, lot)) };
});

const BY_TYPE = new Map<StructureType, RealWorldDesign[]>();
for (const d of REAL_WORLD_DESIGNS) BY_TYPE.set(d.structure, [...(BY_TYPE.get(d.structure) ?? []), d]);
registerRealWorldDesigns('catalog-realworld', REAL_WORLD_DESIGNS);

/** The real-world looks that fit a lot (`cityMix.ts` draws one). */
export function fittingRealWorld(st: StructureType, area: number, era: number, district: VisualDistrict, theme: DistrictArchTheme): RealWorldDesign[] {
  // a painted district theme is the player's choice, and the old town and working port keep their own character
  if (theme !== 'auto_era' || district === 'oldtown' || district === 'port') return [];
  return (BY_TYPE.get(st) ?? []).filter((d) => era >= d.minEra && era <= (d.maxEra ?? 5) && area >= (d.minArea ?? 1) && area <= (d.maxArea ?? Infinity));
}
