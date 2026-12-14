// Airports at night and in snowy Winter: what stays lit after midnight, that the runway paving stays dark enough
// for the snow shader to plough it, and that no two faces z-fight (near and far detail, powered or not).
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { GeoBatch, windowCellKey } from '../render3d/geoKit.ts';
import { windowOffFraction } from '../render3d/materials3d.ts';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import type { StructureType } from '../types.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { OX, OY, ctxFor, resetPatch } from './helpers/render3dProbe.ts';

const PIECES: readonly StructureType[] = ['airfield', 'control_tower', 'air_terminal', 'hangar', 'jet_bridge'];

const world = new WorldState();
const mesh = new TerrainMeshCache();

function buildAirport(st: StructureType, rot: 0 | 1 | 2 | 3, powered: boolean): ChunkBatches {
  resetPatch(world);
  const dims = getFixedMultiTileDims(st, rot) ?? { w: 1, h: 1 };
  const multi = dims.w * dims.h > 1;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = world.tiles[OY + dy][OX + dx];
      t.structure = st;
      t.powered = powered;
      t.missingUtility = powered ? 'none' : 'power';
      t.hp = t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.buildingRot = rot;
      t.multiTileOrigin = multi ? { x: OX, y: OY } : null;
      t.multiTileSize = multi ? { ...dims } : null;
    }
  }
  world.markAllRenderDirty();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const ctx = ctxFor(world, mesh, 1, 1);
  for (const b of [ctx.batches.solid, ctx.batches.emissive, ctx.batches.glass, ctx.batches.metal]) b.enableLod();
  buildBuildingsChunk(ctx);
  return ctx.batches;
}

const batchesOf = (b: ChunkBatches): GeoBatch[] => [b.solid, b.emissive, b.glass, b.metal];
const withLod = (b: ChunkBatches, lod: 'lodNear' | 'lodFar'): GeoBatch[] => [...batchesOf(b), ...batchesOf(b).map((x) => x[lod]!)];

interface Win {
  e: number;
  /** What the window shader hashes: faces with the same key switch on and off together. */
  key: string;
}

/** Lit glass triangles of a lot (near detail). */
function litGlass(b: ChunkBatches): Win[] {
  const out: Win[] = [];
  for (const g of [b.glass, b.glass.lodNear!]) {
    for (let i = 0; i < g.pos.length; i += 9) {
      const e = g.emis[i / 3] ?? 0;
      if (e <= 0) continue;
      const cell = windowCellKey((g.pos[i] + g.pos[i + 3] + g.pos[i + 6]) / 3, (g.pos[i + 2] + g.pos[i + 5] + g.pos[i + 8]) / 3);
      const tint = Math.floor((g.col[i] + g.col[i + 1] * 7.3 + g.col[i + 2] * 13.1) * 2048);
      out.push({ e, key: `${cell}:${tint}` });
    }
  }
  return out;
}

/** materials3d.ts office band: emissive 0.12..0.228 maps to a brightness, and the bright end rarely switches off. */
const offShare = (e: number): number => windowOffFraction(1, true) * ((e - 0.12) * 10 > 0.78 ? 0.35 : 1);

describe('airports at night', () => {
  it('the control tower cab is lit all night (steady band, not the window schedule)', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      expect(litGlass(buildAirport('control_tower', rot, true)).some((w) => w.e >= 2.5 && w.e < 3)).toBe(true);
    }
  });

  it('the terminal and the jet bridge keep most of a lot lit after midnight, in panes that switch separately', () => {
    for (const st of ['air_terminal', 'jet_bridge'] as const) {
      for (const rot of [0, 1, 2, 3] as const) {
        const wins = litGlass(buildAirport(st, rot, true));
        expect(wins.length).toBeGreaterThan(0);
        for (const w of wins) {
          expect(w.e).toBeLessThanOrEqual(0.228);
          expect(offShare(w.e), `${st} off share`).toBeLessThan(0.4);
        }
        expect(new Set(wins.map((w) => w.key)).size, `${st} rot ${rot} separate switches`).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('an unpowered airport lot emits nothing, at near and far detail', () => {
    for (const st of [...PIECES, 'regional_airport', 'international_airport'] as StructureType[]) {
      const b = buildAirport(st, 0, false);
      for (const bat of [...withLod(b, 'lodNear'), ...batchesOf(b).map((x) => x.lodFar!)]) {
        for (const e of bat.emis) expect(e, st).toBe(0);
      }
    }
  });
});

describe('airports in snowy Winter', () => {
  // CPU mirror of the `road` test in materials3d.ts WX_SURFACE: dark, grey, flat ground is ploughed, not snowed over.
  const smooth = (a: number, z: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (z - a)));
    return t * t * (3 - 2 * t);
  };
  const road = (r: number, g: number, b: number): number => {
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const hi = Math.max(r, g, b);
    return (1 - smooth(0.075, 0.17, lum)) * (1 - smooth(0.22, 0.4, (hi - Math.min(r, g, b)) / Math.max(hi, 1e-3)));
  };

  it('the runway stays a dark strip: its paving is read as ploughed road', () => {
    for (const st of ['airfield', 'regional_airport', 'international_airport'] as const) {
      const s = buildAirport(st, 0, true).solid;
      let y0 = Infinity;
      for (let i = 1; i < s.pos.length; i += 3) y0 = Math.min(y0, s.pos[i]);
      let ploughed = 0;
      for (let i = 0; i < s.pos.length; i += 9) {
        // up-facing triangles of the runway slab (top 4 mm above the lowest paving)
        if (s.nor[i + 1] < 0.99 || Math.abs(s.pos[i + 1] - y0 - 0.004) > 0.001 || road(s.col[i], s.col[i + 1], s.col[i + 2]) < 0.9) continue;
        const ux = s.pos[i + 3] - s.pos[i], uz = s.pos[i + 5] - s.pos[i + 2];
        const vx = s.pos[i + 6] - s.pos[i], vz = s.pos[i + 8] - s.pos[i + 2];
        ploughed += Math.abs(ux * vz - uz * vx) / 2;
      }
      // airfield runway 3.72 x 0.4; the classic airports' runways are larger than 1 tile²
      expect(ploughed, st).toBeGreaterThan(1);
    }
  });
});

describe('airport pieces do not z-fight', () => {
  it('near and far detail, powered and unpowered, all rotations', () => {
    for (const st of PIECES) {
      for (const rot of [0, 1, 2, 3] as const) {
        for (const powered of [true, false]) {
          const b = buildAirport(st, rot, powered);
          expect(coplanarHits(withLod(b, 'lodNear'), COPLANAR_STRICT), `${st} rot ${rot} near ${powered}`).toBe(0);
          expect(coplanarHits(withLod(b, 'lodFar'), COPLANAR_STRICT), `${st} rot ${rot} far ${powered}`).toBe(0);
        }
      }
    }
  });
});
