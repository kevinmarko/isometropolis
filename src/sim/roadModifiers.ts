import {
  MAP_SIZE,
  type Coord,
  type RoadModifierKind,
  type Tile,
} from '../types.ts';
import type { WorldState } from './engine.ts';
import { getEffectiveRoadStyle } from './constants.ts';
import { evaluateCitySystems } from './citySystems.ts';

export type RoadModifierTileFlag =
  | 'hasStreetTrees'
  | 'hasWideSidewalks'
  | 'hasSoundBarriers'
  | 'hasBikeLane'
  | 'hasBusLane'
  | 'heavyTrafficBan';

export interface RoadModifierDef {
  kind: RoadModifierKind;
  label: string;
  icon: string;
  goldCost: number;
  woodCost: number;
  stoneCost: number;
  flag: RoadModifierTileFlag;
  summary: string;
}

export const ROAD_MODIFIER_DEFS: Record<RoadModifierKind, RoadModifierDef> = {
  trees: {
    kind: 'trees',
    label: 'Street Trees',
    icon: '🌳',
    goldCost: 3,
    woodCost: 2,
    stoneCost: 0,
    flag: 'hasStreetTrees',
    summary: 'Plants street trees along outer sidewalks (+3 land value, -25% road smog, -15% road noise).',
  },
  wide_sidewalks: {
    kind: 'wide_sidewalks',
    label: 'Wide Sidewalks',
    icon: '🚶',
    goldCost: 4,
    woodCost: 0,
    stoneCost: 2,
    flag: 'hasWideSidewalks',
    summary: 'Widens sidewalks into pedestrian promenades (+2 land value, boosts walkability).',
  },
  sound_barriers: {
    kind: 'sound_barriers',
    label: 'Sound Barriers',
    icon: '🔇',
    goldCost: 5,
    woodCost: 0,
    stoneCost: 3,
    flag: 'hasSoundBarriers',
    summary: 'Installs acoustic sound walls along road or highway edges (-60% road noise).',
  },
  bike_lane: {
    kind: 'bike_lane',
    label: 'Protected Bike Lane',
    icon: '🚲',
    goldCost: 2,
    woodCost: 1,
    stoneCost: 0,
    flag: 'hasBikeLane',
    summary: 'Adds a painted protected bikeway along streets, avenues, bridges, canals, or quays.',
  },
  bus_lane: {
    kind: 'bus_lane',
    label: 'Dedicated Bus Lane',
    icon: '🚌',
    goldCost: 3,
    woodCost: 0,
    stoneCost: 1,
    flag: 'hasBusLane',
    summary: 'Reserves a curbside lane for buses and streetcars on paved surface roads.',
  },
  truck_ban: {
    kind: 'truck_ban',
    label: 'Heavy Traffic Ban',
    icon: '🚫',
    goldCost: 1,
    woodCost: 0,
    stoneCost: 0,
    flag: 'heavyTrafficBan',
    summary: 'Diverts through-freight trucks off this street while keeping local deliveries flowing.',
  },
};

function isModifierFlagOn(t: Tile, kind: RoadModifierKind): boolean {
  switch (kind) {
    case 'trees':
      return Boolean(t.hasStreetTrees);
    case 'wide_sidewalks':
      return Boolean(t.hasWideSidewalks);
    case 'sound_barriers':
      return Boolean(t.hasSoundBarriers);
    case 'bike_lane':
      return Boolean(t.hasBikeLane);
    case 'bus_lane':
      return Boolean(t.hasBusLane);
    case 'truck_ban':
      return Boolean(t.heavyTrafficBan);
  }
}

function setModifierFlag(t: Tile, kind: RoadModifierKind, enabled: boolean): void {
  const val = enabled ? true : undefined;
  switch (kind) {
    case 'trees':
      t.hasStreetTrees = val;
      break;
    case 'wide_sidewalks':
      t.hasWideSidewalks = val;
      break;
    case 'sound_barriers':
      t.hasSoundBarriers = val;
      break;
    case 'bike_lane':
      t.hasBikeLane = val;
      break;
    case 'bus_lane':
      t.hasBusLane = val;
      break;
    case 'truck_ban':
      t.heavyTrafficBan = val;
      break;
  }
}

/**
 * Checks whether an existing road/corridor tile accepts an in-place modifier without changing `tile.roadStyle`.
 */
