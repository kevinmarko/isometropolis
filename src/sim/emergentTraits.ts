/**
 * Emergent Neighborhood Traits & Housing Pressure.
 *
 * Districts organically earn up to 2 identities from what is actually built inside them:
 *   - Historic Quarter (`historic_quarter`)
 *   - Tech Hub (`tech_hub`)
 *   - Port District (`port_district`)
 *   - Resort Strip (`resort_strip`)
 *
 * Each trait brings real benefits (land value, tourism, office/port efficiency, mood) alongside
 * real trade-offs (rising housing pressure, commuter demand, freight traffic/noise).
 */
import type {
  EmergentDistrictTrait,
  EmergentDistrictTraitId,
  StructureType,
} from '../types.ts';

export interface EmergentDistrictCounts {
  buildingCount: number;
  heritageScore: number;
  historicLotCount: number;
  blightPct: number;
  avgLandValue: number;
  avgTransit: number;
  multiFamilyShare: number;
  inclusionaryZoning: boolean;
  rentStabilization?: boolean;
  techCount: number;
  portCount: number;
  resortCount: number;
}

const TECH_HUB_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'office_tower',
  'business_park',
  'data_center',
  'semiconductor_fab',
  'electronics_plant',
  'pharma_lab',
  'university',
  'science_hall',
]);

const PORT_DISTRICT_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'dock',
  'cargo_seaport',
  'cargo_quay',
  'gantry_crane',
  'container_yard',
  'rail_transfer_yard',
  'freight_depot',
  'warehouse',
  'ferry_terminal',
  'cruise_terminal',
  'refinery',
]);

const RESORT_STRIP_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'beach_resort',
  'grand_hotel',
  'neon_casino',
  'arcade_pier',
  'shore_boardwalk',
  'marina_berth',
  'yacht_club',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'zoo',
  'opera_house',
  'stadium',
  'bistro',
  'cocktail_bar',
]);

export function isTechHubStructure(st: StructureType): boolean {
  return TECH_HUB_STRUCTURES.has(st);
}

export function isPortDistrictStructure(st: StructureType): boolean {
  return PORT_DISTRICT_STRUCTURES.has(st);
}

