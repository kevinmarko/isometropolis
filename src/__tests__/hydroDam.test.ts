/**
 * Phase 4 B3 — Upland Impounding Hydroelectric Dam (`hydro_dam`) deterministic tests:
 *  1. Distinct definition & upland valley placement rules (separate from coastal `flood_dam`).
 *  2. Upstream BFS reservoir impoundment (bounded <= MAX_RESERVOIR_TILES = 24, never floods
 *     buildings, stays upstream behind the dam wall, stamps `reservoirDepth`/`reservoirWaterY`/`reservoirDamKey`).
 *  3. Hydraulic head & reservoir volume monotonically scale `computeHydroDamPowerMW`, and
 *     `power.ts` credits zero-carbon clean power to the grid (`isCleanPowerStructure`, `powerSourceCapacityMw`).
 *  4. Demolishing `hydro_dam` cleanly drains every impounded tile back to `undefined`.
 *  5. Save/load round-trip deterministically restores `reservoirDepth`/`reservoirWaterY` without packed bloat.
 *  6. `tileSig` changes when `reservoirDepth` changes so chunks redraw on impound/drain.
 *  7. 3D `GeoBatch` mesh passes bounds, grounding, zero degenerate/coplanar faces, zero neon-flicker
 *     emissive `[0.90, 2.0]`, and dark-lot zero-emissive invariants across all 4 rotations & eras.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { buildHydroDam } from '../render3d/buildings/hydroDam.ts';
import { Frame, type Lot } from '../render3d/buildings/kit.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { ELEV_UNIT } from '../render3d/coords3d.ts';
import { tileSig } from '../render3d/core/chunkSignatures.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  MAX_RESERVOIR_TILES,
  applyHydroImpoundment,
  canPlaceHydroDamAt,
  computeHydroDamPowerMW,
  computeHydroImpoundment,
  drainHydroReservoir,
  recomputeAllHydroReservoirs,
} from '../sim/hydro.ts';
import { SMART_CATEGORIES, getToolMinEra, searchTools } from '../sim/smartTools.ts';
import { isPowerSourceType } from '../sim/utilities/common.ts';
import { isAltPowerPlant, isCleanPowerStructure, powerSourceCapacityMw } from '../sim/utilities/power.ts';
import type { EraId, Tile } from '../types.ts';
import {
  OX,
  OY,
  countDegenerate,
  ctxFor,
  findCoplanarOverlaps,
  maxEmis,
  resetPatch,
} from './helpers/render3dProbe.ts';

function createFlatWorld(elev: 0 | 1 | 2 | 3 = 1, terrain: Tile['terrain'] = 'grass'): WorldState {
  const world = new WorldState('archipelago_realms', 4242);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.era = 3;
  civ.gold = 10_000;
  civ.wood = 2_000;
  civ.stone = 2_000;
  for (let y = 0; y < world.tiles.length; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      t.terrain = terrain;
      t.elevation = elev;
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.zone = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.hp = 100;
      t.maxHp = 100;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.reservoirDepth = undefined;
      t.reservoirWaterY = undefined;
      t.reservoirDamKey = undefined;
      t.hasWaterfall = undefined;
    }
  }
  return world;
}

/**
 * Carves a classic north-south upland valley centered at `(ox, oy)`:
 * - Dam sits on `2x2` at `(ox..ox+1, oy..oy+1)` at elevation `damElev` facing South (`rot = 0`, downstream = +Y, upstream = -Y).
 * - Upstream valley floor extends north (`y < oy`) at `damElev`, walled in on West/East/North by elevation `damElev + 1` ridges.
 * - Downstream (`y >= oy + 2`) drops to `downElev`.
 */
