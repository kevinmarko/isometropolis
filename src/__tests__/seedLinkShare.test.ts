import { describe, expect, it } from 'vitest';
import {
  buildShareableSeedUrl,
  decodeMapSeedCode,
  encodeMapSeedCode,
  parseSeedCodeFromLocation,
  type MapSeedConfig,
} from '../sim/seedCodes.ts';

describe('seedLinkShare', () => {
  describe('buildShareableSeedUrl + parseSeedCodeFromLocation round-trips', () => {
    it('round-trips a default map seed config', () => {
      const config: MapSeedConfig = {
        preset: 'archipelago_realms',
        seed: 2026,
        climate: 'temperate',
        rivals: true,
      };
      const expectedCode = encodeMapSeedCode(config);
      const url = buildShareableSeedUrl('https://isometropolis.example/play/', config);
      expect(url).toBe(`https://isometropolis.example/play/#seed=${encodeURIComponent(expectedCode)}`);

      const parsedUrl = new URL(url);
      const extracted = parseSeedCodeFromLocation(parsedUrl.hash, parsedUrl.search);
      expect(extracted).toBe(expectedCode);

      const decoded = decodeMapSeedCode(extracted!);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) expect(decoded.config).toEqual(config);
    });

    it('round-trips custom terrain-slider codes', () => {
      const config: MapSeedConfig = {
        preset: 'atoll_lagoon',
        seed: 987654,
        climate: 'tropical',
        rivals: false,
        waterPct: -15,
        mountainsPct: 30,
        forestsPct: 10,
        rivers: 3,
        resourcesPct: 25,
      };
      const expectedCode = encodeMapSeedCode(config);
      const parsedUrl = new URL(buildShareableSeedUrl('https://isometropolis.example/', config));
      const extracted = parseSeedCodeFromLocation(parsedUrl.hash, parsedUrl.search);
      expect(extracted).toBe(expectedCode);

      const decoded = decodeMapSeedCode(extracted!);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) expect(decoded.config).toEqual(config);
    });

    it('round-trips Wave 4 scenario-flag (M..) codes with and without sliders', () => {
      const configs: MapSeedConfig[] = [
        {
          preset: 'twin_continents',
          seed: 424242,
          climate: 'mediterranean',
          rivals: true,
          peaceful: true,
          sandbox: true,
          startingAge: 2,
        },
        {
          preset: 'alpine_fjord',
          seed: 77777,
          climate: 'nordic',
          rivals: false,
          peaceful: false,
          sandbox: true,
          startingAge: 3,
          waterPct: 20,
          mountainsPct: 40,
          forestsPct: -20,
          rivers: 4,
          resourcesPct: -10,
        },
      ];
      for (const config of configs) {
        const expectedCode = encodeMapSeedCode(config);
        const parsedUrl = new URL(buildShareableSeedUrl('https://isometropolis.example/game', config));
        const extracted = parseSeedCodeFromLocation(parsedUrl.hash, parsedUrl.search);
        expect(extracted).toBe(expectedCode);

        const decoded = decodeMapSeedCode(extracted!);
        expect(decoded.ok).toBe(true);
        if (decoded.ok) expect(decoded.config).toEqual(config);
      }
    });

    it('strips existing #old hashes and preserves query params', () => {
      const config: MapSeedConfig = {
        preset: 'volcanic_caldera',
        seed: 5150,
        climate: 'arid',
        rivals: true,
      };
      const code = encodeMapSeedCode(config);
      const url = buildShareableSeedUrl(
        'https://isometropolis.example/play?lang=en&mode=challenge#old-fragment',
        config
      );
      expect(url).toBe(
        `https://isometropolis.example/play?lang=en&mode=challenge#seed=${encodeURIComponent(code)}`
      );
      expect(url).not.toContain('old-fragment');

      const parsedUrl = new URL(url);
      expect(parsedUrl.search).toBe('?lang=en&mode=challenge');
      expect(parseSeedCodeFromLocation(parsedUrl.hash, parsedUrl.search)).toBe(code);
    });

    it('handles an empty baseHref cleanly', () => {
      const config: MapSeedConfig = {
        preset: 'river_delta',
        seed: 1234,
        climate: 'temperate',
        rivals: false,
      };
      const code = encodeMapSeedCode(config);
      expect(buildShareableSeedUrl('', config)).toBe(`#seed=${encodeURIComponent(code)}`);
    });
  });

  describe('parseSeedCodeFromLocation', () => {
    const sampleCode = encodeMapSeedCode({
      preset: 'archipelago_realms',
      seed: 2026,
      climate: 'temperate',
      rivals: true,
    });

    it('parses #seed=..., #foo=1&seed=..., and ?seed=... when hash lacks seed', () => {
      expect(parseSeedCodeFromLocation(`#seed=${sampleCode}`)).toBe(sampleCode);
      expect(parseSeedCodeFromLocation(`#foo=1&seed=${sampleCode}&bar=2`)).toBe(sampleCode);
      expect(parseSeedCodeFromLocation('', `?seed=${sampleCode}`)).toBe(sampleCode);
      expect(parseSeedCodeFromLocation('#tab=world', `?foo=1&seed=${sampleCode}`)).toBe(sampleCode);
    });

    it('matches seed key case-insensitively and prefers hash over search', () => {
      const searchCode = encodeMapSeedCode({
        preset: 'canyon_gorge',
        seed: 9999,
        climate: 'arid',
        rivals: false,
      });
      expect(parseSeedCodeFromLocation(`#SEED=${sampleCode}`)).toBe(sampleCode);
      expect(parseSeedCodeFromLocation('', `?SeEd=${sampleCode}`)).toBe(sampleCode);
      expect(parseSeedCodeFromLocation(`#seed=${sampleCode}`, `?seed=${searchCode}`)).toBe(sampleCode);
      expect(parseSeedCodeFromLocation('#seed=', `?seed=${sampleCode}`)).toBe(sampleCode);
    });

    it('decodes URL-encoded values and trims whitespace', () => {
      const encoded = sampleCode.replaceAll('-', '%2D');
      expect(parseSeedCodeFromLocation(`#seed=%20${encoded}%20`)).toBe(sampleCode);
      expect(parseSeedCodeFromLocation(`#seed=+${sampleCode}+`)).toBe(sampleCode);
    });

    it('never throws on malformed %ZZ URI sequences', () => {
      expect(() => expect(parseSeedCodeFromLocation('#seed=%ZZ')).toBe('%ZZ')).not.toThrow();
      expect(() => expect(parseSeedCodeFromLocation(`#bad=%ZZ&seed=${sampleCode}`)).toBe(sampleCode)).not.toThrow();
      expect(() => expect(parseSeedCodeFromLocation(`#%ZZ=1&seed=${sampleCode}`)).toBe(sampleCode)).not.toThrow();
      expect(() => expect(parseSeedCodeFromLocation('', '?bad=%E0%A4%A')).toBeNull()).not.toThrow();
    });

    it('returns null for missing or empty inputs', () => {
      expect(parseSeedCodeFromLocation('')).toBeNull();
      expect(parseSeedCodeFromLocation('#')).toBeNull();
      expect(parseSeedCodeFromLocation('?', '')).toBeNull();
      expect(parseSeedCodeFromLocation('#seed=')).toBeNull();
      expect(parseSeedCodeFromLocation('#seed=%20%20')).toBeNull();
      expect(parseSeedCodeFromLocation('#novalue')).toBeNull();
      expect(parseSeedCodeFromLocation('#other=abc', '?foo=bar')).toBeNull();
    });
  });
});
