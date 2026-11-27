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
  private _sfxMuted = false;
  private _pageHidden = false;

  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private ambNoise: AudioBufferSourceNode | null = null;
  private surfGain: GainNode | null = null;
  private cityGain: GainNode | null = null;

  public get muted(): boolean {
    return this._muted;
  }

  public set muted(b: boolean) {
    this._muted = Boolean(b);
    if (this.ctx && this.masterGain) {
      const target = this._muted || this._pageHidden ? 0 : this._masterVolume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
    if (this.ctx) {
      if (this._muted && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
        void Promise.resolve(this.ctx.suspend()).catch(() => {});
      } else if (!this._muted && !this._pageHidden && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        void Promise.resolve(this.ctx.resume()).catch(() => {});
      }
    }
  }

  public setPageHidden(hidden: boolean): void {
    this._pageHidden = Boolean(hidden);
    if (!this.ctx) return;
    if (this._pageHidden) {
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      }
      if (this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
        void Promise.resolve(this.ctx.suspend()).catch(() => {});
      }
    } else {
      if (this.masterGain) {
        const target = this._muted ? 0 : this._masterVolume;
        this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
      }
      if (!this._muted && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        void Promise.resolve(this.ctx.resume()).catch(() => {});
      }
    }
  }

  public get masterVolume(): number {
    return this._masterVolume;
  }

  public set masterVolume(v: number) {
    this.setMasterVolume(v);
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
      const target = this._muted || this._pageHidden ? 0 : this._masterVolume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  public setSfxMuted(b: boolean): void {
    this._sfxMuted = Boolean(b);
    if (this.ctx && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this._sfxMuted ? 0 : 1, this.ctx.currentTime, 0.05);
    }
  }

  private ensureBuses(ctx: AudioContext): void {
    if (this.masterGain && this.sfxGain) return;
    const masterGain = ctx.createGain();
    masterGain.gain.value = this._muted ? 0 : this._masterVolume;
    masterGain.connect(ctx.destination);

    const sfxGain = ctx.createGain();
    sfxGain.gain.value = this._sfxMuted ? 0 : 1;
    sfxGain.connect(masterGain);

    this.masterGain = masterGain;
    this.sfxGain = sfxGain;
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

  private ensureContext(): AudioContext | null {
    if (this._muted || this._pageHidden || typeof window === 'undefined') return null;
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
      if (typeof this.ctx.resume === 'function') {
        void Promise.resolve(this.ctx.resume()).catch(() => {});
      }
      return null;
    }
    if (this.ctx.state === 'closed') {
      return null;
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
