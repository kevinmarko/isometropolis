/**
 * Nightlife district venues: eleven placeable late-night buildings (including gambling, dance club and pool hall) inspired by real nightlife quarters
 * (New Orleans / Harlem jazz cellars, Tokyo's Golden Gai and Kabukicho, Berlin and Ibiza clubs, Paris cabaret,
 * Taipei night markets, Bangkok sky bars, Las Vegas and Macau casino strips).
 * Covers placement and footprints, era gates, save/load, the neon-district cluster bonus, the tourism
 * nightlife income, and the 3D rules (overlap-free, inside the lot, dark when unpowered, neon at night).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CASINO_VARIANTS, GUITAR_FLOORS, casinoVariantAt, guitarHalfWidth } from '../render3d/buildings/nightlife.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  CASINO_THEMES,
  CASINO_THEME_DEFS,
  NIGHTLIFE_VENUES,
  NIGHTLIFE_VENUE_DEFS,
  isNightlifeVenue,
  neonDistrictSummary,
  nightlifeZoneTiers,
  nightlifeZoneVenue,
  nightlifeZoneWeight,
  type NightlifeVenue,
} from '../sim/nightlife.ts';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import indexHtml from '../../index.html?raw';
import { getSmartCategoryForTool } from '../sim/smartTools.ts';
import type { StructureType, Tile, ToolId } from '../types.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  findCoplanarOverlaps,
  maxEmis,
  resetPatch,
  resetTile,
} from './helpers/render3dProbe.ts';

const TOOL_OF: Record<NightlifeVenue, ToolId> = {
  jazz_club: 'civ_jazz_club',
  izakaya_alley: 'civ_izakaya_alley',
  rooftop_bar: 'civ_rooftop_bar',
  karaoke_tower: 'civ_karaoke_tower',
  nightclub: 'civ_nightclub',
  cabaret_theater: 'civ_cabaret_theater',
  night_market: 'civ_night_market',
  neon_casino: 'civ_neon_casino',
  pool_hall: 'civ_pool_hall',
  card_room: 'civ_card_room',
  gay_bar: 'civ_gay_bar',
};
const SIZE: Record<NightlifeVenue, { w: number; h: number }> = {
  jazz_club: { w: 1, h: 1 },
  izakaya_alley: { w: 1, h: 1 },
  rooftop_bar: { w: 1, h: 1 },
  karaoke_tower: { w: 1, h: 1 },
  nightclub: { w: 2, h: 1 },
  cabaret_theater: { w: 2, h: 1 },
  night_market: { w: 2, h: 2 },
  neon_casino: { w: 3, h: 3 },
  pool_hall: { w: 1, h: 1 },
  card_room: { w: 1, h: 1 },
  gay_bar: { w: 1, h: 1 },
};

/** A flat, owned 30x30 arena at (30..59, 30..59) in a fresh world with AI auto-building off. */
function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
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
    }
  }
  return w;
}

function setBuilt(w: WorldState, x: number, y: number, st: StructureType): Tile {
  const t = w.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.ownerCivId = w.getChosenCiv().id;
  t.level = 2;
  t.powered = true;
  return t;
}

/** A street along y=42 and a power plant beside it, so venues on y=41 or y=43 are on the grid. */
function powerGrid(w: WorldState): void {
  const civId = w.getChosenCiv().id;
  for (let x = 30; x < 60; x++) {
    const r = w.tiles[42][x];
    r.structure = 'road';
    r.roadStyle = 'street';
    r.ownerCivId = civId;
    r.buildProgress = 100;
  }
  setBuilt(w, 30, 41, 'power_plant');
}

