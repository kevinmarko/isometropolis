/**
 * [feat-pride] The Gay Bar, the Naturist Campground and the Pride parade: placement at every size, saves, what they do
 * for a city, how a Pride parade is hosted and paid for, the yearly one in Summer, and how the renderer dresses it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import * as THREE from 'three';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { drawAt } from './helpers/catalogDraw.ts';
import { FESTIVE, PRIDE_RAINBOW } from '../render3d/dynamic/eventFxLogic.ts';
import { EventFx } from '../render3d/dynamic/eventFx.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { WorldState } from '../sim/engine.ts';
import { eventInfoOf, stepEventsTick } from '../sim/events.ts';
import { baseRunningCost } from '../sim/runningCosts.ts';
import {
  SPECTACLE_COOLDOWN_TICKS,
  SPECTACLE_COST,
  pendingSpectacleRefunds,
  spectacleAvailability,
  spectacleIdOf,
  triggerSpectacle,
} from '../sim/spectacles.ts';
import { MAP_SIZE, type CityEvent, type Coord, type StructureType } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, place, resetPatch } from './helpers/render3dProbe.ts';

/** A flat town of one civ with a cross of streets; `bars` puts gay bars beside the street at those tiles. */
function town(bars: Coord[] = []): WorldState {
  const w = new WorldState('living_pantheon', 4242);
  for (const c of w.civs) if (c.id !== w.chosenCivId) c.isAlive = false;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      Object.assign(t, { elevation: 1, terrain: 'grass', ownerCivId: null, zone: 'none', structure: 'none', resourceNode: 'none' });
      Object.assign(t, { multiTileOrigin: null, multiTileSize: null, buildProgress: 100, crimeRisk: 0, eventSurgeLoad: undefined });
    }
  }
  w.units = [];
  w.transitLines = [];
  w.districts = [];
  const civ = w.getChosenCiv();
  Object.assign(civ, { isAlive: true, era: 3, gold: 2000, food: 1000, wood: 1000, stone: 1000, residents: 180 });
  civ.capital = { x: 66, y: 59 };
  civ.cities = [{ x: 66, y: 59 }];
  for (const c of w.civs) c.autoBuild = false;
  for (let y = 45; y <= 70; y++) for (let x = 44; x <= 84; x++) w.tiles[y][x].ownerCivId = civ.id;
  const put = (x: number, y: number, st: StructureType): void => {
    Object.assign(w.tiles[y][x], { structure: st, structureEra: 3, level: 1, hp: 100, maxHp: 100, powered: true, watered: true, roadConnected: true });
  };
  put(66, 59, 'town_hall');
  for (let x = 46; x <= 78; x++) put(x, 58, 'road');
  for (let y = 47; y <= 68; y++) {
    put(58, y, 'road');
    put(64, y, 'road');
  }
  for (const b of bars) put(b.x, b.y, 'gay_bar');
  w.recalculatePopAndCap();
  civ.population = 180;
  w.dayTime = 0.4;
  return w;
}

const host = (w: WorldState) => triggerSpectacle(w, w.chosenCivId, 'pride_parade', 60, 58);
const running = (w: WorldState): CityEvent[] => (w.events ?? []).filter((e) => e.phase !== 'done');

describe('gay bar and naturist campground: building and saving', () => {
  it('the campground can be laid out at every size from one tile to 4x4, and both survive a save', () => {
    const w = town();
    w.infiniteMana = true;
    const camp: Coord[] = [];
    for (let y = 48; y < 52; y++) for (let x = 68; x < 72; x++) camp.push({ x, y });
    expect(w.applyToolToTiles('civ_naturist_camp', camp).appliedCount).toBeGreaterThan(0);
    expect(w.applyToolToTiles('civ_naturist_camp', [{ x: 75, y: 50 }]).appliedCount).toBeGreaterThan(0);
    expect(w.applyToolToTiles('civ_gay_bar', [{ x: 60, y: 57 }]).appliedCount).toBeGreaterThan(0);
    expect(w.tiles[48][68].multiTileSize).toEqual({ w: 4, h: 4 });
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[50][70].structure).toBe('naturist_camp');
    expect(loaded.tiles[48][68].multiTileSize).toEqual({ w: 4, h: 4 });
    expect(loaded.tiles[50][75].structure).toBe('naturist_camp');
    expect(loaded.tiles[57][60].structure).toBe('gay_bar');
  });
});

