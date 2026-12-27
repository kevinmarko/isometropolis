// @ts-ignore raw HTML check
import indexHtml from '../../index.html?raw';
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  TIMELAPSE_GRID,
  TIMELAPSE_MAX_FRAMES,
  captureTimelapseFrame,
  pushTimelapseFrame,
  rleDecode,
  rleEncode,
  selectGrowthStripIndices,
} from '../sim/timelapse.ts';
import { frameToColorGrid, renderTimelapsePanelHtml } from '../ui/timelapseView.ts';

describe('Photo Mode Upgrade & City History Timelapse', () => {
  it('round-trips RLE encoding and decodes grid dimensions cleanly', () => {
    const sample = 'gggRRRRCCIIVVVPPrrww'.padEnd(TIMELAPSE_GRID * TIMELAPSE_GRID, 'g');
    const encoded = rleEncode(sample);
    expect(encoded.length).toBeLessThan(sample.length);
    const decoded = rleDecode(encoded, sample.length);
    expect(decoded).toBe(sample);
  });

  it('captures deterministic timelapse frames, enforces 60-frame cap, and survives save/load', () => {
    const w = new WorldState();
    expect(w.timelapseFrames.length).toBe(1);

    const f1 = captureTimelapseFrame(w);
    const f2 = captureTimelapseFrame(w);
    expect(f1.rle).toBe(f2.rle);
    expect(frameToColorGrid(f1).length).toBe(TIMELAPSE_GRID * TIMELAPSE_GRID);

    const frames = [...w.timelapseFrames];
    for (let yr = 2; yr <= 75; yr++) {
      pushTimelapseFrame(frames, { ...f1, paceYear: yr });
    }
    expect(frames.length).toBe(TIMELAPSE_MAX_FRAMES);
    expect(frames[0].paceYear).toBe(1);
    expect(frames[frames.length - 1].paceYear).toBe(75);

    w.timelapseFrames = frames;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.timelapseFrames.length).toBe(TIMELAPSE_MAX_FRAMES);
    expect(loaded.timelapseFrames[0].paceYear).toBe(1);

    // Old save without timelapseFrames defaults to []
    const raw = JSON.parse(w.serialize());
    delete raw.timelapseFrames;
    const legacy = WorldState.deserialize(JSON.stringify(raw));
    expect(legacy.timelapseFrames).toEqual([]);

    const html = renderTimelapsePanelHtml(loaded.timelapseFrames);
    expect(html).toContain('timelapse-canvas');
    expect(html).toContain('timelapse-scrubber');
    expect(html).toContain('btn-timelapse-export');
    expect(selectGrowthStripIndices(loaded.timelapseFrames.length, 4)[0]).toBe(0);
    expect(selectGrowthStripIndices(loaded.timelapseFrames.length, 4).at(-1)).toBe(loaded.timelapseFrames.length - 1);
  });

  it('wires Photo Mode controls, Timelapse tab, Trophy Room, and new service buttons in index.html', () => {
    expect(indexHtml).toContain('id="btn-photo-tiltshift"');
    expect(indexHtml).toContain('id="photo-filter-select"');
    expect(indexHtml).toContain('id="btn-photo-orbit"');
    expect(indexHtml).toContain('id="btn-photo-hide-bar"');
    expect(indexHtml).toContain('id="photo-tiltshift-overlay"');
    expect(indexHtml).toContain('id="chronicle-tab-timelapse"');
    expect(indexHtml).toContain('id="chronicle-timelapse-panel"');
    expect(indexHtml).toContain('id="city-achievements-section"');
    expect(indexHtml).toContain('id="city-social-services-section"');
    expect(indexHtml).toContain('data-tool="civ_cemetery"');
    expect(indexHtml).toContain('data-tool="civ_crematorium"');
    expect(indexHtml).toContain('data-tool="civ_homeless_shelter"');
  });
});
