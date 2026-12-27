import { describe, expect, it, vi } from 'vitest';
import { SoundEngine, computeWorldAmbienceTargets, type WorldAudioContext } from '../audio.ts';
import { sampleSpatialAmbienceContext } from '../app/ambienceController.ts';
import type { Tile } from '../types.ts';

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

function makeMockAudioContext(nowStart = 10) {
  let currentTime = nowStart;
  const oscs: Array<{ type: OscillatorType; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: (() => void) | null }> = [];
  const sources: Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: (() => void) | null }> = [];
  const filters: Array<{ type: BiquadFilterType; frequency: { value: number; setTargetAtTime: ReturnType<typeof vi.fn>; setValueAtTime: ReturnType<typeof vi.fn>; linearRampToValueAtTime: ReturnType<typeof vi.fn> }; Q: { value: number; setTargetAtTime: ReturnType<typeof vi.fn> } }> = [];
  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const ctx = {
    state: 'running' as AudioContextState,
    sampleRate: 44100,
    get currentTime() { return currentTime; },
    set currentTime(v: number) { currentTime = v; },
    destination: {},
    createGain: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn(), gain: makeParam(1) })),
    createBiquadFilter: vi.fn(() => {
      const f = { connect: vi.fn(), disconnect: vi.fn(), type: 'lowpass' as BiquadFilterType, frequency: makeParam(350), Q: makeParam(1) };
      filters.push(f);
      return f;
    }),
    createOscillator: vi.fn(() => {
      const o = { connect: vi.fn(), disconnect: vi.fn(), type: 'sine' as OscillatorType, frequency: makeParam(440), start: vi.fn(), stop: vi.fn(), onended: null };
      oscs.push(o);
      return o;
    }),
    createBuffer: vi.fn((_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) })),
    createBufferSource: vi.fn(() => {
      const s = { connect: vi.fn(), disconnect: vi.fn(), buffer: null, loop: false, start: vi.fn(), stop: vi.fn(), onended: null };
      sources.push(s);
      return s;
    }),
    resume: vi.fn(() => Promise.resolve()),
    suspend: vi.fn(() => Promise.resolve()),
    oscs,
    sources,
    filters,
  };
  return ctx;
}