function carveUplandValley(
  world: WorldState,
  ox: number,
  oy: number,
  opts: {
    damElev?: 1 | 2;
    downElev?: 0 | 1 | 2;
    valleyWidth?: number;
    valleyLength?: number;
  } = {}
): void {
  const damElev = opts.damElev ?? 2;
  const downElev = opts.downElev ?? 1;
  const ridgeElev = Math.min(3, damElev + 1) as 2 | 3;
  const vW = opts.valleyWidth ?? 4;
  const vLen = opts.valleyLength ?? 5;

  // Surround the valley with ridge walls
  for (let y = oy - vLen - 2; y <= oy + 4; y++) {
    for (let x = ox - vW; x <= ox + vW + 1; x++) {
      const t = world.tiles[y]?.[x];
      if (!t) continue;
      t.elevation = ridgeElev;
      t.terrain = ridgeElev >= 3 ? 'mountain' : 'hill';
    }
  }

  // Carve the upstream basin behind the dam (y in [oy - vLen, oy - 1])
  const halfLeft = Math.floor((vW - 2) / 2);
  const halfRight = vW - 2 - halfLeft;
  for (let y = oy - vLen; y <= oy - 1; y++) {
    for (let x = ox - halfLeft; x <= ox + 1 + halfRight; x++) {
      const t = world.tiles[y]?.[x];
      if (!t) continue;
      t.elevation = damElev;
      t.terrain = 'grass';
    }
  }

  // Dam 2x2 footprint at damElev
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.elevation = damElev;
      t.terrain = 'hill';
    }
  }

  // Downstream valley floor / river channel at downElev
  for (let y = oy + 2; y <= oy + 5; y++) {
    for (let x = ox - 1; x <= ox + 2; x++) {
      const t = world.tiles[y]?.[x];
      if (!t) continue;
      t.elevation = downElev;
      t.terrain = downElev === 0 ? 'water' : 'grass';
    }
  }
}

function stampHydroDamDirect(
  world: WorldState,
  ox: number,
  oy: number,
  rot: 0 | 1 | 2 | 3 = 0,
  opts: { buildProgress?: number; powered?: boolean; era?: EraId; abandoned?: boolean; damaged?: boolean; scorched?: boolean } = {}
): void {
  const civId = world.getChosenCiv().id;
  const def = STRUCTURE_DEFS.hydro_dam;
  const bp = opts.buildProgress ?? 100;
  const powered = opts.powered ?? true;
  const era = opts.era ?? 3;
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.structure = 'hydro_dam';
      t.ownerCivId = civId;
      t.structureEra = era;
      t.level = 1;
      t.multiTileOrigin = { x: ox, y: oy };
      t.multiTileSize = { w: 2, h: 2 };
      t.buildingRot = rot;
      t.buildProgress = bp;
      t.powered = powered;
      t.missingUtility = powered ? 'none' : 'power';
      t.maxHp = def.maxHp;
      t.hp = opts.damaged ? Math.floor(def.maxHp * 0.25) : def.maxHp;
      t.vacantSince = opts.abandoned ? 1 : undefined;
      t.onFire = opts.scorched ? 5 : 0;
      t.plagueTimer = 0;
    }
  }
}

