/**
 * Skybridges (docs/plans/2026-12-19-clean-tech-megaprojects.md, Task A3): glass walkways that link two high-rise
 * towers 2 to 6 tiles apart across a street.
 *
 * Covers the link rules and their plain-language refusals, the cost, what happens when a tower is demolished, closes
 * down or the street below changes, the save round trip (and a dangling link on load), the +4 land value, the
 * pedestrian-network hook, the 3D span geometry (finite, inside its corridor, dark when unlit, no coplanar overlaps),
 * the owner-tile emission hook and the chunk invalidation of both endpoints.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { Frame } from '../render3d/buildings/kit.ts';
import {
  SKYBRIDGE_END_OVERLAP,
  SKYBRIDGE_HALF_WIDTH,
  buildSkybridgeSpan,
} from '../render3d/buildings/cleanTech/skybridge3d.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { computeChunkSignature, tileSig } from '../render3d/renderer3d.ts';
import { WorldState } from '../sim/engine.ts';
import {
  SKYBRIDGE_ABANDON_TICKS,
  SKYBRIDGE_COST_PER_TILE,
  SKYBRIDGE_LAND_VALUE_BONUS,
  SKYBRIDGE_MAX_PER_TOWER,
  canLinkSkybridge,
  linkSkybridge,
  removeSkybridgesAt,
  resolveSkybridgeGeometry,
  skybridgeLinks,
  tickSkybridges,
} from '../sim/cleanTech/skybridge.ts';
import { beginPedestrianNet, computeWalkField, isWalkableLink, walkFieldDistFromBuilding } from '../sim/pedestrianNet.ts';
import { MAP_SIZE } from '../types.ts';
import type { StructureType, Tile } from '../types.ts';
import { build, countDegenerate, findCoplanarOverlaps, makeBatches, maxEmis } from './helpers/render3dProbe.ts';

const idx = (x: number, y: number): number => y * MAP_SIZE + x;

let w: WorldState;

function resetTile(t: Tile, civId: number): void {
  t.terrain = 'grass';
  t.elevation = 1;
  t.structure = 'none';
  t.structureEra = 3;
  t.level = 1;
  t.variant = 0;
  t.zone = 'none';
  t.zoneDensity = 1;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.ownerCivId = civId;
  t.buildProgress = 100;
  t.hp = 100;
  t.maxHp = 100;
  t.powered = true;
  t.missingUtility = 'none';
  t.plagueTimer = 0;
  t.onFire = 0;
  t.vacantSince = undefined;
  t.skybridgeTo = undefined;
  t.roadStyle = undefined;
  t.hasOverpass = undefined;
  t.hasRailCrossing = undefined;
  t.elevatedDeck = undefined;
  t.isTunnel = undefined;
  t.tunnelTube = undefined;
  t.historic = undefined;
  t.districtId = null;
  t.landValue = 50;
}

function resetArena(): void {
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 5000;
  w.infiniteMana = false;
  w.totalTicks = 1000;
  w.districts = [];
  for (let y = 12; y < 64; y++) for (let x = 12; x < 66; x++) resetTile(w.tiles[y][x], civ.id);
  w.trimRenderDirtyTiles();
}

function tower(x: number, y: number, st: StructureType = 'office_tower', size?: { w: number; h: number }): Tile {
  const civ = w.getChosenCiv();
  const sw = size?.w ?? 1;
  const sh = size?.h ?? 1;
  for (let dy = 0; dy < sh; dy++) {
    for (let dx = 0; dx < sw; dx++) {
      const t = w.tiles[y + dy][x + dx];
      t.structure = st;
      t.structureEra = 3;
      t.level = 3;
      t.zoneDensity = 3;
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.powered = true;
      if (sw * sh > 1) {
        t.multiTileOrigin = { x, y };
        t.multiTileSize = { w: sw, h: sh };
      }
    }
  }
  return w.tiles[y][x];
}

function road(x: number, y: number, style: Tile['roadStyle'] = 'avenue_4lane'): Tile {
  const t = w.tiles[y][x];
  t.structure = 'road';
  t.roadStyle = style;
  t.ownerCivId = w.getChosenCiv().id;
  return t;
}

/** Roads on the tiles between (x0, y) and (x1, y), exclusive, along a row. */
function roadRow(y: number, xFrom: number, xTo: number): void {
  for (let x = xFrom; x <= xTo; x++) road(x, y);
}
function roadCol(x: number, yFrom: number, yTo: number): void {
  for (let y = yFrom; y <= yTo; y++) road(x, y);
}

/** Two towers with a 4-tile avenue between them: (40,44) and (45,44), road on x 41..44. */
function standardPair(): { a: Tile; b: Tile } {
  const a = tower(40, 44);
  const b = tower(45, 44);
  roadRow(44, 41, 44);
  return { a, b };
}

