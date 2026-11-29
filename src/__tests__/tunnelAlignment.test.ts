import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { tunnelPortalOutDir } from '../sim/roadPlanner.ts';

// Hill in the middle of a 12x12 patch of low grass; tunnel interior is the elevation-3 band.
function patch(): WorldState {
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
  return w;
}

function hill(w: WorldState, cells: Array<[number, number]>) {
  for (const [x, y] of cells) {
    w.tiles[y][x].terrain = 'mountain';
    w.tiles[y][x].elevation = 3;
  }
}

function bore(w: WorldState, tool: 'civ_road' | 'civ_rail', start: [number, number], end: [number, number], extra = {}) {
  const plan = w.planCorridor({ tool, start: { x: start[0], y: start[1] }, end: { x: end[0], y: end[1] }, ...extra });
  expect(plan.tunnelBores).toHaveLength(1);
  w.applyCorridorPlan(plan, { approveTunnel: true, tool });
  return plan.tunnelBores[0];
}

describe('tunnel portals face their approach', () => {
  it('W to E drag: west portal faces west (6), east portal faces east (2)', () => {
    const w = patch();
    hill(w, [[34, 35], [35, 35]]);
    const b = bore(w, 'civ_road', [31, 35], [38, 35]);
    expect(w.tiles[35][b.entry.x].tunnelTube?.portalDir).toBe(6);
    expect(w.tiles[35][b.exit.x].tunnelTube?.portalDir).toBe(2);
  });

  it('E to W drag gives the same mouths', () => {
    const w = patch();
    hill(w, [[34, 35], [35, 35]]);
    bore(w, 'civ_road', [38, 35], [31, 35]);
    expect(w.tiles[35][33].tunnelTube?.portalDir).toBe(6);
    expect(w.tiles[35][36].tunnelTube?.portalDir).toBe(2);
  });

  it('N to S and S to N drags: north portal faces north (0), south portal faces south (4)', () => {
    for (const [s, e] of [[[35, 31], [35, 38]], [[35, 38], [35, 31]]] as Array<[[number, number], [number, number]]>) {
      const w = patch();
      hill(w, [[35, 34], [35, 35]]);
      bore(w, 'civ_road', s, e);
      expect(w.tiles[33][35].tunnelTube?.portalDir).toBe(0);
      expect(w.tiles[36][35].tunnelTube?.portalDir).toBe(4);
      expect(w.tiles[34][35].tunnelTube?.portalDir).toBeUndefined();
    }
  });

  it('a rail tunnel gets rail tubes with the same mouths', () => {
    const w = patch();
    hill(w, [[34, 35], [35, 35]]);
    bore(w, 'civ_rail', [31, 35], [38, 35]);
    expect(w.tiles[35][33].tunnelTube?.kind).toBe('rail');
    expect(w.tiles[35][33].structure).toBe('rail_track');
    expect(w.tiles[35][33].tunnelTube?.portalDir).toBe(6);
    expect(w.tiles[35][36].tunnelTube?.portalDir).toBe(2);
  });

  it('a 45-degree bore stays connected through the hill and its mouths face open ground', () => {
    const w = patch();
    hill(w, [[34, 34], [35, 35]]);
    const b = bore(w, 'civ_road', [32, 32], [38, 38], { straightLock: true, allowDiagonal: true });
    expect(b.entry).toEqual({ x: 33, y: 33 });
    expect(b.exit).toEqual({ x: 36, y: 36 });
    // Diagonal links live in diagEdges: every tile on the line needs its SE/NW bit, bore tiles included
    expect((w.tiles[34][34].diagEdges ?? 0) & 2).toBe(2);
    expect((w.tiles[34][34].diagEdges ?? 0) & 8).toBe(8);
    expect((w.tiles[35][35].diagEdges ?? 0) & 8).toBe(8);
    const inDir = w.tiles[33][33].tunnelTube?.portalDir;
    const outDir = w.tiles[36][36].tunnelTube?.portalDir;
    expect([0, 2, 4, 6]).toContain(inDir);
    expect([0, 2, 4, 6]).toContain(outDir);
    // Never face back into the tube
    expect([2, 4]).not.toContain(inDir);
    expect([0, 6]).not.toContain(outDir);
  });

  it('a diagonal mouth picks the side that opens onto lower ground', () => {
    const w = patch();
    // Mouth at (33,33), tube continues SE. North (33,32) is low, west (32,33) is raised.
    w.tiles[33][32].elevation = 2;
    expect(tunnelPortalOutDir(w.tiles, { x: 33, y: 33 }, { x: 34, y: 34 }, 'EW')).toBe(0);
    w.tiles[33][32].elevation = 1;
    w.tiles[32][33].elevation = 2;
    expect(tunnelPortalOutDir(w.tiles, { x: 33, y: 33 }, { x: 34, y: 34 }, 'NS')).toBe(6);
  });
});
