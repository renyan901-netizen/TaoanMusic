import { get as idbGet, set as idbSet } from 'idb-keyval';
import type { UnifiedTrack } from '../types/music';

const LIKED_TRACKS_CACHE_PREFIX = 'tamusic_liked_tracks_cache_v1:';
const COVER_WALL_LAYOUT_KEY = 'tamusic_cover_wall_layout_v1';

// In-memory hot cache for instant 0ms re-open of "我喜欢的音乐" & any playlist Cover Wall
const likedMemoryCache = new Map<string, UnifiedTrack[]>();

// In-memory LRU pool of preloaded & decoded HTMLImageElement instances (capped conservatively to avoid WebView OOM)
const MAX_WARM_IMAGES = 140;
const warmImagePool = new Map<string, HTMLImageElement>();
const inflightUrls = new Set<string>();

// Remember last pan/zoom camera position per playlist key during session
const wallCameraMemory = new Map<string, { x: number; y: number; scale: number }>();

/**
 * Returns a fast lightweight square thumbnail URL for Cover Wall tiles (~12KB instead of 300KB full-res)
 * while keeping full-res coverUrl intact for expanded Cover Posters.
 */
export function getFastWallThumbUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  // Netease Cloud Music CDN supports ?param=240y240
  if (/music\.126\.net/i.test(trimmed)) {
    if (/\?param=\d+y\d+/i.test(trimmed)) {
      return trimmed.replace(/\?param=\d+y\d+/i, '?param=240y240');
    }
    return `${trimmed}${trimmed.includes('?') ? '&' : '?'}param=240y240`;
  }
  // QQ Music CDN supports T002R300x300M000
  if (/T002R\d+x\d+M000/i.test(trimmed)) {
    return trimmed.replace(/T002R\d+x\d+M000/i, 'T002R300x300M000');
  }
  // Kugou CDN supports /{size}/ -> /240/
  if (/kugou\.com/i.test(trimmed) && /\/(400|480|500|720|1080)\//.test(trimmed)) {
    return trimmed.replace(/\/(400|480|500|720|1080)\//, '/240/');
  }
  return trimmed;
}

export function isCoverWarmed(url?: string): boolean {
  if (!url) return false;
  return warmImagePool.has(url);
}

/**
 * Preloads & decodes cover thumbnails in throttled concurrent batches so "我喜欢的音乐"
 * Cover Wall opens instantaneously without blank tiles or network stalls.
 */
export function warmCoverWallThumbnails(
  tracks: UnifiedTrack[],
  options?: { maxCount?: number; concurrency?: number }
): void {
  if (typeof window === 'undefined' || !tracks.length) return;
  const maxCount = options?.maxCount ?? 96;
  const concurrency = options?.concurrency ?? 4;

  const queue: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < tracks.length && queue.length < maxCount; i++) {
    const thumb = getFastWallThumbUrl(tracks[i]?.coverUrl);
    if (!thumb || seen.has(thumb) || warmImagePool.has(thumb) || inflightUrls.has(thumb)) continue;
    seen.add(thumb);
    queue.push(thumb);
  }
  if (!queue.length) return;

  let cursor = 0;
  const runWorker = () => {
    while (cursor < queue.length) {
      const url = queue[cursor++];
      if (warmImagePool.has(url) || inflightUrls.has(url)) continue;
      inflightUrls.add(url);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      const finish = (ok: boolean) => {
        inflightUrls.delete(url);
        if (ok) {
          warmImagePool.set(url, img);
          if (warmImagePool.size > MAX_WARM_IMAGES) {
            const oldestKey = warmImagePool.keys().next().value;
            if (oldestKey) warmImagePool.delete(oldestKey);
          }
        }
        runWorker();
      };
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => finish(true)).catch(() => finish(true));
        } else {
          finish(true);
        }
      };
      img.onerror = () => finish(false);
      img.src = url;
      return;
    }
  };

  for (let w = 0; w < Math.min(concurrency, queue.length); w++) {
    runWorker();
  }
}

function compactTrackForCache(t: UnifiedTrack): UnifiedTrack {
  return {
    ...t,
    streamUrl: undefined,
    lyrics: undefined,
  };
}

export function getCachedLikedTracksSync(tabKey: string): UnifiedTrack[] | null {
  return likedMemoryCache.get(tabKey) || null;
}

export async function loadCachedLikedTracks(tabKey: string): Promise<UnifiedTrack[] | null> {
  const mem = likedMemoryCache.get(tabKey);
  if (mem && mem.length > 0) return mem;
  try {
    const saved = await idbGet<UnifiedTrack[]>(`${LIKED_TRACKS_CACHE_PREFIX}${tabKey}`);
    if (Array.isArray(saved) && saved.length > 0) {
      likedMemoryCache.set(tabKey, saved);
      return saved;
    }
  } catch {
    // ignore storage read error
  }
  return null;
}

export function saveCachedLikedTracks(tabKey: string, list: UnifiedTrack[]): void {
  if (!list.length) return;
  likedMemoryCache.set(tabKey, list);
  const compact = list.slice(0, 1500).map(compactTrackForCache);
  void idbSet(`${LIKED_TRACKS_CACHE_PREFIX}${tabKey}`, compact).catch(() => {});
}

export function getWallCamera(cacheKey: string): { x: number; y: number; scale: number } | null {
  return wallCameraMemory.get(cacheKey) || null;
}

export function saveWallCamera(cacheKey: string, cam: { x: number; y: number; scale: number }): void {
  wallCameraMemory.set(cacheKey, cam);
  if (wallCameraMemory.size > 24) {
    const oldest = wallCameraMemory.keys().next().value;
    if (oldest) wallCameraMemory.delete(oldest);
  }
}

export function getSavedWallLayoutMode(): string | null {
  try {
    return localStorage.getItem(COVER_WALL_LAYOUT_KEY);
  } catch {
    return null;
  }
}

export function saveWallLayoutMode(mode: string): void {
  try {
    localStorage.setItem(COVER_WALL_LAYOUT_KEY, mode);
  } catch {
    // ignore
  }
}
