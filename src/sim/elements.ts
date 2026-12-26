import { ERA_DEFS, STRUCTURE_DEFS, getMultiTileSize, isMegaWonder } from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { clearFishNode } from './fishing.ts';
import { cemeteryKeepReason } from './deathcare.ts';
import { isElevatedDeckOverhead } from './elRailPlacement.ts';
import { stepCascadingDisastersTick } from './disasters.ts';
import { recordDisasterLoss } from './disasterRecovery.ts';
import { markUnitHazardKilled } from './warfare.ts';
import { getAspectMiracleBonus } from './pantheon.ts';
import { isShoreSand } from './waterfront.ts';
import { destroyUnexploredRuin } from './tourism.ts';
import {
  Coord,
  ElevationLevel,
  MAP_SIZE,
  MiracleHighlight,
  MiracleHighlightKind,
  Tile,
  ToolId,
  WorldContext,
} from '../types.ts';

function pushMiracleHighlight(
  ctx: WorldContext,
  kind: MiracleHighlightKind,
  x: number,
  y: number,
  radius: number,
  color: string,
  maxDuration: number,
  tiles?: Coord[],
  empowered = false
): void {
  if (!ctx.miracleHighlights) ctx.miracleHighlights = [];
  if (ctx.miracleHighlights.length >= 24) ctx.miracleHighlights.shift();
  ctx.miracleHighlights.push({
    id: ctx.nextId(),
    kind,
    x,
    y,
    radius,
    color,
    timer: maxDuration,
    maxDuration,
    tiles: tiles ? tiles.map((c) => ({ x: c.x, y: c.y })) : undefined,
    ...(empowered ? { empowered: true } : {}),
  });
}

export function stepMiracleHighlightsRealtime(ctx: WorldContext, dt: number): void {
  if (!ctx.miracleHighlights || ctx.miracleHighlights.length === 0 || dt <= 0) return;
  const live: MiracleHighlight[] = [];
  for (const mh of ctx.miracleHighlights) {
    mh.timer -= dt;
    if (mh.timer > 0) live.push(mh);
  }
  ctx.miracleHighlights = live;
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function isBossRole(role: string): boolean {
  return role === 'dragon' || role === 'behemoth' || role === 'kraken';
}

function coolLavaTile(ctx: WorldContext, tile: Tile, makeOreChance = 0.45): void {
  // Lava that meets the sea cools into rock where the shallows were: a shoal there is gone.
  clearFishNode(tile);
  tile.terrain = tile.elevation >= 2 ? 'hill' : 'scorched';
  if (tile.elevation === 0) tile.elevation = 1;
  tile.lavaAge = 0;
  tile.onFire = 0;
  tile.moisture = Math.max(tile.moisture, 35);
  if (tile.resourceNode === 'none' && ctx.rng() < makeOreChance) {
    tile.resourceNode = ctx.rng() < 0.35 ? 'gold_ore' : 'stone';
    tile.resourceAmount = 120;
  }
  ctx.markTileDirty?.(tile.x, tile.y);
  ctx.spawnEffect({
    type: 'steam',
    x: tile.x + 0.5,
    y: tile.y + 0.5,
    timer: 1.0,
    maxTimer: 1.0,
  });
}

/** The powers that move the ground under a building. Disasters and wrath powers are not among them. */
const GROUND_SHAPING_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['level_terrain', 'carve_river', 'raise_land', 'lower_land']);

/**
 * Why this terraform power leaves this tile alone, or null when it may change it: a cemetery with burials and a
 * Memorial Park keep their ground. The preview and the click both ask.
 */
export function terraformKeepReason(tiles: Tile[][], tool: ToolId, t: Tile | undefined): string | null {
  if (!GROUND_SHAPING_TOOLS.has(tool)) return null;
  const kept = cemeteryKeepReason(tiles, t);
  return kept ? `The ground under a cemetery stays as it is. ${kept}` : null;
}

