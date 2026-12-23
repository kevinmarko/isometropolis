/**
 * Which structures are venues, and what kind. A plain string table so sim code (events, happiness) can name the
 * new venues before every list in the renderer knows them. Add a type here when you add a venue building.
 */
export type VenueClass = 'sports' | 'music' | 'museum' | 'park';

export const VENUE_CLASS: Readonly<Record<string, VenueClass>> = {
  stadium: 'sports',
  arena: 'sports',
  opera_house: 'music',
  amphitheater: 'music',
  museum: 'museum',
  art_museum: 'museum',
  natural_history_museum: 'museum',
  botanical_dome: 'park',
  campsite: 'park',
  naturist_camp: 'park',
  beach_resort: 'park',
  zoo: 'park',
  theme_park_gate: 'park',
  roller_coaster: 'park',
  ferris_wheel: 'park',
  water_park: 'park',
  theme_plaza: 'park',
};

export function venueClassOf(structure: string): VenueClass | null {
  return VENUE_CLASS[structure] ?? null;
}