const A = { x: 40, y: 44 };
const B = { x: 45, y: 44 };

beforeAll(() => {
  w = new WorldState();
});

beforeEach(() => {
  resetArena();
});

describe('skybridge rules', () => {
  it('links two D3 towers 4 tiles apart over an avenue and charges 240 gold', () => {
    const { a, b } = standardPair();
    const civ = w.getChosenCiv();
    const check = canLinkSkybridge(w, civ.id, A, B);
    expect(check).toEqual({ ok: true, span: 4, cost: 4 * SKYBRIDGE_COST_PER_TILE });
    expect(SKYBRIDGE_COST_PER_TILE * 4).toBe(240);

    const before = civ.gold;
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    expect(civ.gold).toBe(before - 240);
    expect(a.skybridgeTo).toEqual(B); // lower-index endpoint holds the link
    expect(b.skybridgeTo).toBeUndefined();
    expect(skybridgeLinks(w)).toEqual([{ ax: 40, ay: 44, bx: 45, by: 44, axis: 'EW', span: 4 }]);
  });

  it('stores the link on the lower-index endpoint whichever tower is clicked first', () => {
    const { a, b } = standardPair();
    const civ = w.getChosenCiv();
    expect(linkSkybridge(w, civ, B, A)).toBe(true);
    expect(a.skybridgeTo).toEqual(B);
    expect(b.skybridgeTo).toBeUndefined();
  });

  it('links north-south towers (axis NS) and reports the span', () => {
    tower(44, 40);
    tower(44, 47);
    roadCol(44, 41, 46);
    const civ = w.getChosenCiv();
    const check = canLinkSkybridge(w, civ.id, { x: 44, y: 47 }, { x: 44, y: 40 });
    expect(check).toEqual({ ok: true, span: 6, cost: 360 });
    expect(linkSkybridge(w, civ, { x: 44, y: 40 }, { x: 44, y: 47 })).toBe(true);
    expect(skybridgeLinks(w)).toEqual([{ ax: 44, ay: 40, bx: 44, by: 47, axis: 'NS', span: 6 }]);
  });

  it('refuses span 1 and span 7 with a plain reason', () => {
    const civ = w.getChosenCiv();
    tower(40, 44);
    tower(42, 44);
    road(41, 44);
    const close = canLinkSkybridge(w, civ.id, { x: 40, y: 44 }, { x: 42, y: 44 });
    expect(close.ok).toBe(false);
    if (!close.ok) expect(close.reason).toMatch(/too close/i);
    expect(linkSkybridge(w, civ, { x: 40, y: 44 }, { x: 42, y: 44 })).toBe(false);

    tower(40, 50);
    tower(48, 50);
    roadRow(50, 41, 47);
    const far = canLinkSkybridge(w, civ.id, { x: 40, y: 50 }, { x: 48, y: 50 });
    expect(far.ok).toBe(false);
    if (!far.ok) expect(far.reason).toMatch(/too far/i);
    expect(skybridgeLinks(w)).toEqual([]);
  });

  it('accepts the boundary spans 2 and 6', () => {
    const civ = w.getChosenCiv();
    tower(40, 44);
    tower(43, 44);
    roadRow(44, 41, 42);
    expect(canLinkSkybridge(w, civ.id, { x: 40, y: 44 }, { x: 43, y: 44 })).toEqual({ ok: true, span: 2, cost: 120 });
    tower(40, 50);
    tower(47, 50);
    roadRow(50, 41, 46);
    expect(canLinkSkybridge(w, civ.id, { x: 40, y: 50 }, { x: 47, y: 50 })).toEqual({ ok: true, span: 6, cost: 360 });
  });

  it('refuses a gap tile that is not a road, a highway overpass, a rail crossing or water', () => {
    const civ = w.getChosenCiv();
    standardPair();
    const reasonFor = (): string => {
      const c = canLinkSkybridge(w, civ.id, A, B);
      expect(c.ok).toBe(false);
      return c.ok ? '' : c.reason;
    };

    // open ground
    w.tiles[44][42].structure = 'none';
    w.tiles[44][42].roadStyle = undefined;
    expect(reasonFor()).toMatch(/street/i);
    road(42, 44);

    // a building in the way
    w.tiles[44][43].structure = 'house';
    expect(reasonFor()).toMatch(/street/i);
    road(43, 44);

    // a highway overpass crossing the avenue
    const hwy = w.tiles[44][42];
    hwy.roadStyle = 'highway';
    hwy.hasOverpass = true;
    hwy.roadDir = 0;
    expect(reasonFor()).toMatch(/expressway|highway/i);
    hwy.roadStyle = 'avenue_4lane';
    hwy.hasOverpass = undefined;
    expect(canLinkSkybridge(w, civ.id, A, B).ok).toBe(true);

    // a railway
    w.tiles[44][43].hasRailCrossing = true;
    expect(reasonFor()).toMatch(/rail/i);
    w.tiles[44][43].hasRailCrossing = undefined;

    // open water
    const wet = w.tiles[44][41];
    wet.structure = 'none';
    wet.roadStyle = undefined;
    wet.terrain = 'water';
    wet.elevation = 0;
    expect(reasonFor()).toMatch(/water/i);
    expect(linkSkybridge(w, civ, A, B)).toBe(false);
    expect(civ.gold).toBe(5000); // nothing is charged for a refusal
  });

  it('refuses a 4th bridge on one building', () => {
    const civ = w.getChosenCiv();
    tower(44, 44);
    tower(50, 44);
    tower(38, 44);
    tower(44, 50);
    tower(44, 38);
    roadRow(44, 45, 49);
    roadRow(44, 39, 43);
    roadCol(44, 45, 49);
    roadCol(44, 39, 43);
    const hub = { x: 44, y: 44 };
    expect(SKYBRIDGE_MAX_PER_TOWER).toBe(3);
    expect(linkSkybridge(w, civ, hub, { x: 50, y: 44 })).toBe(true);
    expect(linkSkybridge(w, civ, hub, { x: 38, y: 44 })).toBe(true);
    expect(linkSkybridge(w, civ, hub, { x: 44, y: 50 })).toBe(true);
    const fourth = canLinkSkybridge(w, civ.id, hub, { x: 44, y: 38 });
    expect(fourth.ok).toBe(false);
    if (!fourth.ok) expect(fourth.reason).toMatch(/at most 3/i);
    // the far tower is also refused when it is the one with the free slots
    const reversed = canLinkSkybridge(w, civ.id, { x: 44, y: 38 }, hub);
    expect(reversed.ok).toBe(false);
    expect(linkSkybridge(w, civ, hub, { x: 44, y: 38 })).toBe(false);
    expect(skybridgeLinks(w)).toHaveLength(3);
  });

  it('keeps a link on the lower-index tower when its slot is free, else on the other tower', () => {
    // `skybridgeTo` holds one target per tile, so a tower starts one bridge of its own and is the far end of the rest
    const civ = w.getChosenCiv();
    const a = tower(40, 44);
    const b = tower(45, 44);
    const p = tower(40, 38);
    const r = tower(40, 50);
    roadRow(44, 41, 44);
    roadCol(40, 39, 43);
    roadCol(40, 45, 49);
    expect(linkSkybridge(w, civ, { x: 40, y: 44 }, { x: 45, y: 44 })).toBe(true);
    expect(a.skybridgeTo).toEqual({ x: 45, y: 44 });
    expect(linkSkybridge(w, civ, { x: 40, y: 44 }, { x: 40, y: 38 })).toBe(true);
    expect(p.skybridgeTo).toEqual({ x: 40, y: 44 }); // P is the lower index and its slot was free
    expect(linkSkybridge(w, civ, { x: 40, y: 44 }, { x: 40, y: 50 })).toBe(true);
    expect(r.skybridgeTo).toEqual({ x: 40, y: 44 }); // A's own slot is taken, so the far tower holds this one
    expect(b.skybridgeTo).toBeUndefined();
    expect(skybridgeLinks(w)).toHaveLength(3);
    // and a 4th on A is refused whatever the slots look like
    const hub = canLinkSkybridge(w, civ.id, { x: 40, y: 44 }, { x: 40, y: 38 });
    expect(hub.ok).toBe(false);
  });

  it('refuses a link neither tower can hold, and says so in plain words', () => {
    const civ = w.getChosenCiv();
    tower(40, 44);
    tower(45, 44);
    tower(40, 50);
    tower(45, 50);
    roadRow(44, 41, 44);
    roadCol(40, 45, 49);
    roadCol(45, 45, 49);
    expect(linkSkybridge(w, civ, { x: 40, y: 44 }, { x: 40, y: 50 })).toBe(true); // (40,44) starts one
    expect(linkSkybridge(w, civ, { x: 45, y: 44 }, { x: 45, y: 50 })).toBe(true); // (45,44) starts one
    const c = canLinkSkybridge(w, civ.id, { x: 40, y: 44 }, { x: 45, y: 44 });
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.reason).toMatch(/of their own/i);
    expect(linkSkybridge(w, civ, { x: 40, y: 44 }, { x: 45, y: 44 })).toBe(false);
    expect(civ.gold).toBe(5000 - 2 * 300); // two 5-tile bridges, nothing for the refusal
  });

  it('refuses diagonal or unequal-axis endpoints', () => {
    const civ = w.getChosenCiv();
    tower(40, 44);
    tower(45, 45);
    roadRow(44, 41, 44);
    roadRow(45, 41, 44);
    const diag = canLinkSkybridge(w, civ.id, { x: 40, y: 44 }, { x: 45, y: 45 });
    expect(diag.ok).toBe(false);
    if (!diag.ok) expect(diag.reason).toMatch(/row or column|directly across/i);
    expect(linkSkybridge(w, civ, { x: 40, y: 44 }, { x: 45, y: 45 })).toBe(false);
    const same = canLinkSkybridge(w, civ.id, { x: 40, y: 44 }, { x: 40, y: 44 });
    expect(same.ok).toBe(false);
  });

  it('refuses a tower that is not a finished, owned, powered, open high-rise', () => {
    const civ = w.getChosenCiv();
    const { b } = standardPair();
    const reason = (): string => {
      const c = canLinkSkybridge(w, civ.id, A, B);
      expect(c.ok).toBe(false);
      return c.ok ? '' : c.reason;
    };
    b.structure = 'house';
    expect(reason()).toMatch(/tower/i);
    b.structure = 'office_tower';
    b.ownerCivId = 999;
    expect(reason()).toMatch(/your own/i);
    b.ownerCivId = civ.id;
    b.buildProgress = 40;
    expect(reason()).toMatch(/finish/i);
    b.buildProgress = 100;
    b.powered = false;
    expect(reason()).toMatch(/power/i);
    b.powered = true;
    b.vacantSince = w.totalTicks;
    expect(reason()).toMatch(/closed/i);
    b.vacantSince = undefined;
    expect(canLinkSkybridge(w, civ.id, A, B).ok).toBe(true);
    // mid-rise (tier 2) is not a high-rise
    b.structure = 'townhouse';
    expect(reason()).toMatch(/tower/i);
  });

  it('refuses when the city cannot pay and charges nothing', () => {
    const civ = w.getChosenCiv();
    standardPair();
    civ.gold = 200;
    const c = canLinkSkybridge(w, civ.id, A, B);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.reason).toMatch(/240/);
    expect(linkSkybridge(w, civ, A, B)).toBe(false);
    expect(civ.gold).toBe(200);
    w.infiniteMana = true;
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    expect(civ.gold).toBe(200); // free with unlimited resources
  });

  it('refuses the same pair twice and a bridge that would cross another', () => {
    const civ = w.getChosenCiv();
    standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    const dup = canLinkSkybridge(w, civ.id, B, A);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.reason).toMatch(/already/i);

    // a north-south bridge over the same street tile (43, 44)
    tower(43, 41);
    tower(43, 47);
    road(43, 42);
    road(43, 43);
    road(43, 45);
    road(43, 46);
    const cross = canLinkSkybridge(w, civ.id, { x: 43, y: 41 }, { x: 43, y: 47 });
    expect(cross.ok).toBe(false);
    if (!cross.ok) expect(cross.reason).toMatch(/cross/i);
  });

  it('links a 2x2 tower to a 1x1 tower from any tile of the big one, along the shared row', () => {
    const civ = w.getChosenCiv();
    tower(40, 44, 'apartment', { w: 2, h: 2 });
    tower(47, 45);
    roadRow(45, 42, 46);
    // click the south-east cell of the 2x2 tower
    const c = canLinkSkybridge(w, civ.id, { x: 41, y: 45 }, { x: 47, y: 45 });
    expect(c).toEqual({ ok: true, span: 5, cost: 300 });
    expect(linkSkybridge(w, civ, { x: 41, y: 45 }, { x: 47, y: 45 })).toBe(true);
    expect(w.tiles[44][40].skybridgeTo).toEqual({ x: 47, y: 45 }); // primary tile of the big tower
    const geo = resolveSkybridgeGeometry(w.tiles, { x: 40, y: 44 }, { x: 47, y: 45 });
    expect(geo.ok).toBe(true);
    if (geo.ok) {
      expect(geo.axis).toBe('EW');
      expect(geo.line).toBe(45);
      expect(geo.span).toBe(5);
    }
  });

  it('the road under a bridge keeps its type', () => {
    const civ = w.getChosenCiv();
    standardPair();
    w.tiles[44][42].roadStyle = 'tree_avenue';
    w.tiles[44][43].roadStyle = 'street';
    const before = [41, 42, 43, 44].map((x) => [w.tiles[44][x].structure, w.tiles[44][x].roadStyle, w.tiles[44][x].level]);
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    for (let i = 0; i < 5; i++) {
      w.totalTicks++;
      tickSkybridges(w);
    }
    const after = [41, 42, 43, 44].map((x) => [w.tiles[44][x].structure, w.tiles[44][x].roadStyle, w.tiles[44][x].level]);
    expect(after).toEqual(before);
  });
});