describe('Upland Impounding Hydroelectric Dam (hydro_dam)', () => {
  it('is explicitly distinct from coastal flood_dam in defs, footprint, tool map, and upland validation', () => {
    expect(STRUCTURE_DEFS.hydro_dam.type).toBe('hydro_dam');
    expect(STRUCTURE_DEFS.flood_dam.type).toBe('flood_dam');
    expect(STRUCTURE_DEFS.hydro_dam.label).not.toBe(STRUCTURE_DEFS.flood_dam.label);
    expect(STRUCTURE_DEFS.hydro_dam.minEra).toBe(2);
    expect(getFixedMultiTileDims('hydro_dam')).toEqual({ w: 2, h: 2 });
    expect(getFixedMultiTileDims('flood_dam')).toBeNull();
    expect(TOOL_DEFS.civ_hydro_dam.id).toBe('civ_hydro_dam');
    expect(getToolMinEra('civ_hydro_dam')).toBe(2);
    expect(SMART_CATEGORIES.utilities.subpalettes[0].tools).toContain('civ_hydro_dam');
    expect(searchTools('hydroelectric', 3).some((h) => h.tool === 'civ_hydro_dam')).toBe(true);
    expect(isPowerSourceType('hydro_dam')).toBe(true);
    expect(isCleanPowerStructure('hydro_dam')).toBe(true);
    expect(isAltPowerPlant('hydro_dam')).toBe(true);

    // Rejects sea-level coastal water (use flood_dam there)
    const oceanWorld = createFlatWorld(0, 'water');
    expect(canPlaceHydroDamAt(oceanWorld.tiles, 20, 20, 2, 2).ok).toBe(false);

    // Rejects flat lowland plain with no nearby upland/valley relief
    const flatPlain = createFlatWorld(1, 'grass');
    expect(canPlaceHydroDamAt(flatPlain.tiles, 20, 20, 2, 2).ok).toBe(false);

    // Accepts upland valley / hillside site
    const valleyWorld = createFlatWorld(1, 'grass');
    carveUplandValley(valleyWorld, 20, 20, { damElev: 2, downElev: 1 });
    const check = canPlaceHydroDamAt(valleyWorld.tiles, 20, 20, 2, 2);
    expect(check.ok).toBe(true);
  });

  it('impounds bounded upstream valley tiles (<= 24), never floods buildings, and never leaks downstream', () => {
    const world = createFlatWorld(2, 'grass');
    carveUplandValley(world, 30, 30, { damElev: 2, downElev: 1, valleyWidth: 4, valleyLength: 5 });

    // Place an existing house inside the valley to verify impoundment NEVER floods buildings
    const protectedTile = world.tiles[28][30];
    protectedTile.structure = 'house';

    // Apply via engine decree to test real placement + auto-impoundment pipeline
    world.activeDecreeRotation = 0;
    world.activeDecreeRotationManual = true;
    const res = world.applyToolToTiles('civ_hydro_dam', [
      { x: 30, y: 30 },
      { x: 31, y: 30 },
      { x: 30, y: 31 },
      { x: 31, y: 31 },
    ]);
    expect(res.appliedCount).toBe(1);
    expect(world.tiles[30][30].structure).toBe('hydro_dam');

    const imp = computeHydroImpoundment(world.tiles, 30, 30, 0);
    expect(imp.tiles.length).toBeGreaterThan(4);
    expect(imp.tiles.length).toBeLessThanOrEqual(MAX_RESERVOIR_TILES);
    expect(imp.headElev).toBeGreaterThan(1.5); // crest ~2.85 vs downstream elev 1

    // Every impounded tile must be strictly upstream (y < 30), unbuilt, and stamped with depth > 0
    for (const spec of imp.tiles) {
      expect(spec.y).toBeLessThan(30);
      expect(spec.depth).toBeGreaterThan(0);
      const t = world.tiles[spec.y][spec.x];
      expect(t.structure).toBe('none');
      expect(t.reservoirDepth).toBe(spec.depth);
      expect(t.reservoirWaterY).toBeCloseTo((t.elevation + spec.depth) * ELEV_UNIT, 4);
      expect(t.reservoirDamKey).toBe('30,30');
    }

    // Protected house was never flooded
    expect(protectedTile.structure).toBe('house');
    expect(protectedTile.reservoirDepth).toBeUndefined();

    // Downstream tiles were never flooded
    expect(world.tiles[32][30].reservoirDepth).toBeUndefined();
    expect(world.tiles[32][31].reservoirDepth).toBeUndefined();

    // Huge open upland plateau behind a dam still respects MAX_RESERVOIR_TILES = 24
    const wideWorld = createFlatWorld(2, 'grass');
    stampHydroDamDirect(wideWorld, 40, 40, 0);
    const wideImp = applyHydroImpoundment(wideWorld, 40, 40);
    expect(wideImp.tiles.length).toBe(MAX_RESERVOIR_TILES);
  });

  it('scales power MW monotonically with hydraulic head and reservoir volume and feeds clean power into power.ts', () => {
    const civ = createFlatWorld(2, 'grass').getChosenCiv();

    // Case 1: Small valley, low head (dam elev 2, downstream elev 2 -> head 0.85)
    const wSmallLow = createFlatWorld(2, 'grass');
    carveUplandValley(wSmallLow, 30, 30, { damElev: 2, downElev: 2, valleyWidth: 2, valleyLength: 2 });
    stampHydroDamDirect(wSmallLow, 30, 30, 0);
    applyHydroImpoundment(wSmallLow, 30, 30);
    const mwSmallLow = computeHydroDamPowerMW(wSmallLow.tiles, 30, 30);

    // Case 2: Larger valley, same low head
    const wLargeLow = createFlatWorld(2, 'grass');
    carveUplandValley(wLargeLow, 30, 30, { damElev: 2, downElev: 2, valleyWidth: 4, valleyLength: 5 });
    stampHydroDamDirect(wLargeLow, 30, 30, 0);
    applyHydroImpoundment(wLargeLow, 30, 30);
    const mwLargeLow = computeHydroDamPowerMW(wLargeLow.tiles, 30, 30);

    // Case 3: Larger valley, high head (dam elev 2, downstream drops to elev 0 -> head 2.85)
    const wLargeHigh = createFlatWorld(2, 'grass');
    carveUplandValley(wLargeHigh, 30, 30, { damElev: 2, downElev: 0, valleyWidth: 4, valleyLength: 5 });
    stampHydroDamDirect(wLargeHigh, 30, 30, 0);
    applyHydroImpoundment(wLargeHigh, 30, 30);
    const mwLargeHigh = computeHydroDamPowerMW(wLargeHigh.tiles, 30, 30);

    expect(mwSmallLow).toBeGreaterThan(150);
    expect(mwLargeLow).toBeGreaterThan(mwSmallLow);
    expect(mwLargeHigh).toBeGreaterThan(mwLargeLow);

    // power.ts routes hydro_dam through computeHydroDamPowerMW (with seasonal hydro multiplier)
    const gridMw = powerSourceCapacityMw(wLargeHigh, civ, wLargeHigh.tiles[30][30]);
    expect(gridMw).toBe(computeHydroDamPowerMW(wLargeHigh.tiles, 30, 30, wLargeHigh.season));

    // Unfinished dam (< 80 buildProgress) produces 0 MW
    wLargeHigh.tiles[30][30].buildProgress = 50;
    expect(powerSourceCapacityMw(wLargeHigh, civ, wLargeHigh.tiles[30][30])).toBe(0);
  });

  it('cleanly drains every impounded tile on demolition and recomputes deterministically on save/load', () => {
    const world = createFlatWorld(2, 'grass');
    carveUplandValley(world, 30, 30, { damElev: 2, downElev: 1, valleyWidth: 4, valleyLength: 4 });
    stampHydroDamDirect(world, 30, 30, 0);
    const imp = applyHydroImpoundment(world, 30, 30);
    expect(imp.tiles.length).toBeGreaterThan(4);

    // Save/load round-trip recomputes exact same reservoir tiles deterministically
    const serialized = world.serialize();
    const loaded = WorldState.deserialize(serialized);
    expect(loaded.tiles[30][30].structure).toBe('hydro_dam');
    for (const spec of imp.tiles) {
      const lt = loaded.tiles[spec.y][spec.x];
      expect(lt.reservoirDepth).toBe(spec.depth);
      expect(lt.reservoirWaterY).toBe(spec.waterY);
      expect(lt.reservoirDamKey).toBe('30,30');
    }

    // Demolishing any cell of the 2x2 dam drains all impounded tiles back to undefined
    loaded.destroyStructureAt(31, 31, false);
    expect(loaded.tiles[30][30].structure).toBe('none');
    for (const spec of imp.tiles) {
      const lt = loaded.tiles[spec.y][spec.x];
      expect(lt.reservoirDepth).toBeUndefined();
      expect(lt.reservoirWaterY).toBeUndefined();
      expect(lt.reservoirDamKey).toBeUndefined();
    }

    // Explicit helper sanity check
    expect(drainHydroReservoir(loaded, 30, 30)).toBe(0);
    expect(recomputeAllHydroReservoirs(loaded)).toBe(0);
  });

  it('recomputes reservoirs immediately across distance 1..7 on Undo/Redo (place->undo, bulldoze->undo) and paused 1x1/terraform edits', () => {
    const world = createFlatWorld(2, 'grass');
    // Carve a long narrow 2-wide, 7-tile-deep canyon so impounded tiles reach BFS distance 5..7
    // (beyond territoryRadius = 4 edit-history scope!).
    carveUplandValley(world, 30, 30, { damElev: 2, downElev: 1, valleyWidth: 2, valleyLength: 7 });
    const civ = world.getChosenCiv();

    // 1) Place hydro_dam via applyToolToTiles (records edit history) while paused
    world.activeDecreeRotation = 0;
    world.activeDecreeRotationManual = true;
    const placeRes = world.applyToolToTiles('civ_hydro_dam', [
      { x: 30, y: 30 },
      { x: 31, y: 30 },
      { x: 30, y: 31 },
      { x: 31, y: 31 },
    ]);
    expect(placeRes.appliedCount).toBe(1);

    const impAfterPlace = computeHydroImpoundment(world.tiles, 30, 30, 0);
    // Verify we actually have impounded tiles at distance >= 5 (y <= 25)
    expect(impAfterPlace.tiles.some((s) => s.y <= 24)).toBe(true);
    const mwAfterPlace = powerSourceCapacityMw(world, civ, world.tiles[30][30]);
    expect(mwAfterPlace).toBeGreaterThan(500);
    for (const s of impAfterPlace.tiles) {
      expect(world.tiles[s.y][s.x].reservoirDepth).toBe(s.depth);
      expect(world.tiles[s.y][s.x].reservoirDamKey).toBe('30,30');
    }

    // 2) Undo placement while paused -> EVERY tile including distance 5..7 drains immediately!
    const undoPlace = world.undo();
    expect(undoPlace.restored).toBe(true);
    expect(world.tiles[30][30].structure).toBe('none');
    for (const s of impAfterPlace.tiles) {
      expect(world.tiles[s.y][s.x].reservoirDepth).toBeUndefined();
      expect(world.tiles[s.y][s.x].reservoirWaterY).toBeUndefined();
      expect(world.tiles[s.y][s.x].reservoirDamKey).toBeUndefined();
    }

    // 3) Redo placement while paused -> full reservoir & MW restored immediately!
    const redoPlace = world.redo();
    expect(redoPlace.restored).toBe(true);
    expect(world.tiles[30][30].structure).toBe('hydro_dam');
    for (const s of impAfterPlace.tiles) {
      expect(world.tiles[s.y][s.x].reservoirDepth).toBe(s.depth);
      expect(world.tiles[s.y][s.x].reservoirDamKey).toBe('30,30');
    }
    expect(powerSourceCapacityMw(world, civ, world.tiles[30][30])).toBe(mwAfterPlace);

    // 4) Bulldoze via smite_clear while paused -> drains all tiles, then Undo -> restores full reservoir & MW immediately!
    const clearRes = world.applyToolToTiles('smite_clear', [{ x: 30, y: 30 }]);
    expect(clearRes.appliedCount).toBeGreaterThan(0);
    expect(world.tiles[30][30].structure).toBe('none');
    for (const s of impAfterPlace.tiles) {
      expect(world.tiles[s.y][s.x].reservoirDepth).toBeUndefined();
      expect(world.tiles[s.y][s.x].reservoirDamKey).toBeUndefined();
    }

    const undoClear = world.undo();
    expect(undoClear.restored).toBe(true);
    expect(world.tiles[30][30].structure).toBe('hydro_dam');
    for (const s of impAfterPlace.tiles) {
      expect(world.tiles[s.y][s.x].reservoirDepth).toBe(s.depth);
      expect(world.tiles[s.y][s.x].reservoirDamKey).toBe('30,30');
    }
    expect(powerSourceCapacityMw(world, civ, world.tiles[30][30])).toBe(mwAfterPlace);

    // 5) Paused 1x1 placement on an impounded tile immediately clears/recomputes reservoir without waiting for a tick
    const midTile = impAfterPlace.tiles.find((s) => s.y === 28)!;
    expect(world.tiles[midTile.y][midTile.x].reservoirDepth).toBeGreaterThan(0);
    const buildHouseRes = world.applyToolToTiles('civ_house', [{ x: midTile.x, y: midTile.y }]);
    expect(buildHouseRes.appliedCount).toBe(1);
    expect(world.tiles[midTile.y][midTile.x].reservoirDepth).toBeUndefined();
    expect(world.tiles[midTile.y][midTile.x].reservoirDamKey).toBeUndefined();

    // 6) Paused terraform (raising a ridge across y=28 inside the canyon) immediately drains y<=28!
    world.undo(); // remove house
    const raiseRes = world.applyToolToTiles('raise_land', [
      { x: 30, y: 28 },
      { x: 31, y: 28 },
    ]);
    expect(raiseRes.appliedCount).toBeGreaterThan(0);
    expect(world.tiles[29][30].reservoirDepth).toBeGreaterThan(0);
    expect(world.tiles[28][30].reservoirDepth).toBeUndefined();
    expect(world.tiles[27][30].reservoirDepth).toBeUndefined();
  });

  it('changes tileSig when reservoirDepth changes so terrain/water chunks redraw cleanly', () => {
    const world = createFlatWorld(2, 'grass');
    const t = world.tiles[25][25];
    const sigDry = tileSig(t);

    t.reservoirDepth = 0.85;
    const sigShallow = tileSig(t);
    expect(sigShallow).not.toBe(sigDry);

    t.reservoirDepth = 1.85;
    const sigDeep = tileSig(t);
    expect(sigDeep).not.toBe(sigShallow);

    t.reservoirDepth = undefined;
    expect(tileSig(t)).toBe(sigDry);
  });

  it('3D GeoBatch mesh passes bounds, grounding, zero degenerate/coplanar faces, zero neon-flicker, and dark-lot invariants across all 4 rotations & eras', () => {
    const world = createFlatWorld(1, 'grass');
    const mesh = new TerrainMeshCache();
    const tileY0 = ELEV_UNIT;

    for (const era of [2, 3] as EraId[]) {
      for (const rot of [0, 1, 2, 3] as const) {
        resetPatch(world);
        stampHydroDamDirect(world, OX, OY, rot, { era, powered: true });
        world.markAllRenderDirty();
        mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
        const ctx = ctxFor(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        const { solid, emissive, glass, metal } = ctx.batches;
        const allBatches = [solid, emissive, glass, metal];

        // Non-empty, finite, reasonable triangle budget
        let totalTris = 0;
        let minX = Infinity, maxX = -Infinity;
        let minY = Infinity, maxY = -Infinity;
        let minZ = Infinity, maxZ = -Infinity;
        for (const bat of allBatches) {
          totalTris += bat.pos.length / 9;
          expect(countDegenerate(bat), `degenerate tris era=${era} rot=${rot}`).toBe(0);
          for (let i = 0; i < bat.pos.length; i += 3) {
            const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
            expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (z < minZ) minZ = z;
            if (z > maxZ) maxZ = z;
          }
          // Zero neon-flicker band [0.90, 2.0]
          for (let i = 0; i < bat.emis.length; i++) {
            const ev = bat.emis[i];
            expect(ev >= 0.90 && ev <= 2.0, `neon-flicker emissive ${ev} on hydro_dam`).toBe(false);
          }
        }

        expect(totalTris).toBeGreaterThanOrEqual(200);
        expect(totalTris).toBeLessThanOrEqual(10_000);

        // Strict grounding & 2x2 lot bounds
        expect(minY - tileY0).toBeGreaterThanOrEqual(-0.005);
        expect(minY - tileY0).toBeLessThanOrEqual(0.05);
        expect(maxY - tileY0).toBeGreaterThan(0.55);
        expect(minX).toBeGreaterThanOrEqual(OX - 0.02);
        expect(maxX).toBeLessThanOrEqual(OX + 2.02);
        expect(minZ).toBeGreaterThanOrEqual(OY - 0.02);
        expect(maxZ).toBeLessThanOrEqual(OY + 2.02);

        // Powered & healthy dam emits steady crest lamps & turbine-hall windows
        expect(maxEmis(ctx.batches)).toBeGreaterThan(2.0);

        // Zero coplanar overlapping faces (T5-01 / T5-25 z-fight guard)
        const overlaps = findCoplanarOverlaps(allBatches);
        expect(overlaps, `coplanar overlaps era=${era} rot=${rot}`).toHaveLength(0);
      }
    }

    // Dark-lot zero-emissive invariant via chunk builder: unpowered, abandoned, damaged
    for (const darkState of [
      { label: 'unpowered', opts: { powered: false } },
      { label: 'abandoned', opts: { powered: true, abandoned: true } },
      { label: 'damaged', opts: { powered: true, damaged: true } },
    ] as const) {
      resetPatch(world);
      stampHydroDamDirect(world, OX, OY, 0, { era: 3, ...darkState.opts });
      world.markAllRenderDirty();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const ctx = ctxFor(world, mesh, 1, 1);
      buildBuildingsChunk(ctx);
      expect(maxEmis(ctx.batches), `${darkState.label} hydro_dam maxEmis`).toBe(0);
      expect(ctx.batches.emissive.useEmis, `${darkState.label} hydro_dam useEmis`).toBe(false);
    }

    // Scorched dark-lot zero-emissive invariant directly on buildHydroDam (excluding chunk fireAccents VFX)
    {
      const batches = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const frame = new Frame(batches, OX + 1, OY + 1, tileY0, 0);
      const lot = {
        f: frame,
        hu: 1,
        hv: 1,
        w: 2,
        h: 2,
        y0: tileY0,
        tx: OX,
        ty: OY,
        era: 3,
        level: 1,
        density: 1,
        style: 'glass',
        theme: 'auto_era',
        lit: 0.78,
        abandoned: false,
        damaged: false,
        scorched: true,
        r: () => 0.5,
      } as unknown as Lot;
      buildHydroDam(lot);
      expect(batches.e.pos.length, 'scorched hydro_dam emissive verts').toBe(0);
      expect(batches.e.useEmis, 'scorched hydro_dam useEmis').toBe(false);
    }
  });
});
