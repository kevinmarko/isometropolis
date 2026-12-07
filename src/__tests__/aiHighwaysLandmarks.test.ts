/**
 * AI highways, AI landmarks and the rotating lighthouse beam (docs/features/civic-landmarks-highways.md,
 * "Round 2"). Covers the shared El-Hwy stamping helper, the AI bypass planner (never over buildings, ramps at both
 * ends, link roads that really reach the street network, cost and Age gates), the AI site search for the 2x2 /
 * shore / motorway landmarks, and that the beam sits exactly on the lantern the model draws.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { lighthouseBeacon } from '../render3d/buildings/civicExpansion.ts';
import { BEAM_CFG, LighthouseBeams, clearLength } from '../render3d/dynamic/lighthouseBeams.ts';
import { tileBaseY } from '../render3d/coords3d.ts';
import { findBuildSiteForCiv, placeAiStructure } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  AI_HIGHWAY_CFG,
  aiBuildElevatedHighway,
  aiBuildInterchange,
  aiHighwayCost,
  aiInterchangeCost,
  applyElevatedBypass,
  countCivInterchanges,
  countCivRamps,
  planElevatedBypass,
  stampElevatedHighwayPair,
} from '../sim/highwayBuild.ts';
import type { Civilization, Tile } from '../types.ts';
import { OX, OY, build, resetPatch } from './helpers/render3dProbe.ts';

const A0 = 30;
const A1 = 70;

/** A fresh world with a flat, empty 40x40 arena owned by an AI civ whose only city sits in the middle. */
function aiArena(): { w: WorldState; civ: Civilization } {
  const w = new WorldState();
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.civs.find((c) => c.id !== w.chosenCivId)!;
  civ.era = 3;
  civ.population = 120;
  civ.wood = civ.stone = civ.gold = 5000;
  civ.capital = { x: 50, y: 50 };
  civ.cities = [{ x: 50, y: 50 }];
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.trafficLoad = 0;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
    }
  }
  return { w, civ };
}

/** A compact downtown: a busy east-west main street at y=50 lined with houses on both sides, plus side streets. */
function downtown(w: WorldState, civ: Civilization): void {
  for (let x = 38; x <= 62; x++) {
    const r = w.tiles[50][x];
    r.structure = 'road';
    r.trafficLoad = 85;
    for (const y of [49, 51]) {
      const h = w.tiles[y][x];
      if (x % 6 === 0) {
        h.structure = 'road';
        h.trafficLoad = 40;
      } else {
        h.structure = 'house';
        h.ownerCivId = civ.id;
      }
    }
  }
}

/** Breadth-first over ground streets and ramps: can traffic leave `from` and reach `to`? */
function streetConnected(w: WorldState, from: Tile, to: Tile): boolean {
  const seen = new Set<string>([`${from.x},${from.y}`]);
  const q: Tile[] = [from];
  while (q.length) {
    const t = q.shift()!;
    if (t === to) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = w.tiles[t.y + dy]?.[t.x + dx];
      const k = `${t.x + dx},${t.y + dy}`;
      if (!n || seen.has(k)) continue;
      if (n.structure === 'highway_ramp' || (n.structure === 'road' && !n.elevatedDeck)) {
        seen.add(k);
        q.push(n);
      }
    }
  }
  return false;
}

describe('shared El-Hwy stamping', () => {
  it('writes two opposed, cross-referenced lanes exactly like the player decree', () => {
    const { w, civ } = aiArena();
    expect(stampElevatedHighwayPair(w.tiles, 40, 40, 2, civ.id)).toBe(2);
    const a = w.tiles[40][40].elevatedDeck!;
    const b = w.tiles[41][40].elevatedDeck!;
    expect(a).toEqual({ kind: 'highway', roadDir: 2, partnerOffset: { x: 0, y: 1 } });
    expect(b).toEqual({ kind: 'highway', roadDir: 6, partnerOffset: { x: 0, y: -1 } });
    stampElevatedHighwayPair(w.tiles, 45, 40, 4, civ.id);
    expect(w.tiles[40][45].elevatedDeck).toEqual({ kind: 'highway', roadDir: 4, partnerOffset: { x: 1, y: 0 } });
    expect(w.tiles[40][46].elevatedDeck).toEqual({ kind: 'highway', roadDir: 0, partnerOffset: { x: -1, y: 0 } });

    // The player's El-Hwy corridor produces the same records through the same helper
    w.infiniteMana = true;
    const chosen = w.getChosenCiv();
    chosen.era = 3;
    for (let y = 60; y <= 62; y++) for (let x = 34; x <= 44; x++) w.tiles[y][x].ownerCivId = chosen.id;
    const plan = w.planCorridor({ tool: 'civ_highway', start: { x: 35, y: 60 }, end: { x: 42, y: 60 } });
    expect(w.applyCorridorPlan(plan, { tool: 'civ_highway' }).appliedCount).toBeGreaterThan(0);
    expect(w.tiles[60][38].elevatedDeck).toEqual({ kind: 'highway', roadDir: 2, partnerOffset: { x: 0, y: 1 } });
    expect(w.tiles[61][38].elevatedDeck).toEqual({ kind: 'highway', roadDir: 6, partnerOffset: { x: 0, y: -1 } });
  });
});

