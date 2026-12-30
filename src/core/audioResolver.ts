import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { AudioQuality, UnifiedTrack } from '../types/music';
import type { ResolveResult } from '../types/source';
import { useSourceStore } from '../store/useSourceStore';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { resolveUrlWithLxScript } from './lxSandbox';
import {
  rankSourcesForPlatform,
  recordSourceFailure,
  recordSourceSuccess,
} from './sourceHealth';
import { scheduleAutoSourceProbeOnPlayback } from './sourceProbe';
import { resolveWyOfficialUrl, searchWy } from './providers/wyProvider';
import { searchTx } from './providers/txProvider';
import { resolveKgLegacyUrl, searchKg } from './providers/kgProvider';
import { searchKw } from './providers/kwProvider';
import { searchMg } from './providers/mgProvider';
import { resolveBiliAudioUrl } from './providers/biliProvider';
import { buildNavidromeStreamUrl } from './providers/navidromeProvider';

export interface ResolveOptions {
  forceFresh?: boolean;
  excludeSourceIds?: string[];
  qualityOverride?: AudioQuality;
  strictQuality?: boolean;
  isPreResolve?: boolean;
}

async function isLocalFileAlive(localPath?: string, localUri?: string): Promise<boolean> {
  if (!localPath && !localUri) return false;
  if (!Capacitor.isNativePlatform()) return Boolean(localUri);
  if (localPath) {
    try {
      const st = await Filesystem.stat({ path: localPath, directory: Directory.Documents });
      return (st.size ?? 1) > 0;
    } catch {
      return false;
    }
  }
  const uri = localUri || '';
  const capMatch = uri.match(/_capacitor_file_(\/.*)$/);
  if (capMatch?.[1]) {
    try {
      const st = await Filesystem.stat({ path: decodeURIComponent(capMatch[1]) });
      return (st.size ?? 1) > 0;
    } catch {
      return false;
    }
  }
  if (uri.startsWith('file://')) {
    try {
      const st = await Filesystem.stat({ path: uri });
      return (st.size ?? 1) > 0;
    } catch {
      return false;
    }
  }
  return Boolean(uri);
}

/**
 * Dual-insurance audio URL resolution pipeline:
 * 1. Local file or downloaded offline audio -> direct URI (skipped on explicit source switch / forceFresh, auto-pruned if deleted)
 * 2. Navidrome -> direct Subsonic stream URL
 * 3. Online tracks:
 *    - official_first: official logged-in account -> active LX -> backup LX -> free fallback
 *    - lx_first: active LX -> backup LX -> official logged-in account -> free fallback
 * 4. autoFallback: cross-platform search (same title + artist, duration diff <= 3s) & re-resolve
 */
