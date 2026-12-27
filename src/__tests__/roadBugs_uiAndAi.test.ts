/**
 * Road-build bug repros: UI flow (engine side of the road tool) and city-AI road building.
 * Each it.fails(...) is a CONFIRMED bug: it passes today and will flip to a failure once the bug is fixed
 * (then change it to it(...)). Plain it(...) are guard rails that currently hold.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { BRIDGE_KIND_DEFS } from '../sim/constants.ts';
import type { BridgeKind } from '../types.ts';

const SX = 34;
const SY = 52;

/** A dry owned strip (y-3..y+3, x-1..x+12) with the chosen civ's auto-build off. */
function dryStrip(world: WorldState): number {
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  for (let yy = SY - 3; yy <= SY + 3; yy++) {
    for (let xx = SX - 1; xx <= SX + 12; xx++) {
      const t = world.tiles[yy][xx];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 20;
      t.structure = 'none';
      t.roadStyle = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.ownerCivId = civ.id;
      t.pollution = 0;
      t.landValue = 45;
    }
  }
  return civ.id;
}

function makeWater(world: WorldState, x0: number, x1: number, deep = false): void {
  for (let x = x0; x <= x1; x++) {
    const t = world.tiles[SY][x];
    t.elevation = 0;
    t.terrain = deep ? 'deep_water' : 'water';
  }
}

function drag(world: WorldState, x0: number, x1: number) {
  return world.planCorridor({ tool: 'civ_road', start: { x: x0, y: SY }, end: { x: x1, y: SY } });
}

