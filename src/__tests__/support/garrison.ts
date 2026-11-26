import type { WorldState } from '../../sim/engine.ts';

/** Remove the chosen civ's soldiers and defensive buildings, so tension and raid tests start from an undefended town. */
export function stripChosenGarrison(world: WorldState): void {
  const chosenId = world.chosenCivId;
  world.units = world.units.filter(
    (u) =>
      u.civId !== chosenId ||
      (u.role !== 'soldier' &&
        u.role !== 'archer' &&
        u.role !== 'ranger' &&
        u.role !== 'cavalry' &&
        u.role !== 'paladin' &&
        u.role !== 'siege' &&
        u.role !== 'mage' &&
        u.role !== 'warship' &&
        u.role !== 'avatar' &&
        u.role !== 'sapper' &&
        u.role !== 'airship')
  );
  for (const row of world.tiles) {
    for (const t of row) {
      if (
        t.ownerCivId === chosenId &&
        (t.structure === 'watchtower' ||
          t.structure === 'citadel' ||
          t.structure === 'barracks' ||
          t.structure === 'sea_fort' ||
          t.structure === 'wall' ||
          t.structure === 'gate')
      ) {
        t.structure = 'none';
      }
    }
  }
}
