/**
 * Extracted edit-scope coordinate collection and tunnel tidying helpers from engine.ts.
 */
import type { WorldState } from '../engine.ts';
const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
const isBeachPaintTool = (tool: ToolId): boolean => tool === 'paint_beach';

export interface EditScopeHost {
  withTwinRamps: (coords: Coord[]) => Coord[];
}
import { resolveDecreeStructureInWorld, getBoundingRectInWorld, type ToolPreviewHost } from '../world/toolPreview.ts';
import {
  landfillFootprint,
} from '../utilities/waste.ts';
import { requiresRoadConnection } from '../citySystems.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getFixedMultiTileDims, getMultiTileSize, isMultiTile2x2, isSizableDecreeTool } from '../constants.ts';
import { stepToCardinalDir8, tunnelPortalOutDir } from '../roadPlanner.ts';
import { skybridgeLinks } from '../cleanTech/skybridge.ts';
import { partnerOffsetFor } from '../highwayBuild.ts';
import { brushScope, isSculptTool } from '../terraformBrushes.ts';
import { Coord, CorridorDragPlan, MAP_SIZE, ToolId } from '../../types.ts';

export function collectEditScopeCoordsInWorld(
  world: WorldState,
  host: EditScopeHost,
    tool: ToolId,
    coords: Coord[],
    plan?: CorridorDragPlan
  ): number[] | undefined {
    const def = TOOL_DEFS[tool];
    // [feat-worldgen-terraform] A sculpt brush can only change its footprint and the ring around it: scope the undo to that.
    if (def && (isSculptTool(tool) || isBeachPaintTool(tool))) return brushScope(coords.map((c) => c.y * MAP_SIZE + c.x));
    // [/feat-worldgen-terraform]
    if (
      !def ||
      def.category === 'terraform' ||
      def.category === 'blessing' ||
      def.category === 'wrath' ||
      tool === 'civ_el_rail' ||
      tool === 'civ_outpost'
    ) {
      return undefined;
    }

    const scope: number[] = [];
    const seen = new Uint8Array(MAP_SIZE * MAP_SIZE);
    let aborted = false;
    const addPacked = (x: number, y: number): void => {
      if (aborted || !inBounds(x, y)) return;
      const p = y * MAP_SIZE + x;
      if (!seen[p]) {
        seen[p] = 1;
        scope.push(p);
        if (scope.length > 8192) aborted = true;
      }
    };
    let elVisited: Uint8Array | null = null;
    let elComponentCount = 0;
    const sbList = skybridgeLinks(world);
    const sbPartners = new Map<number, number[]>();
    for (let i = 0; i < sbList.length; i++) {
      const l = sbList[i];
      const a = l.ay * MAP_SIZE + l.ax;
      const b = l.by * MAP_SIZE + l.bx;
      const arrA = sbPartners.get(a);
      if (arrA) arrA.push(b);
      else sbPartners.set(a, [b]);
      const arrB = sbPartners.get(b);
      if (arrB) arrB.push(a);
      else sbPartners.set(b, [a]);
    }
    const visitedSky = new Set<number>();
    const collectElRailBox = (bx0: number, by0: number, bx1: number, by1: number): void => {
      if (aborted) return;
      const lx0 = Math.max(0, bx0);
      const ly0 = Math.max(0, by0);
      const lx1 = Math.min(MAP_SIZE - 1, bx1);
      const ly1 = Math.min(MAP_SIZE - 1, by1);
      let q: number[] | null = null;
      for (let y = ly0; y <= ly1; y++) {
        const row = world.tiles[y];
        for (let x = lx0; x <= lx1; x++) {
          if (row[x].elevatedDeck?.kind === 'el_rail') {
            if (!elVisited) elVisited = new Uint8Array(MAP_SIZE * MAP_SIZE);
            const p = y * MAP_SIZE + x;
            if (!elVisited[p]) {
              elVisited[p] = 1;
              (q ??= []).push(p);
            }
          }
        }
      }
      if (!q) return;
      while (q.length > 0 && !aborted) {
        const p = q.pop()!;
        elComponentCount++;
        if (elComponentCount > 512) {
          aborted = true;
          return;
        }
        const ex = p % MAP_SIZE;
        const ey = (p - ex) / MAP_SIZE;
        addPacked(ex, ey);
        // Ground rail_track within +/-2 cardinally can receive or lose a ground-origin ramp
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
          for (let k = 1; k <= 2; k++) {
            const gx = ex + k * dx;
            const gy = ey + k * dy;
            if (!inBounds(gx, gy)) break;
            const gt = world.tiles[gy][gx];
            if (gt.structure === 'rail_track' || gt.elevatedDeck?.kind === 'el_rail') {
              addPacked(gx, gy);
            }
          }
        }
        // Coupled el_rail tiles within Manhattan distance <= 4 share the same ramp-planning component
        for (let dy = -4; dy <= 4; dy++) {
          const ny = ey + dy;
          if (ny < 0 || ny >= MAP_SIZE) continue;
          const maxDx = 4 - Math.abs(dy);
          const row = world.tiles[ny];
          for (let dx = -maxDx; dx <= maxDx; dx++) {
            const nx = ex + dx;
            if (nx < 0 || nx >= MAP_SIZE) continue;
            if (row[nx].elevatedDeck?.kind === 'el_rail') {
              const np = ny * MAP_SIZE + nx;
              if (!elVisited![np]) {
                elVisited![np] = 1;
                q.push(np);
              }
            }
          }
        }
      }
    };
    const collectElRailAround = (cx: number, cy: number): void => {
      collectElRailBox(cx - 4, cy - 4, cx + 4, cy + 4);
    };
    const addBox = (x0: number, y0: number, x1: number, y1: number): void => {
      if (aborted) return;
      const lx0 = Math.max(0, x0);
      const ly0 = Math.max(0, y0);
      const lx1 = Math.min(MAP_SIZE - 1, x1);
      const ly1 = Math.min(MAP_SIZE - 1, y1);
      for (let y = ly0; y <= ly1 && !aborted; y++) {
        for (let x = lx0; x <= lx1 && !aborted; x++) {
          addPacked(x, y);
        }
      }
    };
    const includeSkyPartners = (px: number, py: number): void => {
      if (aborted || sbPartners.size === 0) return;
      const pt = world.tiles[py]?.[px];
      if (!pt) return;
      const pKey = (pt.multiTileOrigin?.y ?? py) * MAP_SIZE + (pt.multiTileOrigin?.x ?? px);
      const partners = sbPartners.get(pKey);
      if (!partners || visitedSky.has(pKey)) return;
      visitedSky.add(pKey);
      for (let i = 0; i < partners.length; i++) {
        const bp = partners[i];
        if (visitedSky.has(bp)) continue;
        visitedSky.add(bp);
        const bx = bp % MAP_SIZE;
        const by = (bp - bx) / MAP_SIZE;
        addTileAndTerr(bx, by, 1);
      }
    };
    const addTileAndTerr = (x: number, y: number, newRad: number): void => {
      if (aborted || !inBounds(x, y)) return;
      const t = world.tiles[y]?.[x];
      if (!t) return;
      if (t.multiTileOrigin) {
        const ox = t.multiTileOrigin.x;
        const oy = t.multiTileOrigin.y;
        const origin = world.tiles[oy]?.[ox] ?? t;
        const { w, h } = getMultiTileSize(origin);
        for (let dy = 0; dy < h && !aborted; dy++) {
          for (let dx = 0; dx < w && !aborted; dx++) {
            const cell = world.tiles[oy + dy]?.[ox + dx];
            const cellRad =
              cell && cell.structure !== 'none' && cell.structure !== 'ruins'
                ? STRUCTURE_DEFS[cell.structure].territoryRadius
                : cell && cell.zone !== 'none'
                  ? 2
                  : 0;
            const cr = Math.max(newRad, cellRad);
            addBox(ox + dx - cr, oy + dy - cr, ox + dx + cr, oy + dy + cr);
            collectElRailAround(ox + dx, oy + dy);
          }
        }
        includeSkyPartners(ox, oy);
        return;
      }
      const oldRad =
        t.structure !== 'none' && t.structure !== 'ruins'
          ? STRUCTURE_DEFS[t.structure].territoryRadius
          : t.zone !== 'none'
            ? 2
            : 0;
      const r = Math.max(newRad, oldRad);
      addBox(x - r, y - r, x + r, y + r);
      includeSkyPartners(x, y);
    };

    if (plan) {
      const isHwy2 = plan.mode === 'highway_2wide' || tool === 'civ_highway';
      if (isHwy2) {
        for (const c of plan.coords) {
          const dir = plan.dirByKey.get(`${c.x},${c.y}`) ?? 2;
          const pOff = partnerOffsetFor(dir);
          addBox(c.x - 2, c.y - 2, c.x + 2, c.y + 2);
          addBox(c.x + pOff.x - 2, c.y + pOff.y - 2, c.x + pOff.x + 2, c.y + pOff.y + 2);
          addTileAndTerr(c.x, c.y, 2);
          addTileAndTerr(c.x + pOff.x, c.y + pOff.y, 2);
          collectElRailAround(c.x, c.y);
          collectElRailAround(c.x + pOff.x, c.y + pOff.y);
        }
        for (const bore of plan.tunnelBores) {
          const pOff: Coord = bore.axis === 'NS' ? { x: 1, y: 0 } : { x: 0, y: 1 };
          for (const pt of [bore.entry, ...bore.interior, bore.exit]) {
            addTileAndTerr(pt.x, pt.y, 2);
            addTileAndTerr(pt.x + pOff.x, pt.y + pOff.y, 2);
            collectElRailAround(pt.x, pt.y);
            collectElRailAround(pt.x + pOff.x, pt.y + pOff.y);
          }
        }
        return aborted ? undefined : scope;
      }
      const groundHwy = (tool === 'civ_road') && world.activeRoadStyle === 'highway';
      const newRad = world.activeBridgeKind === 'drawbridge' && plan.bridgeSpans.length > 0 ? 2 : 1;
      const extraPad = groundHwy ? 7 : 0;
      for (const c of plan.coords) {
        addTileAndTerr(c.x, c.y, newRad + extraPad);
        if (groundHwy) collectElRailBox(c.x - 7, c.y - 7, c.x + 7, c.y + 7);
        else collectElRailAround(c.x, c.y);
      }
      for (const span of plan.bridgeSpans) {
        for (const c of span.coords) {
          addTileAndTerr(c.x, c.y, newRad + extraPad);
          collectElRailAround(c.x, c.y);
        }
      }
      for (const bore of plan.tunnelBores) {
        for (const pt of [bore.entry, ...bore.interior, bore.exit]) {
          addTileAndTerr(pt.x, pt.y, newRad + extraPad);
          collectElRailAround(pt.x, pt.y);
        }
      }
      return aborted ? undefined : scope;
    }

    if (tool === 'smite_clear') {
      const seenBores = new Set<number>();
      for (const c of coords) {
        const t = world.tiles[c.y]?.[c.x];
        if (!t) continue;
        addTileAndTerr(c.x, c.y, 0);
        collectElRailAround(c.x, c.y);
        for (let i = 0; i < sbList.length; i++) {
          const sl = sbList[i];
          const onSpan =
            sl.axis === 'EW'
              ? c.y === sl.ay && c.x >= Math.min(sl.ax, sl.bx) && c.x <= Math.max(sl.ax, sl.bx)
              : c.x === sl.ax && c.y >= Math.min(sl.ay, sl.by) && c.y <= Math.max(sl.ay, sl.by);
          if (onSpan) {
            addTileAndTerr(sl.ax, sl.ay, 1);
            addTileAndTerr(sl.bx, sl.by, 1);
          }
        }
        if (t.elevatedDeck) {
          const pOff = partnerOffsetFor(t.elevatedDeck.roadDir ?? 2);
          addTileAndTerr(c.x + pOff.x, c.y + pOff.y, 1);
          addTileAndTerr(c.x - pOff.x, c.y - pOff.y, 1);
          collectElRailAround(c.x + pOff.x, c.y + pOff.y);
          collectElRailAround(c.x - pOff.x, c.y - pOff.y);
        }
        if (t.tunnelTube && !seenBores.has(t.tunnelTube.groupId)) {
          const gid = t.tunnelTube.groupId;
          seenBores.add(gid);
          const q: Coord[] = [{ x: c.x, y: c.y }];
          const qSeen = new Set<number>([c.y * MAP_SIZE + c.x]);
          while (q.length > 0 && !aborted) {
            const cur = q.pop()!;
            addTileAndTerr(cur.x, cur.y, 1);
            collectElRailAround(cur.x, cur.y);
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const nx = cur.x + dx;
                const ny = cur.y + dy;
                if (!inBounds(nx, ny)) continue;
                const np = ny * MAP_SIZE + nx;
                if (qSeen.has(np)) continue;
                if (world.tiles[ny][nx].tunnelTube?.groupId === gid) {
                  qSeen.add(np);
                  q.push({ x: nx, y: ny });
                }
              }
            }
          }
        }
        const fp = landfillFootprint(world.tiles, t);
        if (fp) {
          for (let dy = 0; dy < fp.h; dy++) {
            for (let dx = 0; dx < fp.w; dx++) {
              addTileAndTerr(fp.ox + dx, fp.oy + dy, STRUCTURE_DEFS.landfill.territoryRadius);
              collectElRailAround(fp.ox + dx, fp.oy + dy);
            }
          }
        }
      }
      return aborted ? undefined : scope;
    }

    if (tool === 'zone_res' || tool === 'zone_com' || tool === 'zone_ind' || tool === 'zone_mixed') {
      let minX = MAP_SIZE;
      let maxX = -1;
      let minY = MAP_SIZE;
      let maxY = -1;
      for (const c of coords) {
        if (c.x < minX) minX = c.x;
        if (c.x > maxX) maxX = c.x;
        if (c.y < minY) minY = c.y;
        if (c.y > maxY) maxY = c.y;
        addTileAndTerr(c.x, c.y, 2);
        collectElRailAround(c.x, c.y);
      }
      if (world.autoZoneGridRoads && maxX - minX + 1 >= 5 && maxY - minY + 1 >= 5) {
        addBox(minX - 21, minY - 21, maxX + 21, maxY + 21);
        collectElRailBox(minX - 25, minY - 25, maxX + 25, maxY + 25);
      }
      return aborted ? undefined : scope;
    }

    if (tool === 'paint_district' || tool === 'erase_district' || tool === 'zone_dezone') {
      for (const c of coords) addTileAndTerr(c.x, c.y, tool === 'zone_dezone' ? 2 : 0);
      return aborted ? undefined : scope;
    }

    if (tool === 'civ_highway_ramp') {
      const twinCoords = host.withTwinRamps(coords);
      for (const c of twinCoords) {
        addTileAndTerr(c.x, c.y, 1);
        collectElRailAround(c.x, c.y);
      }
      return aborted ? undefined : scope;
    }

    if (tool === 'civ_highway' || tool === 'civ_sunken_highway') {
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        const next = coords[i + 1];
        const prev = coords[i - 1];
        const dir = next
          ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
          : prev
            ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
            : 2;
        const pOff = partnerOffsetFor(dir);
        addTileAndTerr(c.x, c.y, 2);
        addTileAndTerr(c.x + pOff.x, c.y + pOff.y, 2);
        collectElRailAround(c.x, c.y);
        collectElRailAround(c.x + pOff.x, c.y + pOff.y);
      }
      return aborted ? undefined : scope;
    }

    const sampleTile = world.tiles[coords[0].y]?.[coords[0].x];
    const sampleSt = sampleTile ? resolveDecreeStructureInWorld(world as unknown as ToolPreviewHost, tool, sampleTile) : 'none';
    const sampleEffRot =
      sampleTile && sampleSt !== 'none'
        ? world.getEffectiveDecreeRotation(sampleSt, sampleTile.x, sampleTile.y, 1, 1)
        : world.activeDecreeRotation;
    const fixedDims = getFixedMultiTileDims(sampleSt, sampleEffRot);
    const interchangeSz = tool === 'civ_interchange_clover' ? 4 : tool === 'civ_interchange_t' ? 3 : null;
    if (
      interchangeSz !== null ||
      fixedDims !== null ||
      isMultiTile2x2(sampleSt) ||
      (isSizableDecreeTool(tool) && coords.length >= 2)
    ) {
      let effectiveCoords = coords;
      if (fixedDims && coords.length === 1) {
        effectiveCoords = [];
        for (let dy = 0; dy < fixedDims.h; dy++) {
          for (let dx = 0; dx < fixedDims.w; dx++) {
            if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
              effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
            }
          }
        }
      } else if (isMultiTile2x2(sampleSt) && coords.length === 1) {
        effectiveCoords = [];
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
              effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
            }
          }
        }
      } else if (interchangeSz && coords.length === 1) {
        effectiveCoords = [];
        for (let dy = 0; dy < interchangeSz; dy++) {
          for (let dx = 0; dx < interchangeSz; dx++) {
            if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
              effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
            }
          }
        }
      }
      const { ox, oy, mw, mh } = getBoundingRectInWorld(world as unknown as ToolPreviewHost, effectiveCoords);
      const origin = world.tiles[oy]?.[ox];
      let st = origin ? resolveDecreeStructureInWorld(world as unknown as ToolPreviewHost, tool, origin) : sampleSt;
      if (tool === 'civ_market' && effectiveCoords.length >= 2) st = 'market';
      const rad = st !== 'none' ? STRUCTURE_DEFS[st].territoryRadius : 1;
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          addTileAndTerr(ox + dx, oy + dy, rad);
          collectElRailAround(ox + dx, oy + dy);
        }
      }
      if (world.autoZoneGridRoads) {
        addBox(ox - 21, oy - 21, ox + mw + 20, oy + mh + 20);
        collectElRailBox(ox - 25, oy - 25, ox + mw + 24, oy + mh + 24);
      }
      return aborted ? undefined : scope;
    }

    const isRoadAutoZone = tool === 'civ_road' && world.roadAutoZone !== 'none';
    const isGroundHwy = tool === 'civ_road' && world.activeRoadStyle === 'highway';
    const extraPad = isGroundHwy ? 7 : isRoadAutoZone ? 4 : 0;
    for (const c of coords) {
      const t = world.tiles[c.y]?.[c.x];
      const st = t ? resolveDecreeStructureInWorld(world as unknown as ToolPreviewHost, tool, t) : sampleSt;
      const newRad = st !== 'none' ? STRUCTURE_DEFS[st].territoryRadius : 0;
      addTileAndTerr(c.x, c.y, newRad + extraPad);
      if (isGroundHwy) collectElRailBox(c.x - 7, c.y - 7, c.x + 7, c.y + 7);
      else collectElRailAround(c.x, c.y);
      if (world.autoZoneGridRoads && requiresRoadConnection(st)) {
        addBox(c.x - 21, c.y - 21, c.x + 21, c.y + 21);
        collectElRailBox(c.x - 25, c.y - 25, c.x + 25, c.y + 25);
      }
    }
    return aborted ? undefined : scope;
  }


