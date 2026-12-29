/**
 * The Blueprints panel's pictures and search. Pure (no DOM), so it is unit-tested.
 *
 * A thumbnail is a flat plan view, one unit per tile, shown as an image. Ground (roads, rail, pipes, zoned lots) is
 * drawn as merged rectangles and each building as its own block. A blueprint too busy for that (more than
 * `MAX_SHAPES`) is drawn at a coarser grain instead, so no card ever costs thousands of shapes.
 */
import { BRIDGE_KIND_DEFS, PARK_STYLE_DEFS, ROAD_STYLE_DEFS, STRUCTURE_DEFS, getStructureZoneCategory } from '../sim/constants.ts';
import { CASINO_THEME_DEFS } from '../sim/nightlife.ts';
import type { Blueprint, BlueprintBuilding, BlueprintCell } from '../sim/blueprints.ts';
import type { ZoneCategory } from '../types.ts';

type ThumbZone = Exclude<ZoneCategory, 'none'>;

const MAX_SHAPES = 1500;
const PX_PER_TILE = 4;
const BUILDING_GAP = 0.08;

const GROUND = '#1f2b22';
const ROAD = '#aeb6c2';
const RAIL = '#c4503c';
const PIPE = '#22d3ee';
const ZONE_FILL: Record<ThumbZone, string> = {
  residential: '#3d7a4a',
  commercial: '#38678f',
  mixed: '#0f766e',
  industrial: '#8c7428',
};
const BUILDING_FILL: Record<ThumbZone, string> = {
  residential: '#6ee787',
  commercial: '#6cb6ff',
  mixed: '#14b8a6',
  industrial: '#ffd33d',
};
/** Services, landmarks and anything this list does not know about. */
const CIVIC_FILL = '#e58bea';
const PARK_FILL = '#a8e063';

/** Lowest first: when several tiles share one coarse square, the later one in this list is the one shown. */
const RANK = [PIPE, ...Object.values(ZONE_FILL), RAIL, ROAD, ...Object.values(BUILDING_FILL), PARK_FILL, CIVIC_FILL];

function buildingFill(b: BlueprintBuilding): string {
  if (b.id === 'park') return PARK_FILL;
  const zone = getStructureZoneCategory(b.id);
  return zone === 'none' ? CIVIC_FILL : BUILDING_FILL[zone];
}

function groundFill(c: BlueprintCell): string | null {
  if (c.road) return ROAD;
  if (c.rail) return RAIL;
  if (c.zone) return ZONE_FILL[c.zone.category];
  return c.pipe ? PIPE : null;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

/** Cover the painted squares of a grid with as few same-colour rectangles as a single greedy pass finds. */
function mergeRects(grid: (string | null)[], width: number, height: number): Rect[] {
  const used = new Uint8Array(width * height);
  const fits = (x: number, y: number, fill: string): boolean => !used[y * width + x] && grid[y * width + x] === fill;
  const out: Rect[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const fill = grid[y * width + x];
      if (!fill || used[y * width + x]) continue;
      let w = 1;
      while (x + w < width && fits(x + w, y, fill)) w++;
      let h = 1;
      for (; y + h < height; h++) {
        let whole = true;
        for (let i = 0; i < w && whole; i++) whole = fits(x + i, y + h, fill);
        if (!whole) break;
      }
      for (let j = 0; j < h; j++) used.fill(1, (y + j) * width + x, (y + j) * width + x + w);
      out.push({ x, y, w, h, fill });
    }
  }
  return out;
}

/** Every square `step` tiles across takes its highest-ranked colour, buildings included. */
function coarseRects(bp: Blueprint, step: number): Rect[] {
  const width = Math.ceil(bp.width / step);
  const height = Math.ceil(bp.height / step);
  const counts = Array.from({ length: width * height }, () => new Map<string, number>());
  const paint = (x: number, y: number, fill: string): void => {
    if (x < 0 || y < 0 || x >= bp.width || y >= bp.height) return;
    const k = Math.floor(y / step) * width + Math.floor(x / step);
    const map = counts[k];
    map.set(fill, (map.get(fill) ?? 0) + 1);
  };
  for (const c of bp.cells) {
    if (c.building) {
      const fill = buildingFill(c.building);
      for (let j = 0; j < c.building.h; j++) for (let i = 0; i < c.building.w; i++) paint(c.dx + i, c.dy + j, fill);
    } else {
      const fill = groundFill(c);
      if (fill) paint(c.dx, c.dy, fill);
    }
  }
  const grid = counts.map((map): string | null => {
    let bestFill: string | null = null;
    let bestVotes = 0;
    let bestRank = -1;
    for (const [fill, votes] of map) {
      const rank = RANK.indexOf(fill);
      if (votes > bestVotes || (votes === bestVotes && rank > bestRank)) {
        bestFill = fill;
        bestVotes = votes;
        bestRank = rank;
      }
    }
    return bestFill;
  });
  return mergeRects(grid, width, height).map((r) => ({
    fill: r.fill,
    x: r.x * step,
    y: r.y * step,
    w: Math.min(r.w * step, bp.width - r.x * step),
    h: Math.min(r.h * step, bp.height - r.y * step),
  }));
}

