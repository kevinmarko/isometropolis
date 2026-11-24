import {
  BridgeKind,
  CardinalDir8,
  MAP_SIZE,
  RoadStyle,
  StructureType,
  Tile,
  ZoneCategory,
} from '../types.ts';
import { recalculateTerritories } from './civAi.ts';
import { evaluateCitySystems } from './citySystems.ts';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from './constants.ts';
import { WorldState } from './engine.ts';

export const SHOWCASE_OFFSET = Math.floor((MAP_SIZE - 128) / 2);

const pt = (x: number, y: number): { x: number; y: number } => ({
  x: x + SHOWCASE_OFFSET,
  y: y + SHOWCASE_OFFSET,
});

function setLot(
  world: WorldState,
  civId: number,
  ox: number,
  oy: number,
  w: number,
  h: number,
  structure: StructureType,
  level: 1 | 2 | 3 = 2,
  districtId: number | null = null
): void {
  const def = STRUCTURE_DEFS[structure];
  const zone: ZoneCategory = getStructureZoneCategory(structure);
  const density = getStructureDensityTier(structure);
  const isSingle = w === 1 && h === 1;
  const wx = ox + SHOWCASE_OFFSET;
  const wy = oy + SHOWCASE_OFFSET;

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const tx = wx + dx;
      const ty = wy + dy;
      const t = world.tiles[ty]?.[tx];
      if (!t) continue;
      if (t.elevation === 0) t.elevation = 1;
      if (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'forest' || t.terrain === 'sand') {
        t.terrain = 'grass';
      }
      t.ownerCivId = civId;
      t.structure = structure;
      t.structureEra = 4;
      t.level = level;
      t.zone = zone;
      t.zoneDensity = density;
      t.maxHp = Math.round(def.maxHp * (1 + 3 * 0.35));
      t.hp = t.maxHp;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.missingUtility = 'none';
      t.waterPipe = true;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.districtId = districtId;
      t.roadStyle = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      if (isSingle) {
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      } else {
        t.multiTileOrigin = { x: wx, y: wy };
        t.multiTileSize = { w, h };
      }
      if (structure === 'metro_station' || structure === 'grand_central') {
        t.subwayTunnel = true;
        t.hasSubwayStation = true;
      }
      world.markTileDirty(tx, ty);
    }
  }
}

function setRoad(
  world: WorldState,
  civId: number,
  tx: number,
  ty: number,
  style: RoadStyle,
  roadDir?: CardinalDir8,
  districtId: number | null = null
): void {
  const wx = tx + SHOWCASE_OFFSET;
  const wy = ty + SHOWCASE_OFFSET;
  const t = world.tiles[wy]?.[wx];
  if (!t) return;
  if (t.elevation === 0) t.elevation = 1;
  if (t.terrain === 'forest' || t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'sand') {
    t.terrain = 'grass';
  }
  t.ownerCivId = civId;
  t.structure = 'road';
  t.structureEra = 4;
  t.level = 2;
  t.zone = 'none';
  t.buildProgress = 100;
  t.roadStyle = style;
  t.roadDir = roadDir;
  t.roadCondition = 100;
  t.powered = true;
  t.watered = true;
  t.waterPipe = true;
  t.missingUtility = 'none';
  t.districtId = districtId;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  world.markTileDirty(wx, wy);
}

/** Lays an E-W bridge deck across already-sculpted water (terrain shallows/deep are preserved). */
function setBridgeSpan(
  world: WorldState,
  civId: number,
  x0: number,
  x1: number,
  ty: number,
  kind: BridgeKind,
  style: RoadStyle,
  groupId: number,
  roadDir: CardinalDir8 = 2
): void {
  const wy = ty + SHOWCASE_OFFSET;
  for (let tx = x0; tx <= x1; tx++) {
    const wx = tx + SHOWCASE_OFFSET;
    const t = world.tiles[wy]?.[wx];
    if (!t) continue;
    t.elevation = 0;
    if (t.terrain !== 'water' && t.terrain !== 'deep_water') t.terrain = 'water';
    t.ownerCivId = civId;
    t.structure = 'bridge';
    t.structureEra = 4;
    t.level = 2;
    t.bridgeKind = kind;
    t.bridgeGroupId = groupId;
    t.roadStyle = style;
    t.roadDir = roadDir;
    t.roadCondition = 100;
    t.buildProgress = 100;
    t.waterPipe = true;
    t.multiTileOrigin = null;
    t.multiTileSize = null;
    world.markTileDirty(wx, wy);
  }
}

