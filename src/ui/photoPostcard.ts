/**
 * Pure Photo Mode helpers for sun-scrubber formatting, Orbit yaw retention, Tilt-Shift PNG compositing,
 * and City Postcard footer formatting / frame drawing.
 */
import type { EraId, Season } from '../types.ts';

export const POSTCARD_FOOTER_PX = 48;

export interface PostcardMetadata {
  worldName: string;
  civName: string;
  year: number;
  season: Season;
  era: EraId;
  population: number;
  happinessPct?: number;
  seedCode: string;
}

const ERA_LABELS: Readonly<Record<EraId, string>> = {
  1: 'Age I · Dawn',
  2: 'Age II · Kingdoms',
  3: 'Age III · Metropolis',
};

export function formatPostcardFooter(meta: PostcardMetadata): {
  headline: string;
  statsLine: string;
  seedLine: string;
  filename: string;
} {
  const eraLabel = ERA_LABELS[meta.era];
  const headline = `${meta.worldName} · ${meta.civName}`;
  const popStr = Math.round(meta.population).toLocaleString('en-US');
  let statsLine = `Year ${meta.year} (${meta.season}) · ${eraLabel} · Pop ${popStr}`;
  if (typeof meta.happinessPct === 'number' && Number.isFinite(meta.happinessPct)) {
    statsLine += ` · ${Math.round(meta.happinessPct)}% Happy`;
  }
  const seedLine = `SEED ${meta.seedCode}`;
  const slug =
    meta.worldName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'city';
  const filename = `isometropolis-${slug}-yr${meta.year}.png`;
  return { headline, statsLine, seedLine, filename };
}