describe('skybridge lifecycle', () => {
  it('demolishing the lower-index endpoint removes the link and clears skybridgeTo', () => {
    const civ = w.getChosenCiv();
    const { a, b } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    w.destroyStructureAt(A.x, A.y);
    expect(a.skybridgeTo).toBeUndefined();
    expect(b.skybridgeTo).toBeUndefined();
    expect(skybridgeLinks(w)).toEqual([]);
  });

  it('demolishing the other endpoint removes the link from the owner tile', () => {
    const civ = w.getChosenCiv();
    const { a } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    w.destroyStructureAt(B.x, B.y);
    expect(a.skybridgeTo).toBeUndefined();
    expect(skybridgeLinks(w)).toEqual([]);
    // the surviving tower can take a new bridge later
    tower(45, 44);
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
  });

  it('demolishing any cell of a 2x2 endpoint removes the link', () => {
    const civ = w.getChosenCiv();
    tower(40, 44, 'apartment', { w: 2, h: 2 });
    tower(47, 45);
    roadRow(45, 42, 46);
    expect(linkSkybridge(w, civ, { x: 40, y: 44 }, { x: 47, y: 45 })).toBe(true);
    w.destroyStructureAt(41, 45);
    expect(w.tiles[44][40].skybridgeTo).toBeUndefined();
    expect(skybridgeLinks(w)).toEqual([]);
  });

  it('demolishing a street tile under the bridge removes it', () => {
    const civ = w.getChosenCiv();
    const { a } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    removeSkybridgesAt(w, 42, 44);
    expect(a.skybridgeTo).toBeUndefined();
  });

  it('an abandoned endpoint drops the link after 48 ticks', () => {
    const civ = w.getChosenCiv();
    const { a, b } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    expect(SKYBRIDGE_ABANDON_TICKS).toBe(48);
    const start = w.totalTicks;
    b.vacantSince = start;
    w.totalTicks = start + 47;
    tickSkybridges(w);
    expect(a.skybridgeTo).toEqual(B);
    w.totalTicks = start + 48;
    tickSkybridges(w);
    expect(a.skybridgeTo).toBeUndefined();
    expect(skybridgeLinks(w)).toEqual([]);
  });

  it('a tower cut off from its street (no road) drops the link after 48 ticks, and a recovery resets the clock', () => {
    const civ = w.getChosenCiv();
    const { a, b } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    const start = w.totalTicks;
    a.missingUtility = 'road';
    tickSkybridges(w);
    w.totalTicks = start + 30;
    tickSkybridges(w);
    a.missingUtility = 'none'; // recovered
    tickSkybridges(w);
    a.missingUtility = 'road';
    w.totalTicks = start + 60;
    tickSkybridges(w); // a fresh clock starts here
    w.totalTicks = start + 100;
    tickSkybridges(w);
    expect(a.skybridgeTo).toEqual(B);
    w.totalTicks = start + 60 + SKYBRIDGE_ABANDON_TICKS;
    tickSkybridges(w);
    expect(a.skybridgeTo).toBeUndefined();
    expect(b.skybridgeTo).toBeUndefined();
  });

  it('drops the link when the street below becomes a highway', () => {
    const civ = w.getChosenCiv();
    const { a } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    w.tiles[44][43].roadStyle = 'highway';
    w.tiles[44][43].hasOverpass = true;
    w.tiles[44][43].roadDir = 0;
    tickSkybridges(w);
    expect(a.skybridgeTo).toBeUndefined();
  });

  it('drops the link when an endpoint is rebuilt as something else or as a smaller lot', () => {
    const civ = w.getChosenCiv();
    const { a, b } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    b.structure = 'house'; // swapped in place without a demolish
    tickSkybridges(w);
    expect(a.skybridgeTo).toBeUndefined();

    b.structure = 'office_tower';
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    // the far tower is replaced by a bigger lot whose primary tile is elsewhere: the link points at a tile that is no
    // longer the tower, so it goes
    tower(44, 44, 'apartment', { w: 2, h: 2 });
    tickSkybridges(w);
    expect(a.skybridgeTo).toBeUndefined();
  });

  it('keeps a link when a tower is swapped for another tower on the same lot', () => {
    const civ = w.getChosenCiv();
    const { a, b } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    b.structure = 'apartment';
    tickSkybridges(w);
    expect(a.skybridgeTo).toEqual(B);
  });

  it('drops a link whose owner changed hands', () => {
    const civ = w.getChosenCiv();
    const { a, b } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    b.ownerCivId = 999;
    tickSkybridges(w);
    expect(a.skybridgeTo).toBeUndefined();
  });

  it('adds +4 land value to both lots once per refresh, never stacking, and stops when the link goes', () => {
    const civ = w.getChosenCiv();
    const { a, b } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    expect(SKYBRIDGE_LAND_VALUE_BONUS).toBe(4);
    a.landValue = 50;
    b.landValue = 60;
    w.totalTicks++;
    tickSkybridges(w);
    expect(a.landValue).toBe(54);
    expect(b.landValue).toBe(64);
    for (let i = 0; i < 3; i++) {
      w.totalTicks++;
      tickSkybridges(w);
    }
    expect(a.landValue).toBe(54);
    expect(b.landValue).toBe(64);
    // the city pass recomputed the raw value: the bonus is added again on top of it
    a.landValue = 51;
    w.totalTicks++;
    tickSkybridges(w);
    expect(a.landValue).toBe(55);
    // capped at 100
    b.landValue = 98;
    w.totalTicks++;
    tickSkybridges(w);
    expect(b.landValue).toBe(100);
    // no bonus once the link is gone
    w.destroyStructureAt(B.x, B.y);
    a.landValue = 50;
    w.totalTicks++;
    tickSkybridges(w);
    expect(a.landValue).toBe(50);
  });

  it('an unlinked world ticks without scanning links or throwing', () => {
    expect(() => {
      for (let i = 0; i < 40; i++) {
        w.totalTicks++;
        tickSkybridges(w);
      }
    }).not.toThrow();
    expect(skybridgeLinks(w)).toEqual([]);
  });
});

