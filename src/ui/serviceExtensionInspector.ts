/**
 * Inspector card for modular service building extensions (Ambulance Bay, Medical Research Wing,
 * Hospital Helipad, School Sports Field, Library Annex, Fire Engine Bay, Hazmat Unit, Waste Sorting Plant)
 * and their parent service buildings (Hospital, Neighborhood Clinic, School, High School, Fire Station, Landfill).
 */
import { MAX_ERA, STRUCTURE_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import type { WorldState } from '../sim/engine.ts';
import {
  EXT_LINK_GAP,
  SERVICE_EXTENSION_DEFS,
  findExtensionsForStation,
  findParentForExtension,
  getExtensionsForParentType,
  getStationExtensionBonus,
  isExtensibleService,
  isServiceExtension,
  type ServiceExtensionBonus,
  type ServiceExtensionBonusSpec,
  type ServiceExtensionType,
} from '../sim/serviceExtensions.ts';
import type { EraId, StructureType, Tile } from '../types.ts';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function resolvePrimary(tiles: Tile[][], tile: Tile): Tile {
  if (!tile.multiTileOrigin) return tile;
  return tiles[tile.multiTileOrigin.y]?.[tile.multiTileOrigin.x] ?? tile;
}

function formatParentList(parents: readonly StructureType[]): string {
  const labels = parents.map((p) => STRUCTURE_DEFS[p]?.label ?? p.replace(/_/g, ' '));
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} or ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')}, or ${labels[labels.length - 1]}`;
}

function formatFullCost(gold: number, wood: number, stone: number): string {
  const parts: string[] = [];
  if (gold > 0) parts.push(`${gold} gold`);
  if (wood > 0) parts.push(`${wood} wood`);
  if (stone > 0) parts.push(`${stone} stone`);
  return parts.length > 0 ? parts.join(', ') : 'free';
}

function formatCompactCost(gold: number, wood: number, stone: number): string {
  const parts: string[] = [];
  if (gold > 0) parts.push(`${gold}g`);
  if (wood > 0) parts.push(`${wood}w`);
  if (stone > 0) parts.push(`${stone}s`);
  return parts.length > 0 ? parts.join(' ') : 'Free';
}

function collectBonusChips(
  spec: Pick<
    ServiceExtensionBonusSpec,
    | 'extraVehicles'
    | 'capacityMultAdd'
    | 'radiusAdd'
    | 'eduPeakAdd'
    | 'landValueAdd'
    | 'lorePerTick'
    | 'healthCeilingAdd'
    | 'dispatchRangeAdd'
    | 'driveSpeedMultAdd'
    | 'indFireWorkMult'
    | 'indFireDamageMult'
    | 'enablesRecycleStamp'
    | 'recycleDivertFrac'
    | 'landfillNuisanceMult'
  >,
  parentStructure: StructureType,
  capabilities: readonly string[]
): string[] {
  const chips: string[] = [];
  if ((spec.extraVehicles ?? 0) > 0) {
    const n = spec.extraVehicles!;
    const unitLabel = parentStructure === 'fire_station' ? 'Fire Engine' : 'Ambulance';
    chips.push(`+${n} ${unitLabel}${n === 1 ? '' : 's'}`);
  }
  if ((spec.capacityMultAdd ?? 0) > 0) {
    chips.push(`+${Math.round(spec.capacityMultAdd! * 100)}% Capacity`);
  }
  if ((spec.radiusAdd ?? 0) > 0) {
    chips.push(`+${spec.radiusAdd} Radius`);
  }
  if ((spec.eduPeakAdd ?? 0) > 0) {
    chips.push(`+${spec.eduPeakAdd} Education`);
  }
  if ((spec.landValueAdd ?? 0) > 0) {
    chips.push(`+${spec.landValueAdd} Land Value`);
  }
  if ((spec.lorePerTick ?? 0) > 0) {
    chips.push(`+${spec.lorePerTick} Lore/t`);
  }
  if ((spec.healthCeilingAdd ?? 0) > 0) {
    chips.push(`+${spec.healthCeilingAdd} Health Cap`);
  }
  if ((spec.dispatchRangeAdd ?? 0) > 0) {
    chips.push(`+${spec.dispatchRangeAdd} Reach`);
  }
  if ((spec.driveSpeedMultAdd ?? 0) > 0) {
    chips.push(`+${Math.round(spec.driveSpeedMultAdd! * 100)}% Speed`);
  }
  if (capabilities.includes('helipad')) {
    chips.push('Helipad Active');
  }
  if (capabilities.includes('hazmat') || (spec.indFireWorkMult ?? 1) > 1) {
    chips.push(`${(spec.indFireWorkMult ?? 1).toFixed(1)}× Ind. Fire Speed`);
  }
  if ((spec.indFireDamageMult ?? 1) < 1) {
    chips.push(`-${Math.round((1 - spec.indFireDamageMult!) * 100)}% Ind. Damage`);
  }
  if (spec.enablesRecycleStamp) {
    chips.push('Recycling Active');
  }
  if ((spec.recycleDivertFrac ?? 0) > 0) {
    chips.push(`-${Math.round(spec.recycleDivertFrac! * 100)}% Diverted`);
  }
  if ((spec.landfillNuisanceMult ?? 1) < 1) {
    chips.push(`-${Math.round((1 - spec.landfillNuisanceMult!) * 100)}% Nuisance`);
  }
  return chips;
}