describe('nightlife venues: definitions', () => {
  it('declares eleven venues, each with a real-world inspiration, a tool and a structure def', () => {
    expect(NIGHTLIFE_VENUES).toHaveLength(11);
    for (const st of NIGHTLIFE_VENUES) {
      expect(isNightlifeVenue(st)).toBe(true);
      expect(STRUCTURE_DEFS[st], st).toBeDefined();
      expect(TOOL_DEFS[TOOL_OF[st]], TOOL_OF[st]).toBeDefined();
      expect(NIGHTLIFE_VENUE_DEFS[st].inspiredBy.length).toBeGreaterThan(5);
      expect(NIGHTLIFE_VENUE_DEFS[st].nightlifeGold).toBeGreaterThan(0);
    }
    expect(isNightlifeVenue('tavern')).toBe(false);
  });

  it('uses the fixed footprints (1x1, 2x1 and 2x2)', () => {
    for (const st of NIGHTLIFE_VENUES) {
      const dims = getFixedMultiTileDims(st);
      if (SIZE[st].w === 1 && SIZE[st].h === 1) expect(dims, st).toBeNull();
      else expect(dims, st).toEqual(SIZE[st]);
    }
  });

  it('puts every tool in the tourism palette under a nightlife group', () => {
    for (const st of NIGHTLIFE_VENUES) expect(getSmartCategoryForTool(TOOL_OF[st]), st).toBe('tourism');
  });
});

describe('nightlife venues: placement', () => {
  it('places every venue with its footprint', () => {
    const w = arena();
    let x = 32;
    let y = 34;
    for (const st of NIGHTLIFE_VENUES) {
      const res = w.applyToolToTiles(TOOL_OF[st], [{ x, y }]);
      expect(res.appliedCount, `${st}: ${res.reason ?? ''}`).toBeGreaterThan(0);
      const { w: fw, h: fh } = SIZE[st];
      for (let dy = 0; dy < fh; dy++) {
        for (let dx = 0; dx < fw; dx++) {
          const c = w.tiles[y + dy][x + dx];
          expect(c.structure, `${st} ${dx},${dy}`).toBe(st);
          if (fw * fh > 1) {
            expect(c.multiTileSize).toEqual({ w: fw, h: fh });
            expect(c.multiTileOrigin).toEqual({ x, y });
          }
        }
      }
      x += 3;
      if (x > 56) {
        x = 32;
        y += 4;
      }
    }
  });

  it('respects era gates when mana is finite', () => {
    const w = arena();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.wood = civ.stone = civ.gold = 9999;
    civ.era = 1;
    const early = NIGHTLIFE_VENUES.filter((v) => STRUCTURE_DEFS[v].minEra > 1);
    expect(early.length).toBe(11);
    for (const st of early) {
      expect(w.applyToolToTiles(TOOL_OF[st], [{ x: 40, y: 40 }]).appliedCount, `${st} at era 1`).toBe(0);
    }
    civ.era = 3;
    for (const st of NIGHTLIFE_VENUES) {
      const i = NIGHTLIFE_VENUES.indexOf(st);
      const col = 32 + (i % 5) * 5;
      const row = 50 + Math.floor(i / 5) * 4;
      expect(w.applyToolToTiles(TOOL_OF[st], [{ x: col, y: row }]).appliedCount, `${st} at era 3`).toBeGreaterThan(0);
    }
  });

  it('survives save / load without moving any existing structure id', () => {
    const w = arena();
    let x = 32;
    for (const st of NIGHTLIFE_VENUES) {
      setBuilt(w, x, 36, st);
      x += 3;
    }
    setBuilt(w, 32, 44, 'campus_field'); // last structure before the nightlife block: its packed id must not shift
    setBuilt(w, 34, 44, 'tavern');
    const loaded = WorldState.deserialize(w.serialize());
    x = 32;
    for (const st of NIGHTLIFE_VENUES) {
      expect(loaded.tiles[36][x].structure).toBe(st);
      x += 3;
    }
    expect(loaded.tiles[44][32].structure).toBe('campus_field');
    expect(loaded.tiles[44][34].structure).toBe('tavern');
  });
});

