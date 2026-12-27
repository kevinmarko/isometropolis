/**
 * Lazy-loaded world architectural theme pack: world-nordic
 * Auto-registers into catalogRegistry.ts when imported.
 */
import { registerWorldStyleEntries, type WorldStyleBuilderEntry } from '../catalogRegistry.ts';
import { RGB, rgb, shade } from '../../geoKit.ts';
import { FLOOR_H, Lot, MARGIN, P, chimneyStack, detail, lampPost, pad, pick, pitchedRoof, plinth, weatherCol, windowedBlock } from '../kit.ts';
import { nordicYard } from '../world/dressing.ts';
import { buildNordicBarcodeRow, buildNordicKarlatornet, buildNordicMjostarnet, buildNordicTurningTorso } from '../worldSkyscrapers.ts';
import { buildNordicBrickKarre, buildNordicBryggenRow, buildNordicFikaCafe, buildNordicFunkisVilla, buildNordicLighthouseAarhus, buildNordicNorraTornen, buildNordicNyhavnHouse, buildNordicSaraKulturhus, buildNordicSteppedTerrace, buildNordicTurfTimber, buildNordicWaterfrontOffice } from '../world/nordicBuildings.ts';
import { buildNordicAaltoBrick, buildNordicBellaSky, buildNordicCactusTowers, buildNordicCitygate, buildNordicCopenhagenSilo, buildNordicFishermanRorbu, buildNordicGothenburgLandshovding, buildNordicIcelandCorrugated, buildNordicJugendBlock, buildNordicKistaScience, buildNordicMajakka, buildNordicMalmoCourtyard, buildNordicOsloFjordApt, buildNordicOsloPlaza, buildNordicPasteursTarn, buildNordicPosthuset, buildNordicRedStuga, buildNordicSaunaPavilion, buildNordicTreet, buildNordicVictoriaTower } from '../world/nordicBuildings2.ts';
import { buildNordicAarhusRowhouse, buildNordicBohrsTarn, buildNordicCopenhagen8House, buildNordicDomusVista, buildNordicGothiaEastTower, buildNordicHelsinkiWoodenVilla, buildNordicHotelTorniTampere, buildNordicKineum, buildNordicLillaBommen, buildNordicLoisto, buildNordicLumoOne, buildNordicMalmoBo01Block, buildNordicOsloBrickCourtyard, buildNordicOsloKLP, buildNordicStavangerWhiteHouse, buildNordicStockholmBakery, buildNordicStockholmOne, buildNordicStockholmWaterfront, buildNordicTrondheimWharf, buildNordicUppsalaTimberHall } from '../world/nordicBuildings3.ts';

const NORDIC_WALLS: RGB[] = [rgb('#9b342b'), rgb('#c79238'), rgb('#4a667c'), rgb('#b84534'), rgb('#5e7360')];
const NORDIC_SPRUCE = rgb('#cfa778');
const NORDIC_TRIM = rgb('#edeae2');

function clampFloorCount(lot: Lot, baseMin: number, baseMax: number): number {
  const extra = Math.max(0, lot.level - 1);
  return Math.min(baseMax, Math.max(baseMin, baseMin + extra));
}

// ------------------------------------------------------------------ 1. NYC Brownstone & Pre-War

/** Classic Brooklyn / Manhattan Brownstone stoop rowhouse with bay window, iron railings & bracketed cornice. */

export function buildNordicGableHouse(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 79 + lot.ty * 37 + 53;

  const wall = wc(pick(NORDIC_WALLS, lot.r(461)));
  const trim = wc(NORDIC_TRIM);
  const slate = wc(rgb('#bf5a45'));
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 2, 3);

  // Granite foundation plinth + colorful Scandinavian clapboard walls
  plinth(f, u0, v0, u1, v1, y0, 0.032, wc(P.concrete[1]), 0.006);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0 + 0.032,
    floors,
    {
      wall,
      trim,
      roof: slate,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed
  );

  // Crisp white Scandinavian timber corner pilaster boards
  detail(f, () => {
    const hBody = yTop - (y0 + 0.032);
    for (const cu of [u0 - 0.004, u1 + 0.004]) {
      for (const cv of [v0 - 0.004, v1 + 0.004]) {
        f.box(s, cu, y0 + 0.032, cv, 0.016, hBody, 0.016, trim);
      }
    }
  });

  // Steep Nordic snow-shedding slate gable roof + brick hearth chimney
  const roofTop = pitchedRoof(f, u0, v0, u1, v1, yTop, 0.175, slate, {
    kind: 'gable',
    overhang: 0.024,
    lit: boarded ? 0 : lit,
    seed,
    trim,
  });
  detail(f, () => {
    chimneyStack(f, u0 + Math.min(0.16, w * 0.25), 0, roofTop - 0.04, 0.085, wc(rgb('#7e3b31')));
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, y0, 0.08, on);
  });
  nordicYard(lot);
}

