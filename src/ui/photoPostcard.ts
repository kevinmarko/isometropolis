/**
 * Pure Photo Mode helpers for sun-scrubber formatting, Orbit yaw retention, and Tilt-Shift PNG compositing.
 */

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
