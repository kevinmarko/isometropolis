import type { NewsHeadline, WarNewsEvents, WorldContext } from '../../types.ts';

/** Stable display name for a veteran unit, e.g. "Sergeant Mara Venn". */
export function veteranName(_unitId: number): string {
  throw new Error('not implemented');
}

/** Plain-language headlines for this tick's war events. */
export function warHeadlines(_ctx: WorldContext, _events: WarNewsEvents): NewsHeadline[] {
  throw new Error('not implemented');
}
