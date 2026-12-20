/**
 * The stock botanical_dome (Biodome) look must follow the house dark-lot rule: a lot that is unpowered, abandoned,
 * damaged or scorched (burning) emits ZERO emissive, while a powered intact dome still glows (art-review SKILL 3.4).
 * The scorched case used to keep glowing because the builder only looked at `abandoned || damaged`.
 */
import { describe, expect, it } from 'vitest';
import { LANDMARK_BUILDERS } from '../render3d/buildings/landmarks.ts';
import { buildBiomeDomes } from '../render3d/buildings/civicVariants.ts';
import { Frame, hash01, localSides, type Lot } from '../render3d/buildings/kit.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import type { Tile } from '../types.ts';

const N = 16;
const ROTS = [0, 1, 2, 3] as const;

function mkTiles(): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null } as unknown as Tile);
    rows.push(row);
  }
  return rows;
}

interface Batches {
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
}

interface Opts {
  rot?: number;
  lit?: number;
  abandoned?: boolean;
  damaged?: boolean;
  scorched?: boolean;
  lod?: boolean;
  seed?: number;
  /** Draw the era 4+ alternative dome (`buildBiomeDomes`) instead of the stock one. */
  biome?: boolean;
}

/** Draw the stock dome on a hand-made 2x2 lot (the dome's real footprint) with the given lighting flags. */
function drawDome(o: Opts = {}): Batches {
  const tiles = mkTiles();
  const tx = 6, ty = 6, w = 2, h = 2;
  const rot = o.rot ?? 0;
  const mk = (): GeoBatch => (o.lod ? new GeoBatch().enableLod() : new GeoBatch());
  const b: Batches = { s: mk(), e: mk(), g: mk(), m: mk() };
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) tiles[ty + dy][tx + dx].structure = 'botanical_dome';
  const seed = o.seed ?? 0;
  const lot: Lot = {
    t: tiles[ty][tx],
    st: 'botanical_dome',
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: f.odd ? h / 2 : w / 2,
    hv: f.odd ? w / 2 : h / 2,
    style: 'brick',
    theme: 'auto_era',
    level: 2,
    density: 2,
    era: 4,
    r: (salt: number) => hash01(tx + seed * 17, ty + seed * 31, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, rot),
    waterWorld: none,
    railSides: localSides(none, rot),
    railWorld: none,
    lit: o.lit ?? 0.7,
    abandoned: !!o.abandoned,
    damaged: !!o.damaged,
    scorched: !!o.scorched,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
  };
  if (o.biome) buildBiomeDomes(lot);
  else LANDMARK_BUILDERS.botanical_dome(lot);
  return b;
}

const all = (b: Batches): GeoBatch[] => [b.s, b.e, b.g, b.m];

/** Brightest non-smoke emissive value over every vertex of every batch. */
function maxEmis(b: Batches): number {
  let m = 0;
  for (const bat of all(b)) for (const e of bat.emis) if (!isSmokeEmis(e) && e > m) m = e;
  return m;
}

/** How many vertices carry a non-smoke emissive above zero. */
function glowingVertices(b: Batches): number {
  let n = 0;
  for (const bat of all(b)) for (const e of bat.emis) if (!isSmokeEmis(e) && e > 0) n++;
  return n;
}

const triangles = (b: Batches): number => all(b).reduce((acc, bat) => acc + bat.vertexCount / 3, 0);

describe('stock botanical_dome emissive follows the dark-lot rule', () => {
  it('a powered, intact dome still glows (domes, drum windows, cupola and pond)', () => {
    for (const rot of ROTS) {
      const lit = drawDome({ rot, lit: 0.7 });
      expect(maxEmis(lit), `rot ${rot}`).toBeGreaterThan(2);
      expect(glowingVertices(lit), `rot ${rot}`).toBeGreaterThan(100);
    }
  });

  it('an unpowered dome (lit 0) has no emissive vertices', () => {
    for (const rot of ROTS) expect(glowingVertices(drawDome({ rot, lit: 0 })), `rot ${rot}`).toBe(0);
  });

  it('an abandoned or damaged dome has no emissive vertices even when the lot is still lit', () => {
    for (const rot of ROTS) {
      expect(glowingVertices(drawDome({ rot, lit: 0.7, abandoned: true })), `abandoned rot ${rot}`).toBe(0);
      expect(glowingVertices(drawDome({ rot, lit: 0.7, damaged: true })), `damaged rot ${rot}`).toBe(0);
    }
  });

  it('a scorched (burning) dome has no emissive vertices, in the near and far LOD alike', () => {
    for (const rot of ROTS) {
      for (const lod of [false, true]) {
        const b = drawDome({ rot, lit: 0.7, scorched: true, lod });
        expect(glowingVertices(b), `scorched rot ${rot} lod ${lod}`).toBe(0);
        expect(maxEmis(b), `scorched rot ${rot} lod ${lod}`).toBe(0);
      }
    }
  });

  it('every dark state combined with a seed sweep stays at zero, and a lit dome of the same seed does not', () => {
    for (let seed = 0; seed < 6; seed++) {
      expect(maxEmis(drawDome({ seed, lit: 0.7 })), `seed ${seed} lit`).toBeGreaterThan(0);
      for (const flags of [{ lit: 0 }, { abandoned: true }, { damaged: true }, { scorched: true }] as Opts[]) {
        expect(maxEmis(drawDome({ seed, ...flags })), `seed ${seed} ${JSON.stringify(flags)}`).toBe(0);
      }
    }
  });

  it('a scorched dome keeps its garden and glass (it goes dark, it does not disappear)', () => {
    const lit = drawDome({ lit: 0.7 });
    const scorched = drawDome({ lit: 0.7, scorched: true });
    expect(triangles(scorched)).toBeGreaterThan(triangles(lit) * 0.9);
    expect(glowingVertices(scorched)).toBe(0);
  });
});

describe('the era 4+ biome dome variant follows the same dark-lot rule', () => {
  it('a powered biome dome glows, and unpowered, abandoned, damaged or scorched ones do not', () => {
    for (const rot of ROTS) {
      expect(maxEmis(drawDome({ rot, lit: 0.7, biome: true })), `lit rot ${rot}`).toBeGreaterThan(0);
      for (const flags of [{ lit: 0 }, { abandoned: true }, { damaged: true }, { scorched: true }] as Opts[]) {
        expect(maxEmis(drawDome({ rot, lit: 0.7, biome: true, ...flags })), `rot ${rot} ${JSON.stringify(flags)}`).toBe(0);
      }
    }
  });
});
