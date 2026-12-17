// Towers of one plan-view family are different designs: round drums (Hopewell, Highcliff and IFC Two in Hong Kong; the
// Aldar disc, Doha cylinder, Al Bahar, Almas and Rose Tower in the Gulf; Sail View, Galata Stone, Skyland Twins and
// Spiral Dome in Ottoman districts) and Chicago's stepped wedding-cake towers (Board of Trade, Carbide and Carbon, 311
// Wacker, Two Prudential, Tribune, LaSalle Colonnade Bank). Three of them side by side read as one tower repeated, so
// the picker lets a family stand only on a sparse quincunx of 1x1 lots (`silhouetteSlotCell`) and rotates every other
// lot, and every multi-tile lot, through the remaining designs.
import { describe, expect, it } from 'vitest';
import type { DistrictArchTheme, StructureType } from '../types.ts';
import {
  WORLD_STYLE_BUILDERS,
  describeExplicitWorldStyleBuilding,
  isSilhouetteSlot,
  silhouetteSlotCell,
} from '../render3d/buildings/worldStyles.ts';

const THEMES: DistrictArchTheme[] = ['hong_kong_kowloon', 'gulf_arabesque', 'ottoman_bosphorus', 'chicago_prairie'];
const UNTAGGED: DistrictArchTheme[] = ['latin_colonial', 'dutch_canal'];
const TALL_TYPES: StructureType[] = ['office_tower', 'apartment', 'bank', 'emporium'];
const SPAN = 40; // lots per side

const FAMILY_LABELS = new Set(WORLD_STYLE_BUILDERS.filter((e) => e.silhouette !== undefined).map((e) => e.label));