/** Contemporary Scandinavian mass-timber apartment & office block with warm spruce fins & green sedum roof garden. */
export function buildNordicMassTimber(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 91 + lot.ty * 43 + 61;

  const spruce = wc(NORDIC_SPRUCE);
  const darkTimber = wc(shade(NORDIC_SPRUCE, 0.72));
  const sedum = wc(P.lawn);
  const trim = wc(NORDIC_TRIM);
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const d = v1 - v0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 3, 6);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: spruce,
      trim,
      roof: sedum,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );

  // Vertical Nordic laminated-timber solar fins along the street facade
  detail(f, () => {
    const fins = Math.max(4, Math.min(9, Math.floor(w * 9)));
    const finH = (floors - 1) * FLOOR_H;
    for (let i = 0; i < fins; i++) {
      const fu = u0 + 0.04 + ((w - 0.08) * i) / Math.max(1, fins - 1);
      f.box(s, fu, y0 + FLOOR_H, v1 + 0.008, 0.012, finH, 0.016, darkTimber);
    }
  });

  // Stepped green-sedum living terrace roof + recessed Scandinavian timber penthouse
  pad(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, sedum, yTop + 0.004, 0.012);
  if (w >= 0.45 && d >= 0.45) {
    const pU0 = u0 + w * 0.14;
    const pU1 = u1 - w * 0.14;
    const pV0 = v0 + d * 0.14;
    const pV1 = v1 - d * 0.28;
    if (pU1 - pU0 >= 0.2 && pV1 - pV0 >= 0.2) {
      const pTop = windowedBlock(
        f,
        pU0,
        pV0,
        pU1,
        pV1,
        yTop + 0.018,
        1,
        {
          wall: trim,
          trim: darkTimber,
          roof: sedum,
          lit: boarded ? 0 : lit,
          boarded,
          parapet: false,
        },
        seed + 9
      );
      pad(f, pU0 + 0.02, pV0 + 0.02, pU1 - 0.02, pV1 - 0.02, sedum, pTop + 0.003, 0.010);
    }
  }
  nordicYard(lot);
}

// ------------------------------------------------------------------ Dispatch

