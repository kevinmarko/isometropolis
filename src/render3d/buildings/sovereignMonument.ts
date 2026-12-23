/**
 * 3D builder for `sovereign_monument` (3x3 late-game prestige landmark treasury sink):
 * - Grand travertine & Carrara marble forecourt plaza with 4 corner reflecting basins & braziers
 * - Three-tiered stepped marble plinth with ceremonial front staircase & bronze cheek pedestals
 * - 16-column classical peristyle colonnade framing a bronze-portaled inner sanctuary cella
 * - Gilded frieze & overhanging entablature supporting a ribbed marble rotunda drum
 * - Hemispherical gilded bronze dome, luminous cupola lantern & soaring gilded obelisk spire
 * - Steady architectural night floodlighting (`floodWash` + `floodlights` + `FLOOD_LAMP_E`)
 *   that drops to zero emissive on unpowered, abandoned, or damaged lots.
 * - Zero degenerate triangles, zero coplanar face overlaps, zero `Math.random()`.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import { FLOOD_CROWN_E, FLOOD_LAMP_E, FLOOD_WASH_E, floodWash, floodlights } from './landmarks.ts';
import { P, detail, flagPole, keepColours, lampPost, weatherCol, type Lot } from './kit.ts';

export type SovereignMonumentStructureType = 'sovereign_monument';

const TRAVERTINE = rgb('#dfd7c5');
const TRAVERTINE_DARK = rgb('#c4b9a2');
const MARBLE_IVORY = rgb('#ede7da');
const MARBLE_BRIGHT = rgb('#f4f0e6');
const BRONZE_DARK = rgb('#5d482d');
const BRONZE_WARM = rgb('#9c7538');
const GOLD_LEAF = rgb('#dfb84f');
const GOLD_BRIGHT = rgb('#f0cf6b');
const WATER_BASIN = rgb('#4a8fa8');
const LANTERN_GLOW = rgb('#ffebc2');
const GLASS_DARK = rgb('#2b3847');

function buildSovereignMonumentRaw(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded && !lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const trav = wc(TRAVERTINE);
  const travDark = wc(TRAVERTINE_DARK);
  const ivory = wc(MARBLE_IVORY);
  const marble = wc(MARBLE_BRIGHT);
  const bronzeDark = wc(BRONZE_DARK);
  const bronze = wc(BRONZE_WARM);
  const gold = wc(GOLD_LEAF);
  const goldHi = wc(GOLD_BRIGHT);
  const banner = wc(lot.civCol);
  const hedge = wc(P.hedge);

  // Scale gracefully if ever tested on a non-3x3 lot while staying strictly inside [-hu + 0.06, hu - 0.06]
  const sc = Math.min(1, Math.min(hu, hv) / 1.5);
  const k = (val: number): number => val * sc;

  // 1. Grand marble forecourt plaza slab (strictly inside lot bounds)
  const plazaHalfU = Math.min(hu - 0.06, k(1.42));
  const plazaHalfV = Math.min(hv - 0.06, k(1.42));
  const deckY = 0.022;
  f.rbox(s, -plazaHalfU, -plazaHalfV, plazaHalfU, plazaHalfV, 0, deckY, travDark, { top: trav });

  // Ground floodlights along front plaza perimeter (disabled when unlit/boarded/scorched)
  if (on) {
    floodlights(lot, f, plazaHalfU, plazaHalfV, deckY, 4);
  }

  // 2. Four corner reflecting basins with raised stone curb, water inlay, and bronze brazier plinth
  const cornerOff = k(1.08);
  const basinHalf = k(0.21);
  const waterHalf = k(0.16);
  const pedHalf = k(0.042);
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const cu = su * cornerOff;
      const cv = sv * cornerOff;
      f.rbox(s, cu - basinHalf, cv - basinHalf, cu + basinHalf, cv + basinHalf, deckY, 0.032, travDark, {
        top: ivory,
      });
      f.rbox(g, cu - waterHalf, cv - waterHalf, cu + waterHalf, cv + waterHalf, deckY + 0.032, 0.006, wc(WATER_BASIN));
      f.rbox(m, cu - pedHalf, cv - pedHalf, cu + pedHalf, cv + pedHalf, deckY + 0.038, 0.044, bronzeDark, {
        top: bronze,
      });
      // Classical bronze torch urn with steady warm architectural glow (FLOOD_LAMP_E, never neon flicker band)
      f.cyl(m, cu, deckY + 0.082, cv, k(0.024), 0.036, bronzeDark, 6, k(0.032), gold);
      if (on) {
        f.cyl(e, cu, deckY + 0.118, cv, k(0.020), 0.032, LANTERN_GLOW, 6, k(0.006), LANTERN_GLOW, FLOOD_LAMP_E);
      }
    }
  }

  // Formal garden parterre hedges flanking the east/west approaches (strictly between corner basins)
  detail(f, () => {
    for (const su of [-1, 1]) {
      f.rbox(s, su * k(1.04) - k(0.08), -k(0.54), su * k(1.04) + k(0.08), k(0.54), deckY, 0.042, travDark, {
        top: shade(trav, 1.04),
      });
      f.rbox(s, su * k(1.04) - k(0.055), -k(0.50), su * k(1.04) + k(0.055), k(0.50), deckY + 0.042, 0.046, hedge, {
        top: shade(hedge, 1.08),
      });
    }
    // Rear ceremonial cypress hedge bar on -v side
    f.rbox(s, -k(0.54), -k(1.12), k(0.54), -k(0.98), deckY, 0.042, travDark, { top: shade(trav, 1.04) });
    f.rbox(s, -k(0.50), -k(1.095), k(0.50), -k(1.005), deckY + 0.042, 0.048, hedge, { top: shade(hedge, 1.08) });
  });

  // 3. Three-tiered stepped marble plinth (each tier strictly inset & stacked top-to-bottom with zero shared planes)
  const t1Half = k(0.92);
  const t2Half = k(0.78);
  const t3Half = k(0.65);
  const y1 = deckY;
  const h1 = 0.054;
  const y2 = y1 + h1;
  const h2 = 0.054;
  const y3 = y2 + h2;
  const h3 = 0.06;
  const plinthTop = y3 + h3;

  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.rbox(bat, -t1Half, -t1Half, t1Half, t1Half, y1, h1, travDark, { top: trav });
    f.rbox(bat, -t2Half, -t2Half, t2Half, t2Half, y2, h2, trav, { top: ivory });
    f.rbox(bat, -t3Half, -t3Half, t3Half, t3Half, y3, h3, ivory, { top: marble });
  });

  // Front ceremonial staircase (+v side): three disjoint treads sitting cleanly on deckY, y2, and y3
  f.rbox(s, -k(0.32), t1Half + k(0.008), k(0.32), t1Half + k(0.148), y1, 0.028, trav, { top: marble });
  f.rbox(s, -k(0.30), t2Half + k(0.008), k(0.30), t1Half - k(0.012), y2, 0.028, ivory, { top: marble });
  f.rbox(s, -k(0.28), t3Half + k(0.008), k(0.28), t2Half - k(0.012), y3, 0.032, ivory, { top: marble });

  // Flanking bronze-capped cheek pedestals + plaza lamps + realm flags
  for (const su of [-1, 1]) {
    const pu = su * k(0.42);
    const pv = t1Half + k(0.10);
    f.rbox(s, pu - k(0.055), pv - k(0.068), pu + k(0.055), pv + k(0.068), deckY, 0.084, travDark, { top: ivory });
    f.rbox(m, pu - k(0.044), pv - k(0.056), pu + k(0.044), pv + k(0.056), deckY + 0.084, 0.014, bronze);
    detail(f, () => {
      if (!boarded) {
        lampPost(f, pu, pv, deckY + 0.098, 0.11, on);
      }
    });
    flagPole(f, su * k(0.68), t1Half + k(0.18), deckY, 0.34, banner);
  }

  // 4. Inner sanctuary cella + 16-column classical peristyle colonnade (resting on plinthTop)
  const cellaHalf = k(0.38);
  const colH = 0.36;
  const colTop = plinthTop + colH;

  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.rbox(bat, -cellaHalf, -cellaHalf, cellaHalf, cellaHalf, plinthTop, colH, ivory, { top: marble });
  });

  // Ceremonial bronze portal doors & gilded lintels on all 4 cardinal faces of the cella (strictly proud of cella walls)
  const doorHalfW = k(0.105);
  const doorBot = plinthTop + 0.008;
  const doorTop = plinthTop + 0.235;
  for (const [nu, nv] of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ] as const) {
    const fcU = nu * cellaHalf;
    const fcV = nv * cellaHalf;
    f.face(m, fcU, fcV, nu, nv, -doorHalfW, doorHalfW, doorBot, doorTop, bronzeDark, 0, 0.008);
    // Warm recessed sanctuary glow slit above portal when powered
    if (on) {
      f.face(e, fcU, fcV, nu, nv, -doorHalfW * 0.72, doorHalfW * 0.72, doorTop + 0.012, doorTop + 0.042, LANTERN_GLOW, FLOOD_LAMP_E, 0.009);
    } else {
      f.face(g, fcU, fcV, nu, nv, -doorHalfW * 0.72, doorHalfW * 0.72, doorTop + 0.012, doorTop + 0.042, GLASS_DARK, 0, 0.009);
    }
    // Gilded lintel beam strictly outside the cella wall
    const lOff0 = cellaHalf + 0.004;
    const lOff1 = cellaHalf + 0.026;
    if (nv !== 0) {
      const v0 = nv > 0 ? lOff0 : -lOff1;
      const v1 = nv > 0 ? lOff1 : -lOff0;
      f.rbox(m, -doorHalfW * 1.18, v0, doorHalfW * 1.18, v1, doorTop + 0.048, 0.022, gold, { top: goldHi });
    } else {
      const u0 = nu > 0 ? lOff0 : -lOff1;
      const u1 = nu > 0 ? lOff1 : -lOff0;
      f.rbox(m, u0, -doorHalfW * 1.18, u1, doorHalfW * 1.18, doorTop + 0.048, 0.022, gold, { top: goldHi });
    }
  }

  // 16 classical peristyle columns around ±0.54 (5 per edge, sharing corners)
  const colRing = k(0.54);
  const colSteps = [-1, -0.5, 0, 0.5, 1];
  const colCoords: Array<[number, number]> = [];
  for (const a of colSteps) {
    colCoords.push([a * colRing, colRing]);
    colCoords.push([a * colRing, -colRing]);
  }
  for (const a of [-0.5, 0, 0.5]) {
    colCoords.push([colRing, a * colRing]);
    colCoords.push([-colRing, a * colRing]);
  }
  const colPlinthHalf = k(0.038);
  const colCapHalf = k(0.041);
  const shaftY = plinthTop + 0.03;
  const shaftH = colH - 0.064;
  const capY = shaftY + shaftH;

  floodWash(lot, FLOOD_WASH_E, (bat) => {
    for (const [cu, cv] of colCoords) {
      f.rbox(bat, cu - colPlinthHalf, cv - colPlinthHalf, cu + colPlinthHalf, cv + colPlinthHalf, plinthTop, 0.03, trav, {
        top: marble,
      });
      f.cyl(bat, cu, shaftY, cv, k(0.029), shaftH, marble, 8, k(0.025));
    }
  });
  for (const [cu, cv] of colCoords) {
    f.rbox(m, cu - colCapHalf, cv - colCapHalf, cu + colCapHalf, cv + colCapHalf, capY, 0.034, bronze, { top: gold });
  }

  // 5. Overhanging Entablature (architrave + gilded frieze + marble cornice)
  const archHalf = k(0.60);
  const friezeHalf = k(0.625);
  const corniceHalf = k(0.655);
  const archH = 0.036;
  const friezeY = colTop + archH;
  const friezeH = 0.026;
  const corniceY = friezeY + friezeH;
  const corniceH = 0.038;
  const entabTop = corniceY + corniceH;

  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.rbox(bat, -archHalf, -archHalf, archHalf, archHalf, colTop, archH, ivory, { top: marble });
    f.rbox(bat, -corniceHalf, -corniceHalf, corniceHalf, corniceHalf, corniceY, corniceH, marble, {
      top: shade(marble, 1.04),
    });
  });
  floodWash(
    lot,
    FLOOD_CROWN_E,
    (bat) => {
      f.rbox(bat, -friezeHalf, -friezeHalf, friezeHalf, friezeHalf, friezeY, friezeH, gold, { top: goldHi });
    },
    m
  );

  // 6. Stepped Attic Pedestal & Corner Acroteria Urns
  const atticHalf = k(0.47);
  const atticH = 0.072;
  const atticTop = entabTop + atticH;
  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.rbox(bat, -atticHalf, -atticHalf, atticHalf, atticHalf, entabTop, atticH, ivory, { top: marble });
  });
  detail(f, () => {
    const acroOff = k(0.41);
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        f.cyl(m, su * acroOff, atticTop, sv * acroOff, k(0.028), 0.048, bronze, 6, k(0.018), gold);
        f.cyl(m, su * acroOff, atticTop + 0.048, sv * acroOff, k(0.018), 0.028, goldHi, 6, k(0.004));
      }
    }
  });

  // 7. Ribbed Marble Rotunda Drum & Gilded Bronze Dome
  const drumR = k(0.35);
  const drumH = 0.21;
  const drumTop = atticTop + drumH;
  const drumRingH = 0.03;
  const domeBaseY = drumTop + drumRingH;

  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.cyl(bat, 0, atticTop, 0, drumR, drumH, marble, 12, drumR, ivory);
    f.cyl(bat, 0, drumTop, 0, k(0.382), drumRingH, ivory, 12, k(0.382), marble);
  });

  // Eight slim bronze buttress pilasters around the rotunda drum (strictly proud of drumR)
  detail(f, () => {
    const pilR = drumR + k(0.016);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const pu = Math.cos(a) * pilR;
      const pv = Math.sin(a) * pilR;
      f.cyl(m, pu, atticTop + 0.008, pv, k(0.014), drumH - 0.016, bronze, 5, k(0.012), gold);
    }
  });

  // Hemispherical gilded bronze dome
  const domeR = k(0.34);
  const domeHScale = 0.78;
  const domeApex = domeBaseY + domeR * domeHScale;
  floodWash(
    lot,
    FLOOD_CROWN_E,
    (bat) => {
      f.dome(bat, 0, domeBaseY, 0, domeR, gold, 12, 5, domeHScale);
    },
    m
  );

  // 8. Octagonal Lantern Cupola (luminous at night when powered, dark reflective glass when unlit)
  const collarY = domeApex - 0.012;
  const collarH = 0.032;
  const lanternY = collarY + collarH;
  const lanternH = 0.105;
  const lanternCapY = lanternY + lanternH;
  const lanternCapH = 0.024;
  const spireBaseY = lanternCapY + lanternCapH;

  floodWash(
    lot,
    FLOOD_CROWN_E,
    (bat) => {
      f.cyl(bat, 0, collarY, 0, k(0.118), collarH, bronze, 8, k(0.112), gold);
      f.cyl(bat, 0, lanternCapY, 0, k(0.116), lanternCapH, gold, 8, k(0.095), goldHi);
    },
    m
  );
  if (on) {
    f.cyl(e, 0, lanternY, 0, k(0.088), lanternH, LANTERN_GLOW, 8, k(0.088), LANTERN_GLOW, FLOOD_LAMP_E);
  } else {
    f.cyl(g, 0, lanternY, 0, k(0.088), lanternH, GLASS_DARK, 8, k(0.088), GLASS_DARK);
  }

  // 9. Soaring Gilded Obelisk Spire & Radiant Solar Finial
  const spireH = 0.44;
  const finialY = spireBaseY + spireH;
  floodWash(
    lot,
    FLOOD_CROWN_E,
    (bat) => {
      f.cyl(bat, 0, spireBaseY, 0, k(0.056), spireH, gold, 4, k(0.013), goldHi);
      f.cyl(bat, 0, finialY, 0, k(0.026), 0.068, goldHi, 4, k(0.003));
    },
    m
  );
}

export const buildSovereignMonument = keepColours(buildSovereignMonumentRaw);

export const SOVEREIGN_MONUMENT_BUILDERS: Record<SovereignMonumentStructureType, (lot: Lot) => void> = {
  sovereign_monument: buildSovereignMonument,
};
