import type { AudioSeason, SoundEngine, WorldAudioContext } from '../audio.ts';
import type { WorldState } from '../sim/engine.ts';
import { screenToTileElevated } from '../render/isoMath.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import type { CameraState, StructureType } from '../types.ts';

const HARBOR_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'dock',
  'cargo_seaport',
  'ferry_terminal',
  'cruise_terminal',
  'poseidon_harbor',
  'fishing_wharf',
  'marina_berth',
  'quay',
]);

const PARK_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'park',
  'nature_boardwalk',
  'commemorative_plaza',
]);

const STADIUM_EVENT_KINDS: ReadonlySet<string> = new Set([
  'football_game',
  'soccer_match',
  'concert',
  'parade',
  'pride_parade',
  'exhibition',
  'harbor_fireworks',
  'regatta',
  'festival',
  'sports_match',
  'sports_championship',
  'expo',
]);

export interface WeatherAudioSnapshot {
  rain: number;
  snow: number;
  wind: number;
  nightFactor: number;
  lightning: number;
  quakeShake?: number;
}

export interface AmbienceSampleResult {
  waterRatio: number;
  urbanRatio: number;
  world: WorldAudioContext;
}

/**
 * Pure spatial sampler around (centerX, centerY) so ambience context computation
 * can be unit-tested deterministically without WebAudio or a canvas.
 */
export function sampleSpatialAmbienceContext(
  state: Pick<WorldState, 'tiles' | 'effects' | 'events' | 'incidents' | 'units' | 'activeDisaster' | 'season'>,
  centerX: number,
  centerY: number,
  opts: {
    wx?: WeatherAudioSnapshot | null;
    lightning: number;
    dayTime: number;
    season?: AudioSeason;
    paused: boolean;
    isStreetZoom?: boolean;
    cueDist?: number;
  }
): AmbienceSampleResult {
  let waterSamples = 0;
  let urbanSamples = 0;
  let parkSamples = 0;
  let portSamples = 0;
  let viaductRailSamples = 0;
  let totalSamples = 0;
  let hasHarbor = false;

  for (let dy = -8; dy <= 8; dy += 2) {
    const row = state.tiles[centerY + dy];
    if (!row) continue;
    for (let dx = -8; dx <= 8; dx += 2) {
      const stTile = row[centerX + dx];
      if (!stTile) continue;
      totalSamples++;
      const st = stTile.structure;
      if (stTile.elevation === 0) {
        waterSamples++;
      } else if (st !== 'none') {
        urbanSamples++;
      }
      if (PARK_STRUCTURES.has(st) || stTile.terrain === 'forest') {
        parkSamples++;
      }
      if (HARBOR_STRUCTURES.has(st)) {
        portSamples++;
        if (st !== 'fishing_wharf' && st !== 'marina_berth' && st !== 'quay') {
          hasHarbor = true;
        }
      }
      const deckKind = stTile.elevatedDeck?.kind;
      if (deckKind === 'el_rail' || deckKind === 'hsr') {
        viaductRailSamples++;
      } else if (st === 'rail_track' || st === 'rail_bridge' || st === 'rail_transfer_yard') {
        viaductRailSamples += 0.35;
      }
    }
  }

  const denom = Math.max(1, totalSamples);
  const cueDist = opts.cueDist ?? 28;
  let nearbyTrains = 0;
  let activeEmergency = (state.incidents ?? []).some(
    (inc) => inc.phase !== 'resolved' && Math.hypot(inc.x - centerX, inc.y - centerY) <= cueDist
  );
  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.hp <= 0) continue;
    const dist = Math.hypot(u.x - centerX, u.y - centerY);
    if (dist > cueDist) continue;
    if (u.role === 'train' || u.role === 'freight_train') {
      nearbyTrains++;
    } else if (
      !activeEmergency &&
      (u.role === 'fire_engine' || u.role === 'police_car' || u.role === 'medic_cart') &&
      u.orderTargetId !== undefined
    ) {
      activeEmergency = true;
    }
  }

  let closestFwDist = Infinity;
  for (let i = 0; i < state.effects.length; i++) {
    const e = state.effects[i];
    if (e.type !== 'fireworks') continue;
    const d = Math.hypot(e.x - centerX, e.y - centerY);
    if (d <= cueDist && d < closestFwDist) closestFwDist = d;
  }

  let stadiumEventActive = false;
  for (const ev of state.events ?? []) {
    if (ev.phase !== 'live') continue;
    const d = Math.hypot(ev.x - centerX, ev.y - centerY);
    if (d > cueDist) continue;
    if (ev.kind === 'harbor_fireworks' || ev.kind === 'drone_show') {
      if (ev.kind === 'harbor_fireworks' && d < closestFwDist) closestFwDist = d;
    }
    if (STADIUM_EVENT_KINDS.has(ev.kind)) {
      stadiumEventActive = true;
    }
  }

  const activeFireworks = closestFwDist <= cueDist;
  const fireworkIntensity = activeFireworks
    ? Math.max(0.25, Math.min(1, 1 - closestFwDist / (cueDist * 1.15)))
    : 0;

  const portProximity = Math.min(1, portSamples / 6);
  const viaductRailRatio = Math.min(1, viaductRailSamples / 10 + Math.min(0.4, nearbyTrains * 0.14));

  const dis = state.activeDisaster;
  const earthquake =
    opts.wx?.quakeShake ??
    (dis?.kind === 'earthquake' ? (dis.stage === 'impact' ? 1.0 : dis.stage === 'recovery' ? 0.25 : 0.35) : 0);

  const audioDayTime = ((opts.dayTime % 1) + 1) % 1;
  const rushHourIntensity =
    (audioDayTime >= 0.18 && audioDayTime <= 0.3) || (audioDayTime >= 0.66 && audioDayTime <= 0.8)
      ? 1.0
      : audioDayTime > 0.3 && audioDayTime < 0.66
        ? 0.35
        : 0.05;

  return {
    waterRatio: waterSamples / denom,
    urbanRatio: urbanSamples / denom,
    world: {
      rain: opts.wx?.rain ?? 0,
      snow: opts.wx?.snow ?? 0,
      wind: opts.wx?.wind ?? 0.24,
      lightning: opts.lightning,
      dayTime: audioDayTime,
      nightFactor: opts.wx?.nightFactor ?? 0,
      season: opts.season ?? state.season,
      earthquake,
      activeFireworks,
      activeEmergency,
      hasHarbor,
      paused: opts.paused,
      rushHourIntensity,
      nearParkRatio: parkSamples / denom,
      isStreetZoom: opts.isStreetZoom,
      portProximity,
      viaductRailRatio,
      stadiumEventActive,
      fireworkIntensity,
    },
  };
}

