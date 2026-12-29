import { isElevatedDeckOverhead } from '../elRailPlacement.ts';
import {
  STRUCTURE_DEFS,
  eraWeight,
  getMultiTileSize,
  isMegaWonder,
  isMultiTile,
} from '../constants.ts';
import { unitsWaitingAtBridge } from '../../render3d/dynamic/drawbridgeState.ts';
import { builderProgressPerSecond } from '../construction.ts';
import { noteElementsTile } from '../elements.ts';
import { excavateRuinsTile, isUnexploredRuin } from '../tourism.ts';
import { isReservedDeposit } from '../mineSites.ts';
import { villagerLoadShare } from '../cityMarket.ts';
import { isCrisisEnabled } from '../crisisSettings.ts';
import { findNearestEmergencyShelter } from '../evacuation.ts';
import {
  type Civilization,
  MAP_SIZE,
  type Tile,
  type UnitAgent,
  type WorldContext,
} from '../../types.ts';
import {
  type DeityMods,
  type UnitFrameContext,
  areCivsNonHostile,
  findBuilderBlueprint,
  findDropoff,
  findNearestTile,
  isHostilePair,
  moveUnit,
  tileAt,
} from './shared.ts';
import { damageUnit, findNearestFoe } from './combat.ts';

/**
 * Whether an idle villager of `civ` walks to this tile to work: a finished work building of a civ it is not at war
 * with, or bare ground with a berry, timber, stone or gold-ore node left in it. Coal and oil never count: a seam is
 * dug only by a Coal Mine, a field pumped only by an Oil Derrick, and villagers carry neither. That also covers the
 * deposit under a standing mine or derrick.
 */
export function isVillagerWorkSite(ctx: WorldContext, civ: Civilization, t: Tile, needFood: boolean): boolean {
  return (
    (t.ownerCivId !== null &&
      areCivsNonHostile(ctx, civ.id, t.ownerCivId) &&
      t.buildProgress >= 100 &&
      ((needFood && t.structure === 'farm') ||
        t.structure === 'farm' ||
        t.structure === 'lumber_camp' ||
        t.structure === 'mine' ||
        t.structure === 'workshop' ||
        t.structure === 'factory' ||
        t.structure === 'office_tower' ||
        t.structure === 'market' ||
        t.structure === 'emporium' ||
        t.structure === 'food_plant' ||
        t.structure === 'brewery' ||
        t.structure === 'furniture_mill' ||
        t.structure === 'textile_plant' ||
        t.structure === 'electronics_plant' ||
        t.structure === 'logistics_hub' ||
        t.structure === 'pharma_lab' ||
        t.structure === 'auto_plant' ||
        t.structure === 'department_store' ||
        t.structure === 'boutique_arcade' ||
        t.structure === 'business_park' ||
        t.structure === 'showroom' ||
        t.structure === 'data_center' ||
        t.structure === 'grocer' ||
        t.structure === 'bistro' ||
        t.structure === 'taproom' ||
        t.structure === 'cocktail_bar')) ||
    (t.elevation > 0 && t.resourceNode !== 'none' && !isReservedDeposit(t) && t.resourceAmount > 0)
  );
}

function completeBlueprintTile(ctx: WorldContext, bp: Tile): void {
  if (isMultiTile(bp) && bp.multiTileOrigin) {
    const { w: mw, h: mh } = getMultiTileSize(bp);
    for (let sy = 0; sy < mh; sy++) {
      for (let sx = 0; sx < mw; sx++) {
        const sib = ctx.tiles[bp.multiTileOrigin.y + sy]?.[bp.multiTileOrigin.x + sx];
        if (sib && sib.structure === bp.structure) {
          sib.buildProgress = 100;
          ctx.markTileDirty?.(sib.x, sib.y, false, 'progress');
        }
      }
    }
  } else {
    ctx.markTileDirty?.(bp.x, bp.y, false, 'progress');
  }
  ctx.recalculatePopAndCap();
}