describe('nightlife venues: neon districts', () => {
  it('a cluster of venues earns a neon-district bonus; scattered venues do not', () => {
    const clustered = neonDistrictSummary([
      { x: 40, y: 40, structure: 'jazz_club' },
      { x: 42, y: 40, structure: 'izakaya_alley' },
      { x: 44, y: 41, structure: 'karaoke_tower' },
    ]);
    const scattered = neonDistrictSummary([
      { x: 10, y: 10, structure: 'jazz_club' },
      { x: 40, y: 40, structure: 'izakaya_alley' },
      { x: 70, y: 70, structure: 'karaoke_tower' },
    ]);
    expect(clustered.districts).toBe(1);
    expect(clustered.venues).toBe(3);
    expect(scattered.districts).toBe(0);
    expect(clustered.goldMult).toBeGreaterThan(scattered.goldMult);
    expect(scattered.goldMult).toBe(1);
    expect(clustered.rawGold).toBeGreaterThan(scattered.rawGold);
  });

  it('ignores non-venues and caps the bonus', () => {
    const many = neonDistrictSummary(
      Array.from({ length: 30 }, (_, i) => ({ x: 40 + (i % 6), y: 40 + Math.floor(i / 6), structure: 'jazz_club' as StructureType }))
    );
    expect(many.goldMult).toBeLessThanOrEqual(1.75);
    const none = neonDistrictSummary([{ x: 1, y: 1, structure: 'tavern' as StructureType }]);
    expect(none.venues).toBe(0);
    expect(none.rawGold).toBe(0);
  });
});

describe('nightlife venues: tourism income', () => {
  it('venues add nightlife income after dark, more when clustered into a neon district', () => {
    const w = arena();
    powerGrid(w);
    const civId = w.getChosenCiv().id;
    w.dayTime = 0.9;
    const base = evaluateCitySystems(w).get(civId)!.tourism!;
    expect(base.nightlifeVenueCount ?? 0).toBe(0);
    expect(base.neonDistricts ?? 0).toBe(0);
    const baseGold = base.nightlifeGold;

    setBuilt(w, 33, 43, 'jazz_club');
    setBuilt(w, 41, 43, 'izakaya_alley');
    setBuilt(w, 52, 43, 'karaoke_tower');
    const spread = evaluateCitySystems(w).get(civId)!.tourism!;
    expect(spread.nightlifeVenueCount).toBe(3);
    expect(spread.neonDistricts ?? 0).toBe(0);
    expect(spread.nightlifeGold).toBeGreaterThan(baseGold);
    const spreadGold = spread.nightlifeGold;

    for (const x of [33, 41, 52]) w.tiles[43][x].structure = 'none';
    setBuilt(w, 40, 43, 'jazz_club');
    setBuilt(w, 42, 43, 'izakaya_alley');
    setBuilt(w, 44, 43, 'karaoke_tower');
    const tight = evaluateCitySystems(w).get(civId)!.tourism!;
    expect(tight.nightlifeVenueCount).toBe(3);
    expect(tight.neonDistricts).toBe(1);
    expect(tight.nightlifeGold).toBeGreaterThan(spreadGold);
  });

  it('pays more after dark than at noon', () => {
    const w = arena();
    powerGrid(w);
    const civId = w.getChosenCiv().id;
    setBuilt(w, 40, 43, 'neon_casino');
    w.dayTime = 0.9;
    const night = evaluateCitySystems(w).get(civId)!.tourism!.nightlifeGold;
    w.dayTime = 0.45;
    const noon = evaluateCitySystems(w).get(civId)!.tourism!.nightlifeGold;
    expect(night).toBeGreaterThan(noon);
  });

  it('a venue that is off the power grid earns nothing', () => {
    const w = arena();
    const civId = w.getChosenCiv().id;
    w.dayTime = 0.9;
    setBuilt(w, 40, 43, 'cabaret_theater');
    expect(evaluateCitySystems(w).get(civId)!.tourism!.nightlifeVenueCount ?? 0).toBe(0);
  });
});

