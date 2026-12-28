import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

const CACHE_LIMIT_KEY = 'tamusic_audio_cache_limit_mb_v1';
const BILI_CACHE_DIR = 'bili_cache';

export const CACHE_LIMIT_PRESETS_MB = [200, 500, 1024, 2048, 0] as const;
export type CacheLimitPresetMb = (typeof CACHE_LIMIT_PRESETS_MB)[number];

export interface AudioCacheStats {
  totalBytes: number;
  fileCount: number;
  limitMb: number;
  nativeSupported: boolean;
}

let onMemoryCacheClearedHook: (() => void) | null = null;

export function registerBiliMemoryCacheClearHook(fn: () => void): void {
  onMemoryCacheClearedHook = fn;
}

export function getAudioCacheLimitMb(): number {
  try {
    const raw = localStorage.getItem(CACHE_LIMIT_KEY);
    if (raw === null) return 500;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return n;
  } catch {
    // ignore
  }
  return 500;
}

export function setAudioCacheLimitMb(mb: number): void {
  const safe = Number.isFinite(mb) && mb >= 0 ? Math.round(mb) : 500;
  try {
    localStorage.setItem(CACHE_LIMIT_KEY, String(safe));
  } catch {
    // ignore
  }
}

export function formatCacheBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(0.1, bytes / 1024).toFixed(0)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getProtectedBiliFileKeyFromTrack(track?: { platform?: string; platformId?: string } | null): string | undefined {
  if (!track || track.platform !== 'BL' || !track.platformId) return undefined;
  return track.platformId.replace(/[^0-9A-Za-z_-]/g, '_');
}

export async function getAudioCacheStats(): Promise<AudioCacheStats> {
  const limitMb = getAudioCacheLimitMb();
  if (!Capacitor.isNativePlatform()) {
    return { totalBytes: 0, fileCount: 0, limitMb, nativeSupported: false };
  }
  try {
    const list = await Filesystem.readdir({ path: BILI_CACHE_DIR, directory: Directory.Cache });
    let totalBytes = 0;
    let fileCount = 0;
    for (const f of list.files || []) {
      if (!f.name.endsWith('.m4a') && !f.name.endsWith('.part')) continue;
      totalBytes += Number(f.size || 0);
      if (f.name.endsWith('.m4a')) fileCount += 1;
    }
    return { totalBytes, fileCount, limitMb, nativeSupported: true };
  } catch {
    return { totalBytes: 0, fileCount: 0, limitMb, nativeSupported: true };
  }
}

/**
 * Enforces the user-configured audio cache size limit using LRU (oldest mtime first).
 * Strictly scoped to `Directory.Cache/bili_cache` — NEVER touches offline downloads in `Documents/TAMusic`.
 */
export async function enforceAudioCacheLimit(
  protectedFileKey?: string
): Promise<{ deletedCount: number; freedBytes: number }> {
  if (!Capacitor.isNativePlatform()) return { deletedCount: 0, freedBytes: 0 };
  const limitMb = getAudioCacheLimitMb();
  if (limitMb <= 0) return { deletedCount: 0, freedBytes: 0 };

  const limitBytes = limitMb * 1024 * 1024;
  const targetBytes = Math.floor(limitBytes * 0.88);
  const protectedName = protectedFileKey ? `${protectedFileKey}.m4a` : '';

  try {
    const list = await Filesystem.readdir({ path: BILI_CACHE_DIR, directory: Directory.Cache });
    const now = Date.now();
    const entries = (list.files || [])
      .filter((f) => f.name.endsWith('.m4a') || f.name.endsWith('.part'))
      .map((f) => ({
        name: f.name,
        size: Number(f.size || 0),
        mtime: Number(f.mtime || 0),
      }));

    let totalBytes = entries.reduce((sum, f) => sum + f.size, 0);
    let deletedCount = 0;
    let freedBytes = 0;

    // 1. Clean stale .part files older than 5 minutes first
    for (const f of entries) {
      if (f.name.endsWith('.part') && now - f.mtime > 5 * 60 * 1000) {
        await Filesystem.deleteFile({ path: `${BILI_CACHE_DIR}/${f.name}`, directory: Directory.Cache }).catch(() => {});
        totalBytes = Math.max(0, totalBytes - f.size);
        freedBytes += f.size;
        deletedCount += 1;
      }
    }

    if (totalBytes <= limitBytes) {
      return { deletedCount, freedBytes };
    }

    // 2. Evict oldest .m4a files (LRU) until under targetBytes, protecting the active track
    const evictable = entries
      .filter((f) => f.name.endsWith('.m4a') && f.name !== protectedName)
      .sort((a, b) => a.mtime - b.mtime);

    for (const f of evictable) {
      if (totalBytes <= targetBytes) break;
      await Filesystem.deleteFile({ path: `${BILI_CACHE_DIR}/${f.name}`, directory: Directory.Cache }).catch(() => {});
      totalBytes = Math.max(0, totalBytes - f.size);
      freedBytes += f.size;
      deletedCount += 1;
    }

    return { deletedCount, freedBytes };
  } catch {
    return { deletedCount: 0, freedBytes: 0 };
  }
}

/**
 * Clears audio cache in `Directory.Cache/bili_cache` while protecting the currently playing Bilibili track (if any).
 * NEVER touches user downloads in `Documents/TAMusic`.
 */
export async function clearAudioCache(
  protectedFileKey?: string
): Promise<{ deletedCount: number; freedBytes: number }> {
  onMemoryCacheClearedHook?.();
  if (!Capacitor.isNativePlatform()) return { deletedCount: 0, freedBytes: 0 };

  const protectedName = protectedFileKey ? `${protectedFileKey}.m4a` : '';
  let deletedCount = 0;
  let freedBytes = 0;
  try {
    const list = await Filesystem.readdir({ path: BILI_CACHE_DIR, directory: Directory.Cache });
    for (const f of list.files || []) {
      if (!f.name.endsWith('.m4a') && !f.name.endsWith('.part')) continue;
      if (protectedName && f.name === protectedName) continue;
      await Filesystem.deleteFile({ path: `${BILI_CACHE_DIR}/${f.name}`, directory: Directory.Cache }).catch(() => {});
      deletedCount += 1;
      freedBytes += Number(f.size || 0);
    }
  } catch {
    // directory may not exist
  }
  return { deletedCount, freedBytes };
}
