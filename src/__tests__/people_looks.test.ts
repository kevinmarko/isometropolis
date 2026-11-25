import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { VehicleGeoBuilder, addHumanoidBase, createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { ARCHETYPE_IDS } from '../render3d/dynamic/types.ts';
import {
  LOOK_DOG,
  LOOK_SEATED,
  LOOK_STROLLER,
  LOOK_UMBRELLA,
  RAIN_LOOK,
  SEATED_LOOK,
  WALK_LOOKS,
  packPersonTint,
  shaderRecoverBytes,
  unpackPersonTint,
} from '../render3d/dynamic/peopleLook.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import { SHOWCASE_OFFSET, createShowcaseMetropolis } from '../sim/showcaseCity.ts';

/** Visible triangle count of a civilian mesh in one look (mirrors the vertex shader's hide test). */
function visibleTris(g: THREE.BufferGeometry, look: number): number {
  const t = g.getAttribute('aTint');
  let n = 0;
  for (let i = 0; i < t.count; i += 3) {
    const a = t.getX(i);
    if (a < 1.5) {
      n++;
      continue;
    }
    const mask = ((Math.round(a) - 2) >> 3) & 255;
    if (!((mask >> look) & 1)) n++;
  }
  return n;
}

/** Max y of vertices visible in a look. */
function visibleMaxY(g: THREE.BufferGeometry, look: number): number {
  const t = g.getAttribute('aTint');
  const p = g.getAttribute('position');
  let m = -Infinity;
  for (let i = 0; i < t.count; i++) {
    const a = t.getX(i);
    const hidden = a >= 1.5 && (((Math.round(a) - 2) >> 3) & 255) >> look & 1;
    if (!hidden) m = Math.max(m, p.getY(i));
  }
  return m;
}

describe('ad7 people: packed per-instance looks', () => {
  it('the shader recovers skin / hair / look exactly from every packed tint (sRGB → linear → sRGB round trip)', () => {
    for (let hi = 0; hi < 256; hi += 8) {
      for (let idx = 0; idx < 8; idx++) {
        const coat = (hi << 16) | (((hi * 3) & 0xf8) << 8) | ((255 - hi) & 0xf8);
        const tint = packPersonTint(coat, idx, 7 - idx, (idx * 3) & 7);
        const [r, g, b] = shaderRecoverBytes(tint);
        expect(r & 7).toBe(idx);
        expect(g & 7).toBe(7 - idx);
        expect(b & 7).toBe((idx * 3) & 7);
        expect(unpackPersonTint(tint)).toEqual({ skin: idx, hair: 7 - idx, look: (idx * 3) & 7 });
        // Coat colour survives to within 7/255 per channel
        expect(Math.abs((r >> 3) - (coat >> 19))).toBe(0);
      }
    }
  });

  it('civilian meshes hide the right parts per look; other archetypes and the classic figure are untouched', () => {
    const geos = createArchetypeGeometries();
    const ped = geos.pedestrian;
    const com = geos.commuter;
    // Seated pose swaps leg sets and is lower than a standing figure with an umbrella
    expect(visibleTris(ped, LOOK_SEATED)).toBeLessThan(visibleTris(ped, 0));
    expect(visibleMaxY(ped, LOOK_UMBRELLA)).toBeGreaterThan(visibleMaxY(ped, 0) + 0.015);
    // Dog / stroller props only exist in their commuter looks
    expect(visibleTris(com, LOOK_DOG)).toBeGreaterThan(visibleTris(com, 0));
    expect(visibleTris(com, LOOK_STROLLER)).toBeGreaterThan(visibleTris(com, 0));
    // Visible cost per look stays near the pre-ad7 figures (pedestrian 156, commuter 180 triangles)
    for (let look = 0; look < 8; look++) {
      expect(visibleTris(ped, look)).toBeLessThanOrEqual(190);
      expect(visibleTris(com, look)).toBeLessThanOrEqual(225);
    }
    // Only civilian meshes use the people codes (aTint >= 2); every other archetype stays in the classic
    // 0..1 tint range, so the shader decoder can never hide parts of vehicles, armies or monsters.
    const civilian = new Set(['pedestrian', 'commuter', 'worker', 'scholar', 'priest']);
    for (const id of ARCHETYPE_IDS) {
      if (civilian.has(id)) continue;
      const t = geos[id].getAttribute('aTint');
      for (let i = 0; i < t.count; i++) expect(t.getX(i), `${id} aTint`).toBeLessThanOrEqual(1);
    }
    // addHumanoidBase without `looks` still builds the classic figure (pre-ad7 soldier recipe = 246 tris)
    const classic = new VehicleGeoBuilder();
    addHumanoidBase(classic, { trouserCol: [0.3, 0.3, 0.35], helmet: 'steel', prop: 'spear_shield' });
    classic.box(-0.018, 0.072, 0, 0.012, 0.008, 0.015, [0.8, 0.8, 0.85]);
    classic.box(0.018, 0.072, 0, 0.012, 0.008, 0.015, [0.8, 0.8, 0.85]);
    const cg = classic.toGeometry();
    expect(cg.getAttribute('position').count / 3).toBe(246);
    cg.dispose();
    for (const g of Object.values(geos)) g.dispose();
  });

  it('look tables are consistent: rain / seated looks exist where promised, walkers never sit', () => {
    for (const arch of Object.keys(WALK_LOOKS) as Array<keyof typeof WALK_LOOKS>) {
      const seated = SEATED_LOOK[arch];
      for (const l of WALK_LOOKS[arch]) {
        expect(l).toBeGreaterThanOrEqual(0);
        expect(l).toBeLessThan(8);
        expect(l).not.toBe(seated);
      }
      expect(RAIN_LOOK[arch]).toBeLessThan(8);
    }
    expect(RAIN_LOOK.pedestrian).toBe(LOOK_UMBRELLA);
    expect(SEATED_LOOK.commuter).toBe(LOOK_SEATED);
  });

  it('the showcase draws a varied crowd: several skin tones and looks, and the umbrella swap follows rain', () => {
    const showcase = createShowcaseMetropolis();
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    const target = new THREE.Vector3(56 + SHOWCASE_OFFSET, 0, 56 + SHOWCASE_OFFSET);
    const g = globalThis as { __peopleRain?: boolean };
    const collect = (): { skins: Set<number>; looks: Set<number> } => {
      const skins = new Set<number>();
      const looks = new Set<number>();
      const col = new THREE.Color();
      for (const name of ['dynamic-pedestrian', 'dynamic-commuter']) {
        const im = scene.getObjectByName(name) as THREE.InstancedMesh;
        for (let i = 0; i < im.count; i++) {
          im.getColorAt(i, col);
          const hex = col.getHex();
          const { skin, look } = unpackPersonTint(hex);
          skins.add(skin);
          looks.add(look);
        }
      }
      return { skins, looks };
    };
    try {
      g.__peopleRain = false;
      dyn.update(showcase, 0.016, 2.5, 0.38, target, 60, 0.0);
      const dry = collect();
      expect(dry.skins.size).toBeGreaterThanOrEqual(5);
      expect(dry.looks.size).toBeGreaterThanOrEqual(5);
      expect(dry.looks.has(LOOK_UMBRELLA)).toBe(false);
      g.__peopleRain = true;
      dyn.update(showcase, 0.016, 2.6, 0.38, target, 60, 0.0);
      const wet = collect();
      expect(wet.looks.has(LOOK_UMBRELLA)).toBe(true);
      expect(wet.looks.has(LOOK_SEATED)).toBe(false); // benches empty out in the rain
    } finally {
      delete g.__peopleRain;
      dyn.dispose();
    }
  });
});