export function tidyTunnelsAfterClearInWorld(
  world: WorldState,hits: Array<{ x: number; y: number; groupId: number }>): void {
    const seen = new Set<string>();
    const sameBore = (x: number, y: number, groupId: number): boolean =>
      world.tiles[y]?.[x]?.tunnelTube?.groupId === groupId;
    for (const hit of hits) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const sx = hit.x + dx;
          const sy = hit.y + dy;
          if ((dx === 0 && dy === 0) || seen.has(`${sx},${sy}`) || !sameBore(sx, sy, hit.groupId)) continue;
          const run: Coord[] = [];
          const stack: Coord[] = [{ x: sx, y: sy }];
          seen.add(`${sx},${sy}`);
          while (stack.length > 0) {
            const cur = stack.pop()!;
            run.push(cur);
            for (let ny = -1; ny <= 1; ny++) {
              for (let nx = -1; nx <= 1; nx++) {
                const qx = cur.x + nx;
                const qy = cur.y + ny;
                const key = `${qx},${qy}`;
                if ((nx === 0 && ny === 0) || seen.has(key) || !sameBore(qx, qy, hit.groupId)) continue;
                seen.add(key);
                stack.push({ x: qx, y: qy });
              }
            }
          }
          tidyTunnelRunInWorld(world, run);
        }
      }
    }
  }

export function tidyTunnelRunInWorld(
  world: WorldState,run: Coord[]): void {
    if (run.length === 1) {
      const t = world.tiles[run[0].y][run[0].x];
      t.tunnelTube = undefined;
      t.isTunnel = false;
      world.markTileDirty(run[0].x, run[0].y);
      return;
    }
    const inRun = (x: number, y: number): boolean => run.some((r) => r.x === x && r.y === y);
    for (const c of run) {
      const t = world.tiles[c.y][c.x];
      const tube = t.tunnelTube;
      if (!tube) continue;
      const nbrs: Coord[] = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx !== 0 || dy !== 0) && inRun(c.x + dx, c.y + dy)) nbrs.push({ x: c.x + dx, y: c.y + dy });
        }
      }
      if (nbrs.length <= 1) {
        // A run end is a mouth. An existing mouth keeps its facing; a fresh one faces away from the tube.
        if (!tube.isPortal || tube.portalDir === undefined) {
          tube.isPortal = true;
          tube.portalDir = tunnelPortalOutDir(world.tiles, c, nbrs[0], tube.axis);
        }
      } else if (tube.isPortal) {
        tube.isPortal = false;
        tube.portalDir = undefined;
      }
      world.markTileDirty(c.x, c.y);
    }
  }