describe('AI elevated bypass', () => {
  it('plans a bypass that never crosses a building, with free ramp sites and real link roads', () => {
    const { w, civ } = aiArena();
    downtown(w, civ);
    const plan = planElevatedBypass(w.tiles, civ);
    expect(plan).not.toBeNull();
    expect(plan!.len).toBe(plan!.sections.length);
    expect(plan!.len).toBeGreaterThanOrEqual(AI_HIGHWAY_CFG.minLen);
    expect(plan!.len).toBeLessThanOrEqual(AI_HIGHWAY_CFG.maxLen);
    // Consecutive sections are neighbours (one continuous carriageway)
    for (let i = 1; i < plan!.sections.length; i++) {
      const a = plan!.sections[i - 1], b = plan!.sections[i];
      expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBe(1);
    }
    for (const link of plan!.links) expect(link.length).toBeLessThanOrEqual(AI_HIGHWAY_CFG.linkDist);
  });

  it('bends round a corner with a 2x2 elbow when no straight route fits', () => {
    const { w, civ } = aiArena();
    // Fill the arena with houses, leaving an L-shaped 2-wide corridor: west-east along rows 40-41 (x 34..47),
    // then north-south down columns 46-47 (y 40..53), with a street at each far end
    for (let y = A0; y < A1; y++) for (let x = A0; x < A1; x++) w.tiles[y][x].structure = 'house';
    for (let x = 34; x <= 47; x++) for (const y of [40, 41]) w.tiles[y][x].structure = 'none';
    for (let y = 40; y <= 53; y++) for (const x of [46, 47]) w.tiles[y][x].structure = 'none';
    for (const y of [40, 41, 42]) w.tiles[y][33].structure = 'road';
    for (const x of [45, 46, 47, 48]) w.tiles[54][x].structure = 'road';
    civ.capital = { x: 44, y: 46 };
    civ.cities = [{ x: 44, y: 46 }];
    const plan = planElevatedBypass(w.tiles, civ)!;
    expect(plan).not.toBeNull();
    expect(plan.bends).toBe(1);
    w.totalTicks = 5;
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === civ.id) t.trafficLoad = 0;
    // a bypass needs traffic to relieve: jam the street at its far end
    for (const x of [45, 46, 47]) w.tiles[54][x].trafficLoad = 85;
    expect(aiBuildElevatedHighway(w, civ)).toBe(true);
    // The elbow: a 2x2 block of decks with exactly one N/S exit and one E/W exit (what the renderer sweeps)
    const deck = (x: number, y: number): boolean => {
      const t = w.tiles[y]?.[x];
      return !!t?.elevatedDeck && t.elevatedDeck.kind === 'highway' && !t.elevatedDeck.isRamp;
    };
    let elbows = 0;
    for (let y = A0; y < A1 - 1; y++) {
      for (let x = A0; x < A1 - 1; x++) {
        if (!deck(x, y) || !deck(x + 1, y) || !deck(x, y + 1) || !deck(x + 1, y + 1)) continue;
        const n = deck(x, y - 1) && deck(x + 1, y - 1), s = deck(x, y + 2) && deck(x + 1, y + 2);
        const wv = deck(x - 1, y) && deck(x - 1, y + 1), e = deck(x + 2, y) && deck(x + 2, y + 1);
        if (n !== s && wv !== e) elbows++;
      }
    }
    expect(elbows).toBe(1);
    // Nothing but the corridor was decked, and both ends reach their street
    for (let y = A0; y < A1; y++) for (let x = A0; x < A1; x++) if (deck(x, y)) expect(w.tiles[y][x].structure).toBe('none');
    const ramps = w.tiles.flat().filter((t) => t.structure === 'highway_ramp' && t.ownerCivId === civ.id);
    expect(ramps.length).toBe(4);
    expect(ramps.some((r) => streetConnected(w, r, w.tiles[41][33]))).toBe(true);
    expect(ramps.some((r) => streetConnected(w, r, w.tiles[54][46]))).toBe(true);
    expect(w.chronicle.some((e) => /sweeping bend/.test(e.text))).toBe(true);
  });

  it('builds decks, four ramps and link roads; every end reaches the main street; it pays for it', () => {
    const { w, civ } = aiArena();
    downtown(w, civ);
    const before = { wood: civ.wood, stone: civ.stone, gold: civ.gold };
    w.totalTicks = 5;
    expect(aiBuildElevatedHighway(w, civ)).toBe(true);
    expect(countCivRamps(w.tiles, civ.id)).toBe(4);

    const decks: Tile[] = [];
    const ramps: Tile[] = [];
    for (let y = A0; y < A1; y++) {
      for (let x = A0; x < A1; x++) {
        const t = w.tiles[y][x];
        if (t.structure === 'highway_ramp') ramps.push(t);
        else if (t.elevatedDeck?.kind === 'highway') decks.push(t);
      }
    }
    expect(decks.length % 2).toBe(0);
    expect(decks.length / 2).toBeGreaterThanOrEqual(AI_HIGHWAY_CFG.minLen);
    for (const d of decks) {
      // Never over a building: only open land, streets, rail, canals, water
      expect(['none', 'road', 'rail_track', 'canal']).toContain(d.structure);
      // Lanes run opposite ways and point at each other
      const off = d.elevatedDeck!.partnerOffset!;
      const partner = w.tiles[d.y + off.y][d.x + off.x].elevatedDeck!;
      expect(partner.partnerOffset).toEqual({ x: 0 - off.x, y: 0 - off.y });
      expect((d.elevatedDeck!.roadDir! + 4) % 8).toBe(partner.roadDir);
    }
    for (const r of ramps) {
      // Each ramp's high end faces a deck
      const dir = r.elevatedDeck!.rampConnectDir!;
      const v = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][dir];
      const hi = w.tiles[r.y + v[1]][r.x + v[0]];
      expect(hi.elevatedDeck?.kind).toBe('highway');
      expect(hi.elevatedDeck?.isRamp).toBeFalsy();
      // ...and traffic can drive from it to the main street
      expect(streetConnected(w, r, w.tiles[50][50])).toBe(true);
    }

    const cost = aiHighwayCost(decks.length / 2);
    expect(civ.wood).toBeLessThanOrEqual(before.wood - cost.wood);
    expect(civ.stone).toBeLessThanOrEqual(before.stone - cost.stone);
    expect(civ.gold).toBeLessThanOrEqual(before.gold - cost.gold);
    expect(w.chronicle.some((e) => /elevated expressway bypass/.test(e.text))).toBe(true);

    // One bypass per Age below IV, two from Age IV: a second call builds the second, a third does nothing
    aiBuildElevatedHighway(w, civ);
    expect(countCivRamps(w.tiles, civ.id)).toBeLessThanOrEqual(8);
    const n = countCivRamps(w.tiles, civ.id);
    expect(aiBuildElevatedHighway(w, civ)).toBe(false);
    expect(countCivRamps(w.tiles, civ.id)).toBe(n);
  });

  it('respects the Age, population, congestion and player gates', () => {
    const { w, civ } = aiArena();
    downtown(w, civ);
    civ.era = 1;
    expect(aiBuildElevatedHighway(w, civ)).toBe(false);
    civ.era = 2;
    civ.population = 20;
    expect(aiBuildElevatedHighway(w, civ)).toBe(false);
    // every Age needs congested streets: clear the traffic everywhere the civ owns (it has another town) and it waits
    civ.population = 120;
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === civ.id) t.trafficLoad = 0;
    expect(aiBuildElevatedHighway(w, civ)).toBe(false);
    civ.era = 3;
    expect(aiBuildElevatedHighway(w, civ)).toBe(false);
    for (let x = 38; x <= 62; x++) w.tiles[50][x].trafficLoad = 85;
    expect(aiBuildElevatedHighway(w, civ)).toBe(true);
    // The player's own civ is never touched
    const chosen = w.getChosenCiv();
    Object.assign(chosen, { era: 3, population: 500, gold: 9999, stone: 9999, wood: 9999 });
    expect(aiBuildElevatedHighway(w, chosen)).toBe(false);
  });

  it('imports missing stone with gold, but never below the gold reserve', () => {
    const { w, civ } = aiArena();
    downtown(w, civ);
    civ.stone = 0;
    civ.wood = 0;
    civ.gold = AI_HIGHWAY_CFG.goldReserve; // nothing spare: no bypass
    expect(aiBuildElevatedHighway(w, civ)).toBe(false);
    civ.gold = 5000;
    expect(aiBuildElevatedHighway(w, civ)).toBe(true);
    expect(civ.stone).toBe(0);
    expect(civ.gold).toBeGreaterThanOrEqual(AI_HIGHWAY_CFG.goldReserve);
    expect(civ.gold).toBeLessThan(5000 - aiHighwayCost(AI_HIGHWAY_CFG.minLen).gold);
  });
});