export function drawPostcardFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pad: number,
  dpr: number,
  meta: PostcardMetadata,
  showStatsBanner = true
): void {
  const s = Math.max(1, dpr);
  const footerH = Math.round(POSTCARD_FOOTER_PX * s);
  const imgH = Math.max(0, height - pad * 2 - footerH);

  ctx.save();
  ctx.strokeStyle = '#d4a84b';
  ctx.lineWidth = Math.max(1, s);
  ctx.strokeRect(pad - 0.5, pad - 0.5, width - pad * 2 + 1, imgH + 1);

  if (showStatsBanner) {
    const footer = formatPostcardFooter(meta);
    const gap = Math.round(4 * s);
    const plateX = pad;
    const plateY = pad + imgH + gap;
    const plateW = Math.max(0, width - pad * 2);
    const plateH = Math.max(0, footerH - gap);

    ctx.fillStyle = '#0e1624';
    ctx.fillRect(plateX, plateY, plateW, plateH);

    ctx.strokeStyle = '#d4a84b';
    ctx.lineWidth = Math.max(1, s);
    ctx.beginPath();
    ctx.moveTo(plateX, plateY + 0.5);
    ctx.lineTo(plateX + plateW, plateY + 0.5);
    ctx.stroke();

    const insetX = Math.round(12 * s);
    ctx.textBaseline = 'middle';

    ctx.textAlign = 'left';
    ctx.fillStyle = '#e5b454';
    ctx.font = `700 ${15 * s}px Georgia, serif`;
    ctx.fillText(footer.headline, plateX + insetX, plateY + Math.round(plateH * 0.36));

    ctx.fillStyle = '#e9e3d5';
    ctx.font = `${11.5 * s}px system-ui, -apple-system, sans-serif`;
    ctx.fillText(footer.statsLine, plateX + insetX, plateY + Math.round(plateH * 0.72));

    ctx.textAlign = 'right';
    ctx.fillStyle = '#e5c97e';
    ctx.font = `${11 * s}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(footer.seedLine, plateX + plateW - insetX, plateY + Math.round(plateH * 0.54));
  } else {
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e5b454';
    ctx.font = `600 ${13 * s}px Georgia, serif`;
    ctx.fillText(`${meta.worldName} · Year ${meta.year}`, pad, pad + imgH + Math.round(footerH * 0.54));
  }
  ctx.restore();
}

export function formatPhotoSunTime(dayTime: number | null): string {
  if (dayTime === null || !Number.isFinite(dayTime)) return 'Live';
  const wrapped = ((dayTime % 1) + 1) % 1;
  // Aligns with computeLightingRig: 0.17 -> ~06:00, 0.42 -> ~12:00, 0.67 -> ~18:00, 0.92 -> ~00:00
  const totalMins = Math.round((((wrapped + 0.08) % 1) * 24) * 60) % 1440;
  const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  const clock = `${hh}:${mm}`;
  if (wrapped >= 0.86 || wrapped <= 0.08) return `🌃 ${clock}`;
  if (wrapped > 0.68) return `🌇 ${clock}`;
  if (wrapped < 0.2) return `🌅 ${clock}`;
  return `☀️ ${clock}`;
}

/**
 * Keeps the accumulated camera orbit angle while Photo Mode remains active so pausing Orbit holds the current
 * framing instead of snapping yaw back to 0°.
 */
export function effectivePhotoViewYaw(isPhotoMode: boolean, photoOrbitAngle: number): number {
  if (!isPhotoMode || !Number.isFinite(photoOrbitAngle)) return 0;
  return photoOrbitAngle;
}

/**
 * Composites the CSS-like miniature Tilt-Shift top/bottom blur onto a 2D export canvas.
 * Uses a 1:1 edge-clamped padded source so blur never stretches or darkens at the outer edges.
 * Matches `.photo-tiltshift-overlay`: full blur at top/bottom edges, clear focal band across 30%-70%.
 */
export function compositeTiltShift(
  targetCtx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  dx: number,
  dy: number,
  width: number,
  height: number,
  dpr = 1
): void {
  if (width <= 0 || height <= 0) return;
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = width;
  blurCanvas.height = height;
  const bctx = blurCanvas.getContext('2d');
  if (!bctx) return;

  const blurPx = Math.max(2, Math.round(4 * Math.max(1, dpr)));
  const pad = blurPx * 2;
  const paddedCanvas = document.createElement('canvas');
  paddedCanvas.width = width + pad * 2;
  paddedCanvas.height = height + pad * 2;
  const pctx = paddedCanvas.getContext('2d');

  bctx.save();
  if (typeof bctx.filter === 'string') {
    bctx.filter = `blur(${blurPx}px)`;
    if (pctx) {
      // 1:1 pixel-aligned center + edge-clamped margin prevents dark border vignette and scale ghosting.
      pctx.drawImage(sourceCanvas, pad, pad, width, height);
      pctx.drawImage(sourceCanvas, 0, 0, 1, height, 0, pad, pad, height);
      pctx.drawImage(sourceCanvas, width - 1, 0, 1, height, pad + width, pad, pad, height);
      pctx.drawImage(sourceCanvas, 0, 0, width, 1, pad, 0, width, pad);
      pctx.drawImage(sourceCanvas, 0, height - 1, width, 1, pad, pad + height, width, pad);
      pctx.drawImage(sourceCanvas, 0, 0, 1, 1, 0, 0, pad, pad);
      pctx.drawImage(sourceCanvas, width - 1, 0, 1, 1, pad + width, 0, pad, pad);
      pctx.drawImage(sourceCanvas, 0, height - 1, 1, 1, 0, pad + height, pad, pad);
      pctx.drawImage(sourceCanvas, width - 1, height - 1, 1, 1, pad + width, pad + height, pad, pad);
      bctx.drawImage(paddedCanvas, -pad, -pad, width + pad * 2, height + pad * 2);
    } else {
      bctx.drawImage(sourceCanvas, 0, 0, width, height);
    }
  } else {
    // Multi-pass bilinear downscale/upscale blur fallback when Canvas2D filter is unavailable.
    const pass1 = document.createElement('canvas');
    pass1.width = Math.max(1, Math.round(width * 0.25));
    pass1.height = Math.max(1, Math.round(height * 0.25));
    const c1 = pass1.getContext('2d');
    const pass2 = document.createElement('canvas');
    pass2.width = Math.max(1, Math.round(width * 0.15));
    pass2.height = Math.max(1, Math.round(height * 0.15));
    const c2 = pass2.getContext('2d');
    if (c1 && c2) {
      c1.imageSmoothingEnabled = true;
      c2.imageSmoothingEnabled = true;
      bctx.imageSmoothingEnabled = true;
      c1.drawImage(sourceCanvas, 0, 0, pass1.width, pass1.height);
      c2.drawImage(pass1, 0, 0, pass2.width, pass2.height);
      bctx.drawImage(pass2, 0, 0, width, height);
    } else {
      bctx.drawImage(sourceCanvas, 0, 0, width, height);
    }
  }
  bctx.restore();

  bctx.save();
  bctx.globalCompositeOperation = 'destination-in';
  const mask = bctx.createLinearGradient(0, 0, 0, height);
  mask.addColorStop(0, 'rgba(0, 0, 0, 1)');
  mask.addColorStop(0.3, 'rgba(0, 0, 0, 0)');
  mask.addColorStop(0.7, 'rgba(0, 0, 0, 0)');
  mask.addColorStop(1, 'rgba(0, 0, 0, 1)');
  bctx.fillStyle = mask;
  bctx.fillRect(0, 0, width, height);
  bctx.restore();

  targetCtx.drawImage(blurCanvas, dx, dy, width, height);
}