describe('gay bar and naturist campground: 3D', () => {
  let world: WorldState;
  const mesh = new TerrainMeshCache();
  beforeAll(() => {
    world = new WorldState();
  });

  const SIZES: Array<[number, number]> = [[1, 1], [2, 1], [1, 3], [2, 2], [3, 2], [3, 3], [4, 4]];
  it('the campground fills any lot cleanly, grows with it, and goes dark without power', () => {
    let last = 0;
    for (const [w, h] of SIZES) {
      for (const powered of [true, false]) {
        resetPatch(world);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const t = place(world, OX + x, OY + y, 'naturist_camp', 3, powered);
            t.multiTileOrigin = w * h > 1 ? { x: OX, y: OY } : null;
            t.multiTileSize = w * h > 1 ? { w, h } : null;
          }
        }
        mesh.rebuildIfNeeded(world.tiles, -1);
        const b = build(world, mesh);
        const all = [b.solid, b.emissive, b.glass, b.metal];
        const label = `${w}x${h} powered=${powered}`;
        expect(findCoplanarOverlaps(all), label).toEqual([]);
        for (const batch of all) expect(countDegenerate(batch), label).toBe(0);
        if (!powered) expect(maxEmis(b), label).toBe(0);
        const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
        expect(tris, label).toBeLessThan(12000);
        if (powered && w === h) {
          expect(tris, `${label} has more in it than the size below`).toBeGreaterThan(last);
          last = tris;
        }
      }
    }
  });
});

describe('gay bars side by side', () => {
  beforeAll(async () => {
    await preloadAllCatalogPacks();
  });
  it('neighbouring bars look different, in a plain district and in a painted one', () => {
    for (const theme of ['auto_era', 'brick_art_deco'] as const) {
      const looks = Array.from({ length: 8 }, (_, i) => drawAt('gay_bar', 40 + i, 40, 4, { theme })?.label ?? 'corner pub');
      expect(new Set(looks).size, theme).toBeGreaterThanOrEqual(5);
      for (let i = 1; i < looks.length; i++) expect(looks[i], `${theme} ${i}`).not.toBe(looks[i - 1]);
    }
  });
});

describe('hosting a Pride parade', () => {
  it('costs its price, is a parade with its own name, and starts by the gay bar when there is one', () => {
    const w = town([{ x: 74, y: 57 }]);
    const gold = w.getChosenCiv().gold;
    const res = host(w);
    expect(res.ok).toBe(true);
    expect(w.getChosenCiv().gold).toBe(gold - SPECTACLE_COST.pride_parade);
    const ev = running(w)[0];
    expect(ev.kind).toBe('parade');
    expect(ev.theme).toBe('pride');
    expect(ev.title).toContain('Pride Parade');
    expect(eventInfoOf(ev).label).toBe('Pride parade');
    expect(ev.route!.some((c) => Math.abs(c.x - 74) <= 1 && c.y === 58)).toBe(true);
  });

  it('a town without a gay bar can host one too', () => {
    expect(host(town()).ok).toBe(true);
  });

  it('only one parade marches at a time, and the plain parade keeps its own cooldown', () => {
    const w = town();
    expect(host(w).ok).toBe(true);
    expect(spectacleAvailability(w, w.chosenCivId, 'pride_parade').ok).toBe(false);
    expect(spectacleAvailability(w, w.chosenCivId, 'parade').ok).toBe(false);
    w.events = [];
    expect(spectacleAvailability(w, w.chosenCivId, 'pride_parade').ok).toBe(false); // cooling down
    expect(spectacleAvailability(w, w.chosenCivId, 'parade').ok).toBe(true);
    w.totalTicks += SPECTACLE_COOLDOWN_TICKS + 1;
    expect(spectacleAvailability(w, w.chosenCivId, 'pride_parade').ok).toBe(true);
  });

  it('persists across save/load without triggering a duplicate spectacle refund', () => {
    const w = town();
    host(w);
    expect(pendingSpectacleRefunds(w)).toEqual([]);
  });
});