describe('AI cloverleaf interchange', () => {
  /** A straight north-south bypass down columns 50-51 (rows 35..55) over an east-west street on row 45. */
  function bypassOverStreet(w: WorldState, civ: Civilization): void {
    for (let x = 38; x <= 62; x++) {
      const r = w.tiles[45][x];
      r.structure = 'road';
      r.trafficLoad = 80;
    }
    const sections = [];
    for (let y = 35; y <= 55; y++) sections.push({ x: 50, y, dir: 4 as const });
    applyElevatedBypass(w.tiles, {
      sections,
      ramps: [{ x: 50, y: 34, connectDir: 4 }, { x: 51, y: 34, connectDir: 4 }, { x: 50, y: 56, connectDir: 0 }, { x: 51, y: 56, connectDir: 0 }],
      len: sections.length,
      bends: 0,
      score: 0,
      links: [[], []],
    }, civ.id, 3);
  }

  it('drops a 4x4 cloverleaf centred on the deck where the bypass crosses a street, once per bypass', () => {
    const { w, civ } = aiArena();
    bypassOverStreet(w, civ);
    const gold = civ.gold;
    expect(aiBuildInterchange(w, civ)).toBe(true);
    expect(countCivInterchanges(w.tiles, civ.id)).toBe(1);
    // Columns 49..52 (deck 50-51 plus one either side) so the flyover centre (origin + 2 = 51) is the median seam
    for (let y = 44; y <= 47; y++) {
      for (let x = 49; x <= 52; x++) {
        const t = w.tiles[y][x];
        expect(t.structure).toBe('highway_interchange');
        expect(t.multiTileOrigin).toEqual({ x: 49, y: 44 });
        expect(t.multiTileSize).toEqual({ w: 4, h: 4 });
        expect(t.elevatedDeck?.roadDir).toBe(4);
      }
    }
    // The motorway carries on straight either side, and the street still meets the junction on both flanks
    expect(w.tiles[43][50].elevatedDeck?.roadDir).toBe(4);
    expect(w.tiles[48][51].elevatedDeck?.roadDir).toBe(0);
    expect(w.tiles[45][48].structure).toBe('road');
    expect(w.tiles[45][53].structure).toBe('road');
    expect(civ.gold).toBeLessThanOrEqual(gold - aiInterchangeCost().gold);
    // One per bypass
    expect(aiBuildInterchange(w, civ)).toBe(false);
  });

  it('waits for Age IV and a bypass, and never builds for the player', () => {
    const { w, civ } = aiArena();
    expect(aiBuildInterchange(w, civ)).toBe(false); // no bypass yet
    bypassOverStreet(w, civ);
    civ.era = 2;
    expect(aiBuildInterchange(w, civ)).toBe(false);
    civ.era = 3;
    const chosen = w.getChosenCiv();
    expect(aiBuildInterchange(w, chosen)).toBe(false);
    expect(aiBuildInterchange(w, civ)).toBe(true);
  });
});

