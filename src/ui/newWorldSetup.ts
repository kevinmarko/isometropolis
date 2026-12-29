import type { WorldOptions } from '../sim/engine.ts';
import type { EraId, WorldClimate } from '../types.ts';

export interface NewWorldSetupState {
  rivals: boolean;
  peaceful: boolean;
  sandbox: boolean;
  startingAge: EraId;
  techTree: boolean;
}

const setupState: NewWorldSetupState = {
  rivals: true,
  peaceful: false,
  sandbox: false,
  startingAge: 1,
  techTree: true,
};

export function getNewWorldSetup(): NewWorldSetupState {
  return { ...setupState };
}

export function setNewWorldSetup(patch: Partial<NewWorldSetupState>): NewWorldSetupState {
  if (typeof patch.rivals === 'boolean') setupState.rivals = patch.rivals;
  if (typeof patch.peaceful === 'boolean') setupState.peaceful = patch.peaceful;
  if (typeof patch.sandbox === 'boolean') setupState.sandbox = patch.sandbox;
  if (typeof patch.techTree === 'boolean') setupState.techTree = patch.techTree;
  if (patch.startingAge === 1 || patch.startingAge === 2 || patch.startingAge === 3) {
    setupState.startingAge = patch.startingAge;
  }
  return getNewWorldSetup();
}

export function toWorldOptions(
  setup: NewWorldSetupState,
  extras: Omit<WorldOptions, 'rivals' | 'peaceful' | 'sandbox' | 'startingAge' | 'techTreeEnabled'> = {}
): WorldOptions {
  return {
    ...extras,
    rivals: setup.rivals,
    peaceful: setup.peaceful,
    sandbox: setup.sandbox,
    startingAge: setup.startingAge,
    techTreeEnabled: setup.techTree,
  };
}

export function formatSetupSummary(setup: NewWorldSetupState, climate?: WorldClimate): string {
  const parts: string[] = [
    setup.rivals ? '3 Rival Realms' : 'Solo City Builder (1 Civ)',
  ];
  if (setup.peaceful) parts.push('Peaceful (No Raids)');
  if (setup.sandbox) parts.push('Sandbox · Unlimited Funds');
  if (!setup.sandbox && setup.startingAge < 3) {
    parts.push(setup.techTree ? 'Civic Tech Tree' : 'Standard Age Unlocks');
  } else if (setup.techTree && setup.sandbox) {
    parts.push('Tech Tree (inactive in Sandbox)');
  }
  parts.push(
    setup.startingAge === 3
      ? 'Age III · Metropolis'
      : setup.startingAge === 2
        ? 'Age II · Kingdoms'
        : 'Age I · Dawn'
  );
  if (climate) {
    const cName =
      climate === 'mediterranean'
        ? 'Mediterranean'
        : climate === 'tropical'
          ? 'Tropical'
          : climate === 'nordic'
            ? 'Nordic / Alpine'
            : climate === 'arid'
              ? 'Arid Desert'
              : 'Temperate';
    parts.push(`${cName} Biome`);
  }
  return parts.join(' · ');
}

const AGE_LABELS: ReadonlyArray<{ age: EraId; label: string; title: string }> = [
  { age: 1, label: 'I · Dawn', title: 'Start in Age I: Dawn (villages, farms, dirt tracks)' },
  { age: 2, label: 'II · Kingdoms', title: 'Start in Age II: Kingdoms (townhouses, cobble roads, stone walls)' },
  { age: 3, label: 'III · Metropolis', title: 'Start in Age III: Metropolis (modern avenues, transit, high-rises)' },
];

