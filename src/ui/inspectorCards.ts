/**
 * Stacks the tile inspector's optional cards (tourism, nature reserve, waterfront, ...) into one HTML string.
 *
 * Empty cards are dropped. A single card comes back exactly as it was given, so a tile that only has one card looks the
 * same as before. When there are two or more they are shown in the order given (the first stays on top), each later one
 * set a little apart from the card above it, instead of the last card replacing the earlier ones.
 */
export function stackInspectorCards(...cards: ReadonlyArray<string | null | undefined>): string {
  const shown = cards.filter((c): c is string => typeof c === 'string' && c.trim() !== '');
  if (shown.length <= 1) return shown[0] ?? '';
  return shown.map((c, i) => (i === 0 ? c : `<div class="insp-card-stacked" style="margin-top:6px">${c}</div>`)).join('');
}
