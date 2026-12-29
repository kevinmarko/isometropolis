/**
 * City History Timelapse Replay.
 *
 * Downsamples the 256x256 world grid into a 32x32 summary grid once per pace year and run-length-encodes the
 * dominant category character per cell, costing ~150-400 bytes per year. Capped at TIMELAPSE_MAX_FRAMES (60).
 */
import { MAP_SIZE } from '../types.ts';
import type { Tile, TimelapseFrame, WorldContext } from '../types.ts';
import { getStructureZoneCategory } from './constants.ts';
import { isRoadPassable } from './maritime.ts';

export const TIMELAPSE_GRID = 32;
export const TIMELAPSE_MAX_FRAMES = 60;

/** Single-char cell categories for compact RLE encoding. */
export type TimelapseCellCode = 'w' | 'g' | 'f' | 'm' | 'r' | 'R' | 'C' | 'M' | 'I' | 'V' | 'P';

export const TIMELAPSE_COLORS: Record<TimelapseCellCode, string> = {
  w: '#1e4e79', // water / canal
  g: '#4c7c45', // grass / plains
  f: '#2c5a34', // forest
  m: '#6e6a63', // hills / mountains
  r: '#94a3b8', // road / highway / rail
  R: '#4ade80', // residential
  C: '#60a5fa', // commercial
  M: '#14b8a6', // mixed-use
  I: '#f59e0b', // industrial
  V: '#c084fc', // civic / landmarks
  P: '#86efac', // park / reserve / beach
};

const VALID_CODES = new Set<string>(Object.keys(TIMELAPSE_COLORS));

export function rleEncode(chars: string): string {
  if (!chars) return '';
  let out = '';
  let runChar = chars[0];
  let runLen = 1;
  for (let i = 1; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === runChar) {
      runLen++;
    } else {
      out += runLen > 1 ? `${runLen}${runChar}` : runChar;
      runChar = ch;
      runLen = 1;
    }
  }
  out += runLen > 1 ? `${runLen}${runChar}` : runChar;
  return out;
}

export function rleDecode(rle: string, expectedLen = TIMELAPSE_GRID * TIMELAPSE_GRID): string {
  if (!rle || typeof rle !== 'string') return 'g'.repeat(expectedLen);
  let out = '';
  let numBuf = '';
  for (let i = 0; i < rle.length; i++) {
    const ch = rle[i];
    if (ch >= '0' && ch <= '9') {
      numBuf += ch;
    } else {
      const count = numBuf.length > 0 ? Math.min(expectedLen, Math.max(1, Number(numBuf))) : 1;
      numBuf = '';
      const code = VALID_CODES.has(ch) ? ch : 'g';
      out += code.repeat(count);
      if (out.length >= expectedLen) break;
    }
  }
  if (out.length < expectedLen) out += 'g'.repeat(expectedLen - out.length);
  return out.slice(0, expectedLen);
}

function classifyTile(t: Tile): TimelapseCellCode {
  const st = t.structure;
  if (st !== 'none' && st !== 'ruins') {
    if (
      st === 'park' ||
      st === 'campsite' ||
      st === 'naturist_camp' ||
      st === 'reserve_lodge' ||
      st === 'nature_boardwalk' ||
      st === 'wildlife_enclosure' ||
      st === 'shore_boardwalk' ||
      st === 'pedestrian_street' ||
      st === 'campus_quad' ||
      st === 'campus_field'
    ) {
      return 'P';
    }
    if (isRoadPassable(t) || st === 'rail_track' || st === 'rail_bridge' || t.elevatedDeck?.kind === 'el_rail' || t.elevatedDeck?.kind === 'hsr') {
      return 'r';
    }
    if (st === 'canal' || st === 'dock' || st === 'cargo_seaport' || st === 'ferry_terminal' || st === 'ferry_transit_hub' || st === 'cruise_terminal') {
      return 'w';
    }
    const zc = getStructureZoneCategory(st);
    if (zc === 'residential') return 'R';
    if (zc === 'commercial') return 'C';
    if (zc === 'mixed') return 'M';
    if (zc === 'industrial') return 'I';
    return 'V';
  }
  if (t.zone === 'residential') return 'R';
  if (t.zone === 'commercial') return 'C';
  if (t.zone === 'mixed') return 'M';
  if (t.zone === 'industrial') return 'I';
  if (t.terrain === 'water' || t.terrain === 'deep_water' || t.elevation === 0) return 'w';
  if (t.terrain === 'forest') return 'f';
  if (t.terrain === 'hill' || t.terrain === 'mountain') return 'm';
  if (t.terrain === 'sand') return 'P';
  return 'g';
}

