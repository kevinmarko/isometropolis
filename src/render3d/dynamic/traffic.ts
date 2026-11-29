/**
 * Road, elevated highway, bridge, ramp, cloverleaf, switchback, and OD-flow traffic
 * simulation & emission for DynamicLayer3D. Zero per-frame heap allocations in update().
 */
import { CardinalDir8, MAP_SIZE, Tile } from '../../types.ts';
import type { WorldState } from '../../sim/engine.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { HIGHWAY_DECK_H, hash01 } from '../coords3d.ts';
import { getCloverleafPaths } from '../roads/splines.ts';
import { isOverpassTile, overpassCrossMask } from '../roads/overpassGeometry.ts';
import { P } from '../buildings/kit.ts';
import { ArchetypeId, DIR8_VEC, DynamicEmitter, LayerHint } from './types.ts';
import {
  HeightSample,
  SplinePath,
  buildFilletedSpline,
  buildSignalMask,
  clamp,
  getRightHandLaneOffset,
  isTrafficAxisGreen,
  sampleWorldHeight,
} from './paths.ts';

interface RoadStream {
  spline: SplinePath;
  layerHint: LayerHint;
  laneSlot: number; // 0 or 1
  baseSpeed: number; // tiles/sec
  isHighway: boolean;
  isDirt: boolean;
  isBusTram: boolean;
  isCloverleaf: boolean;
  isOneWay: boolean;
  isRamp: boolean;
  laneOffsetOverride?: number;
}

interface RoadAgent {
  streamIdx: number;
  s: number; // current arc length along spline
  dir: 1 | -1; // +1 forward, -1 backward (for 2-way surface roads)
  speed: number;
  maxSpeed: number;
  archetype: ArchetypeId;
  tintHex: number;
  laneSlot: number;
  isFastTrail: boolean;
}

const SEDAN_COLORS = [
  0xb5453a, // brick red
  0xe9e4d8, // ivory
  0x35527f, // denim
  0x59616b, // graphite
  0x3f7a5c, // sage green
  0xd9a13a, // mustard
  0x7d3b3b, // wine
  0x5d93b8, // sky
  0xf0efe9, // white
  0x8b6b4a, // tan
];

const BRIGHT_COLORS = [0xd8322a, 0xf2c230, 0x1fa89a, 0x2f6fd6, 0xe0552a];

const VAN_COLORS = [0xf3f1ea, 0xd5dbe2, 0x4a7fb5, 0x4f9a7a, 0xd9a13a];
const TRUCK_COLORS = [0xb5453a, 0x3f68a5, 0xeeece5, 0x3f8a6a, 0xc98a3a];

function isSurfaceDriveable(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.structure === 'road' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'pedestrian_street' ||
    t.structure === 'gate'
  );
}

/**
 * Street traffic passes UNDER an expressway overpass at grade: the overpass tile is a highway-style tile, but the street
 * runs through it on the cross axis. True when overpass tile (tx, ty) has street on both sides along the horizontal
 * (east-west) or vertical run.
 */
export function streetPassesUnder(tiles: Tile[][], tx: number, ty: number, horizontal: boolean): boolean {
  const m = overpassCrossMask(tiles, tx, ty);
  return horizontal ? (m & 10) === 10 : (m & 5) === 5;
}

export class TrafficManager {
  private streams: RoadStream[] = [];
  private agents: RoadAgent[] = [];
  private signalMask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  private lastStateRef: WorldState | null = null;
  private lastTilesRef: unknown = null;
  private lastDirtyVersion = -1;
  private lastOdCount = -1;

  // Reusable scratch buffers (zero per-frame allocations)
  private readonly sampleOut = new Float64Array(6);
  private readonly trailSampleOut = new Float64Array(6);
  private readonly trailPts = new Float32Array(9 * 3);
  private readonly heightScratch: HeightSample = { y: 0, hidden: false };

  public invalidate(): void {
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
  }

  public dispose(): void {
    this.streams.length = 0;
    this.agents.length = 0;
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
  }