/**
 * Advances a realtime construction site by `delta`, keeping multi-tile siblings synced and marking tiles dirty
 * whenever progress crosses a 10% visual stage bucket or finishes at 100%.
 */
function advanceBlueprintTile(ctx: WorldContext, bp: Tile, delta: number): boolean {
  const orig =
    isMultiTile(bp) && bp.multiTileOrigin
      ? ctx.tiles[bp.multiTileOrigin.y]?.[bp.multiTileOrigin.x]
      : undefined;
  const target = orig && orig.structure === bp.structure ? orig : bp;
  const prev = Math.max(target.buildProgress, bp.buildProgress);
  const next = Math.min(100, prev + delta);
  target.buildProgress = next;
  bp.buildProgress = next;
  if (next >= 100) {
    completeBlueprintTile(ctx, target);
    return true;
  }
  if (((prev / 10) | 0) !== ((next / 10) | 0)) {
    if (isMultiTile(target) && target.multiTileOrigin) {
      const { w: mw, h: mh } = getMultiTileSize(target);
      for (let sy = 0; sy < mh; sy++) {
        for (let sx = 0; sx < mw; sx++) {
          const sib = ctx.tiles[target.multiTileOrigin.y + sy]?.[target.multiTileOrigin.x + sx];
          if (sib && sib.structure === target.structure) {
            sib.buildProgress = next;
            ctx.markTileDirty?.(sib.x, sib.y, false, 'progress');
          }
        }
      }
    } else {
      ctx.markTileDirty?.(target.x, target.y, false, 'progress');
    }
  }
  return false;
}

function tryVillagerFerryCrossing(ctx: WorldContext, civ: Civilization, u: UnitAgent): boolean {
  const curDist = Math.hypot(u.tx - u.x, u.ty - u.y);
  const nearFerry = ctx.transitLines.find((l) => {
    if (l.mode !== 'ferry' || !l.path || l.path.length < 2) return false;
    if (
      !areCivsNonHostile(ctx, civ.id, ctx.tiles[l.from.y]?.[l.from.x]?.ownerCivId ?? l.civId) ||
      !areCivsNonHostile(ctx, civ.id, ctx.tiles[l.to.y]?.[l.to.x]?.ownerCivId ?? l.civId)
    ) {
      return false;
    }
    const nearFrom = Math.hypot(l.from.x + 0.5 - u.x, l.from.y + 0.5 - u.y) <= 6;
    const toDist = Math.hypot(l.to.x + 0.5 - u.tx, l.to.y + 0.5 - u.ty);
    if (nearFrom && toDist <= 14 && toDist + 1.0 < curDist) return true;
    const nearTo = Math.hypot(l.to.x + 0.5 - u.x, l.to.y + 0.5 - u.y) <= 6;
    const fromDist = Math.hypot(l.from.x + 0.5 - u.tx, l.from.y + 0.5 - u.ty);
    return nearTo && fromDist <= 14 && fromDist + 1.0 < curDist;
  });
  if (!nearFerry) return false;
  const destEnd =
    Math.hypot(nearFerry.from.x + 0.5 - u.x, nearFerry.from.y + 0.5 - u.y) <= 6
      ? nearFerry.to
      : nearFerry.from;
  u.x = destEnd.x + 0.5;
  u.y = destEnd.y + 0.5;
  return true;
}

