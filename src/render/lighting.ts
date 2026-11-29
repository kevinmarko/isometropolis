import { Season } from '../types.ts';
import { getNightModifiers } from '../sim/seasons.ts';
import { createScratchCanvas, drawAtlasGlow, type GlowKind, getScratch2D, type ScratchCanvas } from './textureAtlas.ts';

export type LightingPhase = 'dawn' | 'daylight' | 'golden_hour' | 'twilight' | 'night';

export interface DayPhaseWeights {
  mod: number;
  nightFactor: number;
  dawn: number;
  daylight: number;
  golden: number;
  twilight: number;
  nightVis: number;
}

function sstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Continuous periodic phase weights across S^1 ([0, 1) with seamless midnight wraparound).
 * Keeps golden hour strong at dusk (~0.72) while delaying Purkinje night shift until twilight/night.
 */
export function computeDayPhaseWeights(dayTime: number): DayPhaseWeights {
  const mod = Number.isFinite(dayTime) ? ((dayTime % 1) + 1) % 1 : 0.35;
  const nightFactor = getNightModifiers(mod).nightFactor;
  const dawn = sstep(0.08, 0.17, mod) * (1 - sstep(0.20, 0.29, mod));
  const golden = sstep(0.56, 0.67, mod) * (1 - sstep(0.695, 0.785, mod));
  const twilight = sstep(0.715, 0.785, mod) * (1 - sstep(0.80, 0.875, mod));
  const nightVis = sstep(0.45, 0.98, nightFactor);
  const daylight = Math.max(0, 1 - Math.max(dawn, golden, twilight, nightVis));
  return { mod, nightFactor, dawn, daylight, golden, twilight, nightVis };
}

export interface LightingRig {
  phase: LightingPhase;
  nightFactor: number;
  nightBucket: 0 | 1;
  skyTop: string;
  skyBot: string;
  shadowTint: string;
  shadowShearX: number;
  shadowShearY: number;
  landTintMult: number;
  gradeTint: string | null;
  gradeAlpha: number;
  emissiveStrength: number;
  sunshaftAlpha: number;
}

export function computeLightingRig(dayTime: number, season: Season): LightingRig {
  const mod = Number.isFinite(dayTime) ? ((dayTime % 1) + 1) % 1 : 0.35;
  const nightMod = getNightModifiers(mod);
  const nf = nightMod.nightFactor;
  const nightBucket: 0 | 1 = nf > 0.25 ? 1 : 0;

  let phase: LightingPhase = 'daylight';
  if (mod >= 0.14 && mod < 0.22) phase = 'dawn';
  else if (mod >= 0.22 && mod < 0.62) phase = 'daylight';
  else if (mod >= 0.62 && mod < 0.74) phase = 'golden_hour';
  else if (mod >= 0.74 && mod < 0.86) phase = 'twilight';
  else phase = 'night';

  const sunAngleOff = (mod - 0.42) * 0.9;
  const shadowShearX = Math.max(0.28, Math.min(0.75, 0.44 + sunAngleOff * 0.22));
  const shadowShearY = shadowShearX * 0.36;

  if (phase === 'night') {
    return {
      phase,
      nightFactor: nf,
      nightBucket,
      skyTop: '#0E152B',
      skyBot: '#070C1A',
      shadowTint: 'rgba(6, 10, 26, 0.42)',
      shadowShearX,
      shadowShearY,
      landTintMult: 0.74,
      gradeTint: '#24345a',
      gradeAlpha: 0.42,
      emissiveStrength: 1.0,
      sunshaftAlpha: 0,
    };
  }

  if (phase === 'twilight') {
    return {
      phase,
      nightFactor: nf,
      nightBucket,
      skyTop: '#2E2F62',
      skyBot: '#5E3B6E',
      shadowTint: 'rgba(14, 20, 46, 0.36)',
      shadowShearX,
      shadowShearY,
      landTintMult: 0.84,
      gradeTint: '#5b467a',
      gradeAlpha: 0.30,
      emissiveStrength: 0.78,
      sunshaftAlpha: 0.08,
    };
  }

  if (phase === 'golden_hour') {
    return {
      phase,
      nightFactor: nf,
      nightBucket,
      skyTop: season === 'Winter' ? '#D6B8A8' : '#F4B87A',
      skyBot: season === 'Winter' ? '#6D7A96' : '#6B587E',
      shadowTint: 'rgba(54, 34, 68, 0.30)',
      shadowShearX: shadowShearX * 1.15,
      shadowShearY: shadowShearY * 1.12,
      landTintMult: 1.02,
      gradeTint: '#f2c298',
      gradeAlpha: 0.14,
      emissiveStrength: 0.42,
      sunshaftAlpha: 0.26,
    };
  }

  if (phase === 'dawn') {
    return {
      phase,
      nightFactor: nf,
      nightBucket,
      skyTop: '#90B6D8',
      skyBot: '#E8B89C',
      shadowTint: 'rgba(32, 42, 68, 0.26)',
      shadowShearX,
      shadowShearY,
      landTintMult: 0.96,
      gradeTint: '#e8d0c4',
      gradeAlpha: 0.10,
      emissiveStrength: 0.28,
      sunshaftAlpha: 0.14,
    };
  }

  // Daylight
  return {
    phase,
    nightFactor: nf,
    nightBucket,
    skyTop: season === 'Winter' ? '#D5E3EE' : '#C8DFF0',
    skyBot: season === 'Winter' ? '#A8C1D6' : '#8CB8DC',
    shadowTint: season === 'Winter' ? 'rgba(58, 84, 122, 0.24)' : 'rgba(28, 42, 68, 0.24)',
    shadowShearX,
    shadowShearY,
    landTintMult: 1.0,
    gradeTint: null,
    gradeAlpha: 0,
    emissiveStrength: 0,
    sunshaftAlpha: 0,
  };
}

