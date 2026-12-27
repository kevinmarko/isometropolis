/**
 * Lazy-loaded world architectural theme pack: world-heritage
 * Auto-registers into catalogRegistry.ts when imported.
 */
import { registerWorldStyleEntries, type WorldStyleBuilderEntry } from '../catalogRegistry.ts';
import { LATIN_COLONIAL_ENTRIES } from '../world/latinColonialBuildings.ts';
import { OTTOMAN_ENTRIES } from '../world/ottomanBuildings.ts';

export const HERITAGE_WORLD_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  ...LATIN_COLONIAL_ENTRIES,
  ...OTTOMAN_ENTRIES,
];

registerWorldStyleEntries('world-heritage', HERITAGE_WORLD_ENTRIES);
