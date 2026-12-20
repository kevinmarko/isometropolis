/**
 * The top bar, read from `index.html`, `src/style.css` and `src/ui/panel.css` as text (no DOM): one 48 px row (city name,
 * date and era, speed, resource chips with rates, undo/redo) and three menus (City, World, View) that hold every other
 * control the old four-row bar had. No id is lost or doubled, and the dialog bindings stay on the buttons that moved.
 */
import { beforeAll, describe, expect, it } from 'vitest';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
let html = '';
let styleCss = '';
let panelCss = '';
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  html = fsMod.readFileSync(`${REPO_ROOT}index.html`, 'utf8');
  styleCss = fsMod.readFileSync(`${REPO_ROOT}src/style.css`, 'utf8');
  panelCss = fsMod.readFileSync(`${REPO_ROOT}src/ui/panel.css`, 'utf8');
});

/** Every id in the top bar before the menus (index.html lines 36-190 at the time); none may be lost or doubled. */
const TOPBAR_IDS = [
  'audio-switch',
  'btn-ages',
  'btn-arch-catalog',
  'btn-atmosphere',
  'btn-blueprints',
  'btn-city-hall',
  'btn-follow-cam',
  'btn-map-generator',
  'btn-miracles',
  'btn-oracles',
  'btn-pantheon',
  'btn-photo-mode',
  'btn-redo',
  'btn-underground-toggle',
  'btn-undo',
  'btn-utilities',
  'btn-world',
  'city-name-btn',
  'city-name-label',
  'civ-selector',
  'cycle-switch',
  'hud-date',
  'hud-era-badge',
  'hud-faith',
  'hud-faith-bar',
  'hud-food',
  'hud-food-rate',
  'hud-gold',
  'hud-gold-rate',
  'hud-know',
  'hud-know-rate',
  'hud-patron-chip',
  'hud-pop',
  'hud-stone',
  'hud-stone-rate',
  'hud-wood',
  'hud-wood-rate',
  'mana-switch',
  'oracle-badge',
  'speed-toolbar',
];

const MENUS = ['menu-city', 'menu-world', 'menu-view'];

const count = (hay: string, needle: string): number => hay.split(needle).length - 1;

/** The whole element (opening tag to its matching close tag) that carries `id="<id>"`, nested same-name tags counted. */
function elementHtml(id: string): string {
  const at = html.indexOf(`id="${id}"`);
  expect(at, `#${id} is in index.html`).toBeGreaterThanOrEqual(0);
  const start = html.lastIndexOf('<', at);
  const tag = /^<([a-z0-9-]+)/i.exec(html.slice(start))![1];
  const re = new RegExp(`<${tag}[\\s>]|</${tag}>`, 'gi');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[0].startsWith('</') ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  throw new Error(`#${id} never closes`);
}

/** Just the opening tag of the element with this id. */
function openTag(id: string): string {
  const at = html.indexOf(`id="${id}"`);
  const start = html.lastIndexOf('<', at);
  return html.slice(start, html.indexOf('>', at) + 1);
}

const header = (): string => html.slice(html.indexOf('<header class="top-bar"'), html.indexOf('</header>') + '</header>'.length);

/** CSS rule blocks (selector + body) whose selector list names `.top-bar`. */
function topBarRules(css: string): string[] {
  const out: string[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    if (/\.top-bar(?![\w-])/.test(m[1])) out.push(`${m[1].trim()} { ${m[2].trim()} }`);
  }
  return out;
}

