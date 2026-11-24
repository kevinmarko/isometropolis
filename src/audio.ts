import type { Season } from './types.ts';

type TimeBand = 'day' | 'dawn' | 'dusk' | 'night';

const SEASON_CHORDS: Record<Season, Record<TimeBand, number[][]>> = {
  Spring: {
    day: [
      [261.63, 329.63, 392.0, 493.88],
      [293.66, 369.99, 440.0, 523.25],
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
    ],
    dawn: [
      [261.63, 329.63, 392.0],
      [246.94, 329.63, 392.0],
      [220.0, 293.66, 392.0],
      [196.0, 293.66, 392.0],
    ],
    dusk: [
      [220.0, 261.63, 329.63, 392.0],
      [196.0, 246.94, 293.66, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [164.81, 246.94, 329.63],
    ],
    night: [
      [130.81, 196.0, 246.94, 329.63],
      [110.0, 164.81, 196.0, 261.63],
      [87.31, 164.81, 220.0, 261.63],
      [98.0, 146.83, 220.0, 246.94],
    ],
  },
  Summer: {
    day: [
      [261.63, 329.63, 392.0, 587.33],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 440.0],
      [261.63, 293.66, 392.0, 493.88],
    ],
    dawn: [
      [220.0, 293.66, 392.0],
      [196.0, 293.66, 392.0],
      [174.61, 261.63, 349.23],
      [196.0, 246.94, 329.63],
    ],
    dusk: [
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 329.63],
      [220.0, 261.63, 329.63, 392.0],
      [164.81, 220.0, 293.66],
    ],
    night: [
      [130.81, 196.0, 293.66, 329.63],
      [110.0, 164.81, 220.0, 293.66],
      [98.0, 164.81, 246.94],
      [87.31, 146.83, 220.0, 261.63],
    ],
  },
  Autumn: {
    day: [
      [146.83, 220.0, 261.63, 329.63],
      [116.54, 174.61, 220.0, 293.66],
      [130.81, 196.0, 246.94, 293.66],
      [110.0, 164.81, 220.0, 261.63],
    ],
    dawn: [
      [146.83, 196.0, 261.63],
      [130.81, 196.0, 246.94],
      [116.54, 174.61, 261.63],
      [110.0, 164.81, 220.0],
    ],
    dusk: [
      [146.83, 220.0, 261.63, 329.63],
      [130.81, 196.0, 261.63, 329.63],
      [116.54, 174.61, 220.0, 293.66],
      [98.0, 146.83, 220.0],
    ],
    night: [
      [110.0, 164.81, 196.0, 261.63],
      [98.0, 146.83, 196.0, 246.94],
      [87.31, 130.81, 174.61, 220.0],
      [82.41, 130.81, 164.81, 220.0],
    ],
  },
  Winter: {
    day: [
      [220.0, 261.63, 329.63, 493.88],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 392.0],
      [164.81, 246.94, 329.63, 392.0],
    ],
    dawn: [
      [196.0, 261.63, 329.63],
      [174.61, 246.94, 329.63],
      [164.81, 246.94, 293.66],
      [146.83, 220.0, 293.66],
    ],
    dusk: [
      [174.61, 220.0, 293.66, 329.63],
      [164.81, 220.0, 261.63, 329.63],
      [146.83, 220.0, 261.63],
      [130.81, 196.0, 246.94],
    ],
    night: [
      [110.0, 164.81, 220.0, 261.63],
      [87.31, 130.81, 196.0, 246.94],
      [98.0, 146.83, 220.0],
      [82.41, 123.47, 196.0, 246.94],
    ],
  },
};

function getTimeBand(dayTime: number): TimeBand {
  const safe = Number.isFinite(dayTime) ? dayTime : 0.28;
  const mod = safe % 1;
  const t = mod < 0 ? (mod + 1 >= 1 ? 0 : mod + 1) : mod;
  if (t >= 0.86 || t <= 0.08) return 'night';
  if (t > 0.68 && t < 0.86) return 'dusk';
  if (t > 0.08 && t < 0.2) return 'dawn';
  return 'day';
}

