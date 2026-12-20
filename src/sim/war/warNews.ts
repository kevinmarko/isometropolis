/**
 * War economy news: deterministic veteran names and the plain-language headlines for one tick's war events
 * (docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md, Phase 1, Task 1.5).
 *
 * `warHeadlines` is pure: it reads the events the war-economy tick gathered (`ctx.pendingWarNews`) and returns
 * headlines for the ticker (`generateCityHeadlines` in newsTicker.ts). It never clears or edits the events.
 */
import type { NewsHeadline, WarNewsEvents, WorldContext } from '../../types.ts';
import { SIEGE_FIRE_HEADLINE_MIN, WEARINESS_PEACE_PRESSURE_AT } from './warEconomyConfig.ts';

const FIRST_NAMES: readonly string[] = [
  'Mara', 'Tobin', 'Ilsa', 'Corin', 'Edda', 'Bram', 'Senna', 'Alder', 'Rhea', 'Oskar', 'Lysa', 'Doran',
  'Wren', 'Galen', 'Tamsin', 'Fenn', 'Iona', 'Hale', 'Brisa', 'Cato', 'Nell', 'Rurik', 'Sabine', 'Elric',
  'Kesia', 'Joren', 'Maeve', 'Petra', 'Anselm', 'Yara',
];

const LAST_NAMES: readonly string[] = [
  'Venn', 'Ashdown', 'Marrow', 'Holt', 'Fairweather', 'Stroud', 'Calder', 'Brightwater', 'Thorne', 'Quill',
  'Redfern', 'Larkin', 'Oakes', 'Merrow', 'Hask', 'Dunmore', 'Pell', 'Kestrel', 'Wainright', 'Coldbrook',
  'Ember', 'Rooke', 'Tallis', 'Greaves', 'Morrell', 'Sallow', 'Brack', 'Ivers',
];

const RANK_WORDS = ['Private', 'Sergeant', 'Captain'] as const;

/** 32-bit integer hash of an id (finite or not), well mixed so neighbouring ids get unrelated names. */
function hashId(unitId: number, salt: number): number {
  const n = Number.isFinite(unitId) ? Math.trunc(unitId) : 0;
  // Fold the high bits in so ids above 2^32 still differ.
  let h = (n | 0) ^ Math.trunc(n / 4294967296) ^ Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Stable display name for a veteran unit, e.g. "Sergeant Mara Venn". The same id always gives the same person;
 * `rank` (the unit's veterancy rank, 0..2) only changes the rank word: 0 Private, 1 Sergeant, 2 Captain.
 */
export function veteranName(unitId: number, rank: 0 | 1 | 2 = 1): string {
  const r = rank === 0 || rank === 2 ? rank : 1;
  const first = FIRST_NAMES[hashId(unitId, 1) % FIRST_NAMES.length];
  const last = LAST_NAMES[hashId(unitId, 2) % LAST_NAMES.length];
  return `${RANK_WORDS[r]} ${first} ${last}`;
}

/** "A", "A and B", "A, B and C", "A, B, C and 2 more places". */
function placeList(places: string[]): string {
  if (places.length <= 1) return places[0] ?? 'the city';
  if (places.length <= 3) return `${places.slice(0, -1).join(', ')} and ${places[places.length - 1]}`;
  const more = places.length - 3;
  return `${places.slice(0, 3).join(', ')} and ${more} more ${more === 1 ? 'place' : 'places'}`;
}

function cleanPlace(place: unknown): string {
  return typeof place === 'string' && place.trim() ? place.trim() : 'the city';
}

/** Plain-language headlines for this tick's war events, most important first. Ids are stable for the same events. */
export function warHeadlines(ctx: WorldContext, events: WarNewsEvents): NewsHeadline[] {
  const out: NewsHeadline[] = [];
  if (!events) return out;
  const civId = ctx.chosenCivId ?? 'x';

  if (typeof events.warDeclaredOn === 'string' && events.warDeclaredOn.trim()) {
    const enemy = events.warDeclaredOn.trim();
    out.push({
      id: `war-declared-${civId}-${enemy}`,
      text: `⚔️ War with ${enemy}. Barracks are mustering.`,
      severity: 'urgent',
    });
  }

  const fallen = Array.isArray(events.fallenVeterans) ? events.fallenVeterans : [];
  const seenFallen = new Set<string>();
  for (const v of fallen) {
    if (!v) continue;
    let id = `war-fallen-${v.unitId}`;
    for (let n = 2; seenFallen.has(id); n++) id = `war-fallen-${v.unitId}-${n}`;
    seenFallen.add(id);
    out.push({
      id,
      text: `🎖️ ${veteranName(v.unitId, v.rank ?? 1)} fell defending ${cleanPlace(v.place)}.`,
      severity: 'warn',
    });
  }

  const fires = Array.isArray(events.siegeFires) ? events.siegeFires.map((f) => cleanPlace(f?.place)) : [];
  if (fires.length >= SIEGE_FIRE_HEADLINE_MIN) {
    const places = [...new Set(fires)];
    out.push({
      id: `war-siege-fires-${civId}`,
      text: `🔥 ${fires.length} siege fires are burning in ${placeList(places)}. Fire crews are on the way.`,
      severity: 'warn',
    });
  } else {
    const seen = new Map<string, number>();
    for (const place of fires) {
      const n = (seen.get(place) ?? 0) + 1;
      seen.set(place, n);
      out.push({
        id: `war-siege-fire-${place}${n > 1 ? `-${n}` : ''}`,
        text: `🔥 Siege fire in ${place}. Fire crews are on the way.`,
        severity: 'warn',
      });
    }
  }

  const weariness = Number(events.weariness);
  if (Number.isFinite(weariness) && weariness >= WEARINESS_PEACE_PRESSURE_AT) {
    out.push({
      id: `war-weary-${civId}`,
      text: '🕊️ People are tired of war. Consider the next peace offer.',
      severity: 'warn',
      // Only clickable when there is an offer to open.
      ...(ctx.pendingPeaceOffer ? { actionKind: 'peace' as const } : {}),
    });
  }
  return out;
}
