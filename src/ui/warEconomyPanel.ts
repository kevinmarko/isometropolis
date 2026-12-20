import type { WarEconomyState } from '../types.ts';

/** Up to three plain-language advice lines, most urgent first. Empty when all is well. */
export function warEconomyAdvice(_s: WarEconomyState, _atWar: boolean): string[] {
  throw new Error('not implemented');
}

/** The City Hall "War" card as an HTML string. `s` is undefined on old saves. */
export function renderWarEconomyCard(_s: WarEconomyState | undefined, _atWar: boolean): string {
  throw new Error('not implemented');
}