// Showcase bounding box (structures cleared + terrain sculpted inside it)
const BX0 = 40;
const BX1 = 86;
const BY0 = 42;
const BY1 = 76;

/**
 * Land mask for the bay diorama. In the default camera (rotation 0) screen-up is low x+y and
 * screen-right is +x/-y, so: x≤48 = top-left hills, y≤46 = top cliffs, y≥68 = bay along the
 * bottom-left, x 73..83 = harbor basin + strait on the right, x≥84 = far shore at bottom-right.
 */
function isBayLand(x: number, y: number): boolean {
  if (y <= 46) return true; // northern limestone cliffs
  if (x <= 48) return y <= 68; // western terraced hills + cove
  if (x >= 84) return true; // far shore across the strait
  if (x <= 66) return y <= 67; // downtown (seawall at y=67)
  if (x <= 72) return y <= 68; // harbor quarter + bridgehead beach
  return false; // harbor basin & strait
}

function tileHash(x: number, y: number): number {
  return (x * 73 + y * 151 + ((x * y) % 11)) % 10;
}

/**
 * Builds a handcrafted SimCity 3000-style sunlit coastal metropolis ("New Simtropolis Bay"):
 * - Top-left: stepped green terraces (elev 2→3→4) with limestone cliff faces, conifers and a
 *   winding dirt switchback road climbing to a hilltop hamlet
 * - Twin-bore highway tunnel through the northern cliffs feeding a 4x4 cloverleaf, then a
 *   2-tile-wide elevated highway sweeping down the east side of downtown and out across a long
 *   suspension bridge over the strait to the far shore (bottom-right)
 * - Dense brick/limestone downtown with towers, domed City Hall by the waterfront promenade,
 *   Grand Central fed by an el-rail masonry viaduct, metro/tram/bus/ferry lines
 * - Container harbor (cargo seaport, quays, docks, ferry terminal) plus a steel truss bridge
 * - Turquoise shallows, deep-water bay wrapping south & west, sand coves and seawall quays
 */