export function applyTerraformTool(
  ctx: WorldContext,
  tool: ToolId,
  coords: Coord[]
): { changed: number; kind: 'raise' | 'lower' | 'nature' | 'ore'; kept?: string } {
  requestElementsResync(ctx);
  let changed = 0;
  let keptReason: string | undefined;
  let kind: 'raise' | 'lower' | 'nature' | 'ore' = 'nature';

  const anchorElev = coords.length > 0 && inBounds(coords[0].x, coords[0].y)
    ? ctx.tiles[coords[0].y][coords[0].x].elevation
    : 1;
  const carvedRiverCoords: Coord[] = [];
  const miracleTouched: Coord[] = [];
  const smoothElevSnap = new Map<number, ElevationLevel>();
  /** The ground goes from under whatever stands here; an unexplored ruin's relic goes with it. */
  const wreck = (x: number, y: number, leaveRuins: boolean): void => {
    const chosen = ctx.getCiv(ctx.chosenCivId);
    if (chosen) destroyUnexploredRuin(ctx, chosen, ctx.tiles[y][x]);
    ctx.destroyStructureAt(x, y, leaveRuins);
  };
  if (tool === 'smooth_slope') {
    for (const c of coords) {
      if (!inBounds(c.x, c.y)) continue;
      smoothElevSnap.set(c.y * MAP_SIZE + c.x, ctx.tiles[c.y][c.x].elevation);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = c.x + dx;
        const ny = c.y + dy;
        if (inBounds(nx, ny)) {
          smoothElevSnap.set(ny * MAP_SIZE + nx, ctx.tiles[ny][nx].elevation);
        }
      }
    }
  }

  for (const c of coords) {
    if (!inBounds(c.x, c.y)) continue;
    const t = ctx.tiles[c.y][c.x];
    const kept = terraformKeepReason(ctx.tiles, tool, t);
    if (kept) {
      keptReason ??= kept;
      continue;
    }

    if (tool === 'level_terrain') {
      kind = anchorElev > t.elevation ? 'raise' : anchorElev < t.elevation ? 'lower' : 'nature';
      if (t.elevation !== anchorElev && t.terrain !== 'lava') {
        t.elevation = anchorElev;
        if (anchorElev === 0) {
          t.terrain = 'water';
          t.moisture = 100;
          if (t.structure !== 'none' && t.structure !== 'bridge') wreck(c.x, c.y, false);
        } else {
          if (anchorElev === 1 && (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'mountain')) {
            t.terrain = 'grass';
          } else if (anchorElev === 2) {
            t.terrain = 'hill';
          } else if (anchorElev >= 3) {
            t.terrain = 'mountain';
          }
          t.hasWaterfall = undefined;
          clearFishNode(t); // a shoal graded up to land
        }
        changed++;
      }
    } else if (tool === 'smooth_slope') {
      kind = 'nature';
      if (t.terrain === 'lava' || t.structure !== 'none') continue;
      const baseElev = smoothElevSnap.get(c.y * MAP_SIZE + c.x) ?? t.elevation;
      let sum = baseElev;
      let cnt = 1;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = c.x + dx;
        const ny = c.y + dy;
        if (!inBounds(nx, ny)) continue;
        const nElev = smoothElevSnap.get(ny * MAP_SIZE + nx) ?? ctx.tiles[ny][nx].elevation;
        sum += nElev;
        cnt++;
      }
      const avg = Math.round(sum / cnt) as ElevationLevel;
      if (avg !== t.elevation && avg >= 0 && avg <= 4) {
        t.elevation = avg;
        if (avg > 0) clearFishNode(t); // a shoal smoothed up to land
        if (avg === 0) {
          t.terrain = 'water';
          t.moisture = 100;
          t.onFire = 0;
          t.plagueTimer = 0;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          t.hasWaterfall = undefined;
        } else if (avg === 1) {
          if (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'mountain' || t.terrain === 'hill') {
            t.terrain = 'grass';
          }
          t.hasWaterfall = undefined;
        } else if (avg === 2) {
          t.terrain = 'hill';
        } else if (avg >= 3) {
          t.terrain = 'mountain';
        }
        ctx.markTileDirty?.(c.x, c.y);
        changed++;
      }
    } else if (tool === 'carve_river') {
      kind = 'lower';
      if (t.elevation > 0 || t.terrain !== 'water') {
        t.elevation = 0;
        t.terrain = 'water';
        t.moisture = 100;
        t.lavaAge = 0;
        t.onFire = 0;
        t.plagueTimer = 0;
        t.resourceNode = 'none';
        t.resourceAmount = 0;
        t.hasWaterfall = undefined;
        if (t.structure !== 'none' && t.structure !== 'bridge') {
          wreck(c.x, c.y, false);
        }
        carvedRiverCoords.push({ x: c.x, y: c.y });
        changed++;
      }
    } else if (tool === 'raise_land') {
      kind = 'raise';
      if (t.elevation < 4) {
        const prevElev = t.elevation;
        t.elevation = (t.elevation + 1) as ElevationLevel;
        if (prevElev === 0) {
          t.terrain = 'sand';
          t.moisture = 55;
          t.fertility = 45;
          clearFishNode(t); // the shoal is now a beach
          if (t.structure === 'bridge') {
            t.structure = 'road';
          }
        } else if (t.elevation === 2) {
          t.terrain = 'hill';
          if (t.resourceNode === 'none') {
            t.resourceNode = ctx.rng() < 0.3 ? 'gold_ore' : 'stone';
            t.resourceAmount = 110;
          }
        } else if (t.elevation >= 3) {
          t.terrain = 'mountain';
          t.resourceNode = ctx.rng() < 0.35 ? 'gold_ore' : 'stone';
          t.resourceAmount = 150;
          if (t.structure !== 'none') wreck(c.x, c.y, true);
        }
        changed++;
      } else if (t.terrain === 'water' || t.terrain === 'deep_water') {
        t.elevation = 1;
        t.terrain = 'sand';
        clearFishNode(t);
        changed++;
      }
    } else if (tool === 'lower_land') {
      kind = 'lower';
      if (t.elevation > 0) {
        t.elevation = (t.elevation - 1) as ElevationLevel;
        if (t.elevation === 0) {
          t.terrain = 'water';
          t.lavaAge = 0;
          t.onFire = 0;
          t.plagueTimer = 0;
          t.moisture = 100;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          if (t.structure !== 'none' && t.structure !== 'bridge') {
            wreck(c.x, c.y, false);
          }
          ctx.spawnEffect({ type: 'steam', x: c.x + 0.5, y: c.y + 0.5, timer: 0.8, maxTimer: 0.8 });
        } else if (t.elevation === 2) {
          t.terrain = 'hill';
        } else if (t.elevation === 1) {
          t.terrain = 'grass';
        }
        changed++;
      } else if (t.terrain === 'water') {
        t.terrain = 'deep_water';
        clearFishNode(t); // a shoal needs shallow water
        changed++;
      }
    } else if (tool === 'plant_forest') {
      if (t.elevation >= 1 && t.elevation <= 2 && t.structure === 'none' && t.terrain !== 'lava') {
        t.terrain = 'forest';
        t.resourceNode = 'timber';
        t.resourceAmount = 95;
        t.fertility = Math.max(t.fertility, 72);
        t.moisture = Math.max(t.moisture, 68);
        t.onFire = 0;
        changed++;
      }
    } else if (tool === 'terra_beach') {
      const canSculptLand = t.elevation >= 1 && t.elevation <= 2 && t.structure === 'none' && t.terrain !== 'lava';
      const canReclaimShallow = t.elevation === 0 && t.terrain === 'water' && t.structure === 'none';
      if (canSculptLand || canReclaimShallow) {
        if (t.elevation !== 1 || t.terrain !== 'sand' || t.resourceNode !== 'none' || t.onFire > 0) {
          t.elevation = 1;
          t.terrain = 'sand';
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          t.moisture = Math.max(t.moisture, 55);
          t.fertility = Math.min(t.fertility, 35);
          t.onFire = 0;
          t.hasWaterfall = undefined;
          ctx.markTileDirty?.(c.x, c.y);
          changed++;
        }
      }
    } else if (tool === 'bless_fertility') {
      if (t.elevation >= 1 && t.elevation <= 2) {
        if (t.terrain === 'lava') {
          coolLavaTile(ctx, t, 0.2);
        }
        if (t.terrain === 'sand' || t.terrain === 'scorched' || t.terrain === 'grass' || t.terrain === 'fertile') {
          t.terrain = 'fertile';
        }
        t.fertility = 96;
        t.moisture = Math.max(t.moisture, 86);
        t.blessedTimer = Math.max(t.blessedTimer, 16);
        t.onFire = 0;
        if (t.structure === 'none' && t.resourceNode === 'none' && ctx.rng() < 0.4) {
          t.resourceNode = 'berries';
          t.resourceAmount = 70;
        }
        miracleTouched.push({ x: c.x, y: c.y });
        changed++;
      }
    } else if (tool === 'spawn_ore') {
      kind = 'ore';
      if (t.elevation >= 1 && t.terrain !== 'lava' && t.structure === 'none') {
        if (t.elevation === 1 && t.terrain !== 'hill') t.terrain = 'hill';
        t.resourceNode = ctx.rng() < 0.42 ? 'gold_ore' : 'stone';
        t.resourceAmount = 150;
        t.blessedTimer = Math.max(t.blessedTimer, 8);
        miracleTouched.push({ x: c.x, y: c.y });
        changed++;
      }
    }
  }

  if (carvedRiverCoords.length > 0) {
    for (const rc of carvedRiverCoords) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nt = ctx.tiles[rc.y + dy]?.[rc.x + dx];
        if (nt && nt.elevation >= 2) {
          nt.hasWaterfall = true;
        }
      }
    }
  }

  if (changed > 0 && coords.length > 0) {
    const mid = coords[Math.floor(coords.length / 2)];
    ctx.spawnEffect({
      type: 'spark',
      x: mid.x + 0.5,
      y: mid.y + 0.5,
      timer: 0.7,
      maxTimer: 0.7,
      color: kind === 'ore' ? '#facc15' : kind === 'lower' ? '#38bdf8' : '#4ade80',
    });
    if ((tool === 'bless_fertility' || tool === 'spawn_ore') && miracleTouched.length > 0) {
      let sx = 0;
      let sy = 0;
      for (const tc of miracleTouched) {
        sx += tc.x + 0.5;
        sy += tc.y + 0.5;
      }
      const cx = sx / miracleTouched.length;
      const cy = sy / miracleTouched.length;
      let maxDist = 0;
      for (const tc of miracleTouched) {
        maxDist = Math.max(maxDist, Math.hypot(tc.x + 0.5 - cx, tc.y + 0.5 - cy));
      }
      pushMiracleHighlight(
        ctx,
        tool,
        cx,
        cy,
        Math.max(1.2, maxDist + 0.6),
        tool === 'spawn_ore' ? '#facc15' : '#4ade80',
        tool === 'spawn_ore' ? 1.6 : 1.8,
        miracleTouched
      );
    }
  }

  return { changed, kind, kept: keptReason };
}