export async function resolveTrackAudio(
  track: UnifiedTrack,
  options: ResolveOptions = {}
): Promise<ResolveResult | null> {
  const {
    forceFresh = false,
    excludeSourceIds = [],
    qualityOverride,
    strictQuality = false,
    isPreResolve = false,
  } = options;
  const excluded = new Set(excludeSourceIds);
  // Merge user-blacklisted sources for this track
  const userBlocked = useSourceStore.getState().blacklistedSourceTracks?.[track.id] || [];
  for (const b of userBlocked) excluded.add(b);
  // Built-in known bad-match rule: Annie v7 returns a wrong non-music audio for 《拉过勾的》
  if (track.title && track.title.includes('拉过勾的')) {
    excluded.add('lx_builtin_annie_v7');
    excluded.add('安妮v7');
    excluded.add('安妮独家音源');
  }
  const hasRemoteId = Boolean(track.platformId || track.songmid || track.hash);

  // 1. Local file or offline download (bypass when user explicitly switches source via forceFresh, or if previously failed)
  if (track.localUri && (!forceFresh || !hasRemoteId) && !excluded.has('local')) {
    const alive = await isLocalFileAlive(undefined, track.localUri);
    if (alive) {
      return {
        url: track.localUri,
        quality: track.quality,
        sourceLabel: '本地无损',
        sourceId: 'local',
      };
    }
  }

  if (!forceFresh && !excluded.has('offline')) {
    const downloaded = useLibraryStore
      .getState()
      .downloads.find((d) => d.trackId === track.id && d.status === 'done' && d.localUri);
    if (downloaded?.localUri) {
      const alive = await isLocalFileAlive(downloaded.localPath, downloaded.localUri);
      if (alive) {
        return {
          url: downloaded.localUri,
          quality: downloaded.quality,
          sourceLabel: '离线缓存',
          sourceId: 'offline',
        };
      }
      // File was deleted externally in File Manager -> auto-prune stale download record
      useLibraryStore.getState().removeDownload(downloaded.id);
    }
  }

  // 2. Navidrome direct stream
  if (track.platform === 'Navidrome') {
    if (track.streamUrl) {
      return { url: track.streamUrl, quality: track.quality, sourceLabel: 'Navidrome', sourceId: 'navidrome' };
    }
    const naviCfg = useSourceStore.getState().navidrome;
    if (naviCfg.serverUrl && track.platformId) {
      return {
        url: buildNavidromeStreamUrl(naviCfg, track.platformId),
        quality: track.quality,
        sourceLabel: 'Navidrome',
        sourceId: 'navidrome',
      };
    }
  }

  // 2b. Bilibili Music Video Pure Audio (direct anonymous DASH audio cache, zero LX / VIP required — NEVER fall back to LX!)
  if (track.platform === 'BL') {
    const bvid = track.platformId || track.songmid;
    if (bvid) {
      const t0 = Date.now();
      let biliUri = await resolveBiliAudioUrl(bvid, track.duration);
      // Retry once after brief backoff (recovers transient iOS lock-screen / CDN hiccups)
      if (!biliUri && !isPreResolve) {
        await new Promise((r) => setTimeout(r, 650));
        biliUri = await resolveBiliAudioUrl(bvid, track.duration);
      }
      if (biliUri) {
        return {
          url: biliUri,
          quality: '320k',
          sourceLabel: 'B站纯音频',
          sourceId: 'bili_direct',
        };
      }
    }
    return null;
  }

  // Offline demo track without remote ID
  if (!track.platformId && !track.songmid && !track.hash && !track.streamUrl) {
    return null;
  }

  // Non-blocking debounced trigger: if first launch / >6h expired / recovered from offline,
  // kick off gentle background probing 1.8s after song resolution starts (resets on rapid song skips)
  scheduleAutoSourceProbeOnPlayback(1800);

  const srcState = useSourceStore.getState();
  const isIos = Capacitor.getPlatform() === 'ios';
  const blockIosLossless = isIos && !srcState.iosAllowLossless;
  const rawQuality = qualityOverride || srcState.preferredQuality;
  // iOS defaults to 320k CBR to avoid AVPlayer HTTP FLAC seek offset; users can opt into Hi-Res/FLAC explicitly
  const targetQuality: AudioQuality =
    blockIosLossless && (rawQuality === 'Hi-Res' || rawQuality === 'FLAC') ? '320k' : rawQuality;
  const activeChannel = srcState.getActiveChannelInfo();

  // Only reuse cached streamUrl if NOT forceFresh, resolved by active source, AND matches targetQuality
  if (
    !forceFresh &&
    track.streamUrl &&
    /^https?:\/\//i.test(track.streamUrl) &&
    track.resolvedBy &&
    track.resolvedBy === activeChannel.shortName &&
    track.quality === targetQuality &&
    !(blockIosLossless && /\.flac(\?|$)/i.test(track.streamUrl)) &&
    !excluded.has(track.resolvedBy)
  ) {
    return {
      url: track.streamUrl,
      quality: track.quality,
      sourceLabel: track.resolvedBy,
      sourceId: track.resolvedBy,
    };
  }

  const tryOfficial = async (target: UnifiedTrack): Promise<ResolveResult | null> => {
    if (target.platform === 'WY' && target.platformId && !excluded.has('official_wy')) {
      const wyAcc = srcState.accounts.find((a) => a.id === 'wy');
      const res = await resolveWyOfficialUrl(
        target.platformId,
        targetQuality,
        wyAcc?.loggedIn ? wyAcc.cookie : undefined
      );
      if (res?.url && (!strictQuality || res.quality === targetQuality)) {
        return {
          url: res.url,
          quality: res.quality,
          sourceLabel: wyAcc?.loggedIn ? 'WY官方' : 'WY公共直链',
          sourceId: 'official_wy',
        };
      }
    }
    if (target.platform === 'KG' && target.hash && !excluded.has('official_kg') && (!strictQuality || targetQuality === '128k')) {
      const kgUrl = await resolveKgLegacyUrl(target.hash);
      if (kgUrl) {
        return { url: kgUrl, quality: '128k', sourceLabel: 'KG公共直链', sourceId: 'official_kg' };
      }
    }
    return null;
  };

  const trySingleLxScript = async (
    script: (typeof srcState.lxSources)[number],
    target: UnifiedTrack,
    activeId?: string
  ): Promise<ResolveResult> => {
    const startAt = Date.now();
    try {
      const res = await resolveUrlWithLxScript(script, target, targetQuality, strictQuality);
      recordSourceSuccess(script.id, target.platform, Date.now() - startAt);
      const isBackup = Boolean(activeId && script.id !== activeId);
      return {
        url: res.url,
        quality: res.quality,
        sourceLabel: script.shortName,
        sourceId: script.id,
        fallbackUsed: isBackup,
        fallbackReason: isBackup ? `极速竞速切至「${script.shortName}」` : undefined,
      };
    } catch (err) {
      recordSourceFailure(script.id, target.platform);
      throw err;
    }
  };

  /**
   * Hedged Parallel Racing Pool:
   * - Fires the #1 ranked healthy source at t = 0ms.
   * - If it resolves within 550ms -> zero extra requests!
   * - If it fails or takes > 550ms -> races top 3 healthy backup sources in parallel; fastest valid URL wins!
   */
  const tryLxPool = async (target: UnifiedTrack): Promise<ResolveResult | null> => {
    const active = srcState.getActiveLxSource();
    const ranked = rankSourcesForPlatform(srcState.lxSources, active?.id, target.platform, excluded, 8);
    if (!ranked.length) return null;

    const primary = ranked[0];
    const backups = ranked.slice(1, 4); // Top 3 healthy backups for hedged race
    const extraBackups = ranked.slice(4, 6);

    const raceFirst = (tasks: Promise<ResolveResult>[]): Promise<ResolveResult | null> =>
      new Promise((resolve) => {
        if (!tasks.length) {
          resolve(null);
          return;
        }
        let settled = false;
        let pending = tasks.length;
        for (const p of tasks) {
          p.then((val) => {
            if (!settled && val?.url) {
              settled = true;
              resolve(val);
            }
          }).catch(() => {
            pending -= 1;
            if (!settled && pending <= 0) {
              resolve(null);
            }
          });
        }
      });

    // Phase 1: Hedged race (primary immediately + backups launched after 550ms OR immediately on primary error)
    const hedgedResult = await new Promise<ResolveResult | null>((resolve) => {
      let settled = false;
      let backupsStarted = false;
      let remaining = 1;
      let hedgeTimer: ReturnType<typeof setTimeout> | null = null;

      const finish = (val: ResolveResult | null) => {
        if (settled) return;
        settled = true;
        if (hedgeTimer) clearTimeout(hedgeTimer);
        resolve(val);
      };

      const launchBackups = () => {
        if (settled || backupsStarted) return;
        backupsStarted = true;
        if (!backups.length) {
          if (remaining <= 0) finish(null);
          return;
        }
        remaining += backups.length;
        for (const script of backups) {
          trySingleLxScript(script, target, active?.id)
            .then((val) => {
              if (val?.url) finish(val);
              else {
                remaining -= 1;
                if (remaining <= 0) finish(null);
              }
            })
            .catch(() => {
              remaining -= 1;
              if (remaining <= 0) finish(null);
            });
        }
      };

      hedgeTimer = setTimeout(launchBackups, 550);

      trySingleLxScript(primary, target, active?.id)
        .then((val) => {
          if (val?.url) finish(val);
          else {
            remaining -= 1;
            launchBackups();
          }
        })
        .catch(() => {
          remaining -= 1;
          launchBackups();
        });
    });

    if (hedgedResult) return hedgedResult;

    // Phase 2: If all 4 top sources failed, race remaining 2 reserve sources in parallel
    if (extraBackups.length) {
      return raceFirst(extraBackups.map((s) => trySingleLxScript(s, target, active?.id)));
    }
    return null;
  };

  const resolveSingle = async (target: UnifiedTrack): Promise<ResolveResult | null> => {
    // Respect explicit activeSourceMode first: if user explicitly activated an LX source, try LX first unless official mode is active
    const preferOfficial =
      srcState.activeSourceMode === 'official' ||
      (srcState.resolvePriority === 'official_first' &&
        srcState.accounts.some((a) => a.loggedIn && a.code === target.platform));

    if (preferOfficial) {
      const off = await tryOfficial(target);
      if (off) return off;
      const lx = await tryLxPool(target);
      if (lx) return lx;
    } else {
      const lx = await tryLxPool(target);
      if (lx) return lx;
      const off = await tryOfficial(target);
      if (off) return off;
    }
    return null;
  };

  const primary = await resolveSingle(track);
  if (primary) {
    return primary;
  }

  // 4. Cross-platform Auto-Fallback across all 5 LX platforms (WY / TX / KG / KW / MG, duration diff <= 4s)
  if (srcState.autoFallback) {
    const keyword = `${track.title} ${track.artist}`;
    const safeSearch = (p: Promise<UnifiedTrack[]>) =>
      Promise.race([p.catch(() => [] as UnifiedTrack[]), new Promise<UnifiedTrack[]>((r) => setTimeout(() => r([]), 4500))]);

    const searchTasks: Promise<UnifiedTrack[]>[] = [];
    // Prioritize KW (Kuwo) first in fallback pool since 27/27 LX sources support KW with high hit rate
    if (track.platform !== 'KW') searchTasks.push(safeSearch(searchKw(keyword, 5)));
    if (track.platform !== 'WY') searchTasks.push(safeSearch(searchWy(keyword, 5)));
    if (track.platform !== 'TX') searchTasks.push(safeSearch(searchTx(keyword, 5)));
    if (track.platform !== 'KG') searchTasks.push(safeSearch(searchKg(keyword, 5)));
    if (track.platform !== 'MG') searchTasks.push(safeSearch(searchMg(keyword, 5)));
    const groups = await Promise.all(searchTasks);
    const candidates = groups.flat();

    const normTitle = track.title.toLowerCase().slice(0, 4);
    const matchedList = candidates.filter(
      (c) =>
        c.title.toLowerCase().includes(normTitle) &&
        Math.abs((c.duration || 0) - (track.duration || 0)) <= 4
    );

    // Try up to 2 best cross-platform matches (in case the first fallback platform fails to resolve)
    for (const matched of matchedList.slice(0, 2)) {
      const fallbackRes = await resolveSingle(matched);
      if (fallbackRes) {
        return {
          ...fallbackRes,
          fallbackUsed: true,
          fallbackReason: `原源受限 · 已自动换源至 ${matched.platform} (${fallbackRes.sourceLabel})`,
        };
      }
    }
  }
  return null;
}