describe('nightlife venues: zoned growth', () => {
  it('only the 1x1 venues grow on zoned land, gated by era and tier', () => {
    expect(nightlifeZoneTiers('nightclub')).toEqual([]);
    expect(nightlifeZoneTiers('neon_casino')).toEqual([]);
    expect(nightlifeZoneTiers('tavern')).toEqual([]);
    expect(nightlifeZoneTiers('karaoke_tower')).toEqual([3]);
    // Age I has no venue yet, so the pick weight is zero
    expect(nightlifeZoneWeight(1, 1, 1, 0.5)).toBe(0);
    expect(nightlifeZoneWeight(2, 1, 1, 0.5)).toBeGreaterThan(0);
    // Karaoke towers are Age III downtown only
    expect(nightlifeZoneWeight(2, 3, 1, 0.5)).toBe(0);
    expect(nightlifeZoneWeight(3, 3, 1, 0.5)).toBeGreaterThan(0);
    expect(nightlifeZoneVenue(3, 3, 0.1)).toMatch(/karaoke_tower|rooftop_bar/);
    for (const roll of [0, 0.3, 0.6, 0.99]) {
      const v = nightlifeZoneVenue(2, 1, roll);
      expect(nightlifeZoneTiers(v)).toContain(1);
    }
  });

  it('the Nightlife & Neon Quarter district boosts venue income by 15%', () => {
    const w = arena();
    powerGrid(w);
    const civId = w.getChosenCiv().id;
    w.dayTime = 0.9;
    const venues: Array<[number, number, StructureType]> = [[40, 43, 'jazz_club'], [42, 43, 'izakaya_alley'], [44, 43, 'karaoke_tower']];
    for (const [x, y, st] of venues) setBuilt(w, x, y, st);
    const plain = evaluateCitySystems(w).get(civId)!.tourism!.nightlifeGold;
    const d = w.createDistrict(civId, 'Neon Row');
    d.specialization = 'nightlife_quarter';
    for (const [x, y] of venues) w.tiles[y][x].districtId = d.id;
    const boosted = evaluateCitySystems(w).get(civId)!.tourism!.nightlifeGold;
    expect(boosted).toBeGreaterThan(plain);
  });
});

