import type { LyricLine, LyricWord } from '../types/music';

/**
 * Parses:
 * - Netease YRC: [startMs,durMs](wordStartMs,wordDurMs,0)char
 * - Kugou KRC: [startMs,durMs]<relStartMs,wordDurMs,0>char + [language:base64]
 * - Enhanced LRC: [mm:ss.xx]<mm:ss.xx>word
 * - Standard LRC: [mm:ss.xx]text
 */
export function parseLrc(rawLrc: string, rawTranslation?: string): LyricLine[] {
  if (!rawLrc || !rawLrc.trim()) return [];

  const lines: LyricLine[] = [];
  const rows = rawLrc.split(/\r?\n/);

  const yrcKrcLineRegex = /^\[(\d+),(\d+)\](.*)$/;
  const yrcWordRegex = /\((\d+),(\d+),\d+\)([^(]*)/g;
  const krcWordRegex = /<(\d+),(\d+)(?:,\d+)?>([^<]*)/g;
  const lrcTagRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const inlineWordRegex = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;

  let krcTranslations: string[] = [];

  for (const row of rows) {
    const trimmed = row.trim();
    if (!trimmed) continue;

    // Extract KRC embedded [language:<base64>] translations
    if (trimmed.startsWith('[language:') && trimmed.endsWith(']')) {
      try {
        const b64 = trimmed.slice(10, -1);
        const jsonStr = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
        const parsed = JSON.parse(jsonStr) as { content?: Array<{ type?: number; lyricContent?: string[][] }> };
        const transBlock = parsed.content?.find((c) => c.type === 1);
        if (transBlock?.lyricContent) {
          krcTranslations = transBlock.lyricContent.map((arr) => arr.join(''));
        }
      } catch {
        // ignore malformed language header
      }
      continue;
    }

    // Ignore Netease JSON metadata lines like {"t":0,"c":[...]}
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      continue;
    }

    // 1. Try YRC or KRC line: [startMs,durationMs]...
    const ykMatch = trimmed.match(yrcKrcLineRegex);
    if (ykMatch) {
      const startMs = Number(ykMatch[1]);
      const startSec = startMs / 1000;
      const body = ykMatch[3];

      if (body.includes('(') && yrcWordRegex.test(body)) {
        const words: LyricWord[] = [];
        let fullText = '';
        let wm: RegExpExecArray | null;
        yrcWordRegex.lastIndex = 0;
        while ((wm = yrcWordRegex.exec(body)) !== null) {
          const wt = Number(wm[1]) / 1000;
          const wd = Number(wm[2]) / 1000;
          const text = wm[3];
          words.push({ t: wt, d: wd, text });
          fullText += text;
        }
        if (fullText.trim()) {
          lines.push({ t: startSec, text: fullText.trim(), words });
        }
        continue;
      }

      if (body.includes('<') && krcWordRegex.test(body)) {
        const words: LyricWord[] = [];
        let fullText = '';
        let wm: RegExpExecArray | null;
        krcWordRegex.lastIndex = 0;
        while ((wm = krcWordRegex.exec(body)) !== null) {
          const relMs = Number(wm[1]);
          const durMs = Number(wm[2]);
          const text = wm[3];
          words.push({ t: (startMs + relMs) / 1000, d: durMs / 1000, text });
          fullText += text;
        }
        if (fullText.trim()) {
          lines.push({ t: startSec, text: fullText.trim(), words });
        }
        continue;
      }
    }

    // 2. Standard / Enhanced LRC
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    lrcTagRegex.lastIndex = 0;
    while ((match = lrcTagRegex.exec(trimmed)) !== null) {
      const min = Number(match[1]);
      const sec = Number(match[2]);
      const msStr = match[3] || '0';
      const ms = msStr.length === 2 ? Number(msStr) * 10 : msStr.length === 1 ? Number(msStr) * 100 : Number(msStr);
      timestamps.push(min * 60 + sec + ms / 1000);
    }

    if (!timestamps.length) continue;

    const rawText = trimmed.replace(lrcTagRegex, '').trim();
    if (!rawText) continue;

    let words: LyricWord[] | undefined;
    let cleanText = rawText;
    if (rawText.includes('<') && inlineWordRegex.test(rawText)) {
      words = [];
      cleanText = '';
      inlineWordRegex.lastIndex = 0;
      let wm: RegExpExecArray | null;
      while ((wm = inlineWordRegex.exec(rawText)) !== null) {
        const min = Number(wm[1]);
        const sec = Number(wm[2]);
        const msStr = wm[3] || '0';
        const ms = msStr.length === 2 ? Number(msStr) * 10 : msStr.length === 1 ? Number(msStr) * 100 : Number(msStr);
        const wt = min * 60 + sec + ms / 1000;
        const wtext = wm[4];
        words.push({ t: wt, d: 0.4, text: wtext });
        cleanText += wtext;
      }
      for (let i = 0; i < words.length - 1; i++) {
        words[i].d = Math.max(0.08, words[i + 1].t - words[i].t);
      }
      cleanText = cleanText.trim();
    }

    for (const t of timestamps) {
      lines.push({ t, text: cleanText, words });
    }
  }

  // Attach KRC embedded translations by index if present
  if (krcTranslations.length && krcTranslations.length === lines.length) {
    for (let i = 0; i < lines.length; i++) {
      if (krcTranslations[i]?.trim()) {
        lines[i].translation = krcTranslations[i].trim();
      }
    }
  }

  lines.sort((a, b) => a.t - b.t);

  // Merge external LRC translation with greedy +-1.0s matching (from folia-major)
  if (rawTranslation && rawTranslation.trim()) {
    const tLines = parseLrc(rawTranslation);
    for (const line of lines) {
      let best: LyricLine | undefined;
      let bestDelta = 1.0;
      for (const tl of tLines) {
        const d = Math.abs(tl.t - line.t);
        if (d < bestDelta) {
          bestDelta = d;
          best = tl;
        }
      }
      if (best) line.translation = best.text;
    }
  }

  return lines;
}

export function serializeLrc(lines: LyricLine[]): string {
  return lines
    .map((line) => {
      const m = Math.floor(line.t / 60);
      const s = Math.floor(line.t % 60);
      const cs = Math.floor((line.t % 1) * 100);
      return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}]${line.text}`;
    })
    .join('\n');
}
