/**
 * Extracted structure demolition and smite clearing helpers from engine.ts.
 */
import type { WorldState } from '../engine.ts';
const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
import { drainHydroReservoir } from '../hydro.ts';
import { cemeteryKeepReason } from '../deathcare.ts';
import { isCuratableLandmark, unslotArtifactsAtAnchor } from '../tourism.ts';
import { stampPlayerCleared } from '../citySystems.ts';
import { STRUCTURE_DEFS, getMultiTileSize, isHsrDeck } from '../constants.ts';
import { removeSkybridgesAt } from '../cleanTech/skybridge.ts';
import { isHighwayOverpass } from '../highwayBuild.ts';
import {
  isViaductOverhead,
} from '../elRailPlacement.ts';
import { routeTransitPathDetailedInWorld } from './transitLines.ts';
import { Coord, MAP_SIZE, Tile, TransitLine, UndergroundClearMask } from '../../types.ts';

export function makeSmiteClearPredicate(
  world: WorldState,
    chosenId: number,
    undergroundOnly?: UndergroundClearMask
  ): (t: Tile | undefined) => boolean {
    if (undergroundOnly) {
      return (t) => {
        if (!t) return false;
        if (t.ownerCivId !== null && t.ownerCivId !== chosenId) return false;
        if (
          undergroundOnly.subway &&
          (t.subwayTunnel || t.hasSubwayStation || t.structure === 'metro_station')
        ) {
          return true;
        }
        if (undergroundOnly.tunnels && (t.tunnelTube || t.isTunnel)) return true;
        if (undergroundOnly.water && t.waterPipe) return true;
        return false;
      };
    }
    return (t) => {
      if (!t) return false;
      if (t.structure !== 'none') {
        if (t.ownerCivId !== null && t.ownerCivId !== chosenId) return false;
        // Only the raised deck or Big Dig park cap comes down on this click, so the structure/road beneath stays
        if (isViaductOverhead(t, world.tiles) || isHsrDeck(t) || isHighwayOverpass(t) || (t.sunkenHighway && Boolean(t.parkCapStyle))) return true;
        if (cemeteryKeepReason(world.tiles, t)) return false;
        if (t.structure === 'town_hall' && t.ownerCivId === chosenId) {
          // Counted fresh each time: a drag that clears one hall must not then clear the last.
          let ownHalls = 0;
          for (const row of world.tiles) {
            for (const cell of row) {
              if (cell.ownerCivId === chosenId && cell.structure === 'town_hall') ownHalls++;
            }
          }
          if (ownHalls <= 1) return false;
        }
        return true;
      }
      return Boolean(
        t.elevatedDeck ||
          t.tunnelTube ||
          t.isTunnel ||
          t.zone !== 'none' ||
          t.terrain === 'forest' ||
          t.waterPipe ||
          t.subwayTunnel
      );
    };
  }

  /** Demolishing one lane of a 2-wide elevated highway takes the partner lane too: no orphan half-deck is left. */
export function removePartnerLane(
  world: WorldState,
    c: Coord,
    lane: NonNullable<Tile['elevatedDeck']>,
    deckTaken: Map<Tile, boolean>,
    isClearable: (t: Tile) => boolean
  ): void {
    const off = lane.partnerOffset;
    if (!off) return;
    const px = c.x + off.x;
    const py = c.y + off.y;
    const partner = world.tiles[py]?.[px];
    const back = partner?.elevatedDeck?.partnerOffset;
    if (!partner || partner.structure === 'highway_interchange' || back?.x !== -off.x || back.y !== -off.y) return;
    // "Already counted" for a lane the Demolish preview left out (its ground belongs to another realm)
    deckTaken.set(partner, !isClearable(partner));
    partner.elevatedDeck = undefined;
    partner.hasSoundBarriers = undefined;
    world.markTileDirty(px, py);
    if (partner.structure === 'none') stampPlayerCleared(world, px, py);
  }

function coordInBox(c: Coord, x0: number, y0: number, x1: number, y1: number): boolean {
  return c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1;
}