export function castDivinePower(
  ctx: WorldContext,
  tool: ToolId,
  center: Coord
): { triggered: boolean; sound: 'blessing' | 'thunder' | 'roar' | 'click'; message?: string } {
  requestElementsResync(ctx);
  if (!inBounds(center.x, center.y)) {
    return { triggered: false, sound: 'click' };
  }

  const chosenCiv = ctx.getCiv(ctx.chosenCivId) ?? ctx.civs.find((c) => c.isAlive) ?? ctx.civs[0];
  const aspectBonus = getAspectMiracleBonus(chosenCiv?.deityAspect, chosenCiv?.deityPerkTier ?? 1, tool);

  if (tool === 'rain_cloud') {
    const rad = 4.5 + aspectBonus.radiusBonus;
    const dur = 22 + aspectBonus.durationBonus;
    const span = Math.ceil(rad);
    ctx.weather.push({
      id: ctx.nextId(),
      type: 'rain',
      x: center.x + 0.5,
      y: center.y + 0.5,
      vx: (ctx.rng() - 0.35) * 0.45,
      vy: (ctx.rng() - 0.5) * 0.32,
      radius: rad,
      duration: dur,
      maxDuration: dur,
    });
    if (aspectBonus.calmStorms) {
      for (const w of ctx.weather) {
        if ((w.type === 'storm' || w.type === 'tornado') && Math.hypot(w.x - (center.x + 0.5), w.y - (center.y + 0.5)) <= rad + 4) {
          w.duration = 0;
          w.expiresAtTick = ctx.totalTicks ?? 0;
        }
      }
    }
    let cooled = 0;
    let doused = 0;
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        if (dx * dx + dy * dy > rad * rad) continue;
        const tx = center.x + dx;
        const ty = center.y + dy;
        if (!inBounds(tx, ty)) continue;
        const t = ctx.tiles[ty][tx];
        t.moisture = 100;
        t.fertility = Math.min(100, t.fertility + 15 + aspectBonus.fertilityBonus);
        if (aspectBonus.clearsSmog) {
          t.blessedTimer = Math.max(t.blessedTimer, 10);
          if ((t.pollution ?? 0) > 0) {
            t.pollution = Math.max(0, (t.pollution ?? 0) - 20);
          }
        }
        // Verdant rain greens scorched ground and inland sand; a beach stays a beach
        if (
          aspectBonus.fertilityBonus > 0 &&
          (chosenCiv?.deityPerkTier ?? 1) >= 2 &&
          (t.terrain === 'scorched' || (t.terrain === 'sand' && !isShoreSand(ctx.tiles, tx, ty)))
        ) {
          t.terrain = 'grass';
          ctx.markTileDirty?.(tx, ty);
        }
        if (t.onFire > 0) {
          t.onFire = 0;
          doused++;
          ctx.spawnEffect({ type: 'steam', x: tx + 0.5, y: ty + 0.5, timer: 0.9, maxTimer: 0.9 });
        }
        if (t.terrain === 'lava') {
          coolLavaTile(ctx, t, 0.55);
          cooled++;
        }
      }
    }
    const detail =
      cooled > 0
        ? `Rain cloud cooled ${cooled} lava tiles into mineral basalt!`
        : doused > 0
          ? `Sacred rain doused ${doused} burning fires.`
          : aspectBonus.empowered
            ? `${aspectBonus.summary}.`
            : 'Drifting rain clouds nourish nearby farmlands.';
    pushMiracleHighlight(ctx, 'rain_cloud', center.x + 0.5, center.y + 0.5, rad, '#38bdf8', 1.8, undefined, aspectBonus.empowered);
    ctx.addChronicle(detail, 'good', center);
    return { triggered: true, sound: 'blessing', message: detail };
  }

  if (tool === 'sun_inspire') {
    const rad = 4.5 + aspectBonus.radiusBonus;
    const dur = 18 + aspectBonus.durationBonus;
    const span = Math.ceil(rad);
    ctx.weather.push({
      id: ctx.nextId(),
      type: 'solar_blessing',
      x: center.x + 0.5,
      y: center.y + 0.5,
      vx: 0.12,
      vy: -0.06,
      radius: rad,
      duration: dur,
      maxDuration: dur,
    });
    const touchedCivs = new Set<number>();
    let completedAny = false;
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        if (dx * dx + dy * dy > rad * rad) continue;
        const tx = center.x + dx;
        const ty = center.y + dy;
        if (!inBounds(tx, ty)) continue;
        const t = ctx.tiles[ty][tx];
        t.blessedTimer = Math.max(t.blessedTimer, dur + 2);
        if (aspectBonus.fertilityBonus > 0 && t.elevation > 0) {
          t.fertility = Math.min(100, t.fertility + aspectBonus.fertilityBonus);
        }
        if (aspectBonus.clearsSmog && (t.pollution ?? 0) > 0) {
          t.pollution = Math.max(0, (t.pollution ?? 0) - 18);
        }
        if (t.ownerCivId !== null) touchedCivs.add(t.ownerCivId);
        if (t.structure !== 'none' && t.buildProgress < 100) {
          t.buildProgress = Math.min(100, t.buildProgress + 45 + aspectBonus.buildBonus);
          if (t.buildProgress >= 100) {
            completedAny = true;
            ctx.markTileDirty?.(tx, ty);
          }
        }
      }
    }
    if (completedAny) {
      ctx.recalculatePopAndCap();
    }
    const centerOwnerId = ctx.tiles[center.y][center.x].ownerCivId;
    const targetCivId = touchedCivs.has(ctx.chosenCivId)
      ? ctx.chosenCivId
      : centerOwnerId !== null && touchedCivs.has(centerOwnerId)
        ? centerOwnerId
        : touchedCivs.size > 0
          ? Array.from(touchedCivs)[0]
          : chosenCiv.id;
    const blessedCiv = ctx.getCiv(targetCivId) ?? chosenCiv;
    const totalLore = 30 + aspectBonus.loreBonus;
    blessedCiv.knowledge += totalLore;
    blessedCiv.gold += 15;
    ctx.spawnEffect({
      type: 'shockwave',
      x: center.x + 0.5,
      y: center.y + 0.5,
      timer: 0.9,
      maxTimer: 0.9,
      color: '#fde047',
      label: `+${totalLore} Lore`,
    });
    pushMiracleHighlight(ctx, 'sun_inspire', center.x + 0.5, center.y + 0.5, rad, '#fde047', 2.0, undefined, aspectBonus.empowered);
    const msg = `Solar Inspiration illuminates ${blessedCiv.name}! Work speed doubled (+${totalLore} Knowledge).`;
    ctx.addChronicle(msg, 'good', center);
    return { triggered: true, sound: 'blessing', message: msg };
  }

  if (tool === 'heal_shield') {
    const rad = 4.5 + aspectBonus.radiusBonus;
    const span = Math.ceil(rad);
    const blessDur = 15 + aspectBonus.durationBonus;
    let reinforced = false;
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        if (dx * dx + dy * dy > rad * rad) continue;
        const tx = center.x + dx;
        const ty = center.y + dy;
        if (!inBounds(tx, ty)) continue;
        const t = ctx.tiles[ty][tx];
        t.blessedTimer = Math.max(t.blessedTimer, blessDur);
        t.onFire = 0;
        t.plagueTimer = 0;
        if (aspectBonus.drainsFlood && (t.floodTimer ?? 0) > 0) {
          t.floodTimer = 0;
          ctx.markTileDirty?.(tx, ty);
        }
        if (aspectBonus.fertilityBonus > 0 && t.elevation > 0) {
          t.fertility = Math.min(100, t.fertility + aspectBonus.fertilityBonus);
        }
        if (aspectBonus.buildBonus > 0 && t.structure !== 'none' && t.buildProgress < 100) {
          t.buildProgress = Math.min(100, t.buildProgress + aspectBonus.buildBonus);
          if (t.buildProgress >= 100) reinforced = true;
        }
        if (t.structure !== 'none' && t.structure !== 'ruins') {
          t.hp = t.maxHp;
        }
        ctx.markTileDirty?.(tx, ty);
      }
    }
    if (reinforced) ctx.recalculatePopAndCap();
    for (const u of ctx.units) {
      if (isBossRole(u.role)) continue;
      if (Math.hypot(u.x - (center.x + 0.5), u.y - (center.y + 0.5)) <= rad + 0.5) {
        u.hp = u.maxHp;
      }
    }
    ctx.spawnEffect({
      type: 'shockwave',
      x: center.x + 0.5,
      y: center.y + 0.5,
      timer: 0.85,
      maxTimer: 0.85,
      color: '#38bdf8',
      label: 'Ward!',
    });
    pushMiracleHighlight(ctx, 'heal_shield', center.x + 0.5, center.y + 0.5, rad, '#38bdf8', 1.8, undefined, aspectBonus.empowered);
    const msg = aspectBonus.empowered
      ? `Sacred Ward cured plagues, restored health, and invoked ${aspectBonus.summary}.`
      : 'Sacred Ward cured plagues, restored health, and warded off flames.';
    ctx.addChronicle(msg, 'good', center);
    return { triggered: true, sound: 'blessing', message: msg };
  }

  if (tool === 'spark_settlers') {
    const t = ctx.tiles[center.y][center.x];
    if (t.elevation === 0) {
      return { triggered: false, sound: 'click', message: 'Choose dry land to spark new settlers.' };
    }
    chosenCiv.isAlive = true;
    const existingHalls: Coord[] = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const cell = ctx.tiles[y][x];
        if (cell.ownerCivId === chosenCiv.id && cell.structure === 'town_hall') {
          existingHalls.push({ x, y });
        }
      }
    }
    const minHallDist = existingHalls.reduce(
      (min, h) => Math.min(min, Math.hypot(h.x - center.x, h.y - center.y)),
      Infinity
    );
    let foundedOutpost = false;
    const underViaduct = isElevatedDeckOverhead(t, ctx.tiles); // the settlers still come, but no Town Hall fits under it
    if (
      !underViaduct &&
      t.structure === 'none' &&
      t.elevation < 3 &&
      t.terrain !== 'lava' &&
      (existingHalls.length === 0 || (t.ownerCivId === null && minHallDist >= 9))
    ) {
      const def = STRUCTURE_DEFS.town_hall;
      t.ownerCivId = chosenCiv.id;
      t.structure = 'town_hall';
      t.structureEra = chosenCiv.era;
      t.level = 1;
      t.hp = def.maxHp;
      t.maxHp = def.maxHp;
      t.buildProgress = 100;
      const coord = { x: center.x, y: center.y };
      chosenCiv.cities.push(coord);
      if (!chosenCiv.capital) chosenCiv.capital = { ...coord };
      foundedOutpost = existingHalls.length > 0;
    }
    const home = foundedOutpost ? center : (chosenCiv.capital ?? center);
    const newRoles: Array<'villager' | 'builder'> = ['villager', 'villager', 'builder'];
    for (let ei = 0; ei < aspectBonus.extraUnits; ei++) {
      newRoles.push(ei % 2 === 0 ? 'villager' : 'builder');
    }
    for (const role of newRoles) {
      ctx.spawnUnit({
        role,
        civId: chosenCiv.id,
        x: center.x + 0.5 + (ctx.rng() - 0.5) * 0.8,
        y: center.y + 0.5 + (ctx.rng() - 0.5) * 0.8,
        tx: center.x + 0.5,
        ty: center.y + 0.5,
        state: 'idle',
        homeX: home.x,
        homeY: home.y,
        carryType: 'none',
        carryAmount: 0,
        hp: 75,
        maxHp: 75,
        attack: 6,
        cooldown: 0,
        era: chosenCiv.era,
        animPhase: ctx.rng() * 6,
        stateTimer: 0.2,
      });
    }
    ctx.recalculatePopAndCap();
    const totalSpawned = newRoles.length;
    ctx.spawnEffect({
      type: 'spark',
      x: center.x + 0.5,
      y: center.y + 0.5,
      timer: 0.9,
      maxTimer: 0.9,
      color: chosenCiv.color,
      label: foundedOutpost ? `Outpost +${totalSpawned}` : `+${totalSpawned} Citizens`,
    });
    pushMiracleHighlight(ctx, 'spark_settlers', center.x + 0.5, center.y + 0.5, 1.8, chosenCiv.color, 1.6, undefined, aspectBonus.empowered);
    const msg = foundedOutpost
      ? `${totalSpawned} settlers founded a new ${chosenCiv.name} Outpost and Trade hub!`
      : underViaduct
        ? `${totalSpawned} eager settlers answered the call for ${chosenCiv.name}. No Town Hall fits under an Elevated Rail viaduct.`
        : `${totalSpawned} eager settlers answered the call for ${chosenCiv.name}!`;
    ctx.addChronicle(msg, 'good', center);
    return { triggered: true, sound: 'blessing', message: msg };
  }

  if (tool === 'summon_avatar') {
    const existing = ctx.units.find(
      (u) => u.role === 'avatar' && u.civId === chosenCiv.id && u.hp > 0
    );
    if (existing) {
      existing.tx = center.x + 0.5;
      existing.ty = center.y + 0.5;
      existing.state = 'move';
      ctx.spawnEffect({
        type: 'banner_pulse',
        x: center.x + 0.5,
        y: center.y + 0.5,
        timer: 0.9,
        maxTimer: 0.9,
        color: '#fde047',
        label: 'Avatar March!',
      });
      pushMiracleHighlight(ctx, 'summon_avatar', center.x + 0.5, center.y + 0.5, 2.2, '#fde047', 2.0);
      return {
        triggered: true,
        sound: 'blessing',
        message: `${chosenCiv.name} Avatar marches toward (${center.x}, ${center.y})!`,
      };
    }

    const avHp = Math.round(680 * aspectBonus.hpMult);
    const avAtk = Math.round(52 * aspectBonus.atkMult);
    const avatar = ctx.spawnUnit({
      role: 'avatar',
      civId: chosenCiv.id,
      x: center.x + 0.5,
      y: center.y + 0.5,
      tx: center.x + 0.5,
      ty: center.y + 0.5,
      state: 'patrol',
      homeX: chosenCiv.capital?.x ?? center.x,
      homeY: chosenCiv.capital?.y ?? center.y,
      carryType: 'none',
      carryAmount: 0,
      hp: avHp,
      maxHp: avHp,
      attack: avAtk,
      cooldown: 0,
      era: chosenCiv.era,
      animPhase: 0,
      stateTimer: 0,
    });
    chosenCiv.avatarUnitId = avatar.id;
    ctx.spawnEffect({
      type: 'shockwave',
      x: center.x + 0.5,
      y: center.y + 0.5,
      timer: 1.1,
      maxTimer: 1.1,
      color: '#fde047',
      label: aspectBonus.empowered ? 'FORGE AVATAR!' : 'DIVINE AVATAR!',
    });
    pushMiracleHighlight(ctx, 'summon_avatar', center.x + 0.5, center.y + 0.5, 2.2, '#fde047', 2.0, undefined, aspectBonus.empowered);
    const msg = aspectBonus.empowered
      ? `A Forge-Empowered Divine Avatar (${avHp} HP, ${avAtk} ATK) descends for ${chosenCiv.name}!`
      : `A radiant Divine Avatar descends for ${chosenCiv.name}!`;
    ctx.addChronicle(msg, 'good', center);
    return { triggered: true, sound: 'blessing', message: msg };
  }

  if (tool === 'lightning_bolt') {
    ctx.spawnEffect({
      type: 'lightning',
      x: center.x + 0.5,
      y: center.y + 0.5,
      x2: center.x + 0.5,
      y2: Math.max(0, center.y - 5),
      timer: 0.55,
      maxTimer: 0.55,
      color: '#e0f2fe',
    });

    const boltRad = 4.5 + aspectBonus.radiusBonus;
    const maxTargets = 4 + aspectBonus.extraTargets;
    const boltDmg = Math.round(190 * aspectBonus.damageMult);
    const targets = ctx.units
      .filter((u) => {
        if (u.hp <= 0) return false;
        if (u.civId === ctx.chosenCivId && (aspectBonus.sparesFriendlyFire || u.role === 'avatar' || u.role === 'villager')) {
          return false;
        }
        return Math.hypot(u.x - (center.x + 0.5), u.y - (center.y + 0.5)) <= boltRad;
      })
      .sort((a, b) => {
        const aBoss = isBossRole(a.role) ? 0 : 1;
        const bBoss = isBossRole(b.role) ? 0 : 1;
        return aBoss - bBoss;
      })
      .slice(0, maxTargets);

    let struckUnits = 0;
    let prevX = center.x + 0.5;
    let prevY = center.y + 0.5;
    for (const u of targets) {
      if (u.civId === ctx.chosenCivId && (aspectBonus.sparesFriendlyFire || u.role === 'avatar' || u.role === 'villager')) continue;
      u.hp -= boltDmg;
      struckUnits++;
      ctx.spawnEffect({
        type: 'lightning',
        x: prevX,
        y: prevY,
        x2: u.x,
        y2: u.y,
        timer: 0.45,
        maxTimer: 0.45,
        color: '#7dd3fc',
      });
      prevX = u.x;
      prevY = u.y;
    }

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = center.x + dx;
        const ty = center.y + dy;
        if (!inBounds(tx, ty)) continue;
        const t = ctx.tiles[ty][tx];
        if (aspectBonus.sparesFriendlyFire && t.ownerCivId === ctx.chosenCivId) continue;
        if (t.terrain === 'forest' || (t.structure !== 'none' && t.blessedTimer <= 0)) {
          if (t.ownerCivId !== ctx.chosenCivId || (dx === 0 && dy === 0)) {
            if (t.structure !== 'none' && t.structure !== 'ruins') {
              const p = t.multiTileOrigin ? (ctx.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] ?? t) : t;
              p.hp -= Math.round(110 * aspectBonus.damageMult);
              if (p.hp <= 0) ctx.destroyStructureAt(p.x, p.y, true);
              else ctx.markTileDirty?.(p.x, p.y);
            }
            if (t.elevation >= 1 && t.terrain !== 'lava' && ctx.rng() < 0.65) {
              t.onFire = Math.max(t.onFire, 6);
              noteElementsTile(ctx, tx, ty);
              ctx.markTileDirty?.(tx, ty);
            }
          }
        }
      }
    }

    const msg =
      struckUnits > 0
        ? `Chain Lightning blasted ${struckUnits} nearby targets (${boltDmg} dmg)!`
        : `Thunderbolt struck (${center.x}, ${center.y})!`;
    pushMiracleHighlight(ctx, 'lightning_bolt', center.x + 0.5, center.y + 0.5, boltRad, '#7dd3fc', 1.5, undefined, aspectBonus.empowered);
    ctx.addChronicle(msg, 'warn', center);
    return { triggered: true, sound: 'thunder', message: msg };
  }

  if (tool === 'meteor_strike') {
    ctx.spawnEffect({
      type: 'meteor',
      x: center.x + 0.5,
      y: center.y + 0.5,
      x2: Math.max(0, center.x - 4),
      y2: Math.max(0, center.y - 7),
      timer: 0.75,
      maxTimer: 0.75,
      color: '#fb923c',
      label: 'METEOR!',
    });
    ctx.spawnEffect({
      type: 'shockwave',
      x: center.x + 0.5,
      y: center.y + 0.5,
      timer: 0.95,
      maxTimer: 0.95,
      color: '#f97316',
    });

    const oreChance = Math.min(1, 0.4 + aspectBonus.oreChanceBonus);
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const d = Math.hypot(dx, dy);
        if (d > 3.1) continue;
        const tx = center.x + dx;
        const ty = center.y + dy;
        if (!inBounds(tx, ty)) continue;
        const t = ctx.tiles[ty][tx];
        if (t.structure !== 'none') ctx.destroyStructureAt(tx, ty, d > 1.5);
        if (d <= 1.6 && t.elevation > 0) {
          t.terrain = 'scorched';
          t.onFire = 8;
          noteElementsTile(ctx, tx, ty);
          ctx.markTileDirty?.(tx, ty);
          if (ctx.rng() < oreChance) {
            t.resourceNode = 'gold_ore';
            t.resourceAmount = aspectBonus.oreChanceBonus > 0 ? 180 : 140;
          }
        } else if (t.elevation > 0 && t.terrain !== 'water') {
          t.onFire = Math.max(t.onFire, 5);
          noteElementsTile(ctx, tx, ty);
          ctx.markTileDirty?.(tx, ty);
        }
      }
    }

    for (const u of ctx.units) {
      const d = Math.hypot(u.x - (center.x + 0.5), u.y - (center.y + 0.5));
      if (d <= 3.5) {
        u.hp -= 260 * aspectBonus.damageMult * (1 - d / 5);
      }
    }

    const msg = `A blazing Meteor shattered the earth near (${center.x}, ${center.y})!`;
    pushMiracleHighlight(ctx, 'meteor_strike', center.x + 0.5, center.y + 0.5, 3.5, '#fb923c', 2.0, undefined, aspectBonus.empowered);
    ctx.addChronicle(msg, 'urgent', center);
    return { triggered: true, sound: 'thunder', message: msg };
  }

  if (tool === 'tornado') {
    const tRad = 2.3 + aspectBonus.radiusBonus;
    const tDur = 18 + aspectBonus.durationBonus;
    ctx.weather.push({
      id: ctx.nextId(),
      type: 'tornado',
      x: center.x + 0.5,
      y: center.y + 0.5,
      vx: (ctx.rng() - 0.5) * 1.1 || 0.65,
      vy: (ctx.rng() - 0.5) * 1.1 || 0.45,
      radius: tRad,
      duration: tDur,
      maxDuration: tDur,
    });
    const msg = `A howling Sky Tornado formed near (${center.x}, ${center.y})!`;
    pushMiracleHighlight(ctx, 'tornado', center.x + 0.5, center.y + 0.5, tRad, '#cbd5e1', 1.8, undefined, aspectBonus.empowered);
    ctx.addChronicle(msg, 'urgent', center);
    return { triggered: true, sound: 'thunder', message: msg };
  }

  if (tool === 'volcano') {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const d = Math.hypot(dx, dy);
        if (d > 2.2) continue;
        const tx = center.x + dx;
        const ty = center.y + dy;
        if (!inBounds(tx, ty)) continue;
        const t = ctx.tiles[ty][tx];
        if (t.structure !== 'none') ctx.destroyStructureAt(tx, ty, false);
        clearFishNode(t); // every tile in the blast becomes lava or scorched land, so a shoal here is gone
        if (d <= 0.6) {
          t.elevation = 4;
          t.terrain = 'lava';
          t.lavaAge = 18;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
        } else if (d <= 1.5) {
          t.elevation = Math.max(2, t.elevation) as ElevationLevel;
          t.terrain = 'lava';
          t.lavaAge = 10;
        } else {
          t.elevation = Math.max(1, t.elevation) as ElevationLevel;
          t.terrain = 'scorched';
          t.onFire = 8;
          if (aspectBonus.oreChanceBonus > 0 && ctx.rng() < aspectBonus.oreChanceBonus) {
            t.resourceNode = ((tx + ty) & 1) === 0 ? 'gold_ore' : 'coal';
            t.resourceAmount = 160;
          }
          noteElementsTile(ctx, tx, ty);
          ctx.markTileDirty?.(tx, ty);
        }
      }
    }
    ctx.spawnEffect({
      type: 'shockwave',
      x: center.x + 0.5,
      y: center.y + 0.5,
      timer: 1.0,
      maxTimer: 1.0,
      color: '#ef4444',
      label: 'ERUPTION!',
    });
    pushMiracleHighlight(ctx, 'volcano', center.x + 0.5, center.y + 0.5, 3.0, '#ef4444', 2.2, undefined, aspectBonus.empowered);
    const msg = `Volcano erupted at (${center.x}, ${center.y}), pouring rivers of magma!`;
    ctx.addChronicle(msg, 'urgent', center);
    return { triggered: true, sound: 'thunder', message: msg };
  }

  if (tool === 'spawn_dragon') {
    ctx.spawnUnit({
      role: 'dragon',
      civId: null,
      x: center.x + 0.5,
      y: center.y + 0.5,
      tx: center.x + 0.5,
      ty: center.y + 0.5,
      state: 'combat',
      homeX: center.x,
      homeY: center.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 520,
      maxHp: 520,
      attack: 36,
      cooldown: 0,
      // Monsters' era is display-only (no stat depends on it): match the summoner's age
      era: chosenCiv.era,
      animPhase: 0,
      stateTimer: 0,
      playerSummoned: true,
    });
    const msg = `An Elder Fire Drake swooped into the realm at (${center.x}, ${center.y})!`;
    pushMiracleHighlight(ctx, 'spawn_dragon', center.x + 0.5, center.y + 0.5, 2.5, '#fb923c', 1.8);
    ctx.addChronicle(msg, 'urgent', center);
    return { triggered: true, sound: 'roar', message: msg };
  }

  if (tool === 'spawn_behemoth') {
    ctx.spawnUnit({
      role: 'behemoth',
      civId: null,
      x: center.x + 0.5,
      y: center.y + 0.5,
      tx: center.x + 0.5,
      ty: center.y + 0.5,
      state: 'combat',
      homeX: center.x,
      homeY: center.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 720,
      maxHp: 720,
      attack: 44,
      cooldown: 0,
      // Monsters' era is display-only (no stat depends on it): match the summoner's age
      era: chosenCiv.era,
      animPhase: 0,
      stateTimer: 0,
      playerSummoned: true,
    });
    const msg = `A Colossal Stone Behemoth rose from the earth at (${center.x}, ${center.y})!`;
    pushMiracleHighlight(ctx, 'spawn_behemoth', center.x + 0.5, center.y + 0.5, 2.5, '#a8a29e', 1.8);
    ctx.addChronicle(msg, 'urgent', center);
    return { triggered: true, sound: 'roar', message: msg };
  }

  if (tool === 'spawn_kraken') {
    let kx = center.x;
    let ky = center.y;
    let bestWaterDist = Infinity;
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const tx = center.x + dx;
        const ty = center.y + dy;
        if (!inBounds(tx, ty)) continue;
        if (ctx.tiles[ty][tx].elevation === 0) {
          const d = Math.hypot(dx, dy);
          if (d < bestWaterDist) {
            bestWaterDist = d;
            kx = tx;
            ky = ty;
          }
        }
      }
    }
    const isProtectedKrakenSite = (t: Tile): boolean =>
      t.structure === 'town_hall' ||
      t.structure === 'wonder' ||
      isMegaWonder(t.structure) ||
      Boolean(t.historic);
    if (bestWaterDist === Infinity) {
      if (isProtectedKrakenSite(ctx.tiles[ky][kx])) {
        let bestAltDist = Infinity;
        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) {
            const tx = center.x + dx;
            const ty = center.y + dy;
            if (!inBounds(tx, ty)) continue;
            if (!isProtectedKrakenSite(ctx.tiles[ty][tx])) {
              const d = Math.hypot(dx, dy);
              if (d < bestAltDist) {
                bestAltDist = d;
                kx = tx;
                ky = ty;
              }
            }
          }
        }
      }
      const targetTile = ctx.tiles[ky][kx];
      if (!isProtectedKrakenSite(targetTile) && targetTile.elevation >= 1) {
        if (targetTile.structure !== 'none') {
          ctx.destroyStructureAt(kx, ky, false);
        }
        targetTile.elevation = 0;
        targetTile.terrain = 'water';
        targetTile.moisture = 100;
        targetTile.lavaAge = 0;
        targetTile.onFire = 0;
        targetTile.plagueTimer = 0;
        targetTile.resourceNode = 'none';
        targetTile.resourceAmount = 0;
        ctx.markTileDirty?.(kx, ky);
      }
    }

    const krHp = Math.round(640 * aspectBonus.hpMult);
    const krAtk = Math.round(40 * aspectBonus.atkMult);
    ctx.spawnUnit({
      role: 'kraken',
      civId: null,
      x: kx + 0.5,
      y: ky + 0.5,
      tx: kx + 0.5,
      ty: ky + 0.5,
      state: 'combat',
      homeX: kx,
      homeY: ky,
      carryType: 'none',
      carryAmount: 0,
      hp: krHp,
      maxHp: krHp,
      attack: krAtk,
      cooldown: 0,
      // Monsters' era is display-only (no stat depends on it): match the summoner's age
      era: chosenCiv.era,
      animPhase: 0,
      stateTimer: 0,
      playerSummoned: true,
    });
    ctx.spawnEffect({
      type: 'shockwave',
      x: kx + 0.5,
      y: ky + 0.5,
      timer: 1.0,
      maxTimer: 1.0,
      color: '#2dd4bf',
      label: 'ABYSSAL KRAKEN!',
    });
    ctx.spawnEffect({
      type: 'steam',
      x: kx + 0.5,
      y: ky + 0.5,
      timer: 0.9,
      maxTimer: 0.9,
    });
    const msg = `An Abyssal Sea Kraken surfaced at (${kx}, ${ky})!`;
    pushMiracleHighlight(ctx, 'spawn_kraken', kx + 0.5, ky + 0.5, 3.0, '#2dd4bf', 1.8, undefined, aspectBonus.empowered);
    ctx.addChronicle(msg, 'urgent', { x: kx, y: ky });
    return { triggered: true, sound: 'roar', message: msg };
  }

  return { triggered: false, sound: 'click' };
}

