/**
 * M1 Transport Geometry Entry Point — dispatches surface roads, roundabouts,
 * toll booths, pedestrian streets, canals, bridges, elevated highways,
 * el-rail masonry viaducts, ramps, 4x4/3x3 interchanges, tunnel portals, and rail tracks.
 */
import type { ChunkBuildContext } from './chunkTypes.ts';
import { emitBridgeTile } from './roads/bridges.ts';
import {
  emitElRailRampTile,
  emitElRailViaductTile,
  emitElevatedHighwayTile,
  emitHighwayRampTile,
  emitInterchangeTile,
} from './roads/elevated.ts';
import {
  emitCanalFootbridgeTile,
  emitCanalTile,
  emitOverpassUnderpass,
  emitPedestrianStreetTile,
  emitRoundaboutTile,
  emitSurfaceRoadTile,
  emitTollBoothTile,
} from './roads/surfaceRoads.ts';
import { emitRailTrackTile, emitTunnelPortalTile } from './roads/tunnelsRail.ts';
import { emitTramwayTile } from './roads/tramway.ts';
import { emitOverpassDeck } from './roads/overpassDeck.ts';
import { isOverpassTile } from './roads/overpassGeometry.ts';
// [feat-infra-lighting]
import { emitInfraLighting } from './roads/infraLighting.ts';
// [/feat-infra-lighting]
import { emitSunkenHighwayTile } from './roads/sunkenHighway.ts';
import { emitHsrViaductTile } from './roads/hsrViaduct.ts';
import { tileBaseY } from './coords3d.ts';
import { rgb } from './geoKit.ts';

export {
  buildRoadSpline,
  computeRoadTileTopology,
  getBridgeSpanInfo,
  getCloverleafPaths,
  getDeckHeightAt,
  getLaneOffset,
  getRampHeightAt,
  getRoadDeckHeightAt,
  roadWidthSpec,
  surfaceRoadYAt,
  terrainTriHeightAt,
} from './roads/splines.ts';

export type {
  ArmDirName,
  BridgeSpanInfo,
  CloverleafPaths,
  DeckLayer,
  RoadSplineResult,
  RoadTileTopology,
  RoadWidthSpec,
  Vec3,
} from './roads/splines.ts';

export function buildRoadsChunk(ctx: ChunkBuildContext): void {
  const { tiles, x0, y0, x1, y1 } = ctx;

  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty]?.[tx];
      if (!t) continue;

      // Pass 1: Surface structures & mountain tunnel portals
      if (t.tunnelTube || t.isTunnel) {
        if (t.tunnelTube?.isPortal) {
          emitTunnelPortalTile(ctx, tx, ty, t);
          if (t.hasRailCrossing) {
            if (t.structure === 'road') emitSurfaceRoadTile(ctx, tx, ty, t);
            else if (t.structure === 'rail_track') emitRailTrackTile(ctx, tx, ty, t);
          }
        }
      } else {
        switch (t.structure) {
          case 'road':
            if (t.sunkenHighway) {
              emitSunkenHighwayTile(ctx, tx, ty, t);
              break;
            }
            if (isOverpassTile(t)) {
              // Expressway overpass: the cross street or rail at grade, the highway on a raised span (never at grade)
              if (t.hasRailCrossing) emitRailTrackTile(ctx, tx, ty, t);
              else emitOverpassUnderpass(ctx, tx, ty, t);
              emitOverpassDeck(ctx, tx, ty, t);
              break;
            }
            emitSurfaceRoadTile(ctx, tx, ty, t);
            if (t.tramRouteMask) emitTramwayTile(ctx, tx, ty, t);
            break;
          case 'roundabout':
            emitRoundaboutTile(ctx, tx, ty, t);
            break;
          case 'toll_booth':
            emitTollBoothTile(ctx, tx, ty, t);
            break;
          case 'pedestrian_street':
            emitPedestrianStreetTile(ctx, tx, ty, t);
            break;
          case 'canal':
            emitCanalTile(ctx, tx, ty, t);
            break;
          case 'canal_footbridge':
            emitCanalFootbridgeTile(ctx, tx, ty, t);
            break;
          case 'quay':
            if (t.hasBikeLane) {
              const qy = tileBaseY(t) + 0.065;
              ctx.batches.ground.box(tx + 0.5, qy, ty + 0.5, 0.88, 0.004, 0.14, rgb('#10b981'), { noBottom: true });
            }
            break;
          case 'rail_track':
            // An el-rail ramp on ground track draws its own sloped track (pass 2)
            if (!(t.elevatedDeck?.kind === 'el_rail' && t.elevatedDeck.isRamp)) emitRailTrackTile(ctx, tx, ty, t);
            break;
          case 'bridge':
          case 'rail_bridge':
          case 'drawbridge':
            emitBridgeTile(ctx, tx, ty, t);
            break;
        }
      }

      // Pass 2: Elevated structures (may coexist over 'road' or 'none')
      if (t.structure === 'highway_interchange') {
        emitInterchangeTile(ctx, tx, ty, t);
      } else if (t.elevatedDeck?.kind === 'el_rail' && t.elevatedDeck.isRamp && !t.tunnelTube && !t.isTunnel) {
        emitElRailRampTile(ctx, tx, ty, t);
      } else if (t.structure === 'highway_ramp' || t.elevatedDeck?.isRamp) {
        emitHighwayRampTile(ctx, tx, ty, t);
      } else if (!t.tunnelTube && !t.isTunnel) {
        if (t.elevatedDeck?.kind === 'highway') {
          emitElevatedHighwayTile(ctx, tx, ty, t);
        } else if (t.elevatedDeck?.kind === 'el_rail') {
          emitElRailViaductTile(ctx, tx, ty, t);
        } else if (t.elevatedDeck?.kind === 'hsr') {
          emitHsrViaductTile(ctx, tx, ty, t);
        }
      }

      // [feat-infra-lighting]
      emitInfraLighting(ctx, tx, ty, t);
    }
  }
}
