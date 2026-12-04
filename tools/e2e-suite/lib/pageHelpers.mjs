import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export function attachErrorListeners(page) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (err) => {
    pageErrors.push(err instanceof Error ? err.stack || err.message : String(err));
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  return { pageErrors, consoleErrors };
}

export function assertNoRuntimeErrors(errors, label = 'scenario') {
  const total = errors.pageErrors.length + errors.consoleErrors.length;
  if (total > 0) {
    const msgs = [...errors.pageErrors, ...errors.consoleErrors].slice(0, 5).join(' | ');
    throw new Error(`Runtime errors during ${label} (${total}): ${msgs}`);
  }
}

export async function waitDebugReady(page, timeoutMs = 60_000) {
  await page.waitForFunction(
    () => Boolean(window.__isoDebug && typeof window.__isoDebug.getState === 'function' && window.__isoDebug.getState()),
    null,
    { timeout: timeoutMs }
  );
  // Ensure WebGL2 is active and #webgl-unavailable is absent
  const webglState = await page.evaluate(() => ({
    unavailable: Boolean(document.getElementById('webgl-unavailable')),
    hasR3d: Boolean(window.__isoDebug?.r3d?.()),
  }));
  if (webglState.unavailable || !webglState.hasR3d) {
    throw new Error(`WebGL2 renderer not active: ${JSON.stringify(webglState)}`);
  }
}

export async function waitFor3DChunksReady(page, timeoutMs = 45_000) {
  await page.waitForFunction(
    () => {
      const d = window.__isoDebug;
      const r3d = d?.r3d?.();
      const st = d?.getState?.();
      if (!r3d || !st) return false;
      const stats = d.stats3D?.();
      const pending = stats?.pendingChunks ?? 0;
      const synced = r3d.dirtySync ? r3d.dirtySync.lastDirtyVersion === st.renderDirtyVersion : true;
      const allBuilt = Array.isArray(r3d.chunks) ? r3d.chunks.every((c) => c.built) : true;
      const qLen = Array.isArray(r3d.dirtyQueue) ? r3d.dirtyQueue.length : 0;
      return pending === 0 && synced && allBuilt && qLen === 0 && !r3d.pendingJob;
    },
    null,
    { timeout: timeoutMs, polling: 100 }
  );
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      })
  );
}

export async function tileClientXY(page, tx, ty) {
  return await page.evaluate(
    ({ tx, ty }) => {
      const d = window.__isoDebug;
      const tiles = d.getState().tiles;
      const maxIdx = tiles.length - 1;
      const cam = d.cam;
      const rot = (((cam.rotation || 0) % 4) + 4) % 4;
      const rx = rot === 1 ? maxIdx - ty : rot === 2 ? maxIdx - tx : rot === 3 ? ty : tx;
      const ry = rot === 1 ? tx : rot === 2 ? maxIdx - ty : rot === 3 ? maxIdx - tx : ty;
      const wx = (rx - ry) * 24;
      const wy = (rx + ry) * 12;
      const elev = tiles[ty]?.[tx]?.elevation ?? 1;
      const canvas = document.getElementById('city-canvas');
      const rect = canvas.getBoundingClientRect();
      const topX = (wx - cam.x) * cam.zoom + rect.width / 2;
      const topY = (wy - cam.y) * cam.zoom + rect.height / 2 - elev * 10 * cam.zoom;
      return {
        x: rect.left + topX,
        y: rect.top + topY + 12 * cam.zoom,
      };
    },
    { tx, ty }
  );
}