function pruneTransitLinesAtFootprint(
  world: WorldState,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): void {
  if (world.transitLines.length === 0) return;
  let changed = false;
  const nextLines: TransitLine[] = [];
  const removedIds = new Set<string>();
  for (const line of world.transitLines) {
    const anchors: Coord[] = [line.from, ...(line.stops ?? []), line.to];
    if (!anchors.some((p) => coordInBox(p, x0, y0, x1, y1))) {
      nextLines.push(line);
      continue;
    }
    changed = true;
    const kept: Coord[] = [];
    for (const p of anchors) {
      if (coordInBox(p, x0, y0, x1, y1)) continue;
      const prev = kept[kept.length - 1];
      if (prev && prev.x === p.x && prev.y === p.y) continue;
      kept.push({ x: p.x, y: p.y });
    }
    if (kept.length < 2) {
      removedIds.add(line.id);
      continue;
    }
    const nextLoop = Boolean(line.loop) && kept.length >= 3 ? true : undefined;
    const rerouted = routeTransitPathDetailedInWorld(world, line.mode, kept, Boolean(nextLoop));
    if (rerouted.failedLeg >= 0 || rerouted.path.length < 2) {
      removedIds.add(line.id);
      continue;
    }
    nextLines.push({
      ...line,
      from: kept[0],
      to: kept[kept.length - 1],
      stops: kept.slice(1, -1),
      loop: nextLoop,
      path: rerouted.path,
    });
  }
  if (!changed) return;
  world.transitLines = nextLines;
  world.transitLinesVersion++;
  if (removedIds.size > 0) {
    for (const u of world.units) {
      if (u.lineId && removedIds.has(u.lineId)) {
        u.lineId = undefined;
        u.routeWaypointIdx = undefined;
      }
    }
  }
}

