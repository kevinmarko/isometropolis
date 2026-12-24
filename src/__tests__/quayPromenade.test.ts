/**
 * AD11 (docs/art-direction/ad11_civic_industry.md): a row of shore quays reads as one continuous promenade. Where the
 * next lot along the shore is also a quay, the paving apron runs on to the lot edge (no ring and no kerb between the
 * two); the side that faces open water, and any side that faces a street or empty ground, keeps its inset.
 */
import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { buildQuay } from '../render3d/buildings/industrial.ts';

const N = 14;
const APRON = rgb('#cfa474');
const INLAY = rgb('#e8cd96');

function tilesWithShore(quayXs: number[]): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null } as unknown as Tile);
    rows.push(row);
  }
  // open water to the south (world +Z) of row 6, a street along row 5
  for (let y = 7; y < N; y++) for (let x = 0; x < N; x++) Object.assign(rows[y][x], { terrain: 'water', elevation: 0 });
  for (let x = 0; x < N; x++) rows[5][x].structure = 'road';
  for (const x of quayXs) rows[6][x].structure = 'quay';
  return rows;
}

/** World X extent of the apron's top face (the only flat apron-coloured surface at y = 0.014) for the quay at (tx, 6). */
function paintExtent(tiles: Tile[][], tx: number, colour: readonly number[], topY: number): { x0: number; x1: number; z0: number; z1: number } {
  const ty = 6;
  const mk = (): GeoBatch => new GeoBatch().enableLod();
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const rot = frontRot(tiles, tx, ty, 1, 1);
  const f = new Frame(b, tx + 0.5, ty + 0.5, 0, rot);
  const none = [false, false, false, false];
  const water = [true, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx], st: 'quay', tx, ty, w: 1, h: 1, y0: 0, f,
    hu: f.odd ? 0.5 : 0.5, hv: 0.5, style: 'brick', theme: 'auto_era', level: 2, density: 2, era: 3,
    r: (salt: number) => hash01(tx, ty, salt), tiles, state: undefined as never,
    waterSides: localSides(water, rot), waterWorld: water, railSides: localSides(none, rot), railWorld: none,
    lit: 0.7, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer',
  };
  buildQuay(lot);
  const bat = b.s;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < bat.pos.length; i += 9) {
    const ys = [bat.pos[i + 1], bat.pos[i + 4], bat.pos[i + 7]];
    if (Math.abs(Math.max(...ys) - topY) > 1e-6 || Math.abs(Math.min(...ys) - topY) > 1e-6) continue;
    const c = [bat.col[i], bat.col[i + 1], bat.col[i + 2]];
    if (Math.abs(c[0] - colour[0]) + Math.abs(c[1] - colour[1]) + Math.abs(c[2] - colour[2]) > 0.02) continue;
    for (const k of [0, 3, 6]) {
      x0 = Math.min(x0, bat.pos[i + k]); x1 = Math.max(x1, bat.pos[i + k]);
      z0 = Math.min(z0, bat.pos[i + k + 2]); z1 = Math.max(z1, bat.pos[i + k + 2]);
    }
  }
  return { x0, x1, z0, z1 };
}

const apronExtent = (tiles: Tile[][], tx: number): { x0: number; x1: number; z0: number; z1: number } => paintExtent(tiles, tx, APRON, 0.014);
/** The pale cobble inlay along the water edge sits on the deck (y = 0.028). */
const inlayExtent = (tiles: Tile[][], tx: number): { x0: number; x1: number; z0: number; z1: number } => paintExtent(tiles, tx, INLAY, 0.028);

describe('quay promenade continuity', () => {
  const eps = 1e-6;

  it('a lone quay keeps its 0.014 inset on every side', () => {
    const e = apronExtent(tilesWithShore([5]), 5);
    expect(e.x0).toBeCloseTo(5.014, 5);
    expect(e.x1).toBeCloseTo(5.986, 5);
    expect(e.z0).toBeCloseTo(6.014, 5);
    expect(e.z1).toBeCloseTo(6.986, 5);
  });

  it('the middle of three quays runs its paving on to both lot edges along the shore', () => {
    const e = apronExtent(tilesWithShore([4, 5, 6]), 5);
    expect(e.x0).toBeLessThan(5 + eps);
    expect(e.x1).toBeGreaterThan(6 - eps);
    // never joined across the street or over open water
    expect(e.z0).toBeCloseTo(6.014, 5);
    expect(e.z1).toBeCloseTo(6.986, 5);
  });

  it('the end of a row joins only the side that faces the next quay', () => {
    const e = apronExtent(tilesWithShore([4, 5]), 4);
    expect(e.x0).toBeCloseTo(4.014, 5);
    expect(e.x1).toBeGreaterThan(5 - eps);
    const e2 = apronExtent(tilesWithShore([4, 5]), 5);
    expect(e2.x0).toBeLessThan(5 + eps);
    expect(e2.x1).toBeCloseTo(5.986, 5);
  });

  it('the pale inlay stripe along the water edge runs on into the next quay, and stops short at the end of a row', () => {
    const lone = inlayExtent(tilesWithShore([5]), 5);
    expect(lone.x0).toBeCloseTo(5.1, 5);
    expect(lone.x1).toBeCloseTo(5.9, 5);
    const mid = inlayExtent(tilesWithShore([4, 5, 6]), 5);
    expect(mid.x0).toBeLessThan(5 + eps);
    expect(mid.x1).toBeGreaterThan(6 - eps);
    const end = inlayExtent(tilesWithShore([4, 5]), 5);
    expect(end.x0).toBeLessThan(5 + eps);
    expect(end.x1).toBeCloseTo(5.9, 5);
  });
});
