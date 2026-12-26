import { getUnitVeterancyRank, isCombatUnitRole } from './constants.ts';
import { getDeityModifiers } from './pantheon.ts';
import { getSeasonalModifiers } from './seasons.ts';
import { getRealtimeStructureCensus } from './structureCensus.ts';
import {
  collectSupplyHubsByCiv,
  evaluateNavalBlockades,
  getActiveRelicModifiers,
  markUnitHazardKilled,
  updateUnitSupplyRealtime,
} from './warfare.ts';
import type { UnitAgent, WorldContext } from '../types.ts';
import { updateDrawbridgesRealtime } from './units/drawbridges.ts';
import {
  type UnitFrameContext,
  advanceScanClock,
  anyTileWithin,
  collectAuraStructures,
  hasOtherPaladinNear,
  isMythicBoss,
  noteBlueprintSignals,
  rebuildPaladinIndex,
  tileAt,
} from './units/shared.ts';
import { stepWildlifeUnit } from './units/wildlifeHunters.ts';
import {
  collectDeadUnitsAndBounties,
  stepDefensiveVolleys,
  stepMilitaryUnit,
  stepMythicBossUnit,
  stepRaiderUnit,
} from './units/combat.ts';
import { stepCitizenRoles } from './units/citizens.ts';
import { stepServiceVehicles } from './units/transitMunicipal.ts';

// Preserved public API facade re-exports
export { CARGO_SHIP_RETRY_S } from './units/maritime.ts';
export {
  SCAN_HOLD_BASE_S,
  getBlueprintScanCountForTests,
  getEffectiveMilitaryStance,
  isUnitGarrisoned,
  noteUnitSpawned,
} from './units/shared.ts';
export { isVillagerWorkSite } from './units/citizens.ts';
export { stepHunter } from './units/wildlifeHunters.ts';
export { BRIDGE_HOLD_MAX_SEC, UNIT_BRIDGE_WAIT_MAX_SEC } from './units/drawbridges.ts';