export function destroyStructureAtInWorld(
  world: WorldState,
    x: number,
    y: number,
    leaveRuins = false,
    preserveCanalOpt: boolean | { preserveCanal?: boolean; skipHydroDrain?: boolean; refundSkybridges?: boolean } = false,
    skipTransitPrune = false
  ): void {
    if (!inBounds(x, y)) return;
    const t = world.tiles[y][x];
    if (t.structure === 'none') return;
    const preserveCanal =
      typeof preserveCanalOpt === 'boolean' ? preserveCanalOpt : Boolean(preserveCanalOpt?.preserveCanal);
    const skipHydroDrain =
      typeof preserveCanalOpt === 'object' && preserveCanalOpt !== null && Boolean(preserveCanalOpt.skipHydroDrain);
    const refundSkybridges =
      typeof preserveCanalOpt === 'object' && preserveCanalOpt !== null && Boolean(preserveCanalOpt.refundSkybridges);
    if (isCuratableLandmark(t.structure) && t.ownerCivId !== null) {
      const anchorX = t.multiTileOrigin?.x ?? x;
      const anchorY = t.multiTileOrigin?.y ?? y;
      unslotArtifactsAtAnchor(world, t.ownerCivId, anchorX, anchorY);
    }
    if (t.multiTileOrigin) {
      const { x: ox, y: oy } = t.multiTileOrigin;
      const { w: mw, h: mh } = getMultiTileSize(t);
      const wasHydroDam = t.structure === 'hydro_dam';
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const cell = world.tiles[oy + dy]?.[ox + dx];
          if (cell) {
            cell.multiTileOrigin = null;
            cell.multiTileSize = null;
            destroyStructureAtInWorld(
              world,
              ox + dx,
              oy + dy,
              leaveRuins,
              {
                preserveCanal,
                skipHydroDrain: wasHydroDam || skipHydroDrain,
                refundSkybridges,
              },
              true
            );
          }
        }
      }
      if (wasHydroDam && !skipHydroDrain) {
        drainHydroReservoir(world, ox, oy);
      }
      if (!skipTransitPrune) {
        pruneTransitLinesAtFootprint(world, ox, oy, ox + mw - 1, oy + mh - 1);
      }
      return;
    }
    const wasSingleHydroDam = t.structure === 'hydro_dam' && !skipHydroDrain;
    if (t.structure === 'wonder' && t.ownerCivId !== null) {
      const c = world.getCiv(t.ownerCivId);
      if (c) c.wonderBuilt = false;
    }
    if (t.structure === 'town_hall' && t.ownerCivId !== null) {
      const c = world.getCiv(t.ownerCivId);
      if (c?.capital && c.capital.x === x && c.capital.y === y) {
        const next = (c.cities ?? []).find(
          (p) =>
            (p.x !== x || p.y !== y) &&
            world.tiles[p.y]?.[p.x]?.structure === 'town_hall' &&
            world.tiles[p.y][p.x].ownerCivId === c.id
        );
        c.capital = next ? { x: next.x, y: next.y } : null;
      }
    }
    if (t.structure === 'aqueduct') {
      t.waterPipe = false;
    }
    const restoreCanal =
      preserveCanal &&
      (t.structure === 'drawbridge' || t.structure === 'rail_bridge' || t.structure === 'canal_footbridge') &&
      Boolean(t.underCanal);
    t.historic = false;
    t.builtYear = undefined; // a rebuilt lot is a new building: neighborhoods.ts re-stamps its age
    t.vacantSince = undefined; // a bulldozed closed building must not board up whatever is built there next
    t.cemeteryUsed = undefined;
    t.cemeteryTransferring = undefined;
    t.cemeteryConsecrated = undefined;
    t.hasEncampment = undefined;
    t.landfillFill = undefined;
    t.parkStyle = undefined;
    t.casinoTheme = undefined;
    t.customCoaster = undefined;
    t.designSeed = undefined;
    t.designSeedSt = undefined;
    t.previewSeed = undefined;
    removeSkybridgesAt(world, x, y, refundSkybridges ? { salvageRefund: true } : undefined); // a demolished high-rise takes its skybridges with it (either endpoint)
    t.skybridgeTo = undefined;
    t.adaptedFrom = undefined;
    t.blightLevel = undefined; // same as never blighted (read as `?? 0`); undefined keeps packed and full saves identical
    t.breached = false;
    t.breachedGate = undefined;
    t.blockaded = false;
    t.drawbridgeOpen = false;
    t.hasRailCrossing = false;
    t.hasOverpass = false;
    t.isTunnel = false;
    t.hasBusStop = false;
    t.hasTourBusStop = false;
    t.transferHub = false;
    t.multiTileSize = null;
    t.buildingRot = undefined;
    t.ruinKind = undefined;
    t.plazaStyle = undefined;
    t.canalStyle = undefined;
    t.sunkenHighway = undefined;
    t.parkCapStyle = undefined;
    t.hasBikeLane = undefined;
    t.hasBusLane = undefined;
    t.noStreetParking = undefined;
    t.parkingFee = undefined;
    t.hasStreetTrees = undefined;
    t.hasWideSidewalks = undefined;
    t.hasSoundBarriers = undefined;
    t.heavyTrafficBan = undefined;
    t.intersectionControl = undefined;
    if ((t.structure === 'gondola_station' || t.structure === 'funicular_station') && world.aerialLines.length > 0) {
      const beforeLen = world.aerialLines.length;
      world.aerialLines = world.aerialLines.filter(
        (al) => !((al.from.x === x && al.from.y === y) || (al.to.x === x && al.to.y === y))
      );
      if (world.aerialLines.length !== beforeLen) {
        world.aerialLinesVersion++;
      }
    }
    if (restoreCanal) {
      t.structure = 'canal';
      t.hp = STRUCTURE_DEFS.canal.maxHp;
      t.maxHp = STRUCTURE_DEFS.canal.maxHp;
      t.buildProgress = 100;
      t.underCanal = undefined;
      t.drawbridgeOpen = undefined;
      t.elevatedDeck = undefined;
      t.viaductHalt = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.hasBusLane = undefined;
    t.noStreetParking = undefined;
    t.parkingFee = undefined;
      t.intersectionControl = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.curveGeom = undefined;
      t.railCurveGeom = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.manualStopKind = undefined;
      t.tollFee = undefined;
      t.roadCondition = undefined;
      t.trafficLoad = 0;
      t.dirFlow = undefined;
      t.bottleneckDelaySec = undefined;
      t.eventSurgeLoad = undefined;
    } else if (
      leaveRuins &&
      t.structure !== 'road' &&
      t.structure !== 'bridge' &&
      t.structure !== 'drawbridge' &&
      t.structure !== 'canal' &&
      t.structure !== 'ruins' &&
      t.elevation > 0
    ) {
      t.structure = 'ruins';
      t.hp = STRUCTURE_DEFS.ruins.maxHp;
      t.maxHp = STRUCTURE_DEFS.ruins.maxHp;
      t.buildProgress = 100;
      t.excavated = true;
      t.ruinKind = 'collapsed';
      t.ruinArtifactSeed = undefined;
      t.eventSurgeLoad = undefined;
      t.hasSubwayStation = false;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.hasBusLane = undefined;
    t.noStreetParking = undefined;
    t.parkingFee = undefined;
      t.intersectionControl = undefined;
      t.tollFee = undefined;
      t.underCanal = undefined;
      t.curveGeom = undefined;
      t.railCurveGeom = undefined;
    } else {
      t.structure = 'none';
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.wasteLoad = 0;
      t.crimeRisk = 0;
      t.retailStock = 0;
      t.hasSubwayStation = false;
      t.elevatedDeck = undefined;
      t.viaductHalt = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.hasBusLane = undefined;
    t.noStreetParking = undefined;
    t.parkingFee = undefined;
      t.intersectionControl = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.curveGeom = undefined;
      t.railCurveGeom = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.manualStopKind = undefined;
      t.tollFee = undefined;
      t.roadCondition = undefined;
      t.missingUtility = 'none';
      t.powered = false;
      t.watered = false;
      t.roadConnected = false;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.trafficLoad = 0;
      t.transitCoverage = 0;
      t.dirFlow = undefined;
      t.bottleneckDelaySec = undefined;
      t.eventSurgeLoad = undefined;
      t.ruinArtifactSeed = undefined;
      t.underCanal = undefined;
    }
    if (wasSingleHydroDam) {
      drainHydroReservoir(world, x, y);
    }
    if (!skipTransitPrune) {
      pruneTransitLinesAtFootprint(world, x, y, x, y);
    }
    world.markTileDirty(x, y);
  }
