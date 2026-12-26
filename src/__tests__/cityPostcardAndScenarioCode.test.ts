import { describe, expect, it } from 'vitest';
import {
  computeSeedCodeChecksum,
  decodeMapSeedCode,
  encodeMapSeedCode,
  extractMapSeedConfig,
  formatScenarioCodeBadge,
  type MapSeedConfig,
} from '../sim/seedCodes.ts';
import {
  POSTCARD_FOOTER_PX,
  drawPostcardFrame,
  formatPostcardFooter,
  type PostcardMetadata,
} from '../ui/photoPostcard.ts';
import type { EraId } from '../types.ts';

interface TextCall {
  text: string;
  x: number;
  y: number;
  fillStyle: string;
  font: string;
  textAlign: string;
}

interface RectCall {
  x: number;
  y: number;
  w: number;
  h: number;
  style: string;
  lineWidth?: number;
}

function createMockCtx() {
  const fills: RectCall[] = [];
  const strokes: RectCall[] = [];
  const texts: TextCall[] = [];
  const lineStrokes: Array<{ x1: number; y1: number; x2: number; y2: number; strokeStyle: string }> = [];
  let lastMove: { x: number; y: number } | null = null;
  let lastLine: { x: number; y: number } | null = null;
  let saveCount = 0;
  let restoreCount = 0;

  const state = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };

  const stack: Array<typeof state> = [];

  const ctx = {
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v: string) {
      state.fillStyle = v;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(v: string) {
      state.strokeStyle = v;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(v: number) {
      state.lineWidth = v;
    },
    get font() {
      return state.font;
    },
    set font(v: string) {
      state.font = v;
    },
    get textAlign() {
      return state.textAlign;
    },
    set textAlign(v: string) {
      state.textAlign = v;
    },
    get textBaseline() {
      return state.textBaseline;
    },
    set textBaseline(v: string) {
      state.textBaseline = v;
    },
    save() {
      saveCount++;
      stack.push({ ...state });
    },
    restore() {
      restoreCount++;
      const prev = stack.pop();
      if (prev) Object.assign(state, prev);
    },
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ x, y, w, h, style: state.fillStyle });
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      strokes.push({ x, y, w, h, style: state.strokeStyle, lineWidth: state.lineWidth });
    },
    beginPath() {
      lastMove = null;
      lastLine = null;
    },
    moveTo(x: number, y: number) {
      lastMove = { x, y };
    },
    lineTo(x: number, y: number) {
      lastLine = { x, y };
    },
    stroke() {
      if (lastMove && lastLine) {
        lineStrokes.push({
          x1: lastMove.x,
          y1: lastMove.y,
          x2: lastLine.x,
          y2: lastLine.y,
          strokeStyle: state.strokeStyle,
        });
      }
    },
    fillText(text: string, x: number, y: number) {
      texts.push({
        text,
        x,
        y,
        fillStyle: state.fillStyle,
        font: state.font,
        textAlign: state.textAlign,
      });
    },
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    fills,
    strokes,
    texts,
    lineStrokes,
    get saveCount() {
      return saveCount;
    },
    get restoreCount() {
      return restoreCount;
    },
  };
}