describe('skybridge saves', () => {
  it('survives serialize/deserialize and a dangling link on load is dropped without throwing', () => {
    const civ = w.getChosenCiv();
    // three isolated spots: a good pair, a pair whose far tower vanished, a link to a tile off the map
    const { a } = standardPair();
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    tower(40, 52);
    tower(45, 52);
    roadRow(52, 41, 44);
    expect(linkSkybridge(w, civ, { x: 40, y: 52 }, { x: 45, y: 52 })).toBe(true);
    w.tiles[52][45].structure = 'none'; // gone without a demolish: dangling
    tower(50, 56);
    w.tiles[56][50].skybridgeTo = { x: -3, y: 9999 };

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[44][40].skybridgeTo).toEqual(B);
    expect(loaded.tiles[52][40].skybridgeTo).toEqual({ x: 45, y: 52 });
    expect(a.skybridgeTo).toEqual(B);

    expect(() => tickSkybridges(loaded)).not.toThrow();
    expect(loaded.tiles[44][40].skybridgeTo).toEqual(B); // the good link is kept
    expect(loaded.tiles[52][40].skybridgeTo).toBeUndefined(); // dangling: dropped
    expect(loaded.tiles[56][50].skybridgeTo).toBeUndefined(); // off the map: dropped
    expect(skybridgeLinks(loaded)).toEqual([{ ax: 40, ay: 44, bx: 45, by: 44, axis: 'EW', span: 4 }]);
  });

  it('an old save without any skybridge loads with no links', () => {
    const plain = JSON.parse(new WorldState().serialize());
    const loaded = WorldState.deserialize(JSON.stringify(plain));
    expect(skybridgeLinks(loaded)).toEqual([]);
    expect(() => tickSkybridges(loaded)).not.toThrow();
  });
});