/**
 * @param highlightDt wall-clock seconds for the purely visual miracle-highlight fade (defaults to dt);
 *   callers running the sim at 2×/4× pass real time so highlights don't flash by 3.6× faster.
 */
export function stepWeatherRealtime(ctx: WorldContext, dt: number, highlightDt = dt): void {
  const remaining = [];
  for (const w of ctx.weather) {
    w.duration -= dt;
    if (w.duration <= 0) continue;

    w.x += w.vx * dt;
    w.y += w.vy * dt;
    if (w.x < 1 || w.x > MAP_SIZE - 2) w.vx *= -1;
    if (w.y < 1 || w.y > MAP_SIZE - 2) w.vy *= -1;

    if (w.type === 'rain' && ctx.rng() < dt * 2.5) {
      const rx = Math.round(w.x + (ctx.rng() - 0.5) * w.radius * 1.4);
      const ry = Math.round(w.y + (ctx.rng() - 0.5) * w.radius * 1.4);
      if (inBounds(rx, ry)) {
        const t = ctx.tiles[ry][rx];
        t.moisture = Math.min(100, t.moisture + 15);
        t.fertility = Math.min(100, t.fertility + 4);
        noteElementsTile(ctx, rx, ry);
        if (t.onFire > 0) t.onFire = 0;
        if (t.terrain === 'lava') coolLavaTile(ctx, t, 0.5);
      }
    } else if (w.type === 'tornado' && ctx.rng() < dt * 1.8) {
      const tx = Math.round(w.x);
      const ty = Math.round(w.y);
      if (inBounds(tx, ty)) {
        const t = ctx.tiles[ty][tx];
        if (t.structure !== 'none' && t.structure !== 'ruins' && t.blessedTimer <= 0) {
          t.hp -= 45;
          if (t.hp <= 0) {
            recordDisasterLoss(ctx, t, 'tornado');
            ctx.destroyStructureAt(tx, ty, true);
          }
        } else if (t.terrain === 'forest') {
          t.terrain = 'grass';
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          ctx.markTileDirty?.(tx, ty);
        }
      }
      for (const u of ctx.units) {
        if (Math.hypot(u.x - w.x, u.y - w.y) < w.radius && u.role !== 'avatar') {
          const prevHp = u.hp;
          u.hp -= 12 * dt;
          if (prevHp > 0 && u.hp <= 0) {
            markUnitHazardKilled(u);
          }
          u.x += (ctx.rng() - 0.5) * 2.2 * dt;
          u.y += (ctx.rng() - 0.5) * 2.2 * dt;
        }
      }
    } else if (w.type === 'solar_blessing' && ctx.rng() < dt * 2) {
      const tx = Math.round(w.x + (ctx.rng() - 0.5) * w.radius);
      const ty = Math.round(w.y + (ctx.rng() - 0.5) * w.radius);
      if (inBounds(tx, ty)) {
        ctx.tiles[ty][tx].blessedTimer = Math.max(ctx.tiles[ty][tx].blessedTimer, 6);
        noteElementsTile(ctx, tx, ty);
      }
    }

    remaining.push(w);
  }
  ctx.weather = remaining;

  // Step short-lived visual effects
  const liveEffects = [];
  for (const fx of ctx.effects) {
    fx.timer -= dt;
    if (fx.timer > 0) liveEffects.push(fx);
  }
  ctx.effects = liveEffects;

  stepMiracleHighlightsRealtime(ctx, highlightDt);
}

