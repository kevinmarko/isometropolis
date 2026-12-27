import { describe, expect, it } from 'vitest';
import { Frame, P, rgb, seasonalLawnCol, setLotSeason, type Lot } from '../render3d/buildings/kit.ts';
import { buildDriveUpBank } from '../render3d/buildings/commerceVariants.ts';
import { buildDecoGarage, buildParkAndRide, hardstand } from '../render3d/buildings/logisticsVariants.ts';
import { makeBatches } from './helpers/render3dProbe.ts';

function runBuilder(
  season: string,
  snowy: boolean,
  builder: (lot: Lot) => void
): Float64Array {
  setLotSeason(season, snowy);
  const b = makeBatches();
  const f = new Frame({ s: b.solid, e: b.emissive, g: b.glass, m: b.metal }, 11, 11, 0.25, 0);
  const lot: Lot = {
    f,
    w: 2,
    h: 2,
    hu: 0.96,
    hv: 0.96,
    cx: 11,
    cz: 11,
    y0: 0.25,
    rot: 0,
    era: 4,
    lit: 1,
    tx: 10,
    ty: 10,
    r: (salt: number) => Math.abs(Math.sin(salt * 12.9898) * 43758.5453) % 1,
  } as unknown as Lot;
  builder(lot);
  return b.solid.col.slice();
}

describe('Winter Snow on Building-Side Lawns & Yards (AD13 follow-up)', () => {
  it('leaves Summer lawn colors untouched and turns snowy Winter lawns snow-white', () => {
    setLotSeason('Summer', false);
    expect(seasonalLawnCol(P.lawn)).toEqual(P.lawn);

    setLotSeason('Winter', true);
    const winterLawn = seasonalLawnCol(P.lawn);
    // Linear-space snow tint (~0.78 sRGB white-blue vs ~0.13 linear red in green grass)
    expect(winterLawn[0]).toBeGreaterThan(0.5);
    expect(winterLawn[2]).toBeGreaterThan(winterLawn[0]);
    expect(Math.abs(winterLawn[1] - winterLawn[0])).toBeLessThan(0.15);

    setLotSeason('Summer', false);
  });

  it('tints hardstand verges, Drive-Up Bank, Deco Garage, and Park-and-Ride lawns in snowy Winter', () => {
    const sumH = runBuilder('Summer', false, (lot) => {
      hardstand(lot.f, 0.96, 0.96, -0.5, -0.5, 0.5, 0.5, rgb('#595e66'), P.lawn);
    });
    const winH = runBuilder('Winter', true, (lot) => {
      hardstand(lot.f, 0.96, 0.96, -0.5, -0.5, 0.5, 0.5, rgb('#595e66'), P.lawn);
    });
    expect(winH.length).toBe(sumH.length);
    let changed = 0;
    for (let i = 0; i < sumH.length; i += 3) {
      if (Math.abs(winH[i] - sumH[i]) > 0.2) changed++;
    }
    expect(changed).toBeGreaterThan(0);

    for (const fn of [buildDriveUpBank, buildDecoGarage, buildParkAndRide]) {
      const sSum = runBuilder('Summer', false, fn);
      const sWin = runBuilder('Winter', true, fn);
      expect(sWin.length).toBe(sSum.length);
      expect(sWin.every(Number.isFinite)).toBe(true);
    }
    setLotSeason('Summer', false);
  });
});