  private rebuildIfNeeded(state: WorldState, mesh: TerrainMeshCache): void {
    const odCount = state.odFlowIndex ? state.odFlowIndex.size : 0;
    if (
      this.lastStateRef === state &&
      this.lastTilesRef === state.tiles &&
      this.lastDirtyVersion === state.renderDirtyVersion &&
      this.lastOdCount === odCount
    ) {
      return;
    }
    this.lastStateRef = state;
    this.lastTilesRef = state.tiles;
    this.lastDirtyVersion = state.renderDirtyVersion;
    this.lastOdCount = odCount;

    const tiles = state.tiles;
    buildSignalMask(tiles, this.signalMask);
    this.streams.length = 0;
    this.agents.length = 0;

    // Per elevated 4x4 interchange (keyed by origin): flyover axis taken from getCloverleafPaths (the origin tile's
    // direction) and whether a core highway adjoins its flyover columns/rows. Filled in step 1; only interchanges whose
    // corridor continues take part in the step-2 corridor walk (isolated ones get the standalone fallback streams).
    const interchangeInfo = new Map<number, { ns: boolean; continues: boolean }>();

    // Helper for 4x4 elevated interchanges: maps the two central flyover carriageway columns/rows to their directional
    // CardinalDir8 (e.g. col ox+1 = SB 4, col ox+2 = NB 0) so highway corridors walk straight through without popping.
    const interchangeFlyoverDir = (t: Tile | undefined, tx: number, ty: number): CardinalDir8 | undefined => {
      if (!t || t.structure !== 'highway_interchange') return undefined;
      const ox = t.multiTileOrigin?.x ?? tx;
      const oy = t.multiTileOrigin?.y ?? ty;
      const info = interchangeInfo.get(oy * MAP_SIZE + ox);
      if (!info || !info.continues) return undefined;
      if (info.ns) {
        if (tx === ox + 1) return 4;
        if (tx === ox + 2) return 0;
        return undefined;
      }
      if (ty === oy + 2) return 2;
      if (ty === oy + 1) return 6;
      return undefined;
    };

    const isCoreHwyTile = (tx: number, ty: number): boolean => {
      const t = tiles[ty]?.[tx];
      if (!t || t.structure === 'highway_interchange') return false;
      return (
        (t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp) ||
        (t.tunnelTube?.kind === 'road' && t.tunnelTube.roadStyle === 'highway') ||
        (t.structure === 'bridge' && t.roadStyle === 'highway') ||
        (t.structure === 'road' && t.roadStyle === 'highway')
      );
    };

    // Track perimeter slip connectors by their entry point so adjacent highway_ramp tiles merge into one smooth spline
    const pendingSlipByEntry: Array<{ entryX: number; entryZ: number; pts: Array<[number, number, number]>; claimed: boolean }> = [];

    // 1. Extract 4x4 / 3x3 Cloverleaf interchanges using M1's exact getCloverleafPaths()
    const seenClover = new Set<string>();
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = tiles[y][x];
        if (t.structure !== 'highway_interchange') continue;
        const ox = t.multiTileOrigin?.x ?? x;
        const oy = t.multiTileOrigin?.y ?? y;
        const key = `${ox},${oy}`;
        if (seenClover.has(key)) continue;
        seenClover.add(key);

        const cp = getCloverleafPaths(t, mesh, tiles);
        const yUpper = cp.baseY + HIGHWAY_DECK_H;
        const fcx = ox + cp.w * 0.5;
        const fcz = oy + cp.h * 0.5;

        if (cp.atGrade) {
          // Ground-expressway interchange: one carriageway each way along the sloped flyover and along the lower road
          for (const deck of [cp.upperDeck, cp.lowerDeck]) {
            const upper = deck === cp.upperDeck;
            for (const pts of [deck, [...deck].reverse()]) {
              this.streams.push({
                spline: new SplinePath(
                  pts.map((p) => p[0]),
                  pts.map((p) => p[1]),
                  pts.map((p) => p[2]),
                  false
                ),
                layerHint: upper ? 'elevated' : 'surface',
                laneSlot: 1,
                baseSpeed: upper ? 2.3 : 1.9,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
                laneOffsetOverride: 0.16,
              });
            }
          }
        } else {
          // Only emit standalone upperDeck fallback streams when an elevated interchange is isolated from highway corridors
          const corridorContinues =
            cp.w >= 4 &&
            cp.h >= 4 &&
            (cp.upperAxis === 'NS'
              ? isCoreHwyTile(ox + 1, oy - 1) ||
                isCoreHwyTile(ox + 2, oy - 1) ||
                isCoreHwyTile(ox + 1, oy + cp.h) ||
                isCoreHwyTile(ox + 2, oy + cp.h)
              : isCoreHwyTile(ox - 1, oy + 1) ||
                isCoreHwyTile(ox - 1, oy + 2) ||
                isCoreHwyTile(ox + cp.w, oy + 1) ||
                isCoreHwyTile(ox + cp.w, oy + 2));

          interchangeInfo.set(oy * MAP_SIZE + ox, { ns: cp.upperAxis === 'NS', continues: corridorContinues });

          if (!corridorContinues) {
            if (cp.upperAxis === 'NS') {
              const halfSep = cp.w >= 4 ? 0.5 : 0;
              this.streams.push({
                spline: new SplinePath([fcx - halfSep, fcx - halfSep], [yUpper, yUpper], [oy - 0.1, oy + cp.h + 0.1], false),
                layerHint: 'elevated',
                laneSlot: 0,
                baseSpeed: 2.3,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
              });
              this.streams.push({
                spline: new SplinePath([fcx + halfSep, fcx + halfSep], [yUpper, yUpper], [oy + cp.h + 0.1, oy - 0.1], false),
                layerHint: 'elevated',
                laneSlot: 1,
                baseSpeed: 2.3,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
              });
            } else {
              const halfSep = cp.h >= 4 ? 0.5 : 0;
              this.streams.push({
                spline: new SplinePath([ox - 0.1, ox + cp.w + 0.1], [yUpper, yUpper], [fcz + halfSep, fcz + halfSep], false),
                layerHint: 'elevated',
                laneSlot: 1,
                baseSpeed: 2.3,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
              });
              this.streams.push({
                spline: new SplinePath([ox + cp.w + 0.1, ox - 0.1], [yUpper, yUpper], [fcz - halfSep, fcz - halfSep], false),
                layerHint: 'elevated',
                laneSlot: 0,
                baseSpeed: 2.3,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
              });
            }
          }

          // Lower cross deck: follow cp.lowerDeck directly (aligned to actual crossing street, stopping before buildings)
          if (cp.lowerDeck.length >= 2) {
            const p0 = cp.lowerDeck[0];
            const pN = cp.lowerDeck[cp.lowerDeck.length - 1];
            const dlx = pN[0] - p0[0];
            const dlz = pN[2] - p0[2];
            const dl = Math.hypot(dlx, dlz) || 1;
            const ux = dlx / dl;
            const uz = dlz / dl;
            const extStart = cp.lowerCapStart ? 0 : 0.1;
            const extEnd = cp.lowerCapEnd ? 0 : 0.1;
            const a: [number, number, number] = [p0[0] - ux * extStart, p0[1], p0[2] - uz * extStart];
            const b: [number, number, number] = [pN[0] + ux * extEnd, pN[1], pN[2] + uz * extEnd];
            for (const [sPt, ePt] of [
              [a, b],
              [b, a],
            ] as const) {
              this.streams.push({
                spline: new SplinePath([sPt[0], ePt[0]], [sPt[1], ePt[1]], [sPt[2], ePt[2]], false),
                layerHint: 'surface',
                laneSlot: 1,
                baseSpeed: 1.9,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
                laneOffsetOverride: 0.16,
              });
            }
          }
        }

        // Banked cloverleaf loop ramps from M1 getCloverleafPaths() (single-lane deck: center on spline)
        for (const loopPts of cp.loops) {
          if (loopPts.length < 3) continue;
          const xs = loopPts.map((p) => p[0]);
          const ys = loopPts.map((p) => p[1]);
          const zs = loopPts.map((p) => p[2]);
          this.streams.push({
            spline: new SplinePath(xs, ys, zs, false),
            layerHint: 'elevated',
            laneSlot: 1,
            baseSpeed: 1.55,
            isHighway: true,
            isDirt: false,
            isBusTram: false,
            isCloverleaf: true,
            isOneWay: false,
            isRamp: false,
            laneOffsetOverride: 0,
          });
        }

        // Register slip connectors so adjacent highway_ramp tiles concatenate seamlessly onto them
        for (const slipPts of cp.slipConnectors) {
          if (slipPts.length < 2) continue;
          pendingSlipByEntry.push({
            entryX: slipPts[0][0],
            entryZ: slipPts[0][2],
            pts: slipPts.map((p) => [p[0], p[1], p[2]]),
            claimed: false,
          });
        }
      }
    }

    // 2. Extract 2-wide elevated highway corridors + 4x4 interchange flyovers + 2x2 corner elbows + tunnels + bridges
    const visitedHwy = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const isHwyNode = (tx: number, ty: number): boolean => {
      const t = tiles[ty]?.[tx];
      if (!t) return false;
      if (interchangeFlyoverDir(t, tx, ty) !== undefined) return true;
      return isCoreHwyTile(tx, ty);
    };
    const isElevHwyOnly = (t: Tile | undefined): boolean =>
      Boolean(
        t &&
          t.elevatedDeck?.kind === 'highway' &&
          !t.elevatedDeck.isRamp &&
          t.structure !== 'highway_interchange'
      );
    const isElevOrBridgeHwy = (t: Tile | undefined): boolean =>
      Boolean(
        isElevHwyOnly(t) ||
          (t?.structure === 'bridge' &&
            (t.bridgeKind === 'suspension' || t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated'))
      );

    interface CornerElbow {
      bx: number;
      bz: number;
      hasN: boolean;
      hasE: boolean;
      hasS: boolean;
      hasW: boolean;
    }
    const cornerTileMap = new Map<number, CornerElbow>();
    for (let cy = 0; cy < MAP_SIZE - 1; cy++) {
      for (let cx = 0; cx < MAP_SIZE - 1; cx++) {
        if (
          !isElevHwyOnly(tiles[cy]?.[cx]) ||
          !isElevHwyOnly(tiles[cy]?.[cx + 1]) ||
          !isElevHwyOnly(tiles[cy + 1]?.[cx]) ||
          !isElevHwyOnly(tiles[cy + 1]?.[cx + 1])
        ) {
          continue;
        }
        const hasN = isElevOrBridgeHwy(tiles[cy - 1]?.[cx]) && isElevOrBridgeHwy(tiles[cy - 1]?.[cx + 1]);
        const hasS = isElevOrBridgeHwy(tiles[cy + 2]?.[cx]) && isElevOrBridgeHwy(tiles[cy + 2]?.[cx + 1]);
        const hasW = isElevOrBridgeHwy(tiles[cy]?.[cx - 1]) && isElevOrBridgeHwy(tiles[cy + 1]?.[cx - 1]);
        const hasE = isElevOrBridgeHwy(tiles[cy]?.[cx + 2]) && isElevOrBridgeHwy(tiles[cy + 1]?.[cx + 2]);
        if (hasN !== hasS && hasE !== hasW) {
          const elbow: CornerElbow = { bx: cx, bz: cy, hasN, hasE, hasS, hasW };
          cornerTileMap.set(cy * MAP_SIZE + cx, elbow);
          cornerTileMap.set(cy * MAP_SIZE + cx + 1, elbow);
          cornerTileMap.set((cy + 1) * MAP_SIZE + cx, elbow);
          cornerTileMap.set((cy + 1) * MAP_SIZE + cx + 1, elbow);
        }
      }
    }

    const hwyDirOf = (tx: number, ty: number): CardinalDir8 | undefined => {
      const t = tiles[ty]?.[tx];
      if (!t) return undefined;
      const icD = interchangeFlyoverDir(t, tx, ty);
      if (icD !== undefined) return icD;
      return t.elevatedDeck?.roadDir ?? t.tunnelTube?.roadDir ?? t.roadDir;
    };

    const stepElbowForward = (
      ex: number,
      ey: number,
      curDir: CardinalDir8,
      sx: number,
      sz: number,
      elbow: CornerElbow
    ): { outX: number; outY: number; outDir: CardinalDir8; arcPts: Array<readonly [number, number]> } | null => {
      const pivX = elbow.hasE ? elbow.bx + 2 : elbow.bx;
      const pivZ = elbow.hasS ? elbow.bz + 2 : elbow.bz;
      const signX = elbow.hasE ? -1 : 1;
      const signZ = elbow.hasS ? -1 : 1;
      let r: number;
      let outX: number;
      let outY: number;
      let outDir: CardinalDir8;
      let a0: number;
      let a1: number;

      if (sx === 0) {
        // Entering from N/S leg across z = pivZ
        if (sz !== (elbow.hasN ? 1 : -1)) return null;
        r = Math.abs(ex + 0.5 - pivX);
        outX = elbow.hasE ? elbow.bx + 2 : elbow.bx - 1;
        outY = Math.floor(pivZ + signZ * r);
        outDir = elbow.hasE ? 2 : 6;
        a0 = Math.atan2(0, ex + 0.5 - pivX);
        a1 = Math.atan2(signZ * r, 0);
      } else {
        // Entering from E/W leg across x = pivX
        if (sx !== (elbow.hasE ? -1 : 1)) return null;
        r = Math.abs(ey + 0.5 - pivZ);
        outX = Math.floor(pivX + signX * r);
        outY = elbow.hasS ? elbow.bz + 2 : elbow.bz - 1;
        outDir = elbow.hasS ? 4 : 0;
        a0 = Math.atan2(ey + 0.5 - pivZ, 0);
        a1 = Math.atan2(0, signX * r);
      }
      if (!isHwyNode(outX, outY) || cornerTileMap.has(outY * MAP_SIZE + outX)) return null;
      const actualOutDir = hwyDirOf(outX, outY);
      if (actualOutDir !== undefined && actualOutDir !== outDir) return null;

      let dA = a1 - a0;
      while (dA > Math.PI) dA -= Math.PI * 2;
      while (dA < -Math.PI) dA += Math.PI * 2;
      const segs = 8;
      const arcPts: Array<readonly [number, number]> = [];
      for (let i = 0; i <= segs; i++) {
        const a = a0 + dA * (i / segs);
        arcPts.push([pivX + Math.cos(a) * r, pivZ + Math.sin(a) * r]);
      }
      void curDir;
      return { outX, outY, outDir, arcPts };
    };

    const stepElbowBackward = (
      cx: number,
      cy: number,
      sx: number,
      sz: number,
      elbow: CornerElbow
    ): { inX: number; inY: number; inDir: CardinalDir8 } | null => {
      const pivX = elbow.hasE ? elbow.bx + 2 : elbow.bx;
      const pivZ = elbow.hasS ? elbow.bz + 2 : elbow.bz;
      const signX = elbow.hasE ? -1 : 1;
      const signZ = elbow.hasS ? -1 : 1;
      let inX: number;
      let inY: number;
      let inDir: CardinalDir8;

      if (sx === 0) {
        // On N/S leg heading away from elbow (backwards enters elbow at z = pivZ)
        if (sz !== (elbow.hasN ? -1 : 1)) return null;
        const r = Math.abs(cx + 0.5 - pivX);
        inX = elbow.hasE ? elbow.bx + 2 : elbow.bx - 1;
        inY = Math.floor(pivZ + signZ * r);
        inDir = elbow.hasE ? 6 : 2;
      } else {
        // On E/W leg heading away from elbow (backwards enters elbow at x = pivX)
        if (sx !== (elbow.hasE ? 1 : -1)) return null;
        const r = Math.abs(cy + 0.5 - pivZ);
        inX = Math.floor(pivX + signX * r);
        inY = elbow.hasS ? elbow.bz + 2 : elbow.bz - 1;
        inDir = elbow.hasS ? 0 : 4;
      }
      if (!isHwyNode(inX, inY) || cornerTileMap.has(inY * MAP_SIZE + inX)) return null;
      const actualInDir = hwyDirOf(inX, inY);
      if (actualInDir !== undefined && actualInDir !== inDir) return null;
      return { inX, inY, inDir };
    };

    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const idx = y * MAP_SIZE + x;
        if (visitedHwy[idx] || cornerTileMap.has(idx) || !isHwyNode(x, y)) continue;
        let curDir = hwyDirOf(x, y);
        if (curDir === undefined) continue;
        let sx = Math.round(DIR8_VEC[curDir][0]);
        let sz = Math.round(DIR8_VEC[curDir][1]);
        if (sx === 0 && sz === 0) continue;

        // Walk backward to start of run (including across any 2x2 corner elbow)
        let cx = x;
        let cy = y;
        let backGuard = 0;
        while (backGuard++ < MAP_SIZE * 2) {
          const px = cx - sx;
          const py = cy - sz;
          if (px < 0 || px >= MAP_SIZE || py < 0 || py >= MAP_SIZE) break;
          const pIdx = py * MAP_SIZE + px;
          const elbow = cornerTileMap.get(pIdx);
          if (elbow) {
            const back = stepElbowBackward(cx, cy, sx, sz, elbow);
            if (!back || visitedHwy[back.inY * MAP_SIZE + back.inX]) break;
            cx = back.inX;
            cy = back.inY;
            curDir = back.inDir;
            sx = Math.round(DIR8_VEC[curDir][0]);
            sz = Math.round(DIR8_VEC[curDir][1]);
            continue;
          }
          const pDir = hwyDirOf(px, py);
          if (!isHwyNode(px, py) || visitedHwy[pIdx] || pDir !== curDir) break;
          cx = px;
          cy = py;
        }

        const pts: Array<readonly [number, number]> = [];
        let ex = cx;
        let ey = cy;
        let guard = 0;
        while (ex >= 0 && ex < MAP_SIZE && ey >= 0 && ey < MAP_SIZE && guard++ < MAP_SIZE * 2) {
          const eIdx = ey * MAP_SIZE + ex;
          if (visitedHwy[eIdx] || cornerTileMap.has(eIdx) || !isHwyNode(ex, ey)) break;
          const cDir = hwyDirOf(ex, ey);
          if (cDir !== undefined && cDir !== curDir) break;
          visitedHwy[eIdx] = 1;
          pts.push([ex + 0.5, ey + 0.5]);

          const nx = ex + sx;
          const ny = ey + sz;
          if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) break;
          const nElbow = cornerTileMap.get(ny * MAP_SIZE + nx);
          if (nElbow) {
            const fwd = stepElbowForward(ex, ey, curDir, sx, sz, nElbow);
            if (!fwd || visitedHwy[fwd.outY * MAP_SIZE + fwd.outX]) break;
            for (const ap of fwd.arcPts) pts.push(ap);
            ex = fwd.outX;
            ey = fwd.outY;
            curDir = fwd.outDir;
            sx = Math.round(DIR8_VEC[curDir][0]);
            sz = Math.round(DIR8_VEC[curDir][1]);
            continue;
          }
          ex = nx;
          ey = ny;
        }

        if (pts.length >= 2) {
          const hasElev = pts.some(([px, pz]) => {
            const tx = clamp(Math.floor(px), 0, MAP_SIZE - 1);
            const ty = clamp(Math.floor(pz), 0, MAP_SIZE - 1);
            return !!tiles[ty]?.[tx]?.elevatedDeck;
          });
          const hint: LayerHint = hasElev ? 'elevated' : 'surface';
          const spl = buildFilletedSpline(pts, mesh, tiles, hint, false, 0.25);
          // Populate both fast and slow lanes inside directional 2-wide carriageway
          for (let lane = 0; lane < 2; lane++) {
            this.streams.push({
              spline: spl,
              layerHint: hint,
              laneSlot: lane,
              baseSpeed: lane === 0 ? 2.45 : 2.05,
              isHighway: true,
              isDirt: false,
              isBusTram: false,
              isCloverleaf: false,
              isOneWay: false,
              isRamp: false,
            });
          }
        }
      }
    }

    // 3. Extract highway ramps (connect surface road <-> ramp <-> interchange slip connector / elevated carriageway)
    for (let y = 1; y < MAP_SIZE - 1; y++) {
      for (let x = 1; x < MAP_SIZE - 1; x++) {
        const t = tiles[y][x];
        if (t.structure !== 'highway_ramp' && !t.elevatedDeck?.isRamp) continue;
        if (t.elevatedDeck?.kind === 'el_rail') continue; // AD9 el-rail ramps carry trains, not cars
        const dir = (t.elevatedDeck?.rampConnectDir ?? t.roadDir ?? 2) as CardinalDir8;
        const [dx, dz] = DIR8_VEC[dir];
        const sx = Math.round(dx);
        const sz = Math.round(dz);
        const highEdgeX = x + 0.5 + sx * 0.5;
        const highEdgeZ = y + 0.5 + sz * 0.5;

        // Check if this perimeter ramp feeds directly into a 4x4 interchange slip connector
        const matchedSlip = pendingSlipByEntry.find(
          (sl) => !sl.claimed && Math.hypot(sl.entryX - highEdgeX, sl.entryZ - highEdgeZ) < 0.2
        );
        if (matchedSlip) {
          matchedSlip.claimed = true;
          const rampOffs = [-0.62, -0.48, -0.25, 0, 0.25, 0.45];
          const xs: number[] = [];
          const ys: number[] = [];
          const zs: number[] = [];
          const hs: HeightSample = { y: 0, hidden: false };
          for (const off of rampOffs) {
            const px = x + 0.5 + sx * off;
            const pz = y + 0.5 + sz * off;
            sampleWorldHeight(mesh, tiles, px, pz, 'elevated', hs);
            xs.push(px);
            ys.push(hs.y);
            zs.push(pz);
          }
          for (let k = 1; k < matchedSlip.pts.length; k++) {
            xs.push(matchedSlip.pts[k][0]);
            ys.push(matchedSlip.pts[k][1]);
            zs.push(matchedSlip.pts[k][2]);
          }
          this.streams.push({
            spline: new SplinePath(xs, ys, zs, false),
            layerHint: 'elevated',
            laneSlot: 1,
            baseSpeed: 1.55,
            isHighway: true,
            isDirt: false,
            isBusTram: false,
            isCloverleaf: true,
            isOneWay: false,
            isRamp: true,
            laneOffsetOverride: 0,
          });
          continue;
        }

        const highT = tiles[y + sz]?.[x + sx];
        const oppDir = ((dir + 4) % 8) as CardinalDir8;
        const highDir = highT ? hwyDirOf(x + sx, y + sz) : undefined;
        const isOffRamp = highDir !== undefined && highDir === oppDir;
        const baseOffsets = [-0.65, -0.49, -0.25, 0, 0.25, 0.49, 0.65];
        const offsets = isOffRamp ? [...baseOffsets].reverse() : baseOffsets;
        const pts: Array<readonly [number, number]> = offsets.map((off) => [
          x + sx * off + 0.5,
          y + sz * off + 0.5,
        ]);
        this.streams.push({
          spline: buildFilletedSpline(pts, mesh, tiles, 'elevated', false, 0.2),
          layerHint: 'elevated',
          laneSlot: 1,
          baseSpeed: 1.5,
          isHighway: true,
          isDirt: false,
          isBusTram: false,
          isCloverleaf: false,
          isOneWay: false,
          isRamp: true,
          laneOffsetOverride: 0,
        });
      }
    }

    for (const sl of pendingSlipByEntry) {
      if (sl.claimed) continue;
      this.streams.push({
        spline: new SplinePath(
          sl.pts.map((p) => p[0]),
          sl.pts.map((p) => p[1]),
          sl.pts.map((p) => p[2]),
          false
        ),
        layerHint: 'elevated',
        laneSlot: 1,
        baseSpeed: 1.5,
        isHighway: true,
        isDirt: false,
        isBusTram: false,
        isCloverleaf: true,
        isOneWay: false,
        isRamp: false,
        laneOffsetOverride: 0,
      });
    }

    // 4. Extract OD flows from state.odFlowIndex (road vehicle modes on 2-way surface roads only)
    const isOdSurfaceRoadTile = (t: Tile | undefined): boolean => {
      if (!t || !isSurfaceDriveable(t)) return false;
      if (t.elevatedDeck) return false;
      if (
        t.roadStyle === 'highway' ||
        t.roadStyle === 'highway_elevated' ||
        t.roadStyle === 'one_way' ||
        t.bridgeKind === 'suspension'
      ) {
        return false;
      }
      if (t.isTunnel || t.tunnelTube) return false;
      return true;
    };

    const seenOd = new Set<string>();
    if (state.odFlowIndex) {
      state.odFlowIndex.forEach((flows) => {
        for (const flow of flows) {
          if (
            flow.primaryMode !== 'car' &&
            flow.primaryMode !== 'highway' &&
            flow.primaryMode !== 'park_and_ride'
          ) {
            continue;
          }
          if (flow.path.length < 3) continue;

          // Split OD polyline into contiguous surface 2-way road sub-chains (len >= 3),
          // skipping highway_interchange, highway_ramp, elevatedDeck, highway, and one_way segments
          // since steps 1, 2, 3, and 5 already generate accurate directional traffic there.
          let segStart = -1;
          for (let i = 0; i <= flow.path.length; i++) {
            const c = i < flow.path.length ? flow.path[i] : undefined;
            const tile = c ? tiles[c.y]?.[c.x] : undefined;
            // A car on a street that goes under an expressway overpass carries straight through the overpass tile
            let underOverpass = false;
            if (c && i > 0 && i < flow.path.length - 1 && isOverpassTile(tile)) {
              const pv = flow.path[i - 1];
              const nx = flow.path[i + 1];
              const horiz = pv.y === c.y && nx.y === c.y && pv.x !== nx.x;
              const vert = pv.x === c.x && nx.x === c.x && pv.y !== nx.y;
              underOverpass =
                (horiz || vert) &&
                streetPassesUnder(tiles, c.x, c.y, horiz) &&
                isOdSurfaceRoadTile(tiles[pv.y]?.[pv.x]) &&
                isOdSurfaceRoadTile(tiles[nx.y]?.[nx.x]);
            }
            if (isOdSurfaceRoadTile(tile) || underOverpass) {
              if (segStart < 0) segStart = i;
            } else if (segStart >= 0) {
              const segLen = i - segStart;
              if (segLen >= 3) {
                const first = flow.path[segStart];
                const last = flow.path[i - 1];
                const key = `${first.x},${first.y}->${last.x},${last.y}`;
                if (!seenOd.has(key)) {
                  seenOd.add(key);
                  const pts: Array<readonly [number, number]> = [];
                  for (let k = segStart; k < i; k++) {
                    pts.push([flow.path[k].x + 0.5, flow.path[k].y + 0.5]);
                  }
                  const spl = buildFilletedSpline(pts, mesh, tiles, 'surface', false, 0.28, undefined, true);
                  if (spl.totalLen > 1.5) {
                    this.streams.push({
                      spline: spl,
                      layerHint: 'surface',
                      laneSlot: 1,
                      baseSpeed: 1.15,
                      isHighway: false,
                      isDirt: false,
                      isBusTram: false,
                      isCloverleaf: false,
                      isOneWay: false,
                      isRamp: false,
                    });
                  }
                }
              }
              segStart = -1;
            }
          }
        }
      });
    }

    // 5. Extract horizontal & vertical surface road runs (bridges, avenues, streets, one-ways, bus_tram)
    const usedHoriz = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const usedVert = new Uint8Array(MAP_SIZE * MAP_SIZE);

    for (let y = 0; y < MAP_SIZE; y++) {
      let x = 0;
      while (x < MAP_SIZE) {
        const t = tiles[y][x];
        if (
          isSurfaceDriveable(t) &&
          t.roadStyle !== 'dirt' &&
          t.roadStyle !== 'highway' &&
          !t.isTunnel &&
          !t.tunnelTube &&
          !usedHoriz[y * MAP_SIZE + x]
        ) {
          const startOneWay = t.roadStyle === 'one_way' && (t.roadDir === 2 || t.roadDir === 6);
          const pts: Array<readonly [number, number]> = [];
          let busTramCount = 0;
          let ex = x;
          while (ex < MAP_SIZE) {
            const ct = tiles[y][ex];
            if (
              !isSurfaceDriveable(ct) ||
              ct.roadStyle === 'dirt' ||
              (ct.roadStyle === 'highway' && !streetPassesUnder(tiles, ex, y, true)) ||
              ct.isTunnel ||
              ct.tunnelTube
            ) {
              break;
            }
            const ctOneWay = ct.roadStyle === 'one_way' && (ct.roadDir === 2 || ct.roadDir === 6);
            if (ctOneWay !== startOneWay) break;
            if (startOneWay && ct.roadDir !== t.roadDir) break;
            usedHoriz[y * MAP_SIZE + ex] = 1;
            if (ct.roadStyle === 'bus_tram') busTramCount++;
            pts.push([ex + 0.5, y + 0.5]);
            ex++;
          }
          // A run never ends inside an overpass: the street has to come out the other side
          while (pts.length > 0 && isOverpassTile(tiles[y]?.[Math.floor(pts[pts.length - 1][0])])) pts.pop();
          if (pts.length >= 3) {
            if (startOneWay && t.roadDir === 6) pts.reverse();
            this.streams.push({
              spline: buildFilletedSpline(pts, mesh, tiles, 'surface', false, 0.25, undefined, true),
              layerHint: 'surface',
              laneSlot: 1,
              baseSpeed: 1.05,
              isHighway: false,
              isDirt: false,
              isBusTram: busTramCount > pts.length * 0.4,
              isCloverleaf: false,
              isOneWay: startOneWay,
              isRamp: false,
            });
          }
          x = ex;
        } else {
          x++;
        }
      }
    }

    for (let x = 0; x < MAP_SIZE; x++) {
      let y = 0;
      while (y < MAP_SIZE) {
        const t = tiles[y][x];
        if (
          isSurfaceDriveable(t) &&
          t.roadStyle !== 'dirt' &&
          t.roadStyle !== 'highway' &&
          !t.isTunnel &&
          !t.tunnelTube &&
          !usedVert[y * MAP_SIZE + x]
        ) {
          const startOneWay = t.roadStyle === 'one_way' && (t.roadDir === 0 || t.roadDir === 4);
          const pts: Array<readonly [number, number]> = [];
          let ex = y;
          while (ex < MAP_SIZE) {
            const ct = tiles[ex][x];
            if (
              !isSurfaceDriveable(ct) ||
              ct.roadStyle === 'dirt' ||
              (ct.roadStyle === 'highway' && !streetPassesUnder(tiles, x, ex, false)) ||
              ct.isTunnel ||
              ct.tunnelTube
            ) {
              break;
            }
            const ctOneWay = ct.roadStyle === 'one_way' && (ct.roadDir === 0 || ct.roadDir === 4);
            if (ctOneWay !== startOneWay) break;
            if (startOneWay && ct.roadDir !== t.roadDir) break;
            usedVert[ex * MAP_SIZE + x] = 1;
            pts.push([x + 0.5, ex + 0.5]);
            ex++;
          }
          while (pts.length > 0 && isOverpassTile(tiles[Math.floor(pts[pts.length - 1][1])]?.[x])) pts.pop();
          if (pts.length >= 3) {
            if (startOneWay && t.roadDir === 0) pts.reverse();
            this.streams.push({
              spline: buildFilletedSpline(pts, mesh, tiles, 'surface', false, 0.25, undefined, true),
              layerHint: 'surface',
              laneSlot: 1,
              baseSpeed: 1.05,
              isHighway: false,
              isDirt: false,
              isBusTram: false,
              isCloverleaf: false,
              isOneWay: startOneWay,
              isRamp: false,
            });
          }
          y = ex;
        } else {
          y++;
        }
      }
    }

    // 6. Extract connected dirt switchbacks & ridge roads
    const usedDirt = new Uint8Array(MAP_SIZE * MAP_SIZE);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = tiles[y][x];
        if (usedDirt[y * MAP_SIZE + x] || t.structure !== 'road' || t.roadStyle !== 'dirt') continue;
        // Trace chain from an endpoint if possible
        const chain: Array<readonly [number, number]> = [];
        let cx = x;
        let cy = y;
        let guard = 0;
        while (guard++ < 200) {
          usedDirt[cy * MAP_SIZE + cx] = 1;
          chain.push([cx + 0.5, cy + 0.5]);
          let nx = -1;
          let ny = -1;
          const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
          for (const [ox, oy] of dirs) {
            const tx = cx + ox;
            const ty = cy + oy;
            if (tx < 0 || tx >= MAP_SIZE || ty < 0 || ty >= MAP_SIZE) continue;
            if (usedDirt[ty * MAP_SIZE + tx]) continue;
            const nt = tiles[ty][tx];
            if (nt.structure === 'road' && nt.roadStyle === 'dirt') {
              nx = tx;
              ny = ty;
              break;
            }
          }
          if (nx < 0) break;
          cx = nx;
          cy = ny;
        }
        if (chain.length >= 3) {
          this.streams.push({
            spline: buildFilletedSpline(chain, mesh, tiles, 'surface', false, 0.3),
            layerHint: 'surface',
            laneSlot: 1,
            baseSpeed: 0.6,
            isHighway: false,
            isDirt: true,
            isBusTram: false,
            isCloverleaf: false,
            isOneWay: false,
            isRamp: false,
          });
        }
      }
    }

    // 7. Seed deterministic RoadAgents across streams
    const era = Math.max(1, ...state.civs.map((c) => c.era));
    for (let si = 0; si < this.streams.length; si++) {
      const st = this.streams[si];
      const len = st.spline.totalLen;
      if (len < 1.2) continue;

      const count = st.isCloverleaf
        ? st.spline.closed
          ? 2
          : 2
        : st.isHighway
          ? clamp(Math.floor(len / 2.6), 2, 8)
          : st.isDirt
            ? clamp(Math.floor(len / 7.5), 1, 3)
            : clamp(Math.floor(len / 4.2), 1, 6);

      for (let k = 0; k < count; k++) {
        if (this.agents.length >= 600) break;
        const h = hash01(si * 37 + k, k * 19, 1337);
        const h2 = hash01(k * 53 + si, si * 11, 4242);
        let archetype: ArchetypeId = 'sedan';
        let tintHex = SEDAN_COLORS[Math.floor(h2 * SEDAN_COLORS.length) % SEDAN_COLORS.length];

        if (st.isDirt || era <= 2) {
          archetype = era <= 2 ? 'cart' : h < 0.4 ? 'cart' : h < 0.75 ? 'van' : 'sedan';
          if (archetype === 'cart') tintHex = 0xfef3c7;
          else if (archetype === 'van') tintHex = VAN_COLORS[Math.floor(h2 * VAN_COLORS.length)];
        } else if (st.isBusTram && k === 0 && !st.isHighway) {
          archetype = 'bus';
          tintHex = 0x0284c7;
        } else {
          if (h < 0.56) {
            archetype = 'sedan';
            if (hash01(si * 7 + k * 3, k + 5, 9091) < 0.38) {
              tintHex = BRIGHT_COLORS[Math.floor(h2 * BRIGHT_COLORS.length) % BRIGHT_COLORS.length];
            }
          } else if (h < 0.74) {
            archetype = 'taxi';
            tintHex = 0xe2b23a;
          } else if (h < 0.88) {
            archetype = 'van';
            tintHex = VAN_COLORS[Math.floor(h2 * VAN_COLORS.length)];
          } else {
            archetype = 'truck';
            tintHex = TRUCK_COLORS[Math.floor(h2 * TRUCK_COLORS.length)];
          }
        }

        const twoWay = !st.isHighway && !st.isCloverleaf && !st.isOneWay;
        const dir: 1 | -1 = twoWay && k % 2 === 1 ? -1 : 1;
        const maxSpeed = st.baseSpeed * (0.88 + h * 0.28);
        const seedS = ((k + 0.3 + h * 0.4) / count) * len;
        if (st.layerHint === 'surface' && !st.isHighway && !st.isDirt) {
          st.spline.sampleAt(seedS, this.sampleOut);
          const stx = clamp(Math.floor(this.sampleOut[0]), 0, MAP_SIZE - 1);
          const sty = clamp(Math.floor(this.sampleOut[2]), 0, MAP_SIZE - 1);
          const spawnTile = tiles[sty]?.[stx];
          if (spawnTile?.structure === 'drawbridge' && spawnTile.drawbridgeOpen) {
            continue;
          }
        }

        this.agents.push({
          streamIdx: si,
          s: seedS,
          dir,
          speed: maxSpeed,
          maxSpeed,
          archetype,
          tintHex,
          laneSlot: st.isOneWay ? k % 2 : st.laneSlot,
          isFastTrail: archetype === 'sedan' || archetype === 'taxi' || st.isHighway,
        });
      }
    }
  }

  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter
  ): void {
    this.rebuildIfNeeded(state, mesh);
    const tiles = state.tiles;
    const cullR2 = cullR <= 0 ? -1 : cullR * cullR;
    const drawTrails = nightFactor > 0.15;
    const stepDt = clamp(dt, 0, 0.1);

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const st = this.streams[a.streamIdx];
      const spl = st.spline;
      if (spl.totalLen <= 0.1) continue;

      // Advance position along spline
      spl.sampleAt(a.s, this.sampleOut);
      let wx = this.sampleOut[0];
      let wy = this.sampleOut[1];
      let wz = this.sampleOut[2];
      let dx = this.sampleOut[3] * a.dir;
      let dy = this.sampleOut[4] * a.dir;
      let dz = this.sampleOut[5] * a.dir;

      const tx = clamp(Math.floor(wx), 0, MAP_SIZE - 1);
      const ty = clamp(Math.floor(wz), 0, MAP_SIZE - 1);
      const curTile = tiles[ty]?.[tx];

      // Check traffic signal & open drawbridge stop conditions on surface roads
      let shouldStop = false;
      const onOpenDrawbridge = curTile?.structure === 'drawbridge' && curTile.drawbridgeOpen;
      if (st.layerHint === 'surface' && !st.isHighway && !st.isDirt) {
        // Look slightly ahead along path for red traffic light or open drawbridge (clear span if already on it)
        const lookS = a.s + a.dir * 0.42;
        if (lookS >= 0 && lookS <= spl.totalLen) {
          spl.sampleAt(lookS, this.trailSampleOut);
          const ax = clamp(Math.floor(this.trailSampleOut[0]), 0, MAP_SIZE - 1);
          const az = clamp(Math.floor(this.trailSampleOut[2]), 0, MAP_SIZE - 1);
          const aheadTile = tiles[az]?.[ax];
          if (!onOpenDrawbridge && aheadTile?.structure === 'drawbridge' && aheadTile.drawbridgeOpen) {
            shouldStop = true;
          } else if (this.signalMask[az * MAP_SIZE + ax] === 1 && (ax !== tx || az !== ty)) {
            const isEW = Math.abs(dx) > Math.abs(dz);
            if (!isTrafficAxisGreen(timeSec, isEW)) {
              const distToCenter = Math.hypot(ax + 0.5 - wx, az + 0.5 - wz);
              if (distToCenter >= 0.42 && distToCenter <= 0.86) {
                shouldStop = true;
              }
            }
          }
        }
      }

      if (shouldStop) {
        a.speed = Math.max(0, a.speed - stepDt * 3.6);
      } else {
        a.speed = Math.min(a.maxSpeed, a.speed + stepDt * 2.4);
      }

      a.s += a.dir * a.speed * stepDt;
      if (spl.closed) {
        a.s = ((a.s % spl.totalLen) + spl.totalLen) % spl.totalLen;
      } else if (a.dir > 0 && a.s >= spl.totalLen) {
        a.s = a.s - spl.totalLen;
      } else if (a.dir < 0 && a.s <= 0) {
        a.s = spl.totalLen + a.s;
      }

      // Cull outside view radius
      const ddx = wx - targetX;
      const ddz = wz - targetZ;
      if (ddx * ddx + ddz * ddz > cullR2) continue;

      // Apply right-hand drive lane offset + roundabout orbit
      let laneOff =
        st.laneOffsetOverride !== undefined
          ? st.laneOffsetOverride
          : getRightHandLaneOffset(curTile, st.layerHint, a.laneSlot);
      if (curTile?.structure === 'roundabout' && st.layerHint === 'surface') {
        const rxC = wx - (tx + 0.5);
        const rzC = wz - (ty + 0.5);
        const rDist = Math.hypot(rxC, rzC);
        if (rDist < 0.44) {
          // Orbit counter-clockwise on roundabout ring radius 0.30
          const ang = Math.atan2(rzC, rxC) - a.dir * 0.25;
          wx = tx + 0.5 + Math.cos(ang) * 0.3;
          wz = ty + 0.5 + Math.sin(ang) * 0.3;
          dx = Math.sin(ang) * a.dir;
          dz = -Math.cos(ang) * a.dir;
          laneOff = 0;
        }
      }

      const hLen = Math.hypot(dx, dz) || 1;
      const rx = -dz / hLen;
      const rz = dx / hLen;
      const px = wx + rx * laneOff;
      const pz = wz + rz * laneOff;

      // Re-sample exact height & tunnel visibility at lane-offset position
      if (!st.isCloverleaf) {
        sampleWorldHeight(mesh, tiles, px, pz, st.layerHint, this.heightScratch, !st.isHighway);
        if (this.heightScratch.hidden) continue;
        wy = this.heightScratch.y;
      }

      emitter.emitVehicle(a.archetype, px, wy, pz, dx, dy, dz, a.tintHex, 1);

      // Curved golden-white/amber night light trails behind moving vehicles (nightFactor > 0.15)
      if (drawTrails && a.isFastTrail && a.speed > 0.4) {
        const trailLen = clamp(0.85 + a.speed * 0.45, 0.95, 1.85);
        const segStep = trailLen / 8;
        let validPts = 0;
        for (let k = 0; k < 9; k++) {
          let ts = a.s - a.dir * k * segStep;
          let clampedEnd = false;
          if (spl.closed) {
            ts = ((ts % spl.totalLen) + spl.totalLen) % spl.totalLen;
          } else if (ts <= 0) {
            ts = 0;
            clampedEnd = true;
          } else if (ts >= spl.totalLen) {
            ts = spl.totalLen;
            clampedEnd = true;
          }
          spl.sampleAt(ts, this.trailSampleOut);
          const tdx = this.trailSampleOut[3] * a.dir;
          const tdz = this.trailSampleOut[5] * a.dir;
          const tHLen = Math.hypot(tdx, tdz) || 1;
          const trx = -tdz / tHLen;
          const trz = tdx / tHLen;
          const tpx = this.trailSampleOut[0] + trx * laneOff;
          const tpz = this.trailSampleOut[2] + trz * laneOff;
          let tpy = this.trailSampleOut[1];
          if (!st.isCloverleaf) {
            sampleWorldHeight(mesh, tiles, tpx, tpz, st.layerHint, this.heightScratch, !st.isHighway);
            if (this.heightScratch.hidden) break;
            tpy = this.heightScratch.y;
          }
          this.trailPts[validPts * 3] = tpx;
          this.trailPts[validPts * 3 + 1] = tpy + 0.022;
          this.trailPts[validPts * 3 + 2] = tpz;
          validPts++;
          if (clampedEnd) break;
        }
        if (validPts >= 2) {
          // Warm golden-white headlight / amber light trail matching ref4_night_station.jpg
          const r = a.archetype === 'taxi' ? 2.65 : 2.35;
          const g = a.archetype === 'taxi' ? 1.92 : 1.65;
          const b = a.archetype === 'taxi' ? 0.62 : 0.72;
          emitter.emitTrailFromPoints(this.trailPts, validPts, r, g, b, st.isHighway ? 0.056 : 0.048);
        }
      }
    }
  }
}

export { P };
