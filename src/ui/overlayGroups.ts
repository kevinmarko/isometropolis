/**
 * The map layers grouped by the question they answer, with one plain sentence each.
 * Pure data: `index.html` carries the matching buttons and `HudView.syncOverlaySelection` shows the copy.
 */
import type { OverlayMode } from '../types.ts';

type LayerMode = Exclude<OverlayMode, 'none'>;

export interface OverlayGroup {
  id: 'safety' | 'economy' | 'land' | 'culture';
  title: string;
  modes: readonly LayerMode[];
}

export const OVERLAY_GROUPS: readonly OverlayGroup[] = [
  { id: 'safety', title: 'Safety and services', modes: ['services', 'threats', 'utilities', 'network_gaps'] },
  { id: 'economy', title: 'Economy', modes: ['traffic', 'land_value', 'zoning', 'trade'] },
  { id: 'land', title: 'Land', modes: ['fertility', 'resources', 'noise', 'defense'] },
  { id: 'culture', title: 'People and culture', modes: ['realms', 'faith', 'civic', 'tourism'] },
];

export const OVERLAY_COPY: Record<LayerMode, { label: string; says: string }> = {
  services: {
    label: 'Services',
    says: 'Where police, fire, schools and hospitals reach. Dark spots need a new station or more funding.',
  },
  threats: {
    label: 'Threats',
    says: 'Lava, fires and other danger spots. Build fire stations near the bright areas.',
  },
  utilities: {
    label: 'Utilities',
    says: 'Which buildings have road links, water and power. Gaps need a pipe, a power line or a plant.',
  },
  network_gaps: {
    label: 'Gaps',
    says: 'Dead-end roads and buildings with no road access. Connect them to the street network.',
  },
  traffic: {
    label: 'Traffic',
    says: 'Green streets are free, amber are busy and red are jammed. Add a bus or tram line, or another road, where it is red.',
  },
  land_value: {
    label: 'Land value',
    says: 'How much each neighborhood is worth. Parks and services raise it; smog and noise lower it.',
  },
  zoning: {
    label: 'Zones',
    says: 'Where homes, shops and industry are zoned, and how dense. Zone more land where demand is high.',
  },
  trade: {
    label: 'Trade',
    says: 'Trade routes between realms. Connect ports and roads to open more routes.',
  },
  fertility: {
    label: 'Fertility',
    says: 'How good the soil is for farming. Place farms on the brightest land.',
  },
  resources: {
    label: 'Resources',
    says: 'Where timber, ore, coal, oil and fish can be gathered. Coal seams and oil fields show dark: put a Coal Mine or an Oil Derrick on one. Pale teal on the water is a fish shoal: your Harbor Docks send boats to the ones in reach.',
  },
  noise: {
    label: 'Noise',
    says: 'Loud areas near highways and heavy industry. Homes there are less happy; add parks or move the noise.',
  },
  realms: {
    label: 'Realms',
    says: 'Which realm owns which land. Borders show where rivals meet your city.',
  },
  faith: {
    label: 'Faith',
    says: 'Where shrines bless the land. Build more shrines to reach dark areas.',
  },
  civic: {
    label: 'Civic',
    says: 'Public health, plague risk and irrigation. Build clinics and wells where it is poor.',
  },
  defense: {
    label: 'Defense',
    says: 'Where the land helps a defender: high ground, forest cover and narrow passes. Hold troops there to take less damage.',
  },
  tourism: {
    label: 'Tourism',
    says: 'Where visitors gather and spend. Add hotels, landmarks and transport links to grow it.',
  },
};

/** The Traffic Diagnosis card only makes sense while the Traffic layer is on. */
export function showsTrafficTools(mode: OverlayMode): boolean {
  return mode === 'traffic';
}
