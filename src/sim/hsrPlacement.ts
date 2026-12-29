import {
  type CardinalDir8,
  type Coord,
  type CurveTileGeom,
  MAP_SIZE,
  type StructureType,
  type Tile,
  type TransitLine,
  type WorldContext,
} from '../types.ts';
import { TOOL_DEFS, isHsrDeck, isMegaWonder } from './constants.ts';
import { cemeteryKeepReason } from './deathcare.ts';
import { cloneElRailCurveGeom } from './elRailPlacement.ts';

/** Rail stations & hubs that HSR viaduct drags can pass through / connect to directly. */
export const HSR_INLINE_STOPS: ReadonlySet<StructureType> = new Set<StructureType>([
  'grand_central_hall',
  'transit_hub',
  'grand_central',
  'train_station',
  'transit_portal',
]);

export function hsrBlockReason(t: Tile | undefined, civId: number): string | null {
  if (!t) return 'off the map';
  if (t.terrain === 'lava') return 'lava';
  if (t.tunnelTube || t.isTunnel) return 'a tunnel mouth';
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return "another realm's land";
  if (t.historic) return 'a historic landmark';
  if (t.structure === 'highway_ramp' || t.structure === 'highway_interchange' || t.elevatedDeck?.interchangeId !== undefined) {
    return 'a highway ramp or interchange';
  }
  if (t.elevatedDeck && t.elevatedDeck.kind !== 'hsr') {
    return `an existing ${t.elevatedDeck.kind === 'highway' ? 'elevated highway' : 'elevated rail'} deck`;
  }
  if (t.hasOverpass && t.roadStyle === 'highway') return 'an expressway overpass';
  if (t.structure === 'town_hall' || t.structure === 'wonder' || isMegaWonder(t.structure)) {
    return 'a protected landmark';
  }
  return null;
}

export interface HsrDragPlan {
  build: number[];
  existing: number[];
  stops: number;
  blocked: { x: number; y: number; reason: string } | null;
  cost: { wood: number; stone: number; gold: number };
}

/**
 * All-or-nothing validation for High-Speed Bullet Rail (`civ_hsr`) elevated box-girder viaducts.
 * Unlike commuter El-Rail, Bullet Rail spans deep water cleanly on tall Y-piers so lines can reach map edges & rival islands.
 */