export const NORDIC_WORLD_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  { name: 'nordicGableHouse', label: 'Nordic Steep-Gable Townhouse', city: 'Scandinavia', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicGableHouse, st: 'house' },
  { name: 'nordicNyhavnHouse', label: 'Nyhavn Canal Townhouse', city: 'Copenhagen, Denmark', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicNyhavnHouse, st: 'house' },
  { name: 'nordicFunkisVilla', label: 'Scandinavian Funkis White Villa', city: 'Stockholm, Sweden', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicFunkisVilla, st: 'house' },
  { name: 'nordicTurfTimber', label: 'Norwegian Turf-Roof Timber Villa', city: 'Norway', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicTurfTimber, st: 'house' },
  { name: 'nordicFikaCafe', label: 'Nordic Corner Fika Bakery', city: 'Scandinavia', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicFikaCafe, st: 'tavern' },
  { name: 'nordicRedStuga', label: 'Falun Red Swedish Timber Stuga', city: 'Sweden', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicRedStuga, st: 'house' },
  { name: 'nordicFishermanRorbu', label: 'Lofoten Coastal Rorbu House', city: 'Norway', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicFishermanRorbu, st: 'house' },
  { name: 'nordicIcelandCorrugated', label: 'Reykjavik Corrugated Townhouse', city: 'Reykjavik, Iceland', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicIcelandCorrugated, st: 'house' },
  { name: 'nordicSaunaPavilion', label: 'Nordic Cedar Sauna & Bakery', city: 'Finland', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicSaunaPavilion, st: 'market' },
  { name: 'nordicAarhusRowhouse', label: 'Aarhus Half-Timber Yellow Rowhouse', city: 'Aarhus, Denmark', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicAarhusRowhouse, st: 'house' },
  { name: 'nordicStavangerWhiteHouse', label: 'Old Stavanger White Clapboard Cottage', city: 'Stavanger, Norway', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicStavangerWhiteHouse, st: 'house' },
  { name: 'nordicStockholmBakery', label: 'Södermalm Ochre Timber Bakery', city: 'Stockholm, Sweden', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicStockholmBakery, st: 'tavern' },
  { name: 'nordicHelsinkiWoodenVilla', label: 'Käpylä Wooden Garden Villa', city: 'Helsinki, Finland', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicHelsinkiWoodenVilla, st: 'house' },
  { name: 'nordicMassTimber', label: 'Scandinavian Mass-Timber Block', city: 'Scandinavia', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicMassTimber, st: 'apartment' },
  { name: 'nordicBrickKarre', label: 'Copenhagen Red-Brick Karré', city: 'Copenhagen, Denmark', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicBrickKarre, st: 'townhouse' },
  { name: 'nordicSteppedTerrace', label: 'Ørestad Stepped Green Terrace', city: 'Copenhagen, Denmark', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicSteppedTerrace, st: 'villa' },
  { name: 'nordicWaterfrontOffice', label: 'Nordic Spruce-and-Glass Office', city: 'Oslo, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicWaterfrontOffice, st: 'bank' },
  { name: 'nordicBryggenRow', label: 'Bergen Bryggen Timber Row', city: 'Bergen, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicBryggenRow, st: 'market' },
  { name: 'nordicJugendBlock', label: 'Helsinki Jugendstil Stone Block', city: 'Helsinki, Finland', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicJugendBlock, st: 'townhouse' },
  { name: 'nordicMalmoCourtyard', label: 'Västra Hamnen Eco-Block', city: 'Malmö, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicMalmoCourtyard, st: 'villa' },
  { name: 'nordicAaltoBrick', label: 'Finnish Alvar Aalto Brick Block', city: 'Helsinki, Finland', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicAaltoBrick, st: 'bank' },
  { name: 'nordicOsloFjordApt', label: 'Aker Brygge Harbor Apartment', city: 'Oslo, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicOsloFjordApt, st: 'apartment' },
  { name: 'nordicGothenburgLandshovding', label: 'Gothenburg Landshövdingehus', city: 'Gothenburg, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicGothenburgLandshovding, st: 'townhouse' },
  { name: 'nordicCopenhagenSilo', label: 'Nordhavn Converted Silo Loft', city: 'Copenhagen, Denmark', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicCopenhagenSilo, st: 'emporium' },
  { name: 'nordicOsloBrickCourtyard', label: 'Grünerløkka Red-Brick Corner Block', city: 'Oslo, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicOsloBrickCourtyard, st: 'apartment' },
  { name: 'nordicCopenhagen8House', label: 'Ørestad Sloped-Roof Terrace Block', city: 'Copenhagen, Denmark', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicCopenhagen8House, st: 'villa' },
  { name: 'nordicStockholmWaterfront', label: 'Hammarby Sjöstad Timber-Balcony Block', city: 'Stockholm, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicStockholmWaterfront, st: 'apartment' },
  { name: 'nordicMalmoBo01Block', label: 'Malmö Bo01 Eco-Townhouse Block', city: 'Malmö, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicMalmoBo01Block, st: 'townhouse' },
  { name: 'nordicTrondheimWharf', label: 'Trondheim Colorful Timber Wharf', city: 'Trondheim, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicTrondheimWharf, st: 'emporium' },
  { name: 'nordicUppsalaTimberHall', label: 'Uppsala Glulam & Glass Studio', city: 'Uppsala, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicUppsalaTimberHall, st: 'bank' },
  { name: 'nordicTurningTorso', label: 'Turning Torso', city: 'Malmö, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicTurningTorso, st: 'office_tower' },
  { name: 'nordicKarlatornet', label: 'Karlatornet', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicKarlatornet, st: 'office_tower' },
  { name: 'nordicMjostarnet', label: 'Mjøstårnet Timber Tower', city: 'Brumunddal, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicMjostarnet, st: 'apartment' },
  { name: 'nordicBarcodeRow', label: 'Oslo Barcode Waterfront', city: 'Oslo, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicBarcodeRow, st: 'emporium' },
  { name: 'nordicNorraTornen', label: 'Norra Tornen', city: 'Stockholm, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicNorraTornen, st: 'apartment' },
  { name: 'nordicSaraKulturhus', label: 'Sara Kulturhus Timber Tower', city: 'Skellefteå, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicSaraKulturhus, st: 'office_tower' },
  { name: 'nordicLighthouseAarhus', label: 'Lighthouse Aarhus (Fyrtårnet)', city: 'Aarhus, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicLighthouseAarhus, st: 'office_tower' },
  { name: 'nordicVictoriaTower', label: 'Victoria Tower (Kista)', city: 'Stockholm, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicVictoriaTower, st: 'office_tower' },
  { name: 'nordicKistaScience', label: 'Kista Science Tower', city: 'Stockholm, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicKistaScience, st: 'office_tower' },
  { name: 'nordicOsloPlaza', label: 'Oslo Plaza (Radisson Blu)', city: 'Oslo, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicOsloPlaza, st: 'office_tower' },
  { name: 'nordicPosthuset', label: 'Posthuset (Oslo)', city: 'Oslo, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicPosthuset, st: 'office_tower' },
  { name: 'nordicMajakka', label: 'Majakka (Kalasatama)', city: 'Helsinki, Finland', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicMajakka, st: 'apartment' },
  { name: 'nordicCactusTowers', label: 'Cactus Towers (BIG)', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicCactusTowers, st: 'apartment' },
  { name: 'nordicPasteursTarn', label: 'Pasteurs Tårn (Carlsberg Byen)', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicPasteursTarn, st: 'office_tower' },
  { name: 'nordicBellaSky', label: 'Bella Sky Towers', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicBellaSky, st: 'office_tower' },
  { name: 'nordicCitygate', label: 'Citygate Tower', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicCitygate, st: 'office_tower' },
  { name: 'nordicTreet', label: 'Treet Timber Tower', city: 'Bergen, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicTreet, st: 'apartment' },
  { name: 'nordicBohrsTarn', label: 'Bohrs Tårn (Carlsberg Byen)', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicBohrsTarn, st: 'office_tower' },
  { name: 'nordicKineum', label: 'Kineum Diamond Tower', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicKineum, st: 'office_tower' },
  { name: 'nordicGothiaEastTower', label: 'Gothia Towers', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicGothiaEastTower, st: 'office_tower' },
  { name: 'nordicStockholmOne', label: 'Sthlm 01 Star Tower', city: 'Stockholm, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicStockholmOne, st: 'office_tower' },
  { name: 'nordicLillaBommen', label: 'Lilla Bommen (The Lipstick)', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicLillaBommen, st: 'office_tower' },
  { name: 'nordicLoisto', label: 'Loisto Tower (Kalasatama)', city: 'Helsinki, Finland', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicLoisto, st: 'apartment' },
  { name: 'nordicLumoOne', label: 'Lumo One Tower', city: 'Helsinki, Finland', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicLumoOne, st: 'apartment' },
  { name: 'nordicDomusVista', label: 'Domus Vista', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicDomusVista, st: 'apartment' },
  { name: 'nordicHotelTorniTampere', label: 'Hotel Torni Tampere', city: 'Tampere, Finland', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicHotelTorniTampere, st: 'office_tower' },
  { name: 'nordicOsloKLP', label: 'Barcode Pixel Brick Tower', city: 'Oslo, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicOsloKLP, st: 'office_tower' },
];

registerWorldStyleEntries('world-nordic', NORDIC_WORLD_ENTRIES);