export function isRoadModifierEligible(t: Tile | undefined, kind: RoadModifierKind): boolean {
  if (!t || t.terrain === 'lava') return false;
  const isTunnel = Boolean(t.isTunnel || t.tunnelTube);
  const isSunken = Boolean(t.sunkenHighway);
  const isRoadOrBridge = t.structure === 'road' || t.structure === 'bridge';
  const rStyle = isRoadOrBridge ? getEffectiveRoadStyle(t) : null;
  const isHighwayStyle = rStyle === 'highway' || rStyle === 'highway_elevated';

  switch (kind) {
    case 'trees':
    case 'wide_sidewalks':
      return (
        t.structure === 'road' &&
        !isTunnel &&
        !isSunken &&
        !isHighwayStyle &&
        rStyle !== 'dirt'
      );
    case 'sound_barriers':
      if (isTunnel) return false;
      if (t.elevatedDeck?.kind === 'highway') return true;
      if (t.structure === 'highway_ramp' || t.structure === 'highway_interchange') return true;
      return isRoadOrBridge && rStyle !== 'dirt';
    case 'bike_lane':
      if (isTunnel || isSunken) return false;
      if (isRoadOrBridge) {
        return !isHighwayStyle && rStyle !== 'bike_green';
      }
      return t.structure === 'pedestrian_street' || t.structure === 'canal' || t.structure === 'quay';
    case 'bus_lane':
    case 'truck_ban':
      return (
        isRoadOrBridge &&
        !isTunnel &&
        !isSunken &&
        !isHighwayStyle &&
        rStyle !== 'dirt'
      );
  }
}

export interface RoadModifierResult {
  ok: boolean;
  changed: number;
  enabled: boolean;
  costGold: number;
  reason?: string;
}

/**
 * Toggles an in-place road modifier across `coords` as a single atomic Undo edit.
 * Never mutates `tile.roadStyle`. Charges modest resources only when enabling (and not in `infiniteMana`).
 */
export function toggleRoadModifier(
  world: WorldState,
  coords: readonly Coord[],
  kind: RoadModifierKind,
  forceValue?: boolean
): RoadModifierResult {
  const def = ROAD_MODIFIER_DEFS[kind];
  const chosen = world.getChosenCiv();
  const seen = new Set<number>();
  const eligible: Tile[] = [];

  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    if (c.x < 0 || c.y < 0 || c.x >= MAP_SIZE || c.y >= MAP_SIZE) continue;
    const key = c.y * MAP_SIZE + c.x;
    if (seen.has(key)) continue;
    seen.add(key);
    const t = world.tiles[c.y]?.[c.x];
    if (!t) continue;
    if (t.ownerCivId !== null && t.ownerCivId !== chosen.id) continue;
    if (!isRoadModifierEligible(t, kind)) continue;
    eligible.push(t);
  }

  if (eligible.length === 0) {
    return {
      ok: false,
      changed: 0,
      enabled: false,
      costGold: 0,
      reason: `No eligible road tiles here for ${def.label}.`,
    };
  }

  const targetVal = forceValue !== undefined ? forceValue : !isModifierFlagOn(eligible[0], kind);
  const toChange = eligible.filter((t) => isModifierFlagOn(t, kind) !== targetVal);

  if (toChange.length === 0) {
    return { ok: true, changed: 0, enabled: targetVal, costGold: 0 };
  }

  const needGold = targetVal && !world.infiniteMana ? toChange.length * def.goldCost : 0;
  const needWood = targetVal && !world.infiniteMana ? toChange.length * def.woodCost : 0;
  const needStone = targetVal && !world.infiniteMana ? toChange.length * def.stoneCost : 0;

  if (
    targetVal &&
    !world.infiniteMana &&
    (chosen.gold < needGold || chosen.wood < needWood || chosen.stone < needStone)
  ) {
    return {
      ok: false,
      changed: 0,
      enabled: targetVal,
      costGold: 0,
      reason: `${chosen.name} needs ${needGold} gold${needWood ? `, ${needWood} wood` : ''}${needStone ? `, ${needStone} stone` : ''} for ${def.label}.`,
    };
  }

  const { result } = world.runAsOneEdit(
    `${targetVal ? 'Add' : 'Remove'} ${def.label}`,
    (): RoadModifierResult => {
      if (targetVal && !world.infiniteMana) {
        chosen.gold -= needGold;
        chosen.wood -= needWood;
        chosen.stone -= needStone;
      }
      for (let i = 0; i < toChange.length; i++) {
        const t = toChange[i];
        setModifierFlag(t, kind, targetVal);
        world.markTileDirty(t.x, t.y, true, 'road');
      }
      evaluateCitySystems(world, { reuseBorders: true });
      return {
        ok: true,
        changed: toChange.length,
        enabled: targetVal,
        costGold: needGold,
      };
    },
    (res) => res.changed > 0
  );

  return result;
}
