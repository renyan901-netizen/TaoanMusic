/**
 * Real album cover dominant color extractor ported from folia-major
 * (offscreen 50x50 canvas sampling + 4-bit RGB histogram + weighted median-cut)
 */

const colorCache = new Map<string, [string, string, string]>();

interface RgbBin {
  r: number;
  g: number;
  b: number;
  count: number;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function saturation(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  return max === 0 ? 0 : (max - min) / max;
}

function brightness(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function medianCut(bins: RgbBin[], depth: number): RgbBin[] {
  if (depth === 0 || bins.length <= 1) {
    let rSum = 0, gSum = 0, bSum = 0, total = 0;
    for (const bin of bins) {
      rSum += bin.r * bin.count;
      gSum += bin.g * bin.count;
      bSum += bin.b * bin.count;
      total += bin.count;
    }
    if (total === 0) return [];
    return [{ r: rSum / total, g: gSum / total, b: bSum / total, count: total }];
  }

  let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
  for (const bin of bins) {
    if (bin.r < rMin) rMin = bin.r;
    if (bin.r > rMax) rMax = bin.r;
    if (bin.g < gMin) gMin = bin.g;
    if (bin.g > gMax) gMax = bin.g;
    if (bin.b < bMin) bMin = bin.b;
    if (bin.b > bMax) bMax = bin.b;
  }

  const rRange = rMax - rMin;
  const gRange = gMax - gMin;
  const bRange = bMax - bMin;
  const channel: 'r' | 'g' | 'b' =
    rRange >= gRange && rRange >= bRange ? 'r' : gRange >= bRange ? 'g' : 'b';

  const sorted = [...bins].sort((a, b) => a[channel] - b[channel]);
  const mid = Math.floor(sorted.length / 2);
  return [
    ...medianCut(sorted.slice(0, mid), depth - 1),
    ...medianCut(sorted.slice(mid), depth - 1),
  ];
}

export async function extractCoverColors(
  coverUrl?: string
): Promise<[string, string, string] | null> {
  if (!coverUrl) return null;
  const cached = colorCache.get(coverUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    const timer = setTimeout(() => resolve(null), 4500);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const size = 50;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // 4-bit quantized RGB histogram
        const map = new Map<number, RgbBin>();
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
          const existing = map.get(key);
          if (existing) {
            existing.r = (existing.r * existing.count + r) / (existing.count + 1);
            existing.g = (existing.g * existing.count + g) / (existing.count + 1);
            existing.b = (existing.b * existing.count + b) / (existing.count + 1);
            existing.count += 1;
          } else {
            map.set(key, { r, g, b, count: 1 });
          }
        }

        const clusters = medianCut(Array.from(map.values()), 3);
        if (!clusters.length) {
          resolve(null);
          return;
        }

        // Score clusters by population * vibrance * mid-brightness usability
        const scored = clusters
          .map((c) => {
            const sat = saturation(c.r, c.g, c.b);
            const lum = brightness(c.r, c.g, c.b);
            const lumScore = Math.max(0.2, 1 - Math.abs(lum - 0.52) * 1.4);
            const score = Math.sqrt(c.count) * (0.25 + sat * 1.6) * lumScore;
            return { ...c, score };
          })
          .sort((a, b) => b.score - a.score);

        const c1 = scored[0];
        const c2 = scored[1] || c1;
        const c3 = scored[2] || c2;
        const result: [string, string, string] = [
          rgbToHex(c1.r, c1.g, c1.b),
          rgbToHex(c2.r, c2.g, c2.b),
          rgbToHex(c3.r, c3.g, c3.b),
        ];
        colorCache.set(coverUrl, result);
        resolve(result);
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };

    img.src = coverUrl;
  });
}