function disconnectSafe(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore nodes that are already disconnected
  }
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private _muted = false;
  private _masterVolume = 0.75;
  private _musicMuted = false;
  private _sfxMuted = false;

  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private ambNoise: AudioBufferSourceNode | null = null;
  private surfGain: GainNode | null = null;
  private cityGain: GainNode | null = null;
  private nextChordAt = 0;
  private chordStep = 0;

  public get muted(): boolean {
    return this._muted;
  }

  public set muted(b: boolean) {
    this._muted = Boolean(b);
    if (this.ctx && this.masterGain) {
      const target = this._muted ? 0 : this._masterVolume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  public get masterVolume(): number {
    return this._masterVolume;
  }

  public set masterVolume(v: number) {
    this.setMasterVolume(v);
  }

  public get musicMuted(): boolean {
    return this._musicMuted;
  }

  public set musicMuted(b: boolean) {
    this.setMusicMuted(b);
  }

  public get sfxMuted(): boolean {
    return this._sfxMuted;
  }

  public set sfxMuted(b: boolean) {
    this.setSfxMuted(b);
  }

  public setMasterVolume(v: number): void {
    if (!Number.isFinite(v)) return;
    this._masterVolume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.masterGain) {
      const target = this._muted ? 0 : this._masterVolume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  public setMusicMuted(b: boolean): void {
    this._musicMuted = Boolean(b);
    if (this.ctx && this.musicGain) {
      this.musicGain.gain.setTargetAtTime(this._musicMuted ? 0 : 1, this.ctx.currentTime, 0.08);
    }
  }

  public setSfxMuted(b: boolean): void {
    this._sfxMuted = Boolean(b);
    if (this.ctx && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this._sfxMuted ? 0 : 1, this.ctx.currentTime, 0.05);
    }
  }

  private ensureBuses(ctx: AudioContext): void {
    if (this.masterGain && this.sfxGain && this.musicGain) return;
    const masterGain = ctx.createGain();
    masterGain.gain.value = this._muted ? 0 : this._masterVolume;
    masterGain.connect(ctx.destination);

    const sfxGain = ctx.createGain();
    sfxGain.gain.value = this._sfxMuted ? 0 : 1;
    sfxGain.connect(masterGain);

    const musicGain = ctx.createGain();
    musicGain.gain.value = this._musicMuted ? 0 : 1;
    musicGain.connect(masterGain);

    this.masterGain = masterGain;
    this.sfxGain = sfxGain;
    this.musicGain = musicGain;
  }

  private ensureAmbienceNodes(ctx: AudioContext): void {
    this.ensureBuses(ctx);
    if (this.ambNoise) return;
    const len = Math.floor(ctx.sampleRate * 2.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'bandpass';
    surfFilter.frequency.value = 360;
    surfFilter.Q.value = 0.85;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0;

    const cityFilter = ctx.createBiquadFilter();
    cityFilter.type = 'lowpass';
    cityFilter.frequency.value = 210;
    const cityGain = ctx.createGain();
    cityGain.gain.value = 0;

    const out = this.sfxGain ?? ctx.destination;

    src.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(out);

    src.connect(cityFilter);
    cityFilter.connect(cityGain);
    cityGain.connect(out);

    src.start();
    this.ambNoise = src;
    this.surfGain = surfGain;
    this.cityGain = cityGain;
  }

  public updateAmbience(zoom: number, waterRatio: number, urbanRatio: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.ensureAmbienceNodes(this.ctx);
    if (!this.surfGain || !this.cityGain) return;
    const now = this.ctx.currentTime;
    if (this._muted || this._sfxMuted) {
      this.surfGain.gain.setTargetAtTime(0, now, 0.08);
      this.cityGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const zoomFactor = Math.max(0.18, Math.min(1.0, (zoom - 0.25) / 1.4));
    const targetSurf = Math.min(0.018, waterRatio * 0.022 * zoomFactor);
    const targetCity = Math.min(0.02, urbanRatio * 0.024 * zoomFactor);
    this.surfGain.gain.setTargetAtTime(targetSurf, now, 0.2);
    this.cityGain.gain.setTargetAtTime(targetCity, now, 0.2);
  }

  public updateMusic(dayTime: number, season: Season): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.ensureBuses(this.ctx);
    if (this._muted || this._musicMuted || !this.musicGain) return;

    const now = this.ctx.currentTime;
    if (now < this.nextChordAt) return;

    const band = getTimeBand(dayTime);
    const chords = SEASON_CHORDS[season]?.[band] ?? SEASON_CHORDS.Spring.day;
    const freqs = chords[this.chordStep % chords.length];
    this.chordStep = (this.chordStep + 1) % chords.length;

    const dur = band === 'night' ? 4.4 : 3.8;
    this.nextChordAt = now + dur * 0.92;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value =
      band === 'night' ? 720 : band === 'dusk' || band === 'dawn' ? 980 : season === 'Winter' ? 1280 : 1120;
    filter.Q.value = 0.6;

    const env = this.ctx.createGain();
    const peakGain = band === 'night' ? 0.026 : 0.032;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.75);
    env.gain.linearRampToValueAtTime(peakGain * 0.88, now + dur * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    filter.connect(env);
    env.connect(this.musicGain);

    let remaining = freqs.length;
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.connect(filter);
      osc.onended = () => {
        disconnectSafe(osc);
        remaining--;
        if (remaining <= 0) {
          disconnectSafe(filter);
          disconnectSafe(env);
        }
      };
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this._muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (typeof AudioCtx !== 'function') return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    this.ensureBuses(this.ctx);
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private getSfxDest(ctx: AudioContext): AudioNode {
    return this.sfxGain ?? ctx.destination;
  }

  public playClick(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.045);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.onended = () => {
      disconnectSafe(osc);
      disconnectSafe(gain);
    };
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playPlace(count = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const baseFreq = Math.min(860, 360 + count * 14);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.085);
    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.onended = () => {
      disconnectSafe(osc);
      disconnectSafe(gain);
    };
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playBulldoze(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.14);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    src.onended = () => {
      disconnectSafe(src);
      disconnectSafe(filter);
      disconnectSafe(gain);
    };
    src.start(now);
  }

  public playBlessing(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 987.77];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.045;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.05, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(this.getSfxDest(ctx));
      osc.onended = () => {
        disconnectSafe(osc);
        disconnectSafe(gain);
      };
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playThunder(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.28);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 1.4);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(880, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.26);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    src.onended = () => {
      disconnectSafe(src);
      disconnectSafe(filter);
      disconnectSafe(gain);
    };
    src.start(now);

    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(115, now);
    boom.frequency.exponentialRampToValueAtTime(38, now + 0.28);
    bGain.gain.setValueAtTime(0.14, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    boom.connect(bGain);
    bGain.connect(this.getSfxDest(ctx));
    boom.onended = () => {
      disconnectSafe(boom);
      disconnectSafe(bGain);
    };
    boom.start(now);
    boom.stop(now + 0.29);
  }

  public playEraAdvance(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + i * 0.085;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.085, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.getSfxDest(ctx));
      osc.onended = () => {
        disconnectSafe(osc);
        disconnectSafe(gain);
      };
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }

  public playRoar(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.35);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.onended = () => {
      disconnectSafe(osc);
      disconnectSafe(filter);
      disconnectSafe(gain);
    };
    osc.start(now);
    osc.stop(now + 0.37);
  }

  public playAlert(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const t = now + i * 0.14;
      osc.frequency.setValueAtTime(i === 0 ? 500 : 660, t);
      gain.gain.setValueAtTime(0.05, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(gain);
      gain.connect(this.getSfxDest(ctx));
      osc.onended = () => {
        disconnectSafe(osc);
        disconnectSafe(gain);
      };
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }
}
