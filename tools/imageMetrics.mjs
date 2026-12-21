// Crispness metrics for a captured frame. Pure and self-contained (no imports, no closures) so tools/artReview.mjs
// can inject its source into a headless page (`edgeMetrics.toString()`) and src/__tests__/imageMetrics.test.ts can
// run it in node on synthetic images.
//
// edgeMetrics(rgba, width, height, crop?) -> { sharp, mean, sd, bright, pixels }
//   rgba    Uint8Array / Uint8ClampedArray, RGBA, width*height*4 (what canvas getImageData returns)
//   crop    optional [x, y, w, h] in pixels of this image (clamped to the image); default is the whole image
//   sharp   edge gradient: mean of |luma(x+1,y)-luma(x,y)| and |luma(x,y+1)-luma(x,y)| over every pixel pair that
//           lies inside the crop (Rec.709 luma, 0..255). Higher = crisper edges.
//   mean    mean luma 0..255
//   sd      standard deviation of luma
//   bright  share of pixels with luma > 200, 0..1
export function edgeMetrics(rgba, width, height, crop) {
  let x0 = 0, y0 = 0, w = width, h = height;
  if (crop) {
    x0 = Math.max(0, Math.min(width, Math.round(crop[0])));
    y0 = Math.max(0, Math.min(height, Math.round(crop[1])));
    w = Math.max(0, Math.min(width - x0, Math.round(crop[2])));
    h = Math.max(0, Math.min(height - y0, Math.round(crop[3])));
  }
  const n = w * h;
  if (n === 0) return { sharp: 0, mean: 0, sd: 0, bright: 0, pixels: 0 };
  const luma = new Float32Array(n);
  let sum = 0, sumSq = 0, bright = 0;
  for (let y = 0; y < h; y++) {
    let src = ((y0 + y) * width + x0) * 4;
    let dst = y * w;
    for (let x = 0; x < w; x++, src += 4, dst++) {
      const l = 0.2126 * rgba[src] + 0.7152 * rgba[src + 1] + 0.0722 * rgba[src + 2];
      luma[dst] = l;
      sum += l;
      sumSq += l * l;
      if (l > 200) bright++;
    }
  }
  let edge = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const l = luma[row + x];
      if (x + 1 < w) edge += Math.abs(luma[row + x + 1] - l);
      if (y + 1 < h) edge += Math.abs(luma[row + w + x] - l);
    }
  }
  const pairs = (w - 1) * h + w * (h - 1);
  const mean = sum / n;
  return {
    sharp: pairs > 0 ? edge / pairs : 0,
    mean,
    sd: Math.sqrt(Math.max(0, sumSq / n - mean * mean)),
    bright: bright / n,
    pixels: n,
  };
}