describe('nightlife venues: 3D models', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  function setup(st: NightlifeVenue, era: number, powered: boolean, ox = OX, oy = OY): void {
    resetPatch(world);
    const { w: fw, h: fh } = SIZE[st];
    for (let x = ox - 1; x <= ox + fw; x++) world.tiles[oy + fh][x].structure = 'road';
    for (let dy = 0; dy < fh; dy++) {
      for (let dx = 0; dx < fw; dx++) {
        const t = world.tiles[oy + dy][ox + dx];
        t.structure = st;
        t.structureEra = era as Tile['structureEra'];
        t.level = 2;
        t.powered = powered;
        if (fw * fh > 1) {
          t.multiTileOrigin = { x: ox, y: oy };
          t.multiTileSize = { w: fw, h: fh };
        }
      }
    }
  }

  it('every venue × era × power state is overlap-free, non-degenerate, inside its lot and dark when unlit', () => {
    const failures: string[] = [];
    for (const st of NIGHTLIFE_VENUES) {
      const { w: fw, h: fh } = SIZE[st];
      for (let era = STRUCTURE_DEFS[st].minEra; era <= 3; era++) {
        for (const powered of [true, false]) {
          setup(st, era, powered);
          const b = build(world, mesh);
          const label = `${st} era=${era} powered=${powered}`;
          const all = [b.solid, b.emissive, b.glass, b.metal];
          const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
          if (tris < 80) failures.push(`${label}: only ${tris} triangles`);
          const hits = findCoplanarOverlaps(all);
          if (hits.length) {
            failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((x) => x.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
          }
          for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
          if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const batch of all) {
            for (let i = 0; i < batch.pos.length; i += 3) {
              if (!Number.isFinite(batch.pos[i]) || !Number.isFinite(batch.pos[i + 1]) || !Number.isFinite(batch.pos[i + 2])) {
                failures.push(`${label}: non-finite vertex`);
                break;
              }
              minX = Math.min(minX, batch.pos[i]);
              maxX = Math.max(maxX, batch.pos[i]);
              minZ = Math.min(minZ, batch.pos[i + 2]);
              maxZ = Math.max(maxZ, batch.pos[i + 2]);
            }
          }
          if (minX < OX - 0.03 || maxX > OX + fw + 0.03 || minZ < OY - 0.03 || maxZ > OY + fh + 0.03) {
            failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('every venue glows with neon at night (emissive >= 0.9 when powered)', () => {
    for (const st of NIGHTLIFE_VENUES) {
      setup(st, STRUCTURE_DEFS[st].minEra, true);
      expect(maxEmis(build(world, mesh)), st).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('laser beams are tagged night-only (emissive +4) so they vanish by day; the building itself is not', () => {
    // [feat-pride] nightclubs come in several looks now: find a lot that has the laser warehouse
    let vals: number[] = [];
    for (let k = 0; k < 40 && !vals.some((e) => e >= 4); k++) {
      setup('nightclub', 3, true, OX - 2 + (k % 5), OY - 4 + Math.floor(k / 5));
      vals = Array.from(build(world, mesh).emissive.emis);
    }
    expect(vals.some((e) => e >= 4), 'beam vertices').toBe(true);
    expect(vals.some((e) => e > 0 && e < 4), 'body glow is not night-only').toBe(true);
    setup('nightclub', 3, false);
    expect(maxEmis(build(world, mesh)), 'unpowered').toBe(0);
  });

  it('resort searchlights are see-through beams that fade to nothing, and are off without power', () => {
    setup('neon_casino', 3, true);
    const beam = build(world, mesh).beam!;
    const pos = Array.from(beam.pos);
    const col = Array.from(beam.col);
    expect(pos.length, 'beam vertices').toBeGreaterThan(0);
    // a beam is light added over the scene, so a black vertex is invisible: edges and tips must be black
    const bright = (i: number) => Math.max(col[i], col[i + 1], col[i + 2]);
    let top = 0;
    for (let i = 1; i < pos.length; i += 3) top = Math.max(top, pos[i]);
    for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] > top - 1e-6) expect(bright(i), 'highest point has faded out').toBe(0);
    expect(col.some((v) => v > 0.2), 'lit down the middle').toBe(true);
    setup('neon_casino', 3, false);
    expect(build(world, mesh).beam!.pos.length, 'unpowered').toBe(0);
  });

  it('the Sphere casino skin is an LCD: powered cells carry grid tags in the LCD band, unpowered ones are dark panels', () => {
    let spot: [number, number] | null = null;
    for (let y0 = 17; y0 <= 26 && !spot; y0++) for (let x0 = 17; x0 <= 26 && !spot; x0++) if (casinoVariantAt(x0, y0) === 'sphere') spot = [x0, y0];
    expect(spot).not.toBeNull();
    const [x0, y0] = spot!;
    const lcdVals = (powered: boolean): number[] => {
      for (let y = 14; y <= 30; y++) for (let x = 14; x <= 30; x++) resetTile(world.tiles[y][x]);
      for (let x = x0 - 1; x <= x0 + 3; x++) world.tiles[y0 + 3][x].structure = 'road';
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const t = world.tiles[y0 + dy][x0 + dx];
          t.structure = 'neon_casino';
          t.structureEra = 3;
          t.level = 2;
          t.powered = powered;
          t.multiTileOrigin = { x: x0, y: y0 };
          t.multiTileSize = { w: 3, h: 3 };
        }
      }
      return Array.from(build(world, mesh).emissive.emis).filter((e) => e >= 8 && e < 9);
    };
    const on = lcdVals(true);
    // 64 x 28 cells; the two pole rows are triangles, the rest quads of two triangles (x3 vertices) each
    expect(new Set(on.map((e) => Math.round(e * 2048))).size).toBe(64 * 28);
    expect(lcdVals(false)).toEqual([]);
  });

  it('every neon casino resort theme (3x3) is overlap-free, inside its lot, finite and glows only when powered', () => {
    const spots = new Map<string, Array<[number, number]>>();
    for (let y0 = 17; y0 <= 26; y0++) {
      for (let x0 = 17; x0 <= 26; x0++) {
        const v = casinoVariantAt(x0, y0);
        spots.set(v, [...(spots.get(v) ?? []), [x0, y0]]);
      }
    }
    expect([...spots.keys()].sort()).toEqual([...CASINO_VARIANTS].sort());

    const failures: string[] = [];
    const trisByVariant: number[] = [];
    for (const variant of CASINO_VARIANTS) {
      for (const [x0, y0] of (spots.get(variant) ?? []).slice(0, 2)) {
        for (const powered of [true, false]) {
          for (let y = 14; y <= 30; y++) for (let x = 14; x <= 30; x++) resetTile(world.tiles[y][x]);
          for (let x = x0 - 1; x <= x0 + 3; x++) world.tiles[y0 + 3][x].structure = 'road';
          for (let dy = 0; dy < 3; dy++) {
            for (let dx = 0; dx < 3; dx++) {
              const t = world.tiles[y0 + dy][x0 + dx];
              t.structure = 'neon_casino';
              t.structureEra = 3;
              t.level = 2;
              t.powered = powered;
              t.multiTileOrigin = { x: x0, y: y0 };
              t.multiTileSize = { w: 3, h: 3 };
            }
          }
          const b = build(world, mesh);
          const label = `casino ${variant} @${x0},${y0} powered=${powered}`;
          const all = [b.solid, b.emissive, b.glass, b.metal];
          const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
          if (powered && x0 === (spots.get(variant) ?? [])[0][0] && y0 === (spots.get(variant) ?? [])[0][1]) trisByVariant.push(tris);
          if (tris < 80) failures.push(`${label}: only ${tris} triangles`);
          if (tris > 12000) failures.push(`${label}: ${tris} triangles is over budget`);
          const hits = findCoplanarOverlaps(all);
          if (hits.length) failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((n) => n.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
          for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
          if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
          if (powered && maxEmis(b) < 0.9) failures.push(`${label}: no neon glow (${maxEmis(b)})`);
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const batch of all) {
            for (let i = 0; i < batch.pos.length; i += 3) {
              if (!Number.isFinite(batch.pos[i]) || !Number.isFinite(batch.pos[i + 1]) || !Number.isFinite(batch.pos[i + 2])) {
                failures.push(`${label}: non-finite vertex`);
                break;
              }
              minX = Math.min(minX, batch.pos[i]);
              maxX = Math.max(maxX, batch.pos[i]);
              minZ = Math.min(minZ, batch.pos[i + 2]);
              maxZ = Math.max(maxZ, batch.pos[i + 2]);
            }
          }
          if (minX < x0 - 0.03 || maxX > x0 + 3 + 0.03 || minZ < y0 - 0.03 || maxZ > y0 + 3 + 0.03) {
            failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
    // six themes really are six different buildings
    expect(new Set(trisByVariant).size).toBe(CASINO_VARIANTS.length);
  });

  it('the Hard Rock guitar tower (player pick) is overlap-free, inside its lot, finite, dark when unpowered and its own design', () => {
    const failures: string[] = [];
    const triCount = (b: ReturnType<typeof build>): number => [b.solid, b.emissive, b.glass, b.metal].reduce((n, x) => n + x.pos.length / 9, 0);
    for (const era of [1, 3, 5]) {
      for (const powered of [true, false]) {
        setup('neon_casino', era, powered);
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) world.tiles[OY + dy][OX + dx].casinoTheme = 'guitar';
        const b = build(world, mesh);
        const label = `guitar era ${era} powered=${powered}`;
        const all = [b.solid, b.emissive, b.glass, b.metal];
        const tris = triCount(b);
        if (tris < 300 || tris > 12000) failures.push(`${label}: ${tris} triangles`);
        const hits = findCoplanarOverlaps(all);
        if (hits.length) failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((n) => n.toFixed(2))} d=${h.planeDist.toFixed(3)}`).join(' | ')}`);
        for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
        if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
        if (powered && maxEmis(b) < 0.9) failures.push(`${label}: no neon glow`);
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const batch of all) {
          for (let i = 0; i < batch.pos.length; i += 3) {
            if (!Number.isFinite(batch.pos[i]) || !Number.isFinite(batch.pos[i + 1]) || !Number.isFinite(batch.pos[i + 2])) failures.push(`${label}: non-finite vertex`);
            minX = Math.min(minX, batch.pos[i]);
            maxX = Math.max(maxX, batch.pos[i]);
            minZ = Math.min(minZ, batch.pos[i + 2]);
            maxZ = Math.max(maxZ, batch.pos[i + 2]);
          }
        }
        if (minX < OX - 0.03 || maxX > OX + 3 + 0.03 || minZ < OY - 0.03 || maxZ > OY + 3 + 0.03) failures.push(`${label}: outside lot`);
      }
    }
    expect(failures).toEqual([]);
    // different from every random-roll resort
    setup('neon_casino', 3, true);
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) world.tiles[OY + dy][OX + dx].casinoTheme = 'guitar';
    const guitarTris = triCount(build(world, mesh));
    for (const theme of CASINO_VARIANTS) {
      setup('neon_casino', 3, true);
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) world.tiles[OY + dy][OX + dx].casinoTheme = theme;
      expect(triCount(build(world, mesh)), theme).not.toBe(guitarTris);
    }
  });

  it('the guitar silhouette has a wide body, a waist, a thin neck and a flared headstock, and stays out of the random roll', () => {
    expect(GUITAR_FLOORS).toBeGreaterThan(10);
    const body = guitarHalfWidth(0.12);
    const waist = guitarHalfWidth(0.27);
    const neck = guitarHalfWidth(0.7);
    const head = guitarHalfWidth(0.95);
    expect(waist).toBeLessThan(body);
    expect(neck).toBeLessThan(waist * 0.4);
    expect(head).toBeGreaterThan(neck);
    expect((CASINO_VARIANTS as readonly string[]).includes('guitar')).toBe(false);
  });

  it('a casino built with a chosen theme shows that design regardless of where it stands', () => {
    const tris = new Map<string, number>();
    for (const theme of CASINO_VARIANTS) {
      setup('neon_casino', 3, true);
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) world.tiles[OY + dy][OX + dx].casinoTheme = theme;
      const b = build(world, mesh);
      tris.set(theme, [b.solid, b.emissive, b.glass, b.metal].reduce((n, x) => n + x.pos.length / 9, 0));
    }
    expect(new Set(tris.values()).size).toBe(CASINO_VARIANTS.length);
    // and the choice is not the old position roll: same tile, theme cleared, gives the rolled design again
    setup('neon_casino', 3, true);
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) world.tiles[OY + dy][OX + dx].casinoTheme = undefined;
    const rolled = build(world, mesh);
    const rolledTris = [rolled.solid, rolled.emissive, rolled.glass, rolled.metal].reduce((n, x) => n + x.pos.length / 9, 0);
    expect(tris.get(casinoVariantAt(OX, OY))).toBe(rolledTris);
  });
});

