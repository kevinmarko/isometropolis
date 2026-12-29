/**
 * Interactive Mayor Petitions & Neighborhood Council Dilemmas.
 *
 * Connects Citizen Life Stories, the Annual Gazette, and District Policies:
 * evaluates districts (or dense residential/commercial neighborhoods when no
 * district is painted yet) and raises reactive petitions with concrete
 * policy/budget/approval trade-offs and a 1-click neighborhood `focusTile`.
 *
 * Strict invariants:
 * - Zero `Math.random()`.
 * - Reads only `ctx.paceYear` and `ctx.totalTicks` (never `ctx.year` / `ctx.month`).
 * - Pure over `ctx` + `civ`; returns `null` when council is busy or on cooldown.
 */
import type {
  CityDistrict,
  CivicDilemma,
  Civilization,
  Coord,
  DistrictPolicyKey,
  Tile,
  WorldContext,
} from '../types.ts';
import { getEffectiveRoadStyle, getStructureZoneCategory } from './constants.ts';
import { pickNeighborhoodPetitioner } from './citizenLifeStory.ts';
import { isCouncilBusy } from './councilQueue.ts';

export const PETITION_INTERVAL_TICKS = 18;
export const PETITION_COOLDOWN_TICKS = 28;
export const PETITION_MIN_POP = 30;
export const PETITION_REPEAT_YEARS = 3;

interface DistrictMetrics {
  districtId: number;
  districtName: string;
  tileCount: number;
  roadCount: number;
  homeCount: number;
  shopCount: number;
  waterfrontCount: number;
  avgTraffic: number;
  avgNoise: number;
  avgPollution: number;
  hasWideRoadNearHomes: boolean;
  focusTile: Coord;
  policies: Partial<Record<DistrictPolicyKey, boolean>>;
}

function isResidential(st: Tile['structure']): boolean {
  return (
    st === 'house' ||
    st === 'townhouse' ||
    st === 'villa' ||
    st === 'apartment' ||
    st === 'shophouse' ||
    st === 'mixed_block' ||
    st === 'mixed_tower' ||
    st === 'loft_apartments' ||
    st === 'eco_arcology'
  );
}

function isCommercial(st: Tile['structure']): boolean {
  const cat = getStructureZoneCategory(st);
  return cat === 'commercial' || cat === 'mixed' || st === 'arcade_pier';
}

function collectDistrictMetrics(ctx: WorldContext, civ: Civilization): DistrictMetrics[] {
  const districts = ctx.districts;
  if (!Array.isArray(districts) || districts.length === 0) return [];
  const byId = new Map<number, CityDistrict>();
  for (const d of districts) {
    if (d && d.civId === civ.id) byId.set(d.id, d);
  }
  if (byId.size === 0) return [];

  const acc = new Map<
    number,
    {
      tiles: number;
      roads: number;
      homes: number;
      shops: number;
      waterfront: number;
      trafficSum: number;
      noiseSum: number;
      pollSum: number;
      sumX: number;
      sumY: number;
      peakTraffic: number;
      peakCoord: Coord | null;
      wideRoadNearHome: boolean;
    }
  >();

  const tiles = ctx.tiles;
  const h = tiles.length;
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    const w = row.length;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (t.ownerCivId !== civ.id || t.districtId == null || !byId.has(t.districtId)) continue;
      let a = acc.get(t.districtId);
      if (!a) {
        a = {
          tiles: 0,
          roads: 0,
          homes: 0,
          shops: 0,
          waterfront: 0,
          trafficSum: 0,
          noiseSum: 0,
          pollSum: 0,
          sumX: 0,
          sumY: 0,
          peakTraffic: -1,
          peakCoord: null,
          wideRoadNearHome: false,
        };
        acc.set(t.districtId, a);
      }
      a.tiles++;
      a.sumX += x;
      a.sumY += y;
      a.pollSum += t.pollution ?? 0;
      a.noiseSum += t.noiseLevel ?? 0;
      if (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'roundabout') {
        a.roads++;
        const tl = t.trafficLoad ?? 0;
        a.trafficSum += tl;
        if (tl > a.peakTraffic) {
          a.peakTraffic = tl;
          a.peakCoord = { x, y };
        }
        const rs = getEffectiveRoadStyle(t);
        if (rs === 'highway' || rs === 'avenue_4lane' || (t.level ?? 1) >= 3) {
          if (
            isResidential(tiles[y - 1]?.[x]?.structure ?? 'none') ||
            isResidential(tiles[y + 1]?.[x]?.structure ?? 'none') ||
            isResidential(tiles[y]?.[x - 1]?.structure ?? 'none') ||
            isResidential(tiles[y]?.[x + 1]?.structure ?? 'none')
          ) {
            a.wideRoadNearHome = true;
          }
        }
      } else if (isResidential(t.structure)) {
        a.homes++;
      } else if (isCommercial(t.structure)) {
        a.shops++;
      }
      if (t.structure === 'shore_boardwalk' || t.structure === 'arcade_pier' || t.structure === 'marina_berth' || t.structure === 'quay') {
        a.waterfront++;
      }
    }
  }

  const out: DistrictMetrics[] = [];
  for (const [id, d] of byId.entries()) {
    const a = acc.get(id);
    if (!a || a.tiles < 3) continue;
    const focusTile = a.peakCoord ?? {
      x: Math.round(a.sumX / a.tiles),
      y: Math.round(a.sumY / a.tiles),
    };
    out.push({
      districtId: id,
      districtName: d.name,
      tileCount: a.tiles,
      roadCount: a.roads,
      homeCount: a.homes,
      shopCount: a.shops,
      waterfrontCount: a.waterfront,
      avgTraffic: a.roads > 0 ? a.trafficSum / a.roads : 0,
      avgNoise: a.noiseSum / a.tiles,
      avgPollution: a.pollSum / a.tiles,
      hasWideRoadNearHomes: a.wideRoadNearHome,
      focusTile,
      policies: d.policies,
    });
  }
  return out;
}