describe('seedCodes scenario packaging', () => {
  it('round-trips all rivals x peaceful x sandbox x startingAge combos with and without terrain sliders', () => {
    const rivalsOpts = [false, true];
    const peacefulOpts = [false, true];
    const sandboxOpts = [false, true];
    const ageOpts: EraId[] = [1, 2, 3];
    const sliderSets = [
      undefined,
      { waterPct: -20, mountainsPct: 35, forestsPct: 10, rivers: 3, resourcesPct: -5 },
    ];

    for (const sliders of sliderSets) {
      for (const rivals of rivalsOpts) {
        for (const peaceful of peacefulOpts) {
          for (const sandbox of sandboxOpts) {
            for (const startingAge of ageOpts) {
              const cfg: MapSeedConfig = {
                preset: 'archipelago_realms',
                seed: 73001,
                climate: 'mediterranean',
                rivals,
                peaceful,
                sandbox,
                startingAge,
                ...(sliders ?? {}),
              };
              const code = encodeMapSeedCode(cfg);
              const parts = code.split('-');
              expect(parts).toHaveLength(6);

              const isDefaultMode = !peaceful && !sandbox && startingAge === 1;
              if (isDefaultMode) {
                expect(parts[4]).not.toMatch(/M/);
              } else {
                const expectedMode = (peaceful ? 1 : 0) | (sandbox ? 2 : 0);
                expect(parts[4].endsWith(`M${expectedMode}${startingAge}`)).toBe(true);
              }

              const decoded = decodeMapSeedCode(`  ${code.toLowerCase()}  `);
              expect(decoded.ok).toBe(true);
              if (!decoded.ok) continue;

              expect(decoded.config.preset).toBe(cfg.preset);
              expect(decoded.config.seed).toBe(cfg.seed);
              expect(decoded.config.climate).toBe(cfg.climate);
              expect(decoded.config.rivals).toBe(rivals);

              if (isDefaultMode) {
                expect(decoded.config.peaceful).toBeUndefined();
                expect(decoded.config.sandbox).toBeUndefined();
                expect(decoded.config.startingAge).toBeUndefined();
              } else {
                expect(decoded.config.peaceful).toBe(peaceful);
                expect(decoded.config.sandbox).toBe(sandbox);
                expect(decoded.config.startingAge).toBe(startingAge);
              }

              if (sliders) {
                expect(decoded.config.waterPct).toBe(sliders.waterPct);
                expect(decoded.config.mountainsPct).toBe(sliders.mountainsPct);
                expect(decoded.config.forestsPct).toBe(sliders.forestsPct);
                expect(decoded.config.rivers).toBe(sliders.rivers);
                expect(decoded.config.resourcesPct).toBe(sliders.resourcesPct);
              } else {
                expect(decoded.config.waterPct).toBeUndefined();
                expect(decoded.config.mountainsPct).toBeUndefined();
                expect(decoded.config.forestsPct).toBeUndefined();
                expect(decoded.config.rivers).toBeUndefined();
                expect(decoded.config.resourcesPct).toBeUndefined();
              }
            }
          }
        }
      }
    }
  });

  it('keeps default play mode byte-for-byte identical to legacy 6-part codes without M suffix', () => {
    const basePayload = 'ISO1-ARCH-1K9P-TEMP-R1';
    const expectedCode = `${basePayload}-${computeSeedCodeChecksum(basePayload)}`;
    const encodedDefault = encodeMapSeedCode({
      preset: 'archipelago_realms',
      seed: parseInt('1K9P', 36),
      climate: 'temperate',
      rivals: true,
      peaceful: false,
      sandbox: false,
      startingAge: 1,
    });
    expect(encodedDefault).toBe(expectedCode);

    const legacyWithSlidersPayload = 'ISO1-ATOL-1KA-TROP-R0TCAA2C';
    const expectedSliderCode = `${legacyWithSlidersPayload}-${computeSeedCodeChecksum(legacyWithSlidersPayload)}`;
    const decodedLegacy = decodeMapSeedCode(expectedSliderCode);
    expect(decodedLegacy.ok).toBe(true);
    if (decodedLegacy.ok) {
      expect(decodedLegacy.config.preset).toBe('atoll_lagoon');
      expect(decodedLegacy.config.rivals).toBe(false);
      expect(decodedLegacy.config.peaceful).toBeUndefined();
      expect(decodedLegacy.config.sandbox).toBeUndefined();
      expect(decodedLegacy.config.startingAge).toBeUndefined();
      expect(decodedLegacy.config.rivers).toBe(2);
    }
  });

  it('rejects invalid M flags and bad checksums', () => {
    for (const badFlag of ['R1M41', 'R1M04', 'R0M00', 'R1M10', 'R1TAAAA0AM41']) {
      const payload = `ISO1-ARCH-1K9P-TEMP-${badFlag}`;
      const codeWithValidChk = `${payload}-${computeSeedCodeChecksum(payload)}`;
      const res = decodeMapSeedCode(codeWithValidChk);
      expect(res.ok).toBe(false);
    }

    const valid = encodeMapSeedCode({
      preset: 'volcanic_caldera',
      seed: 2026,
      climate: 'nordic',
      rivals: false,
      peaceful: true,
      sandbox: true,
      startingAge: 3,
    });
    const wrongChk = valid.endsWith('00') ? `${valid.slice(0, -2)}01` : `${valid.slice(0, -2)}00`;
    const badChkRes = decodeMapSeedCode(wrongChk);
    expect(badChkRes.ok).toBe(false);
  });

  it('extractMapSeedConfig omits M suffix for defaults and emits it for non-default modes', () => {
    const defaultCfg = extractMapSeedConfig({
      mapPreset: 'river_delta',
      worldSeed: 2026,
      climate: 'temperate',
      civs: [{}, {}],
      peaceful: false,
      infiniteMana: false,
      startingAge: 1,
    });
    expect(defaultCfg.peaceful).toBeUndefined();
    expect(defaultCfg.sandbox).toBeUndefined();
    expect(defaultCfg.startingAge).toBeUndefined();
    expect(encodeMapSeedCode(defaultCfg).split('-')[4]).toBe('R1');

    const peacefulCfg = extractMapSeedConfig({
      mapPreset: 'river_delta',
      worldSeed: 2026,
      climate: 'temperate',
      civs: [{}],
      peaceful: true,
    });
    expect(peacefulCfg.peaceful).toBe(true);
    expect(peacefulCfg.sandbox).toBeUndefined();
    expect(peacefulCfg.startingAge).toBeUndefined();
    expect(encodeMapSeedCode(peacefulCfg).split('-')[4]).toBe('R0M11');

    const sandboxAge3Cfg = extractMapSeedConfig(
      {
        mapPreset: 'coastal_highlands',
        worldSeed: 4242,
        climate: 'arid',
        civs: [{}, {}, {}],
        peaceful: false,
        infiniteMana: true,
        startingAge: 3,
      },
      { waterPct: 10 }
    );
    expect(sandboxAge3Cfg.peaceful).toBeUndefined();
    expect(sandboxAge3Cfg.sandbox).toBe(true);
    expect(sandboxAge3Cfg.startingAge).toBe(3);
    expect(encodeMapSeedCode(sandboxAge3Cfg).split('-')[4]).toBe('R1TCAA0AM23');
  });

  it('formats scenario code badges cleanly', () => {
    expect(
      formatScenarioCodeBadge({
        preset: 'atoll_lagoon',
        seed: 1,
        climate: 'tropical',
        rivals: false,
      })
    ).toBe('Solo');

    expect(
      formatScenarioCodeBadge({
        preset: 'atoll_lagoon',
        seed: 1,
        climate: 'tropical',
        rivals: true,
        peaceful: true,
        sandbox: true,
        startingAge: 3,
      })
    ).toBe('3 Rivals · Peaceful · Sandbox · Age III');

    expect(
      formatScenarioCodeBadge({
        preset: 'atoll_lagoon',
        seed: 1,
        climate: 'tropical',
        rivals: false,
        startingAge: 2,
      })
    ).toBe('Solo · Age II');
  });
});