export class LightingCompositor {
  private bloomCanvas: ScratchCanvas | null = null;
  private bloomCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  private bloomActive = false;

  public beginBloom(vw: number, vh: number, rig: LightingRig): void {
    this.bloomActive = false;
    if (rig.emissiveStrength <= 0.12 || vw <= 0 || vh <= 0) return;

    const bw = Math.max(2, Math.floor(vw * 0.5));
    const bh = Math.max(2, Math.floor(vh * 0.5));
    if (!this.bloomCanvas || this.bloomCanvas.width !== bw || this.bloomCanvas.height !== bh) {
      this.bloomCanvas = createScratchCanvas(bw, bh);
      this.bloomCtx = getScratch2D(this.bloomCanvas);
    }
    if (!this.bloomCtx) return;

    this.bloomCtx.clearRect(0, 0, bw, bh);
    this.bloomActive = true;
  }

  public addBloomGlow(x: number, y: number, radius: number, kind: GlowKind, alpha = 0.7): void {
    if (!this.bloomActive || !this.bloomCtx || radius <= 0.5 || alpha <= 0.02) return;
    const g = this.bloomCtx as CanvasRenderingContext2D;
    g.save();
    g.globalCompositeOperation = 'lighter';
    drawAtlasGlow(g, kind, x * 0.5, y * 0.5, radius * 0.5, alpha);
    g.restore();
  }

  public applyPostLighting(
    ctx: CanvasRenderingContext2D,
    vw: number,
    vh: number,
    rig: LightingRig,
    camZoom: number
  ): void {
    if (vw <= 0 || vh <= 0) return;

    // Color grade tint preserving shadow chroma instead of muddying with grey veil
    if (rig.gradeTint && rig.gradeAlpha > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = rig.gradeAlpha;
      ctx.fillStyle = rig.gradeTint;
      ctx.fillRect(0, 0, vw, vh);
      ctx.restore();
    }

    // Half-res additive emissive bloom composited softly with screen blend
    if (this.bloomActive && this.bloomCanvas && rig.emissiveStrength > 0.1) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(0.82, 0.35 + rig.emissiveStrength * 0.45);
      ctx.drawImage(this.bloomCanvas, 0, 0, vw, vh);
      ctx.restore();
    }

    // Golden Hour / Dawn diagonal sunshafts from WNW key light
    if (rig.sunshaftAlpha > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = rig.sunshaftAlpha;
      const shaftGrad = ctx.createLinearGradient(0, 0, vw * 0.72, vh * 0.78);
      shaftGrad.addColorStop(0, 'rgba(255, 224, 158, 0.55)');
      shaftGrad.addColorStop(0.55, 'rgba(244, 184, 122, 0.18)');
      shaftGrad.addColorStop(1, 'rgba(244, 184, 122, 0)');
      ctx.fillStyle = shaftGrad;
      ctx.fillRect(0, 0, vw, vh);
      ctx.restore();
    }

    // Subtle zoom-out aerial horizon haze
    if (camZoom < 0.48) {
      const hazeAlpha = Math.min(0.16, (0.48 - camZoom) * 0.65);
      ctx.save();
      ctx.fillStyle = rig.skyTop;
      ctx.globalAlpha = hazeAlpha;
      ctx.fillRect(0, 0, vw, Math.min(vh * 0.28, 160));
      ctx.restore();
    }
  }
}