export function renderPlayModePickerHtml(
  idPrefix: string,
  setup: NewWorldSetupState,
  opts: { compact?: boolean } = {}
): string {
  const solo = !setup.rivals;
  const wrapCls = opts.compact ? 'play-mode-picker play-mode-picker--compact' : 'play-mode-picker';
  return `<div class="${wrapCls}" data-play-mode-picker="${idPrefix}">
    <div class="play-mode-cards" role="radiogroup" aria-label="Play Mode">
      <button type="button" class="play-mode-card" role="radio" data-pm-mode="solo" aria-checked="${solo ? 'true' : 'false'}" title="Pure city-building: your civilization alone, zero AI rivals">
        <span class="play-mode-card-title">🏙️ Solo City Builder</span>
        <span class="play-mode-card-sub">1 Civ · No AI · Pure city-building</span>
      </button>
      <button type="button" class="play-mode-card" role="radio" data-pm-mode="rivals" aria-checked="${!solo ? 'true' : 'false'}" title="Compete, trade, or ally with Solaris, Azurea &amp; Sylvan">
        <span class="play-mode-card-title">⚔️ 3 Rival Realms</span>
        <span class="play-mode-card-sub">You + 2 AI Realms · Trade &amp; diplomacy</span>
      </button>
    </div>
    <div class="play-mode-options-row">
      <div class="play-mode-toggles">
        <button type="button" class="play-mode-pill" data-pm-peaceful aria-pressed="${setup.peaceful ? 'true' : 'false'}" title="Disable barbarian raids, scout alerts, and AI wars on your city">
          🕊️ Peaceful (No Raids)
        </button>
        <button type="button" class="play-mode-pill" data-pm-sandbox aria-pressed="${setup.sandbox ? 'true' : 'false'}" title="Unlimited Gold, Wood, Stone, Faith &amp; era unlocks from tick 1">
          ♾️ Sandbox / Unlimited Funds
        </button>
        <button type="button" class="play-mode-pill" data-pm-techtree aria-pressed="${setup.techTree ? 'true' : 'false'}" title="Earn Development Points from milestones, population &amp; ages to rush specialized buildings early">
          🌳 Civic Tech Tree
        </button>
      </div>
      <div class="play-mode-age-group" role="group" aria-label="Starting Age">
        <span class="play-mode-age-label">Starting Age</span>
        <div class="play-mode-age-pills">
          ${AGE_LABELS.map(
            (a) =>
              `<button type="button" class="play-mode-age-btn" data-pm-age="${a.age}" aria-pressed="${setup.startingAge === a.age ? 'true' : 'false'}" title="${a.title}">${a.label}</button>`
          ).join('')}
        </div>
      </div>
    </div>
    <div class="play-mode-summary" data-pm-summary>
      Ready: <strong>${formatSetupSummary(setup)}</strong>
    </div>
  </div>`;
}

export function syncPlayModePickerDom(root: ParentNode, idPrefix: string, setup: NewWorldSetupState): void {
  if (typeof root.querySelector !== 'function') return;
  const host = root.querySelector(`[data-play-mode-picker="${idPrefix}"]`);
  if (!host) return;
  const solo = !setup.rivals;
  host.querySelector('[data-pm-mode="solo"]')?.setAttribute('aria-checked', solo ? 'true' : 'false');
  host.querySelector('[data-pm-mode="rivals"]')?.setAttribute('aria-checked', !solo ? 'true' : 'false');
  host.querySelector('[data-pm-peaceful]')?.setAttribute('aria-pressed', setup.peaceful ? 'true' : 'false');
  host.querySelector('[data-pm-sandbox]')?.setAttribute('aria-pressed', setup.sandbox ? 'true' : 'false');
  host.querySelector('[data-pm-techtree]')?.setAttribute('aria-pressed', setup.techTree ? 'true' : 'false');
  host.querySelectorAll<HTMLButtonElement>('[data-pm-age]').forEach((btn) => {
    btn.setAttribute('aria-pressed', Number(btn.dataset.pmAge) === setup.startingAge ? 'true' : 'false');
  });
  const summaryEl = host.querySelector('[data-pm-summary]');
  if (summaryEl) {
    summaryEl.innerHTML = `Ready: <strong>${formatSetupSummary(setup)}</strong>`;
  }
}

export function wirePlayModePicker(
  root: ParentNode,
  idPrefix: string,
  onChange?: (setup: NewWorldSetupState) => void
): void {
  if (typeof root.querySelector !== 'function') return;
  const host = root.querySelector(`[data-play-mode-picker="${idPrefix}"]`);
  if (!host) return;

  const commit = (patch: Partial<NewWorldSetupState>): void => {
    const next = setNewWorldSetup(patch);
    syncPlayModePickerDom(root, idPrefix, next);
    onChange?.(next);
  };

  host.querySelector('[data-pm-mode="solo"]')?.addEventListener('click', () => commit({ rivals: false }));
  host.querySelector('[data-pm-mode="rivals"]')?.addEventListener('click', () => commit({ rivals: true }));
  host.querySelector('[data-pm-peaceful]')?.addEventListener('click', () => {
    commit({ peaceful: !getNewWorldSetup().peaceful });
  });
  host.querySelector('[data-pm-sandbox]')?.addEventListener('click', () => {
    commit({ sandbox: !getNewWorldSetup().sandbox });
  });
  host.querySelector('[data-pm-techtree]')?.addEventListener('click', () => {
    commit({ techTree: !getNewWorldSetup().techTree });
  });
  host.querySelectorAll<HTMLButtonElement>('[data-pm-age]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const age = Number(btn.dataset.pmAge);
      if (age === 1 || age === 2 || age === 3) commit({ startingAge: age });
    });
  });
}