/**
 * Resolves a playable audio URL strictly from ONE specific source (bypassing blacklists
 * and never mutating source health stats or triggering auto-probes).
 * Used for auditioning blacklisted track-source pairs before deciding whether to unblacklist.
 */
export async function resolveTrackAudioFromSpecificSource(
  track: UnifiedTrack,
  sourceId: string,
  sourceLabel?: string,
  quality: AudioQuality = '320k'
): Promise<ResolveResult | null> {
  const srcState = useSourceStore.getState();

  // 1. Bilibili direct audio
  if (sourceId === 'bili_direct' || track.platform === 'BL') {
    const bvid = track.platformId || track.songmid;
    if (!bvid) return null;
    const biliUri = await resolveBiliAudioUrl(bvid, track.duration);
    if (!biliUri) return null;
    return {
      url: biliUri,
      quality: '320k',
      sourceLabel: 'B站纯音频',
      sourceId: 'bili_direct',
    };
  }

  // 2. Official WY direct link
  if (
    sourceId === 'official_wy' ||
    sourceLabel === 'WY官方' ||
    sourceLabel === 'WY公共直链'
  ) {
    if (track.platform !== 'WY' || !track.platformId) return null;
    const wyAcc = srcState.accounts.find((a) => a.id === 'wy');
    const res = await resolveWyOfficialUrl(
      track.platformId,
      quality,
      wyAcc?.loggedIn ? wyAcc.cookie : undefined
    );
    if (!res?.url) return null;
    return {
      url: res.url,
      quality: res.quality,
      sourceLabel: wyAcc?.loggedIn ? 'WY官方' : 'WY公共直链',
      sourceId: 'official_wy',
    };
  }

  // 3. Official KG public direct link
  if (sourceId === 'official_kg' || sourceLabel === 'KG公共直链') {
    if (track.platform !== 'KG' || !track.hash) return null;
    const kgUrl = await resolveKgLegacyUrl(track.hash);
    if (!kgUrl) return null;
    return {
      url: kgUrl,
      quality: '128k',
      sourceLabel: 'KG公共直链',
      sourceId: 'official_kg',
    };
  }

  // 4. Specific LX custom source script (match by id, shortName, or name)
  const script = srcState.lxSources.find(
    (s) =>
      s.id === sourceId ||
      s.shortName === sourceId ||
      s.name === sourceId ||
      (sourceLabel && (s.shortName === sourceLabel || s.name === sourceLabel))
  );
  if (!script) return null;

  try {
    const res = await resolveUrlWithLxScript(script, track, quality, false);
    if (!res?.url) return null;
    return {
      url: res.url,
      quality: res.quality,
      sourceLabel: script.shortName,
      sourceId: script.id,
    };
  } catch {
    return null;
  }
}
