/**
 * 3D builder for the Upland Impounding Hydroelectric Dam (`hydro_dam`, 2×2, Age II+).
 *
 * Architectural composition (local lot Frame: `-v` = Upstream Reservoir / Intake face,
 * `+v` = Downstream Spillway / Turbine Powerhouse / Tailrace face, `y = 0` = lot base):
 * - Sweeping 7-segment curved concrete arch-gravity dam wall bowing upstream (`-v`) with
 *   3 stepped gravity-batter tiers and heavy vertical downstream concrete buttresses.
 * - Upstream forebay apron with twin concrete intake gate towers & steel trash racks (`-v`).
 * - Twin stepped white-water spillway chutes with steel radial tainter gates & aerated
 *   plunge-pool foam discharging into a walled tailrace basin (`+v`, center-left).
 * - Concrete turbine powerhouse hall with vertical pilasters, generator-bay windows,
 *   rooftop gantry crane & draft-tube discharge arches (`+v`, right terrace).
 * - High-voltage step-up transformer yard with ribbed transformers, ceramic bushings &
 *   steel transmission gantry portal (`+v`, left terrace).
 * - Sweeping crest roadway deck with safety parapets & steady warm architectural crest lamps.
 *
 * Invariants enforced:
 * - Merged vertex-color `GeoBatch` only (`keepColours`), zero `Math.random()`.
 * - Strictly inside lot bounds `[-hu + 0.02, hu - 0.02] × [-hv + 0.02, hv - 0.02]`, grounded at `y = 0`.
 * - Zero degenerate triangles & zero coplanar overlapping faces (distinct non-overlapping planes).
 * - Zero emissive vertices in the `[0.90, 2.0]` neon-flicker band (`WINDOW_WARM_E = 0.52`, `FLOOD_LAMP_E = 2.75`).
 * - Strictly ZERO emissive vertices whenever `lit <= 0 || abandoned || damaged || scorched`.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import { FLOOD_LAMP_E } from './landmarks.ts';
import { detail, farOnly, keepColours, weatherCol, type Lot } from './kit.ts';

export type HydroDamStructureType = 'hydro_dam';

/** Warm turbine-hall window glow inside the steady residential/industrial band `[0.23, 0.88]`. */
export const HYDRO_WINDOW_E = 0.52;

/* ------------------------------------------------------------------------------------------ */
/* Palette                                                                                     */
/* ------------------------------------------------------------------------------------------ */
const GRANITE_APRON = rgb('#817c73');
const GRANITE_TOP = rgb('#958f84');
const CONCRETE_MAIN = rgb('#c8c2b5');
const CONCRETE_AGE2 = rgb('#cfc5b1');
const CONCRETE_LIGHT = rgb('#dcd6c9');
const CONCRETE_MID = rgb('#b2aca0');
const CONCRETE_DARK = rgb('#969084');
const CONCRETE_WET = rgb('#767873');
const ROAD_ASPHALT = rgb('#4f545b');
const ROAD_STRIPE = rgb('#e5d792');
const RESERVOIR_BLUE = rgb('#2b7396');
const RESERVOIR_SHALLOW = rgb('#3a88ab');
const SPILLWAY_WATER = rgb('#4e9ec0');
const SPILLWAY_FOAM = rgb('#e1f3f8');
const TAILRACE_DEEP = rgb('#266382');
const TAILRACE_FOAM = rgb('#cde9f2');
const STEEL_DARK = rgb('#444f59');
const STEEL_MID = rgb('#66717b');
const STEEL_BRIGHT = rgb('#8a96a0');
const COPPER_BUS = rgb('#b57740');
const CERAMIC_BROWN = rgb('#85503a');
const POWERHOUSE_WALL = rgb('#beb7a8');
const POWERHOUSE_ROOF = rgb('#5f6770');
const GLASS_OFF = rgb('#364758');
const WIN_WARM = rgb('#ffe09e');
const CREST_LAMP_COL = rgb('#ffebc2');

/** Parabolic upstream arch curve offset along local `v` (bows toward `-v` at `u = 0`). */
function archCenterV(uNorm: number): number {
  const cl = Math.max(-1, Math.min(1, uNorm));
  return -0.22 - 0.17 * (1 - cl * cl);
}