export function isResortStripStructure(st: StructureType): boolean {
  return RESORT_STRIP_STRUCTURES.has(st);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface EmergentDistrictEvalResult {
  traits: EmergentDistrictTrait[];
  housingPressurePct: number;
  commuterDemandMult: number;
}

/**
 * Computes emergent traits, housing pressure (0..100), and commuter demand multiplier
 * from a district's live building mix and neighborhood metrics.
 */
export function evaluateEmergentDistrictTraits(c: EmergentDistrictCounts): EmergentDistrictEvalResult {
  if (c.buildingCount < 3) {
    return {
      traits: [],
      housingPressurePct: clamp(Math.round(Math.max(0, c.avgLandValue - 45) * 0.8), 0, 100),
      commuterDemandMult: 1,
    };
  }

  const candidates: EmergentDistrictTrait[] = [];

  if (c.blightPct < 30 && (c.heritageScore >= 42 || c.historicLotCount >= 3)) {
    const strength = clamp(Math.round(c.heritageScore * 0.7 + c.historicLotCount * 8), 35, 100);
    candidates.push({
      id: 'historic_quarter',
      label: 'Historic Quarter',
      icon: '🏛️',
      strength,
      proSummary: '+8 Land Value · ×1.14 Tourism · +4 Culture Mood',
      conSummary: '+14 Housing Pressure (preservation limits new towers)',
    });
  }

  if (c.techCount >= 3 && c.techCount / c.buildingCount >= 0.2) {
    const strength = clamp(Math.round(35 + c.techCount * 12), 35, 100);
    candidates.push({
      id: 'tech_hub',
      label: 'Tech Hub',
      icon: '💻',
      strength,
      proSummary: '+10 Land Value · +12% Office/Tech Yield · +6% Staffing',
      conSummary: '+20 Housing Pressure · +18% Commuter Demand',
    });
  }

  if (c.portCount >= 2) {
    const strength = clamp(Math.round(32 + c.portCount * 14), 32, 100);
    candidates.push({
      id: 'port_district',
      label: 'Port District',
      icon: '⚓',
      strength,
      proSummary: '+14% Logistics & Port Throughput · +10% Industrial Output',
      conSummary: '-5 Residential Land Value · +12% Freight Traffic & Noise',
    });
  }

  if (c.resortCount >= 3) {
    const strength = clamp(Math.round(35 + c.resortCount * 11), 35, 100);
    candidates.push({
      id: 'resort_strip',
      label: 'Resort Strip',
      icon: '🏖️',
      strength,
      proSummary: '+9 Land Value · ×1.18 Tourism Revenue · +5 Fun Mood',
      conSummary: '+16 Housing Pressure · +15% Visitor & Commuter Traffic',
    });
  }

  candidates.sort((a, b) => b.strength - a.strength);
  const traits = candidates.slice(0, 2);

  let traitHousingCost = 0;
  let commuterBonus = 0;
  for (const tr of traits) {
    if (tr.id === 'historic_quarter') traitHousingCost += 14;
    else if (tr.id === 'tech_hub') {
      traitHousingCost += 20;
      commuterBonus += 0.18;
    } else if (tr.id === 'resort_strip') {
      traitHousingCost += 16;
      commuterBonus += 0.15;
    } else if (tr.id === 'port_district') {
      commuterBonus += 0.1;
    }
  }

  const baseLvPressure = Math.max(0, c.avgLandValue - 40) * 1.15;
  const relief =
    (c.avgTransit >= 45 ? 16 : c.avgTransit * 0.22) +
    c.multiFamilyShare * 18 +
    (c.inclusionaryZoning ? 22 : 0) +
    (c.rentStabilization ? 26 : 0);

  const housingPressurePct = clamp(Math.round(baseLvPressure + traitHousingCost - relief), 0, 100);
  const commuterDemandMult = Number(clamp(1 + commuterBonus, 1, 1.25).toFixed(2));

  return { traits, housingPressurePct, commuterDemandMult };
}

export interface EmergentTraitEffects {
  landValueDelta: number;
  tourismMultBonus: number;
  staffingBonus: number;
  officeGoldBonus: number;
  freightBonus: number;
  cultureMood: number;
  funMood: number;
  airMood: number;
}

export function emergentTraitEffects(traits: readonly EmergentDistrictTrait[] | undefined): EmergentTraitEffects {
  const out: EmergentTraitEffects = {
    landValueDelta: 0,
    tourismMultBonus: 0,
    staffingBonus: 0,
    officeGoldBonus: 0,
    freightBonus: 0,
    cultureMood: 0,
    funMood: 0,
    airMood: 0,
  };
  if (!traits || traits.length === 0) return out;
  for (const tr of traits) {
    switch (tr.id) {
      case 'historic_quarter':
        out.landValueDelta += 4;
        out.tourismMultBonus += 0.12;
        out.cultureMood += 4;
        break;
      case 'tech_hub':
        out.landValueDelta += 5;
        out.staffingBonus += 0.05;
        out.officeGoldBonus += 0.12;
        break;
      case 'port_district':
        out.landValueDelta -= 2;
        out.freightBonus += 0.14;
        out.airMood -= 2;
        break;
      case 'resort_strip':
        out.landValueDelta += 4;
        out.tourismMultBonus += 0.16;
        out.funMood += 5;
        break;
    }
  }
  return out;
}

export function formatTraitPill(tr: EmergentDistrictTrait): string {
  return `${tr.icon} ${tr.label}`;
}

export function isKnownTraitId(v: unknown): v is EmergentDistrictTraitId {
  return v === 'historic_quarter' || v === 'tech_hub' || v === 'port_district' || v === 'resort_strip';
}