export function planHsrDrag(tiles: Tile[][], coords: readonly Coord[], civId: number): HsrDragPlan {
  const build: number[] = [];
  const existing: number[] = [];
  let stops = 0;
  let blocked: HsrDragPlan['blocked'] = null;
  const seen = new Set<string>();

  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    const key = `${c.x},${c.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const t = tiles[c.y]?.[c.x];
    if (t && isHsrDeck(t) && (t.ownerCivId === null || t.ownerCivId === civId)) {
      existing.push(i);
      continue;
    }
    if (t && HSR_INLINE_STOPS.has(t.structure)) {
      stops++;
      continue;
    }
    const reason = hsrBlockReason(t, civId) ?? (cemeteryKeepReason(tiles, t) ? 'a cemetery with burials' : null);
    if (reason) blocked ??= { x: c.x, y: c.y, reason };
    else build.push(i);
  }

  const def = TOOL_DEFS.civ_hsr;
  const n = blocked ? 0 : build.length;
  return {
    build: blocked ? [] : build,
    existing: blocked ? [] : existing,
    stops,
    blocked,
    cost: { wood: n * def.woodCost, stone: n * def.stoneCost, gold: n * def.goldCost },
  };
}

export interface StampHsrDeckOpts {
  roadDir?: CardinalDir8;
  curveGeom?: CurveTileGeom;
  diagEdges?: number;
  level?: 1 | 2 | 3 | 4;
  preserveExistingCurveGeom?: boolean;
}

/** Stamps or updates an HSR elevated box-girder viaduct deck on `t`. */
export function stampHsrDeckTile(t: Tile, civId: number, opts: StampHsrDeckOpts = {}): void {
  const prev = t.elevatedDeck?.kind === 'hsr' ? t.elevatedDeck : undefined;
  if (t.ownerCivId === null && t.elevation > 0) {
    t.ownerCivId = civId;
  }
  if (t.structure === 'none') {
    if (t.terrain === 'forest') t.terrain = 'grass';
    t.zone = 'none';
    t.zoneDensity = 1;
  }
  const mergedDiag = ((prev?.diagEdges ?? 0) | (opts.diagEdges ?? 0)) || undefined;
  const cg =
    opts.curveGeom !== undefined
      ? cloneElRailCurveGeom(opts.curveGeom)
      : opts.preserveExistingCurveGeom && prev?.curveGeom
        ? cloneElRailCurveGeom(prev.curveGeom)
        : undefined;
  t.elevatedDeck = {
    kind: 'hsr',
    roadDir: opts.roadDir ?? prev?.roadDir,
    level: opts.level ?? prev?.level ?? 1,
    ...(cg ? { curveGeom: cg } : {}),
    ...(mergedDiag ? { diagEdges: mergedDiag } : {}),
  };
}

const CARDINAL_4: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function isHsrTraversable(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.elevatedDeck?.kind === 'hsr') return true;
  if (t.buildProgress >= 80 && HSR_INLINE_STOPS.has(t.structure)) return true;
  if (t.tunnelTube?.kind === 'rail') return true;
  return false;
}

function isHsrStationTile(t: Tile | undefined, civId: number): boolean {
  return Boolean(
    t &&
      t.ownerCivId === civId &&
      t.buildProgress >= 80 &&
      (t.structure === 'grand_central_hall' ||
        t.structure === 'transit_hub' ||
        t.structure === 'grand_central' ||
        t.structure === 'train_station')
  );
}

function isHsrBorderOrRivalLink(tiles: Tile[][], t: Tile, civId: number): boolean {
  if (t.elevatedDeck?.kind !== 'hsr') return false;
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  if (t.x === 0 || t.y === 0 || t.x === w - 1 || t.y === h - 1) return true;
  for (const [dx, dy] of CARDINAL_4) {
    const nt = tiles[t.y + dy]?.[t.x + dx];
    if (nt && nt.ownerCivId !== null && nt.ownerCivId !== civId && isHsrTraversable(nt)) {
      return true;
    }
  }
  return false;
}

/**
 * Discovers connected HSR corridors linking downtown stations (`grand_central_hall`, `grand_central`,
 * `train_station`) to other HSR stations, map edges, or rival-border HSR lines, and creates/refreshes
 * automatic `'hsr'` TransitLines (never overwriting player-customized lines).
 */
export function computeAutoHsrLines(
  ctx: WorldContext,
  customLinesOverride?: readonly TransitLine[],
  /** Every owned tile in row-major order, for a caller that already holds them (saves a walk over the whole map). */
  ownedTiles?: readonly Tile[]
): { lines: TransitLine[]; borderHsrLinksByCiv: Map<number, number> } {
  const tiles = ctx.tiles;
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const borderHsrLinksByCiv = new Map<number, number>();
  if (h === 0 || w === 0) return { lines: [], borderHsrLinksByCiv };
  const refLines = customLinesOverride ?? ctx.transitLines;

  // Collect stations & border/rival HSR anchors per civ
  const stationsByCiv = new Map<number, Tile[]>();
  const collect = (t: Tile): void => {
    if (!t || t.ownerCivId === null) return;
    if (isHsrStationTile(t, t.ownerCivId)) {
      // Multi-tile stations register once at their origin
      if (t.multiTileOrigin && (t.multiTileOrigin.x !== t.x || t.multiTileOrigin.y !== t.y)) return;
      let list = stationsByCiv.get(t.ownerCivId);
      if (!list) {
        list = [];
        stationsByCiv.set(t.ownerCivId, list);
      }
      list.push(t);
    }
    if (isHsrBorderOrRivalLink(tiles, t, t.ownerCivId)) {
      borderHsrLinksByCiv.set(t.ownerCivId, (borderHsrLinksByCiv.get(t.ownerCivId) ?? 0) + 1);
    }
  };
  if (ownedTiles) ownedTiles.forEach(collect);
  else for (const row of tiles) row.forEach(collect);

  const desiredAutoLines: TransitLine[] = [];
  const seenPairs = new Set<string>();

  for (const [civId, stations] of stationsByCiv.entries()) {
    for (const stTile of stations) {
      // Check if this station actually touches HSR viaduct (within its footprint + 1-tile perimeter)
      const mw = stTile.multiTileSize?.w ?? (stTile.structure === 'grand_central' ? 2 : 1);
      const mh = stTile.multiTileSize?.h ?? (stTile.structure === 'grand_central' ? 2 : 1);
      const seeds: Coord[] = [];
      for (let dy = -1; dy <= mh; dy++) {
        for (let dx = -1; dx <= mw; dx++) {
          const nx = stTile.x + dx;
          const ny = stTile.y + dy;
          const nt = tiles[ny]?.[nx];
          if (!nt) continue;
          if (nt.elevatedDeck?.kind === 'hsr') {
            seeds.push({ x: nx, y: ny });
          }
        }
      }
      if (seeds.length === 0) continue;

      // BFS along traversable HSR corridor
      const parent = new Map<number, number>();
      const q: number[] = [];
      const startKey = stTile.y * MAP_SIZE + stTile.x;
      parent.set(startKey, -1);
      for (const sd of seeds) {
        const sk = sd.y * MAP_SIZE + sd.x;
        if (!parent.has(sk)) {
          parent.set(sk, startKey);
          q.push(sk);
        }
      }
      let head = 0;
      const targets: Array<{ coord: Coord; isBorder: boolean }> = [];
      while (head < q.length && q.length < 1800) {
        const cur = q[head++];
        const cx = cur % MAP_SIZE;
        const cy = Math.floor(cur / MAP_SIZE);
        const ct = tiles[cy]?.[cx];
        if (!ct) continue;

        if (isHsrBorderOrRivalLink(tiles, ct, civId)) {
          targets.push({ coord: { x: cx, y: cy }, isBorder: true });
        } else if (isHsrStationTile(ct, civId)) {
          const ox = ct.multiTileOrigin?.x ?? cx;
          const oy = ct.multiTileOrigin?.y ?? cy;
          if (ox !== stTile.x || oy !== stTile.y) {
            targets.push({ coord: { x: cx, y: cy }, isBorder: false });
          }
        }

        for (const [dx, dy] of CARDINAL_4) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nk = ny * MAP_SIZE + nx;
          if (parent.has(nk)) continue;
          const nt = tiles[ny]?.[nx];
          if (isHsrTraversable(nt)) {
            parent.set(nk, cur);
            q.push(nk);
          }
        }
      }

      for (const tgt of targets) {
        const aKey = `${stTile.x},${stTile.y}`;
        const bKey = `${tgt.coord.x},${tgt.coord.y}`;
        const pairKey = aKey < bKey ? `${civId}:${aKey}:${bKey}` : `${civId}:${bKey}:${aKey}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        // Reconstruct path
        const path: Coord[] = [];
        let curKey = tgt.coord.y * MAP_SIZE + tgt.coord.x;
        let guard = 0;
        while (curKey !== -1 && guard++ < 512) {
          path.push({ x: curKey % MAP_SIZE, y: Math.floor(curKey / MAP_SIZE) });
          curKey = parent.get(curKey) ?? -1;
        }
        path.reverse();
        if (path.length < 3) continue;

        const hasManual = refLines.some(
          (l) =>
            l.customEdited &&
            l.mode === 'hsr' &&
            l.civId === civId &&
            ((l.from.x === stTile.x && l.from.y === stTile.y && l.to.x === tgt.coord.x && l.to.y === tgt.coord.y) ||
              (l.to.x === stTile.x && l.to.y === stTile.y && l.from.x === tgt.coord.x && l.from.y === tgt.coord.y))
        );
        if (hasManual) continue;

        desiredAutoLines.push({
          id: `auto_hsr_${civId}_${stTile.x}_${stTile.y}_${tgt.coord.x}_${tgt.coord.y}`,
          civId,
          name: tgt.isBorder ? 'Shinkansen Regional Express' : 'Bullet Rail Express',
          color: '#0284c7',
          from: { x: stTile.x, y: stTile.y },
          to: { x: tgt.coord.x, y: tgt.coord.y },
          mode: 'hsr',
          serviceKind: 'express',
          fleetSize: Math.min(4, Math.max(1, Math.floor(path.length / 10))),
          capacityLevel: 2,
          fareTier: 'standard',
          riders: Math.max(24, Math.round(42 + path.length * 2.4)),
          path,
          stops: [{ x: stTile.x, y: stTile.y }, { x: tgt.coord.x, y: tgt.coord.y }],
        });
      }
    }
  }

  return { lines: desiredAutoLines, borderHsrLinksByCiv };
}