export function stepCitizenRoles(
  ctx: WorldContext,
  u: UnitAgent,
  civ: Civilization,
  deityMods: DeityMods,
  frame: UnitFrameContext
): boolean {
  const { dt, seasonMods, granariesByCiv, citadelsByCiv } = frame;

  if (u.role === 'avatar') {
    u.hp = Math.min(u.maxHp, u.hp + 10 * dt);
    // Radiant healing aura + accelerated building
    for (const ally of ctx.units) {
      if (ally.civId === u.civId && ally.id !== u.id && ally.hp > 0 && ally.hp < ally.maxHp) {
        if (Math.hypot(ally.x - u.x, ally.y - u.y) <= 3.5) {
          ally.hp = Math.min(ally.maxHp, ally.hp + 12 * dt);
        }
      }
    }
    const nearBp = findNearestTile(
      ctx.tiles,
      u.x,
      u.y,
      2.5,
      (t) => t.ownerCivId === civ.id && t.structure !== 'none' && t.buildProgress < 100
    );
    if (nearBp) {
      advanceBlueprintTile(ctx, nearBp, 20 * dt);
    }

    // Engage nearby bosses or war enemies
    const { foe, dist: bestD } = findNearestFoe(ctx, u, 12);

    if (foe) {
      u.tx = foe.x;
      u.ty = foe.y;
      if (bestD <= 2.3 && u.cooldown <= 0) {
        u.cooldown = 0.85;
        damageUnit(ctx, foe, u.attack, citadelsByCiv, u);
        ctx.spawnEffect({
          type: 'shockwave',
          x: foe.x,
          y: foe.y,
          timer: 0.45,
          maxTimer: 0.45,
          color: '#fde047',
        });
      } else {
        moveUnit(ctx, u, dt, 4.4, 'flying');
      }
    } else if (u.orderType === 'move' && u.orderX !== undefined && u.orderY !== undefined) {
      u.tx = u.orderX;
      u.ty = u.orderY;
      if (moveUnit(ctx, u, dt, 4.2, 'flying')) {
        u.orderType = undefined;
        u.state = 'patrol';
      }
    } else {
      // March to commanded point or rally banner, or orbit capital
      const target = u.state === 'move' ? { x: u.tx, y: u.ty } : civ.rallyPoint;
      if (target) {
        u.tx = target.x + (civ.rallyPoint ? 0.5 : 0);
        u.ty = target.y + (civ.rallyPoint ? 0.5 : 0);
        if (moveUnit(ctx, u, dt, 3.8, 'flying')) {
          u.state = 'patrol';
        }
      } else if (u.stateTimer <= 0 && civ.capital) {
        u.tx = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.x + (ctx.rng() - 0.5) * 8));
        u.ty = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.y + (ctx.rng() - 0.5) * 8));
        u.stateTimer = 2.5;
        moveUnit(ctx, u, dt, 2.8, 'flying');
      } else {
        moveUnit(ctx, u, dt, 2.8, 'flying');
      }
    }
    return true;
  }

  if (u.role === 'builder') {
    if (civ.evacuationActive && isCrisisEnabled(ctx, 'disasters')) {
      const sh = findNearestEmergencyShelter(ctx.tiles, civ.id, u.x, u.y);
      if (sh) {
        u.tx = sh.x + 0.5;
        u.ty = sh.y + 0.5;
        if (Math.hypot(u.tx - u.x, u.ty - u.y) > 1.4) {
          u.state = 'move';
          moveUnit(ctx, u, dt, 3.5, 'land');
        } else {
          u.state = 'idle';
        }
        return true;
      }
    }
    if (u.state === 'idle') {
      const bp = findBuilderBlueprint(ctx, civ, u);
      if (bp) {
        u.tx = bp.x + 0.5;
        u.ty = bp.y + 0.5;
        u.state = 'move';
      } else if (u.stateTimer <= 0 && civ.capital) {
        u.tx = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.x + (ctx.rng() - 0.5) * 5));
        u.ty = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.y + (ctx.rng() - 0.5) * 5));
        moveUnit(ctx, u, dt, 2.2, 'land');
        u.stateTimer = 1.6;
      }
    } else if (u.state === 'move') {
      const arrived = moveUnit(ctx, u, dt, 3.2, 'land');
      const distBp = Math.hypot(u.tx - u.x, u.ty - u.y);
      if (distBp <= 1.8 && (arrived || distBp < 0.2)) {
        u.state = 'work';
      } else if (arrived) {
        if (!tryVillagerFerryCrossing(ctx, civ, u)) {
          u.state = 'idle';
          u.stateTimer = 1.2;
        }
      }
    } else if (u.state === 'work') {
      u.animPhase += dt * 11;
      const bp = tileAt(ctx.tiles, u.tx, u.ty);
      if (!bp || bp.structure === 'none' || bp.buildProgress >= 100 || Math.hypot(u.tx - u.x, u.ty - u.y) > 2.2) {
        u.state = 'idle';
      } else {
        const gain = builderProgressPerSecond(bp, bp.blessedTimer > 0, deityMods.buildSpeedMult) * dt;
        if (advanceBlueprintTile(ctx, bp, gain)) {
          ctx.spawnEffect({
            type: 'spark',
            x: bp.x + 0.5,
            y: bp.y + 0.5,
            timer: 0.6,
            maxTimer: 0.6,
            color: civ.accentColor,
          });
          u.state = 'idle';
        }
      }
    }
    return true;
  }

  if (u.role === 'villager') {
    if (civ.evacuationActive && isCrisisEnabled(ctx, 'disasters')) {
      const sh = findNearestEmergencyShelter(ctx.tiles, civ.id, u.x, u.y);
      if (sh) {
        u.tx = sh.x + 0.5;
        u.ty = sh.y + 0.5;
        u.carryType = 'none';
        u.carryAmount = 0;
        u.railDestX = undefined;
        if (Math.hypot(u.tx - u.x, u.ty - u.y) > 1.4) {
          u.state = 'move';
          moveUnit(ctx, u, dt, 3.5, 'land');
        } else {
          u.state = 'idle';
        }
        return true;
      }
    }
    if (u.state === 'idle') {
      if (u.stateTimer > 0) return true;
      const originX = civ.capital?.x ?? u.homeX;
      const originY = civ.capital?.y ?? u.homeY;
      const needFood = civ.food < 110;
      const hasNonHostilePartner = ctx.civs.some(
        (o) => o.isAlive && o.id !== civ.id && areCivsNonHostile(ctx, civ.id, o.id)
      );
      const searchR = hasNonHostilePartner ? 26 : 18;
      const target = findNearestTile(ctx.tiles, originX, originY, searchR, (t) =>
        isVillagerWorkSite(ctx, civ, t, needFood)
      );
      if (target) {
        u.tx = target.x + 0.5;
        u.ty = target.y + 0.5;
        u.railDestX = target.ownerCivId ?? civ.id;
        u.state = 'move';
      } else {
        u.tx = Math.max(2, Math.min(MAP_SIZE - 3, originX + (ctx.rng() - 0.5) * 6));
        u.ty = Math.max(2, Math.min(MAP_SIZE - 3, originY + (ctx.rng() - 0.5) * 6));
        u.railDestX = undefined;
        u.state = 'move';
      }
    } else if (u.state === 'move') {
      if (u.railDestX !== undefined && u.railDestX !== civ.id && !areCivsNonHostile(ctx, civ.id, u.railDestX)) {
        u.railDestX = undefined;
        u.state = 'idle';
        return true;
      }
      const prevX = u.x;
      const prevY = u.y;
      const arrived = moveUnit(ctx, u, dt, 2.7, 'land');
      const distToTarget = Math.hypot(u.tx - u.x, u.ty - u.y);
      if (distToTarget <= 1.8 && (arrived || distToTarget < 0.2)) {
        u.state = 'work';
        u.stateTimer = 1.05;
      } else if (
        (arrived || Math.hypot(u.x - prevX, u.y - prevY) < 0.01 * dt) &&
        distToTarget > 1.8 &&
        !unitsWaitingAtBridge.has(u)
      ) {
        if (!tryVillagerFerryCrossing(ctx, civ, u)) {
          u.railDestX = undefined;
          u.state = 'idle';
          u.stateTimer = 1.0;
        }
      }
    } else if (u.state === 'work') {
      u.animPhase += dt * 10;
      if (Math.hypot(u.tx - u.x, u.ty - u.y) > 2.2) {
        u.railDestX = undefined;
        u.state = 'idle';
        u.stateTimer = 0.8;
        return true;
      }
      if (u.stateTimer <= 0) {
        const site = tileAt(ctx.tiles, u.tx, u.ty);
        if (site && site.ownerCivId !== null && !areCivsNonHostile(ctx, civ.id, site.ownerCivId)) {
          u.carryType = 'none';
          u.carryAmount = 0;
          u.railDestX = undefined;
          u.state = 'idle';
          return true;
        }
        // Villagers cannot carry coal or oil and never dig a seam or pump a field (only a Coal Mine or Oil Derrick
        // does, in the economy step), so a villager who ends up on one, bare or under a mine, gathers nothing and
        // takes nothing off it.
        if (site && isReservedDeposit(site)) {
          u.carryType = 'none';
          u.carryAmount = 0;
          u.railDestX = undefined;
          u.state = 'idle';
          u.stateTimer = 0.8;
          return true;
        }
        let kind: UnitAgent['carryType'] = 'food';
        let amt = 8;
        if (site) {
          if (site.structure === 'farm' || site.resourceNode === 'berries') {
            kind = 'food';
            if (site.structure === 'farm') {
              amt = 10 + (site.level - 1) * 4;
              const granaries = granariesByCiv.get(site.ownerCivId ?? civ.id);
              if (granaries && granaries.some((g) => Math.hypot(g.x - site.x, g.y - site.y) <= 4.5)) {
                amt = Math.round(amt * 1.35);
              }
            } else {
              amt = 7;
            }
            amt = Math.max(1, Math.round(amt * seasonMods.harvestMult * deityMods.harvestMult));
          } else if (site.structure === 'lumber_camp' || site.resourceNode === 'timber') {
            kind = 'wood';
            amt = site.structure === 'lumber_camp' ? 10 : 8;
          } else if (site.structure === 'workshop') {
            kind = 'wood';
            amt = 11 + (site.level - 1) * 3;
          } else if (site.structure === 'factory' || site.structure === 'office_tower' || site.structure === 'market' || site.structure === 'emporium') {
            kind = 'gold';
            amt = 13 + (site.level - 1) * 4;
          } else if (site.structure === 'mine' || site.resourceNode === 'stone') {
            kind = 'stone';
            amt = site.structure === 'mine' ? 9 : 6;
          } else if (site.resourceNode === 'gold_ore') {
            kind = 'gold';
            amt = 7;
          }
          if (site.structure === 'none' && site.resourceAmount > 0) {
            site.resourceAmount = Math.max(0, site.resourceAmount - 5);
            noteElementsTile(ctx, site.x, site.y);
            if (site.resourceAmount === 0) {
              site.resourceNode = 'none';
              if (site.terrain === 'forest') site.terrain = 'grass';
            }
          }
          if (site.blessedTimer > 0) amt = Math.round(amt * 1.6);
        }
        u.carryType = kind;
        u.carryAmount = amt * villagerLoadShare(ctx, civ);
        const drop = findDropoff(ctx, civ, u.x, u.y);
        u.tx = drop.x;
        u.ty = drop.y;
        u.state = 'return';
      }
    } else if (u.state === 'return') {
      const prevX = u.x;
      const prevY = u.y;
      const arrived = moveUnit(ctx, u, dt, 2.5, 'land');
      const distToDrop = Math.hypot(u.tx - u.x, u.ty - u.y);
      if (arrived && distToDrop > 1.8) {
        if (tryVillagerFerryCrossing(ctx, civ, u)) {
          return true;
        }
        // Blocked on shore with no ferry: discard unreachable return leg cleanly
        u.carryType = 'none';
        u.carryAmount = 0;
        u.railDestX = undefined;
        u.state = 'idle';
        u.stateTimer = 1.0;
        return true;
      }
      if (arrived || distToDrop < 0.2) {
        if (u.railDestX !== undefined && u.railDestX !== civ.id) {
          const host = ctx.getCiv(u.railDestX);
          if (host && areCivsNonHostile(ctx, civ.id, host.id)) {
            civ.gold += Math.max(2, Math.round(u.carryAmount * 0.6));
            host.gold += 2;
            host.knowledge += 0.3;
          }
        } else {
          if (u.carryType === 'food') civ.food += u.carryAmount;
          else if (u.carryType === 'wood') civ.wood += u.carryAmount;
          else if (u.carryType === 'stone') civ.stone += u.carryAmount;
          else if (u.carryType === 'gold') civ.gold += u.carryAmount;
        }
        civ.knowledge += 0.6;
        u.carryType = 'none';
        u.carryAmount = 0;
        u.railDestX = undefined;
        u.state = 'idle';
      } else if (
        Math.hypot(u.x - prevX, u.y - prevY) < 0.01 * dt &&
        distToDrop > 1.8 &&
        !unitsWaitingAtBridge.has(u)
      ) {
        tryVillagerFerryCrossing(ctx, civ, u);
      }
    }
    return true;
  }

  if (u.role === 'priest') {
    if (u.state === 'idle') {
      // Missionary Pilgrimage: peaceful/devout priests may convert non-hostile rival border tiles
      const missionTarget =
        ctx.rng() < 0.3
          ? findNearestTile(
              ctx.tiles,
              civ.capital?.x ?? u.x,
              civ.capital?.y ?? u.y,
              26,
              (t) =>
                t.ownerCivId !== null &&
                t.ownerCivId !== civ.id &&
                !isHostilePair(ctx, civ.id, t.ownerCivId) &&
                t.elevation > 0 &&
                t.terrain !== 'lava' &&
                !t.historic &&
                !isMegaWonder(t.structure) &&
                !isMultiTile(t) &&
                t.structure !== 'town_hall' &&
                t.structure !== 'wonder' &&
                t.structure !== 'dock' &&
                t.structure !== 'airdock' &&
                t.structure !== 'cargo_seaport' &&
                t.structure !== 'ferry_terminal' &&
                t.structure !== 'ferry_transit_hub' &&
                t.structure !== 'transit_hub'
            )
          : null;
      if (missionTarget) {
        u.tx = missionTarget.x + 0.5;
        u.ty = missionTarget.y + 0.5;
        u.carryType = 'lore';
        u.state = 'move';
      } else {
        const shrine = findNearestTile(
          ctx.tiles,
          civ.capital?.x ?? u.x,
          civ.capital?.y ?? u.y,
          20,
          (t) =>
            t.ownerCivId === civ.id &&
            t.buildProgress >= 100 &&
            (t.structure === 'shrine' || t.structure === 'wonder' || t.structure === 'town_hall')
        );
        if (shrine) {
          u.tx = shrine.x + 0.35 + (ctx.rng() - 0.5) * 0.4;
          u.ty = shrine.y + 0.65 + (ctx.rng() - 0.5) * 0.4;
          u.carryType = 'none';
          u.state = 'move';
        }
      }
    } else if (u.state === 'move') {
      if (moveUnit(ctx, u, dt, 2.35, 'land')) {
        u.state = 'work';
        u.stateTimer = u.carryType === 'lore' ? 1.8 : 2.6;
      }
    } else if (u.state === 'work') {
      u.animPhase += dt * 4;
      if (u.stateTimer <= 0) {
        if (u.carryType === 'lore') {
          const site = tileAt(ctx.tiles, u.x, u.y);
          if (
            site &&
            site.ownerCivId !== null &&
            site.ownerCivId !== civ.id &&
            !isHostilePair(ctx, civ.id, site.ownerCivId) &&
            !site.historic &&
            !isMegaWonder(site.structure) &&
            !isMultiTile(site) &&
            site.structure !== 'town_hall' &&
            site.structure !== 'wonder' &&
            site.structure !== 'dock' &&
            site.structure !== 'airdock' &&
            site.structure !== 'cargo_seaport' &&
            site.structure !== 'ferry_terminal' &&
            site.structure !== 'ferry_transit_hub' &&
            site.structure !== 'transit_hub'
          ) {
            const prevCiv = ctx.getCiv(site.ownerCivId);
            // The player's missionaries take the land and leave an unexplored ruin for the player to choose about.
            const keepRuin = civ.id === ctx.chosenCivId && isUnexploredRuin(site);
            if (site.structure === 'ruins' && !site.excavated && !keepRuin) {
              excavateRuinsTile(ctx, civ, site);
            }
            site.ownerCivId = civ.id;
            // Tents do not stay on land that changes hands.
            if (site.hasEncampment) {
              site.hasEncampment = undefined;
              ctx.markTileDirty?.(site.x, site.y);
            }
            if (!keepRuin && (site.structure === 'none' || site.structure === 'ruins') && !isElevatedDeckOverhead(site, ctx.tiles)) {
              const shrineDef = STRUCTURE_DEFS.shrine;
              site.ruinArtifactSeed = undefined;
              site.structure = 'shrine';
              site.structureEra = civ.era;
              site.level = 1;
              site.hp = shrineDef.maxHp;
              site.maxHp = shrineDef.maxHp;
              site.buildProgress = 100;
            }
            ctx.recalculatePopAndCap();
            ctx.addFaith(civ.id === ctx.chosenCivId ? 5 : 2);
            ctx.spawnEffect({
              type: 'faith_mote',
              x: u.x,
              y: u.y,
              timer: 1.35,
              maxTimer: 1.35,
              color: '#f472b6',
              label: 'Converted!',
            });
            ctx.addChronicle(
              `${civ.name} missionaries converted a border tile from ${prevCiv?.name ?? 'rivals'}!`,
              civ.id === ctx.chosenCivId ? 'good' : 'info',
              { x: site.x, y: site.y }
            );
          }
          u.carryType = 'none';
          u.state = 'idle';
          return true;
        }
        const isChosen = civ.id === ctx.chosenCivId;
        const faithGain = isChosen ? 3 : 1.5;
        ctx.addFaith(faithGain);
        civ.knowledge += 2.2 + eraWeight(civ.era) * 0.6;
        ctx.spawnEffect({
          type: 'faith_mote',
          x: u.x,
          y: u.y,
          timer: 1.15,
          maxTimer: 1.15,
          color: '#fde047',
          label: isChosen ? '+3 ⚡' : undefined,
        });
        u.state = 'idle';
      }
    }
    return true;
  }

  if (u.role === 'scholar') {
    if (u.state === 'idle') {
      const dest =
        findNearestTile(
          ctx.tiles,
          u.x,
          u.y,
          22,
          (t) =>
            t.ownerCivId === civ.id &&
            t.buildProgress >= 100 &&
            Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 1.5 &&
            (t.structure === 'academy' ||
              t.structure === 'shrine' ||
              t.structure === 'wonder' ||
              t.structure === 'town_hall')
        ) ??
        findNearestTile(
          ctx.tiles,
          civ.capital?.x ?? u.x,
          civ.capital?.y ?? u.y,
          22,
          (t) =>
            t.ownerCivId === civ.id &&
            t.buildProgress >= 100 &&
            (t.structure === 'academy' || t.structure === 'town_hall')
        );
      if (dest) {
        u.tx = dest.x + 0.35 + (ctx.rng() - 0.5) * 0.4;
        u.ty = dest.y + 0.65 + (ctx.rng() - 0.5) * 0.4;
        u.state = 'move';
      }
    } else if (u.state === 'move') {
      if (moveUnit(ctx, u, dt, 2.4, 'land')) {
        u.state = 'work';
        u.stateTimer = 2.3;
      }
    } else if (u.state === 'work') {
      u.animPhase += dt * 4.5;
      if (u.stateTimer <= 0) {
        const isChosen = civ.id === ctx.chosenCivId;
        const loreGain = 4.5 + eraWeight(civ.era) * 1.2;
        civ.knowledge += loreGain;
        if (isChosen) ctx.addFaith(1);
        ctx.spawnEffect({
          type: 'faith_mote',
          x: u.x,
          y: u.y,
          timer: 1.05,
          maxTimer: 1.05,
          color: '#38bdf8',
          label: isChosen ? '+Lore' : undefined,
        });
        u.state = 'idle';
      }
    }
    return true;
  }

  return false;
}