/** What one pass of `stepElementsTick` collects while it walks the tiles. */
interface ElementsAcc {
  newLavaCoords: Array<{ x: number; y: number; elev: ElevationLevel; age: number }>;
  newFireCoords: Coord[];
  burningIndustrialTiles: Tile[];
  damagedPrimaries: Set<number>;
  structureDamaged: boolean;
  disastersOn: boolean;
}

function isFlammableStructure(st: Tile['structure']): boolean {
  return (
    st !== 'none' &&
    st !== 'ruins' &&
    st !== 'road' &&
    st !== 'rail_track' &&
    st !== 'bridge' &&
    st !== 'drawbridge' &&
    st !== 'rail_bridge' &&
    st !== 'canal' &&
    st !== 'aqueduct'
  );
}

/**
 * The per-tile part of the elements tick: timers count down, fire burns and spreads, lava spreads and cools, scorched
 * land recovers, forests and resource nodes regrow. Every branch is guarded by one of the conditions in
 * `tileNeedsElementsStep`, so a tile that fails all of them is a no-op (no write, no random draw).
 */
function stepElementsTile(ctx: WorldContext, t: Tile, x: number, y: number, acc: ElementsAcc): void {
  if (t.blessedTimer > 0) {
    t.blessedTimer = Math.max(0, t.blessedTimer - 1);
  }
  if ((t.floodTimer ?? 0) > 0) {
    t.floodTimer = acc.disastersOn ? Math.max(0, (t.floodTimer ?? 0) - 1) : 0;
    ctx.markTileDirty?.(x, y);
  }

  if (t.onFire > 0) {
    t.onFire--;
    if (t.structure !== 'none' && t.structure !== 'ruins' && t.blessedTimer <= 0) {
      const origin = t.multiTileOrigin;
      const primary = origin ? (ctx.tiles[origin.y]?.[origin.x] ?? t) : t;
      const pKey = primary.y * MAP_SIZE + primary.x;
      const flammable = isFlammableStructure(primary.structure);
      if (primary !== t && primary.onFire <= 0 && t.onFire > 0 && flammable) {
        // Propagate fire to the multi-tile anchor so 3D DecayFx renders flames across the whole footprint.
        primary.onFire = Math.max(primary.onFire, t.onFire);
        noteElementsTile(ctx, primary.x, primary.y);
      }
      if (!acc.damagedPrimaries.has(pKey)) {
        acc.damagedPrimaries.add(pKey);
        const wasBattered = primary.maxHp > 0 && primary.hp < primary.maxHp * 0.45;
        // Scale fire damage with building maxHp (floor 28) so tough factories/offices actually burn down in ~4-5 ticks.
        const dmg = flammable ? Math.max(28, Math.ceil((primary.maxHp || 100) * 0.24)) : 28;
        primary.hp -= dmg;
        if (primary !== t) t.hp = Math.min(t.hp, primary.hp);
        if (!wasBattered && primary.maxHp > 0 && primary.hp < primary.maxHp * 0.45) {
          ctx.markTileDirty?.(primary.x, primary.y);
        }
        if (primary.hp <= 0) {
          const px = primary.x;
          const py = primary.y;
          const sz = getMultiTileSize(primary);
          recordDisasterLoss(ctx, primary, 'fire');
          ctx.destroyStructureAt(px, py, true);
          // Clear active fire on collapse so roaring flames immediately hand off to the collapse burst + smoldering ember bed,
          // and scorch the footprint so freshly burned buildings appear as charred rubble rather than ancient mossy ruins.
          for (let dy = 0; dy < sz.h; dy++) {
            for (let dx = 0; dx < sz.w; dx++) {
              const cell = ctx.tiles[py + dy]?.[px + dx];
              if (!cell) continue;
              cell.onFire = 0;
              if (cell.terrain === 'grass' || cell.terrain === 'fertile' || cell.terrain === 'forest') {
                cell.terrain = 'scorched';
              }
              ctx.markTileDirty?.(cell.x, cell.y);
            }
          }
          acc.structureDamaged = true;
        }
      }
      if (primary.hp > 0 && isFlammableStructure(primary.structure) && t.onFire === 0 && t.moisture < 75) {
        // An active fire inside a dry flammable building keeps burning until extinguished or the building collapses.
        t.onFire = 2;
      }
    }
    if (
      t.onFire > 0 &&
      (t.structure === 'factory' ||
        t.structure === 'power_plant' ||
        t.structure === 'substation')
    ) {
      acc.burningIndustrialTiles.push(t);
    }
    if (t.onFire === 0 && t.terrain === 'forest') {
      t.terrain = 'scorched';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      ctx.markTileDirty?.(x, y);
    }
    // Small chance to spread to dry adjacent woods/structures
    if (t.onFire > 1 && ctx.rng() < 0.24) {
      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      const [dx, dy] = dirs[Math.floor(ctx.rng() * 4)];
      const nx = x + dx;
      const ny = y + dy;
      if (inBounds(nx, ny)) {
        const nt = ctx.tiles[ny][nx];
        if (
          nt.elevation > 0 &&
          nt.moisture < 75 &&
          nt.blessedTimer <= 0 &&
          (nt.terrain === 'forest' || nt.structure !== 'none')
        ) {
          acc.newFireCoords.push({ x: nx, y: ny });
        }
      }
    }
  }

  if (t.terrain === 'lava') {
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let touchedWater = false;
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const nt = ctx.tiles[ny][nx];
      if (nt.terrain === 'water' || nt.terrain === 'deep_water') {
        touchedWater = true;
        if (ctx.rng() < 0.45) {
          nt.elevation = 1;
          coolLavaTile(ctx, nt, 0.55);
        }
      } else if (
        t.lavaAge > 3 &&
        nt.terrain !== 'lava' &&
        nt.elevation <= t.elevation &&
        ctx.rng() < 0.16
      ) {
        acc.newLavaCoords.push({
          x: nx,
          y: ny,
          elev: Math.max(1, nt.elevation) as ElevationLevel,
          age: t.lavaAge - 3,
        });
      } else if (nt.terrain === 'forest' || nt.structure !== 'none') {
        if (ctx.rng() < 0.25 && nt.blessedTimer <= 0) {
          acc.newFireCoords.push({ x: nx, y: ny });
        }
      }
    }

    if (touchedWater) {
      t.lavaAge = Math.max(0, t.lavaAge - 5);
    } else {
      t.lavaAge = Math.max(0, t.lavaAge - 1);
    }
    if (t.lavaAge <= 0) {
      coolLavaTile(ctx, t, 0.6);
    }
  } else {
    // Ecosystem recovery on scorched land once fires go out (faster with high moisture)
    if (t.terrain === 'scorched' && t.onFire <= 0 && ctx.rng() < (t.moisture > 55 ? 0.16 : 0.08)) {
      t.terrain = 'grass';
      t.fertility = Math.max(t.fertility, 48);
      ctx.markTileDirty?.(x, y);
    } else if (t.terrain === 'grass' && t.fertility > 70 && t.structure === 'none' && ctx.rng() < 0.008) {
      t.terrain = 'forest';
      t.resourceNode = 'timber';
      t.resourceAmount = 70;
      ctx.markTileDirty?.(x, y);
    }
    // Slowly regenerate timber/berries on natural tiles
    if (
      t.structure === 'none' &&
      (t.resourceNode === 'timber' || t.resourceNode === 'berries') &&
      t.resourceAmount < 90 &&
      ctx.rng() < 0.06
    ) {
      t.resourceAmount += 5;
    }
  }

}