/**
 * Discovers connected HSR corridors linking downtown stations (`grand_central_hall`, `grand_central`,
 * `train_station`) to other HSR stations, map edges, or rival-border HSR lines, and creates/refreshes
 * automatic `'hsr'` TransitLines (never overwriting player-customized lines).
 */
export function syncAutoHsrLines(ctx: WorldContext): { changed: boolean; borderHsrLinksByCiv: Map<number, number> } {
  const { lines: desiredAutoLines, borderHsrLinksByCiv } = computeAutoHsrLines(ctx);

  // Merge: keep non-auto-hsr lines (and custom hsr lines), replace auto_hsr_* lines deterministically
  const prevNonAuto = ctx.transitLines.filter((l) => !l.id.startsWith('auto_hsr_'));
  const prevAuto = ctx.transitLines.filter((l) => l.id.startsWith('auto_hsr_'));
  const nextLines = [...prevNonAuto, ...desiredAutoLines];

  const changed =
    prevAuto.length !== desiredAutoLines.length ||
    desiredAutoLines.some((d, idx) => prevAuto[idx]?.id !== d.id || prevAuto[idx]?.path?.length !== d.path?.length);
  if (changed) {
    ctx.transitLines = nextLines;
    ctx.transitLinesVersion = (ctx.transitLinesVersion ?? 0) + 1;
  }

  return { changed, borderHsrLinksByCiv };
}

export function hsrLandMarkBlockingCheck(t: Tile | undefined): boolean {
  return Boolean(t && (isMegaWonder(t.structure) || t.historic));
}