describe('photoPostcard footer and frame rendering', () => {
  const sampleMeta: PostcardMetadata = {
    worldName: "Aurelia's Bay — #7!",
    civName: 'Solaris',
    year: 142,
    season: 'Autumn',
    era: 2,
    population: 12345.6,
    happinessPct: 87.4,
    seedCode: 'ISO1-ARCH-1K9P-TEMP-R1M12-AB',
  };

  it('formats era labels, population commas, optional happiness, seed line, and sanitized filename', () => {
    const f2 = formatPostcardFooter(sampleMeta);
    expect(f2.headline).toBe("Aurelia's Bay — #7! · Solaris");
    expect(f2.statsLine).toBe('Year 142 (Autumn) · Age II · Kingdoms · Pop 12,346 · 87% Happy');
    expect(f2.seedLine).toBe('SEED ISO1-ARCH-1K9P-TEMP-R1M12-AB');
    expect(f2.filename).toBe('isometropolis-aurelia-s-bay-7-yr142.png');

    const f1 = formatPostcardFooter({
      ...sampleMeta,
      worldName: '   !!!   ',
      era: 1,
      population: 50,
      happinessPct: undefined,
    });
    expect(f1.statsLine).toBe('Year 142 (Autumn) · Age I · Dawn · Pop 50');
    expect(f1.filename).toBe('isometropolis-city-yr142.png');

    const f3 = formatPostcardFooter({
      ...sampleMeta,
      worldName: 'Very Long Metropolitan Harbor Archipelago Capital Name Exceeding Limit',
      era: 3,
      population: 1250000,
      happinessPct: Number.NaN,
    });
    expect(f3.statsLine).toBe('Year 142 (Autumn) · Age III · Metropolis · Pop 1,250,000');
    expect(f3.filename).toBe('isometropolis-very-long-metropolitan-harbor-ar-yr142.png');
  });

  it('draws full antique-gold frame, navy footer plate, headline, statsLine, and seedLine when showStatsBanner is true', () => {
    expect(POSTCARD_FOOTER_PX).toBe(48);
    const mock = createMockCtx();
    drawPostcardFrame(mock.ctx, 800, 600, 16, 1, sampleMeta, true);

    expect(mock.saveCount).toBe(1);
    expect(mock.restoreCount).toBe(1);

    // Antique-gold hairline border around image area: imgH = 600 - 32 - 48 = 520
    expect(mock.strokes).toEqual([
      { x: 15.5, y: 15.5, w: 769, h: 521, style: '#d4a84b', lineWidth: 1 },
    ]);

    // Dark-navy footer plate
    expect(mock.fills).toHaveLength(1);
    expect(mock.fills[0]).toEqual({
      x: 16,
      y: 540,
      w: 768,
      h: 44,
      style: '#0e1624',
    });

    // Subtle top gold hairline
    expect(mock.lineStrokes).toHaveLength(1);
    expect(mock.lineStrokes[0].strokeStyle).toBe('#d4a84b');

    const expected = formatPostcardFooter(sampleMeta);
    expect(mock.texts.map((t) => t.text)).toEqual([
      expected.headline,
      expected.statsLine,
      expected.seedLine,
    ]);
    expect(mock.texts[0].fillStyle).toBe('#e5b454');
    expect(mock.texts[0].font).toContain('15px');
    expect(mock.texts[0].textAlign).toBe('left');

    expect(mock.texts[1].fillStyle).toBe('#e9e3d5');
    expect(mock.texts[1].font).toContain('11.5px');
    expect(mock.texts[1].textAlign).toBe('left');

    expect(mock.texts[2].fillStyle).toBe('#e5c97e');
    expect(mock.texts[2].font).toContain('11px');
    expect(mock.texts[2].font).toContain('monospace');
    expect(mock.texts[2].textAlign).toBe('right');
  });

  it('draws only border and clean watermark without navy plate, statsLine, or seedLine when showStatsBanner is false', () => {
    const mock = createMockCtx();
    drawPostcardFrame(mock.ctx, 1600, 1200, 32, 2, sampleMeta, false);

    expect(mock.saveCount).toBe(1);
    expect(mock.restoreCount).toBe(1);

    // imgH = 1200 - 64 - 96 = 1040
    expect(mock.strokes).toEqual([
      { x: 31.5, y: 31.5, w: 1537, h: 1041, style: '#d4a84b', lineWidth: 2 },
    ]);
    expect(mock.fills).toHaveLength(0);
    expect(mock.lineStrokes).toHaveLength(0);

    expect(mock.texts).toHaveLength(1);
    expect(mock.texts[0].text).toBe(`${sampleMeta.worldName} · Year ${sampleMeta.year}`);
    expect(mock.texts[0].fillStyle).toBe('#e5b454');
    expect(mock.texts[0].font).toContain('26px');
    expect(mock.texts[0].textAlign).toBe('left');
  });
});
