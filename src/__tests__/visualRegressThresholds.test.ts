import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs tool module without type declarations
import { compareRgbaBuffers, evaluateDiffThresholds, parseVisualRegressArgs, summarizeVisualRegressRun } from '../../tools/visual-regress.mjs';

type CompareResult = { changed: number; total: number; meanAbs: number };
type ThresholdResult = { frac: number; pass: boolean };
type ParsedArgs =
  | { ok: true; selfTest: true }
  | {
      ok: true;
      selfTest: false;
      config: {
        ci: boolean;
        update: boolean;
        serve: boolean;
        noBuild: boolean;
        explicitUrl: string | null;
        jsonOut: string | null;
        threshold: number;
        pixelTol: number;
        maxMean: number;
        refDir: string;
        outDir: string;
        only: Set<string> | null;
      };
    }
  | { ok: false; error: string; exitCode: number };
type RunSummary = {
  timestamp: string;
  ci: boolean;
  pass: boolean;
  exitCode: number;
  threshold: number;
  pixelTol: number;
  maxMean: number;
  failures: number;
  shotFailures: number;
  pageErrorCount: number;
  pageErrors: string[];
  shots: Array<{ name: string; status: string }>;
};

const cmp = compareRgbaBuffers as (da: Uint8ClampedArray | Uint8Array, db: Uint8ClampedArray | Uint8Array, pixelTol: number) => CompareResult;
const evalThresh = evaluateDiffThresholds as (args: {
  changed: number;
  total: number;
  meanAbs: number;
  threshold: number;
  maxMean: number;
}) => ThresholdResult;
const parseArgs = parseVisualRegressArgs as (argv: string[]) => ParsedArgs;
const summarizeRun = summarizeVisualRegressRun as (args: {
  threshold: number;
  pixelTol: number;
  maxMean: number;
  ci?: boolean;
  shotReports?: Array<{ name: string; status: string }>;
  pageErrors?: string[];
}) => RunSummary;

function solidRgba(pixels: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
  }
  return buf;
}

describe('visual-regress pixel diff & threshold helpers', () => {
  it('reports zero diff and passes for identical buffers', () => {
    const a = solidRgba(16, 80, 120, 160, 255);
    const b = new Uint8ClampedArray(a);
    const diff = cmp(a, b, 16);
    expect(diff).toEqual({ changed: 0, total: 16, meanAbs: 0 });
    expect(evalThresh({ ...diff, threshold: 0.01, maxMean: 3 })).toEqual({ frac: 0, pass: true });
  });

  it('ignores alpha-only differences and evaluates exact pixelTol boundary strictly (> pixelTol)', () => {
    const a = solidRgba(4, 100, 100, 100, 255);
    const b = new Uint8ClampedArray(a);
    // Alpha change only on pixel 0
    b[3] = 0;
    // Exact pixelTol delta on pixel 1 (R +16 -> not counted as changed)
    b[4] = 116;
    // pixelTol + 1 delta on pixel 2 (B -17 -> counted as changed)
    b[10] = 83;
    // Multi-channel delta on pixel 3 (max of |5|, |12|, |9| = 12 <= 16 -> not changed)
    b[12] = 105;
    b[13] = 112;
    b[14] = 91;

    const diff = cmp(a, b, 16);
    expect(diff.total).toBe(4);
    expect(diff.changed).toBe(1);
    expect(diff.meanAbs).toBeCloseTo((0 + 16 + 17 + 12) / 4, 6);
  });

  it('catches global lighting/grade shifts via maxMean even when zero pixels exceed pixelTol', () => {
    const a = solidRgba(100, 90, 110, 130);
    const b = solidRgba(100, 98, 114, 132); // max channel delta = 8 <= pixelTol(16), mean = 8 > maxMean(3)
    const diff = cmp(a, b, 16);
    expect(diff.changed).toBe(0);
    expect(diff.meanAbs).toBe(8);

    const res = evalThresh({ ...diff, threshold: 0.01, maxMean: 3 });
    expect(res.frac).toBe(0);
    expect(res.pass).toBe(false);
  });

  it('catches localized corruption via threshold even when meanAbs stays under maxMean', () => {
    const a = solidRgba(100, 128, 128, 128);
    const b = new Uint8ClampedArray(a);
    // Corrupt 2 pixels (2% > 1% threshold) by +40 each -> meanAbs = 0.8 <= maxMean(3)
    b[0] = 168;
    b[4] = 168;
    const diff = cmp(a, b, 16);
    expect(diff.changed).toBe(2);
    expect(diff.meanAbs).toBeCloseTo(0.8, 6);

    const res = evalThresh({ ...diff, threshold: 0.01, maxMean: 3 });
    expect(res.frac).toBeCloseTo(0.02, 6);
    expect(res.pass).toBe(false);
  });

  it('treats exact threshold and maxMean boundaries as passing', () => {
    const res = evalThresh({ changed: 1, total: 100, meanAbs: 3, threshold: 0.01, maxMean: 3 });
    expect(res).toEqual({ frac: 0.01, pass: true });
  });

  it('fails closed on empty buffers, NaN thresholds, and mismatched buffer lengths', () => {
    const empty = cmp(new Uint8ClampedArray(0), new Uint8ClampedArray(0), 16);
    expect(empty).toEqual({ changed: 0, total: 0, meanAbs: 0 });
    expect(evalThresh({ ...empty, threshold: 1, maxMean: 255 })).toEqual({ frac: 1, pass: false });
    expect(evalThresh({ changed: 0, total: 10, meanAbs: 0, threshold: Number.NaN, maxMean: 3 }).pass).toBe(false);
    expect(evalThresh({ changed: 0, total: 10, meanAbs: 0, threshold: 0.01, maxMean: Number.NaN }).pass).toBe(false);

    expect(() => cmp(solidRgba(4, 0, 0, 0), solidRgba(3, 0, 0, 0), 16)).toThrow(RangeError);
  });
});