export async function dragTiles(page, start, end, opts = {}) {
  const p0 = await tileClientXY(page, start.x, start.y);
  const p1 = await tileClientXY(page, end.x, end.y);
  if (opts.shift) await page.keyboard.down('Shift');
  if (opts.alt) await page.keyboard.down('Alt');
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  if (opts.mid) {
    const pm = await tileClientXY(page, opts.mid.x, opts.mid.y);
    await page.mouse.move(pm.x, pm.y, { steps: opts.steps ?? 10 });
    if (opts.tabMid) await page.keyboard.press('Tab');
  }
  await page.mouse.move(p1.x, p1.y, { steps: opts.steps ?? 12 });
  if (opts.tabEnd) await page.keyboard.press('Tab');
  await page.mouse.up();
  if (opts.alt) await page.keyboard.up('Alt');
  if (opts.shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(opts.settleMs ?? 80);
}

export async function clickTile(page, tx, ty) {
  const pt = await tileClientXY(page, tx, ty);
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(80);
}

export async function blurActiveElement(page) {
  await page.evaluate(() => {
    const el = document.activeElement;
    if (el && typeof el.blur === 'function') {
      el.blur();
    }
  });
}

export async function selectTool(page, toolIdOrRail, maybeFlyout, maybeTool) {
  const toolId = maybeTool ?? toolIdOrRail;
  let flyoutId = maybeFlyout ?? null;

  if (!flyoutId) {
    flyoutId = await page.evaluate((tid) => {
      const btn = document.querySelector(`button[data-tool="${tid}"]`);
      const pop = btn?.closest('[popover]');
      return pop?.id ?? null;
    }, toolId);
  }

  if (flyoutId) {
    const isOpen = await page.evaluate((fid) => {
      const el = document.getElementById(fid);
      return Boolean(el && el.matches(':popover-open'));
    }, flyoutId);
    if (!isOpen) {
      await page.click(`[popovertarget="${flyoutId}"]`);
      await page.waitForTimeout(80);
    }
    // Open collapsed smart-subpalette <details> if the tool sits inside one
    const summaryNeedsClick = await page.evaluate(
      ({ fid, tid }) => {
        const btn = document.querySelector(`#${fid} button[data-tool="${tid}"]`);
        const det = btn?.closest('details');
        if (det && !det.open) {
          const sum = det.querySelector('summary');
          if (sum) {
            sum.click();
            return true;
          }
        }
        return false;
      },
      { fid: flyoutId, tid: toolId }
    );
    if (summaryNeedsClick) await page.waitForTimeout(60);
  }

  const selector = flyoutId
    ? `#${flyoutId} button[data-tool="${toolId}"]`
    : `button[data-tool="${toolId}"]`;
  const loc = page.locator(selector).first();
  await loc.scrollIntoViewIfNeeded();
  await loc.click({ force: false });
  await page.waitForTimeout(60);
  // Close popover cleanly so it does not cover the left portion of #city-canvas during drags
  if (flyoutId) {
    await page.evaluate((fid) => {
      const el = document.getElementById(fid);
      if (el && el.matches(':popover-open')) el.hidePopover?.();
    }, flyoutId);
    await page.waitForTimeout(40);
  }
  // Blur toolbar button so src/main.ts focusOnControl does not swallow 'r'/'e'/'q' hotkeys
  await blurActiveElement(page);
}

export async function clickDom(page, selector) {
  await page.waitForSelector(selector, { state: 'attached', timeout: 10_000 });
  await page.click(selector);
  await page.waitForTimeout(60);
  await blurActiveElement(page);
}

export async function readInspectorText(page) {
  return await page.evaluate(() => {
    const insp = document.getElementById('tile-inspector');
    const card = document.getElementById('ux-building-card');
    return {
      text: insp?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      html: insp?.innerHTML ?? '',
      floatingVisible: Boolean(card && !card.hidden),
      floatingText: card && !card.hidden ? card.textContent?.replace(/\s+/g, ' ').trim() ?? '' : '',
    };
  });
}

export async function readAdvisorText(page) {
  return await page.evaluate(() => {
    const growth = document.getElementById('city-growth-advisor');
    const oracles = document.getElementById('oracles-dialog-body');
    const listItems = Array.from(document.querySelectorAll('#growth-build-list .growth-rec-item')).map((el) => ({
      priority: el.getAttribute('data-priority'),
      text: el.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    }));
    const oracleCards = Array.from(document.querySelectorAll('#oracles-dialog-body .advisor-card')).map((el) => ({
      className: el.className,
      text: el.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    }));
    return {
      growthText: growth?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      listItems,
      oracleText: oracles?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      oracleCards,
    };
  });
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePngRgba(buf) {
  const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG signature');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth} colorType=${colorType}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const recon = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[srcOff + i];
      const a = i >= bpp ? recon[dstOff + i - bpp] : 0;
      const b = y > 0 ? recon[dstOff - stride + i] : 0;
      const c = y > 0 && i >= bpp ? recon[dstOff - stride + i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paethPredictor(a, b, c)) & 0xff;
      recon[dstOff + i] = val;
    }
  }

  if (colorType === 6) {
    return { width, height, rgba: recon };
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
    rgba[j] = recon[i];
    rgba[j + 1] = recon[i + 1];
    rgba[j + 2] = recon[i + 2];
    rgba[j + 3] = 255;
  }
  return { width, height, rgba };
}

