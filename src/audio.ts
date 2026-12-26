export type AudioSeason = 'Spring' | 'Summer' | 'Autumn' | 'Winter';

export type BuildSfxMaterial = 'default' | 'road' | 'wood' | 'stone' | 'metal' | 'park';

export interface WorldAudioContext {
  rain: number;        // 0..1
  snow: number;        // 0..1
  wind: number;        // 0..1
  lightning: number;   // 0..1
  dayTime: number;     // 0..1 (dawn ~0.2)
  nightFactor: number; // 0..1
  season: AudioSeason;
  earthquake: number;  // 0..1
  activeFireworks: boolean;
  activeEmergency: boolean;
  hasHarbor: boolean;
  paused?: boolean;
  dt?: number;         // seconds since last call
  rushHourIntensity?: number; // 0..1
  nearParkRatio?: number;     // 0..1
  isStreetZoom?: boolean;
  portProximity?: number;     // 0..1
  viaductRailRatio?: number;  // 0..1
  stadiumEventActive?: boolean;
  fireworkIntensity?: number; // 0..1
}

export interface WorldAmbienceTargets {
  surfGain: number;
  cityGain: number;
  cityFilterHz: number;
  streetHumGain: number;
  rainGain: number;
  rainFilterHz: number;
  windGain: number;
  windFreq: number;
  windQ: number;
  quakeGain: number;
  birdsActive: boolean;
  cricketsActive: boolean;
  gullsActive: boolean;
  breezeLeavesActive: boolean;
  harborFoghornActive: boolean;
  harborFoghornGain: number;
  viaductRailActive: boolean;
  viaductRailGain: number;
  stadiumRoarActive: boolean;
  stadiumRoarGain: number;
  fireworksGain: number;
  cuesZoomOk: boolean;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function audioDawnFactor(dayTime: number): number {
  const m = ((dayTime % 1) + 1) % 1;
  if (m <= 0.07 || m >= 0.36) return 0;
  return sstep(0.07, 0.17, m) * (1 - sstep(0.24, 0.36, m));
}

/**
 * Pure ambience mix & gating calculator so world-driven audio can be tested deterministically
 * without WebAudio hardware.
 */
export function computeWorldAmbienceTargets(
  zoom: number,
  waterRatio: number,
  urbanRatio: number,
  world?: WorldAudioContext
): WorldAmbienceTargets {
  const zoomFactor = Math.max(0.18, Math.min(1.0, (zoom - 0.25) / 1.4));
  const surfGain = Math.min(0.018, Math.max(0, waterRatio) * 0.022 * zoomFactor);
  const cityGain = Math.min(0.02, Math.max(0, urbanRatio) * 0.024 * zoomFactor);

  if (!world) {
    return {
      surfGain,
      cityGain,
      cityFilterHz: Math.round(170 + zoomFactor * 150),
      streetHumGain: 0,
      rainGain: 0,
      rainFilterHz: 1550,
      windGain: 0,
      windFreq: 320,
      windQ: 1.2,
      quakeGain: 0,
      birdsActive: false,
      cricketsActive: false,
      gullsActive: false,
      breezeLeavesActive: false,
      harborFoghornActive: false,
      harborFoghornGain: 0,
      viaductRailActive: false,
      viaductRailGain: 0,
      stadiumRoarActive: false,
      stadiumRoarGain: 0,
      fireworksGain: 0,
      cuesZoomOk: zoom >= 0.85,
    };
  }

  let closeZoomFactor = zoom < 1.1 && !world.isStreetZoom ? 0 : clamp01((zoom - 1.1) / 2.9);
  if (world.isStreetZoom) {
    closeZoomFactor = Math.max(closeZoomFactor, 0.7);
  }
  const cityFilterHz = Math.round(170 + zoomFactor * 150 + closeZoomFactor * 130);
  const rushBoost = 1 + 0.35 * clamp01(world.rushHourIntensity ?? 0);
  const streetHumGain = world.paused
    ? 0
    : Number(Math.min(0.016, Math.max(0, urbanRatio) * closeZoomFactor * 0.014 * rushBoost).toFixed(5));

  const rain = clamp01(world.rain);
  const snow = clamp01(world.snow);
  const wind = clamp01(world.wind);
  const quake = clamp01(world.earthquake);
  const windStrength = Math.max(wind, snow * 0.65, rain * 0.45);
  let rainGain = Math.min(0.048, rain * 0.052 * (0.4 + 0.6 * zoomFactor));
  let windGain = windStrength > 0.08 ? Math.min(0.055, (windStrength - 0.08) * 0.06 * (0.45 + 0.55 * zoomFactor)) : 0;
  let rainFilterHz = Math.round(1550 - rain * 470);
  let windFreq = 260 + windStrength * 460;
  let windQ = 1.2 + windStrength * 2.2;
  // Seasonal wind & rain colour shifts
  if (world.season === 'Spring') {
    rainGain *= 0.92;
    rainFilterHz = Math.round(1770 - rain * 420);
    windFreq += 40;
    windQ = 1.0 + windStrength * 1.8;
  } else if (world.season === 'Summer') {
    rainGain = Math.min(0.052, rainGain * 1.08);
    rainFilterHz = Math.round(1370 - rain * 450);
    windFreq = Math.max(180, windFreq - 35);
    windQ = 0.95 + windStrength * 1.6;
  } else if (world.season === 'Autumn') {
    rainFilterHz = Math.round(1630 - rain * 460);
    windGain = Math.min(0.062, windGain * 1.18);
    windFreq += 65;
    windQ = 1.55 + windStrength * 2.2;
  } else if (world.season === 'Winter') {
    rainGain *= 0.78;
    rainFilterHz = Math.round(1870 - rain * 380);
    windGain = Math.min(0.066, windGain * 1.25);
    windFreq += 145;
    windQ = 2.0 + windStrength * 2.6;
  }
  const quakeGain = quake > 0.01 ? Math.min(0.085, quake * 0.085) : 0;

  if (world.paused) {
    return {
      surfGain: surfGain * 0.35,
      cityGain: cityGain * 0.35,
      cityFilterHz,
      streetHumGain: 0,
      rainGain: rainGain * 0.35,
      rainFilterHz,
      windGain: windGain * 0.35,
      windFreq,
      windQ,
      quakeGain: 0,
      birdsActive: false,
      cricketsActive: false,
      gullsActive: false,
      breezeLeavesActive: false,
      harborFoghornActive: false,
      harborFoghornGain: 0,
      viaductRailActive: false,
      viaductRailGain: 0,
      stadiumRoarActive: false,
      stadiumRoarGain: 0,
      fireworksGain: 0,
      cuesZoomOk: false,
    };
  }

  const portProx = clamp01(world.portProximity ?? 0);
  const viaductRatio = clamp01(world.viaductRailRatio ?? 0);
  const fwIntensity = world.activeFireworks ? clamp01(world.fireworkIntensity ?? 0.85) : 0;

  const dawn = audioDawnFactor(world.dayTime);
  const birdsActive =
    world.season !== 'Winter' &&
    urbanRatio < 0.72 &&
    dawn > 0.35 &&
    rain < 0.25 &&
    snow < 0.2 &&
    zoom >= 0.55;
  const cricketsActive =
    world.season === 'Summer' &&
    urbanRatio < 0.72 &&
    world.nightFactor > 0.45 &&
    rain < 0.25 &&
    zoom >= 0.65;
  const gullsActive = Boolean(
    (waterRatio >= 0.14 || portProx >= 0.12) &&
    zoom >= 0.85 &&
    clamp01(world.nightFactor) < 0.45 &&
    rain < 0.35 &&
    snow < 0.3
  );
  const breezeLeavesActive = Boolean(
    (world.nearParkRatio ?? 0) >= 0.18 &&
    wind >= 0.15 &&
    rain < 0.35 &&
    zoom >= 0.9
  );
  const cuesZoomOk = zoom >= 0.85;
  const harborFoghornActive = Boolean(
    (world.hasHarbor || portProx >= 0.12) &&
    (waterRatio > 0.1 || portProx >= 0.2) &&
    zoom >= 0.75
  );
  const fogBoost = rain > 0.2 || snow > 0.2 || world.season === 'Winter' ? 1.25 : 1.0;
  const harborFoghornGain = harborFoghornActive
    ? Number(
        Math.min(
          0.024,
          Math.max(portProx, world.hasHarbor ? 0.45 : 0) * (0.4 + 0.6 * zoomFactor) * fogBoost * 0.022
        ).toFixed(5)
      )
    : 0;
  const viaductRailActive = Boolean(viaductRatio >= 0.08 && (zoom >= 0.75 || world.isStreetZoom));
  const viaductRailGain = viaductRailActive
    ? Number(
        Math.min(
          0.024,
          viaductRatio * (0.45 + 0.55 * zoomFactor) * (world.isStreetZoom ? 1.25 : 1) * 0.03
        ).toFixed(5)
      )
    : 0;
  const stadiumRoarActive = Boolean(world.stadiumEventActive && zoom >= 0.6);
  const stadiumRoarGain = stadiumRoarActive
    ? Number(Math.min(0.026, (0.45 + 0.55 * zoomFactor) * 0.026).toFixed(5))
    : 0;
  const fireworksGain =
    fwIntensity > 0 && zoom >= 0.55
      ? Number(Math.min(0.032, fwIntensity * (0.4 + 0.6 * zoomFactor) * 0.032).toFixed(5))
      : 0;

  return {
    surfGain,
    cityGain,
    cityFilterHz,
    streetHumGain,
    rainGain,
    rainFilterHz,
    windGain,
    windFreq,
    windQ,
    quakeGain,
    birdsActive,
    cricketsActive,
    gullsActive,
    breezeLeavesActive,
    harborFoghornActive,
    harborFoghornGain,
    viaductRailActive,
    viaductRailGain,
    stadiumRoarActive,
    stadiumRoarGain,
    fireworksGain,
    cuesZoomOk,
  };
}

/**
 * Maps a build tool id to its tactile placement SFX material deterministically.
 * Rule order resolves overlaps (e.g. `parking` -> `road` before `park`, `solar_farm` -> `metal` before `farm`).
 */
export function toolBuildMaterial(toolId?: string | null): BuildSfxMaterial {
  if (!toolId) return 'default';
  const id = toolId.toLowerCase();
  if (/parking/.test(id)) return 'road';
  if (/park|forest|garden|nature|plaza|camp|beach|tree|grove/.test(id)) return 'park';
  if (/road|highway|bridge|roundabout|tunnel|canal|pedestrian|toll|ferry|quay|seawall|water_taxi/.test(id)) return 'road';
  if (/rail|metro|tram|hsr|power|wind|solar|nuclear|fusion|factory|refinery|steel|auto|oil|coal|seaport|airport|heliostat|incinerator|plasma|substation|battery|depot|station|coaster|gondola|funicular|cable/.test(id)) return 'metal';
  if (/wall|fort|castle|temple|wonder|monument|cathedral|museum|university|school|hospital|hall|theater|opera|stadium|library|arena|courthouse|police|fire|colossus|sanctum|pantheon|lighthouse|dam|aqueduct|pump|tower|sewage|cemetery/.test(id)) return 'stone';
  if (/res|house|home|farm|lodge|dock|marina|market|com|shop|wharf|mill|cabin|bar|hotel|resort|zoo|bakery/.test(id)) return 'wood';
  return 'default';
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
  private _sfxMuted = false;
  private _pageHidden = false;

  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private ambNoise: AudioBufferSourceNode | null = null;
  private surfGain: GainNode | null = null;
  private cityFilter: BiquadFilterNode | null = null;
  private cityGain: GainNode | null = null;
  private streetHumGain: GainNode | null = null;
  private rainHp: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private quakeGain: GainNode | null = null;

  private prevLightning = 0;
  private lastThunderAt = -Infinity;
  private birdMotif = 0;
  private cricketPhase = 0;
  private nextBirdAt = 0;
  private nextCricketAt = 0;
  private nextGullAt = 0;
  private nextLeafRustleAt = 0;
  private nextSirenAt = 0;
  private nextFireworkAt = 0;
  private nextHornAt = 0;
  private nextRailClatterAt = 0;
  private nextStadiumRoarAt = 0;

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

    const rainBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const rainData = rainBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      rainData[i] = (b0 + b1 + b2 + w * 0.18) * 0.95;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = rainBuf;
    rainSrc.loop = true;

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

    const streetHumFilter = ctx.createBiquadFilter();
    streetHumFilter.type = 'bandpass';
    streetHumFilter.frequency.value = 580;
    streetHumFilter.Q.value = 0.9;
    const streetHumGain = ctx.createGain();
    streetHumGain.gain.value = 0;

    const rainHp = ctx.createBiquadFilter();
    rainHp.type = 'highpass';
    rainHp.frequency.value = 1550;
    const rainBp = ctx.createBiquadFilter();
    rainBp.type = 'bandpass';
    rainBp.frequency.value = 2600;
    rainBp.Q.value = 0.65;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 380;
    windFilter.Q.value = 1.2;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;

    const quakeFilter = ctx.createBiquadFilter();
    quakeFilter.type = 'lowpass';
    quakeFilter.frequency.value = 95;
    const quakeOsc = ctx.createOscillator();
    quakeOsc.type = 'sine';
    quakeOsc.frequency.value = 44;
    const quakeOsc2 = ctx.createOscillator();
    quakeOsc2.type = 'triangle';
    quakeOsc2.frequency.value = 51;
    const quakeOscGain = ctx.createGain();
    quakeOscGain.gain.value = 0.28;
    const quakeOsc2Gain = ctx.createGain();
    quakeOsc2Gain.gain.value = 0.18;
    const quakeGain = ctx.createGain();
    quakeGain.gain.value = 0;

    const out = this.sfxGain ?? ctx.destination;

    src.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(out);

    src.connect(cityFilter);
    cityFilter.connect(cityGain);
    cityGain.connect(out);

    rainSrc.connect(streetHumFilter);
    streetHumFilter.connect(streetHumGain);
    streetHumGain.connect(out);

    rainSrc.connect(rainHp);
    rainHp.connect(rainBp);
    rainBp.connect(rainGain);
    rainGain.connect(out);

    rainSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(out);

    src.connect(quakeFilter);
    quakeFilter.connect(quakeGain);
    quakeOsc.connect(quakeOscGain);
    quakeOscGain.connect(quakeGain);
    quakeOsc2.connect(quakeOsc2Gain);
    quakeOsc2Gain.connect(quakeGain);
    quakeGain.connect(out);

    src.start();
    rainSrc.start();
    quakeOsc.start();
    quakeOsc2.start();
    this.ambNoise = src;
    this.surfGain = surfGain;
    this.cityFilter = cityFilter;
    this.cityGain = cityGain;
    this.streetHumGain = streetHumGain;
    this.rainHp = rainHp;
    this.rainGain = rainGain;
    this.windFilter = windFilter;
    this.windGain = windGain;
    this.quakeGain = quakeGain;
  }