describe('AI landmark sites', () => {
  it('finds level, empty 2x2 footprints for the museum and cathedral and stamps all four cells', () => {
    const { w, civ } = aiArena();
    downtown(w, civ);
    for (const kind of ['museum', 'cathedral'] as const) {
      const site = findBuildSiteForCiv(w, civ, kind)!;
      expect(site).toBeTruthy();
      placeAiStructure(w, civ, site, kind);
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const c = w.tiles[site.y + dy][site.x + dx];
          expect(c.structure).toBe(kind);
          expect(c.multiTileOrigin).toEqual({ x: site.x, y: site.y });
          expect(c.multiTileSize).toEqual({ w: 2, h: 2 });
          expect(c.maxHp).toBeGreaterThan(STRUCTURE_DEFS[kind].maxHp);
        }
      }
    }
  });

  it('puts the lighthouse on the shore and the service plaza beside a highway, or nowhere', () => {
    const { w, civ } = aiArena();
    downtown(w, civ);
    expect(findBuildSiteForCiv(w, civ, 'lighthouse')).toBeNull();
    expect(findBuildSiteForCiv(w, civ, 'service_plaza')).toBeNull();
    // A bay to the south and an elevated highway to the north
    for (let y = 58; y < 62; y++) for (let x = 44; x < 56; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'deep_water';
      t.elevation = 0;
      t.ownerCivId = null;
    }
    for (let x = 44; x < 52; x++) stampElevatedHighwayPair(w.tiles, x, 42, 2, civ.id);
    const lh = findBuildSiteForCiv(w, civ, 'lighthouse')!;
    expect(lh).toBeTruthy();
    expect(w.tiles[lh.y + 1][lh.x].elevation === 0 || w.tiles[lh.y][lh.x + 1].elevation === 0 ||
      w.tiles[lh.y][lh.x - 1].elevation === 0 || w.tiles[lh.y - 1][lh.x].elevation === 0).toBe(true);
    const sp = findBuildSiteForCiv(w, civ, 'service_plaza')!;
    expect(sp).toBeTruthy();
    let nearHwy = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (w.tiles[sp.y + dy][sp.x + dx].elevatedDeck?.kind === 'highway') nearHwy = true;
    }
    expect(nearHwy).toBe(true);
    // Nothing is ever built under a deck
    expect(w.tiles[sp.y][sp.x].elevatedDeck).toBeUndefined();
  });
});

