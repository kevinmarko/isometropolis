/**
 * Tiny runtime Photo Mode clock/yaw helpers (kept separate from photoPostcard.ts so
 * postcard Canvas2D rendering/framing loads lazily only on export).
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

export function effectivePhotoViewYaw(isPhotoMode: boolean, photoOrbitAngle: number): number {
  if (!isPhotoMode || !Number.isFinite(photoOrbitAngle)) return 0;
  return photoOrbitAngle;
}