  public updateAmbience(zoom: number, waterRatio: number, urbanRatio: number, world?: WorldAudioContext): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.ensureAmbienceNodes(this.ctx);
    if (!this.surfGain || !this.cityGain) return;
    const now = this.ctx.currentTime;
    if (this._muted || this._sfxMuted || this._pageHidden) {
      this.surfGain.gain.setTargetAtTime(0, now, 0.08);
      this.cityGain.gain.setTargetAtTime(0, now, 0.08);
      this.streetHumGain?.gain.setTargetAtTime(0, now, 0.08);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.08);
      this.quakeGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const targets = computeWorldAmbienceTargets(zoom, waterRatio, urbanRatio, world);
    this.surfGain.gain.setTargetAtTime(targets.surfGain, now, 0.2);
    this.cityGain.gain.setTargetAtTime(targets.cityGain, now, 0.2);
    this.cityFilter?.frequency.setTargetAtTime(targets.cityFilterHz, now, 0.2);
    this.streetHumGain?.gain.setTargetAtTime(targets.streetHumGain, now, 0.2);
    this.rainGain?.gain.setTargetAtTime(targets.rainGain, now, 0.22);
    if (this.rainHp && world) {
      this.rainHp.frequency.setTargetAtTime(targets.rainFilterHz, now, 0.25);
    }
    this.windGain?.gain.setTargetAtTime(targets.windGain, now, 0.25);
    if (this.windFilter) {
      const gust = Math.sin(now * 0.45) * 75;
      this.windFilter.frequency.setTargetAtTime(Math.max(160, targets.windFreq + gust), now, 0.25);
      this.windFilter.Q.setTargetAtTime(targets.windQ, now, 0.25);
    }
    this.quakeGain?.gain.setTargetAtTime(targets.quakeGain, now, 0.14);

