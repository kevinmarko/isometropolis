/** Clearing part of a bored tunnel never leaves a dangling tube end or an orphan portal. */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Tile } from '../types.ts';

const Y = 35;

// Hill x 34..38 on low grass; the bore is entry 33, tube 34..38, exit 39.
function boredTunnel(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (let y = 30; y <= 41; y++) {
    for (let x = 30; x <= 41; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
    }
  }
  for (let x = 34; x <= 38; x++) {
    w.tiles[Y][x].terrain = 'mountain';
    w.tiles[Y][x].elevation = 3;
  }
  const plan = w.planCorridor({ tool: 'civ_road', start: { x: 31, y: Y }, end: { x: 41, y: Y } });
  expect(plan.tunnelBores).toHaveLength(1);
  w.applyCorridorPlan(plan, { approveTunnel: true, tool: 'civ_road' });
  return w;
}

const tubeXs = (w: WorldState) => {
  const out: number[] = [];
  for (let x = 30; x <= 41; x++) if (w.tiles[Y][x].tunnelTube) out.push(x);
  return out;
};

const snapshot = (w: WorldState) => {
  const out: string[] = [];
  for (let x = 30; x <= 41; x++) {
    const t = w.tiles[Y][x];
    out.push(`${x}:${t.structure}:${t.isTunnel ? 1 : 0}:${JSON.stringify(t.tunnelTube ?? null)}`);
  }
  return out.join('|');
};

/** Every maximal run of tube tiles must be 2+ long with a mouth at both ends and no mouth inside. */
function expectConsistent(w: WorldState): void {
  const xs = tubeXs(w);
  for (let x = 30; x <= 41; x++) {
    const t: Tile = w.tiles[Y][x];
    expect(Boolean(t.isTunnel)).toBe(Boolean(t.tunnelTube));
  }
  let i = 0;
  while (i < xs.length) {
    let j = i;
    while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
    expect(j - i + 1).toBeGreaterThanOrEqual(2);
    for (let k = i; k <= j; k++) {
      const tube = w.tiles[Y][xs[k]].tunnelTube!;
      const isEnd = k === i || k === j;
      expect(Boolean(tube.isPortal)).toBe(isEnd);
      if (isEnd) expect(tube.portalDir).toBe(k === i ? 6 : 2);
      else expect(tube.portalDir).toBeUndefined();
    }
    i = j + 1;
  }
}

describe('demolishing part of a tunnel', () => {
  it('starts as one tube with a mouth at each end', () => {
    const w = boredTunnel();
    expect(tubeXs(w)).toEqual([33, 34, 35, 36, 37, 38, 39]);
    expectConsistent(w);
  });

  it('an interior tile leaves two tunnels, each with its own mouth', () => {
    const w = boredTunnel();
    const before = snapshot(w);
    expect(w.applyToolToTiles('smite_clear', [{ x: 36, y: Y }]).appliedCount).toBe(1);
    expect(tubeXs(w)).toEqual([33, 34, 35, 37, 38, 39]);
    expectConsistent(w);
    expect(w.tiles[Y][35].tunnelTube?.isPortal).toBe(true);
    expect(w.tiles[Y][35].tunnelTube?.portalDir).toBe(2);
    expect(w.tiles[Y][37].tunnelTube?.portalDir).toBe(6);
    expect(w.undo().restored).toBe(true);
    expect(snapshot(w)).toBe(before);
  });

  it('a portal tile promotes the next tube tile to the new mouth', () => {
    const w = boredTunnel();
    const before = snapshot(w);
    w.applyToolToTiles('smite_clear', [{ x: 33, y: Y }]);
    expect(tubeXs(w)).toEqual([34, 35, 36, 37, 38, 39]);
    expectConsistent(w);
    expect(w.tiles[Y][34].tunnelTube?.portalDir).toBe(6);
    expect(w.undo().restored).toBe(true);
    expect(snapshot(w)).toBe(before);
  });

  it('a sliver left with no room for a tube is cleared, not left as an orphan portal', () => {
    const w = boredTunnel();
    const before = snapshot(w);
    w.applyToolToTiles('smite_clear', [{ x: 34, y: Y }]);
    // 33 alone, cut off from the rest
    expect(w.tiles[Y][33].tunnelTube).toBeUndefined();
    expect(w.tiles[Y][33].isTunnel).toBeFalsy();
    expectConsistent(w);
    expect(w.undo().restored).toBe(true);
    expect(snapshot(w)).toBe(before);
  });

  it('clearing a dragged stretch of interior tiles leaves two consistent mouths', () => {
    const w = boredTunnel();
    const before = snapshot(w);
    w.applyToolToTiles('smite_clear', [{ x: 35, y: Y }, { x: 36, y: Y }, { x: 37, y: Y }]);
    expect(tubeXs(w)).toEqual([33, 34, 38, 39]);
    expectConsistent(w);
    expect(w.undo().restored).toBe(true);
    expect(snapshot(w)).toBe(before);
  });

  it('clearing the whole tunnel removes every tube tile', () => {
    const w = boredTunnel();
    const line = [];
    for (let x = 33; x <= 39; x++) line.push({ x, y: Y });
    w.applyToolToTiles('smite_clear', line);
    expect(tubeXs(w)).toEqual([]);
    expectConsistent(w);
  });
});