function wasRecentlyResolved(resolvedIds: readonly string[], prefix: string, paceYear: number): boolean {
  for (let i = 0; i < resolvedIds.length; i++) {
    const id = resolvedIds[i];
    if (!id.startsWith(prefix)) continue;
    const m = /_y(\d+)$/.exec(id);
    if (!m) return true;
    const y = Number(m[1]);
    if (Number.isFinite(y) && paceYear - y < PETITION_REPEAT_YEARS) return true;
  }
  return false;
}

function scaleCost(base: number, civ: Civilization): number {
  const factor = Math.max(1, Math.min(3.5, 0.8 + civ.population / 1200));
  return Math.round((base * factor) / 10) * 10;
}

/**
 * Evaluates neighborhood-level Mayor Petitions for the chosen civilization.
 * Returns at most one `CivicDilemma` ready for `raiseCouncilQuestion()`.
 */
export function evaluateNeighborhoodPetition(
  ctx: WorldContext,
  civ: Civilization,
  opts?: { force?: boolean }
): CivicDilemma | null {
  if (!civ.isAlive) return null;
  if (!opts?.force) {
    if (ctx.totalTicks < 10 || ctx.totalTicks % PETITION_INTERVAL_TICKS !== 0) return null;
    if ((ctx.petitionCooldown ?? 0) > 0) return null;
    if (isCouncilBusy(ctx.activeDilemma)) return null;
    if (civ.population < PETITION_MIN_POP) return null;
  }

  const metrics = collectDistrictMetrics(ctx, civ);
  if (metrics.length === 0) return null;

  const resolved = ctx.resolvedDilemmaIds ?? [];
  const paceYear = Math.max(1, Math.floor(ctx.paceYear));
  const seed = (ctx as { worldSeed?: number }).worldSeed ?? 1;

  let bestScore = -Infinity;
  let bestDilemma: CivicDilemma | null = null;
  const consider = (score: number, dilemma: CivicDilemma): void => {
    if (score > bestScore) {
      bestScore = score;
      bestDilemma = dilemma;
    }
  };

  for (const m of metrics) {
    // 1. Residents petitioning for a Pedestrian Core in busy mixed/commercial wards
    const pedPrefix = `petition_pedestrian_core_${m.districtId}_`;
    if (
      !m.policies.pedestrianCore &&
      m.roadCount >= 1 &&
      (m.shopCount >= 1 || m.avgTraffic >= 24) &&
      m.avgTraffic >= 22 &&
      !wasRecentlyResolved(resolved, pedPrefix, paceYear)
    ) {
      const p = pickNeighborhoodPetitioner(seed, m.districtId, m.districtName, paceYear, 'pedestrian_core');
      const fullCost = scaleCost(120, civ);
      const trialCost = scaleCost(45, civ);
      consider(50 + m.avgTraffic, {
        id: `${pedPrefix}y${paceYear}`,
        kind: 'neighborhood_petition',
        title: `Petition: Car-Free Core in ${m.districtName}`,
        description: `${p.name} (${p.role}) delivered ${Math.max(48, Math.round(m.homeCount * 14 + m.shopCount * 18))} signatures: "${p.quote}" Average corridor traffic sits at ${Math.round(m.avgTraffic)}%.`,
        factionId: 'ecologists',
        focusTile: m.focusTile,
        districtId: m.districtId,
        districtName: m.districtName,
        petitionerName: p.name,
        petitionerStory: p.quote,
        gazetteTag: 'Pedestrian Core Petition',
        choices: [
          {
            id: 'approve_pedestrian_core',
            label: 'Approve Pedestrian Core',
            summary: `Enacts Pedestrian Core policy in ${m.districtName} (+12% retail appeal, cleaner air, +8 approval).`,
            goldCost: fullCost,
            districtId: m.districtId,
            enactDistrictPolicy: 'pedestrianCore',
            approvalDelta: 8,
            factionDeltas: { ecologists: 10, commuters: 4, merchants: -3 },
            gazetteOutcome: `${m.districtName} became a car-free Pedestrian Core following ${p.name}'s petition.`,
          },
          {
            id: 'trial_car_free',
            label: 'Fund Weekend Car-Free Trial',
            summary: `Low-cost compromise: pilot plazas and crosswalks (+3 approval, keep vehicle access).`,
            goldCost: trialCost,
            approvalDelta: 3,
            factionDeltas: { ecologists: 4, merchants: 2 },
            gazetteOutcome: `${m.districtName} opened a weekend car-free pilot after residents rallied.`,
          },
          {
            id: 'decline_pedestrian_core',
            label: 'Keep Lanes Open to Cars',
            summary: 'Save treasury now and keep delivery access unrestricted (-5 approval).',
            approvalDelta: -5,
            factionDeltas: { merchants: 5, ecologists: -8, commuters: -3 },
            gazetteOutcome: `City Hall declined the ${m.districtName} pedestrian core petition to preserve traffic lanes.`,
          },
        ],
      });
    }

    // 2. Homeowners opposing highway widening / heavy arterial noise
    const hwyPrefix = `petition_oppose_highway_${m.districtId}_`;
    if (
      !m.policies.cleanAirZone &&
      m.hasWideRoadNearHomes &&
      (m.avgNoise >= 18 || m.avgPollution >= 14 || m.avgTraffic >= 28) &&
      !wasRecentlyResolved(resolved, hwyPrefix, paceYear)
    ) {
      const p = pickNeighborhoodPetitioner(seed, m.districtId, m.districtName, paceYear, 'oppose_highway');
      const cazCost = scaleCost(150, civ);
      const transitCost = scaleCost(200, civ);
      const freightBonus = scaleCost(90, civ);
      consider(58 + m.avgNoise + m.avgPollution * 0.6, {
        id: `${hwyPrefix}y${paceYear}`,
        kind: 'neighborhood_petition',
        title: `Residents Oppose Widening in ${m.districtName}`,
        description: `${p.name} (${p.role}) rallied neighbors beside the wide arterial corridor: "${p.quote}" Local noise sits near ${Math.round(m.avgNoise)} dB.`,
        factionId: 'commuters',
        focusTile: m.focusTile,
        districtId: m.districtId,
        districtName: m.districtName,
        petitionerName: p.name,
        petitionerStory: p.quote,
        gazetteTag: 'Arterial Opposition',
        choices: [
          {
            id: 'enact_clean_air_zone',
            label: 'Enact Clean Air Zone & Barriers',
            summary: `Activates Clean Air Zone & congestion cordon in ${m.districtName} (-50% smog, +9 approval).`,
            goldCost: cazCost,
            districtId: m.districtId,
            enactDistrictPolicy: 'cleanAirZone',
            approvalDelta: 9,
            factionDeltas: { ecologists: 11, commuters: 3, merchants: -5 },
            gazetteOutcome: `City Hall halted widening in ${m.districtName} and enacted a Clean Air Zone.`,
          },
          {
            id: 'fund_free_transit',
            label: 'Offset with Free Local Transit',
            summary: `Enacts Free Local Transit in ${m.districtName} (-25% congestion, +7 approval).`,
            goldCost: transitCost,
            districtId: m.districtId,
            enactDistrictPolicy: 'freeTransitPass',
            approvalDelta: 7,
            factionDeltas: { commuters: 12, ecologists: 6 },
            gazetteOutcome: `${m.districtName} gained Free Local Transit instead of a wider highway.`,
          },
          {
            id: 'back_highway_freight',
            label: 'Prioritize Regional Freight',
            summary: `Accept regional logistics grant (+${freightBonus} gold), angering nearby residents (-8 approval).`,
            goldReward: freightBonus,
            approvalDelta: -8,
            factionDeltas: { merchants: 10, ecologists: -10, commuters: -4 },
            gazetteOutcome: `City Hall backed freight widening over resident protests in ${m.districtName}.`,
          },
        ],
      });
    }

    // 3. Shopkeepers & youth requesting a Night Market
    const nightPrefix = `petition_night_market_${m.districtId}_`;
    if (
      !m.policies.nightlifeZone &&
      (m.shopCount >= 2 || m.waterfrontCount >= 1) &&
      !wasRecentlyResolved(resolved, nightPrefix, paceYear)
    ) {
      const p = pickNeighborhoodPetitioner(seed, m.districtId, m.districtName, paceYear, 'night_market');
      const charterCost = scaleCost(110, civ);
      const popupCost = scaleCost(40, civ);
      consider(40 + m.shopCount * 4 + m.waterfrontCount * 6, {
        id: `${nightPrefix}y${paceYear}`,
        kind: 'neighborhood_petition',
        title: `Night Market Request for ${m.districtName}`,
        description: `${p.name} (${p.role}) pitched lanterns and street-food stalls along the main block: "${p.quote}"`,
        factionId: 'merchants',
        focusTile: m.focusTile,
        districtId: m.districtId,
        districtName: m.districtName,
        petitionerName: p.name,
        petitionerStory: p.quote,
        gazetteTag: 'Night Market Charter',
        choices: [
          {
            id: 'charter_night_market',
            label: 'Charter Permanent Night Market',
            summary: `Enacts Nightlife Quarter policy in ${m.districtName} (+25% venue income, +6 approval).`,
            goldCost: charterCost,
            districtId: m.districtId,
            enactDistrictPolicy: 'nightlifeZone',
            approvalDelta: 6,
            factionDeltas: { merchants: 11, commuters: 3, clergy: -3 },
            gazetteOutcome: `${m.districtName} inaugurated a lantern-lit Night Market charter.`,
          },
          {
            id: 'seasonal_pop_up',
            label: 'Approve Seasonal Pop-Up Stalls',
            summary: 'Light-touch permit with modest buzz and lower noise (+2 approval).',
            goldCost: popupCost,
            approvalDelta: 2,
            factionDeltas: { merchants: 5, clergy: 2 },
            gazetteOutcome: `${m.districtName} launched seasonal night-market pop-up stalls.`,
          },
          {
            id: 'decline_night_market',
            label: 'Keep Quiet-Hours Curfew',
            summary: 'Preserve calm evenings for residents at zero cost (-2 approval, -Merchants).',
            approvalDelta: -2,
            factionDeltas: { clergy: 6, merchants: -7 },
            gazetteOutcome: `City Hall upheld quiet hours and shelved the ${m.districtName} night market.`,
          },
        ],
      });
    }

    // 4. Historic / Eco corridor preservation petition
    const ecoPrefix = `petition_eco_preserve_${m.districtId}_`;
    if (
      !m.policies.ecoDistrict &&
      m.homeCount >= 2 &&
      m.avgPollution >= 10 &&
      !wasRecentlyResolved(resolved, ecoPrefix, paceYear)
    ) {
      const p = pickNeighborhoodPetitioner(seed, m.districtId, m.districtName, paceYear, 'eco_preserve');
      const ecoCost = scaleCost(130, civ);
      consider(38 + m.avgPollution * 1.2, {
        id: `${ecoPrefix}y${paceYear}`,
        kind: 'neighborhood_petition',
        title: `Clean-Air Scrubbers Petition: ${m.districtName}`,
        description: `${p.name} (${p.role}) presented air-quality readings from local rooftops: "${p.quote}"`,
        factionId: 'ecologists',
        focusTile: m.focusTile,
        districtId: m.districtId,
        districtName: m.districtName,
        petitionerName: p.name,
        petitionerStory: p.quote,
        gazetteTag: 'Eco-District Petition',
        choices: [
          {
            id: 'enact_eco_district',
            label: 'Install Eco-District Scrubbers',
            summary: `Enacts Eco-Scrubber Mandate in ${m.districtName} (-45% smog, +6 land value, +7 approval).`,
            goldCost: ecoCost,
            districtId: m.districtId,
            enactDistrictPolicy: 'ecoDistrict',
            approvalDelta: 7,
            factionDeltas: { ecologists: 12, commuters: 4, merchants: -3 },
            gazetteOutcome: `${m.districtName} adopted Eco-District scrubbers after resident air-quality tests.`,
          },
          {
            id: 'defer_eco_district',
            label: 'Defer to Next Budget',
            summary: 'Keep funds in reserve for now (-4 approval).',
            approvalDelta: -4,
            factionDeltas: { merchants: 4, ecologists: -7 },
            gazetteOutcome: `City Hall deferred Eco-District funding in ${m.districtName}.`,
          },
        ],
      });
    }
  }

  return bestDilemma;
}
