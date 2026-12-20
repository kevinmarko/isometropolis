/**
 * Nature Reserve Inspector card (mirrors `src/ui/seaportInspector.ts`).
 *
 * Wiring (hud.ts, next to the seaport card; the climate is optional, the city pass already records it for reefs): `const reserveCard = reserveInspectorForTile(state.tiles, tile);
 * if (reserveCard) tourismCardHtml = reserveCard;`
 */
import {
  RESERVE_TIER_ARRIVALS,
  RESERVE_TIER_LABELS,
  RESERVE_SETPIECE_RANGE,
  SETPIECE_LABELS,
  SETPIECE_PHRASE,
  findReserveComplexAt,
  isReservePiece,
  type ReserveComplex,
  type ReserveTier,
} from '../sim/natureReserve.ts';
import type { Tile, WorldClimate } from '../types.ts';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function row(ok: boolean, label: string, detail: string): string {
  return `<div class="av-row ${ok ? 'av-ok' : 'av-miss'}"><span>${ok ? '✓' : '○'} ${esc(label)}</span><span>${esc(detail)}</span></div>`;
}

const SETPIECE_ADVICE = `Build beside a ${SETPIECE_PHRASE}`;

/**
 * What the next tier still needs, in plain words ("Add a Wildlife Enclosure to reach Nature Reserve"). Empty at the
 * top tier.
 */
export function reserveNextSteps(c: ReserveComplex): string[] {
  const steps: string[] = [];
  if (c.tier >= 3) return steps;
  const next = (c.tier + 1) as ReserveTier;
  const goal = RESERVE_TIER_LABELS[next];
  if (c.tier === 0) {
    if (c.lodges < 1) {
      steps.push(
        c.lodgesUnfinished > 0
          ? `Finish building your Reserve Lodge to reach ${goal}`
          : `Add a Reserve Lodge to reach ${goal}`
      );
    }
    if (c.trails < 2) {
      const more = 2 - c.trails;
      steps.push(`Add ${more === 1 ? 'a Nature Boardwalk segment' : `${more} Nature Boardwalk segments`} to reach ${goal}`);
    }
    return steps;
  }
  if (c.tier === 1) {
    if (c.enclosures < 1 && c.domes < 1) steps.push(`Add a Wildlife Enclosure to reach ${goal}`);
    if (c.setpoints < 1) steps.push(`${SETPIECE_ADVICE} (within ${RESERVE_SETPIECE_RANGE} tiles) to reach ${goal}`);
    return steps;
  }
  if (c.domes < 1) steps.push(`Add a Botanical Biodome to reach ${goal}`);
  if (c.enclosures < 1) steps.push(`Add a Wildlife Enclosure to reach ${goal}`);
  if (c.towers < 1) steps.push(`Add a Sky Needle to reach ${goal}`);
  if (c.aquariums < 1 && c.trails < 6) {
    const more = 6 - c.trails;
    steps.push(
      `Add a Coastal Aquarium on the shore, or ${more} more Nature Boardwalk segment${more === 1 ? '' : 's'}, to reach ${goal}`
    );
  }
  return steps;
}

export function reserveInspectorHtml(complex: ReserveComplex): string {
  const c = complex;
  const title = RESERVE_TIER_LABELS[c.tier];
  const badge = c.tier > 0 ? `Tier ${c.tier}` : 'Not open yet';
  const found =
    c.setpieces.length > 0
      ? [...new Set(c.setpieces.map((s) => SETPIECE_LABELS[s.kind]))].join(', ')
      : `No ${SETPIECE_PHRASE} within ${RESERVE_SETPIECE_RANGE} tiles`;
  const steps = reserveNextSteps(c);
  const hint =
    steps.length > 0
      ? steps.map((s) => `<div>${esc(s)}.</div>`).join('')
      : `<div>${esc(`${RESERVE_TIER_LABELS[3]} open: the best a reserve can be.`)}</div>`;
  const draw = c.tier > 0 ? `Draws about ${RESERVE_TIER_ARRIVALS[c.tier]} nature visitors` : 'Draws no visitors yet';

  return `<div class="aviation-card" data-reserve-tier="${c.tier}">
    <div class="av-head"><strong>🌿 ${esc(title)}</strong><span class="av-tier">${esc(badge)}</span></div>
    <div class="av-rows">
      ${row(c.lodges >= 1, 'Reserve Lodge', c.lodges >= 1 ? 'Open' : 'Needs a finished lodge')}
      ${row(c.trails >= 2, 'Nature Boardwalk', `${c.trails} (Trailhead needs 2)`)}
      ${row(c.enclosures >= 1, 'Wildlife Enclosure', `${c.enclosures}`)}
      ${row(c.domes >= 1, 'Botanical Biodome', `${c.domes}`)}
      ${row(c.towers >= 1, 'Sky Needle', `${c.towers}`)}
      ${row(c.aquariums >= 1, 'Coastal Aquarium', `${c.aquariums}`)}
      ${row(c.setpoints >= 1, 'Natural setpiece', found)}
    </div>
    <div class="av-hint"><div>${esc(draw)}</div>${hint}</div>
  </div>`;
}

/** The card for a clicked tile: empty string unless it is (linked to) a reserve lodge. */
export function reserveInspectorForTile(tiles: Tile[][], tile: Tile | null, climate?: WorldClimate): string {
  if (!tile || !isReservePiece(tile.structure)) return '';
  const c = findReserveComplexAt(tiles, tile, climate);
  return c ? reserveInspectorHtml(c) : '';
}