const PRIORITY: Record<TimelapseCellCode, number> = {
  R: 9,
  M: 9,
  C: 8,
  I: 7,
  V: 6,
  P: 5,
  r: 4,
  m: 3,
  f: 2,
  w: 1,
  g: 0,
};

/** Samples `ctx.tiles` into a compact 32x32 TimelapseFrame. */
export function captureTimelapseFrame(ctx: Pick<WorldContext, 'tiles' | 'paceYear' | 'chosenCivId' | 'getCiv'>): TimelapseFrame {
  const tiles = ctx.tiles;
  const rows = Math.min(MAP_SIZE, tiles.length);
  const block = Math.max(1, Math.floor(MAP_SIZE / TIMELAPSE_GRID));
  let gridStr = '';

  for (let gy = 0; gy < TIMELAPSE_GRID; gy++) {
    const y0 = gy * block;
    const y1 = Math.min(rows, y0 + block);
    for (let gx = 0; gx < TIMELAPSE_GRID; gx++) {
      const x0 = gx * block;
      let best: TimelapseCellCode = 'g';
      let bestScore = -1;
      // Sample every 2nd tile inside the 8x8 block for speed while preserving every building footprint >= 2x2 and dense zones.
      for (let y = y0; y < y1; y += 2) {
        const row = tiles[y];
        const x1 = Math.min(row.length, x0 + block);
        for (let x = x0; x < x1; x += 2) {
          const code = classifyTile(row[x]);
          const p = PRIORITY[code];
          if (p > bestScore) {
            bestScore = p;
            best = code;
          }
        }
      }
      gridStr += best;
    }
  }

  const chosen = ctx.getCiv(ctx.chosenCivId);
  return {
    paceYear: ctx.paceYear ?? 1,
    population: Math.round(chosen?.population ?? 0),
    gold: Math.round(chosen?.gold ?? 0),
    gridSize: TIMELAPSE_GRID,
    rle: rleEncode(gridStr),
  };
}

/** Appends a frame (replacing any duplicate same-year frame) and enforces TIMELAPSE_MAX_FRAMES keeping the baseline year. */
export function pushTimelapseFrame(frames: TimelapseFrame[], frame: TimelapseFrame): void {
  const last = frames[frames.length - 1];
  if (last && last.paceYear >= frame.paceYear) {
    frames.pop();
  }
  frames.push(frame);
  if (frames.length > TIMELAPSE_MAX_FRAMES) {
    // Keep index 0 (founding) and newest frame; thin the tightest interior gap so history spans evenly.
    let dropIdx = 1;
    let smallestSpan = Infinity;
    for (let i = 1; i < frames.length - 1; i++) {
      const span = Math.max(0, frames[i + 1].paceYear - frames[i - 1].paceYear);
      if (span < smallestSpan) {
        smallestSpan = span;
        dropIdx = i;
      }
    }
    frames.splice(dropIdx, 1);
  }
}

/** Picks up to `maxPanels` evenly spaced frame indices always including index `0` and `count - 1`. */
export function selectGrowthStripIndices(count: number, maxPanels = 4): number[] {
  if (count <= 0) return [];
  const panels = Math.max(1, Math.min(count, Math.floor(maxPanels)));
  if (panels === 1) return [count - 1];
  const out: number[] = [];
  for (let i = 0; i < panels; i++) {
    const idx = Math.round((i / (panels - 1)) * (count - 1));
    if (out.length === 0 || out[out.length - 1] !== idx) out.push(idx);
  }
  return out;
}

export function sanitizeTimelapseFrames(raw: unknown): TimelapseFrame[] {
  if (!Array.isArray(raw)) return [];
  const out: TimelapseFrame[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Partial<TimelapseFrame>;
    if (typeof f.rle !== 'string' || f.rle.length === 0) continue;
    out.push({
      paceYear: typeof f.paceYear === 'number' && Number.isFinite(f.paceYear) ? Math.max(1, Math.round(f.paceYear)) : 1,
      population: typeof f.population === 'number' && Number.isFinite(f.population) ? Math.max(0, Math.round(f.population)) : 0,
      gold: typeof f.gold === 'number' && Number.isFinite(f.gold) ? Math.round(f.gold) : 0,
      gridSize: typeof f.gridSize === 'number' && Number.isFinite(f.gridSize) ? f.gridSize : TIMELAPSE_GRID,
      rle: f.rle,
    });
    if (out.length >= TIMELAPSE_MAX_FRAMES) break;
  }
  return out;
}
