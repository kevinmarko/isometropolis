/**
 * 3D builder for `war_memorial` (1x1, Age II+, docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md
 * Task 1.5): a paved forecourt, a three-step stone plinth, a tapering obelisk with a capstone, a realm-coloured banner
 * hung on the plinth front, an eternal-flame brazier and two realm flags. Vertex colours only, kit helpers, no
 * randomness beyond `lot.r`. Fine props sit in `detail()`; the plinth, obelisk and banner carry the far silhouette.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import { MARGIN, P, brazier, detail, flagPole, groundPlaza, lampPost, plinth, weatherCol, type Lot } from './kit.ts';
import { gardenBed, statue } from './civicKit.ts';

export type WarMemorialStructureType = 'war_memorial';

const GRANITE = rgb('#9a9a94');
const GRANITE_DARK = rgb('#7c7d79');
const BRONZE = rgb('#9c6b33');
const WREATH = rgb('#4f7a3a');
const POPPY = rgb('#c23a2c');

export function buildWarMemorial(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Later ages dress the stone in polished granite and a bronze capstone; Age II is pale limestone and gold leaf.
  const modern = era >= 4;
  const stone = wc(modern ? GRANITE : P.limestone[2]);
  const stoneStep = wc(modern ? GRANITE_DARK : P.limestone[1]);
  const cap = wc(modern ? BRONZE : P.gold);
  const banner = wc(lot.civCol);

  // Paved forecourt (inside the lot, with a pavement gap).
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const deckY = groundPlaza(f, u0, v0, u1, v1, 0, { col: wc(P.limestone[2]), curb: wc(P.limestone[3]) });

  // Three-step plinth, then the obelisk's base block.
  let y = plinth(f, -0.2, -0.2, 0.2, 0.2, deckY, 0.022, stoneStep);
  y = plinth(f, -0.15, -0.15, 0.15, 0.15, y, 0.022, shade(stoneStep, 1.05));
  const baseH = 0.06;
  f.rbox(s, -0.09, -0.09, 0.09, 0.09, y, baseH, stone, { top: shade(stone, 1.06) });
  const baseY = y;
  y += baseH;

  // Tapering square obelisk with a pyramid capstone.
  const shaftH = 0.4;
  f.cyl(s, 0, y, 0, 0.056, shaftH, stone, 4, 0.034);
  f.cyl(m, 0, y + shaftH, 0, 0.034, 0.05, cap, 4, 0);

  // Realm-coloured banner hung on the front of the base block (kept clear of the stone face so no planes overlap).
  f.box(s, 0, baseY + 0.008, 0.097, 0.084, baseH - 0.012, 0.006, banner, { top: shade(banner, 1.08) });

  detail(f, () => {
    // Wreath at the foot of the banner, on the top step.
    f.box(s, 0, deckY + 0.044, 0.134, 0.05, 0.014, 0.016, wc(WREATH));
    // Low hedges framing the back of the forecourt.
    f.box(s, -0.3, deckY, -0.33, 0.14, 0.03, 0.05, wc(P.hedge));
    f.box(s, 0.3, deckY, -0.33, 0.14, 0.03, 0.05, wc(P.hedge));
    // Roll of honour: a stone wall of bronze name panels behind the obelisk
    f.box(s, 0, deckY, -0.35, 0.36, 0.09, 0.028, stone, { top: shade(stone, 1.08) });
    f.box(s, 0, deckY + 0.09, -0.35, 0.4, 0.016, 0.042, stoneStep);
    for (const pu of [-0.12, -0.04, 0.04, 0.12]) f.box(f.b.m, pu, deckY + 0.016, -0.333, 0.062, 0.062, 0.005, wc(BRONZE));
    for (const side of [-1, 1]) {
      // Sentry figures, poppy borders and rows of white headstones
      statue(f, side * 0.255, 0.1, deckY, 1.35, wc(BRONZE), stone);
      gardenBed(f, side * 0.385, -0.06, deckY, 0.075, 0.3, wc(POPPY), stoneStep, 3);
      for (let i = 0; i < 3; i++) {
        f.box(s, side * 0.27, deckY, -0.2 + i * 0.075, 0.03, 0.036, 0.012, wc(P.white));
      }
    }
    if (!boarded) {
      lampPost(f, -0.36, 0.36, deckY, 0.085, on);
      lampPost(f, 0.36, 0.36, deckY, 0.085, on);
    }
  });
  // Realm flags at the front corners (near detail inside the helper).
  flagPole(f, -0.33, 0.28, deckY, 0.24, banner);
  flagPole(f, 0.23, 0.28, deckY, 0.24, banner);
  // Eternal flame in front of the plinth: lit only on a powered, cared-for lot.
  brazier(f, 0, 0.3, deckY, 1, on);
}

export const WAR_MEMORIAL_BUILDERS: Record<WarMemorialStructureType, (lot: Lot) => void> = {
  war_memorial: buildWarMemorial,
};