function fineRects(bp: Blueprint): Rect[] {
  const grid = new Array<string | null>(bp.width * bp.height).fill(null);
  const buildings: Rect[] = [];
  for (const c of bp.cells) {
    if (c.building) {
      const x0 = Math.max(0, c.dx + BUILDING_GAP);
      const y0 = Math.max(0, c.dy + BUILDING_GAP);
      const x1 = Math.min(bp.width, c.dx + c.building.w - BUILDING_GAP);
      const y1 = Math.min(bp.height, c.dy + c.building.h - BUILDING_GAP);
      if (x1 > x0 && y1 > y0) {
        buildings.push({
          x: x0,
          y: y0,
          w: x1 - x0,
          h: y1 - y0,
          fill: buildingFill(c.building),
        });
      }
      continue;
    }
    const fill = groundFill(c);
    if (fill && c.dx >= 0 && c.dy >= 0 && c.dx < bp.width && c.dy < bp.height) grid[c.dy * bp.width + c.dx] = fill;
  }
  return [...mergeRects(grid, bp.width, bp.height), ...buildings];
}

function draw(bp: Blueprint): string {
  let shapes = fineRects(bp);
  // The background is one more shape.
  for (let step = 2; shapes.length + 1 >= MAX_SHAPES; step *= 2) shapes = coarseRects(bp, step);
  const n = (v: number): number => Math.round(v * 100) / 100;
  const body = shapes.map((r) => `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" fill="${r.fill}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${bp.width * PX_PER_TILE}" height="${bp.height * PX_PER_TILE}" viewBox="0 0 ${bp.width} ${bp.height}" shape-rendering="crispEdges"><rect width="${bp.width}" height="${bp.height}" fill="${GROUND}"/>${body}</svg>`;
}

/** Drawn pictures by blueprint id. The contents are kept beside each, because an import can reuse a deleted id. */
const drawn = new Map<string, { contents: string; svg: string }>();
const MAX_CACHED = 200;

export function blueprintThumbnailSvg(bp: Blueprint): string {
  const contents = `${bp.width}x${bp.height}:${JSON.stringify(bp.cells)}`;
  const hit = drawn.get(bp.id);
  if (hit && hit.contents === contents) return hit.svg;
  const svg = draw(bp);
  if (drawn.size >= MAX_CACHED) drawn.clear();
  drawn.set(bp.id, { contents, svg });
  return svg;
}

const searched = new WeakMap<Blueprint, { name: string; count: number; text: string }>();

/** The words a blueprint can be found by: its name, then everything in it as the game names it. */
function searchText(bp: Blueprint): string {
  const hit = searched.get(bp);
  if (hit && hit.name === bp.name && hit.count === bp.cells.length) return hit.text;
  const words = new Set<string>([bp.name]);
  const zoneWords: Record<ThumbZone, string> = {
    residential: 'residential zone homes houses',
    commercial: 'commercial zone shops',
    mixed: 'mixed-use mixed zone shops apartments shophouse',
    industrial: 'industrial zone workshops factories',
  };
  for (const c of bp.cells) {
    if (c.road) {
      words.add('road');
      words.add(c.road.style.replace(/_/g, ' '));
      words.add(ROAD_STYLE_DEFS[c.road.style]?.label ?? '');
      if (c.road.bridgeKind) words.add(`bridge ${BRIDGE_KIND_DEFS[c.road.bridgeKind]?.label ?? ''}`);
    }
    if (c.rail) words.add('rail track');
    if (c.pipe) words.add('water pipe');
    if (c.zone) words.add(zoneWords[c.zone.category]);
    const b = c.building;
    if (b) {
      words.add(STRUCTURE_DEFS[b.id]?.label ?? b.id);
      words.add(b.id.replace(/_/g, ' '));
      if (b.parkStyle) words.add(PARK_STYLE_DEFS[b.parkStyle]?.label ?? b.parkStyle);
      if (b.casinoTheme) words.add(CASINO_THEME_DEFS[b.casinoTheme]?.label ?? b.casinoTheme);
    }
  }
  const text = [...words].join('\n').toLowerCase();
  searched.set(bp, { name: bp.name, count: bp.cells.length, text });
  return text;
}

/** The blueprints whose name or contents contain every word of `query`. An empty query keeps them all. */
export function filterBlueprints(list: readonly Blueprint[], query: string): Blueprint[] {
  const wanted = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (wanted.length === 0) return [...list];
  return list.filter((bp) => {
    const text = searchText(bp);
    return wanted.every((w) => text.includes(w));
  });
}