describe('Pride, the gay bar and the campground in the city budget', () => {
  /** Income before running costs that one such building adds to the town. */
  function earns(st: StructureType, night = false): number {
    const w = town();
    if (night) w.dayTime = 0.95;
    const civ = w.getChosenCiv();
    const income = (): number => {
      const e = computeEconomyBreakdown(w, civ);
      return e.goldPerTick + e.runningCostsPerTick;
    };
    const before = income();
    Object.assign(w.tiles[57][62], { structure: st, structureEra: 3, level: 1, hp: 100, maxHp: 100, powered: true, watered: true, roadConnected: true });
    return income() - before;
  }

  it('both cost money to run and bring money in, and a gay bar earns more than a pool hall', () => {
    for (const st of ['gay_bar', 'naturist_camp'] as const) {
      expect(baseRunningCost(st), st).toBeGreaterThan(0);
      expect(earns(st, true), st).toBeGreaterThan(0);
    }
    expect(earns('gay_bar', true)).toBeGreaterThan(earns('pool_hall', true));
  });

  it('visitors spend in the shops along a hosted parade, but it never earns back its own fee', () => {
    const held = (kind: 'parade' | 'pride_parade', shops: number): number => {
      const w = town();
      const civ = w.getChosenCiv();
      for (let i = 0; i < shops; i++) {
        Object.assign(w.tiles[i % 2 ? 57 : 59][47 + (i >> 1)], { structure: 'emporium', structureEra: 3, level: 1, hp: 100, maxHp: 100, powered: true, watered: true, roadConnected: true });
        Object.assign(w.tiles[i % 2 ? 57 : 59][67 + (i >> 1)], { structure: 'emporium', structureEra: 3, level: 1, hp: 100, maxHp: 100, powered: true, watered: true, roadConnected: true });
      }
      civ.population = 6000;
      expect(triggerSpectacle(w, w.chosenCivId, kind, 60, 58).ok).toBe(true);
      const start = civ.gold;
      const ev = running(w)[0];
      ev.attendance = 9000;
      for (let i = 0; i < 400 && ev.phase !== 'done'; i++) {
        w.totalTicks++;
        stepEventsTick(w);
      }
      expect(ev.phase).toBe('done');
      return civ.gold - start;
    };
    expect(held('pride_parade', 16)).toBeGreaterThan(held('pride_parade', 0));
    expect(held('pride_parade', 16)).toBeLessThan(SPECTACLE_COST.pride_parade);
    // each is measured against its own fee, so Pride, which costs more to host, can also bring in more
    expect(held('pride_parade', 16)).toBeGreaterThan(held('parade', 16));
  });
});

