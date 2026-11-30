---
name: add-3d-overlay
description: Draw a marker, highlight, outline, heat-tint or route on the ground in Isometropolis's three.js scene so it hugs hills and road decks and is hidden by buildings in front of it. Use whenever a change needs something painted on tiles or roads in 3D - a selection or target outline, a coverage or service-radius tint, a path or route line, a warning zone - or when a 2D canvas overlay shows on top of buildings and should be moved into the 3D scene.
---

# Add a 3D ground overlay

Working examples to copy from:
- `src/render3d/smartFixMark3d.ts` - small set of tiles, fill plus outline, pulse, see-through "ghost" pass. Closest template for markers and outlines.
- `src/render3d/overlays3d.ts` - city-wide tints and road ribbons with throttled rebuilds. Template for heatmaps and anything covering many tiles.
- `src/render3d/transitOverlay3d.ts` - lines along routes.

## Why it's built this way

The 2D canvas is drawn after the 3D frame, so anything painted there sits on top of every building. Putting the overlay in the scene lets the depth buffer hide it behind towers. Draping it on the real terrain and road heights keeps it from floating over valleys or sinking into hills and bridges.

## Recipe

1. **Pure geometry builder.** Write `build<Name>Geometry(input, sampler)` returning plain `positions` / `indices` arrays (no three.js objects). Tile (x, y) is world (x, z = y) in tile units. Keeping it pure makes it unit-testable without WebGL.
2. **Height sampler.** Never use a flat Y. Copy this from `SmartFixMark3D.set`:
   ```ts
   const sampler = (x: number, z: number, tx: number, ty: number) => {
     const t = tiles[ty]?.[tx];
     if (t && isOverlayRoadTile(t)) return roadHeight(mesh, tiles, t, x, z); // bridges, highway decks
     return terrainSurfaceHeightAt(mesh, tiles, x, z) + TERRAIN_LIFT;
   };
   ```
   Subdivide each tile (2x2 is enough, see `FILL_SUB`) so a fill bends over slopes.
3. **Material.** `MeshBasicMaterial` with `transparent: true`, `depthWrite: false`, `depthTest: true`, `fog: false`, `toneMapped: false`, `side: DoubleSide`, `polygonOffset: true` with negative factor/units (-2 fill, -3 outline) so it never z-fights the ground. Set `frustumCulled = false`, no shadows, and a `renderOrder` that doesn't collide with existing overlays (Smart Fix uses 30-37).
4. **Hidden-but-findable (optional).** If the player must find it behind buildings, add a second pass with `depthTest: false` at reduced opacity, as `GHOST_*` does in the Smart Fix mark.
5. **Class.** Own a `THREE.Group`, add it to `renderer3d.scene` in the constructor, expose `set(...)` (rebuild only when the input changes - compare by identity or a version number, never every frame), `update(timeSec)` for animation, `active`, and `dispose()` (dispose geometries and materials, `removeFromParent`).
6. **Wire it in `src/main.ts`.** Follow the `smartFixMark3d` lines exactly - create lazily in the `draw3D` tick branch, and hide the group in all three places the other overlays are hidden: photo mode toggle, postcard/screenshot export, and the photo-mode branch of the tick. Missing one of these leaks the overlay into photos.
7. **2D path.** Search `src/render/` for an existing 2D drawing of the same thing (service rings, selection outlines, hover markers). If one exists, remove it from `renderWorld` (the Smart Fix outline moved to `smartFixMark3d.ts` this way); otherwise the old 2D version keeps painting over buildings on top of your new 3D one, and the user's complaint isn't fixed. If it's shared with other features and you leave it, say so in your summary.

## Tests

Unit-test the pure builder in `src/__tests__/<name>.test.ts` with a fake sampler (see `smartFixMark3d.test.ts`): tile and edge counts, empty input gives empty arrays, heights come from the sampler. Run with `npx vitest run --maxWorkers=1 <file>`, then `npx tsc --noEmit`.

## Check it in game

Use the `playtest` skill: in 3D, put the overlay behind a tall building and on a bridge or hill, and screenshot both. Then land it with `land-change`.