describe('top bar: one row and three menus', () => {
  it('keeps every top-bar id exactly once', () => {
    for (const id of TOPBAR_IDS) expect(count(html, `id="${id}"`), `id="${id}"`).toBe(1);
  });

  it('opens exactly three menus, City, World and View, each a popover with a name', () => {
    const targets = [...header().matchAll(/popovertarget="([^"]+)"/g)].map((m) => m[1]);
    expect(targets).toEqual(MENUS);
    expect([...html.matchAll(/id="(menu-[a-z]+)"/g)].map((m) => m[1]).sort()).toEqual([...MENUS].sort());
    for (const id of MENUS) {
      const tag = openTag(id);
      expect(tag, `#${id} is a popover`).toMatch(/\spopover(="auto")?[\s>]/);
      expect(tag, `#${id} has an aria-label`).toMatch(/aria-label="[^"]+"/);
      expect(header(), `#${id} lives in the top bar`).toContain(`id="${id}"`);
    }
    // The buttons say what they open in plain words.
    for (const [id, word] of [
      ['menu-city', 'City'],
      ['menu-world', 'World'],
      ['menu-view', 'View'],
    ]) {
      const btn = new RegExp(`<button[^>]*popovertarget="${id}"[^>]*>\\s*${word}\\s*<svg[^>]*class="ui-icon"`);
      expect(header(), `the ${word} button`).toMatch(btn);
    }
  });

  it('every popovertarget in the page names a popover that exists', () => {
    for (const m of html.matchAll(/popovertarget="([^"]+)"/g)) {
      expect(count(html, `id="${m[1]}"`), `#${m[1]}`).toBe(1);
      expect(openTag(m[1]), `#${m[1]} is a popover`).toMatch(/\spopover(="[a-z]+")?[\s>]/);
    }
  });

  it('puts the civ selector, patron and the city dialogs in the City menu', () => {
    const menu = elementHtml('menu-city');
    for (const id of ['civ-selector', 'hud-patron-chip', 'btn-city-hall', 'btn-utilities', 'btn-pantheon', 'btn-ages']) {
      expect(menu, `#${id} in the City menu`).toContain(`id="${id}"`);
    }
  });

  it('puts Oracles, Wrath, the map generator and World / Save in the World menu', () => {
    const menu = elementHtml('menu-world');
    for (const id of ['btn-oracles', 'oracle-badge', 'btn-miracles', 'btn-map-generator', 'btn-world']) {
      expect(menu, `#${id} in the World menu`).toContain(`id="${id}"`);
    }
  });

  it('puts the three switches and the view buttons in the View menu, switch markup unchanged', () => {
    const menu = elementHtml('menu-view');
    expect(menu).toContain('<input id="mana-switch" type="checkbox" switch />');
    expect(menu).toContain('<input id="cycle-switch" type="checkbox" switch checked />');
    expect(menu).toContain('<input id="audio-switch" type="checkbox" switch checked />');
    for (const id of ['btn-atmosphere', 'btn-underground-toggle', 'btn-follow-cam', 'btn-arch-catalog', 'btn-blueprints', 'btn-photo-mode']) {
      expect(menu, `#${id} in the View menu`).toContain(`id="${id}"`);
    }
  });

  it('keeps the row controls out of the menus: name, date, era, speed, resources, undo and redo', () => {
    const menus = MENUS.map(elementHtml).join('\n');
    const rowIds = [
      'city-name-btn',
      'hud-date',
      'hud-era-badge',
      'speed-toolbar',
      'hud-faith',
      'hud-food-rate',
      'hud-wood-rate',
      'hud-stone-rate',
      'hud-gold-rate',
      'hud-know-rate',
      'hud-pop',
      'btn-undo',
      'btn-redo',
    ];
    for (const id of rowIds) {
      expect(header(), `#${id} in the top bar`).toContain(`id="${id}"`);
      expect(menus, `#${id} not in a menu`).not.toContain(`id="${id}"`);
    }
    // The era badge sits beside the date.
    const brand = header().slice(header().indexOf('id="hud-date"'));
    expect(brand.indexOf('id="hud-era-badge"')).toBeLessThan(brand.indexOf('id="speed-toolbar"'));
  });

  it('keeps the dialog and popover bindings on the buttons that moved', () => {
    const bindings: Array<[string, string, string]> = [
      ['city-name-btn', 'world-dialog', 'show-modal'],
      ['hud-patron-chip', 'pantheon-dialog', 'show-modal'],
      ['btn-city-hall', 'city-dialog', 'show-modal'],
      ['btn-utilities', 'utilities-dialog', 'show-modal'],
      ['btn-pantheon', 'pantheon-dialog', 'show-modal'],
      ['btn-ages', 'ages-dialog', 'show-modal'],
      ['btn-oracles', 'oracles-dialog', 'show-modal'],
      ['btn-miracles', 'miracles-dialog', 'show-modal'],
      ['btn-map-generator', 'map-gen-dialog', 'show-modal'],
      ['btn-world', 'world-dialog', 'show-modal'],
      ['btn-atmosphere', 'atmosphere-popover', 'toggle-popover'],
    ];
    for (const [id, target, command] of bindings) {
      const tag = openTag(id);
      expect(tag, `#${id} commandfor`).toContain(`commandfor="${target}"`);
      expect(tag, `#${id} command`).toContain(`command="${command}"`);
    }
    expect(openTag('atmosphere-popover')).toMatch(/\spopover[\s>]/);
  });

  it('leaves the rush, season and night pills in the City details block', () => {
    const details = elementHtml('city-details');
    for (const id of ['hud-rush-phase', 'hud-season-mod', 'hud-night-mod', 'growth-rate-badge']) {
      expect(details, `#${id} in #city-details`).toContain(`id="${id}"`);
      expect(header(), `#${id} not in the top bar`).not.toContain(`id="${id}"`);
    }
  });

  it('lays the bar out as one 48 px row that never wraps', () => {
    for (const rule of [...topBarRules(styleCss), ...topBarRules(panelCss)]) {
      expect(rule, 'a .top-bar rule wraps').not.toMatch(/flex-wrap:\s*wrap/);
    }
    const row = topBarRules(panelCss).find((r) => /height:\s*48px/.test(r));
    expect(row, 'panel.css gives the bar a 48 px height').toBeTruthy();
    expect(row!).toMatch(/flex-wrap:\s*nowrap/);
  });
});