export function createShowcaseMetropolis(): WorldState {
  const world = new WorldState('living_pantheon', 3000);
  world.infiniteMana = true;
  world.worldName = 'New Simtropolis Bay';
  world.season = 'Summer';
  world.dayTime = 0.38;
  world.autoCycleDay = true;
  world.year = 42;
  world.month = 4;
  world.faith = 480;
  world.maxFaith = 500;

  const chosen = world.getChosenCiv();
  chosen.name = 'Simtropolis';
  chosen.era = 4;
  chosen.gold = 5400;
  chosen.wood = 950;
  chosen.stone = 950;
  chosen.food = 1400;
  chosen.knowledge = 360;
  chosen.capital = pt(52, 62);
  chosen.cities = [pt(52, 62)];

  // Clear chosen civ's starter village outside the showcase bay and any structures inside the bay
  const W_BX0 = BX0 + SHOWCASE_OFFSET;
  const W_BX1 = BX1 + SHOWCASE_OFFSET;
  const W_BY0 = BY0 + SHOWCASE_OFFSET;
  const W_BY1 = BY1 + SHOWCASE_OFFSET;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const inBay = x >= W_BX0 && x <= W_BX1 && y >= W_BY0 && y <= W_BY1;
      const t = world.tiles[y][x];
      if (inBay || t.ownerCivId === chosen.id) {
        if (t.structure !== 'none') world.destroyStructureAt(x, y, false);
        if (t.ownerCivId === chosen.id) t.ownerCivId = null;
      }
    }
  }
  world.units = world.units.filter(
    (u) => u.civId !== chosen.id && (u.x < W_BX0 || u.x > W_BX1 || u.y < W_BY0 || u.y > W_BY1)
  );

  // 1. Sculpt the Coastal Diorama Terrain (in local bay coords shifted by SHOWCASE_OFFSET)
  for (let y = BY0; y <= BY1; y++) {
    for (let x = BX0; x <= BX1; x++) {
      const t: Tile = world.tiles[y + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET];
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.waterPipe = false;
      t.hasRailCrossing = false;
      t.hasWaterfall = false;
      t.pollution = 0;
      t.roadDir = undefined;
      t.roadStyle = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.districtId = null;

      if (!isBayLand(x, y)) {
        // Water: turquoise shallows within 2 tiles of any shore, deep navy beyond
        let nearShore = false;
        for (let dy = -2; dy <= 2 && !nearShore; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < BX0 || nx > BX1 || ny < BY0 || ny > BY1) continue;
            if (isBayLand(nx, ny)) {
              nearShore = true;
              break;
            }
          }
        }
        t.elevation = 0;
        t.terrain = nearShore ? 'water' : 'deep_water';
        t.ownerCivId = null;
        continue;
      }

      t.ownerCivId = chosen.id;
      t.fertility = 82;
      const h = tileHash(x, y);
      let elev: 1 | 2 | 3 | 4 = 1;
      let sand = false;

      if (y <= 46) {
        // Northern limestone escarpment: e4 crest, e3 shelf, 2-step cliff down to the e1 city
        if (x <= 48) elev = 4;
        else if (x >= 73) {
          if (y <= 43) elev = 4;
          else if (y <= 45) elev = 3;
          else sand = true; // beach cove beneath the harbor cliffs
        } else elev = y <= 43 ? 4 : 3;
      } else if (x <= 48) {
        // Western terraced hills
        if (y >= 66 && x >= 45) sand = true; // sheltered sandy cove
        else if (y >= 65) elev = x <= 44 ? 3 : 2; // sea cliffs dropping into the bay
        else if (y <= 54) elev = x >= 47 ? 3 : 4; // high bluff: 3→1 limestone cliff face onto downtown
        else elev = x >= 47 ? 2 : x >= 44 ? 3 : 4; // stepped terraces 2→3→4
      } else {
        // Flat coastal plain
        if (x >= 67 && x <= 72 && y >= 65) sand = true; // bridgehead beach
        else if (x === 84 && y >= 66) sand = true; // far shore beach
      }

      if (sand) {
        t.elevation = 1;
        t.terrain = 'sand';
      } else if (elev >= 3) {
        t.elevation = elev;
        t.terrain = h < 4 ? 'forest' : 'hill';
      } else if (elev === 2) {
        t.elevation = 2;
        t.terrain = h < 3 ? 'forest' : 'grass';
      } else {
        t.elevation = 1;
        t.terrain = x >= 85 && (y >= 73 || h < 2) ? 'forest' : 'grass';
      }
    }
  }

  // Districts: brick Art Deco downtown + Mediterranean harbor/far-shore quarter
  const downtown = world.createDistrict(chosen.id, 'Midtown Deco Core');
  downtown.archTheme = 'brick_art_deco';
  downtown.specialization = 'general';
  const harborDist = world.createDistrict(chosen.id, 'Bayshore District');
  harborDist.archTheme = 'classical_mediterranean';
  const D = downtown.id;
  const H = harborDist.id;

  for (let y = 47; y <= BY1; y++) {
    for (let x = 49; x <= BX1; x++) {
      if (!isBayLand(x, y)) continue;
      const t = world.tiles[y + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET];
      t.districtId = x <= 64 ? D : H;
      t.waterPipe = true;
    }
  }

  const hRoad = (y: number, x0: number, x1: number, style: RoadStyle, dir: CardinalDir8) => {
    for (let x = x0; x <= x1; x++) setRoad(world, chosen.id, x, y, style, dir, x <= 64 ? D : H);
  };
  const vRoad = (x: number, y0: number, y1: number, style: RoadStyle, dir: CardinalDir8) => {
    for (let y = y0; y <= y1; y++) setRoad(world, chosen.id, x, y, style, dir, x <= 64 ? D : H);
  };

  // 2. Varied Downtown Street Grid
  // Avenues (N-S): x=50 street, x=54 one-way, x=59 4-lane avenue, x=62 street, x=64 green bikeway
  vRoad(50, 48, 66, 'street', 4);
  vRoad(54, 48, 66, 'one_way', 4);
  vRoad(59, 48, 66, 'avenue_4lane', 4);
  vRoad(62, 48, 66, 'street', 4);
  vRoad(64, 51, 66, 'bike_green', 4);
  vRoad(68, 47, 61, 'street', 4); // harbor quarter spine
  // Streets (E-W): y=48 cobbled old town, y=52 crosstown (under highway, over truss bridge),
  // y=56 grand avenue to the port, y=60 bus/tram boulevard, y=64 one-way, y=66 tree-lined promenade
  hRoad(48, 49, 63, 'cobble', 2);
  hRoad(52, 49, 72, 'street', 2);
  hRoad(56, 49, 72, 'avenue_4lane', 2);
  hRoad(60, 49, 64, 'bus_tram', 2);
  hRoad(64, 49, 64, 'one_way', 6);
  hRoad(66, 49, 66, 'tree_avenue', 2);
  hRoad(50, 69, 72, 'street', 2); // container port lane

  // Fountain roundabout at the Grand Avenue × Central Avenue crossroads
  setLot(world, chosen.id, 59, 56, 1, 1, 'roundabout', 2, D);

  // Winding dirt switchback climbing the western terraces to a hilltop hamlet
  const switchback: Array<[number, number]> = [
    [49, 62], [48, 62], [47, 62], [47, 61], [47, 60], [47, 59], [46, 59], [45, 59],
    [45, 58], [45, 57], [45, 56], [45, 55], [45, 54], [45, 53], [44, 53], [43, 53],
    [43, 52], [43, 51], [43, 50], [43, 49], [43, 48], [43, 47], [43, 46], [43, 45],
    [43, 44], [43, 43],
  ];
  for (let i = 0; i < switchback.length; i++) {
    const [sx, sy] = switchback[i];
    const nxt = switchback[i + 1];
    const dir: CardinalDir8 = nxt ? (nxt[0] !== sx ? 6 : 0) : 2;
    setRoad(world, chosen.id, sx, sy, 'dirt', dir, null);
  }
  for (let x = 44; x <= 62; x++) setRoad(world, chosen.id, x, 43, 'dirt', 2, null); // ridge road

  // Far shore: bayside street + bridgehead connectors
  vRoad(85, 47, 61, 'street', 4);
  vRoad(85, 64, 74, 'street', 4);
  setRoad(world, chosen.id, 84, 52, 'street', 2, H);

  // 3. Twin-Bore Highway Tunnel through the northern cliffs (x = 65..66, y = 42..46)
  for (let y = 42; y <= 46; y++) {
    for (const x of [65, 66]) {
      const wx = x + SHOWCASE_OFFSET;
      const wy = y + SHOWCASE_OFFSET;
      const tt = world.tiles[wy][wx];
      const isPortalTile = y === 42 || y === 46;
      const dir: CardinalDir8 = x === 65 ? 4 : 0;
      tt.ownerCivId = chosen.id;
      tt.elevation = y === 46 ? 2 : 4;
      tt.terrain = isPortalTile ? 'grass' : 'forest';
      tt.structure = 'road';
      tt.roadStyle = 'highway';
      tt.roadDir = dir;
      tt.isTunnel = true;
      tt.tunnelTube = {
        kind: 'road',
        groupId: 901,
        axis: 'NS',
        roadStyle: 'highway',
        roadDir: dir,
        ownerCivId: chosen.id,
        isPortal: isPortalTile,
        portalDir: y === 42 ? 0 : y === 46 ? 4 : undefined,
      };
      tt.buildProgress = 100;
      tt.waterPipe = true;
    }
  }

  // 4. 4x4 Cloverleaf Interchange at the tunnel mouth (64..67, 47..50)
  const cloverOrigin = pt(64, 47);
  const cloverId = cloverOrigin.y * MAP_SIZE + cloverOrigin.x;
  for (let dy = 0; dy < 4; dy++) {
    for (let dx = 0; dx < 4; dx++) {
      const cx = cloverOrigin.x + dx;
      const cy = cloverOrigin.y + dy;
      const ct = world.tiles[cy][cx];
      ct.ownerCivId = chosen.id;
      ct.terrain = 'grass';
      ct.elevation = 1;
      ct.structure = 'highway_interchange';
      ct.structureEra = 4;
      ct.level = 2;
      ct.buildProgress = 100;
      ct.multiTileOrigin = { x: cloverOrigin.x, y: cloverOrigin.y };
      ct.multiTileSize = { w: 4, h: 4 };
      ct.elevatedDeck = { kind: 'highway', interchangeId: cloverId, roadDir: 4 };
      ct.districtId = H;
      ct.waterPipe = true;
    }
  }

  // 5. Bridges: long Suspension highway bridge over the strait + Steel Truss crosstown bridge
  setBridgeSpan(world, chosen.id, 73, 83, 62, 'suspension', 'highway', 810, 6);
  setBridgeSpan(world, chosen.id, 73, 83, 63, 'suspension', 'highway', 810, 2);
  setBridgeSpan(world, chosen.id, 73, 83, 52, 'steel_truss', 'street', 811, 2);
  // Far-shore highway landing
  for (let x = 84; x <= 86; x++) {
    setRoad(world, chosen.id, x, 62, 'highway', 6, H);
    setRoad(world, chosen.id, x, 63, 'highway', 2, H);
  }

  // 6. Grand Central + Civic Core + Brick/Limestone Skyline
  type LotSpec = readonly [number, number, StructureType, 1 | 2 | 3];
  const placeLots = (specs: readonly LotSpec[], districtId: number | null) => {
    for (const [lx, ly, st, lvl] of specs) setLot(world, chosen.id, lx, ly, 1, 1, st, lvl, districtId);
  };

  // Multi-tile landmarks
  setLot(world, chosen.id, 57, 61, 2, 2, 'grand_central', 3, D);
  setLot(world, chosen.id, 71, 47, 2, 2, 'cargo_seaport', 3, H);
  setLot(world, chosen.id, 69, 49, 2, 1, 'freight_depot', 2, H);
  setLot(world, chosen.id, 51, 50, 2, 2, 'apartment', 3, D);
  setLot(world, chosen.id, 52, 54, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 51, 58, 2, 2, 'apartment', 3, D);
  setLot(world, chosen.id, 55, 50, 2, 2, 'apartment', 3, D);
  setLot(world, chosen.id, 55, 57, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 60, 50, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 60, 57, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 60, 61, 2, 2, 'office_tower', 3, D);

  placeLots(
    [
      // Cliff-foot row (y=47) + train station at the head of the el-rail viaduct
      [49, 47, 'villa', 2], [50, 47, 'townhouse', 2], [51, 47, 'townhouse', 2], [52, 47, 'villa', 2],
      [53, 47, 'park', 2], [54, 47, 'townhouse', 2], [55, 47, 'apartment', 2], [56, 47, 'townhouse', 2],
      [57, 47, 'train_station', 3], [58, 47, 'apartment', 2], [59, 47, 'park', 2], [60, 47, 'townhouse', 2],
      [61, 47, 'villa', 2], [62, 47, 'apartment', 2], [63, 47, 'park', 2],
      // West edge strip (x=49) against the bluffs
      [49, 49, 'villa', 2], [49, 50, 'townhouse', 2], [49, 51, 'park', 2], [49, 53, 'townhouse', 2],
      [49, 54, 'substation', 2], [49, 55, 'aqueduct', 2], [49, 57, 'power_plant', 3], [49, 58, 'warehouse', 2],
      [49, 59, 'factory', 2], [49, 61, 'townhouse', 2], [49, 63, 'park', 2], [49, 65, 'villa', 2],
      // Block x51..53
      [51, 49, 'townhouse', 3], [52, 49, 'townhouse', 3], [53, 49, 'apartment', 3], [53, 50, 'park', 2],
      [53, 51, 'townhouse', 3],
      [51, 53, 'apartment', 3], [52, 53, 'apartment', 3], [53, 53, 'office_tower', 2], [51, 54, 'metro_station', 2],
      [51, 55, 'townhouse', 3],
      [51, 57, 'bank', 3], [52, 57, 'apartment', 3], [53, 57, 'apartment', 3], [53, 58, 'emporium', 3],
      [53, 59, 'townhouse', 3],
      // Domed City Hall on its plaza by the waterfront promenade
      [51, 61, 'park', 2], [52, 61, 'park', 2], [53, 61, 'park', 2], [51, 62, 'park', 2],
      [52, 62, 'town_hall', 3], [53, 62, 'park', 2], [51, 63, 'police_station', 2], [52, 63, 'park', 2],
      [53, 63, 'mayors_manor', 3],
      // Block x55..58 (x=57 kept open beneath the masonry viaduct)
      [55, 49, 'apartment', 3], [56, 49, 'townhouse', 3], [58, 49, 'apartment', 3], [58, 50, 'school', 2],
      [58, 51, 'park', 2],
      [55, 53, 'apartment', 3], [56, 53, 'townhouse', 3], [58, 53, 'office_tower', 3], [55, 54, 'metro_station', 2],
      [56, 54, 'emporium', 3], [58, 54, 'apartment', 3], [55, 55, 'bank', 3], [56, 55, 'apartment', 3],
      [58, 55, 'park', 2],
      [58, 57, 'office_tower', 3], [58, 58, 'bank', 3], [55, 59, 'apartment', 3], [56, 59, 'apartment', 3],
      [58, 59, 'emporium', 3],
      [55, 61, 'hospital', 3], [56, 61, 'apartment', 3], [55, 62, 'apartment', 3], [56, 62, 'office_tower', 3],
      [55, 63, 'townhouse', 3], [56, 63, 'park', 2], [57, 63, 'park', 2], [58, 63, 'park', 2],
      // Block x60..61
      [60, 49, 'apartment', 3], [61, 49, 'metro_station', 2],
      [60, 53, 'apartment', 3], [61, 53, 'apartment', 3], [60, 54, 'office_tower', 3], [61, 54, 'metro_station', 2],
      [60, 55, 'stock_exchange', 3], [61, 55, 'emporium', 3],
      [60, 59, 'bank', 3], [61, 59, 'office_tower', 3],
      [60, 63, 'apartment', 3], [61, 63, 'emporium', 3],
      // Column x=63
      [63, 49, 'apartment', 3], [63, 50, 'highway_ramp', 2], [63, 51, 'townhouse', 3],
      [63, 53, 'apartment', 3], [63, 54, 'metro_station', 2], [63, 55, 'office_tower', 3],
      [63, 57, 'police_station', 2], [63, 58, 'office_tower', 3], [63, 59, 'apartment', 3],
      [63, 61, 'fire_station', 2], [63, 62, 'apartment', 3], [63, 63, 'office_tower', 3],
      // Row y=65 between the one-way and the promenade
      [51, 65, 'park', 2], [52, 65, 'townhouse', 3], [53, 65, 'apartment', 3], [55, 65, 'apartment', 3],
      [56, 65, 'townhouse', 3], [57, 65, 'park', 2], [58, 65, 'apartment', 3], [60, 65, 'apartment', 3],
      [61, 65, 'metro_station', 2], [63, 65, 'park', 2],
    ],
    D
  );

  // Seawall quays + downtown ferry pier along the bay (y=67)
  for (let x = 49; x <= 66; x++) {
    if (x === 55) setLot(world, chosen.id, x, 67, 1, 1, 'ferry_terminal', 2, D);
    else if (x === 60) setLot(world, chosen.id, x, 67, 1, 1, 'dock', 2, D);
    else setLot(world, chosen.id, x, 67, 1, 1, 'quay', 2, x <= 64 ? D : H);
  }

  // Highway corridor greens + harbor quarter (x=65..72)
  placeLots(
    [
      [67, 51, 'highway_ramp', 2], [67, 53, 'park', 2], [67, 54, 'parking_garage', 2], [67, 55, 'park', 2],
      [67, 57, 'apartment', 3], [67, 58, 'park', 2], [67, 59, 'substation', 2], [67, 60, 'park', 2],
      [67, 61, 'townhouse', 2],
      [65, 64, 'park', 2], [66, 64, 'park', 2], [65, 65, 'park', 2], [66, 65, 'aqueduct', 2],
      // Container port
      [69, 47, 'warehouse', 2], [70, 47, 'warehouse', 2], [69, 48, 'warehouse', 2], [70, 48, 'factory', 2],
      [71, 49, 'parking_garage', 2], [72, 49, 'quay', 2],
      [69, 51, 'transit_depot', 2], [70, 51, 'warehouse', 2], [71, 51, 'warehouse', 2], [72, 51, 'dock', 2],
      [69, 53, 'office_tower', 3], [70, 53, 'bank', 3], [71, 53, 'emporium', 3], [72, 53, 'ferry_terminal', 2],
      [69, 54, 'apartment', 3], [70, 54, 'apartment', 3], [71, 54, 'townhouse', 3], [72, 54, 'quay', 2],
      [69, 55, 'park', 2], [70, 55, 'apartment', 3], [71, 55, 'office_tower', 3], [72, 55, 'quay', 2],
      [69, 57, 'apartment', 3], [70, 57, 'townhouse', 3], [71, 57, 'villa', 2], [72, 57, 'quay', 2],
      [69, 58, 'park', 2], [70, 58, 'emporium', 3], [71, 58, 'apartment', 3], [72, 58, 'quay', 2],
      [69, 59, 'townhouse', 3], [70, 59, 'apartment', 3], [71, 59, 'park', 2], [72, 59, 'quay', 2],
      [69, 60, 'townhouse', 2], [70, 60, 'park', 2], [71, 60, 'townhouse', 2], [72, 60, 'quay', 2],
      [69, 61, 'villa', 2], [70, 61, 'apartment', 2], [71, 61, 'park', 2], [72, 61, 'quay', 2],
      // Far shore village (x=84..86); x=86 y=52..61 left open as a development tract
      [86, 48, 'villa', 2], [86, 50, 'park', 2], [84, 48, 'quay', 2], [84, 54, 'park', 2],
      [84, 57, 'ferry_terminal', 2], [84, 59, 'quay', 2], [84, 60, 'dock', 2],
      [86, 65, 'villa', 2], [86, 66, 'townhouse', 2], [86, 67, 'apartment', 2], [86, 68, 'park', 2],
      [86, 69, 'townhouse', 2], [86, 70, 'villa', 2], [86, 71, 'apartment', 2],
    ],
    H
  );

  // Hilltop hamlet along the ridge road
  placeLots(
    [
      [50, 42, 'villa', 2], [55, 42, 'villa', 2], [58, 42, 'park', 2], [61, 42, 'villa', 2],
      [62, 42, 'townhouse', 2], [44, 50, 'villa', 2], [44, 47, 'park', 2],
    ],
    null
  );

  // 7. Elevated Highway decks (2 lanes): N-S down the east side of downtown, then E-W to the bridge
  for (let y = 51; y <= 61; y++) {
    for (const x of [65, 66]) {
      const ht = world.tiles[y + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET];
      ht.ownerCivId = chosen.id;
      if (ht.terrain === 'forest') ht.terrain = 'grass';
      ht.elevatedDeck = {
        kind: 'highway',
        roadDir: x === 65 ? 4 : 0,
        partnerOffset: { x: x === 65 ? 1 : -1, y: 0 },
      };
      ht.waterPipe = true;
    }
  }
  for (let x = 65; x <= 72; x++) {
    for (const y of [62, 63]) {
      const ht = world.tiles[y + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET];
      ht.ownerCivId = chosen.id;
      if (ht.terrain === 'forest' || ht.terrain === 'sand') ht.terrain = 'grass';
      ht.elevatedDeck = {
        kind: 'highway',
        roadDir: y === 62 ? 6 : 2,
        partnerOffset: { x: 0, y: y === 62 ? 1 : -1 },
      };
      ht.waterPipe = true;
    }
  }
  // Ramps descending from the cloverleaf onto surface streets
  world.tiles[50 + SHOWCASE_OFFSET][63 + SHOWCASE_OFFSET].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 2 };
  world.tiles[51 + SHOWCASE_OFFSET][67 + SHOWCASE_OFFSET].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 0 };

  // 8. Elevated masonry el-rail viaduct: train station (57,47) → Grand Central (57,61)
  for (let y = 48; y <= 60; y++) {
    const rt = world.tiles[y + SHOWCASE_OFFSET][57 + SHOWCASE_OFFSET];
    rt.ownerCivId = chosen.id;
    rt.elevatedDeck = { kind: 'el_rail', roadDir: 4 };
    rt.waterPipe = true;
  }

  // 9. Subsurface subway network
  for (let x = 51; x <= 63; x++) world.tiles[54 + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET].subwayTunnel = true;
  for (let y = 49; y <= 65; y++) world.tiles[y + SHOWCASE_OFFSET][61 + SHOWCASE_OFFSET].subwayTunnel = true;
  for (let x = 58; x <= 61; x++) world.tiles[62 + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET].subwayTunnel = true;

  // 10. Recompute Territories & Systems, then Register Multi-Modal Transit Lines & Units
  recalculateTerritories(world);
  evaluateCitySystems(world);

  world.createTransitLine({
    civId: chosen.id,
    name: 'Cyan Crosstown Metro',
    mode: 'metro',
    color: '#22d3ee',
    from: pt(51, 54),
    to: pt(63, 54),
    stops: [pt(55, 54), pt(61, 54)],
    fleetSize: 3,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Magenta Harbor Subway',
    mode: 'metro',
    color: '#f472b6',
    from: pt(61, 49),
    to: pt(61, 65),
    stops: [pt(61, 54), pt(58, 62)],
    fleetSize: 3,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Grand Central Streetcar',
    mode: 'tram',
    color: '#34d399',
    from: pt(49, 60),
    to: pt(64, 60),
    stops: [pt(55, 60), pt(59, 60)],
    fleetSize: 2,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Truss Bridge Express Bus',
    mode: 'bus',
    color: '#fb7185',
    from: pt(50, 52),
    to: pt(85, 52),
    stops: [pt(59, 52), pt(68, 52)],
    fleetSize: 3,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Bayview El',
    mode: 'el_rail',
    color: '#a78bfa',
    from: pt(57, 47),
    to: pt(57, 61),
    fleetSize: 2,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Bayshore Ferry',
    mode: 'ferry',
    color: '#38bdf8',
    from: pt(55, 68),
    to: pt(83, 57),
    fleetSize: 2,
  });

  // Live harbor ships & transit fleet
  world.spawnUnit({
    role: 'cargo_ship',
    civId: chosen.id,
    x: 79.4 + SHOWCASE_OFFSET,
    y: 49.2 + SHOWCASE_OFFSET,
    tx: 74 + SHOWCASE_OFFSET,
    ty: 48 + SHOWCASE_OFFSET,
    state: 'move',
    homeX: 71 + SHOWCASE_OFFSET,
    homeY: 47 + SHOWCASE_OFFSET,
    carryType: 'gold',
    carryAmount: 24,
    hp: 160,
    maxHp: 160,
    attack: 4,
    cooldown: 0,
    era: 4,
    animPhase: 0.2,
    stateTimer: 4,
  });
  world.spawnUnit({
    role: 'ferry',
    civId: chosen.id,
    x: 62.3 + SHOWCASE_OFFSET,
    y: 69.4 + SHOWCASE_OFFSET,
    tx: 83 + SHOWCASE_OFFSET,
    ty: 57 + SHOWCASE_OFFSET,
    state: 'move',
    homeX: 55 + SHOWCASE_OFFSET,
    homeY: 67 + SHOWCASE_OFFSET,
    carryType: 'none',
    carryAmount: 0,
    hp: 110,
    maxHp: 110,
    attack: 0,
    cooldown: 0,
    era: 4,
    animPhase: 1.1,
    stateTimer: 3,
  });
  world.spawnUnit({
    role: 'tram',
    civId: chosen.id,
    x: 56.4 + SHOWCASE_OFFSET,
    y: 60.1 + SHOWCASE_OFFSET,
    tx: 64 + SHOWCASE_OFFSET,
    ty: 60 + SHOWCASE_OFFSET,
    state: 'move',
    homeX: 49 + SHOWCASE_OFFSET,
    homeY: 60 + SHOWCASE_OFFSET,
    carryType: 'none',
    carryAmount: 0,
    hp: 90,
    maxHp: 90,
    attack: 0,
    cooldown: 0,
    era: 4,
    animPhase: 0.4,
    stateTimer: 2,
  });
  world.spawnUnit({
    role: 'bus',
    civId: chosen.id,
    x: 77.2 + SHOWCASE_OFFSET,
    y: 52.1 + SHOWCASE_OFFSET,
    tx: 85 + SHOWCASE_OFFSET,
    ty: 52 + SHOWCASE_OFFSET,
    state: 'move',
    homeX: 50 + SHOWCASE_OFFSET,
    homeY: 52 + SHOWCASE_OFFSET,
    carryType: 'none',
    carryAmount: 0,
    hp: 80,
    maxHp: 80,
    attack: 0,
    cooldown: 0,
    era: 4,
    animPhase: 0.9,
    stateTimer: 2,
  });

  // Guarantee clean initial utility state across showcase city
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === chosen.id && t.structure !== 'none') {
        t.powered = true;
        t.watered = true;
        t.missingUtility = 'none';
        t.waterPipe = true;
        t.buildProgress = 100;
      }
    }
  }

  chosen.residents = 880;
  world.infiniteMana = false;
  world.recalculatePopAndCap();
  world.rebuildTradeRoutes();
  world.markAllRenderDirty();
  // Prevent startup dilemma modal blur & street festival bunting when showcase metropolis loads
  for (const dilemmaId of ['worlds_fair', 'grand_festival', 'merchant_armada']) {
    if (!world.resolvedDilemmaIds.includes(dilemmaId)) world.resolvedDilemmaIds.push(dilemmaId);
  }
  if (world.activeDilemma && !world.resolvedDilemmaIds.includes(world.activeDilemma.id)) {
    world.resolvedDilemmaIds.push(world.activeDilemma.id);
  }
  for (const d of world.pendingDilemmas) {
    if (!world.resolvedDilemmaIds.includes(d.id)) world.resolvedDilemmaIds.push(d.id);
  }
  world.activeDilemma = null;
  world.pendingDilemmas = [];
  world.pendingPetition = null;
  chosen.festivalTimer = 0;
  world.festivalTimer = 0;
  world.addChronicle(
    'New Simtropolis Bay stands ready: terraced limestone hills, a tunnel-fed cloverleaf, a sweeping elevated highway onto the strait suspension bridge, Grand Central and a busy container harbor await your command.',
    'good',
    chosen.capital
  );
  return world;
}