/** The design picked for every 1x1 level-3 lot on a SPAN x SPAN grid of tiles. */
function grid(theme: DistrictArchTheme, st: StructureType): string[][] {
  const rows: string[][] = [];
  for (let j = 0; j < SPAN; j++) {
    const row: string[] = [];
    for (let i = 0; i < SPAN; i++) {
      const d = describeExplicitWorldStyleBuilding(st, i, j, 1, 1, 3, theme);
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

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

describe('tower families stand apart (round: Hong Kong, Gulf, Ottoman; stepped: Chicago)', () => {
  it('tags the tower families of four themes and no others', () => {
    const tagged = WORLD_STYLE_BUILDERS.filter((e) => e.silhouette !== undefined);
    const names = (t: DistrictArchTheme) => tagged.filter((e) => e.theme === t).map((e) => e.name).sort();
    expect(names('hong_kong_kowloon')).toEqual(['hkHighcliff', 'hkHopewellCentre', 'hkIfcTwo']);
    expect(names('gulf_arabesque')).toEqual(['gulfAlBahar', 'gulfAldarDisc', 'gulfAlmas', 'gulfDohaTower', 'gulfRoseTower']);
    expect(names('ottoman_bosphorus')).toEqual(['ottoGalataStoneTower', 'ottoSailViewTower', 'ottoSkylandTwins', 'ottoSpiralDomeTower']);
    expect(names('chicago_prairie')).toEqual(['chi311Wacker', 'chiBoardOfTrade', 'chiCarbideCarbon', 'chiColonnadeBank', 'chiTribuneTower', 'chiTwoPrudential']);
    // Latin Colonial and Dutch Canal have no family; Chicago's single round design (Marina City) is not a family.
    for (const t of UNTAGGED) expect(names(t)).toEqual([]);
  });

  it('a theme tags one kind only (its slot pattern is shared, two kinds would fight for the same lots)', () => {
    const kinds = new Map<string, Set<string>>();
    for (const e of WORLD_STYLE_BUILDERS) {
      if (e.silhouette === undefined) continue;
      if (!kinds.has(e.theme)) kinds.set(e.theme, new Set());
      kinds.get(e.theme)!.add(e.silhouette);
    }
    for (const [theme, set] of kinds) expect(set.size, theme).toBe(1);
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

  it('slot cells are exact integer steps of the slot lattice', () => {
    for (let y = -10; y < 10; y++) {
      for (let x = -10; x < 10; x++) {
        const cell = silhouetteSlotCell(x, y, 733);
        if (!cell) continue;
        expect(Number.isInteger(cell[0]) && Number.isInteger(cell[1])).toBe(true);
        // one step of 1 across and 2 along is the next slot: the first cell coordinate goes up by one, the second stays
        const next = silhouetteSlotCell(x + 1, y + 2, 733);
        expect(next).not.toBeNull();
        expect(next![0]).toBe(cell[0] + 1);
        expect(next![1]).toBe(cell[1]);
      }
    }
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
            if (FAMILY_LABELS.has(me)) round++;
            for (const [ni, nj] of neighbours(i, j)) {
              if (ni < 0 || nj < 0 || ni >= SPAN || nj >= SPAN) continue;
              const other = g[nj][ni];
              if (FAMILY_LABELS.has(me) && FAMILY_LABELS.has(other)) touchingRound++;
              if (me === other) touchingSame++;
            }
          }
        }
        expect(touchingRound).toBe(0);
        expect(touchingSame).toBe(0);
        expect(round / (SPAN * SPAN)).toBeLessThan(0.3); // the family is a minority of the skyline
      });
    }

    it(`${theme}: a round office, apartment, bank or emporium never touches another round tower of any type`, () => {
      const grids = TALL_TYPES.map((st) => grid(theme, st));
      const isRound = (i: number, j: number) => grids.some((g) => FAMILY_LABELS.has(g[j][i]));
      let touching = 0;
      for (let j = 0; j < SPAN; j++) {
        for (let i = 0; i < SPAN; i++) {
          if (!isRound(i, j)) continue;
          for (const [ni, nj] of neighbours(i, j)) {
            if (ni < 0 || nj < 0 || ni >= SPAN || nj >= SPAN) continue;
            if (isRound(ni, nj)) touching++;
          }
        }
      }
      expect(touching).toBe(0);
    });

    it(`${theme}: neighbouring round towers (next slot over) are different designs, and the whole family is used`, () => {
      const g = grid(theme, 'office_tower');
      const seen = new Set<string>();
      let same = 0;
      for (let j = 0; j < SPAN; j++) {
        for (let i = 0; i < SPAN; i++) {
          const me = g[j][i];
          if (!FAMILY_LABELS.has(me)) continue;
          seen.add(me);
          for (let dj = -2; dj <= 2; dj++) {
            for (let di = -2; di <= 2; di++) {
              const d2 = di * di + dj * dj;
              if (d2 === 0 || d2 > 5) continue;
              const ni = i + di;
              const nj = j + dj;
              if (ni < 0 || nj < 0 || ni >= SPAN || nj >= SPAN) continue;
              if (g[nj][ni] === me) same++;
            }
          }
        }
      }
      expect(same).toBe(0);
      expect(seen.size).toBe(WORLD_STYLE_BUILDERS.filter((e) => e.theme === theme && e.silhouette !== undefined).length);
    });

    it(`${theme}: multi-tile lots never take a round design`, () => {
      for (const size of [2, 3]) {
        for (const st of TALL_TYPES) {
          for (let j = 0; j < 30; j++) {
            for (let i = 0; i < 30; i++) {
              const d = describeExplicitWorldStyleBuilding(st, i * size, j * size, size, size, 3, theme);
              expect(d).not.toBeNull();
              expect(FAMILY_LABELS.has(d!.label)).toBe(false);
            }
          }
        }
      }
    });

    it(`${theme}: in a packed mix of 1x1, 2x2 and 3x3 lots no two round towers touch`, () => {
      // Worst case for the old lot-unit slots: lots of different sizes packed edge to edge with no streets between.
      for (const [share1x1, big] of [[0.7, 2], [0.5, 2], [0.7, 3], [0.5, 3]] as const) {
        for (let seed = 1; seed <= 3; seed++) {
          const rnd = lcg(seed * 7919 + big);
          const N = 70;
          const occ = Array.from({ length: N }, () => new Array<boolean>(N).fill(false));
          const lots: Array<{ x: number; y: number; m: number; round: boolean }> = [];
          for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
              if (occ[y][x]) continue;
              let m = rnd() < share1x1 ? 1 : big;
              const free = (s: number) => {
                if (x + s > N || y + s > N) return false;
                for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) if (occ[y + j][x + i]) return false;
                return true;
              };
              while (m > 1 && !free(m)) m--;
              for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) occ[y + j][x + i] = true;
              const st = TALL_TYPES[(x + 3 * y) % TALL_TYPES.length];
              const d = describeExplicitWorldStyleBuilding(st, x, y, m, m, 3, theme);
              lots.push({ x, y, m, round: !!d && FAMILY_LABELS.has(d.label) });
            }
          }
          const rounds = lots.filter((l) => l.round);
          expect(rounds.length).toBeGreaterThan(50);
          let touching = 0;
          for (let a = 0; a < rounds.length; a++) {
            for (let b = a + 1; b < rounds.length; b++) {
              const p = rounds[a];
              const q = rounds[b];
              if (p.x <= q.x + q.m && q.x <= p.x + p.m && p.y <= q.y + q.m && q.y <= p.y + p.m) touching++;
            }
          }
          expect(touching, `${theme} share1x1=${share1x1} big=${big} seed=${seed}`).toBe(0);
        }
      }
    });
  }

  it('round towers are still part of each skyline (not tagged away to nothing)', () => {
    for (const theme of THEMES) {
      const seen = new Set<string>();
      for (const st of TALL_TYPES) for (const row of grid(theme, st)) for (const l of row) if (FAMILY_LABELS.has(l)) seen.add(l);
      expect(seen.size).toBeGreaterThanOrEqual(2);
    }
  });

  it('a tile always gets the same design (pure on position)', () => {
    for (const theme of THEMES) {
      const a = describeExplicitWorldStyleBuilding('office_tower', 14, 22, 1, 1, 3, theme);
      const b = describeExplicitWorldStyleBuilding('office_tower', 14, 22, 1, 1, 3, theme);
      expect(a).toEqual(b);
    }
  });
});