/**
 * True when `stepElementsTile` would do anything for this tile: exactly the guards of its branches (a timer running,
 * fire, lava, scorched land, fertile bare grass, or a regrowing resource node), nothing more. The elements index
 * below keeps this set; a tile outside it is skipped without being read again.
 */
function tileNeedsElementsStep(t: Tile): boolean {
  if (t.blessedTimer > 0 || (t.floodTimer ?? 0) > 0 || t.onFire > 0) return true;
  const terrain = t.terrain;
  if (terrain === 'lava' || terrain === 'scorched') return true;
  if (t.structure !== 'none') return false;
  if (terrain === 'grass' && t.fertility > 70) return true;
  return (t.resourceNode === 'timber' || t.resourceNode === 'berries') && t.resourceAmount < 90;
}

// ---------------------------------------------------------------------------------------------------------------
// Elements index (opt-in). The elements tick used to read all 65,536 tiles every macro tick (~2.5-4.7 ms) although only
// a few thousand have anything to do (a running timer, fire, lava, scorched or regrowing land). With the index
// enabled, the tick visits only the tiles flagged in a per-world bitmap, in the same row-major order, so random draws
// happen in the same order and the result is identical.
//
// It cannot go stale silently, by construction:
//   - The bitmap is a SUPERSET of the tiles that need a step. A tile is flagged when it is registered (below) and is
//     re-evaluated with `tileNeedsElementsStep` every time it is visited; a tile that no longer needs a step is cleared.
//   - Registration: `noteElementsTile` (exported), and a wrapper the index installs on the world's `markTileDirty`
//     (every terrain / structure / flood / lava edit already calls it for the renderer), so those writers need no
//     change. `markAllRenderDirty` (bulk edit, load) forces a full walk. The wrapper is installed per world instance as
//     a non-enumerable own property, so saves, JSON and structuredClone do not see it.
//   - Tile writes that never call markTileDirty (an amphitheater's blessing, a compost yard's fertility, a unit
//     setting a tile on fire) must call `noteElementsTile`; the ones in this file and units.ts do.
//   - Safety net: a full walk (which also rebuilds the bitmap) runs every ELEMENTS_RESYNC_TICKS macro ticks, when the
//     tiles array is replaced, and when the tick counter goes backwards (load / restore). A missed registration is
//     therefore bounded to that many ticks of delay on that one tile, never permanent.
// Off by default (`setElementsIndexEnabled`): code and tests that write tile fields directly and then call
// `stepElementsTick` keep the full walk they have always had.
// ---------------------------------------------------------------------------------------------------------------

