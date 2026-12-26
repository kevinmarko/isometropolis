/**
 * HUD art pass CSS contracts, read from disk as text (no DOM):
 * - Unified navy-and-gold UI chrome (no leftover `#38bdf8` on chrome selectors)
 * - Data/identity blue preserved (`--civ2`, `[data-tool='zone_com']`, `.rci-tag`, `.rci-fill`)
 * - Warm gold ink on `.problem-why > summary`
 * - Narrow-screen thin gold horizontal scrollbar and 18px edge fade on `#app > .top-bar > .metrics-strip`
 * - `whyPanel.ts` aligned to `--bg-panel`, `--bg-elevated`, `--border-subtle`, `--hud-gold-line`, `--hud-gold-ink`
 */
import { beforeAll, describe, expect, it } from 'vitest';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
let styleCss = '';
let panelCss = '';
let hudArtCss = '';
let whyPanelTs = '';

beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  styleCss = fsMod.readFileSync(`${REPO_ROOT}src/style.css`, 'utf8');
  panelCss = fsMod.readFileSync(`${REPO_ROOT}src/ui/panel.css`, 'utf8');
  hudArtCss = fsMod.readFileSync(`${REPO_ROOT}src/ui/hudArt.css`, 'utf8');
  whyPanelTs = fsMod.readFileSync(`${REPO_ROOT}src/ui/whyPanel.ts`, 'utf8');
});