describe('Wave 10 spatial ambience (no music)', () => {
  it('shifts rain and wind character distinctly across all four seasons', () => {
    const spring = computeWorldAmbienceTargets(1.5, 0.1, 0.3, baseWorld({ season: 'Spring', rain: 0.5, wind: 0.5 }));
    const summer = computeWorldAmbienceTargets(1.5, 0.1, 0.3, baseWorld({ season: 'Summer', rain: 0.5, wind: 0.5 }));
    const autumn = computeWorldAmbienceTargets(1.5, 0.1, 0.3, baseWorld({ season: 'Autumn', rain: 0.5, wind: 0.5 }));
    const winter = computeWorldAmbienceTargets(1.5, 0.1, 0.3, baseWorld({ season: 'Winter', rain: 0.5, wind: 0.5 }));

    expect(summer.rainGain).toBeGreaterThan(spring.rainGain);
    expect(spring.rainGain).toBeGreaterThan(winter.rainGain);
    expect(winter.rainFilterHz).toBeGreaterThan(summer.rainFilterHz);
    expect(winter.windFreq).toBeGreaterThan(autumn.windFreq);
    expect(autumn.windFreq).toBeGreaterThan(spring.windFreq);
    expect(spring.windFreq).toBeGreaterThan(summer.windFreq);
    expect(winter.windGain).toBeGreaterThan(autumn.windGain);
    expect(winter.windQ).toBeGreaterThan(summer.windQ);
  });

  it('activates harbor foghorns, gulls, viaduct rail clatter, stadium roars, and fireworks by context & zoom', () => {
    const port = computeWorldAmbienceTargets(1.1, 0.08, 0.2, baseWorld({ portProximity: 0.5, hasHarbor: true }));
    const portFog = computeWorldAmbienceTargets(1.1, 0.08, 0.2, baseWorld({ portProximity: 0.5, hasHarbor: true, rain: 0.4 }));
    expect(port.gullsActive).toBe(true);
    expect(port.harborFoghornActive).toBe(true);
    expect(portFog.harborFoghornGain).toBeGreaterThan(port.harborFoghornGain);
    expect(computeWorldAmbienceTargets(0.5, 0.3, 0.2, baseWorld({ portProximity: 0.5, hasHarbor: true })).harborFoghornActive).toBe(false);

    const rail = computeWorldAmbienceTargets(1.3, 0, 0.5, baseWorld({ viaductRailRatio: 0.4 }));
    const railStreet = computeWorldAmbienceTargets(1.3, 0, 0.5, baseWorld({ viaductRailRatio: 0.4, isStreetZoom: true }));
    expect(rail.viaductRailActive).toBe(true);
    expect(railStreet.viaductRailGain).toBeGreaterThan(rail.viaductRailGain);
    expect(computeWorldAmbienceTargets(0.6, 0, 0.5, baseWorld({ viaductRailRatio: 0.4 })).viaductRailActive).toBe(false);

    const stadium = computeWorldAmbienceTargets(1.0, 0, 0.5, baseWorld({ stadiumEventActive: true }));
    expect(stadium.stadiumRoarActive).toBe(true);
    expect(stadium.stadiumRoarGain).toBeGreaterThan(0);
    expect(computeWorldAmbienceTargets(0.4, 0, 0.5, baseWorld({ stadiumEventActive: true })).stadiumRoarActive).toBe(false);

    const fw = computeWorldAmbienceTargets(1.0, 0.2, 0.4, baseWorld({ activeFireworks: true, fireworkIntensity: 0.8 }));
    expect(fw.fireworksGain).toBeGreaterThan(0);

    const paused = computeWorldAmbienceTargets(
      2.0,
      0.3,
      0.5,
      baseWorld({ paused: true, portProximity: 0.7, hasHarbor: true, viaductRailRatio: 0.6, stadiumEventActive: true, activeFireworks: true })
    );
    expect(paused.harborFoghornActive).toBe(false);
    expect(paused.viaductRailActive).toBe(false);
    expect(paused.stadiumRoarActive).toBe(false);
    expect(paused.fireworksGain).toBe(0);
  });

  it('triggers viaduct clatter, stadium roar, harbor horn, and fireworks SFX safely with cooldowns', () => {
    const mockCtx = makeMockAudioContext(30);
    const engine = new SoundEngine();
    (engine as unknown as { ctx: unknown }).ctx = mockCtx;

    engine.updateAmbience(
      1.6,
      0.25,
      0.5,
      baseWorld({
        hasHarbor: true,
        portProximity: 0.6,
        viaductRailRatio: 0.5,
        stadiumEventActive: true,
        activeFireworks: true,
        fireworkIntensity: 0.9,
      })
    );
    const oscsAfterFirst = mockCtx.oscs.length;
    const srcsAfterFirst = mockCtx.sources.length;
    expect(oscsAfterFirst).toBeGreaterThanOrEqual(8);
    expect(srcsAfterFirst).toBeGreaterThanOrEqual(6);

    // Within cooldown window: no duplicate bursts
    mockCtx.currentTime = 30.5;
    engine.updateAmbience(
      1.6,
      0.25,
      0.5,
      baseWorld({
        hasHarbor: true,
        portProximity: 0.6,
        viaductRailRatio: 0.5,
        stadiumEventActive: true,
        activeFireworks: true,
        fireworkIntensity: 0.9,
      })
    );
    expect(mockCtx.oscs.length).toBe(oscsAfterFirst);
    expect(mockCtx.sources.length).toBe(srcsAfterFirst);

    // Confirm no music API was introduced
    const asRec = engine as unknown as Record<string, unknown>;
    expect(asRec.playMusic).toBeUndefined();
    expect(asRec.setMusicVolume).toBeUndefined();
  });

  it('samples ports, viaduct rail, live stadium events, and firework proximity from world state', () => {
    const tiles: Tile[][] = Array.from({ length: 32 }, (_, y) =>
      Array.from({ length: 32 }, (_, x) => ({
        x,
        y,
        elevation: x < 10 ? 0 : 1,
        terrain: x < 10 ? 'water' : 'grass',
        structure: x === 12 && y === 12 ? 'cargo_seaport' : x === 14 && y === 12 ? 'rail_track' : 'none',
        elevatedDeck: x === 14 && y === 12 ? { kind: 'el_rail' } : undefined,
      }) as Tile)
    );
    const sampled = sampleSpatialAmbienceContext(
      {
        tiles,
        effects: [{ type: 'fireworks', x: 13, y: 13, timer: 5, maxTimer: 5 } as never],
        events: [{ kind: 'football_game', phase: 'live', x: 15, y: 15 } as never],
        incidents: [],
        units: [{ role: 'train', hp: 100, x: 14, y: 12 } as never],
        activeDisaster: null,
        season: 'Autumn',
      },
      14,
      12,
      { lightning: 0, dayTime: 0.7, paused: false, isStreetZoom: true }
    );
    expect(sampled.world.hasHarbor).toBe(true);
    expect(sampled.world.portProximity).toBeGreaterThan(0);
    expect(sampled.world.viaductRailRatio).toBeGreaterThan(0.15);
    expect(sampled.world.stadiumEventActive).toBe(true);
    expect(sampled.world.activeFireworks).toBe(true);
    expect(sampled.world.fireworkIntensity).toBeGreaterThan(0.5);
  });
});
