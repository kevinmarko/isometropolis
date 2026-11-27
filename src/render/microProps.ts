import { CameraRotation, CameraState, TILE_H, TILE_W, Tile } from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import { getEffectiveRoadStyle } from '../sim/constants.ts';
import { rotateGridCoord, tileToScreenElevated, unrotateTileIndex, VisibleViewBounds } from './isoMath.ts';
import type { LightingCompositor, LightingRig } from './lighting.ts';
import { drawAtlasVehicle, type VehicleSpriteKind } from './textureAtlas.ts';
import { tileStyleEra } from './styleEra.ts';

const SEDAN_KINDS: VehicleSpriteKind[] = [
  'sedan_red',
  'sedan_blue',
  'sedan_green',
  'sedan_cream',
  'sedan_slate',
  'taxi',
  'van',
];

function getViewNeighborTile(
  state: WorldState,
  tx: number,
  ty: number,
  du: number,
  dv: number,
  rot: CameraRotation
): Tile | undefined {
  let dx = du;
  let dy = dv;
  if (rot === 1) {
    dx = dv;
    dy = -du;
  } else if (rot === 2) {
    dx = -du;
    dy = -dv;
  } else if (rot === 3) {
    dx = -dv;
    dy = du;
  }
  return state.tiles[ty + dy]?.[tx + dx];
}

function isPavedSignalRoad(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.structure !== 'road' && t.structure !== 'roundabout' && t.structure !== 'toll_booth') return false;
  const st = getEffectiveRoadStyle(t);
  return st !== 'dirt';
}

