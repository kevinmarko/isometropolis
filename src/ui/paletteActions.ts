/**
 * What the Ctrl+K palette finds besides tools: map layers, windows, studios and view switches. Running one clicks the
 * button that already does it, so nothing here knows how a window is opened.
 */
import { OVERLAY_DEFS } from '../sim/constants.ts';
import { searchTools, type ToolSearchHit } from '../sim/smartTools.ts';
import type { EraId, OverlayMode } from '../types.ts';

export interface PaletteAction {
  id: string;
  kind: 'overlay' | 'studio' | 'dialog' | 'command';
  label: string;
  /** What its button calls it, where the label says it differently: searched as a name, like the label. */
  buttonName?: string;
  icon: string;
  keywords: readonly string[];
  hotkey?: string;
  /** The id of the element in index.html that is, or holds, the button to click. */
  openerId: string;
  /** The button inside `openerId`, where it has no id of its own. */
  within?: string;
  /** A tab to click once the window is open. */
  then?: string;
  /** Click even while the button shows as on. */
  always?: boolean;
}

export type PaletteHit = { type: 'tool'; tool: ToolSearchHit } | { type: 'action'; action: PaletteAction };

/** How many tools a search shows. */
const TOOL_LIMIT = 12;

/** Every button of the map's overlay toolbar: id, the name on the button, icon, other words for it. */
const OVERLAYS: ReadonlyArray<readonly [OverlayMode, string, string, readonly string[]]> = [
  ['none', 'Normal view', '🗺️', ['clear', 'off', 'none']],
  ['services', 'Services', '🚓', ['police', 'fire', 'school', 'hospital', 'coverage', 'reach']],
  ['threats', 'Threats', '🔥', ['lava', 'blaze', 'danger']],
  ['utilities', 'Utilities', '🔌', ['power', 'water', 'grid', 'road link']],
  ['network_gaps', 'Gaps', '🚧', ['dead end', 'road access', 'network']],
  ['traffic', 'Traffic', '🚦', ['congestion', 'jam']],
  ['land_value', 'Land value', '💰', ['smog', 'price']],
  ['zoning', 'Zones', '🏘️', ['rci', 'density', 'zoning']],
  ['trade', 'Trade', '🚢', ['routes']],
  ['fertility', 'Fertility', '🌱', ['soil', 'farm']],
  ['resources', 'Resources', '⛏️', ['ore', 'coal', 'oil', 'timber', 'fish']],
  ['noise', 'Noise', '🔊', ['sound', 'acoustic']],
  ['defense', 'Defense', '🛡️', ['high ground', 'war']],
  ['realms', 'Realms', '🏰', ['borders', 'territory']],
  ['faith', 'Faith', '⚡', ['blessings', 'shrines']],
  ['civic', 'Civic', '⚕️', ['health', 'plague', 'irrigation']],
  ['tourism', 'Tourism', '🧳', ['visitors', 'hotels']],
];

const overlayActions: PaletteAction[] = OVERLAYS.map(([id, name, icon, words]) => ({
  id: `overlay:${id}`,
  kind: 'overlay',
  label: id === 'none' ? `${name} (no overlay)` : `${name} overlay`,
  icon,
  keywords: ['map', 'layer', 'show', 'view', ...words],
  hotkey: OVERLAY_DEFS.find((o) => o.id === id)?.shortcut || undefined,
  openerId: 'overlay-toolbar',
  within: `button[data-overlay="${id}"]`,
  // Normal view stays pressed while the line builder shows its transit layer, and clicking it again only clears
  always: id === 'none',
}));

const dialog = (
  id: string,
  label: string,
  icon: string,
  openerId: string,
  keywords: readonly string[],
  extra: Partial<PaletteAction> = {}
): PaletteAction => ({ id, kind: 'dialog', label, icon, keywords, openerId, ...extra });

