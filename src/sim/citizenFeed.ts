/**
 * City Pulse: Chirper-style clickable citizen social feed grounded in live city tiles.
 * Pure & deterministic (never calls ctx.rng(), reads only paceYear).
 */
import type { CitizenPost, WorldContext } from '../types.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { isRoadPassable } from './maritime.ts';
import { isCoastalLowlandTile, isTileProtectedFromSeaLevel, SEA_LEVEL_ADVISORY_CM } from './seaLevel.ts';

const HANDLES = [
  '@maya_commutes',
  '@carlos_builds',
  '@priya_parks',
  '@leo_harbor',
  '@nina_civic',
  '@sam_trades',
  '@tara_green',
  '@owen_transit',
] as const;

const AVATARS = ['🚆', '🏗️', '🌳', '⛵', '🏛️', '🛍️', '🌿', '🚲'] as const;

function pickPersona(seed: number): { handle: string; avatar: string } {
  const idx = Math.abs(seed | 0) % HANDLES.length;
  return { handle: HANDLES[idx], avatar: AVATARS[idx] };
}

export function generateCitizenFeed(ctx: WorldContext): CitizenPost[] {
  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (!chosen || !chosen.isAlive) return [];

  const paceYear = Math.max(1, Math.floor(ctx.paceYear || 1));
  const posts: CitizenPost[] = [];
  const tiles = ctx.tiles;
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;

  let jamTile: { x: number; y: number } | undefined;
  let jamScore = 0;
  let campTile: { x: number; y: number } | undefined;
  let parkTile: { x: number; y: number } | undefined;
  let landmarkTile: { x: number; y: number; label: string } | undefined;
  let coastTile: { x: number; y: number } | undefined;
  let homeTile: { x: number; y: number } | undefined;

  const seaCm = ctx.seaLevelCm ?? 0;
  const checkSeaLevel = isCrisisEnabled(ctx, 'disasters') && seaCm >= SEA_LEVEL_ADVISORY_CM;

  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (t.ownerCivId !== chosen.id) continue;
      const tl = t.trafficLoad ?? 0;
      if (isRoadPassable(t) && tl > 70 && tl > jamScore) {
        jamScore = tl;
        jamTile = { x, y };
      }
      if (!campTile && t.hasEncampment) {
        campTile = { x, y };
      }
      if (!parkTile && (t.structure === 'park' || t.structure === 'botanical_dome')) {
        parkTile = { x, y };
      }
      if (!landmarkTile && (t.structure === 'mayors_statue' || t.structure === 'mayors_manor')) {
        landmarkTile = {
          x,
          y,
          label: t.structure === 'mayors_statue' ? "Mayor's Statue" : "Mayor's Manor",
        };
      }
      if (!homeTile && (t.structure === 'house' || t.structure === 'apartment' || t.structure === 'townhouse')) {
        homeTile = { x, y };
      }
      if (!coastTile && checkSeaLevel && isCoastalLowlandTile(tiles, t)) {
        if (!isTileProtectedFromSeaLevel(tiles, t)) coastTile = { x, y };
      }
    }
  }

  // 1. Live incident
  const liveInc = ctx.incidents?.find((i) => i.civId === chosen.id && i.phase !== 'resolved');
  if (liveInc) {
    const p = pickPersona(liveInc.x + liveInc.y * 7);
    posts.push({
      id: `inc-${liveInc.id}`,
      ...p,
      tag: '#Alert',
      text: `Sirens near (${liveInc.x}, ${liveInc.y}) — hoping emergency crews arrive quickly!`,
      mood: 'concern',
      tile: { x: liveInc.x, y: liveInc.y },
      paceYear,
    });
  }

  // 2. Traffic bottleneck
  if (jamTile) {
    const p = pickPersona(jamTile.x * 3 + jamTile.y);
    posts.push({
      id: `jam-${jamTile.x}-${jamTile.y}`,
      ...p,
      tag: '#Transit',
      text: `Gridlock again at (${jamTile.x}, ${jamTile.y}) — bus routes or parallel avenues would save our commute!`,
      mood: 'concern',
      tile: jamTile,
      paceYear,
    });
  }

  // 3. Homelessness encampment
  const unshelteredCount = chosen.homelessnessReport
    ? Math.max(0, chosen.homelessnessReport.homelessCount - chosen.homelessnessReport.shelteredCount)
    : 0;
  if (campTile || unshelteredCount >= 15) {
    const p = pickPersona((campTile?.x ?? 5) + 11);
    const focus = campTile ?? chosen.capital ?? homeTile;
    posts.push({
      id: `housing-${chosen.homelessnessReport?.homelessCount ?? 1}`,
      ...p,
      tag: '#Housing',
      text: campTile
        ? `More neighbors pitching tents around (${campTile.x}, ${campTile.y}). We need a Homeless Shelter & Inclusionary Zoning.`
        : `Rents are climbing fast — voters want affordable housing and shelters.`,
      mood: 'concern',
      tile: focus ?? undefined,
      paceYear,
    });
  }

  // 4. Deathcare strain
  if (chosen.deathcareReport && chosen.deathcareReport.status !== 'healthy') {
    const p = pickPersona(23);
    const dr = chosen.deathcareReport;
    const deathText =
      dr.cemeteryCapacity === 0
        ? `Uncollected deceased are piling up (${dr.pendingDeceased} pending) — build a Cemetery or Crematorium.`
        : `Cemetery capacity is strained (${dr.cemeteryUsed}/${dr.cemeteryCapacity} plots) — time for a new Cemetery or Crematorium.`;
    posts.push({
      id: `deathcare-${dr.status}`,
      ...p,
      tag: '#Deathcare',
      text: deathText,
      mood: 'concern',
      tile: homeTile ?? chosen.capital ?? undefined,
      paceYear,
    });
  }

  // 5. Rising sea level coastal concern
  if (coastTile && ctx.seaLevelReport) {
    const p = pickPersona(coastTile.x + 31);
    posts.push({
      id: `sealevel-${Math.round(ctx.seaLevelReport.seaLevelCm)}`,
      ...p,
      tag: '#Climate',
      text: `Tides are +${ctx.seaLevelReport.seaLevelCm.toFixed(0)} cm along the shore at (${coastTile.x}, ${coastTile.y})! Seawalls & clean energy will keep our basements dry.`,
      mood: 'concern',
      tile: coastTile,
      paceYear,
    });
  }

  // 6. Mayor mandate / landmark celebration
  if (landmarkTile) {
    const p = pickPersona(landmarkTile.x * 5 + 3);
    posts.push({
      id: `landmark-${landmarkTile.x}-${landmarkTile.y}`,
      ...p,
      tag: '#CityPride',
      text: `The new ${landmarkTile.label} at (${landmarkTile.x}, ${landmarkTile.y}) looks iconic at dusk!`,
      mood: 'positive',
      tile: landmarkTile,
      paceYear,
    });
  } else if (chosen.mayorReport?.challenger) {
    const ch = chosen.mayorReport.challenger;
    const p = pickPersona(23);
    posts.push({
      id: `challenger-${ch.spawnedPaceYear}`,
      ...p,
      tag: '#Election',
      text: `${ch.name} (${ch.title}) is rallying voters over ${ch.grievance}.`,
      mood: 'concern',
      tile: chosen.capital ?? undefined,
      paceYear,
    });
  } else if (chosen.mayorReport && chosen.mayorReport.termStatus === 'mandate') {
    const p = pickPersona(19);
    posts.push({
      id: `mandate-${chosen.mayorReport.electionsWon}`,
      ...p,
      tag: '#Election',
      text: `City Hall just earned a fresh electoral mandate (${chosen.mayorReport.approval}% approval)!`,
      mood: 'positive',
      tile: chosen.capital ?? undefined,
      paceYear,
    });
  }

  // 7. Parks & everyday neighborhood appreciation
  if (parkTile) {
    const p = pickPersona(parkTile.x + parkTile.y + 5);
    posts.push({
      id: `park-${parkTile.x}-${parkTile.y}`,
      ...p,
      tag: '#Parks',
      text: `Morning walk by the greenery at (${parkTile.x}, ${parkTile.y}) beats staying indoors.`,
      mood: 'positive',
      tile: parkTile,
      paceYear,
    });
  }

  if (posts.length === 0) {
    const cap = chosen.capital ?? homeTile ?? { x: Math.floor(w / 2), y: Math.floor(h / 2) };
    const p = pickPersona(chosen.population + paceYear);
    posts.push({
      id: `calm-${paceYear}`,
      ...p,
      tag: '#TownSquare',
      text: `Quiet afternoon in ${chosen.name} — excited to see what neighborhood grows next!`,
      mood: 'neutral',
      tile: cap,
      paceYear,
    });
  }

  return posts.slice(0, 8);
}
