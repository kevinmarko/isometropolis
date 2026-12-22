import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WorldState } from '../sim/engine.ts';
import { THEME_PARK_STRUCTURES, getFixedMultiTileDims } from '../sim/constants.ts';
import { collectThemeParkLots, evaluateThemeParkSynergy } from '../sim/themeParkSynergy.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { createPresetGrid, encodeMiniParkGrid } from '../sim/themeParkMinigame.ts';
import type { CustomCoasterDesign, ParkStyle, StructureType } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, place, resetPatch } from './helpers/render3dProbe.ts';

const NEW_ATTRACTIONS: readonly StructureType[] = [
  'campsite',
  'beach_resort',
  'zoo',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'theme_plaza',
];

function placeBlock(
  world: WorldState,
  x: number,
  y: number,
  w: number,
  h: number,
  st: StructureType,
  powered = true
): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[y + dy][x + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = 1;
      t.structure = st;
      t.buildProgress = 100;
      t.level = 1;
      t.powered = powered;
      t.watered = true;
      t.roadConnected = true;
      t.multiTileOrigin = w > 1 || h > 1 ? { x, y } : null;
      t.multiTileSize = w > 1 || h > 1 ? { w, h } : null;
    }
  }
}

describe('Parks Spruce-Up, Beach Resort, Campsite, Zoo & Theme Park Suite', () => {
  it('places extra-big 4x4 zoo/coaster/water park and 3x3 resort/theme park structures instantly and persists through binary save', () => {
    const w = new WorldState('living_pantheon', 5151);
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 3;
    for (let y = 14; y < 44; y++) {
      for (let x = 14; x < 44; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }

    expect(getFixedMultiTileDims('zoo')).toEqual({ w: 4, h: 4 });
    expect(getFixedMultiTileDims('roller_coaster')).toEqual({ w: 4, h: 4 });
    expect(getFixedMultiTileDims('water_park')).toEqual({ w: 4, h: 4 });
    expect(getFixedMultiTileDims('beach_resort')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('theme_park_gate')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('ferris_wheel')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('theme_plaza')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('campsite')).toBeNull();

    expect(w.applyToolToTiles('civ_campsite', [{ x: 15, y: 15 }]).appliedCount).toBe(1);
    expect(w.tiles[15][15].buildProgress).toBe(100);

    // Single-click stamps full 3x3 beach_resort and 4x4 zoo automatically
    expect(w.applyToolToTiles('civ_beach_resort', [{ x: 18, y: 15 }]).appliedCount).toBe(1);
    expect(w.tiles[15][18].multiTileSize).toEqual({ w: 3, h: 3 });
    expect(w.tiles[17][20].structure).toBe('beach_resort');
    expect(w.tiles[15][18].buildProgress).toBe(100);

    expect(w.applyToolToTiles('civ_zoo', [{ x: 23, y: 15 }]).appliedCount).toBe(1);
    expect(w.tiles[15][23].multiTileSize).toEqual({ w: 4, h: 4 });
    expect(w.tiles[18][26].structure).toBe('zoo');
    expect(w.tiles[15][23].buildProgress).toBe(100);

    const w2 = WorldState.deserialize(w.serialize());
    expect(w2.tiles[15][15].structure).toBe('campsite');
    expect(w2.tiles[15][18].structure).toBe('beach_resort');
    expect(w2.tiles[15][23].structure).toBe('zoo');
  });

  it('awards Tier I-III Theme Park cluster synergy and boosts tourism, land value & happiness', () => {
    const w = new WorldState('living_pantheon', 5152);
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 3;
    for (let y = 14; y < 38; y++) {
      for (let x = 14; x < 38; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.landValue = 40;
      }
    }
    w.tiles[16][16].structure = 'road';
    w.tiles[16][16].roadConnected = true;

    // 1 attraction (3x3 theme_plaza) -> Tier 0
    w.applyToolToTiles('civ_theme_plaza', [{ x: 18, y: 18 }]);
    let ev = evaluateThemeParkSynergy(collectThemeParkLots(w.tiles, civ.id));
    expect(ev.summary.tier).toBe(0);
    expect(THEME_PARK_STRUCTURES.has('theme_plaza')).toBe(true);

    // +Ferris Wheel (3x3) within 6 tiles -> Tier 1 Carnival Fairground
    w.applyToolToTiles('civ_ferris_wheel', [{ x: 22, y: 18 }]);
    ev = evaluateThemeParkSynergy(collectThemeParkLots(w.tiles, civ.id));
    expect(ev.summary.tier).toBe(1);
    expect(ev.summary.tierLabel).toBe('Carnival Fairground');

    // +Roller Coaster (4x4) -> Tier 2 Adventure Theme Park
    w.applyToolToTiles('civ_roller_coaster', [{ x: 26, y: 18 }]);
    ev = evaluateThemeParkSynergy(collectThemeParkLots(w.tiles, civ.id));
    expect(ev.summary.tier).toBe(2);
    expect(ev.summary.tierLabel).toBe('Adventure Theme Park');

    // +Kingdom Gate (3x3) -> Tier 3 Grand Resort Kingdom (with seasonal parks modifier applied)
    w.applyToolToTiles('civ_theme_park_gate', [{ x: 18, y: 22 }]);
    evaluateCitySystems(w);
    expect(civ.themeParkSynergy?.tier).toBe(3);
    expect(civ.themeParkSynergy?.tierLabel).toBe('Grand Resort Kingdom');
    expect(civ.themeParkSynergy?.tourismGoldBonus).toBeCloseTo(20 * 1.18, 2);
    expect(w.tiles[19][19].landValue).toBeGreaterThan(50);
  });

  it('renders all 7 spruced-up park styles at 1x1 and 2x2 cleanly with zero coplanar overlap and dark-lot zero glow', () => {
    const w = new WorldState('living_pantheon', 5153);
    const mesh = new TerrainMeshCache();
    const styles: readonly ParkStyle[] = [
      'classic',
      'town_square',
      'market_square',
      'garden',
      'playground',
      'sports',
      'beach_boardwalk',
    ];
    for (const style of styles) {
      for (const dim of [1, 2] as const) {
        resetPatch(w);
        placeBlock(w, OX, OY, dim, dim, 'park', true);
        for (let dy = 0; dy < dim; dy++) {
          for (let dx = 0; dx < dim; dx++) {
            w.tiles[OY + dy][OX + dx].parkStyle = style === 'classic' ? undefined : style;
          }
        }
        const lit = build(w, mesh);
        expect(countDegenerate(lit.solid), `${style} ${dim}x${dim} solid`).toBe(0);
        expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), `${style} ${dim}x${dim} coplanar`).toEqual([]);

        resetPatch(w);
        placeBlock(w, OX, OY, dim, dim, 'park', false);
        for (let dy = 0; dy < dim; dy++) {
          for (let dx = 0; dx < dim; dx++) {
            w.tiles[OY + dy][OX + dx].parkStyle = style === 'classic' ? undefined : style;
          }
        }
        const dark = build(w, mesh);
        expect(maxEmis(dark), `${style} ${dim}x${dim} dark`).toBe(0);
      }
    }
  });

  it('renders campsite, beach resort, zoo and all 5 theme park models cleanly at extra-big footprints with zero coplanar overlap and dark-lot zero glow', () => {
    const w = new WorldState('living_pantheon', 5154);
    const mesh = new TerrainMeshCache();
    for (const st of NEW_ATTRACTIONS) {
      const fixed = getFixedMultiTileDims(st);
      const dim = fixed ? fixed.w : 1;
      resetPatch(w);
      placeBlock(w, OX, OY, dim, dim, st, true);
      if (dim === 1) place(w, OX, OY, st, 3, true, 2);
      const lit = build(w, mesh);
      expect(countDegenerate(lit.solid), `${st} lit degen`).toBe(0);
      expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), `${st} coplanar`).toEqual([]);
      expect(maxEmis(lit), `${st} lit glow`).toBeGreaterThan(0);

      resetPatch(w);
      placeBlock(w, OX, OY, dim, dim, st, false);
      if (dim === 1) place(w, OX, OY, st, 3, false, 2);
      const dark = build(w, mesh);
      expect(maxEmis(dark), `${st} dark glow`).toBe(0);
    }
  });

  it('renders all 4 custom 3D coaster archetypes + Mini-Park compiled spline cleanly and persists through save & Undo/Redo', () => {
    const w = new WorldState('living_pantheon', 5155);
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 3;
    const mesh = new TerrainMeshCache();
    const proCode = encodeMiniParkGrid(createPresetGrid('pro_loop'));

    const designs: CustomCoasterDesign[] = [
      {
        name: 'Twin Loop Hyper',
        archetype: 'steel_looper',
        preset: 'twin_loop_hyper',
        heightScale: 1.15,
        trackHex: '#d9382e',
        supportHex: '#e6dfd3',
        trainHex: '#f2c037',
        lightingMode: 'kinetic_neon',
        hasTunnel: true,
        hasSplashPool: true,
        hasHeadchopper: true,
      },
      {
        name: 'Boardwalk Woodie',
        archetype: 'wooden_cyclone',
        preset: 'woodie_twister',
        heightScale: 1.0,
        trackHex: '#b85c2c',
        supportHex: '#efe6d5',
        trainHex: '#d93c32',
        lightingMode: 'vintage_bulbs',
        hasTunnel: true,
        hasSplashPool: true,
        hasHeadchopper: true,
      },
      {
        name: 'Strata Launch Spire',
        archetype: 'lsm_launch',
        preset: 'strata_tophat',
        heightScale: 1.2,
        trackHex: '#1888c8',
        supportHex: '#dce4ec',
        trainHex: '#ff427a',
        lightingMode: 'launch_surge',
        hasTunnel: true,
        hasSplashPool: true,
        hasHeadchopper: true,
      },
      {
        name: 'Abyss Dive Drop',
        archetype: 'dive_drop',
        preset: 'valravn_dive',
        heightScale: 1.1,
        trackHex: '#d9721e',
        supportHex: '#46586e',
        trainHex: '#f4c63c',
        lightingMode: 'spotlight_crown',
        hasTunnel: true,
        hasSplashPool: true,
        hasHeadchopper: true,
      },
      {
        name: 'Mini-Park Compiled Coaster',
        archetype: 'steel_looper',
        preset: 'mini_park_custom',
        gridCode: proCode,
        heightScale: 1.05,
        trackHex: '#1f9e6c',
        supportHex: '#e6dfd3',
        trainHex: '#f2c037',
        lightingMode: 'kinetic_neon',
        hasTunnel: true,
        hasSplashPool: true,
        hasHeadchopper: true,
      },
    ];

    for (const d of designs) {
      resetPatch(w);
      placeBlock(w, OX, OY, 4, 4, 'roller_coaster', true);
      w.tiles[OY][OX].customCoaster = { ...d };
      const lit = build(w, mesh);
      expect(countDegenerate(lit.solid), `${d.name} solid degen`).toBe(0);
      expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), `${d.name} coplanar`).toEqual([]);
      expect(maxEmis(lit), `${d.name} lit glow`).toBeGreaterThan(0);

      resetPatch(w);
      placeBlock(w, OX, OY, 4, 4, 'roller_coaster', false);
      w.tiles[OY][OX].customCoaster = { ...d };
      const dark = build(w, mesh);
      expect(maxEmis(dark), `${d.name} dark glow`).toBe(0);
    }

    // Build custom coaster at open flat pad -> update -> binary save/load -> Undo/Redo
    for (let y = 14; y < 28; y++) {
      for (let x = 14; x < 28; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
    const placed = w.buildCustomCoasterAt(civ.id, designs[1], 16, 16, 2);
    expect(placed.ok).toBe(true);
    expect(w.tiles[16][16].structure).toBe('roller_coaster');
    expect(w.tiles[16][16].buildingRot).toBe(2);
    expect(w.tiles[16][16].customCoaster?.archetype).toBe('wooden_cyclone');

    const updated = w.applyCustomCoasterDesign(17, 17, designs[2]);
    expect(updated.ok).toBe(true);
    expect(w.tiles[16][16].customCoaster?.archetype).toBe('lsm_launch');

    const w2 = WorldState.deserialize(w.serialize());
    expect(w2.tiles[16][16].customCoaster?.name).toBe('Strata Launch Spire');
    expect(w2.tiles[16][16].customCoaster?.archetype).toBe('lsm_launch');
    expect(w2.tiles[16][16].customCoaster?.preset).toBe('strata_tophat');

    // Undo reverts LSM Launch back to Wooden Cyclone; Redo restores LSM Launch!
    expect(w.undo().restored).toBe(true);
    expect(w.tiles[16][16].customCoaster?.archetype).toBe('wooden_cyclone');
    expect(w.redo().restored).toBe(true);
    expect(w.tiles[16][16].customCoaster?.archetype).toBe('lsm_launch');
  });
});