describe('visual-regress CLI flag parsing & CI summary', () => {
  it('parses defaults and --ci mode (auto-serve & default JSON report)', () => {
    const def = parseArgs([]);
    expect(def.ok && !def.selfTest && def.config).toMatchObject({
      ci: false,
      serve: false,
      jsonOut: null,
      threshold: 0.01,
      pixelTol: 16,
      maxMean: 3,
    });

    const ci = parseArgs(['--ci', '--out=captures/ci-run', '--shots=hero,coast']);
    expect(ci.ok && !ci.selfTest).toBe(true);
    if (ci.ok && !ci.selfTest) {
      expect(ci.config.ci).toBe(true);
      expect(ci.config.serve).toBe(true);
      expect(ci.config.jsonOut).toBe('captures/ci-run/report.json');
      expect([...(ci.config.only ?? [])]).toEqual(['hero', 'coast']);
    }

    const ciWithUrl = parseArgs(['--ci', '--url=http://127.0.0.1:4173/']);
    expect(ciWithUrl.ok && !ciWithUrl.selfTest && ciWithUrl.config.serve).toBe(false);
  });

  it('rejects missing or out-of-range numeric flags with exitCode 2', () => {
    for (const bad of [['--threshold'], ['--threshold=1.5'], ['--threshold=abc'], ['--pixel-tol=-1'], ['--max-mean=999']]) {
      const r = parseArgs(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.exitCode).toBe(2);
    }
  });

  it('produces clean CI exit codes and fails on uncaught page errors in --ci mode', () => {
    const ok = summarizeRun({
      threshold: 0.01,
      pixelTol: 16,
      maxMean: 3,
      ci: true,
      shotReports: [{ name: 'hero', status: 'ok' }],
      pageErrors: [],
    });
    expect(ok.pass).toBe(true);
    expect(ok.exitCode).toBe(0);

    const shotFail = summarizeRun({
      threshold: 0.01,
      pixelTol: 16,
      maxMean: 3,
      ci: true,
      shotReports: [
        { name: 'hero', status: 'ok' },
        { name: 'coast', status: 'fail' },
      ],
      pageErrors: [],
    });
    expect(shotFail.pass).toBe(false);
    expect(shotFail.exitCode).toBe(1);
    expect(shotFail.shotFailures).toBe(1);

    const pageErrCi = summarizeRun({
      threshold: 0.01,
      pixelTol: 16,
      maxMean: 3,
      ci: true,
      shotReports: [{ name: 'hero', status: 'ok' }],
      pageErrors: ['TypeError: cannot read x'],
    });
    expect(pageErrCi.pass).toBe(false);
    expect(pageErrCi.exitCode).toBe(1);
    expect(pageErrCi.pageErrorCount).toBe(1);
  });
});
