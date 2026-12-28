import { get as idbGet, set as idbSet } from 'idb-keyval';
import type { LyricLine } from '../types/music';

export interface CustomLyricBinding {
  trackId: string;
  lyrics?: LyricLine[]; // undefined = keep auto lyrics, [] = explicitly cleared
  offsetSec: number;
  matchedLabel?: string;
  confirmed?: boolean;
  updatedAt: number;
}

const STORAGE_KEY = 'tamusic_custom_lyrics_v1';
let cacheMap: Record<string, CustomLyricBinding> | null = null;
let loadPromise: Promise<Record<string, CustomLyricBinding>> | null = null;

async function ensureLoaded(): Promise<Record<string, CustomLyricBinding>> {
  if (cacheMap) return cacheMap;
  if (!loadPromise) {
    loadPromise = idbGet<Record<string, CustomLyricBinding>>(STORAGE_KEY)
      .then((saved) => {
        cacheMap = saved && typeof saved === 'object' ? { ...saved } : {};
        return cacheMap;
      })
      .catch(() => {
        cacheMap = {};
        return cacheMap;
      });
  }
  return loadPromise;
}

function persistMap(map: Record<string, CustomLyricBinding>) {
  // Keep latest 200 bindings to avoid unbounded IndexedDB growth
  const entries = Object.entries(map);
  if (entries.length > 200) {
    entries.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
    const trimmed: Record<string, CustomLyricBinding> = {};
    for (const [k, v] of entries.slice(0, 180)) {
      trimmed[k] = v;
    }
    cacheMap = trimmed;
    void idbSet(STORAGE_KEY, trimmed).catch(() => {});
    return;
  }
  void idbSet(STORAGE_KEY, map).catch(() => {});
}

export async function getCustomLyricBinding(trackId: string): Promise<CustomLyricBinding | null> {
  if (!trackId) return null;
  const map = await ensureLoaded();
  return map[trackId] || null;
}

export async function saveCustomLyricBinding(
  trackId: string,
  patch: { lyrics?: LyricLine[]; offsetSec?: number; matchedLabel?: string; confirmed?: boolean }
): Promise<CustomLyricBinding> {
  const map = await ensureLoaded();
  const prev = map[trackId];
  const next: CustomLyricBinding = {
    trackId,
    lyrics: patch.lyrics !== undefined ? patch.lyrics : prev?.lyrics,
    offsetSec: patch.offsetSec !== undefined ? patch.offsetSec : prev?.offsetSec ?? 0,
    matchedLabel: patch.matchedLabel !== undefined ? patch.matchedLabel : prev?.matchedLabel,
    confirmed: patch.confirmed !== undefined ? patch.confirmed : prev?.confirmed,
    updatedAt: Date.now(),
  };
  map[trackId] = next;
  persistMap(map);
  return next;
}

export async function saveCustomLyricOffset(trackId: string, offsetSec: number): Promise<void> {
  if (!trackId) return;
  const map = await ensureLoaded();
  const prev = map[trackId];
  if (offsetSec === 0 && (!prev || prev.lyrics === undefined)) {
    delete map[trackId];
  } else {
    map[trackId] = {
      trackId,
      lyrics: prev?.lyrics,
      offsetSec: Number(offsetSec.toFixed(1)),
      matchedLabel: prev?.matchedLabel,
      confirmed: true,
      updatedAt: Date.now(),
    };
  }
  persistMap(map);
}

export async function clearCustomLyricBinding(trackId: string): Promise<void> {
  if (!trackId) return;
  const map = await ensureLoaded();
  map[trackId] = {
    trackId,
    lyrics: [],
    offsetSec: 0,
    matchedLabel: undefined,
    updatedAt: Date.now(),
  };
  persistMap(map);
}

/**
 * Strips Bilibili-style noise (e.g. "P12 · ", "【纯享版】", "(无损音质)", "Live", "翻唱")
 * and prioritizes 《...》 song titles to maximize online lyric match accuracy.
 */
export function cleanTitleForLyricSearch(rawTitle: string, artist?: string): string {
  let s = String(rawTitle || '').trim();
  // Remove leading multi-P prefix like "P12 · " or "03. "
  s = s.replace(/^P\d+\s*[·\-_.\s]+/i, '').replace(/^\d{1,3}\s*[·\-_.\s]+/, '');

  // If title has 《SongName》, extract it (plus any clean artist hint)
  const bookMatch = s.match(/《([^》]{1,40})》/);
  if (bookMatch?.[1]) {
    const songName = bookMatch[1].trim();
    // Look for a short 【Artist】 tag right next to it (like 【薛之谦】)
    const bracketArtist = s
      .replace(bookMatch[0], '')
      .match(/【([^】]{1,16})】/)?.[1]
      ?.replace(/纯享|无损|翻唱|现场|完整版|高音质|官方|MV|Live/gi, '')
      .trim();
    if (bracketArtist && bracketArtist !== songName) {
      return `${songName} ${bracketArtist}`.trim();
    }
    return songName;
  }

  // Strip common bracketed/parenthesized noise tags
  s = s
    .replace(/【[^】]*(?:纯享|无损|高音质|翻唱|完整版|合集|专辑|现场|演唱会|官方|音质|歌词|字幕|MV|HD|4K|Hi-Res|FLAC)[^】]*】/gi, ' ')
    .replace(/\([^)]*(?:纯享|无损|高音质|翻唱|完整版|现场|Live|MV|Official|Cover|HD|4K|Remix)[^)]*\)/gi, ' ')
    .replace(/（[^）]*(?:纯享|无损|高音质|翻唱|完整版|现场|Live|MV|翻唱版)[^）]*）/gi, ' ')
    .replace(/[【】\[\]「」『』]/g, ' ')
    .replace(/\b(?:official|music\s*video|mv|live|cover|hd|4k|flac|hi-res|320k)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (s.length > 32) {
    // Take first meaningful segment before separator
    const firstSeg = s.split(/[|｜/／—–]/)[0]?.trim();
    if (firstSeg && firstSeg.length >= 2) s = firstSeg;
  }

  const cleanArtist =
    artist && !/B站|UP主|合集|音乐|音频/i.test(artist) ? artist.trim() : '';
  if (cleanArtist && !s.toLowerCase().includes(cleanArtist.toLowerCase())) {
    return `${s} ${cleanArtist}`.trim();
  }
  return s || rawTitle.trim();
}
