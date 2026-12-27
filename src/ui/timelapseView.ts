/**
 * City History Timelapse Replay UI (Chronicle 3rd tab).
 *
 * Exports pure color-cell decoding (`frameToColorGrid`) so tests run in Node without canvas/DOM,
 * plus `renderTimelapsePanel` & interactive Play/Pause/Speed/Scrubber wiring.
 */
import type { TimelapseFrame } from '../types.ts';
import {
  TIMELAPSE_COLORS,
  TIMELAPSE_GRID,
  rleDecode,
  selectGrowthStripIndices,
  type TimelapseCellCode,
} from '../sim/timelapse.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function frameToColorGrid(frame: TimelapseFrame): string[] {
  const n = (frame.gridSize || TIMELAPSE_GRID) * (frame.gridSize || TIMELAPSE_GRID);
  const chars = rleDecode(frame.rle, n);
  const colors = new Array<string>(chars.length);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i] as TimelapseCellCode;
    colors[i] = TIMELAPSE_COLORS[ch] ?? TIMELAPSE_COLORS.g;
  }
  return colors;
}

export function timelapseKey(frames: readonly TimelapseFrame[]): string {
  if (frames.length === 0) return 'empty';
  const last = frames[frames.length - 1];
  return `${frames.length}:${frames[0].paceYear}:${last.paceYear}:${last.population}:${last.gold}`;
}

export function renderTimelapsePanelHtml(frames: readonly TimelapseFrame[], speed = 1): string {
  if (frames.length === 0) {
    return `<div class="timelapse-empty">Play through your first year to record the city's history replay.</div>`;
  }
  const maxIdx = Math.max(0, frames.length - 1);
  const latest = frames[maxIdx];
  return `<div class="timelapse-wrap">
    <div class="timelapse-stage">
      <canvas id="timelapse-canvas" width="224" height="224" aria-label="City history growth timelapse map"></canvas>
      <div class="timelapse-legend" aria-label="Map legend">
        <span><i style="background:${TIMELAPSE_COLORS.R}"></i>Res</span>
        <span><i style="background:${TIMELAPSE_COLORS.C}"></i>Com</span>
        <span><i style="background:${TIMELAPSE_COLORS.I}"></i>Ind</span>
        <span><i style="background:${TIMELAPSE_COLORS.V}"></i>Civic</span>
        <span><i style="background:${TIMELAPSE_COLORS.r}"></i>Road</span>
        <span><i style="background:${TIMELAPSE_COLORS.P}"></i>Park</span>
        <span><i style="background:${TIMELAPSE_COLORS.w}"></i>Water</span>
      </div>
    </div>
    <div class="timelapse-readout" id="timelapse-readout">
      <strong>Year ${latest.paceYear}</strong> · Pop ${latest.population.toLocaleString()} · ${latest.gold.toLocaleString()}🪙
    </div>
    <div class="timelapse-controls">
      <button type="button" class="mini-btn" id="btn-timelapse-play" aria-pressed="false">▶ Play</button>
      <button type="button" class="mini-btn" id="btn-timelapse-speed" data-speed="${speed}">${speed}×</button>
      <input type="range" id="timelapse-scrubber" min="0" max="${maxIdx}" value="${maxIdx}" aria-label="Timelapse year scrubber" />
      <span class="timelapse-count" id="timelapse-count">${maxIdx + 1}/${frames.length}</span>
      <button type="button" class="mini-btn" id="btn-timelapse-export" title="Download a gold-framed 4-panel PNG strip from founding to present">📷 Strip</button>
    </div>
    <p class="city-subhint">${esc(`${frames.length} annual snapshot${frames.length === 1 ? '' : 's'} recorded (Year ${frames[0].paceYear}–${latest.paceYear}).`)}</p>
  </div>`;
}

export function paintTimelapseCanvas(canvas: HTMLCanvasElement, frame: TimelapseFrame): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const g = Math.max(1, frame.gridSize || TIMELAPSE_GRID);
  const colors = frameToColorGrid(frame);
  const cw = canvas.width / g;
  const ch = canvas.height / g;
  for (let y = 0; y < g; y++) {
    for (let x = 0; x < g; x++) {
      ctx.fillStyle = colors[y * g + x];
      ctx.fillRect(x * cw, y * ch, Math.ceil(cw), Math.ceil(ch));
    }
  }
}

/** Composites up to 4 evenly spaced growth frames into a gold-framed dark-navy PNG strip. */
export function buildGrowthStripCanvas(frames: readonly TimelapseFrame[]): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || frames.length === 0) return null;
  const idxs = selectGrowthStripIndices(frames.length, 4);
  const size = 192;
  const pad = 16;
  const head = 44;
  const foot = 28;
  const out = document.createElement('canvas');
  out.width = pad + idxs.length * (size + pad);
  out.height = head + size + foot + pad;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#0b1222';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.strokeStyle = '#e5b454';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, out.width - 8, out.height - 8);
  ctx.fillStyle = '#f6dc9b';
  ctx.font = 'bold 15px system-ui, -apple-system, sans-serif';
  ctx.fillText('Isometropolis — City Growth Time-Lapse', pad, 28);

  const scratch = document.createElement('canvas');
  scratch.width = size;
  scratch.height = size;
  for (let i = 0; i < idxs.length; i++) {
    const fr = frames[idxs[i]];
    paintTimelapseCanvas(scratch, fr);
    const x = pad + i * (size + pad);
    ctx.drawImage(scratch, x, head);
    ctx.strokeStyle = 'rgba(229, 180, 84, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, head, size, size);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 11.5px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Year ${fr.paceYear} · Pop ${fr.population.toLocaleString()}`, x, head + size + 18);
  }
  return out;
}