export interface AmbienceController {
  noteWeatherFrame(wx: WeatherAudioSnapshot | null | undefined, active: boolean): void;
  updateDisasterSting(state: WorldState, active: boolean): void;
  sampleAndUpdate(args: {
    state: WorldState;
    cam: CameraState;
    viewportW: number;
    viewportH: number;
    wx: WeatherAudioSnapshot | null | undefined;
    dayTime: number;
    season: AudioSeason;
    paused: boolean;
    isStreetZoom: boolean;
  }): void;
}

export function createAmbienceController(sound: SoundEngine): AmbienceController {
  let peakLightningAudio = 0;
  let lastDisasterAudioKey = '';

  return {
    noteWeatherFrame(wx, active) {
      if (active && wx) {
        peakLightningAudio = Math.max(peakLightningAudio, wx.lightning ?? 0);
      }
    },
    updateDisasterSting(state, active) {
      const disNow = state.activeDisaster;
      const disKey = disNow ? `${disNow.id}:${disNow.stage}` : '';
      if (active && disNow && disKey !== lastDisasterAudioKey) {
        if (disNow.stage === 'warning') sound.playAlert();
        else if (disNow.stage === 'impact') {
          if (disNow.kind === 'earthquake') sound.playRoar();
          else sound.playThunder();
        } else if (disNow.stage === 'recovery') {
          sound.playBlessing();
        }
      }
      lastDisasterAudioKey = disKey;
    },
    sampleAndUpdate({ state, cam, viewportW, viewportH, wx, dayTime, season, paused, isStreetZoom }) {
      const center = screenToTileElevated(
        viewportW / 2,
        viewportH / 2,
        state.tiles,
        cam,
        viewportW,
        viewportH,
        getTerrainMeshCache()
      );
      const lightning = peakLightningAudio;
      peakLightningAudio = 0;
      const sampled = sampleSpatialAmbienceContext(state, center.tx, center.ty, {
        wx,
        lightning,
        dayTime,
        season,
        paused,
        isStreetZoom,
      });
      sound.updateAmbience(cam.zoom, sampled.waterRatio, sampled.urbanRatio, sampled.world);
    },
  };
}