describe('casino theme picker', () => {
  it('places the picked design, "random" leaves it to the lot roll, and the pick survives a save', () => {
    const w = arena();
    powerGrid(w);
    expect(w.activeCasinoTheme).toBe('random');
    w.setCasinoTheme('sphere');
    w.applyToolToTiles('civ_neon_casino', [{ x: 40, y: 38 }]);
    const t = w.tiles[38][40];
    expect(t.structure).toBe('neon_casino');
    expect(t.casinoTheme).toBe('sphere');

    w.setCasinoTheme('random');
    w.applyToolToTiles('civ_neon_casino', [{ x: 48, y: 38 }]);
    expect(w.tiles[38][48].structure).toBe('neon_casino');
    expect(w.tiles[38][48].casinoTheme).toBeUndefined();

    const back = WorldState.deserialize(w.serialize());
    expect(back.tiles[38][40].casinoTheme).toBe('sphere');
    expect(back.tiles[38][48].casinoTheme).toBeUndefined();
  });

  it('a save that still carries the retired Mirage design loads as Resorts World', () => {
    const w = arena();
    powerGrid(w);
    w.setCasinoTheme('resorts_world');
    w.applyToolToTiles('civ_neon_casino', [{ x: 40, y: 38 }]);
    (w.tiles[38][40] as { casinoTheme?: string }).casinoTheme = 'volcano';
    const back = WorldState.deserialize(w.serialize());
    expect(back.tiles[38][40].casinoTheme).toBe('resorts_world');
  });

  it('only casinos carry a theme', () => {
    const w = arena();
    powerGrid(w);
    w.setCasinoTheme('paris');
    w.applyToolToTiles('civ_jazz_club', [{ x: 40, y: 41 }]);
    expect(w.tiles[41][40].casinoTheme).toBeUndefined();
  });

  it('every real-world Las Vegas casino theme (all 14) is overlap-free, inside its lot, finite, dark when unpowered, uniquely built, saveable, and wired in the picker', () => {
    const NEW_VEGAS_THEMES = ['venetian', 'mgm_grand', 'wynn', 'excalibur', 'strat', 'nyny', 'flamingo'] as const;
    expect(CASINO_THEMES.length).toBe(14);
    for (const theme of CASINO_THEMES) {
      expect(CASINO_THEME_DEFS[theme], theme).toBeDefined();
      expect(indexHtml, `picker button for ${theme}`).toContain(`data-casino-theme="${theme}"`);
    }
    for (const theme of NEW_VEGAS_THEMES) {
      expect((CASINO_VARIANTS as readonly string[]).includes(theme), `${theme} stays out of random pool`).toBe(false);
    }

    const w = new WorldState();
    for (const row of w.tiles) for (const t of row) resetTile(t);
    w.districts = [];
    const mesh = new TerrainMeshCache();
    const failures: string[] = [];
    const trisByTheme = new Map<string, number>();

    for (const theme of CASINO_THEMES) {
      const eras = (NEW_VEGAS_THEMES as readonly string[]).includes(theme) ? [1, 3, 5] : [3];
      for (const era of eras) {
        for (const powered of [true, false]) {
          resetPatch(w);
          for (let x = OX - 1; x <= OX + 3; x++) w.tiles[OY + 3][x].structure = 'road';
          for (let dy = 0; dy < 3; dy++) {
            for (let dx = 0; dx < 3; dx++) {
              const t = w.tiles[OY + dy][OX + dx];
              t.structure = 'neon_casino';
              t.structureEra = era as Tile['structureEra'];
              t.level = 3;
              t.powered = powered;
              t.casinoTheme = theme;
              t.multiTileOrigin = { x: OX, y: OY };
              t.multiTileSize = { w: 3, h: 3 };
            }
          }
          const b = build(w, mesh);
          const label = `vegas ${theme} era=${era} powered=${powered}`;
          const all = [b.solid, b.emissive, b.glass, b.metal];
          const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
          if (era === 3 && powered) trisByTheme.set(theme, tris);
          if (tris < 300 || tris > 12000) failures.push(`${label}: ${tris} triangles`);
          const hits = findCoplanarOverlaps(all);
          if (hits.length) failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((n) => n.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
          for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
          if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
          if (powered && maxEmis(b) < 0.9) failures.push(`${label}: no neon glow (${maxEmis(b)})`);
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const batch of all) {
            for (let i = 0; i < batch.pos.length; i += 3) {
              if (!Number.isFinite(batch.pos[i]) || !Number.isFinite(batch.pos[i + 1]) || !Number.isFinite(batch.pos[i + 2])) {
                failures.push(`${label}: non-finite vertex`);
                break;
              }
              minX = Math.min(minX, batch.pos[i]);
              maxX = Math.max(maxX, batch.pos[i]);
              minZ = Math.min(minZ, batch.pos[i + 2]);
              maxZ = Math.max(maxZ, batch.pos[i + 2]);
            }
          }
          if (minX < OX - 0.03 || maxX > OX + 3 + 0.03 || minZ < OY - 0.03 || maxZ > OY + 3 + 0.03) {
            failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
    expect(new Set(trisByTheme.values()).size).toBe(CASINO_THEMES.length);

    // Save/load round trip for every new Vegas theme
    const sw = arena();
    powerGrid(sw);
    NEW_VEGAS_THEMES.forEach((theme, idx) => {
      sw.setCasinoTheme(theme);
      sw.applyToolToTiles('civ_neon_casino', [{ x: 32 + idx * 4, y: 36 }]);
      expect(sw.tiles[36][32 + idx * 4].casinoTheme).toBe(theme);
    });
    const back = WorldState.deserialize(sw.serialize());
    NEW_VEGAS_THEMES.forEach((theme, idx) => {
      expect(back.tiles[36][32 + idx * 4].casinoTheme).toBe(theme);
    });
  });
});