describe('skybridge pedestrian network', () => {
  it('counts a linked pair as walkable-adjacent without changing which roads are walkable', () => {
    const civ = w.getChosenCiv();
    standardPair();
    expect(isWalkableLink(w.tiles, A.x, A.y, B.x, B.y)).toBe(false);
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    expect(isWalkableLink(w.tiles, A.x, A.y, B.x, B.y)).toBe(true);
    expect(isWalkableLink(w.tiles, B.x, B.y, A.x, A.y)).toBe(true);
    expect(isWalkableLink(w.tiles, A.x, A.y, 44, 44)).toBe(false);
    w.destroyStructureAt(A.x, A.y);
    expect(isWalkableLink(w.tiles, A.x, A.y, B.x, B.y)).toBe(false);
  });

  it('shortens the walk from a tower to a stop across the street', () => {
    const civ = w.getChosenCiv();
    standardPair();
    beginPedestrianNet(w.tiles);
    // start on the street tile beside tower A, then ask how far the far tower is on foot (1 tile of reach)
    computeWalkField(w.tiles, idx(41, 44), 12);
    const without = walkFieldDistFromBuilding(idx(B.x, B.y), 1);
    expect(linkSkybridge(w, civ, A, B)).toBe(true);
    beginPedestrianNet(w.tiles);
    computeWalkField(w.tiles, idx(41, 44), 12);
    const withLink = walkFieldDistFromBuilding(idx(B.x, B.y), 1);
    expect(withLink).toBeLessThan(without);
    expect(Number.isFinite(withLink)).toBe(true);
  });
});

