// Round-plan towers in the Hong Kong and Gulf districts are different designs of one silhouette family (Hopewell,
// Highcliff and IFC Two; the Aldar disc, Doha lattice cylinder, Al Bahar drums, Almas and Rose Tower). Three of them
// side by side read as one tower repeated, so the picker lets the family stand only on a sparse quincunx of lots
// (`isSilhouetteSlot`) and rotates every other lot through the remaining designs.
import { describe, expect, it } from 'vitest';
import type { DistrictArchTheme, StructureType } from '../types.ts';
import {
  WORLD_STYLE_BUILDERS,
  describeExplicitWorldStyleBuilding,
  isSilhouetteSlot,
} from '../render3d/buildings/worldStyles.ts';

const THEMES: DistrictArchTheme[] = ['hong_kong_kowloon', 'gulf_arabesque'];
const TALL_TYPES: StructureType[] = ['office_tower', 'apartment', 'bank', 'emporium'];
const SPAN = 40; // lots per side

const ROUND_LABELS = new Set(WORLD_STYLE_BUILDERS.filter((e) => e.silhouette === 'round').map((e) => e.label));

/** The design picked for every 2x2 tall lot on a SPAN x SPAN grid of lot positions (the lattice is sampled in lot units). */
function grid(theme: DistrictArchTheme, st: StructureType): string[][] {
  const rows: string[][] = [];
  for (let j = 0; j < SPAN; j++) {
    const row: string[] = [];
    for (let i = 0; i < SPAN; i++) {
      const d = describeExplicitWorldStyleBuilding(st, i * 2, j * 2, 2, 2, 3, theme);
      row.push(d ? d.label : '(none)');
    }
    rows.push(row);
  }
  return rows;
}

function neighbours(i: number, j: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) out.push([i + di, j + dj]);
  return out;
}

describe('round towers stand apart (Hong Kong and Gulf districts)', () => {
  it('tags the round-plan towers of both themes', () => {
    const tagged = WORLD_STYLE_BUILDERS.filter((e) => e.silhouette === 'round');
    expect(tagged.filter((e) => e.theme === 'hong_kong_kowloon').map((e) => e.name).sort()).toEqual(['hkHighcliff', 'hkHopewellCentre', 'hkIfcTwo']);
    expect(tagged.filter((e) => e.theme === 'gulf_arabesque').map((e) => e.name).sort()).toEqual([
      'gulfAlBahar', 'gulfAldarDisc', 'gulfAlmas', 'gulfDohaTower', 'gulfRoseTower',
    ]);
  });

  it('the slot lattice never puts two round towers on touching lots, and covers about one lot in five', () => {
    let slots = 0;
    for (let salt = 0; salt < 5; salt++) {
      for (let y = -12; y < 12; y++) {
        for (let x = -12; x < 12; x++) {
          if (!isSilhouetteSlot(x, y, 700 + salt)) continue;
          slots++;
          for (const [nx, ny] of neighbours(x, y)) expect(isSilhouetteSlot(nx, ny, 700 + salt)).toBe(false);
        }
      }
    }
    expect(slots / (5 * 24 * 24)).toBeGreaterThan(0.18);
    expect(slots / (5 * 24 * 24)).toBeLessThan(0.22);
  });

  for (const theme of THEMES) {
    for (const st of TALL_TYPES) {
      it(`${theme} ${st}: no two round towers touch, no design repeats next to itself`, () => {
        const g = grid(theme, st);
        let round = 0;
        let touchingRound = 0;
        let touchingSame = 0;
        for (let j = 0; j < SPAN; j++) {
          for (let i = 0; i < SPAN; i++) {
            const me = g[j][i];
            if (ROUND_LABELS.has(me)) round++;
            for (const [ni, nj] of neighbours(i, j)) {
              if (ni < 0 || nj < 0 || ni >= SPAN || nj >= SPAN) continue;
              const other = g[nj][ni];
              if (ROUND_LABELS.has(me) && ROUND_LABELS.has(other)) touchingRound++;
              if (me === other) touchingSame++;
            }
          }
        }
        expect(touchingRound).toBe(0);
        expect(touchingSame).toBe(0);
        // the family still shows up (it is a quarter of the menu or less, never removed, never the majority)
        expect(round / (SPAN * SPAN)).toBeLessThan(0.3);
      });
    }
  }

  it('round towers are still part of each skyline (not tagged away to nothing)', () => {
    for (const theme of THEMES) {
      const seen = new Set<string>();
      for (const st of TALL_TYPES) for (const row of grid(theme, st)) for (const l of row) if (ROUND_LABELS.has(l)) seen.add(l);
      expect(seen.size).toBeGreaterThanOrEqual(2);
    }
  });

  it('a tile always gets the same design (pure on position)', () => {
    for (const theme of THEMES) {
      const a = describeExplicitWorldStyleBuilding('office_tower', 14, 22, 2, 2, 3, theme);
      const b = describeExplicitWorldStyleBuilding('office_tower', 14, 22, 2, 2, 3, theme);
      expect(a).toEqual(b);
    }
  });
});
