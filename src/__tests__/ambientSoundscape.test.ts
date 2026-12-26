import { describe, expect, it, vi } from 'vitest';
import { SoundEngine, computeWorldAmbienceTargets, toolBuildMaterial, type WorldAudioContext } from '../audio.ts';

function baseWorld(overrides: Partial<WorldAudioContext> = {}): WorldAudioContext {
  return {
    rain: 0,
    snow: 0,
    wind: 0.1,
    lightning: 0,
    dayTime: 0.5,
    nightFactor: 0,
    season: 'Summer',
    earthquake: 0,
    activeFireworks: false,
    activeEmergency: false,
    hasHarbor: false,
    ...overrides,
  };
}

interface MockParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
}

interface MockNode {
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockOsc extends MockNode {
  type: OscillatorType;
  frequency: MockParam;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

interface MockBufferSource extends MockNode {
  buffer: unknown;
  loop: boolean;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

interface MockFilter extends MockNode {
  type: BiquadFilterType;
  frequency: MockParam;
  Q: MockParam;
}

interface MockGain extends MockNode {
  gain: MockParam;
}

function makeMockAudioContext(nowStart = 10) {
  let currentTime = nowStart;
  const oscs: MockOsc[] = [];
  const sources: MockBufferSource[] = [];
  const filters: MockFilter[] = [];
  const gains: MockGain[] = [];

  const makeParam = (initial = 0): MockParam => ({
    value: initial,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const makeNode = (): MockNode => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  });

  const ctx = {
    state: 'running' as AudioContextState,
    sampleRate: 44100,
    get currentTime() {
      return currentTime;
    },
    set currentTime(v: number) {
      currentTime = v;
    },
    destination: {},
    createGain: vi.fn(() => {
      const node: MockGain = { ...makeNode(), gain: makeParam(1) };
      gains.push(node);
      return node;
    }),
    createBiquadFilter: vi.fn(() => {
      const node: MockFilter = {
        ...makeNode(),
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
      };
      filters.push(node);
      return node;
    }),
    createOscillator: vi.fn(() => {
      const node: MockOsc = {
        ...makeNode(),
        type: 'sine',
        frequency: makeParam(440),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      oscs.push(node);
      return node;
    }),
    createBuffer: vi.fn((_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() => {
      const node: MockBufferSource = {
        ...makeNode(),
        buffer: null,
        loop: false,
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      sources.push(node);
      return node;
    }),
    resume: vi.fn(() => Promise.resolve()),
    suspend: vi.fn(() => Promise.resolve()),
    oscs,
    sources,
    filters,
    gains,
  };
  return ctx;
}

describe('Zoom-Reactive Ambient Soundscape & Procedural SFX', () => {
  it('scales cityFilterHz and streetHumGain monotonically from overview to street zoom', () => {
    const zooms = [0.5, 1.0, 1.5, 2.2, 3.2, 4.5];
    const results = zooms.map((z) => computeWorldAmbienceTargets(z, 0.1, 0.6, baseWorld()));

    for (let i = 1; i < results.length; i++) {
      expect(results[i].cityFilterHz).toBeGreaterThanOrEqual(results[i - 1].cityFilterHz);
      expect(results[i].streetHumGain).toBeGreaterThanOrEqual(results[i - 1].streetHumGain);
    }

    expect(results[0].cityFilterHz).toBeLessThan(210);
    expect(results[0].streetHumGain).toBe(0);
    expect(results[results.length - 1].cityFilterHz).toBe(450);
    expect(results[results.length - 1].streetHumGain).toBeGreaterThan(0.005);

    const noWorld = computeWorldAmbienceTargets(3.5, 0.2, 0.6);
    expect(noWorld.streetHumGain).toBe(0);
    expect(noWorld.gullsActive).toBe(false);
    expect(noWorld.breezeLeavesActive).toBe(false);
    expect(noWorld.cityFilterHz).toBe(320);
  });

  it('boosts streetHumGain on isStreetZoom and rushHourIntensity while clamping cleanly', () => {
    const midCalm = computeWorldAmbienceTargets(1.0, 0, 0.6, baseWorld({ isStreetZoom: false, rushHourIntensity: 0 }));
    const midStreet = computeWorldAmbienceTargets(1.0, 0, 0.6, baseWorld({ isStreetZoom: true, rushHourIntensity: 0 }));
    expect(midCalm.streetHumGain).toBe(0);
    expect(midStreet.streetHumGain).toBeGreaterThan(0);
    expect(midStreet.cityFilterHz).toBeGreaterThan(midCalm.cityFilterHz);

    const normal = computeWorldAmbienceTargets(4.0, 0, 0.6, baseWorld({ rushHourIntensity: 0 }));
    const rush = computeWorldAmbienceTargets(4.0, 0, 0.6, baseWorld({ rushHourIntensity: 1 }));
    expect(rush.streetHumGain).toBeGreaterThan(normal.streetHumGain);

    const maxCapped = computeWorldAmbienceTargets(5.0, 0, 1.5, baseWorld({ rushHourIntensity: 2, isStreetZoom: true }));
    expect(maxCapped.streetHumGain).toBeLessThanOrEqual(0.016);
  });

  it('gates gullsActive on daylight, water, clear weather, zoom, and unpaused state', () => {
    expect(computeWorldAmbienceTargets(1.1, 0.2, 0.2, baseWorld()).gullsActive).toBe(true);
    expect(computeWorldAmbienceTargets(1.1, 0.13, 0.2, baseWorld()).gullsActive).toBe(false);
    expect(computeWorldAmbienceTargets(0.84, 0.2, 0.2, baseWorld()).gullsActive).toBe(false);
    expect(computeWorldAmbienceTargets(1.1, 0.2, 0.2, baseWorld({ nightFactor: 0.45 })).gullsActive).toBe(false);
    expect(computeWorldAmbienceTargets(1.1, 0.2, 0.2, baseWorld({ rain: 0.35 })).gullsActive).toBe(false);
    expect(computeWorldAmbienceTargets(1.1, 0.2, 0.2, baseWorld({ snow: 0.3 })).gullsActive).toBe(false);
    expect(computeWorldAmbienceTargets(1.1, 0.2, 0.2, baseWorld({ paused: true })).gullsActive).toBe(false);
  });

  it('gates breezeLeavesActive on parks/forests, wind, dry weather, zoom, and unpaused state', () => {
    const breezyPark = baseWorld({ nearParkRatio: 0.25, wind: 0.3, rain: 0.1 });
    expect(computeWorldAmbienceTargets(1.0, 0, 0.1, breezyPark).breezeLeavesActive).toBe(true);
    expect(computeWorldAmbienceTargets(0.89, 0, 0.1, breezyPark).breezeLeavesActive).toBe(false);
    expect(computeWorldAmbienceTargets(1.0, 0, 0.1, baseWorld({ nearParkRatio: 0.17, wind: 0.3 })).breezeLeavesActive).toBe(false);
    expect(computeWorldAmbienceTargets(1.0, 0, 0.1, baseWorld({ nearParkRatio: 0.25, wind: 0.14 })).breezeLeavesActive).toBe(false);
    expect(computeWorldAmbienceTargets(1.0, 0, 0.1, baseWorld({ nearParkRatio: 0.25, wind: 0.3, rain: 0.35 })).breezeLeavesActive).toBe(false);
    expect(computeWorldAmbienceTargets(1.0, 0, 0.1, baseWorld({ nearParkRatio: 0.25, wind: 0.3, paused: true })).breezeLeavesActive).toBe(false);
  });

  it('zeroes streetHumGain and disables gulls and breezeLeaves when paused', () => {
    const paused = computeWorldAmbienceTargets(
      4.2,
      0.4,
      0.8,
      baseWorld({
        paused: true,
        nearParkRatio: 0.5,
        wind: 0.6,
        rushHourIntensity: 1,
        isStreetZoom: true,
      })
    );
    expect(paused.streetHumGain).toBe(0);
    expect(paused.gullsActive).toBe(false);
    expect(paused.breezeLeavesActive).toBe(false);
  });

  it('updates zoom-reactive ambience nodes and runs new procedural SFX safely with cleanup', () => {
    const mockCtx = makeMockAudioContext(20);
    const engine = new SoundEngine();
    (engine as unknown as { ctx: unknown }).ctx = mockCtx;

    engine.updateAmbience(
      4.0,
      0.25,
      0.6,
      baseWorld({
        nearParkRatio: 0.35,
        wind: 0.4,
        rushHourIntensity: 0.8,
      })
    );

    const cityFilterNode = mockCtx.filters.find((f) => f.type === 'lowpass' && f.frequency.value === 210);
    expect(cityFilterNode).toBeDefined();
    expect(cityFilterNode!.frequency.setTargetAtTime).toHaveBeenCalledWith(450, 20, 0.2);

    const streetHumFilterNode = mockCtx.filters.find((f) => f.type === 'bandpass' && f.frequency.value === 580);
    expect(streetHumFilterNode).toBeDefined();
    // Initial update triggered both seagull (2 oscs) and leaf rustle (1 buffer source)
    const oscsAfterAmb = mockCtx.oscs.length;
    const sourcesAfterAmb = mockCtx.sources.length;
    expect(oscsAfterAmb).toBeGreaterThanOrEqual(4); // 2 quake oscs + 2 gull chirps
    expect(sourcesAfterAmb).toBeGreaterThanOrEqual(3); // ambNoise + rainSrc + leafRustle

    // Immediately re-updating should honor cooldowns
    mockCtx.currentTime = 21;
    engine.updateAmbience(
      4.0,
      0.25,
      0.6,
      baseWorld({
        nearParkRatio: 0.35,
        wind: 0.4,
        rushHourIntensity: 0.8,
      })
    );
    expect(mockCtx.oscs.length).toBe(oscsAfterAmb);
    expect(mockCtx.sources.length).toBe(sourcesAfterAmb);

    // Direct SFX calls including material variations and heavy bulldoze
    const oscsBeforeSfx = mockCtx.oscs.length;
    const sourcesBeforeSfx = mockCtx.sources.length;
    expect(() => {
      engine.playSeagullCall();
      engine.playLeafRustle(0.8);
      engine.playPlace(1, 'park');
      engine.playPlace(2, 'stone');
      engine.playPlace(1, 'metal');
      engine.playPlace(1, 'wood');
      engine.playPlace(1, 'road');
      engine.playBulldoze(true);
    }).not.toThrow();

    expect(mockCtx.oscs.length).toBeGreaterThan(oscsBeforeSfx);
    expect(mockCtx.sources.length).toBeGreaterThan(sourcesBeforeSfx);

    const heavyFilter = mockCtx.filters.find((f) => f.type === 'lowpass' && f.frequency.setValueAtTime.mock.calls.some((c: unknown[]) => c[0] === 220));
    expect(heavyFilter).toBeDefined();

    // Trigger onended callbacks on one-shot sources/oscs to verify safe disconnects
    for (const o of mockCtx.oscs) o.onended?.();
    for (const s of mockCtx.sources) s.onended?.();

    const sfxOsc = mockCtx.oscs[mockCtx.oscs.length - 1];
    expect(sfxOsc.disconnect).toHaveBeenCalled();

    // Muted and sfxMuted paths zero ambience safely and no-op procedural SFX
    engine.setSfxMuted(true);
    const oscsBeforeMuted = mockCtx.oscs.length;
    engine.updateAmbience(4.0, 0.25, 0.6, baseWorld({ nearParkRatio: 0.35, wind: 0.4 }));
    engine.playSeagullCall();
    engine.playLeafRustle(0.5);
    engine.playPlace(1, 'metal');
    engine.playBulldoze(true);
    expect(mockCtx.oscs.length).toBe(oscsBeforeMuted);
  });

  it('no-ops safely when headless without AudioContext', () => {
    const engine = new SoundEngine();
    expect(() => {
      engine.playSeagullCall();
      engine.playLeafRustle();
      engine.playPlace(1, 'park');
      engine.playPlace(2, 'stone');
      engine.playPlace(1, 'metal');
      engine.playPlace(1, 'wood');
      engine.playPlace(1, 'road');
      engine.playBulldoze(true);
    }).not.toThrow();
  });

  it('exposes zero background music APIs on SoundEngine', () => {
    const engine = new SoundEngine();
    const record = engine as unknown as Record<string, unknown>;
    for (const forbidden of ['music', 'bgm', 'playMusic', 'setMusicVolume']) {
      expect(forbidden in record).toBe(false);
      expect(record[forbidden]).toBeUndefined();
    }
    const keys = [
      ...Object.getOwnPropertyNames(engine),
      ...Object.getOwnPropertyNames(Object.getPrototypeOf(engine)),
    ];
    for (const k of keys) {
      expect(k).not.toMatch(/music|bgm|soundtrack|melody/i);
    }
  });

  it('maps tool ids to tactile build SFX materials with conflict-free priority ordering', () => {
    expect(toolBuildMaterial('civ_park')).toBe('park');
    expect(toolBuildMaterial('civ_theme_park_gate')).toBe('park');
    expect(toolBuildMaterial('civ_forest')).toBe('park');
    expect(toolBuildMaterial('civ_botanical_garden')).toBe('park');
    expect(toolBuildMaterial('civ_plaza')).toBe('park');
    expect(toolBuildMaterial('civ_nature_boardwalk')).toBe('park');

    expect(toolBuildMaterial('civ_road')).toBe('road');
    expect(toolBuildMaterial('civ_highway')).toBe('road');
    expect(toolBuildMaterial('civ_bridge')).toBe('road');
    expect(toolBuildMaterial('civ_canal')).toBe('road');
    expect(toolBuildMaterial('civ_ferry_terminal')).toBe('road');
    expect(toolBuildMaterial('civ_water_taxi_pier')).toBe('road');
    expect(toolBuildMaterial('civ_roundabout')).toBe('road');

    expect(toolBuildMaterial('civ_rail')).toBe('metal');
    expect(toolBuildMaterial('civ_metro')).toBe('metal');
    expect(toolBuildMaterial('civ_hsr')).toBe('metal');
    expect(toolBuildMaterial('civ_power_plant')).toBe('metal');
    expect(toolBuildMaterial('civ_factory')).toBe('metal');
    expect(toolBuildMaterial('civ_airport')).toBe('metal');
    expect(toolBuildMaterial('civ_seaport')).toBe('metal');
    expect(toolBuildMaterial('civ_roller_coaster')).toBe('metal');

    expect(toolBuildMaterial('civ_temple')).toBe('stone');
    expect(toolBuildMaterial('civ_wonder')).toBe('stone');
    expect(toolBuildMaterial('civ_museum')).toBe('stone');
    expect(toolBuildMaterial('civ_hospital')).toBe('stone');
    expect(toolBuildMaterial('civ_school')).toBe('stone');
    expect(toolBuildMaterial('civ_stadium')).toBe('stone');
    expect(toolBuildMaterial('civ_castle')).toBe('stone');
    expect(toolBuildMaterial('civ_dam')).toBe('stone');
    expect(toolBuildMaterial('civ_aqueduct')).toBe('stone');
    expect(toolBuildMaterial('civ_cemetery')).toBe('stone');

    expect(toolBuildMaterial('civ_res')).toBe('wood');
    expect(toolBuildMaterial('civ_com')).toBe('wood');
    expect(toolBuildMaterial('civ_farm')).toBe('wood');
    expect(toolBuildMaterial('civ_dock')).toBe('wood');
    expect(toolBuildMaterial('civ_marina')).toBe('wood');
    expect(toolBuildMaterial('civ_market')).toBe('wood');
    expect(toolBuildMaterial('civ_hotel')).toBe('wood');
    expect(toolBuildMaterial('civ_zoo')).toBe('wood');

    // Priority ordering & casing edge cases
    expect(toolBuildMaterial('civ_solar_farm')).toBe('metal');
    expect(toolBuildMaterial('civ_wind_farm')).toBe('metal');
    expect(toolBuildMaterial('civ_parking')).toBe('road');
    expect(toolBuildMaterial('civ_parking_garage')).toBe('road');
    expect(toolBuildMaterial('CIV_SOLAR_FARM')).toBe('metal');
    expect(toolBuildMaterial('Civ_Park')).toBe('park');
    expect(toolBuildMaterial('CIV_ROAD')).toBe('road');

    // Default and empty / nullish fallbacks
    expect(toolBuildMaterial('inspect')).toBe('default');
    expect(toolBuildMaterial('pan')).toBe('default');
    expect(toolBuildMaterial('smite_clear')).toBe('default');
    expect(toolBuildMaterial('')).toBe('default');
    expect(toolBuildMaterial(null)).toBe('default');
    expect(toolBuildMaterial(undefined)).toBe('default');
    expect(toolBuildMaterial()).toBe('default');
  });
});