describe('skybridge span geometry', () => {
  function frameFor(axis: 'NS' | 'EW', cx = 10.5, cz = 20.5, y0 = 1) {
    const batches = makeBatches();
    const b = { s: batches.solid, e: batches.emissive, g: batches.glass, m: batches.metal, beam: batches.beam };
    return { f: new Frame(b, cx, cz, y0, 0), all: [batches.solid, batches.emissive, batches.glass, batches.metal] as GeoBatch[], axis, cx, cz, y0 };
  }

  for (const axis of ['EW', 'NS'] as const) {
    for (let span = 2; span <= 6; span++) {
      it(`span ${span} ${axis}: finite, inside its corridor, non-degenerate and free of coplanar overlaps`, () => {
        const { f, all, cx, cz, y0 } = frameFor(axis);
        buildSkybridgeSpan(f, span, axis, 0.7);
        const alongHalf = span / 2 + SKYBRIDGE_END_OVERLAP + 1e-4;
        const acrossHalf = SKYBRIDGE_HALF_WIDTH + 1e-4;
        let tris = 0;
        for (const batch of all) {
          tris += batch.pos.length / 9;
          for (let i = 0; i < batch.pos.length; i += 3) {
            const x = batch.pos[i], y = batch.pos[i + 1], z = batch.pos[i + 2];
            expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
            const along = axis === 'EW' ? x - cx : z - cz;
            const across = axis === 'EW' ? z - cz : x - cx;
            expect(Math.abs(along)).toBeLessThanOrEqual(alongHalf);
            expect(Math.abs(across)).toBeLessThanOrEqual(acrossHalf);
            expect(y - y0).toBeGreaterThanOrEqual(-1e-6); // the end piers stand on the lot
            expect(y - y0).toBeLessThan(0.9); // the deck is about five floors up, the roof at about 0.78
          }
          expect(countDegenerate(batch)).toBe(0);
        }
        expect(tris).toBeGreaterThan(40);
        expect(tris).toBeLessThan(12000);
        expect(findCoplanarOverlaps(all)).toEqual([]);
      });
    }
  }

  it('is completely dark when unlit and glows only inside the window band when lit', () => {
    for (const axis of ['EW', 'NS'] as const) {
      for (const span of [2, 4, 6]) {
        const dark = frameFor(axis);
        buildSkybridgeSpan(dark.f, span, axis, 0);
        for (const batch of dark.all) for (const e of batch.emis) expect(e).toBe(0);

        const lit = frameFor(axis);
        buildSkybridgeSpan(lit.f, span, axis, 0.7);
        let max = 0;
        let glowing = 0;
        for (const batch of lit.all) {
          for (const e of batch.emis) {
            if (e > max) max = e;
            if (e > 0) glowing++;
          }
        }
        expect(glowing).toBeGreaterThan(0);
        expect(max).toBeGreaterThanOrEqual(0.23);
        expect(max).toBeLessThan(0.9); // never a neon band
        for (const batch of lit.all) for (const e of batch.emis) if (e > 0) expect(e).toBeGreaterThanOrEqual(0.23);
      }
    }
  });

  it('is deterministic and a longer span costs more triangles', () => {
    const tri = (span: number): number => {
      const { f, all } = frameFor('EW');
      buildSkybridgeSpan(f, span, 'EW', 0.7);
      return all.reduce((n, b) => n + b.pos.length / 9, 0);
    };
    expect(tri(4)).toBe(tri(4));
    expect(tri(6)).toBeGreaterThan(tri(2));
  });
});