/** Macro ticks between full walks while the elements index is enabled. */
export const ELEMENTS_RESYNC_TICKS = 6;

interface ElementsIndex {
  tiles: Tile[][];
  active: Uint8Array;
  words: Uint32Array;
  lastResyncTick: number;
  lastTick: number;
  resyncNext: boolean;
}

let elementsIndexEnabled = false;
const ELEMENTS_INDEX = new WeakMap<object, ElementsIndex>();

/** Diagnostics for tests: tiles visited by list walks and by full walks since the module loaded. */
export const elementsIndexStats = { listTicks: 0, fullTicks: 0, listVisited: 0 };

export function setElementsIndexEnabled(on: boolean): void {
  elementsIndexEnabled = on;
}

export function isElementsIndexEnabled(): boolean {
  return elementsIndexEnabled;
}

/** A bulk edit that writes many tile fields without per-tile registration: the next tick walks the whole map once. */
export function requestElementsResync(ctx: WorldContext): void {
  const ix = ELEMENTS_INDEX.get(ctx);
  if (ix !== undefined) ix.resyncNext = true;
}

/** Marks a tile whose timer / fire / terrain / resource fields were written without `markTileDirty`. Cheap; always safe. */
export function noteElementsTile(ctx: WorldContext, x: number, y: number): void {
  const ix = ELEMENTS_INDEX.get(ctx);
  if (ix !== undefined && x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE) ix.active[y * MAP_SIZE + x] = 1;
}