describe('road tool: bridge planning and commit (UI flow, engine side)', () => {
  it('dragging a road across an EXISTING bridge re-buys it (new group id, new kind, full cost again)', () => {
    const world = cachedWorldFromKey('road-bugs-ui:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    dryStrip(world);
    makeWater(world, SX + 3, SX + 4);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.wood = civ.stone = civ.gold = 5000;

    const first = drag(world, SX, SX + 7);
    expect(first.bridgeSpans.length).toBe(1);
    world.applyCorridorPlan(first, { bridgeKind: 'stone_arch', tool: 'civ_road' });
    const groupBefore = world.tiles[SY][SX + 3].bridgeGroupId;
    expect(groupBefore).toBeDefined();
    const goldAfterFirst = civ.gold;

    // Player drags the road again over the finished bridge (e.g. extending the road past it) with another kind armed.
    const second = drag(world, SX, SX + 9);
    // BUG: the planner still reports the already-bridged water tiles as a span to build.
    expect(second.bridgeSpans.length).toBe(0);
    world.applyCorridorPlan(second, { bridgeKind: 'steel_truss', tool: 'civ_road' });
    expect(world.tiles[SY][SX + 3].bridgeGroupId).toBe(groupBefore);
    expect(world.tiles[SY][SX + 3].bridgeKind).toBe('stone_arch');
    // only the 2 new road tiles may cost anything
    expect(goldAfterFirst - civ.gold).toBeLessThan(BRIDGE_KIND_DEFS.steel_truss.goldCost);
  });

  it('a corridor that ENDS in water builds a bridge to nowhere (dead-end deck, no landing tile)', () => {
    const world = cachedWorldFromKey('road-bugs-ui:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    dryStrip(world);
    makeWater(world, SX + 4, SX + 12);
    world.infiniteMana = true;
    const plan = drag(world, SX, SX + 6); // ends 2 tiles into open water
    const res = world.applyCorridorPlan(plan, { bridgeKind: 'stone_arch', tool: 'civ_road' });
    const last = world.tiles[SY][SX + 6];
    const beyond = world.tiles[SY][SX + 7];
    const deckEndsInWater = last.structure === 'bridge' && beyond.elevation === 0 && beyond.structure === 'none';
    // Expected: plan invalid/trimmed, or nothing built, rather than a dangling deck.
    expect(res.appliedCount === 0 || !deckEndsInWater).toBe(true);
  });

  it('cost is charged for the bridge kind that was armed at PLAN time, not the kind the player picked in the dialog', () => {
    const world = cachedWorldFromKey('road-bugs-ui:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    dryStrip(world);
    makeWater(world, SX + 3, SX + 4);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.wood = civ.stone = civ.gold = 5000;
    expect(world.activeBridgeKind).toBe('stone_arch');
    const plan = drag(world, SX, SX + 6); // planned (and previewed) while stone_arch is active
    const before = { w: civ.wood, s: civ.stone, g: civ.gold };
    // main.ts: dialog callback -> setBridgeKind(bk); applyCorridorPlan(plan, { bridgeKind: bk })
    world.setBridgeKind('wooden_trestle');
    world.applyCorridorPlan(plan, { bridgeKind: 'wooden_trestle', tool: 'civ_road' });
    const spent = { w: before.w - civ.wood, s: before.s - civ.stone, g: before.g - civ.gold };
    const t = BRIDGE_KIND_DEFS.wooden_trestle;
    const roadTilesCost = world.planCorridor({ tool: 'civ_road', start: { x: SX, y: SY }, end: { x: SX + 6, y: SY }, bridgeKind: 'wooden_trestle' }).cost;
    // Expected: spent == cost of the trestle plan (stone 0 for the bridge span), but the stone_arch price was taken.
    expect(spent.s).toBe(roadTilesCost.stone);
    expect(t.stoneCost).toBe(0);
  });

  it('engine accepts a bridge kind that is illegal for the span (era / deep water / max span)', () => {
    const world = cachedWorldFromKey('road-bugs-ui:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    dryStrip(world);
    makeWater(world, SX + 2, SX + 9, true); // 8 tiles of DEEP water
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 1;
    civ.wood = civ.stone = civ.gold = 9999;
    const kind: BridgeKind = 'wooden_trestle'; // shallow only, max 6, and main.ts falls back to activeBridgeKind unprompted
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: SX, y: SY }, end: { x: SX + 11, y: SY } });
    expect(plan.bridgeSpans[0].waterDepth).toBe('deep');
    const res = world.applyCorridorPlan(plan, { bridgeKind: kind, tool: 'civ_road' });
    expect(res.appliedCount).toBe(0); // BUG: the whole deep strait is bridged with a shallow-only 6-tile kind
  });

  it('a corridor whose tiles are all skipped still takes the resources and says nothing', () => {
    const world = cachedWorldFromKey('road-bugs-ui:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    dryStrip(world);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.wood = civ.stone = civ.gold = 500;
    const rival = world.civs.find((c) => c.id !== civ.id)!;
    for (let x = SX + 2; x <= SX + 5; x++) {
      const t = world.tiles[SY][x];
      t.ownerCivId = rival.id;
      t.structure = 'house';
    }
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: SX + 2, y: SY }, end: { x: SX + 5, y: SY } });
    const before = civ.wood + civ.stone + civ.gold;
    const res = world.applyCorridorPlan(plan, { tool: 'civ_road' });
    expect(res.appliedCount).toBe(0);
    // Expected: no charge and a reason the HUD can show (finishCommit only announces when res.reason is set).
    expect(civ.wood + civ.stone + civ.gold).toBe(before);
    expect(res.reason).toBeTruthy();
  });

  it('undo of a road drag removes only the road; sim time keeps running', () => {
    const world = cachedWorldFromKey('road-bugs-ui:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    dryStrip(world);
    world.infiniteMana = true;
    world.applyToolToTiles('civ_road', [{ x: SX, y: SY }]);
    const tickAtBuild = world.totalTicks;
    for (let i = 0; i < 3; i++) world.stepWorldTick();
    expect(world.totalTicks).toBe(tickAtBuild + 3);
    world.undo();
    expect(world.tiles[SY][SX].structure).toBe('none');
    expect(world.totalTicks).toBe(tickAtBuild + 3);
  }, 120000);
});