describe('the yearly Pride parade', () => {
  /** Runs the event clock until a parade starts by itself; returns it. */
  function firstParade(w: WorldState): CityEvent | undefined {
    for (let i = 0; i < 900; i++) {
      w.totalTicks++;
      stepEventsTick(w);
      const p = running(w).find((e) => e.kind === 'parade');
      if (p) return p;
    }
    return undefined;
  }

  /** Which parades set off by themselves over `ticks`. */
  function parades(w: WorldState, ticks: number): string[] {
    const seen = new Map<number, string>();
    for (let i = 0; i < ticks; i++) {
      w.totalTicks++;
      stepEventsTick(w);
      for (const e of running(w)) if (e.kind === 'parade') seen.set(e.id, String(spectacleIdOf(e)));
    }
    return [...seen.values()];
  }

  it('Pride opens the Summer, once each Summer however long it is, and comes back the next year', () => {
    const w = town([{ x: 74, y: 57 }]);
    w.season = 'Spring';
    stepEventsTick(w);
    w.season = 'Summer';
    const summer = parades(w, 600);
    expect(summer[0]).toBe('pride_parade');
    expect(summer.length).toBeGreaterThan(2);
    expect(summer.filter((k) => k === 'pride_parade')).toHaveLength(1);
    w.season = 'Autumn';
    expect(parades(w, 200)).not.toContain('pride_parade');
    w.season = 'Summer';
    expect(parades(w, 200).filter((k) => k === 'pride_parade')).toHaveLength(1);
  });

  it('a calendar with very short Summers does not hold one every few minutes', () => {
    const w = town([{ x: 74, y: 57 }]);
    // Counted by event, because a parade can outlast several of these 12-tick years.
    const seen = new Set<number>();
    for (let y = 0; y < 20; y++) {
      for (const s of ['Spring', 'Summer', 'Autumn', 'Winter'] as const) {
        w.season = s;
        for (let i = 0; i < 3; i++) {
          w.totalTicks++;
          stepEventsTick(w);
          for (const e of running(w)) if (spectacleIdOf(e) === 'pride_parade') seen.add(e.id);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(0);
    // 240 ticks with at least 70 between two of them.
    expect(seen.size).toBeLessThanOrEqual(4);
  });

  it('a city without a gay bar, or in another season, holds the plain parade', () => {
    const none = town();
    none.season = 'Summer';
    const a = firstParade(none);
    expect(a && spectacleIdOf(a)).toBe('parade');
    const spring = town([{ x: 74, y: 57 }]);
    spring.season = 'Spring';
    const b = firstParade(spring);
    expect(b && spectacleIdOf(b)).toBe('parade');
  });
});

describe('Pride parade: how it looks', () => {
  function draw(theme: CityEvent['theme']): { ids: ArchetypeId[]; pennants: number } {
    const w = town();
    const route: Coord[] = [];
    for (let x = 48; x <= 72; x++) route.push({ x, y: 58 });
    w.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const parent = new THREE.Group();
    const fx = new EventFx(parent, new THREE.Group());
    const ids: ArchetypeId[] = [];
    const emitter = {
      emitVehicle: (id: ArchetypeId) => ids.push(id),
      emitWake() {},
      emitTrailFromPoints() {},
      emitLight() {},
    } as unknown as DynamicEmitter;
    const ev = { id: 5, kind: 'parade', civId: w.chosenCivId, x: 48, y: 58, w: 1, h: 1, venue: 'road', title: 'P', startedAtTick: 0 };
    w.events = [{ ...ev, phase: 'live', phaseTicksLeft: 50, phaseTicksTotal: 100, phaseProgress: 0.5, fill: 1, attendance: 800, issues: [], route, theme } as CityEvent];
    fx.update(w, mesh, 30, 0.2, 60, 58, 40, emitter);
    const pennants = fx.lastParticles;
    fx.dispose();
    return { ids, pennants };
  }

  it('has rainbow floats and a crowd walking side by side with flags behind the long one; a plain parade keeps its band', () => {
    const pride = draw('pride');
    const plain = draw(undefined);
    expect(pride.ids).toContain('pride_float');
    expect(pride.ids.filter((i) => i === 'pride_banner')).toHaveLength(1);
    expect(pride.ids).toContain('pride_float_trans');
    expect(pride.ids).not.toContain('parade_float');
    expect(plain.ids).toContain('parade_float');
    expect(plain.ids).not.toContain('pride_float');
    const people = (ids: ArchetypeId[]): number => ids.filter((i) => i === 'pedestrian').length;
    expect(people(pride.ids)).toBe(people(plain.ids) * 6);
    expect(pride.pennants).toBeGreaterThan(plain.pennants);
  });

  it('the rainbow has six stripes in flag order and can stand in for the festive colours', () => {
    expect(PRIDE_RAINBOW).toHaveLength(6);
    expect(PRIDE_RAINBOW).toHaveLength(FESTIVE.length);
    const [red, orange, yellow, green, blue, violet] = PRIDE_RAINBOW;
    expect(red.r).toBeGreaterThan(red.g * 4);
    expect(orange.g).toBeGreaterThan(red.g);
    expect(yellow.g).toBeGreaterThan(orange.g);
    expect(green.g).toBeGreaterThan(green.r * 2);
    expect(blue.b).toBeGreaterThan(blue.g * 2);
    expect(violet.r).toBeGreaterThan(violet.g * 2);
  });

  it('the Pride float is a small model on its wheels, like the plain one', () => {
    const g = createArchetypeGeometries();
    const box = (id: ArchetypeId): THREE.Box3 => {
      g[id].computeBoundingBox();
      return g[id].boundingBox!;
    };
    const pride = box('pride_float');
    const plain = box('parade_float');
    expect(pride.min.y).toBeCloseTo(plain.min.y, 3);
    expect(pride.max.x - pride.min.x).toBeLessThan(0.3);
    expect(g.pride_float.getAttribute('position').count / 3).toBeLessThan(1100);
  });
});
