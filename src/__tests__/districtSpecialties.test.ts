/**
 * District identity specialties (docs/features/district-identity.md): Arts District, Financial District,
 * Historic Waterfront and Night Market. Each one must give a measurable change against a plain `general` district on
 * the very same layout, the eight older specialties must be untouched, and the adoption rules must read plainly.
 */
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, highestSupportedTier } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { DISTRICT_SPEC_DEFS } from '../sim/districts.ts';
import {
  DISTRICT_IDENTITY_DEFS,
  IDENTITY_SPECS,
  WATERFRONT_GATEWAY_MULT,
  applyIdentityTourism,
  cleanDistrictName,
  districtIdentityLandValue,
  districtSpecBlocker,
  identityMoodDeltas,
  identityNightlifeBonus,
  identityStructureGold,
  identityTierCap,
  isIdentitySpec,
} from '../sim/districtIdentity.ts';
import { WorldState } from '../sim/engine.ts';
import { computeHappiness, invalidateHappinessCache } from '../sim/happiness.ts';
import { canRedevelopTile } from '../sim/neighborhoods.ts';
import type { DistrictSpecialization, EraId, StructureType, Tile } from '../types.ts';

const OLD_SPECS: DistrictSpecialization[] = [
  'general',
  'forestry',
  'mining',
  'agri_food',
  'tech_office',
  'tourism_leisure',
  'nightlife_quarter',
  'university_campus',
];

/** The same mixed layout every time: a street along y=42, a power plant, and shops, offices and venues on both sides. */
const LAYOUT: Array<[number, number, StructureType]> = [
  [34, 41, 'museum'],
  [37, 41, 'library'],
  [38, 41, 'bistro'],
  [39, 41, 'cocktail_bar'],
  [40, 41, 'boutique_arcade'],
  [41, 41, 'tavern'],
  [42, 41, 'bank'],
  [43, 41, 'market'],
  [44, 41, 'taproom'],
  [45, 41, 'jazz_club'],
  [46, 41, 'izakaya_alley'],
  [47, 41, 'pool_hall'],
  [48, 41, 'bank'],
  [36, 43, 'bank'],
  [38, 43, 'office_tower'],
  [41, 43, 'business_park'],
];

function city(spec: DistrictSpecialization, era = 3): { w: WorldState; districtId: number } {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = era as EraId;
  civ.population = 6000; // big enough that venue coverage is not already maxed out
  w.dayTime = 0.9; // night, so nightlife income is live
  civ.residents = 6000;
  for (let y = 24; y < 66; y++) {
    for (let x = 24; x < 66; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.districtId = null;
    }
  }
  for (let x = 30; x < 60; x++) {
    const r = w.tiles[42][x];
    r.structure = 'road';
    r.roadStyle = 'street';
  }
  const place = (x: number, y: number, st: StructureType): Tile => {
    const t = w.tiles[y][x];
    t.structure = st;
    t.buildProgress = 100;
    t.level = 2;
    t.powered = true;
    return t;
  };
  place(30, 41, 'power_plant');
  for (const [x, y, st] of LAYOUT) place(x, y, st);
  const d = w.createDistrict(civ.id, 'Test Row');
  d.specialization = spec;
  for (let y = 36; y < 50; y++) for (let x = 32; x < 52; x++) w.tiles[y][x].districtId = d.id;
  return { w, districtId: d.id };
}

function avgDistrictLandValue(w: WorldState, districtId: number): number {
  let sum = 0;
  let n = 0;
  for (let y = 36; y < 50; y++) {
    for (let x = 32; x < 52; x++) {
      const t = w.tiles[y][x];
      if (t.districtId !== districtId) continue;
      sum += t.landValue ?? 0;
      n++;
    }
  }
  return sum / n;
}

interface Metrics {
  landValue: number;
  gold: number;
  staffing: number;
  tourismMult: number;
  nightlifeGold: number;
  needs: Record<string, number>;
}

function measure(spec: DistrictSpecialization, era = 3): Metrics {
  const { w, districtId } = city(spec, era);
  const civ = w.getChosenCiv();
  const sys = evaluateCitySystems(w).get(civ.id)!;
  const gold = computeEconomyBreakdown(w, civ, sys).goldPerTick;
  invalidateHappinessCache();
  const needs: Record<string, number> = {};
  for (const n of computeHappiness(w, civ, sys).needs) needs[n.id] = n.score;
  const rep = civ.neighborhoodReport!.districtReports.find((r) => r.districtId === districtId)!;
  return {
    landValue: avgDistrictLandValue(w, districtId),
    gold,
    staffing: rep.laborStaffingMult,
    tourismMult: rep.tourismHeritageMult,
    nightlifeGold: sys.tourism?.nightlifeGold ?? 0,
    needs,
  };
}