describe('city AI vs player-removed bridges (when Auto-Build is turned on)', () => {
  /** Roads on both banks of a 2-tile channel next to the capital, bridged, then the bridge is demolished. */
  function setup(): { world: WorldState; cx: number; cy: number; civId: number } {
    const world = cachedWorldFromKey('road-bugs-ui:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ = world.getChosenCiv();
    expect(civ.autoBuild).toBe(false);
    const cap = civ.capital!;
    const cy = cap.y;
    const cx = cap.x;
    world.infiniteMana = true;
    // strip east of the capital: land x+1,x+2 | water x+3,x+4 | land x+5,x+6
    for (let x = cx + 1; x <= cx + 6; x++) {
      for (const yy of [cy - 1, cy, cy + 1]) {
        const t = world.tiles[yy][x];
        t.structure = 'none';
        t.zone = 'none';
        t.ownerCivId = civ.id;
        t.elevation = 1;
        t.terrain = 'grass';
        t.roadStyle = undefined;
      }
    }
    for (const x of [cx + 3, cx + 4]) {
      for (const yy of [cy - 1, cy, cy + 1]) {
        world.tiles[yy][x].elevation = 0;
        world.tiles[yy][x].terrain = 'water';
      }
    }
    civ.autoBuild = false; // build the fixture by hand, then flip it back on
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: cx + 1, y: cy }, end: { x: cx + 6, y: cy } });
    world.applyCorridorPlan(plan, { bridgeKind: 'stone_arch', tool: 'civ_road' });
    return { world, cx, cy, civId: civ.id };
  }

  it('AI auto-build re-lays a bridge the player just demolished (and the new one has no bridgeGroupId/bridgeKind)', () => {
    const { world, cx, cy, civId } = setup();
    expect(world.tiles[cy][cx + 3].structure).toBe('bridge');
    world.getChosenCiv().autoBuild = true;
    world.stepWorldTick(); // let roadConnected settle with the bridge in place
    const cleared = world.applyToolToTiles('smite_clear', [
      { x: cx + 3, y: cy },
      { x: cx + 4, y: cy },
    ]);
    expect(cleared.appliedCount).toBe(2);
    expect(world.tiles[cy][cx + 3].structure).toBe('none');
    for (let i = 0; i < 4; i++) world.stepWorldTick();
    const rebuilt = world.tiles[cy][cx + 3].structure === 'bridge' || world.tiles[cy][cx + 4].structure === 'bridge';
    expect(world.getCiv(civId)?.autoBuild).toBe(true);
    // Expected (player intent): the demolished span stays gone.
    expect(rebuilt).toBe(false);
  }, 120000);

  it('bridges laid by linkDisconnectedRoadIslands carry bridgeGroupId, bridgeKind and roadDir (like player bridges)', () => {
    const { world, cx, cy } = setup();
    // The span is lost without a player demolition (no stamp), e.g. a disaster: the AI may re-bridge it.
    for (const x of [cx + 3, cx + 4]) {
      const bt = world.tiles[cy][x];
      world.destroyStructureAt(x, cy, false);
      expect(bt.structure).toBe('none');
    }
    world.getChosenCiv().autoBuild = true;
    for (let i = 0; i < 4; i++) world.stepWorldTick();
    const t = world.tiles[cy][cx + 3];
    expect(t.structure).toBe('bridge'); // precondition: the AI did rebuild it
    expect(t.bridgeGroupId).toBeDefined();
    expect(t.bridgeKind).toBeDefined();
    expect(t.roadDir).toBeDefined();
  }, 120000);
});

describe('seeded world invariants (living_pantheon 2026, autoBuild on): guard rail, holds today', () => {
  it('no dry bridges, no groupless bridges, no dead-end bridges after 120 ticks', () => {
    const world = cachedWorldFromKey('road-bugs-ui:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.getChosenCiv().autoBuild = true;
    for (let i = 0; i < 120; i++) world.stepWorldTick();
    const H = world.tiles.length;
    const isBr = (s: string) => s === 'bridge' || s === 'drawbridge' || s === 'rail_bridge';
    const problems: string[] = [];
    const seen = new Set<string>();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < H; x++) {
        const t = world.tiles[y][x];
        if (!isBr(t.structure)) continue;
        if (t.elevation !== 0) problems.push(`dry bridge ${x},${y}`);
        if (t.bridgeGroupId === undefined) problems.push(`no group ${x},${y}`);
        if (t.bridgeKind === undefined) problems.push(`no kind ${x},${y}`);
        if (seen.has(`${x},${y}`)) continue;
        seen.add(`${x},${y}`);
        const stack = [[x, y]];
        const land = new Set<string>();
        while (stack.length) {
          const [cx, cy] = stack.pop()!;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= H || ny >= H) continue;
            const n = world.tiles[ny][nx];
            if (isBr(n.structure)) {
              if (!seen.has(`${nx},${ny}`)) {
                seen.add(`${nx},${ny}`);
                stack.push([nx, ny]);
              }
            } else if (n.elevation > 0 && n.structure !== 'none') land.add(`${nx},${ny}`);
          }
        }
        if (land.size < 2) problems.push(`dead-end bridge at ${x},${y}`);
      }
    }
    expect(problems).toEqual([]);
  }, 240000);
});