export const PALETTE_ACTIONS: readonly PaletteAction[] = [
  dialog('budget', 'City budget and taxes', '💰', 'btn-city-hall', ['money', 'finance', 'income', 'loan', 'economy'], {
    then: '.city-hall-tab[data-city-tab="economy"]',
  }),
  dialog('city-hall', 'City Hall', '🏛️', 'btn-city-hall', ['mayor', 'council', 'policy', 'election', 'ordinance']),
  dialog('utilities-report', 'Utilities report', '⚡', 'btn-utilities', ['power', 'water', 'grid', 'sewage', 'trash', 'supply']),
  dialog('trophies', 'Trophies', '🏆', 'btn-trophy-room', ['achievements', 'awards', 'milestones'], {
    buttonName: 'Trophy Room',
  }),
  dialog('pantheon', 'Pantheon', '🛐', 'btn-pantheon', ['patron', 'deity', 'god']),
  dialog('ages', 'Ages', '⏳', 'btn-ages', ['era', 'advance']),
  dialog('oracles', 'Oracles', '🔮', 'btn-oracles', ['prophecy', 'advisor', 'advice']),
  dialog('wrath', 'Wrath', '🌩️', 'btn-miracles', ['miracle', 'disaster', 'smite']),
  dialog('maps', 'Map generator', '🗺️', 'btn-map-generator', ['new map', 'new city', 'new game', 'seed', 'terrain'], {
    buttonName: 'Maps',
  }),
  dialog('world', 'Save or load game', '💾', 'btn-world', ['world', 'new game', 'export', 'import', 'slot']),
  dialog('sky', 'Sky and sound', '🌤️', 'btn-atmosphere', ['audio', 'weather', 'time of day', 'volume', 'night', 'season']),
  dialog('catalog', 'Architecture Catalog', '📚', 'btn-arch-catalog', ['buildings', 'designs', 'styles']),
  dialog('blueprints', 'Blueprints', '📐', 'btn-blueprints', ['stamp', 'copy', 'paste', 'template']),
  dialog('chronicle', 'Chronicle log', '📜', 'btn-chronicle-log', ['history', 'news', 'gazette', 'events']),
  dialog('timelapse', 'Timelapse', '🎞️', 'btn-chronicle-log', ['replay', 'history', 'growth'], {
    then: '#chronicle-tab-timelapse',
  }),
  dialog('trends', 'Trends charts', '📈', 'btn-chronicle-log', ['graph', 'statistics', 'population', 'history'], {
    then: '#chronicle-tab-trends',
  }),
  dialog('pulse', 'City Pulse', '💬', 'btn-citizen-pulse', ['citizens', 'feed', 'mood', 'happiness']),
  {
    id: 'park-studio',
    kind: 'studio',
    label: 'Mini-Park Builder',
    buttonName: 'Mini-Park Builder Minigame',
    icon: '🎡',
    keywords: ['studio', 'theme park', 'amusement', 'rides'],
    openerId: 'btn-flyout-theme-park-studio',
  },
  {
    id: 'coaster-studio',
    kind: 'studio',
    label: 'Roller coaster designer',
    buttonName: 'Custom 3D Coaster Designer',
    icon: '🎢',
    keywords: ['studio', 'track', 'ride'],
    openerId: 'btn-flyout-coaster-designer',
  },
  {
    id: 'follow',
    kind: 'command',
    label: 'Follow-Cam',
    icon: '🎥',
    keywords: ['camera', 'ride along', 'vehicle', 'commute'],
    hotkey: 'Shift+F',
    openerId: 'btn-follow-cam',
  },
  {
    id: 'photo',
    kind: 'command',
    label: 'Photo Mode',
    icon: '📷',
    keywords: ['screenshot', 'postcard', 'picture', 'capture'],
    hotkey: 'Shift+C',
    openerId: 'btn-photo-mode',
  },
  {
    id: 'underground',
    kind: 'command',
    label: 'Underground X-Ray',
    icon: '🕳️',
    keywords: ['xray', 'tunnels', 'pipes', 'mains'],
    hotkey: '\\',
    openerId: 'btn-underground-toggle',
  },
  {
    id: 'master-plan',
    kind: 'command',
    label: 'Master Plan',
    icon: '📝',
    keywords: ['draft', 'preview', 'sketch', 'ghost'],
    hotkey: 'Shift+P',
    openerId: 'btn-draft-plan',
  },
  {
    id: 'shortcuts',
    kind: 'command',
    label: 'Keyboard shortcuts',
    icon: '⌨️',
    keywords: ['keys', 'hotkeys', 'help', 'controls'],
    hotkey: '?',
    openerId: 'btn-shortcuts',
  },
  ...overlayActions,
];

const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Every word of the query starts some word of the text. */
const covers = (text: string, query: readonly string[]): boolean => {
  const have = words(text);
  return query.every((q) => have.some((w) => w.startsWith(q)));
};

/**
 * Tools and actions for what was typed. Tools keep the order the tool search gives them. An action named by the query
 * ("budget", "traffic") goes above tools that only mention the word; one found by a related word goes below the tools.
 */
export function searchPalette(query: string, era: number): PaletteHit[] {
  const tools = query.trim() ? searchTools(query, era as EraId).slice(0, TOOL_LIMIT) : [];
  const toolHits: PaletteHit[] = tools.map((tool) => ({ type: 'tool', tool }));
  const asked = words(query);
  // One letter would match half the game
  if (asked.join('').length < 2) return toolHits;

  const byName = PALETTE_ACTIONS.filter((a) => covers(a.label, asked) || covers(a.buttonName ?? '', asked));
  const related = PALETTE_ACTIONS.filter((a) => !byName.includes(a) && covers(`${a.label} ${a.keywords.join(' ')}`, asked));
  let named = 0;
  while (named < tools.length && covers(tools[named].label, asked)) named++;
  const hit = (action: PaletteAction): PaletteHit => ({ type: 'action', action });
  return [...toolHits.slice(0, named), ...byName.map(hit), ...toolHits.slice(named), ...related.map(hit)];
}

type Clickable = Pick<HTMLElement, 'click' | 'getAttribute' | 'querySelector'>;
export interface ActionPage {
  getElementById(id: string): Clickable | null;
  querySelector(selector: string): Pick<HTMLElement, 'click'> | null;
}

/**
 * Click the action's button. A switch that is already on, or a window already showing, is left alone: the palette only
 * turns things on, and a second click on a shown map layer would step it to its next view (Normal view has none, so it
 * is clicked regardless). False if the button is gone.
 */
export function runPaletteAction(action: PaletteAction, page: ActionPage): boolean {
  const opener = page.getElementById(action.openerId);
  const target = action.within ? (opener?.querySelector(action.within) as Clickable | null) : opener;
  if (!target) return false;
  const on = target.getAttribute('aria-pressed') === 'true' || target.getAttribute('aria-expanded') === 'true';
  if (!on || action.always) target.click();
  if (action.then) page.querySelector(action.then)?.click();
  return true;
}