function buildHydroDamInner(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, scorched } = lot;
  const { s, e, m } = f.b;
  const boarded = abandoned || damaged || scorched;
  const on = lit > 0 && !boarded;

  const wc = (c: RGB): RGB => weatherCol(lot, c);
  // Uniform lot scaling so geometry stays strictly inside [-hu + 0.02, hu - 0.02] x [-hv + 0.02, hv - 0.02].
  const sx = Math.min(0.95, Math.max(0.42, hu - 0.025));
  const sz = Math.min(0.95, Math.max(0.42, hv - 0.025));
  const ku = (x: number): number => x * sx;
  const kv = (z: number): number => z * sz;
  const kh = (h: number): number => h * Math.min(1, Math.min(sx, sz) / 0.92);

  const concBase = wc(era <= 2 ? CONCRETE_AGE2 : CONCRETE_MAIN);
  const concLight = wc(CONCRETE_LIGHT);
  const concMid = wc(CONCRETE_MID);
  const concDark = wc(CONCRETE_DARK);
  const concWet = wc(CONCRETE_WET);
  const granite = wc(GRANITE_APRON);
  const graniteTop = wc(GRANITE_TOP);
  const asphalt = wc(ROAD_ASPHALT);
  const steelDark = wc(STEEL_DARK);
  const steelMid = wc(STEEL_MID);
  const steelBright = wc(STEEL_BRIGHT);
  const houseWall = wc(POWERHOUSE_WALL);
  const houseRoof = wc(POWERHOUSE_ROOF);

  const baseH = kh(0.032);
  const crestY = kh(0.62);
  const deckH = kh(0.026);
  const deckTopY = crestY + deckH;
  const roadTopY = deckTopY + kh(0.008);

  // =========================================================================
  // 1. Grounded Granite Foundation Pad & Canyon Floor Apron (y = 0..baseH)
  // =========================================================================
  f.rbox(s, ku(-0.98), kv(-0.98), ku(0.98), kv(0.98), 0, baseH, granite, { top: graniteTop });

  // =========================================================================
  // 2. Upstream Forebay Reservoir Water Basin (-v side behind the curved arch)
  // =========================================================================
  // Recessed concrete retaining curbs flanking the upstream basin
  f.rbox(s, ku(-0.96), kv(-0.96), ku(-0.82), kv(-0.22), baseH, kh(0.14), concDark, { top: concMid });
  f.rbox(s, ku(0.82), kv(-0.96), ku(0.96), kv(-0.22), baseH, kh(0.14), concDark, { top: concMid });
  // Upstream reservoir water surface stepping up slightly toward the intake face
  const upWaterH = kh(0.085);
  f.rbox(s, ku(-0.81), kv(-0.95), ku(0.81), kv(-0.48), baseH, upWaterH, RESERVOIR_BLUE, {
    top: RESERVOIR_SHALLOW,
  });

  // =========================================================================
  // 3. Curved Concrete Arch-Gravity Dam Wall (7 disjoint stepped monoliths)
  // =========================================================================
  const SEGMENTS = 7;
  const uMin = -0.94;
  const uMax = 0.94;
  const segSpan = (uMax - uMin) / SEGMENTS;
  const jointGap = 0.004; // clean expansion joint gap avoids any coplanar face touching between adjacent segments

  const tier1H = kh(0.21);
  const tier2H = kh(0.20);
  const tier3H = crestY - baseH - tier1H - tier2H;

  for (let i = 0; i < SEGMENTS; i++) {
    const uA = uMin + i * segSpan + (i === 0 ? 0 : jointGap * 0.5);
    const uB = uMin + (i + 1) * segSpan - (i === SEGMENTS - 1 ? 0 : jointGap * 0.5);
    const uMid = (uA + uB) * 0.5;
    const vc = archCenterV(uMid / 0.94);

    // Subtle color shift on alternate monolith pours for authentic board-formed concrete rhythm
    const segCol = i % 2 === 0 ? concBase : shade(concBase, 0.965);
    const segTop = i % 2 === 0 ? concLight : shade(concLight, 0.975);

    // Tier 1: Heavy battered gravity base (thickest downstream)
    const vBack = vc - 0.13;
    const vFront1 = vc + 0.24;
    f.rbox(s, ku(uA), kv(vBack), ku(uB), kv(vFront1), baseH, tier1H, concDark, {
      top: concMid,
    });

    // Tier 2: Mid-height stepped concrete gravity batter
    const y2 = baseH + tier1H;
    const vFront2 = vc + 0.17;
    f.rbox(s, ku(uA), kv(vBack + 0.008), ku(uB), kv(vFront2), y2, tier2H, segCol, {
      top: segTop,
    });

    // Tier 3: Upper concrete arch crown wall
    const y3 = y2 + tier2H;
    const vFront3 = vc + 0.105;
    f.rbox(s, ku(uA), kv(vBack + 0.016), ku(uB), kv(vFront3), y3, tier3H, segCol, {
      top: segTop,
    });

    // Crest roadway cantilevered deck slab & asphalt wearing surface
    const vDeck0 = vc - 0.145;
    const vDeck1 = vc + 0.135;
    f.rbox(s, ku(uA), kv(vDeck0), ku(uB), kv(vDeck1), crestY, deckH, concLight, {
      top: concLight,
    });
    f.rbox(s, ku(uA + 0.005), kv(vDeck0 + 0.036), ku(uB - 0.005), kv(vDeck1 - 0.036), deckTopY, kh(0.008), asphalt, {
      top: asphalt,
    });

    // Upstream & downstream concrete safety parapets along crest roadway
    const paraH = kh(0.044);
    f.rbox(s, ku(uA + 0.003), kv(vDeck0 + 0.004), ku(uB - 0.003), kv(vDeck0 + 0.030), deckTopY, paraH, concLight, {
      top: concLight,
    });
    f.rbox(s, ku(uA + 0.003), kv(vDeck1 - 0.030), ku(uB - 0.003), kv(vDeck1 - 0.004), deckTopY, paraH, concLight, {
      top: concLight,
    });

    // Road centerline dash (near detail)
    detail(f, () => {
      f.rbox(
        s,
        ku(uMid - 0.055),
        kv((vDeck0 + vDeck1) * 0.5 - 0.008),
        ku(uMid + 0.055),
        kv((vDeck0 + vDeck1) * 0.5 + 0.008),
        roadTopY,
        kh(0.004),
        ROAD_STRIPE,
        { top: ROAD_STRIPE }
      );
    });
  }

  // Heavy rocky concrete wing abutments anchoring both ends of the dam wall
  for (const side of [-1, 1] as const) {
    const aU0 = side < 0 ? -0.96 : 0.84;
    const aU1 = side < 0 ? -0.84 : 0.96;
    f.rbox(s, ku(aU0), kv(-0.36), ku(aU1), kv(0.14), baseH, kh(0.54), concDark, {
      top: concMid,
    });
  }

  // =========================================================================
  // 4. Vertical Downstream Concrete Buttresses (6 piers along the curved face)
  // =========================================================================
  const buttressUs = [-0.74, -0.50, -0.18, 0.14, 0.44, 0.72];
  for (const bu of buttressUs) {
    const vc = archCenterV(bu / 0.94);
    const bw = 0.032;
    // Lower buttress fin projecting cleanly downstream beyond Tier 1
    f.rbox(s, ku(bu - bw), kv(vc + 0.244), ku(bu + bw), kv(vc + 0.34), baseH, kh(0.24), concDark, {
      top: concMid,
    });
    // Mid buttress fin projecting beyond Tier 2
    f.rbox(s, ku(bu - bw * 0.85), kv(vc + 0.174), ku(bu + bw * 0.85), kv(vc + 0.242), baseH + kh(0.18), kh(0.26), concMid, {
      top: concLight,
    });
    // Upper buttress corbel supporting crest roadway
    f.rbox(s, ku(bu - bw * 0.72), kv(vc + 0.110), ku(bu + bw * 0.72), kv(vc + 0.172), baseH + kh(0.38), kh(0.20), concMid, {
      top: concLight,
    });
  }

  // =========================================================================
  // 5. Upstream Intake Gate Towers & Steel Trash Racks (-v face)
  // =========================================================================
  const intakeUs = [-0.36, 0.36];
  for (const iu of intakeUs) {
    const vc = archCenterV(iu / 0.94);
    const towerV = vc - 0.26;
    // Octagonal concrete intake tower rising out of the forebay basin
    f.cyl(s, ku(iu), baseH + upWaterH, kv(towerV), ku(0.088), kh(0.56), concMid, 8, ku(0.076), concLight);
    // Intake control house cap
    f.cyl(s, ku(iu), baseH + upWaterH + kh(0.56), kv(towerV), ku(0.098), kh(0.055), concLight, 8, ku(0.092), concLight);
    // Steel access footbridge connecting tower to upstream dam crest parapet
    f.rbox(s, ku(iu - 0.035), kv(towerV + 0.06), ku(iu + 0.035), kv(vc - 0.15), crestY - kh(0.015), kh(0.022), steelMid, {
      top: steelBright,
    });
    // Intake trash-rack grille & sluice frame on the upstream face of the tower (near detail)
    detail(f, () => {
      for (let b = -2; b <= 2; b++) {
        f.box(
          m,
          ku(iu + b * 0.024),
          baseH + upWaterH + kh(0.02),
          kv(towerV - 0.092),
          ku(0.008),
          kh(0.30),
          kv(0.012),
          steelDark,
          { noBottom: true }
        );
      }
      // Hoist beam gantry atop intake tower
      f.box(m, ku(iu), baseH + upWaterH + kh(0.618), kv(towerV), ku(0.11), kh(0.024), kv(0.032), steelMid, {
        noBottom: true,
      });
    });
  }

  // =========================================================================
  // 6. Twin White-Water Spillway Chutes & Tailrace Discharge Basin (+v center-left)
  // =========================================================================
  const chuteCenters = [-0.34, -0.02];
  const chuteHalfW = 0.115;

  // Flanking concrete spillway training walls framing the two chutes & plunge pool
  for (const twU of [-0.485, -0.18, 0.125]) {
    f.rbox(s, ku(twU - 0.022), kv(0.02), ku(twU + 0.022), kv(0.92), baseH, kh(0.15), concWet, {
      top: concMid,
    });
  }

  for (const cu of chuteCenters) {
    const vc = archCenterV(cu / 0.94);

    // Steel radial tainter spillway gate at the crest notch
    f.rbox(
      m,
      ku(cu - chuteHalfW + 0.01),
      kv(vc + 0.114),
      ku(cu + chuteHalfW - 0.01),
      kv(vc + 0.165),
      kh(0.45),
      kh(0.125),
      steelDark,
      { top: steelMid }
    );

    // Stepped cascading spillway chute water tiers (distinct Y heights, zero coplanar overlap)
    const steps: ReadonlyArray<{ v0: number; v1: number; y: number; h: number; foam: boolean }> = [
      { v0: vc + 0.178, v1: vc + 0.255, y: kh(0.34), h: kh(0.115), foam: false },
      { v0: vc + 0.258, v1: vc + 0.355, y: kh(0.22), h: kh(0.125), foam: true },
      { v0: vc + 0.358, v1: vc + 0.475, y: kh(0.115), h: kh(0.110), foam: false },
      { v0: vc + 0.478, v1: vc + 0.615, y: baseH + kh(0.02), h: kh(0.088), foam: true },
    ];
    for (const stp of steps) {
      const col = stp.foam ? SPILLWAY_FOAM : SPILLWAY_WATER;
      const topCol = stp.foam ? SPILLWAY_FOAM : TAILRACE_FOAM;
      f.rbox(s, ku(cu - chuteHalfW + 0.008), kv(stp.v0), ku(cu + chuteHalfW - 0.008), kv(stp.v1), stp.y, stp.h, col, {
        top: topCol,
      });
    }

    // White-water aerated crest froth ribs on spillway apron (near detail)
    detail(f, () => {
      f.rbox(
        s,
        ku(cu - chuteHalfW + 0.018),
        kv(0.26),
        ku(cu + chuteHalfW - 0.018),
        kv(0.32),
        baseH + kh(0.11),
        kh(0.024),
        SPILLWAY_FOAM,
        { top: SPILLWAY_FOAM }
      );
      f.rbox(
        s,
        ku(cu - chuteHalfW + 0.022),
        kv(0.42),
        ku(cu + chuteHalfW - 0.022),
        kv(0.47),
        baseH + kh(0.068),
        kh(0.018),
        SPILLWAY_FOAM,
        { top: SPILLWAY_FOAM }
      );
    });
  }

  // Deep concrete-lined tailrace discharge basin carrying outflow to downstream edge (+v)
  const tailWaterH = kh(0.052);
  f.rbox(s, ku(-0.46), kv(0.35), ku(0.10), kv(0.95), baseH, tailWaterH, TAILRACE_DEEP, {
    top: SPILLWAY_WATER,
  });
  // Plunge-pool aerated foam cushion inside tailrace basin
  f.rbox(s, ku(-0.42), kv(0.38), ku(0.06), kv(0.56), baseH + tailWaterH, kh(0.014), TAILRACE_FOAM, {
    top: SPILLWAY_FOAM,
  });

  // =========================================================================
  // 7. Concrete Turbine Powerhouse Hall (+v right terrace)
  // =========================================================================
  const phU0 = 0.22;
  const phU1 = 0.90;
  const phV0 = 0.14;
  const phV1 = 0.72;
  const phPlinthH = kh(0.045);
  const phBaseY = baseH + phPlinthH;
  const phWallH = kh(0.28);
  const phTopY = phBaseY + phWallH;

  // Powerhouse concrete deck plinth
  f.rbox(s, ku(phU0 - 0.025), kv(phV0 - 0.02), ku(phU1 + 0.025), kv(phV1 + 0.04), baseH, phPlinthH, concWet, {
    top: concMid,
  });
  // Main turbine hall massing
  f.rbox(s, ku(phU0), kv(phV0), ku(phU1), kv(phV1), phBaseY, phWallH, houseWall, {
    top: houseRoof,
  });
  // Stepped concrete roof parapet & clerestory monitor
  f.rbox(s, ku(phU0 + 0.06), kv(phV0 + 0.07), ku(phU1 - 0.06), kv(phV1 - 0.07), phTopY, kh(0.055), concLight, {
    top: houseRoof,
  });

  // Architectural pilasters & tall turbine-bay windows on downstream (+v) and east (+u) faces
  const bayUs = [0.32, 0.48, 0.64, 0.80];
  for (const bu of bayUs) {
    // Window pane slightly proud of the +v wall face (zero coplanar overlap)
    if (on) {
      f.rbox(
        e,
        ku(bu - 0.048),
        kv(phV1 + 0.002),
        ku(bu + 0.048),
        kv(phV1 + 0.014),
        phBaseY + kh(0.05),
        kh(0.175),
        WIN_WARM,
        { top: WIN_WARM, e: HYDRO_WINDOW_E }
      );
    } else {
      f.rbox(
        s,
        ku(bu - 0.048),
        kv(phV1 + 0.002),
        ku(bu + 0.048),
        kv(phV1 + 0.014),
        phBaseY + kh(0.05),
        kh(0.175),
        GLASS_OFF,
        { top: GLASS_OFF }
      );
    }
  }
  // Vertical concrete pilasters between turbine bays
  for (const pu of [0.24, 0.40, 0.56, 0.72, 0.88]) {
    f.rbox(s, ku(pu - 0.016), kv(phV1 + 0.002), ku(pu + 0.016), kv(phV1 + 0.024), phBaseY, phWallH + kh(0.012), concLight, {
      top: concLight,
    });
  }

  // Steel penstock conduits feeding water from the dam wall into the powerhouse
  for (const penU of [0.34, 0.56, 0.78]) {
    const vc = archCenterV(penU / 0.94);
    f.rbox(m, ku(penU - 0.036), kv(vc + 0.16), ku(penU + 0.036), kv(phV0 - 0.004), baseH + kh(0.08), kh(0.095), steelDark, {
      top: steelMid,
    });
  }

  // Turbine hall rooftop gantry crane (near detail)
  detail(f, () => {
    const craneY = phTopY + kh(0.056);
    for (const lu of [phU0 + 0.14, phU1 - 0.14]) {
      f.box(m, ku(lu), craneY, kv(phV0 + 0.14), ku(0.024), kh(0.09), kv(0.024), steelMid, { noBottom: true });
      f.box(m, ku(lu), craneY, kv(phV1 - 0.14), ku(0.024), kh(0.09), kv(0.024), steelMid, { noBottom: true });
    }
    f.rbox(m, ku(phU0 + 0.12), kv(phV0 + 0.12), ku(phU1 - 0.12), kv(phV0 + 0.17), craneY + kh(0.085), kh(0.028), steelBright, {
      top: steelBright,
    });
    f.rbox(m, ku(phU0 + 0.12), kv(phV1 - 0.17), ku(phU1 - 0.12), kv(phV1 - 0.12), craneY + kh(0.085), kh(0.028), steelBright, {
      top: steelBright,
    });
  });

  // =========================================================================
  // 8. High-Voltage Transformer Switchyard (+v left terrace)
  // =========================================================================
  const syU0 = -0.92;
  const syU1 = -0.54;
  const syV0 = 0.22;
  const syV1 = 0.86;
  const syPadH = kh(0.024);
  const syY = baseH + syPadH;

  f.rbox(s, ku(syU0), kv(syV0), ku(syU1), kv(syV1), baseH, syPadH, concDark, {
    top: concMid,
  });

  // Two step-up power transformers with steel cooling fins & ceramic HV bushings
  for (const tv of [0.38, 0.64]) {
    f.rbox(m, ku(-0.84), kv(tv - 0.08), ku(-0.62), kv(tv + 0.08), syY, kh(0.145), steelMid, {
      top: steelBright,
    });
    detail(f, () => {
      for (const bu of [-0.79, -0.73, -0.67]) {
        f.cyl(s, ku(bu), syY + kh(0.145), kv(tv), ku(0.015), kh(0.068), CERAMIC_BROWN, 6, ku(0.010), CERAMIC_BROWN);
      }
      // Copper bus bar linking bushings
      f.rbox(m, ku(-0.80), kv(tv - 0.008), ku(-0.66), kv(tv + 0.008), syY + kh(0.214), kh(0.012), COPPER_BUS, {
        top: COPPER_BUS,
      });
    });
  }

  // Steel H-frame transmission gantry portal at the downstream end of switchyard
  const ganV = 0.80;
  for (const gu of [-0.88, -0.58]) {
    f.box(m, ku(gu), syY, kv(ganV), ku(0.026), kh(0.32), kv(0.026), steelMid, { noBottom: true });
  }
  f.rbox(m, ku(-0.90), kv(ganV - 0.018), ku(-0.56), kv(ganV + 0.018), syY + kh(0.295), kh(0.026), steelBright, {
    top: steelBright,
  });

  // =========================================================================
  // 9. Steady Warm Crest Roadway Lamps (`FLOOD_LAMP_E`, zero neon flicker)
  // =========================================================================
  const lampUs = [-0.80, -0.48, -0.16, 0.16, 0.48, 0.80];
  const paraTopY = deckTopY + kh(0.044);

  detail(f, () => {
    for (const lu of lampUs) {
      const vc = archCenterV(lu / 0.94);
      const lv = vc + 0.118; // perched on downstream crest parapet
      // Architectural lamp post pylon
      f.box(m, ku(lu), paraTopY, kv(lv), ku(0.016), kh(0.095), kv(0.016), steelDark, { noBottom: true });
      // Lamp head: steady warm FLOOD_LAMP_E when lit & healthy, dark steel when unlit/boarded
      if (on) {
        f.box(e, ku(lu), paraTopY + kh(0.096), kv(lv), ku(0.028), kh(0.022), kv(0.028), CREST_LAMP_COL, {
          noBottom: true,
          e: FLOOD_LAMP_E,
        });
      } else {
        f.box(s, ku(lu), paraTopY + kh(0.096), kv(lv), ku(0.028), kh(0.022), kv(0.028), steelBright, {
          noBottom: true,
        });
      }
    }
  });

  // Far-zoom silhouette stand-in for crest beacon line when lit (steady FLOOD_LAMP_E)
  farOnly(f, () => {
    if (on) {
      for (const lu of [-0.56, 0, 0.56]) {
        const vc = archCenterV(lu / 0.94);
        f.box(e, ku(lu), paraTopY + kh(0.04), kv(vc + 0.118), ku(0.055), kh(0.032), kv(0.035), CREST_LAMP_COL, {
          noBottom: true,
          e: FLOOD_LAMP_E,
        });
      }
    }
  });
}

export const buildHydroDam = keepColours(buildHydroDamInner);

export const HYDRO_DAM_BUILDERS: Record<HydroDamStructureType, (lot: Lot) => void> = {
  hydro_dam: buildHydroDam,
};