export function drawViewportMicroLife(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  cam: CameraState,
  rot: CameraRotation,
  bounds: VisibleViewBounds,
  vw: number,
  vh: number,
  timeSec: number,
  rig: LightingRig,
  bloom: LightingCompositor
): void {
  const z = cam.zoom;
  if (z < 0.45) return;

  const tileW = TILE_W * z;
  const tileH = TILE_H * z;
  const hw = tileW * 0.5;
  const hh = tileH * 0.5;

  // Synchronized 2-phase intersection traffic signals
  const cycle = (timeSec % 8.4) / 8.4; // 0..0.45 EW green, 0.45..0.5 amber, 0.5..0.95 NS green, 0.95..1 amber
  const sigPhaseEW = cycle < 0.45 ? 'green' : cycle < 0.5 ? 'amber' : 'red';
  const sigPhaseNS = cycle >= 0.5 && cycle < 0.95 ? 'green' : cycle >= 0.95 ? 'amber' : 'red';

  const isRaining = state.weather.some((w) => w.type === 'rain' || w.type === 'storm');
  const umbrellaColors = ['#ef4444', '#38bdf8', '#facc15', '#ec4899', '#a855f7'];

  for (let sum = bounds.minRx + bounds.minRy; sum <= bounds.maxRx + bounds.maxRy; sum++) {
    const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
    const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);
    for (let rx = startRx; rx <= endRx; rx++) {
      const ry = sum - rx;
      const { tx, ty } = unrotateTileIndex(rx, ry, rot);
      const t = state.tiles[ty]?.[tx];
      if (!t) continue;

      const sp = tileToScreenElevated(tx, ty, t.elevation, cam, vw, vh);
      if (sp.x < -tileW || sp.x > vw + tileW || sp.y < -tileH - 25 * z || sp.y > vh + tileH) continue;

      // 1. Industrial / Power Plant wind-curled multi-puff smoke plumes
      if (
        (t.structure === 'factory' || t.structure === 'power_plant' || t.structure === 'forge') &&
        t.buildProgress >= 100 &&
        (!t.multiTileOrigin || (t.multiTileOrigin.x === t.x && t.multiTileOrigin.y === t.y))
      ) {
        for (let p = 0; p < 3; p++) {
          const ph = (((timeSec * 0.45 + p * 0.33 + tx * 0.13) % 1) + 1) % 1;
          const alpha = 0.36 * (1 - ph);
          const puffX = sp.x + 4 * z + ph * 11 * z + Math.sin(timeSec * 1.8 + p) * 2.5 * z;
          const puffY = sp.y - 10 * z - ph * 16 * z;
          ctx.fillStyle = `rgba(215, 222, 232, ${alpha.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(puffX, puffY, Math.max(1, (1.8 + ph * 3.1) * z), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 2. Harbor Gulls near docks / seaports / coasts
      if ((t.structure === 'dock' || t.structure === 'cargo_seaport' || t.structure === 'ferry_terminal') && z >= 0.72 && (tx + ty) % 3 === 0) {
        const ang = timeSec * 1.4 + tx * 0.5;
        const gx = sp.x + Math.cos(ang) * 14 * z;
        const gy = sp.y - 14 * z + Math.sin(ang) * 6 * z;
        const flap = Math.sin(timeSec * 7.5 + ty) * 2 * z;
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
        ctx.lineWidth = Math.max(0.8, 1.1 * z);
        ctx.beginPath();
        ctx.moveTo(gx - 3 * z, gy - flap);
        ctx.lineTo(gx, gy);
        ctx.lineTo(gx + 3 * z, gy - flap);
        ctx.stroke();
      }

      // 3. Synchronized Mast-Arm Traffic Signals at 3/4-way urban intersections
      if (isPavedSignalRoad(t) && !t.isTunnel && !t.tunnelTube && z >= 0.72) {
        const nU0 = isPavedSignalRoad(getViewNeighborTile(state, tx, ty, -1, 0, rot));
        const nU1 = isPavedSignalRoad(getViewNeighborTile(state, tx, ty, 1, 0, rot));
        const nV0 = isPavedSignalRoad(getViewNeighborTile(state, tx, ty, 0, -1, rot));
        const nV1 = isPavedSignalRoad(getViewNeighborTile(state, tx, ty, 0, 1, rot));
        const deg = (nU0 ? 1 : 0) + (nU1 ? 1 : 0) + (nV0 ? 1 : 0) + (nV1 ? 1 : 0);

        if (deg >= 3 && t.structure !== 'roundabout') {
          const postX = sp.x - hw * 0.24;
          const postY = sp.y + hh * 0.76;
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = Math.max(0.8, 1.1 * z);
          ctx.beginPath();
          ctx.moveTo(postX, postY);
          ctx.lineTo(postX, postY - 7.5 * z);
          ctx.lineTo(postX + 4.2 * z, postY - 7.0 * z);
          ctx.stroke();

          const sigColor =
            sigPhaseEW === 'green' ? '#22c55e' : sigPhaseEW === 'amber' ? '#f59e0b' : '#ef4444';
          ctx.fillStyle = sigColor;
          ctx.beginPath();
          ctx.arc(postX + 3.8 * z, postY - 6.8 * z, Math.max(0.9, 1.35 * z), 0, Math.PI * 2);
          ctx.fill();
          if (rig.nightFactor > 0.2) {
            bloom.addBloomGlow(
              postX + 3.8 * z,
              postY - 6.8 * z,
              6.5 * z,
              sigPhaseEW === 'green' ? 'emerald' : sigPhaseEW === 'amber' ? 'amber' : 'red',
              0.42 * rig.nightFactor
            );
            // Warm golden sodium-amber intersection streetlight pool (Plate 4)
            bloom.addBloomGlow(sp.x, sp.y + hh, 15 * z, 'amber', 0.34 * rig.nightFactor);
          }
        }

        // 4. Signal-stopping 4-heading 3D Isometric Vehicles from Sprite Sheet
        const hash = (tx * 73856093) ^ (ty * 19349663);
        const densityMod = (t.trafficLoad ?? 0) >= 35 ? 2 : 3;
        if (Math.abs(hash) % densityMod === 0 && !t.elevatedDeck) {
          const alongU = (nU0 || nU1) && (!(nV0 || nV1) || (hash & 1) === 0);
          const forward = ((hash >> 2) & 1) === 0;
          const stopAtLight = deg >= 3 && (alongU ? sigPhaseEW === 'red' : sigPhaseNS === 'red');
          const tPhase = stopAtLight ? 0.34 : (((timeSec * 0.42 + (Math.abs(hash) % 17) * 0.09) % 1) + 1) % 1;
          const uShift = alongU ? (forward ? tPhase - 0.5 : 0.5 - tPhase) * 0.72 : (forward ? -0.14 : 0.14);
          const vShift = !alongU ? (forward ? tPhase - 0.5 : 0.5 - tPhase) * 0.72 : (forward ? 0.14 : -0.14);

          // 2:1 projection offset centered around tile center (u=0.5+uShift, v=0.5+vShift)
          const vx = sp.x + (uShift - vShift) * hw;
          const vy = sp.y + (1 + uShift + vShift) * hh;
          const heading: CameraRotation = alongU ? (forward ? 0 : 2) : forward ? 1 : 3;

          const era = tileStyleEra(t.structureEra, t.x, t.y);
          let kind: VehicleSpriteKind = SEDAN_KINDS[Math.abs(hash >> 4) % SEDAN_KINDS.length];
          if (t.structureEra <= 2) {
            kind = 'ox_wagon';
          } else if (era >= 5) {
            kind = (hash & 8) !== 0 ? 'mag_shuttle' : kind;
          }
          drawAtlasVehicle(ctx, kind, heading, vx, vy, z, 0.88);

          if (rig.nightFactor > 0.22) {
            const hxOff = (alongU ? 1 : -1) * (forward ? 4.2 : -4.2) * z;
            const hyOff = (forward ? 2.1 : -2.1) * z;
            if (!stopAtLight && z >= 0.72 && era >= 3) {
              ctx.strokeStyle = `rgba(253, 224, 71, ${(0.35 * rig.nightFactor).toFixed(2)})`;
              ctx.lineWidth = Math.max(0.8, 1.15 * z);
              ctx.beginPath();
              ctx.moveTo(vx + hxOff, vy + hyOff);
              ctx.lineTo(vx + hxOff * 2.1, vy + hyOff * 2.1);
              ctx.stroke();
              ctx.strokeStyle = `rgba(239, 68, 68, ${(0.32 * rig.nightFactor).toFixed(2)})`;
              ctx.beginPath();
              ctx.moveTo(vx - hxOff * 0.7, vy - hyOff * 0.7);
              ctx.lineTo(vx - hxOff * 1.9, vy - hyOff * 1.9);
              ctx.stroke();
            }
            bloom.addBloomGlow(vx + hxOff, vy + hyOff, 7.5 * z, 'amber', 0.48 * rig.nightFactor);
            bloom.addBloomGlow(vx - hxOff * 0.8, vy - hyOff * 0.8, 4.5 * z, 'red', 0.32 * rig.nightFactor);
          }
        }
      }

      // 5. Crosswalk-pausing sidewalks pedestrians + rain umbrellas
      if (
        (t.structure === 'road' || t.structure === 'pedestrian_street') &&
        !t.isTunnel &&
        !t.tunnelTube &&
        z >= 0.78 &&
        ((tx * 5 + ty * 11) % 4 === 0 || t.structure === 'pedestrian_street') &&
        rig.nightFactor < 0.72
      ) {
        const st = getEffectiveRoadStyle(t);
        if (st !== 'dirt' && st !== 'highway') {
          const walk = (((timeSec * 0.28 + tx * 0.31 + ty * 0.17) % 1) + 1) % 1;
          const lanePos = walk < 0.5 ? walk * 2 - 0.5 : 1.5 - walk * 2;
          const sideU = (tx + ty + rot) % 2 === 0 ? -0.34 : lanePos * 0.7;
          const sideV = (tx + ty + rot) % 2 === 0 ? lanePos * 0.7 : 0.34;
          const px = sp.x + (sideU - sideV) * hw;
          const py = sp.y + (1 + sideU + sideV) * hh;
          const bob = Math.abs(Math.sin(timeSec * 7.5 + tx)) * 0.6 * z;

          ctx.fillStyle = 'rgba(12, 18, 30, 0.32)';
          ctx.beginPath();
          ctx.ellipse(px, py + 0.4 * z, 0.9 * z, 0.45 * z, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = umbrellaColors[(tx + ty) % umbrellaColors.length];
          ctx.fillRect(px - 0.65 * z, py - 2.1 * z - bob, 1.3 * z, 1.9 * z);
          ctx.fillStyle = '#fde68a';
          ctx.beginPath();
          ctx.arc(px, py - 2.6 * z - bob, Math.max(0.4, 0.65 * z), 0, Math.PI * 2);
          ctx.fill();

          if (isRaining) {
            ctx.fillStyle = umbrellaColors[(tx * 3 + ty) % umbrellaColors.length];
            ctx.beginPath();
            ctx.arc(px, py - 3.3 * z - bob, 1.7 * z, Math.PI, 0);
            ctx.fill();
          }
        }
      }
    }
  }
}

export function getRotatedBoundsForTest(x: number, y: number, rot: CameraRotation): { rx: number; ry: number } {
  return rotateGridCoord(x, y, rot);
}
