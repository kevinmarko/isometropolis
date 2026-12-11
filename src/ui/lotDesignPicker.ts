/**
 * "Pick…" in the Living Inspector: a small dialog listing the designs this lot can take. Choosing one sets the lot's
 * architecture seed to the first seed that draws it (render3d/buildings/designCatalog.ts `lotDesignOptions`), through
 * `WorldState.setLotDesignSeed`, so it costs the same as a Reroll and is saved and undoable the same way.
 */
import { tileStyleEra } from '../render/styleEra.ts';
import { describeLotDesign, lotDesignOptions } from '../render3d/buildings/designCatalog.ts';
import { effectiveDesignSeed } from '../sim/designSeed.ts';
import { getMultiTileSize } from '../sim/constants.ts';
import { LOT_DESIGN_COST, type WorldState } from '../sim/engine.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let dlg: HTMLDialogElement | null = null;

function ensureDialog(): HTMLDialogElement {
  if (dlg && document.body.contains(dlg)) return dlg;
  dlg = document.createElement('dialog');
  dlg.id = 'lot-design-dialog';
  dlg.className = 'lot-design-dialog';
  dlg.setAttribute('aria-labelledby', 'lot-design-title');
  dlg.setAttribute('closedby', 'any');
  document.body.appendChild(dlg);
  return dlg;
}

/** Opens the picker for the finished building at (x, y). `onChange` runs after a design is applied (to refresh the inspector). */
export function openLotDesignPicker(state: WorldState, x: number, y: number, onChange: () => void): void {
  const t = state.tiles[y]?.[x];
  if (!t) return;
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : y;
  const origin = state.tiles[oy]?.[ox];
  if (!origin) return;
  const sz = getMultiTileSize(origin);
  const civ = state.getCiv(origin.ownerCivId);
  const era = tileStyleEra(origin.structureEra || civ?.era || 1, ox, oy);
  const district = origin.districtId != null ? state.districts.find((d) => d.id === origin.districtId) : undefined;
  const theme = district?.archTheme ?? 'auto_era';
  const options = lotDesignOptions(origin.structure, state.tiles, ox, oy, sz.w, sz.h, era, origin.level, theme);
  const current = effectiveDesignSeed(origin);
  const currentDesign = describeLotDesign(origin.structure, state.tiles, ox, oy, sz.w, sz.h, era, origin.level, theme, current);
  const currentLabel = currentDesign?.label ?? null;
  const d = ensureDialog();
  const rows = options
    .map((o) => {
      const isCur = currentLabel ? o.label === currentLabel : o.seed === current;
      return `<li><button type="submit" name="seed" value="${o.seed}"${isCur ? ' aria-current="true" disabled' : ''}>
          <span class="ld-name">${esc(o.label)}</span><span class="ld-detail">${esc(o.detail)}</span>${isCur ? '<span class="ld-now">current</span>' : ''}
        </button></li>`;
    })
    .join('');
  d.innerHTML = `<form method="dialog">
    <h2 id="lot-design-title">Pick Architecture</h2>
    <p class="ld-note">${options.length > 0 ? `${options.length} designs fit this lot. Changing costs ${LOT_DESIGN_COST}🪙 (free with Infinite Mana).` : 'This building has one fixed look, so there is nothing to pick.'}</p>
    <ul class="ld-list">${rows}</ul>
    <div class="ld-foot"><button type="submit" value="" autofocus>Close</button></div>
  </form>`;
  d.onclose = () => {
    const seed = d.returnValue;
    d.returnValue = '';
    if (seed === '') return; // dismissed without choosing
    const res = state.setLotDesignSeed(ox, oy, Number(seed));
    if (!res.ok && res.reason) state.addChronicle(res.reason, 'warn', { x: ox, y: oy });
    onChange();
  };
  d.showModal();
}
