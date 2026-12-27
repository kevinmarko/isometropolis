import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, P, seasonLawnCol, setLotSeason, type Lot } from '../render3d/buildings/kit.ts';
import { buildDriveUpBank } from '../render3d/buildings/commerceVariants.ts';
import { buildDecoGarage } from '../render3d/buildings/logisticsVariants.ts';

function makeLot(w: number, h: number, season: 'Spring' | 'Summer' | 'Autumn' | 'Winter'): Lot {
  const world = new WorldState();
  const t = world.tiles[40][40];
  t.elevation = 1;
  t.terrain = 'grass';
  t.structure = 'bank';
  t.powered = true;
  t.buildProgress = 100;
  const f = new Frame({ s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() }, 40 + w / 2, 40 + h / 2, 0.3, 0);
  return {
    f,
    t,
    tiles: world.tiles,
    tx: 40,
    ty: 40,
    w,
    h,
    hu: w / 2,
    hv: h / 2,
    y0: 0.3,
    era: 5,
    level: 2,
    style: 'glass',
    district: 'mixed',
    lit: 1,
    season,
    abandoned: false,
    damaged: false,
    scorched: false,
    waterWorld: [false, false, false, false],
    railWorld: [false, false, false, false],
    r: (salt: number) => ((Math.sin(salt * 12.9898) * 43758.5453) % 1 + 1) % 1,
    rng: () => 0.5,
  } as unknown as Lot;
}

describe('Season-aware building lawns and hardstand verges', () => {
  it('keeps Summer exact identity and shifts Winter/Autumn/Spring cleanly', () => {
    const base = rgb('#5d8a42');
    try {
      setLotSeason('Summer', false);
      expect(seasonLawnCol(base)).toEqual(base);

      setLotSeason('Winter', true);
      const winterSnow = seasonLawnCol(base);
      expect(winterSnow[0]).toBeGreaterThan(base[0] + 0.3);
      expect(winterSnow[2]).toBeGreaterThan(base[2] + 0.35);

      setLotSeason('Winter', false);
      const winterFrost = seasonLawnCol(base);
      expect(winterFrost[0]).toBeGreaterThan(base[0]);
      expect(winterFrost[0]).toBeLessThan(winterSnow[0]);

      setLotSeason('Autumn', false);
      const autumn = seasonLawnCol(base);
      expect(autumn[0]).toBeGreaterThan(base[0]);

      setLotSeason('Spring', false);
      const spring = seasonLawnCol(base);
      expect(spring[1]).toBeGreaterThan(base[1]);
    } finally {
      setLotSeason('Summer', false);
    }
  });

  it('snows over buildDriveUpBank and buildDecoGarage yard verges at zero extra triangles', () => {
    for (const [name, fn] of [['driveUpBank', buildDriveUpBank], ['decoGarage', buildDecoGarage]] as const) {
      const summerLot = makeLot(2, 2, 'Summer');
      setLotSeason('Summer', false);
      fn(summerLot);
      const winterLot = makeLot(2, 2, 'Winter');
      setLotSeason('Winter', true);
      fn(winterLot);
      setLotSeason('Summer', false);

      expect(winterLot.f.b.s.vertexCount, `${name} vertex count unchanged`).toBe(summerLot.f.b.s.vertexCount);
      const avgLum = (b: GeoBatch): number => {
        const len = b.vertexCount * 3;
        const c = b.col;
        let sum = 0;
        for (let i = 0; i < len; i += 3) sum += (c[i] + c[i + 1] + c[i + 2]) / 3;
        return len > 0 ? sum / (len / 3) : 0;
      };
      expect(avgLum(winterLot.f.b.s), `${name} snowy verge brighter in Winter`).toBeGreaterThan(avgLum(summerLot.f.b.s));
    }
    void P;
  });
});