describe('district identity: definitions', () => {
  it('adds exactly the four new specialties, each with a label, badge and plain one-line description', () => {
    expect([...IDENTITY_SPECS]).toEqual(['arts_district', 'financial_district', 'historic_waterfront', 'night_market']);
    for (const s of IDENTITY_SPECS) {
      const def = DISTRICT_SPEC_DEFS[s];
      expect(def.label.length).toBeGreaterThan(3);
      expect(def.badge.length).toBeGreaterThan(2);
      expect(def.summary).toBe(DISTRICT_IDENTITY_DEFS[s].oneLine);
      expect(def.summary).not.toMatch(/[a-z]+[A-Z][a-z]+/); // no internal camelCase names in player text
    }
  });

  it('keeps the eight older specialties, and gives them nothing from the identity rules', () => {
    for (const s of OLD_SPECS) {
      expect(DISTRICT_SPEC_DEFS[s], s).toBeDefined();
      expect(isIdentitySpec(s)).toBe(false);
      expect(identityStructureGold(s, 'bank', 3)).toEqual({ tourism: 0, office: 0 });
      expect(identityNightlifeBonus(s, 'jazz_club', 3)).toBe(0);
      expect(identityTierCap(s)).toBeNull();
      expect(identityMoodDeltas(s, 3, 10, 5, 5)).toEqual({ culture: 0, fun: 0, air: 0, safety: 0, commute: 0 });
    }
    expect(DISTRICT_SPEC_DEFS.nightlife_quarter.summary).toContain('+15% nightlife income');
    expect(DISTRICT_SPEC_DEFS.tech_office.summary).toContain('The Lore district'); // [review-fix] it is the Lore district now, not +25% Gold & Lore
    expect(DISTRICT_SPEC_DEFS.agri_food.summary).toContain('+5 Land Value');
  });
});

describe('district identity: measurable deltas against a general district on the same layout', () => {
  const base = measure('general');

  it('Arts District: land value, Gold, culture mood and tourism pull all go up', () => {
    const m = measure('arts_district');
    expect(m.landValue - base.landValue).toBeGreaterThanOrEqual(3.5);
    expect(m.gold).toBeGreaterThan(base.gold);
    expect(m.needs.culture).toBeGreaterThan(base.needs.culture);
    expect(m.tourismMult).toBeGreaterThan(base.tourismMult);
  });

  it('Financial District: land value, Gold and staffing go up; the commute mood pays for it', () => {
    const m = measure('financial_district');
    expect(m.landValue - base.landValue).toBeGreaterThanOrEqual(5.5);
    expect(m.gold).toBeGreaterThan(base.gold);
    expect(m.staffing).toBeGreaterThan(base.staffing);
    expect(m.needs.commute).toBeLessThan(base.needs.commute);
  });

  it('Historic Waterfront: land value and tourism pull go up (heritage charter built in)', () => {
    const m = measure('historic_waterfront');
    expect(m.landValue - base.landValue).toBeGreaterThanOrEqual(2.5);
    expect(m.gold).toBeGreaterThan(base.gold);
    expect(m.tourismMult).toBeGreaterThan(base.tourismMult);
  });

  it('Night Market: nightlife income and fun go up; air, safety and land value pay for it', () => {
    const m = measure('night_market');
    expect(m.nightlifeGold).toBeGreaterThan(base.nightlifeGold);
    expect(m.gold).toBeGreaterThan(base.gold);
    expect(m.needs.fun).toBeGreaterThan(base.needs.fun);
    expect(m.needs.air).toBeLessThan(base.needs.air);
    expect(m.needs.safety).toBeLessThan(base.needs.safety);
    expect(m.landValue).toBeLessThan(base.landValue);
  });

  it('every bonus is small: nothing moves land value more than 8 or Gold more than a quarter', () => {
    for (const s of IDENTITY_SPECS) {
      const m = measure(s);
      expect(Math.abs(m.landValue - base.landValue), s).toBeLessThanOrEqual(8);
      expect(m.gold / base.gold, s).toBeLessThan(1.25);
    }
  });

  it('nothing happens before the specialty age (Age I city, Arts District = same as general)', () => {
    const young = measure('general', 1);
    const arts = measure('arts_district', 1);
    expect(arts.landValue).toBeCloseTo(young.landValue, 5);
    expect(arts.gold).toBeCloseTo(young.gold, 5);
    expect(arts.needs.culture).toBe(young.needs.culture);
  });
});