    if (!world || world.paused) {
      if (world?.paused) this.prevLightning = 0;
      return;
    }

    // Lightning-synced rolling thunder with >= 2.8 s cooldown so double-pulses don't re-trigger
    if (world.lightning > 0.25 && this.prevLightning <= 0.25 && now - this.lastThunderAt >= 2.8) {
      this.lastThunderAt = now;
      const delay = 0.22 + Math.random() * 0.45;
      this.playRollingThunder(delay, world.lightning);
    }
    this.prevLightning = world.lightning;

    if (targets.birdsActive && now >= this.nextBirdAt) {
      this.nextBirdAt = now + 4.5 + Math.random() * 4.5;
      this.playDawnBirdChirp();
    }
    if (targets.cricketsActive && now >= this.nextCricketAt) {
      this.nextCricketAt = now + 5.5 + Math.random() * 5.5;
      this.playCricketChirp();
    }
    if (targets.gullsActive && now >= this.nextGullAt) {
      this.nextGullAt = now + 10 + Math.random() * 8;
      this.playSeagullCall();
    }
    if (targets.breezeLeavesActive && now >= this.nextLeafRustleAt) {
      this.nextLeafRustleAt = now + 6 + Math.random() * 5;
      this.playLeafRustle(clamp01(world.wind));
    }
    if (targets.harborFoghornActive && now >= this.nextHornAt) {
      const hornScale = Math.max(0.45, Math.min(1.25, targets.harborFoghornGain / 0.014));
      const weatherPace = world.rain > 0.2 || world.snow > 0.2 || world.season === 'Winter' ? 0.78 : 1;
      this.nextHornAt = now + (16 + Math.random() * 12) * weatherPace;
      this.playHarborHorn(hornScale);
    }
    if (targets.viaductRailActive && now >= this.nextRailClatterAt) {
      const railScale = Math.max(0.4, Math.min(1.2, targets.viaductRailGain / 0.015));
      this.nextRailClatterAt = now + 3.5 + Math.random() * 3.5;
      this.playViaductRailClatter(railScale);
    }
    if (targets.stadiumRoarActive && now >= this.nextStadiumRoarAt) {
      const roarScale = Math.max(0.45, Math.min(1.2, targets.stadiumRoarGain / 0.02));
      this.nextStadiumRoarAt = now + 6 + Math.random() * 5;
      this.playStadiumRoar(roarScale);
    }
    if (targets.fireworksGain > 0 && now >= this.nextFireworkAt) {
      const fwScale = Math.max(0.45, Math.min(1.25, targets.fireworksGain / 0.022));
      this.nextFireworkAt = now + 1.1 + Math.random() * 1.4;
      this.playFireworkBurst(fwScale);
    }
    if (targets.cuesZoomOk) {
      if (world.activeEmergency && urbanRatio > 0.12 && now >= this.nextSirenAt) {
        this.nextSirenAt = now + 14 + Math.random() * 8;
        this.playDistantSiren();
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (this._muted || this._pageHidden) return null;
    if (!this.ctx) {
      if (typeof window === 'undefined') return null;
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

  public playPlace(
    count = 1,
    material: BuildSfxMaterial = 'default'
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const baseFreq = Math.min(860, 360 + count * 14);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    let endTime = now + 0.095;

    if (material === 'park') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * 0.86, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.86 * 1.22, now + 0.1);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      endTime = now + 0.115;
    } else if (material === 'wood') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq * 0.78, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.78 * 1.25, now + 0.085);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    } else if (material === 'road') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq * 0.72, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72 * 0.88, now + 0.075);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      endTime = now + 0.085;
    } else if (material === 'stone' || material === 'metal') {
      const isMetal = material === 'metal';
      const bodyFreq = baseFreq * (isMetal ? 1.04 : 0.84);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bodyFreq, now);
      osc.frequency.exponentialRampToValueAtTime(bodyFreq * 1.2, now + 0.08);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

      const overtone = ctx.createOscillator();
      const oGain = ctx.createGain();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(baseFreq * (isMetal ? 2.6 : 1.9), now);
      overtone.frequency.exponentialRampToValueAtTime(baseFreq * (isMetal ? 2.4 : 1.65), now + 0.055);
      oGain.gain.setValueAtTime(isMetal ? 0.032 : 0.022, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      overtone.connect(oGain);
      oGain.connect(this.getSfxDest(ctx));
      overtone.onended = () => {
        disconnectSafe(overtone);
        disconnectSafe(oGain);
      };
      overtone.start(now);
      overtone.stop(now + 0.065);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.085);
      gain.gain.setValueAtTime(0.085, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    }

    osc.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.onended = () => {
      disconnectSafe(osc);
      disconnectSafe(gain);
    };
    osc.start(now);
    osc.stop(endTime);
  }

  public playBulldoze(heavy = false): void {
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
    filter.frequency.setValueAtTime(heavy ? 220 : 300, now);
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

    if (heavy) {
      const thump = ctx.createOscillator();
      const tGain = ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(95, now);
      thump.frequency.exponentialRampToValueAtTime(38, now + 0.17);
      tGain.gain.setValueAtTime(0.14, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      thump.connect(tGain);
      tGain.connect(this.getSfxDest(ctx));
      thump.onended = () => {
        disconnectSafe(thump);
        disconnectSafe(tGain);
      };
      thump.start(now);
      thump.stop(now + 0.19);
    }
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

  public playRollingThunder(delaySec = 0.25, intensity = 0.85): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const t0 = ctx.currentTime + Math.max(0, delaySec);
    const amp = Math.max(0.25, Math.min(1, intensity));

    // Close-strike crisp high-mid crack/snap layer
    if (intensity > 0.45) {
      const crackDur = 0.18;
      const crackLen = Math.floor(ctx.sampleRate * crackDur);
      const crackBuf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
      const crackData = crackBuf.getChannelData(0);
      for (let i = 0; i < crackLen; i++) {
        const u = i / crackLen;
        const snap = Math.pow(1 - u, 2.8) * (u < 0.08 ? u / 0.08 : 1);
        crackData[i] = (Math.random() * 2 - 1) * snap;
      }
      const cSrc = ctx.createBufferSource();
      cSrc.buffer = crackBuf;
      const cFilter = ctx.createBiquadFilter();
      cFilter.type = 'bandpass';
      cFilter.frequency.setValueAtTime(1020 + (amp - 0.45) * 240, t0);
      cFilter.Q.value = 1.6;
      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.14 * amp, t0);
      cGain.gain.exponentialRampToValueAtTime(0.001, t0 + crackDur);
      cSrc.connect(cFilter);
      cFilter.connect(cGain);
      cGain.connect(this.getSfxDest(ctx));
      cSrc.onended = () => {
        disconnectSafe(cSrc);
        disconnectSafe(cFilter);
        disconnectSafe(cGain);
      };
      cSrc.start(t0);
      cSrc.stop(t0 + crackDur + 0.02);
    }

    // Deep, long rolling thunder rumble with secondary echo swell
    const tRumble = t0 + (intensity > 0.45 ? 0.06 : 0);
    const dur = 2.45;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const attack = Math.sin(Math.min(1, u * 6.5) * Math.PI * 0.5);
      const decay = Math.pow(1 - u, 1.35);
      const echo = 1 + 0.45 * Math.exp(-Math.pow((u - 0.34) / 0.11, 2));
      const rumble = 0.65 + 0.35 * Math.sin(u * 32);
      last = (last + 0.055 * (Math.random() * 2 - 1)) / 1.055;
      data[i] = last * 3.8 * attack * decay * echo * rumble;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, tRumble);
    filter.frequency.exponentialRampToValueAtTime(65, tRumble + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18 * amp, tRumble);
    gain.gain.exponentialRampToValueAtTime(0.001, tRumble + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    src.onended = () => {
      disconnectSafe(src);
      disconnectSafe(filter);
      disconnectSafe(gain);
    };
    src.start(tRumble);
    src.stop(tRumble + dur + 0.02);
  }

  public playDawnBirdChirp(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const motif = this.birdMotif;
    this.birdMotif = (this.birdMotif + 1) % 3;
    const scheduleNote = (start: number, dur: number, f0: number, f1: number, peakGain = 0.011): void => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, start);
      osc.frequency.exponentialRampToValueAtTime(f1, start + dur * 0.85);
      gain.gain.setValueAtTime(0.0005, start);
      gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.018, dur * 0.3));
      gain.gain.exponentialRampToValueAtTime(0.0005, start + dur);
      osc.connect(gain);
      gain.connect(this.getSfxDest(ctx));
      osc.onended = () => {
        disconnectSafe(osc);
        disconnectSafe(gain);
      };
      osc.start(start);
      osc.stop(start + dur + 0.01);
    };
    if (motif === 0) {
      // Rising 2-note warble
      scheduleNote(now, 0.085, 2100, 2850, 0.011);
      scheduleNote(now + 0.11, 0.09, 2400, 3200, 0.011);
    } else if (motif === 1) {
      // Descending sweet whistle
      scheduleNote(now, 0.16, 3150, 2250, 0.01);
    } else {
      // Rapid 3-note trill
      scheduleNote(now, 0.07, 2650, 2950, 0.0095);
      scheduleNote(now + 0.08, 0.07, 2700, 3050, 0.01);
      scheduleNote(now + 0.16, 0.08, 2800, 3100, 0.0095);
    }
  }

  public playCricketChirp(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const carrier = 3200 + ((this.cricketPhase * 97) % 400);
    const pulses = 3 + (this.cricketPhase % 2);
    this.cricketPhase = (this.cricketPhase + 1) % 8;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 3400;
    filter.Q.value = 2.0;
    filter.connect(this.getSfxDest(ctx));
    for (let i = 0; i < pulses; i++) {
      const t = now + i * 0.038;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(carrier, t);
      gain.gain.setValueAtTime(0.0004, t);
      gain.gain.linearRampToValueAtTime(0.0055, t + 0.007);
      gain.gain.exponentialRampToValueAtTime(0.0003, t + 0.025);
      osc.connect(gain);
      gain.connect(filter);
      const isLast = i === pulses - 1;
      osc.onended = () => {
        disconnectSafe(osc);
        disconnectSafe(gain);
        if (isLast) disconnectSafe(filter);
      };
      osc.start(t);
      osc.stop(t + 0.027);

      // Very subtle 2nd harmonic
      const hOsc = ctx.createOscillator();
      const hGain = ctx.createGain();
      hOsc.type = 'sine';
      hOsc.frequency.setValueAtTime(carrier * 2, t);
      hGain.gain.setValueAtTime(0.0001, t);
      hGain.gain.linearRampToValueAtTime(0.0007, t + 0.006);
      hGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
      hOsc.connect(hGain);
      hGain.connect(filter);
      hOsc.onended = () => {
        disconnectSafe(hOsc);
        disconnectSafe(hGain);
      };
      hOsc.start(t);
      hOsc.stop(t + 0.024);
    }
  }

  public playDistantSiren(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    // 2-cycle distant Doppler wail
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.linearRampToValueAtTime(880, now + 0.45);
    osc.frequency.linearRampToValueAtTime(610, now + 0.9);
    osc.frequency.linearRampToValueAtTime(840, now + 1.35);
    osc.frequency.linearRampToValueAtTime(580, now + 1.8);
    filter.type = 'bandpass';
    filter.frequency.value = 780;
    filter.Q.value = 1.5;
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.linearRampToValueAtTime(0.011, now + 0.22);
    gain.gain.setValueAtTime(0.01, now + 1.35);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 1.82);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    osc.onended = () => {
      disconnectSafe(osc);
      disconnectSafe(filter);
      disconnectSafe(gain);
    };
    osc.start(now);
    osc.stop(now + 1.84);
  }

  public playFireworkBurst(intensity = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const amp = Math.max(0.25, Math.min(1.4, intensity));
    const now = ctx.currentTime;
    // Muffled launch thump
    const pop = ctx.createOscillator();
    const popGain = ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(140, now);
    pop.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    popGain.gain.setValueAtTime(0.024 * amp, now);
    popGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.15);
    pop.connect(popGain);
    popGain.connect(this.getSfxDest(ctx));
    pop.onended = () => {
      disconnectSafe(pop);
      disconnectSafe(popGain);
    };
    pop.start(now);
    pop.stop(now + 0.16);

    // Soft crackle burst + occasional secondary pop
    const bursts = amp >= 0.7 ? [0.04, 0.16] : [0.04];
    for (let bi = 0; bi < bursts.length; bi++) {
      const offset = bursts[bi];
      const dur = bi === 0 ? 0.24 : 0.16;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 2.1);
        data[i] = (Math.random() * 2 - 1) * env * (Math.random() < 0.25 ? 1.0 : 0.35);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = bi === 0 ? 2200 : 2750;
      bp.Q.value = bi === 0 ? 0.8 : 1.0;
      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime((bi === 0 ? 0.022 : 0.013) * amp, now + offset);
      cGain.gain.exponentialRampToValueAtTime(0.0005, now + offset + dur);
      src.connect(bp);
      bp.connect(cGain);
      cGain.connect(this.getSfxDest(ctx));
      src.onended = () => {
        disconnectSafe(src);
        disconnectSafe(bp);
        disconnectSafe(cGain);
      };
      src.start(now + offset);
      src.stop(now + offset + dur + 0.01);
    }
  }

  public playHarborHorn(intensity = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const amp = Math.max(0.25, Math.min(1.4, intensity));
    const now = ctx.currentTime;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.linearRampToValueAtTime(0.014 * amp, now + 0.2);
    gain.gain.setValueAtTime(0.013 * amp, now + 0.8);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 1.25);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    // Dual slightly detuned reeds + quiet octave resonance
    const reeds: Array<{ freq: number; type: OscillatorType; level: number }> = [
      { freq: 116, type: 'sawtooth', level: 0.45 },
      { freq: 117.4, type: 'triangle', level: 0.45 },
      { freq: 232, type: 'triangle', level: 0.18 },
    ];
    for (let i = 0; i < reeds.length; i++) {
      const r = reeds[i];
      const osc = ctx.createOscillator();
      const rGain = ctx.createGain();
      osc.type = r.type;
      osc.frequency.setValueAtTime(r.freq, now);
      rGain.gain.value = r.level;
      osc.connect(rGain);
      rGain.connect(filter);
      const isLast = i === reeds.length - 1;
      osc.onended = () => {
        disconnectSafe(osc);
        disconnectSafe(rGain);
        if (isLast) {
          disconnectSafe(filter);
          disconnectSafe(gain);
        }
      };
      osc.start(now);
      osc.stop(now + 1.28);
    }
  }

  /** Rhythmic 4-beat paired rail-joint clack ("da-dum ... da-dum") for elevated rail & HSR viaducts. */
  public playViaductRailClatter(intensity = 0.7): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const amp = Math.max(0.25, Math.min(1.4, intensity));
    const now = ctx.currentTime;
    const beats = [0, 0.14, 0.56, 0.7];
    const clackLen = Math.max(1, Math.floor(ctx.sampleRate * 0.055));
    const clackBuf = ctx.createBuffer(1, clackLen, ctx.sampleRate);
    const data = clackBuf.getChannelData(0);
    for (let i = 0; i < clackLen; i++) {
      const u = i / clackLen;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - u, 2.2);
    }
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1020;
    bp.Q.value = 1.6;
    bp.connect(this.getSfxDest(ctx));

    for (let i = 0; i < beats.length; i++) {
      const t = now + beats[i];
      const src = ctx.createBufferSource();
      src.buffer = clackBuf;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.011 * amp * (i % 2 === 0 ? 1 : 0.78), t);
      nGain.gain.exponentialRampToValueAtTime(0.0004, t + 0.05);
      src.connect(nGain);
      nGain.connect(bp);
      const isLast = i === beats.length - 1;
      src.onended = () => {
        disconnectSafe(src);
        disconnectSafe(nGain);
        if (isLast) disconnectSafe(bp);
      };
      src.start(t);
      src.stop(t + 0.058);

      // Steel viaduct girder resonance
      const girder = ctx.createOscillator();
      const gGain = ctx.createGain();
      girder.type = 'triangle';
      girder.frequency.setValueAtTime(i % 2 === 0 ? 225 : 188, t);
      girder.frequency.exponentialRampToValueAtTime(118, t + 0.09);
      gGain.gain.setValueAtTime(0.0085 * amp * (i % 2 === 0 ? 1 : 0.8), t);
      gGain.gain.exponentialRampToValueAtTime(0.0004, t + 0.095);
      girder.connect(gGain);
      gGain.connect(this.getSfxDest(ctx));
      girder.onended = () => {
        disconnectSafe(girder);
        disconnectSafe(gGain);
      };
      girder.start(t);
      girder.stop(t + 0.1);
    }
  }

  /** Swelling distant crowd-cheer formant burst during live stadium, concert, or festival events. */
  public playStadiumRoar(intensity = 0.75): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const amp = Math.max(0.25, Math.min(1.4, intensity));
    const now = ctx.currentTime;
    const dur = 2.2;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      data[i] = (b0 + b1 + b2 + w * 0.18) * 0.95;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(520, now);
    f1.frequency.linearRampToValueAtTime(880, now + 0.7);
    f1.frequency.linearRampToValueAtTime(620, now + dur);
    f1.Q.value = 1.4;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(1250, now);
    f2.frequency.linearRampToValueAtTime(1650, now + 0.75);
    f2.frequency.linearRampToValueAtTime(1320, now + dur);
    f2.Q.value = 1.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.018 * amp, now + 0.45);
    g.gain.setValueAtTime(0.016 * amp, now + 1.15);
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    src.connect(f1);
    src.connect(f2);
    f1.connect(g);
    f2.connect(g);
    g.connect(this.getSfxDest(ctx));
    src.onended = () => {
      disconnectSafe(src);
      disconnectSafe(f1);
      disconnectSafe(f2);
      disconnectSafe(g);
    };
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  public playSeagullCall(): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1700;
    filter.Q.value = 1.8;
    filter.connect(this.getSfxDest(ctx));

    const chirps = [
      { offset: 0, dur: 0.28, f0: 1950, f1: 1420, peak: 0.009 },
      { offset: 0.34, dur: 0.24, f0: 1860, f1: 1380, peak: 0.0072 },
    ];
    for (let i = 0; i < chirps.length; i++) {
      const c = chirps[i];
      const t = now + c.offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(c.f0, t);
      osc.frequency.exponentialRampToValueAtTime(c.f1, t + c.dur);
      gain.gain.setValueAtTime(0.0004, t);
      gain.gain.linearRampToValueAtTime(c.peak, t + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0004, t + c.dur);
      osc.connect(gain);
      gain.connect(filter);
      const isLast = i === chirps.length - 1;
      osc.onended = () => {
        disconnectSafe(osc);
        disconnectSafe(gain);
        if (isLast) disconnectSafe(filter);
      };
      osc.start(t);
      osc.stop(t + c.dur + 0.02);
    }
  }

  public playLeafRustle(intensity = 0.5): void {
    const ctx = this.ensureContext();
    if (!ctx || this._sfxMuted) return;
    const now = ctx.currentTime;
    const dur = 0.45;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const env = Math.sin(u * Math.PI);
      const white = Math.random() * 2 - 1;
      last = 0.45 * last + 0.55 * white;
      data[i] = last * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 1.1;
    const peak = 0.008 * clamp01(0.4 + clamp01(intensity) * 0.6);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0004, now);
    gain.gain.linearRampToValueAtTime(peak, now + dur * 0.4);
    gain.gain.exponentialRampToValueAtTime(0.0004, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.getSfxDest(ctx));
    src.onended = () => {
      disconnectSafe(src);
      disconnectSafe(filter);
      disconnectSafe(gain);
    };
    src.start(now);
    src.stop(now + dur + 0.02);
  }
}