export function stepUnitsRealtime(ctx: WorldContext, dt: number): void {
  if (dt <= 0) return;
  advanceScanClock(dt);
  noteBlueprintSignals(ctx);

  // Phase 3: Evaluate real-time Naval Blockades & Logistics Supply Hubs. These, the drawbridges and the aura lookups
  // below read only the structure census (structureCensus.ts), not all MAP_SIZE² tiles every frame.
  const census = getRealtimeStructureCensus(ctx, dt);
  evaluateNavalBlockades(ctx, census);
  const supplyHubsByCiv = collectSupplyHubsByCiv(ctx, census);
  const seasonMods = getSeasonalModifiers(ctx.season);
  updateDrawbridgesRealtime(ctx, census, dt);

  // Identify completed War Forges, Granaries, Hospitals, Barracks, Citadels, Sea Forts, and Paladins for aura lookups
  const auras = collectAuraStructures(census);
  const { hospitalsByCiv, barracksByCiv, citadelsByCiv, seaFortsByCiv } = auras;
  const paladinsByCiv = rebuildPaladinIndex(ctx.units);

  const frame: UnitFrameContext = {
    dt,
    seasonMods,
    paladinsByCiv,
    ...auras,
  };

  // 1. Star Citadel, Coastal Sea Fort, Watchtower, Arcane Sanctum & Town Hall Defensive Volleys
  stepDefensiveVolleys(ctx, citadelsByCiv, dt);

  // 2. Step Individual Agents
  let shipsById: Map<number, UnitAgent> | null = null;
  // Each role-group stepper lives in its own module under `src/sim/units/*` so every function stays well under V8's
  // 60 KiB --max-optimized-bytecode-size limit (see jitBytecodeBudget.test.ts).
  const stepUnit = (u: UnitAgent): void => {
    if (u.hp <= 0) return;
    // Troops riding a computer civ's invasion fleet (aiNaval.ts) move with their ship and do nothing else; they go
    // down with it if it sinks.
    if (u.embarkedOn !== undefined) {
      if (!shipsById) {
        shipsById = new Map();
        for (const o of ctx.units) shipsById.set(o.id, o);
      }
      const ship = shipsById.get(u.embarkedOn);
      if (ship && ship.hp > 0) {
        u.x = ship.x;
        u.y = ship.y;
        u.tx = ship.x;
        u.ty = ship.y;
      } else {
        u.hp = 0;
      }
      return;
    }
    u.cooldown = Math.max(0, u.cooldown - dt);
    u.stateTimer = Math.max(0, u.stateTimer - dt);

    const civ = ctx.getCiv(u.civId);
    if (civ) u.era = civ.era;
    const relicMods = getActiveRelicModifiers(ctx, u.civId);
    updateUnitSupplyRealtime(ctx, u, dt, supplyHubsByCiv, relicMods.extraSupplyRange);

    // Hazard check (lava burns non-flying, non-avatar units; plague weakens exposed land units)
    const under = tileAt(ctx.tiles, u.x, u.y);
    if (under && under.terrain === 'lava' && u.role !== 'dragon' && u.role !== 'avatar' && u.role !== 'airship') {
      const prevHp = u.hp;
      u.hp -= 28 * dt;
      if (prevHp > 0 && u.hp <= 0) {
        markUnitHazardKilled(u);
      }
    } else if (under && under.plagueTimer > 0 && u.role !== 'airship' && u.role !== 'avatar' && !isMythicBoss(u.role)) {
      const prevHp = u.hp;
      u.hp -= 4.2 * dt;
      if (prevHp > 0 && u.hp <= 0) {
        markUnitHazardKilled(u);
      }
    }

    // Hospital, Barracks, Citadel, Sea Fort, Paladin Valor & Relic healing/resupply for wounded friendly units
    if (civ && u.hp < u.maxHp) {
      if (anyTileWithin(hospitalsByCiv.get(civ.id), u.x, u.y, 5.2)) {
        u.hp = Math.min(u.maxHp, u.hp + 9 * dt);
      }
      if (
        anyTileWithin(barracksByCiv.get(civ.id), u.x, u.y, 4.5) ||
        anyTileWithin(citadelsByCiv.get(civ.id), u.x, u.y, 4.5)
      ) {
        u.hp = Math.min(u.maxHp, u.hp + 5.5 * dt);
      }
      if (
        u.role === 'warship' ||
        u.role === 'boat' ||
        u.role === 'ferry' ||
        u.role === 'cargo_ship' ||
        u.role === 'cruise_ship'
      ) {
        if (anyTileWithin(seaFortsByCiv.get(civ.id), u.x, u.y, 6.0)) {
          u.hp = Math.min(u.maxHp, u.hp + 7.0 * dt);
        }
      }
      if (hasOtherPaladinNear(paladinsByCiv.get(civ.id), u)) {
        u.hp = Math.min(u.maxHp, u.hp + 4.0 * dt);
      }
      if (relicMods.regenPerSec > 0 && u.inSupply !== false) {
        u.hp = Math.min(u.maxHp, u.hp + relicMods.regenPerSec * dt);
      }
      if (getUnitVeterancyRank(u.xp ?? 0) >= 2 && u.cooldown <= 0 && u.inSupply !== false) {
        u.hp = Math.min(u.maxHp, u.hp + 2.5 * dt);
      } else if (isCombatUnitRole(u.role) && u.inSupply !== false && u.cooldown <= 0) {
        u.hp = Math.min(u.maxHp, u.hp + 1.4 * dt);
      }
    }

    if (u.role === 'wildlife') {
      stepWildlifeUnit(ctx, u, dt);
      return;
    }

    if (isMythicBoss(u.role)) {
      stepMythicBossUnit(ctx, u, under, citadelsByCiv, dt);
      return;
    }

    if (u.isRaider) {
      stepRaiderUnit(ctx, u, citadelsByCiv, dt);
      return;
    }

    if (!civ || !civ.isAlive) {
      u.hp = 0;
      return;
    }

    const deityMods = getDeityModifiers(
      civ.deityAspect,
      civ.deityPerkTier ?? 1,
      (civ.festivalTimer ?? 0) > 0
    );

    if (stepCitizenRoles(ctx, u, civ, deityMods, frame)) return;
    if (stepServiceVehicles(ctx, u, civ, deityMods, dt)) return;
    stepMilitaryUnit(ctx, u, civ, relicMods, deityMods, frame);
  };
  for (const u of ctx.units) stepUnit(u);

  // 3. Collect Dead Units, Award Boss Bounties & Drop Champion War Relics!
  collectDeadUnitsAndBounties(ctx);
}