describe('district identity: Historic Waterfront rules', () => {
  it('lifts land value more beside the water, and caps tower tiers at 2', () => {
    const { w, districtId } = city('historic_waterfront');
    const d = w.districts.find((x) => x.id === districtId)!;
    // a pond at x=31..32, y=36..37 (inside the district's left edge)
    for (let y = 36; y <= 37; y++) for (let x = 32; x <= 33; x++) w.tiles[y][x].terrain = 'water';
    const near = districtIdentityLandValue(d, w.tiles[38][34], w.tiles, 3);
    const far = districtIdentityLandValue(d, w.tiles[48][50], w.tiles, 3);
    expect(near).toBe(DISTRICT_IDENTITY_DEFS.historic_waterfront.landValue + DISTRICT_IDENTITY_DEFS.historic_waterfront.waterLandValue);
    expect(far).toBe(DISTRICT_IDENTITY_DEFS.historic_waterfront.landValue);
    expect(identityTierCap('historic_waterfront')).toBe(2);

    const civ = w.getChosenCiv();
    w.tiles[44][40].zone = 'residential';
    w.tiles[44][40].watered = true; // tier 3 needs water and power on the lot
    w.tiles[44][40].powered = true;
    d.specialization = 'general';
    const free = highestSupportedTier(w, civ, 40, 44, 3);
    d.specialization = 'historic_waterfront';
    const capped = highestSupportedTier(w, civ, 40, 44, 3);
    expect(free).toBe(3); // the layout supports towers, so the cap is what holds this district back
    expect(capped).toBe(2);
  });

  it('protects old buildings from teardown like a Historic Preservation Charter', () => {
    const { w, districtId } = city('general');
    const d = w.districts.find((x) => x.id === districtId)!;
    const tile = w.tiles[41][38]; // the bistro
    expect(canRedevelopTile(w, tile)).toBe(true);
    d.specialization = 'historic_waterfront';
    expect(canRedevelopTile(w, tile)).toBe(false);
  });

  it('draws more ferry and cruise visitors: gateway weight x1.25 only inside a waterfront district', () => {
    const { w, districtId } = city('historic_waterfront');
    const d = w.districts.find((x) => x.id === districtId)!;
    const t = w.tiles[45][45];
    t.structure = 'ferry_terminal';
    const entries = [{ tile: t, weight: 12 }];
    applyIdentityTourism(d, t, 3, entries);
    expect(entries[0].weight).toBeCloseTo(12 * WATERFRONT_GATEWAY_MULT, 6);
    const other = { tile: t, weight: 12 };
    d.specialization = 'arts_district';
    applyIdentityTourism(d, t, 3, [other]);
    expect(other.weight).toBe(12);
    // an entry pushed for a different tile is never touched
    d.specialization = 'historic_waterfront';
    const stray = { tile: w.tiles[1][1], weight: 12 };
    applyIdentityTourism(d, t, 3, [stray]);
    expect(stray.weight).toBe(12);
  });
});

describe('district identity: who can adopt a specialty', () => {
  it('blocks the new specialties before their age, in plain words, and allows the old ones', () => {
    const { w, districtId } = city('general', 1);
    const d = w.districts.find((x) => x.id === districtId)!;
    const civ = w.getChosenCiv();
    const why = districtSpecBlocker(w, d, civ, 'arts_district');
    expect(why).toMatch(/Age II/);
    expect(w.setDistrictSpecialization(districtId, 'arts_district')).toBe(false);
    expect(d.specialization).toBe('general');
    for (const s of OLD_SPECS) expect(districtSpecBlocker(w, d, civ, s), s).toBeNull();
    civ.era = 2 as EraId;
    expect(w.setDistrictSpecialization(districtId, 'arts_district')).toBe(true);
    expect(d.specialization).toBe('arts_district');
  });

  it('the Historic Waterfront needs water within 3 tiles of the district', () => {
    const { w, districtId } = city('general', 2);
    const d = w.districts.find((x) => x.id === districtId)!;
    const civ = w.getChosenCiv();
    expect(districtSpecBlocker(w, d, civ, 'historic_waterfront')).toMatch(/water/i);
    expect(w.setDistrictSpecialization(districtId, 'historic_waterfront')).toBe(false);
    w.tiles[34][40].terrain = 'water'; // two tiles above the district's top row
    expect(districtSpecBlocker(w, d, civ, 'historic_waterfront')).toBeNull();
    expect(w.setDistrictSpecialization(districtId, 'historic_waterfront')).toBe(true);
  });
});

describe('district names', () => {
  it('trims, collapses spaces, strips control characters, caps at 28 and refuses empty names', () => {
    expect(cleanDistrictName('  Old   Harbor  ')).toBe('Old Harbor');
    expect(cleanDistrictName('Line\none\ttwo')).toBe('Line one two');
    expect(cleanDistrictName('x'.repeat(60))).toBe('x'.repeat(28));
    expect(cleanDistrictName('   ')).toBeNull();
    expect(cleanDistrictName('')).toBeNull();
    expect(cleanDistrictName(undefined)).toBeNull();
    expect(cleanDistrictName(42)).toBeNull();
  });
});