function defineHidden(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: false });
}

/** The world's index, created (and its hooks installed) on first use; undefined when the world cannot be hooked. */
function getElementsIndex(ctx: WorldContext): ElementsIndex | undefined {
  const existing = ELEMENTS_INDEX.get(ctx);
  if (existing) return existing;
  const hooked = ctx as unknown as {
    markTileDirty?: (x: number, y: number, ...rest: unknown[]) => void;
    markAllRenderDirty?: () => void;
  };
  if (typeof hooked.markTileDirty !== 'function') return undefined;
  const active = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const ix: ElementsIndex = {
    tiles: ctx.tiles,
    active,
    words: new Uint32Array(active.buffer),
    lastResyncTick: Number.NEGATIVE_INFINITY,
    lastTick: ctx.totalTicks,
    resyncNext: true,
  };
  const origMark = hooked.markTileDirty.bind(ctx);
  defineHidden(ctx, 'markTileDirty', (x: number, y: number, ...rest: unknown[]) => {
    if (x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE) active[y * MAP_SIZE + x] = 1;
    origMark(x, y, ...rest);
  });
  if (typeof hooked.markAllRenderDirty === 'function') {
    const origAll = hooked.markAllRenderDirty.bind(ctx);
    defineHidden(ctx, 'markAllRenderDirty', () => {
      ix.resyncNext = true;
      origAll();
    });
  }
  ELEMENTS_INDEX.set(ctx, ix);
  return ix;
}

function elementsIndexNeedsFullWalk(ctx: WorldContext, ix: ElementsIndex): boolean {
  const ticks = ctx.totalTicks;
  return (
    ix.resyncNext ||
    ix.tiles !== ctx.tiles ||
    ticks < ix.lastTick ||
    ticks - ix.lastResyncTick >= ELEMENTS_RESYNC_TICKS
  );
}

/**
 * Diagnostics for tests: the tiles that need an elements step but are not flagged in the world's index (a missed
 * registration), as packed `y * MAP_SIZE + x`. Empty when the index is off, not yet built, or complete.
 */
export function findUnregisteredElementsTiles(ctx: WorldContext): number[] {
  const ix = ELEMENTS_INDEX.get(ctx);
  if (ix === undefined || ix.resyncNext || ix.tiles !== ctx.tiles) return [];
  const missed: number[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      if (ix.active[y * MAP_SIZE + x] === 0 && tileNeedsElementsStep(row[x])) missed.push(y * MAP_SIZE + x);
    }
  }
  return missed;
}

export function stepElementsTick(ctx: WorldContext): void {
  const acc: ElementsAcc = {
    newLavaCoords: [],
    newFireCoords: [],
    burningIndustrialTiles: [],
    damagedPrimaries: new Set(),
    structureDamaged: false,
    disastersOn: isCrisisEnabled(ctx, 'disasters'),
  };

  const ix = elementsIndexEnabled ? getElementsIndex(ctx) : undefined;
  if (ix === undefined) {
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = ctx.tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) stepElementsTile(ctx, row[x], x, y, acc);
    }
  } else if (elementsIndexNeedsFullWalk(ctx, ix)) {
    elementsIndexStats.fullTicks++;
    const active = ix.active;
    ix.tiles = ctx.tiles;
    ix.resyncNext = false;
    ix.lastResyncTick = ctx.totalTicks;
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = ctx.tiles[y];
      const base = y * MAP_SIZE;
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        stepElementsTile(ctx, t, x, y, acc);
        active[base + x] = tileNeedsElementsStep(t) ? 1 : 0;
      }
    }
  } else {
    elementsIndexStats.listTicks++;
    const active = ix.active;
    const words = ix.words;
    let visited = 0;
    for (let w = 0; w < words.length; w++) {
      if (words[w] === 0) continue;
      const base = w * 4;
      for (let idx = base; idx < base + 4; idx++) {
        if (active[idx] === 0) continue;
        const y = Math.floor(idx / MAP_SIZE);
        const x = idx - y * MAP_SIZE;
        const t = ctx.tiles[y][x];
        stepElementsTile(ctx, t, x, y, acc);
        active[idx] = tileNeedsElementsStep(t) ? 1 : 0;
        visited++;
      }
    }
    elementsIndexStats.listVisited += visited;
  }
  if (ix !== undefined) ix.lastTick = ctx.totalTicks;

  const { newLavaCoords, newFireCoords, burningIndustrialTiles } = acc;
  let structureDamaged = acc.structureDamaged;
  const disastersOn = acc.disastersOn;

  for (const nl of newLavaCoords) {
    const t = ctx.tiles[nl.y][nl.x];
    if (t.structure !== 'none') {
      ctx.destroyStructureAt(nl.x, nl.y, false);
      structureDamaged = true;
    }
    t.elevation = nl.elev;
    t.terrain = 'lava';
    t.lavaAge = Math.max(t.lavaAge, nl.age);
    t.onFire = 0;
    ctx.markTileDirty?.(nl.x, nl.y);
    if (ix !== undefined) ix.active[nl.y * MAP_SIZE + nl.x] = 1;
  }

  for (const nf of newFireCoords) {
    const t = ctx.tiles[nf.y][nf.x];
    t.onFire = Math.max(t.onFire, 5);
    ctx.markTileDirty?.(nf.x, nf.y);
    if (ix !== undefined) ix.active[nf.y * MAP_SIZE + nf.x] = 1;
    if (
      t.structure === 'factory' ||
      t.structure === 'power_plant' ||
      t.structure === 'substation'
    ) {
      burningIndustrialTiles.push(t);
    }
  }

  if (structureDamaged) {
    ctx.recalculatePopAndCap();
  }

  stepCascadingDisastersTick(ctx, {
    tilesFloodCleared: !disastersOn,
    burningTiles: burningIndustrialTiles,
  });
}

export function computeAreaDisc(center: Coord, radius: number): Coord[] {
  const out: Coord[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy <= radius * radius + 0.35) {
        const x = center.x + dx;
        const y = center.y + dy;
        if (inBounds(x, y)) out.push({ x, y });
      }
    }
  }
  return out;
}

export { ERA_DEFS };