describe('rotating lighthouse beam', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;
  beforeAll(() => {
    world = new WorldState();
    mesh = new TerrainMeshCache();
  });

  function setup(seaSide: 0 | 1 | 2 | 3, era: number): Tile {
    resetPatch(world);
    // World dirs 0=+Z(+y), 1=+X, 2=-Z(-y), 3=-X
    const [dx, dy] = [[0, 1], [1, 0], [0, -1], [-1, 0]][seaSide];
    for (let k = -2; k <= 2; k++) {
      const t = world.tiles[OY + dy + (dx !== 0 ? k : 0)][OX + dx + (dy !== 0 ? k : 0)];
      t.terrain = 'water';
      t.elevation = 0;
      t.ownerCivId = null;
    }
    // Street on the far side
    world.tiles[OY - dy][OX - dx].structure = 'road';
    const t = world.tiles[OY][OX];
    t.structure = 'lighthouse';
    t.structureEra = era as Tile['structureEra'];
    return t;
  }

  it('the beam sits exactly on the lantern the model draws, whichever side the sea is on', () => {
    for (const side of [0, 1, 2, 3] as const) {
      const t = setup(side, 4);
      const b = lighthouseBeacon(t, world.tiles, 4)!;
      expect(b).toBeTruthy();
      expect(b.seaDir).toBe(side);
      // Tower leans towards the sea
      const [dx, dz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][side];
      expect((b.x - (OX + 0.5)) * dx + (b.z - (OY + 0.5)) * dz).toBeGreaterThan(0.1);
      // Centroid of the fully-lit lantern vertices (e >= 0.99) is the beam origin
      const e = build(world, mesh).emissive;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let i = 0; i < e.emis.length; i++) {
        if (e.emis[i] < 0.99) continue;
        sx += e.pos[i * 3];
        sy += e.pos[i * 3 + 1];
        sz += e.pos[i * 3 + 2];
        n++;
      }
      expect(n).toBeGreaterThan(0);
      expect(Math.abs(sx / n - b.x)).toBeLessThan(0.02);
      expect(Math.abs(sz / n - b.z)).toBeLessThan(0.02);
      expect(Math.abs(sy / n - b.y)).toBeLessThan(0.05);
    }
  });

  it('no beam for an Age I fire basket, an unpowered or damaged lighthouse, or one still being built', () => {
    let t = setup(1, 1);
    expect(lighthouseBeacon(t, world.tiles, 1)).toBeNull();
    t = setup(1, 3);
    t.powered = false;
    expect(lighthouseBeacon(t, world.tiles)).toBeNull();
    t = setup(1, 3);
    t.hp = 10;
    expect(lighthouseBeacon(t, world.tiles)).toBeNull();
    t = setup(1, 3);
    t.buildProgress = 40;
    expect(lighthouseBeacon(t, world.tiles)).toBeNull();
    t = setup(1, 3);
    expect(lighthouseBeacon(t, world.tiles)).not.toBeNull();
  });

  it('stops at a hill: a cone pointing into high ground is cut short, one pointing out to sea is not', () => {
    const t = setup(1, 4); // sea to the east
    const b = lighthouseBeacon(t, world.tiles, 4)!;
    // A ridge two tiles west, high enough to stand above the lantern
    for (let y = OY - 3; y <= OY + 3; y++) for (const x of [OX - 2, OX - 3]) world.tiles[y][x].elevation = 4;
    expect(tileBaseY(world.tiles[OY][OX - 2])).toBeGreaterThan(b.y);
    const west = clearLength(world.tiles, b.x, b.y, b.z, -Math.PI / 2);
    const east = clearLength(world.tiles, b.x, b.y, b.z, Math.PI / 2);
    expect(west).toBeLessThan(2);
    expect(west).toBeGreaterThan(1);
    expect(east).toBe(BEAM_CFG.length);
    // Drawn: two cone instances, the westward one scaled down
    const root = new THREE.Group();
    const beams = new LighthouseBeams(root);
    // Choose a time whose yaw points the first cone due west
    const phase = (() => { beams.update(world, 0, 0.9, b.x, b.z, 40); const m = new THREE.Matrix4(); (root.children[0] as THREE.InstancedMesh).getMatrixAt(0, m); return Math.atan2(m.elements[8], m.elements[10]); })();
    const tWest = (-Math.PI / 2 - phase) / BEAM_CFG.spin;
    beams.update(world, tWest, 0.9, b.x, b.z, 40);
    expect(beams.lastCones).toBe(2);
    const inst = root.children[0] as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    inst.getMatrixAt(0, m);
    const scale0 = new THREE.Vector3().setFromMatrixScale(m).x;
    inst.getMatrixAt(1, m);
    const scale1 = new THREE.Vector3().setFromMatrixScale(m).x;
    expect(scale0).toBeCloseTo(west / BEAM_CFG.length, 2);
    expect(scale1).toBeCloseTo(1, 5);
    beams.dispose();
  });

  it('sweeps round at night in one draw call and switches off by day', () => {
    setup(1, 4);
    const root = new THREE.Group();
    const beams = new LighthouseBeams(root);
    const cx = OX + 0.5, cz = OY + 0.5;
    beams.update(world, 10, 0.9, cx, cz, 40);
    expect(beams.lastActive).toBe(1);
    const inst = root.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
    expect(root.children.length).toBe(1);
    expect(inst.visible).toBe(true);
    const m0 = new THREE.Matrix4();
    const m1 = new THREE.Matrix4();
    inst.getMatrixAt(0, m0);
    for (const v of m0.elements) expect(Number.isFinite(v)).toBe(true);
    beams.update(world, 11, 0.9, cx, cz, 40);
    inst.getMatrixAt(0, m1);
    // One second later it has turned by BEAM_CFG.spin radians
    const yaw = (m: THREE.Matrix4): number => Math.atan2(m.elements[8], m.elements[10]);
    let d = yaw(m1) - yaw(m0);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    expect(Math.abs(d - BEAM_CFG.spin)).toBeLessThan(1e-4);
    // Daylight: hidden
    beams.update(world, 12, 0.05, cx, cz, 40);
    expect(beams.lastActive).toBe(0);
    expect(inst.visible).toBe(false);
    // Out of camera range: culled
    beams.update(world, 13, 0.9, cx + 200, cz + 200, 20);
    expect(beams.lastActive).toBe(0);
    beams.dispose();
  });
});