describe('skybridge in the chunk', () => {
  let mesh: TerrainMeshCache;
  const TA = { x: 20, y: 24 };
  const TB = { x: 25, y: 24 };

  beforeAll(() => {
    mesh = new TerrainMeshCache();
  });

  function triSet(b: GeoBatch[]): { keys: Set<string>; tris: number } {
    const keys = new Set<string>();
    let tris = 0;
    for (const batch of b) {
      for (let i = 0; i < batch.pos.length; i += 9) {
        tris++;
        keys.add(Array.from(batch.pos.subarray(i, i + 9), (v) => v.toFixed(4)).join(','));
      }
    }
    return { keys, tris };
  }

  it('draws the span from the owner tower only, between the two towers, and the owner chunk signature changes', () => {
    const civ = w.getChosenCiv();
    tower(TA.x, TA.y);
    tower(TB.x, TB.y);
    roadRow(TA.y, TA.x + 1, TB.x - 1);
    const chunkX = Math.floor(TA.x / CHUNK);
    const chunkY = Math.floor(TA.y / CHUNK);
    const sigBefore = computeChunkSignature(w.tiles, chunkX, chunkY);
    const sigTileBefore = tileSig(w.tiles[TA.y][TA.x]);
    const base = build(w, mesh);
    const baseSet = triSet([base.solid, base.emissive, base.glass, base.metal]);

    expect(linkSkybridge(w, civ, TA, TB)).toBe(true);
    expect(tileSig(w.tiles[TA.y][TA.x])).not.toBe(sigTileBefore);
    expect(computeChunkSignature(w.tiles, chunkX, chunkY)).not.toBe(sigBefore);

    const linked = build(w, mesh);
    const all = [linked.solid, linked.emissive, linked.glass, linked.metal];
    const linkedSet = triSet(all);
    expect(linkedSet.tris).toBeGreaterThan(baseSet.tris);

    // every new triangle sits in the corridor between the lot edges (plus the overlap into each tower)
    const lotEdgeA = TA.x + 1;
    const lotEdgeB = TB.x;
    let added = 0;
    const addedEmis: number[] = [];
    for (const batch of all) {
      for (let i = 0; i < batch.pos.length; i += 9) {
        const key = Array.from(batch.pos.subarray(i, i + 9), (v) => v.toFixed(4)).join(',');
        if (baseSet.keys.has(key)) continue;
        added++;
        for (let k = 0; k < 3; k++) {
          const e = batch.emis[i / 3 + k];
          if (e > 0) addedEmis.push(e);
        }
        for (let k = 0; k < 9; k += 3) {
          expect(batch.pos[i + k]).toBeGreaterThanOrEqual(lotEdgeA - SKYBRIDGE_END_OVERLAP - 1e-3);
          expect(batch.pos[i + k]).toBeLessThanOrEqual(lotEdgeB + SKYBRIDGE_END_OVERLAP + 1e-3);
          expect(Math.abs(batch.pos[i + k + 2] - (TA.y + 0.5))).toBeLessThanOrEqual(SKYBRIDGE_HALF_WIDTH + 1e-3);
        }
      }
    }
    expect(added).toBeGreaterThan(40);
    // the span glows at night like its owner tower does: some warm window light, never a neon value
    expect(addedEmis.length).toBeGreaterThan(0);
    expect(Math.max(...addedEmis)).toBeLessThan(0.9);
    expect(Math.min(...addedEmis)).toBeGreaterThanOrEqual(0.23);

    // the other tower's tile holds no link of its own; losing that tower takes the owner's link with it
    w.destroyStructureAt(TB.x, TB.y);
    expect(w.tiles[TA.y][TA.x].skybridgeTo).toBeUndefined();
  });

  it('a span over an unpowered owner tower is dark', () => {
    const civ = w.getChosenCiv();
    const a = tower(TA.x, TA.y);
    tower(TB.x, TB.y);
    roadRow(TA.y, TA.x + 1, TB.x - 1);
    expect(linkSkybridge(w, civ, TA, TB)).toBe(true);
    a.powered = false;
    const dark = build(w, mesh);
    const darkTris = triSet([dark.solid, dark.emissive, dark.glass, dark.metal]).tris;
    a.skybridgeTo = undefined; // same world, no span
    const base = build(w, mesh);
    const baseTris = triSet([base.solid, base.emissive, base.glass, base.metal]).tris;
    // an unpowered owner still gets its span drawn, but the span adds no light
    expect(darkTris).toBeGreaterThan(baseTris);
    expect(maxEmis(dark)).toBeLessThanOrEqual(maxEmis(base));
  });

  it('linking and unlinking invalidate BOTH endpoint chunks (even across a chunk border)', () => {
    const civ = w.getChosenCiv();
    // towers at x = 29 and x = 34 straddle the border between chunk 1 (16..31) and chunk 2 (32..47)
    const a = tower(29, 26);
    const b = tower(34, 26);
    roadRow(26, 30, 33);
    w.trimRenderDirtyTiles();
    const seqBefore = w.dirtyTileCoords.length;
    expect(seqBefore).toBe(0);
    expect(linkSkybridge(w, civ, { x: 29, y: 26 }, { x: 34, y: 26 })).toBe(true);
    const dirty = new Set(w.dirtyTileCoords);
    expect(dirty.has(idx(29, 26))).toBe(true);
    expect(dirty.has(idx(34, 26))).toBe(true);
    const ownerChunkSig = (): number => computeChunkSignature(w.tiles, 1, 1);
    expect(a.skybridgeTo).toEqual({ x: 34, y: 26 });
    expect(b.skybridgeTo).toBeUndefined();

    // unlink from the far side: the owner's chunk must be marked and its signature must change back
    const withLink = ownerChunkSig();
    w.trimRenderDirtyTiles();
    removeSkybridgesAt(w, 34, 26);
    const dirty2 = new Set(w.dirtyTileCoords);
    expect(dirty2.has(idx(29, 26))).toBe(true);
    expect(dirty2.has(idx(34, 26))).toBe(true);
    expect(ownerChunkSig()).not.toBe(withLink);
  });
});