export function diffRgbaBuffers(a, b, threshold = 8) {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`Image dimension mismatch: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
  const len = a.rgba.length;
  let changed = 0;
  let sumDelta = 0;
  for (let i = 0; i < len; i += 4) {
    const dr = Math.abs(a.rgba[i] - b.rgba[i]);
    const dg = Math.abs(a.rgba[i + 1] - b.rgba[i + 1]);
    const db = Math.abs(a.rgba[i + 2] - b.rgba[i + 2]);
    const maxCh = Math.max(dr, dg, db);
    if (maxCh >= threshold) changed++;
    sumDelta += dr + dg + db;
  }
  const totalPixels = len / 4;
  return {
    totalPixels,
    changedPixels: changed,
    changedPct: (changed / Math.max(1, totalPixels)) * 100,
    meanChannelDelta: sumDelta / Math.max(1, totalPixels * 3),
  };
}

export async function sampleCanvasPatch(page, tx, ty, radiusPx = 36) {
  const pt = await tileClientXY(page, tx, ty);
  const clip = await page.evaluate(
    ({ cx, cy, r }) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const x = Math.max(0, Math.round(cx - r));
      const y = Math.max(0, Math.round(cy - r));
      const width = Math.max(8, Math.min(vw - x, r * 2));
      const height = Math.max(8, Math.min(vh - y, r * 2));
      return { x, y, width, height };
    },
    { cx: pt.x, cy: pt.y, r: radiusPx }
  );
  const buf = await page.screenshot({ clip });
  const img = decodePngRgba(buf);
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let nonBlack = 0;
  const total = img.width * img.height;
  for (let i = 0; i < img.rgba.length; i += 4) {
    const r = img.rgba[i];
    const g = img.rgba[i + 1];
    const b = img.rgba[i + 2];
    rSum += r;
    gSum += g;
    bSum += b;
    if (r > 8 || g > 8 || b > 8) nonBlack++;
  }
  return {
    ...img,
    meanR: rSum / total,
    meanG: gSum / total,
    meanB: bSum / total,
    nonBlackPct: (nonBlack / total) * 100,
  };
}

export async function sampleOverlay2DPatch(page, tx, ty, radiusPx = 18) {
  const pt = await tileClientXY(page, tx, ty);
  return await page.evaluate(
    ({ cx, cy, r }) => {
      const canvas = document.getElementById('city-canvas');
      const rect = canvas.getBoundingClientRect();
      const sx = rect.width > 0 ? canvas.width / rect.width : 1;
      const sy = rect.height > 0 ? canvas.height / rect.height : 1;
      const px = (cx - rect.left) * sx;
      const py = (cy - rect.top) * sy;
      const ctx = canvas.getContext('2d');
      const x0 = Math.max(0, Math.floor(px - r));
      const y0 = Math.max(0, Math.floor(py - r));
      const w = Math.max(1, Math.min(canvas.width - x0, r * 2));
      const h = Math.max(1, Math.min(canvas.height - y0, r * 2));
      const data = ctx.getImageData(x0, y0, w, h).data;
      let nonZeroAlpha = 0;
      let redDominant = 0;
      let greenDominant = 0;
      let violetDominant = 0;
      for (let i = 0; i < data.length; i += 4) {
        const rd = data[i];
        const gr = data[i + 1];
        const bl = data[i + 2];
        const al = data[i + 3];
        if (al > 10) nonZeroAlpha++;
        if (al > 15 && rd > 180 && gr < 120 && bl < 120) redDominant++;
        if (al > 15 && gr > 160 && rd < 120) greenDominant++;
        if (al > 15 && rd > 120 && bl > 170 && gr < 130) violetDominant++;
      }
      return { nonZeroAlpha, redDominant, greenDominant, violetDominant, pixelCount: w * h };
    },
    { cx: pt.x, cy: pt.y, r: radiusPx }
  );
}

export async function get3DCanvasClip(page) {
  return await page.evaluate(() => {
    for (const id of ['city-canvas-3d', 'city-canvas']) {
      const r = document.getElementById(id)?.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) {
        return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
      }
    }
    const vw = document.querySelector('.viewport-wrap')?.getBoundingClientRect();
    return vw && vw.width > 0 && vw.height > 0
      ? { x: Math.round(vw.x), y: Math.round(vw.y), width: Math.round(vw.width), height: Math.round(vw.height) }
      : null;
  });
}

export async function capture3DBuffer(page, opts = {}) {
  await waitFor3DChunksReady(page, opts.timeoutMs ?? 45_000);
  const clip = opts.clipToView !== false ? await get3DCanvasClip(page) : null;
  const buf = await page.screenshot(clip ? { clip } : {});
  return decodePngRgba(buf);
}

export function assertNonBlankNonUniformRgba(decoded, label = 'frame') {
  let nonBlack = 0;
  let sampled = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumR2 = 0;
  let sumG2 = 0;
  let sumB2 = 0;
  const buckets = new Set();

  for (let i = 0; i < decoded.rgba.length; i += 16) {
    const r = decoded.rgba[i];
    const g = decoded.rgba[i + 1];
    const b = decoded.rgba[i + 2];
    sampled++;
    if (r > 10 || g > 10 || b > 10) nonBlack++;
    sumR += r;
    sumG += g;
    sumB += b;
    sumR2 += r * r;
    sumG2 += g * g;
    sumB2 += b * b;
    buckets.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
  }

  const n = Math.max(1, sampled);
  if (nonBlack / n < 0.05) {
    throw new Error(`Screenshot ${label} appears blank/black (nonBlackRatio=${(nonBlack / n).toFixed(3)})`);
  }
  const meanR = sumR / n;
  const meanG = sumG / n;
  const meanB = sumB / n;
  const stdR = Math.sqrt(Math.max(0, sumR2 / n - meanR * meanR));
  const stdG = Math.sqrt(Math.max(0, sumG2 / n - meanG * meanG));
  const stdB = Math.sqrt(Math.max(0, sumB2 / n - meanB * meanB));
  const maxStd = Math.max(stdR, stdG, stdB);

  if (maxStd < 4 || buckets.size < 12) {
    throw new Error(
      `Screenshot ${label} appears uniform/flat (maxStd=${maxStd.toFixed(2)}, distinctBuckets=${buckets.size})`
    );
  }
  return { nonBlackRatio: nonBlack / n, maxStd, distinctBuckets: buckets.size };
}

export async function captureAndVerify3D(page, outPath, opts = {}) {
  await waitFor3DChunksReady(page, opts.timeoutMs ?? 45_000);
  const clip = opts.clipToView !== false ? await get3DCanvasClip(page) : null;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const buf = await page.screenshot(clip ? { path: outPath, clip } : { path: outPath });
  const stat = fs.statSync(outPath);
  if (stat.size < 2048) {
    throw new Error(`Screenshot ${outPath} too small (${stat.size} bytes)`);
  }
  const decoded = decodePngRgba(buf);
  const quality = assertNonBlankNonUniformRgba(decoded, outPath);
  const stats = await page.evaluate(() => window.__isoDebug?.stats3D?.() ?? null);
  return { path: outPath, bytes: stat.size, width: decoded.width, height: decoded.height, stats, quality };
}

export async function measureRoadCommitLatencyMs(page, start, end, opts = {}) {
  const p0 = await tileClientXY(page, start.x, start.y);
  const p1 = await tileClientXY(page, end.x, end.y);
  if (opts.shift) await page.keyboard.down('Shift');
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p1.x, p1.y, { steps: opts.steps ?? 8 });

  // Capture exact in-browser pointerup entry timestamp before mouse.up() triggers commit
  await page.evaluate(() => {
    window.__e2ePointerUpT0 = null;
    window.addEventListener(
      'pointerup',
      () => {
        window.__e2ePointerUpT0 = performance.now();
      },
      { once: true, capture: true }
    );
  });

  const tStart = performance.now();
  await page.mouse.up();
  const commitInfo = await page.evaluate(async () => {
    const t0 = typeof window.__e2ePointerUpT0 === 'number' ? window.__e2ePointerUpT0 : performance.now();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    const firstRafMs = performance.now() - t0;
    const d = window.__isoDebug;
    const stats = d?.stats3D?.() ?? null;
    const pending = stats?.pendingChunks ?? 0;
    if (pending > 0) {
      await new Promise((resolve) => {
        const poll = () => {
          const p = d?.stats3D?.()?.pendingChunks ?? 0;
          if (p === 0) resolve(null);
          else requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      });
    }
    const settledMs = performance.now() - t0;
    return { firstRafMs, settledMs, statsAfter: d?.stats3D?.() ?? null };
  });
  const totalMs = performance.now() - tStart;
  if (opts.shift) await page.keyboard.up('Shift');

  return {
    totalMs: Math.round(totalMs * 100) / 100,
    firstRafMs: Math.round(commitInfo.firstRafMs * 100) / 100,
    settledMs: Math.round(commitInfo.settledMs * 100) / 100,
    statsAfter: commitInfo.statsAfter,
  };
}