function bonusChipsFromActive(bonus: ServiceExtensionBonus): string[] {
  return collectBonusChips(bonus, bonus.parentTile.structure, bonus.capabilities);
}

/**
 * Renders the modular service extension inspector card for an extensible parent station
 * or an attached/unlinked extension building. Returns '' for all other tiles.
 */
export function renderServiceExtensionCard(state: WorldState, tile: Tile | null): string {
  if (!tile) return '';
  const primary = resolvePrimary(state.tiles, tile);

  if (isServiceExtension(primary.structure)) {
    const extType: ServiceExtensionType = primary.structure;
    const def = SERVICE_EXTENSION_DEFS[extType];
    const toolDef = TOOL_DEFS[def.toolId];
    const parent = findParentForExtension(state.tiles, primary);
    const neededParents = formatParentList(def.parents);

    if (!parent) {
      return `<div class="svc-ext-card" data-svc-ext-role="extension" data-svc-ext-linked="false">
        <div class="svc-ext-head">
          <span class="svc-ext-title">${esc(toolDef.icon)} ${esc(def.label)}</span>
          <span class="svc-ext-count">Unlinked</span>
        </div>
        <div class="svc-ext-warn">⚠️ Needs a matching ${esc(neededParents)} within ${EXT_LINK_GAP} tiles to operate.</div>
        <div class="svc-ext-summary">${esc(def.summary)}</div>
      </div>`;
    }

    const parentLabel = STRUCTURE_DEFS[parent.structure]?.label ?? parent.structure.replace(/_/g, ' ');
    const chips = collectBonusChips(
      def.bonuses,
      parent.structure,
      def.bonuses.capability ? [def.bonuses.capability] : []
    );
    const extPending = primary.buildProgress < 80;
    const parentPending = parent.buildProgress < 80;
    const statusNote = extPending
      ? 'Still under construction — bonuses start once built.'
      : parentPending
        ? `${parentLabel} is still under construction — bonuses start once both are built.`
        : '';

    return `<div class="svc-ext-card" data-svc-ext-role="extension" data-svc-ext-linked="true">
      <div class="svc-ext-head">
        <span class="svc-ext-title">${esc(toolDef.icon)} ${esc(def.label)}</span>
        <span class="svc-ext-count">${extPending || parentPending ? 'Pending' : 'Linked'}</span>
      </div>
      <div class="svc-ext-parent">Attached to <strong>${esc(parentLabel)}</strong> (${parent.x}, ${parent.y})</div>
      ${statusNote ? `<div class="svc-ext-warn">${esc(statusNote)}</div>` : ''}
      ${
        chips.length > 0
          ? `<div class="svc-ext-chips">${chips.map((c) => `<span class="svc-ext-chip">${esc(c)}</span>`).join('')}</div>`
          : ''
      }
      <div class="svc-ext-summary">${esc(def.summary)}</div>
    </div>`;
  }

  if (!isExtensibleService(primary.structure)) return '';

  const compatible = getExtensionsForParentType(primary.structure);
  if (compatible.length === 0) return '';

  const attached = findExtensionsForStation(state.tiles, primary);
  const attachedByType = new Map<ServiceExtensionType, number>();
  for (const ext of attached) {
    const extPrimary = resolvePrimary(state.tiles, ext);
    if (!isServiceExtension(extPrimary.structure)) continue;
    attachedByType.set(extPrimary.structure, (attachedByType.get(extPrimary.structure) ?? 0) + 1);
  }

  const maxTotal = compatible.reduce((sum, def) => sum + def.maxPerParent, 0);
  const bonus = getStationExtensionBonus(state, primary);
  const chips = bonus ? bonusChipsFromActive(bonus) : [];
  const activeCount = bonus ? bonus.extensions.length : 0;
  const pendingCount = Math.max(0, attached.length - activeCount);

  const isPlayerOwned = primary.ownerCivId === state.chosenCivId;
  const effectiveEra: EraId = state.infiniteMana ? MAX_ERA : state.getChosenCiv().era;

  const rowsHtml = compatible
    .map((def) => {
      const toolDef = TOOL_DEFS[def.toolId];
      const count = attachedByType.get(def.type) ?? 0;
      const atMax = count >= def.maxPerParent;
      const eraLocked = effectiveEra < def.minEra;
      const disabled = !isPlayerOwned || atMax || eraLocked;
      const fullCost = formatFullCost(toolDef.goldCost, toolDef.woodCost, toolDef.stoneCost);
      const btnTitle = !isPlayerOwned
        ? 'You can only add extensions to your own buildings.'
        : atMax
          ? `Maximum ${def.maxPerParent} ${def.label}${def.maxPerParent === 1 ? '' : 's'} already attached.`
          : eraLocked
            ? `Unlocks in Age ${def.minEra}. ${def.summary}`
            : `Place ${def.label} (${def.w}×${def.h}, ${fullCost}) within ${EXT_LINK_GAP} tiles. ${def.summary}`;

      const compactCost = formatCompactCost(toolDef.goldCost, toolDef.woodCost, toolDef.stoneCost);
      const btnLabel = atMax
        ? 'Full'
        : eraLocked
          ? `Age ${def.minEra}`
          : `＋ Place · ${compactCost}`;

      return `<div class="svc-ext-row">
        <div class="svc-ext-row-info">
          <span class="svc-ext-label">${esc(toolDef.icon)} ${esc(def.label)}</span>
          <span class="svc-ext-slots">${count} / ${def.maxPerParent} attached · ${def.w}×${def.h}</span>
        </div>
        <button type="button" class="mini-btn svc-ext-add-btn" data-smart-tool="${def.toolId}"${disabled ? ' disabled' : ''} title="${esc(btnTitle)}">${esc(btnLabel)}</button>
      </div>`;
    })
    .join('');

  return `<div class="svc-ext-card" data-svc-ext-role="parent" data-svc-ext-count="${attached.length}">
    <div class="svc-ext-head">
      <span class="svc-ext-title">🧩 Service Extensions</span>
      <span class="svc-ext-count">${attached.length} / ${maxTotal} attached</span>
    </div>
    ${
      chips.length > 0
        ? `<div class="svc-ext-chips">${chips.map((c) => `<span class="svc-ext-chip">${esc(c)}</span>`).join('')}</div>`
        : ''
    }
    ${
      pendingCount > 0 && bonus !== null
        ? `<div class="svc-ext-summary">${pendingCount} attached extension${pendingCount === 1 ? ' is' : 's are'} still under construction or offline.</div>`
        : attached.length > 0 && bonus === null
          ? `<div class="svc-ext-summary">Bonuses apply once this building and its attached extensions are finished.</div>`
          : ''
    }
    <div class="svc-ext-list">${rowsHtml}</div>
  </div>`;
}