/** Extract the body of the first rule whose exact selector matches `selector` (comments stripped). */
function ruleBody(css: string, selector: string): string {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`);
  const match = re.exec(clean);
  expect(match, `rule for ${selector}`).not.toBeNull();
  return match![1];
}

/** Extract the contents of a `@media (max-width: <px>px)` block with balanced braces (comments stripped). */
function mediaBlock(css: string, maxWidthPx: number): string {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const marker = new RegExp(`@media\\s*\\(\\s*max-width:\\s*${maxWidthPx}px\\s*\\)\\s*\\{`).exec(clean);
  expect(marker, `@media (max-width: ${maxWidthPx}px)`).not.toBeNull();
  let depth = 0;
  for (let i = marker!.index + marker![0].length - 1; i < clean.length; i++) {
    if (clean[i] === '{') depth++;
    else if (clean[i] === '}') {
      depth--;
      if (depth === 0) return clean.slice(marker!.index + marker![0].length, i);
    }
  }
  throw new Error(`Unclosed @media (max-width: ${maxWidthPx}px) block`);
}

describe('HUD art pass: gold-only chrome and preserved data blue', () => {
  const GOLD_TOKEN_RE = /var\(--hud-gold-(line|fill|ink)/;

  it('replaces hard-coded sky-blue #38bdf8 on unified chrome selectors with gold tokens', () => {
    const chromeSelectors = [
      '.rail-search-btn',
      ".ug-tool-btn[aria-pressed='true']",
      '.lb-mode-btn[aria-pressed="true"]',
      '.megaproject-pill:hover',
      ".city-hall-tab[aria-selected='true']",
      '.pulse-post-card:hover',
      '.pulse-tag',
    ];
    for (const sel of chromeSelectors) {
      const body = ruleBody(styleCss, sel);
      expect(body, `${sel} drops #38bdf8`).not.toMatch(/#38bdf8/i);
      expect(body, `${sel} drops rgba(56, 189, 248, ...)`).not.toMatch(/56,\s*189,\s*248/);
      if (sel === '.megaproject-pill:hover') {
        expect(body, `${sel} uses gold token`).toMatch(/var\(--(gold|hud-gold-)/);
      } else {
        expect(body, `${sel} uses gold token`).toMatch(GOLD_TOKEN_RE);
      }
    }
    expect(ruleBody(hudArtCss, '.rail-search-btn')).toMatch(/var\(--hud-gold-line/);
    expect(ruleBody(styleCss, '.growth-rec-item')).not.toMatch(/#38bdf8/i);
    expect(ruleBody(styleCss, ".growth-rec-item[data-priority='high']")).not.toMatch(/#38bdf8/i);
  });

  it('preserves data and identity blue selectors', () => {
    expect(styleCss).toMatch(/--civ2:\s*#38bdf8/i);
    expect(ruleBody(styleCss, "[data-tool='zone_com']")).toMatch(/#38bdf8/i);
    expect(ruleBody(styleCss, '.rci-tag')).toMatch(/--rci-accent,\s*#38bdf8/i);
    expect(ruleBody(styleCss, '.rci-fill')).toMatch(/--rci-accent,\s*#38bdf8/i);
  });

  it('uses warm gold ink for .problem-why > summary in panel.css and hudArt.css', () => {
    expect(ruleBody(panelCss, '.problem-why > summary')).toMatch(/color:\s*var\(--hud-gold-ink,\s*#f6dc9b\)/i);
    expect(ruleBody(hudArtCss, '.problem-why > summary')).toMatch(/color:\s*var\(--hud-gold-ink,\s*#f6dc9b\)/i);
  });
});

describe('HUD art pass: narrow top-bar scroll affordance', () => {
  it('enables the thin gold scrollbar and 18px edge fade at max-width: 1400px in panel.css and hudArt.css', () => {
    for (const [name, css] of [
      ['panel.css', panelCss],
      ['hudArt.css', hudArtCss],
    ] as const) {
      const narrow = mediaBlock(css, 1400);
      const strip = ruleBody(narrow, '#app > .top-bar > .metrics-strip');
      expect(strip, `${name} scrollbar-width`).toMatch(/scrollbar-width:\s*thin/);
      expect(strip, `${name} scrollbar-color`).toMatch(/scrollbar-color:\s*rgba\(229,\s*180,\s*84,\s*0\.45\)\s+transparent/);
      expect(strip, `${name} webkit mask`).toMatch(/-webkit-mask-image:\s*linear-gradient\(to right,\s*transparent,\s*#000 18px,\s*#000 calc\(100% - 18px\),\s*transparent\)/);
      expect(strip, `${name} mask`).toMatch(/mask-image:\s*linear-gradient\(to right,\s*transparent,\s*#000 18px,\s*#000 calc\(100% - 18px\),\s*transparent\)/);

      const bar = ruleBody(narrow, '#app > .top-bar > .metrics-strip::-webkit-scrollbar');
      expect(bar, `${name} scrollbar visible`).toMatch(/display:\s*block/);
      expect(bar, `${name} scrollbar height`).toMatch(/height:\s*3px/);

      const thumb = ruleBody(narrow, '#app > .top-bar > .metrics-strip::-webkit-scrollbar-thumb');
      expect(thumb, `${name} thumb background`).toMatch(/background:\s*rgba\(229,\s*180,\s*84,\s*0\.45\)/);
      expect(thumb, `${name} thumb radius`).toMatch(/border-radius:\s*999px/);
    }
  });
});

describe('HUD art pass: whyPanel.ts tokens', () => {
  it('aligns whyPanel.ts surfaces, borders, and button accents to navy-and-gold CSS variables', () => {
    expect(whyPanelTs).toContain('var(--bg-panel');
    expect(whyPanelTs).toContain('var(--bg-elevated');
    expect(whyPanelTs).toContain('var(--border-subtle');
    expect(whyPanelTs).toContain('var(--hud-gold-line');
    expect(whyPanelTs).toContain('var(--hud-gold-ink');
    expect(whyPanelTs).not.toContain('#9edbf0');
  });
});

describe('HUD art pass: Wave 4 utility note and citizen story styles', () => {
  it('styles all 6 Wave 4 classes in hudArt.css using gold-palette variables and zero sky-blue hex codes', () => {
    const wave4Selectors = [
      '.util-season-note',
      '.story-schedule-row',
      '.story-chip',
      '.story-arrow',
      '.story-bottleneck',
      '.story-bottleneck-btn',
      '.story-bottleneck-btn:hover',
      '.story-bottleneck-btn:focus-visible',
    ];
    const skyBlueHexRe = /#(?:38bdf8|60a5fa|0ea5e9)\b/i;

    for (const sel of wave4Selectors) {
      const body = ruleBody(hudArtCss, sel);
      expect(body, `${sel} omits sky-blue hex codes`).not.toMatch(skyBlueHexRe);
    }

    const utilNote = ruleBody(hudArtCss, '.util-season-note');
    expect(utilNote).toMatch(/var\(--hud-gold-line\)/);
    expect(utilNote).toMatch(/var\(--gold\)/);
    expect(utilNote).toMatch(/var\(--hud-gold-fill\)/);
    expect(utilNote).toMatch(/var\(--hud-gold-ink\)/);
    expect(utilNote).toMatch(/var\(--hud-r\)/);

    const storyChip = ruleBody(hudArtCss, '.story-chip');
    expect(storyChip).toMatch(/var\(--hud-gold-line\)/);
    expect(storyChip).toMatch(/var\(--hud-gold-fill\)/);
    expect(storyChip).toMatch(/var\(--hud-gold-ink\)/);

    expect(ruleBody(hudArtCss, '.story-arrow')).toMatch(/var\(--gold\)/);
    expect(ruleBody(hudArtCss, '.story-bottleneck-btn:focus-visible')).toMatch(/var\(--gold\)/);
  });
});

